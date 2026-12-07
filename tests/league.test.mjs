import assert from "node:assert/strict";
import {test} from "node:test";
import {Player, rate} from "@madlab/glicko2";
import {benchmark, replay} from "../lib/benchmark.js";
import {bradleyTerry} from "../lib/bradley-terry.js";
import {convertCsv, parseCsv} from "../lib/csv-results.js";
import {readDataset} from "../lib/dataset.js";
import {standardGlicko2} from "../lib/standard-glicko2.js";
import {leagueModels} from "../lib/models.js";
import {compareKickScore} from "../lib/kickscore.js";
import {parseDataset} from "../lib/race-data.js";

test("maps named results, quoted racers, and multiple heats on one race day", () => {
  const csv = parseCsv('Finish,Round,Driver,Category,Event Date\n1,A,"Cam, Jr.",Open,2026-01-03\n2,A,Alex,Open,2026-01-03\n2,B,"Cam, Jr.",Open,2026-01-03\n1,B,Alex,Open,2026-01-03\nDNS,B,Lee,Open,2026-01-03');
  const {source, skipped} = convertCsv(csv, csv.mapping);
  assert.equal(skipped, 1);
  assert.equal(source.events.length, 1);
  assert.equal(source.events[0].fields.length, 2);
  assert.deepEqual(source.events[0].fields[0].finish, [{racer_id: "Cam, Jr.", place: 1}, {racer_id: "Alex", place: 2}]);
  assert.throws(() => convertCsv(csv, {...csv.mapping, race: -1}), /repeats a racer/);
  assert.throws(() => convertCsv(csv, {...csv.mapping, date: -1}), /Choose columns/);
  const badDate = parseCsv("Date,Racer,Place\n2026-02-30,Cam,1");
  assert.throws(() => convertCsv(badDate, badDate.mapping), /YYYY-MM-DD/);
});

test("standard Glicko-2 batches a week without RaceRank weighting or priors", () => {
  const model = standardGlicko2();
  const finish = [{id: "A", place: 1}, {id: "B", place: 2}, {id: "C", place: 3}];
  model.observe(finish, "2026-01-05");
  assert.equal(model.snapshot(finish, "2026-01-10").predicts("A", "B"), 0.5);
  assert.equal(model.rating("A", "2026-01-10"), 1500);
  const expected = rate(new Player(), [{opponent: new Player(), score: 1}, {opponent: new Player(), score: 1}]);
  assert.equal(model.rating("A", "2026-01-12"), expected.rating);
  assert.equal(model.rating("new racer", "2026-01-12"), 1500);
});

test("league comparison scores RaceRank and standard Glicko-2 on the same real fields", async () => {
  const dataset = await readDataset(new URL("../data/examples/f1-recent.json", import.meta.url));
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
  const dataset = parseDataset({schema_version: 1, events});
  const report = benchmark(dataset, {league: true, details: false});
  const expected = report.models[0].evaluation;
  const progress = [];
  const model = compareKickScore(dataset, report.protocol.evaluateFrom, expected, (...counts) => progress.push(counts));
  assert.equal(model.evaluation.races, 1);
  assert.equal(model.evaluation.pairs, 1);
  assert.equal(model.evaluation.accuracy, 1);
  assert.deepEqual(progress, [[1, 1]]);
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
