import assert from "node:assert/strict";
import {test} from "node:test";
import {benchmark, replay} from "../lib/benchmark.js";
import {bradleyTerry} from "../lib/bradley-terry.js";
import {buildSeason} from "../lib/write-orr.js";
import {readDataset} from "../lib/dataset.js";
import {leagueModels} from "../lib/models.js";
import {compareKickScore} from "../lib/kickscore.js";
import {parseDataset} from "../lib/race-data.js";

test("league comparison scores RaceRank and standard Glicko-2 on the same real fields", async () => {
  const dataset = await readDataset(new URL("../data/examples/f1-recent.orr.zip", import.meta.url));
  const report = benchmark(dataset, {league: true, details: false});
  assert.equal(report.models.length, 10);
  assert.equal(report.models.find(model => model.id === "standard-glicko2").label, "Glicko-2");
  assert.equal(report.models.find(model => model.id === "glicko2").label, "RaceRank");
  assert.equal(report.models.find(model => model.id === "elo-mmr").label, "Elo-MMR");
  assert.equal(report.models.find(model => model.id === "bradley-terry").label, "Bradley–Terry");
  assert.equal(report.models.find(model => model.id === "springrank").label, "SpringRank");
  assert.equal(report.models.find(model => model.id === "whole-history-rating").label, "Whole-History Rating");
  assert.equal(new Set(report.models.map(model => model.evaluation.pairs)).size, 1);
  assert.ok(report.models.every(model => Number.isFinite(model.evaluation.logLoss)));
});

test("history models score from earlier days and expose ratings after the full day", () => {
  const order = (first, second) => [{id: first, place: 1}, {id: second, place: 2}];
  const races = [
    {id: "first", day: 1, pool: "open", field: order("A", "B")},
    {id: "same-day", day: 1, pool: "open", field: order("A", "B")},
    {id: "other-pool", day: 2, pool: "other", field: order("A", "B")},
    {id: "next-day", day: 2, pool: "open", field: order("A", "B")},
  ];
  for (const id of ["springrank", "whole-history-rating"]) {
    const model = leagueModels.find(entry => entry.id === id);
    const {reports, evaluation} = replay(races, model, model.candidates[0], {tuneFrom: 1, evaluateFrom: 1, details: true});
    assert.equal(evaluation.pairs, 4);
    assert.equal(reports.get("first").pairs[0].probability, 0.5);
    assert.deepEqual(reports.get("first"), reports.get("same-day"));
    assert.equal(reports.get("other-pool").pairs[0].probability, 0.5);
    assert.ok(reports.get("next-day").pairs[0].probability > 0.5);
    assert.ok(reports.get("first").racers[0].after > reports.get("first").racers[0].before);
    assert.equal(reports.get("first").racers[0].after, reports.get("next-day").racers[0].before);
  }
});

test("optional KickScore uses the league holdout and skips tied comparisons", () => {
  const events = Array.from({length: 8}, (_, day) => ({day, fields: [{
    field_id: `race-${day}`, pool_id: "open", finish: [
      {racer_id: "A", place: 1}, {racer_id: "B", place: day === 6 ? 1 : 2},
    ],
  }]}));
  const dataset = parseDataset(buildSeason(events, "open"));
  const report = benchmark(dataset, {league: true, details: false});
  const expected = report.models[0].evaluation;
  const progress = [];
  const fields = [];
  const model = compareKickScore(dataset, report.protocol.evaluateFrom, expected, (...counts) => progress.push(counts),
    (day, score) => fields.push([day, score.accuracy, score.pairs]));
  assert.equal(model.evaluation.races, 1);
  assert.equal(model.evaluation.pairs, 1);
  assert.equal(model.evaluation.accuracy, 1);
  assert.deepEqual(progress, [[1, 1]]);
  assert.deepEqual(fields, [[dataset.races.at(-1).day, 1, 1]]);
  assert.throws(() => compareKickScore(dataset, report.protocol.evaluateFrom, {...expected, pairs: 2}), /same races and pairs/);
});

test("Bradley–Terry fits earlier days and treats tied results symmetrically", () => {
  const finish = [{id: "A", place: 1}, {id: "B", place: 2}];
  const tied = bradleyTerry();
  tied.observe(finish.map(row => ({...row, place: 1})));
  assert.equal(tied.snapshot().predicts("A", "B"), 0.5);

  const races = [0, 0, 1].map((day, i) => ({
    id: `race-${i}`, pool: "open", day, date: `2026-01-0${day + 1}`, field: finish,
  }));
  const {reports} = replay(races, {create: bradleyTerry}, {}, {tuneFrom: 0, evaluateFrom: 0, details: true});
  assert.equal(reports.get("race-0").pairs[0].probability, 0.5);
  assert.equal(reports.get("race-1").pairs[0].probability, 0.5);
  assert.ok(reports.get("race-2").pairs[0].probability > 0.5);
});
