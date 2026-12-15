import {buildSeason, packSeason} from "../lib/write-orr.js";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Player as GlickoPlayer, idle as idleGlicko, rate as rateGlicko } from "@madlab/glicko2/glicko1";
import { benchmark, replay } from "../lib/benchmark.js";
import {tally} from "../lib/replay.js";
import {parseDataset} from "../lib/race-data.js";
import { readDataset, trainingFields } from "../lib/dataset.js";
import { studyGlicko } from "../lib/glicko-study.js";
import { models } from "../lib/models.js";

const field = [
  {id: "A", place: 1, main: "first"},
  {id: "B", place: 2, main: "first"},
  {id: "C", place: 3, main: "second"},
  {id: "D", place: 4, main: "second"},
];

test("calibration includes exact lower confidence boundaries", () => {
  const meter = tally();
  meter.add([0.6, 0.7, 0.8, 0.9, 1].map(probability => ({probability, outcome: 1})));
  assert.deepEqual(meter.result().calibration.map(bin => bin.pairs), [0, 1, 1, 1, 2]);
});

test("unrequested or excluded qualifying orders are never used", () => {
  const finish = field.map(({id, place}) => ({racer_id: id, place}));
  const source = buildSeason(Array.from({length: 6}, (_, day) => ({day, fields: [{
    field_id: "race-" + day, pool_id: "open", finish, qualifying: finish,
  }]})), "club");
  for (const race of source.races) race.classifications[1]["x-lab-rated"] = false;
  const rated = parseDataset(source, {ratedOnly: true, includeQualifying: true});
  assert.ok(rated.races.every(r => !r.qualifying));
  const orders = source.races[0].classifications;
  orders.push({...orders[1], id: "another"});
  assert.equal(parseDataset(source).races.length, 6);
  assert.throws(() => parseDataset(source, {includeQualifying: true}), /ambiguous/);
});

test("qualifying must precede a decisive test result in its pool", () => {
  const races = Array.from({length: 8}, (_, day) => ({day, pool: "cup", field}));
  races[7].qualifying = [["A", 1], ["B", 2]];
  assert.throws(() => benchmark({races}, {qualifying: true}), /prior qualifying/);
  races[7].field = races[6].field = field.map(row => ({...row, place: 1}));
  assert.throws(() => benchmark({races}), /decisive/);
});

test("same-day predictions precede all updates and the model sees only the lineup", () => {
  const seen = [];
  const model = {create() {
    let updates = 0;
    return {
      snapshot(lineup) {
        for (const row of lineup) assert.deepEqual(Object.keys(row), ["id"]);
        seen.push(updates);
        return {predicts: () => 0.5};
      },
      observe() { updates++; },
    };
  }};
  const races = [3, 3, 4].map(day => ({day, pool: "example", field}));
  const scores = [];
  const result = replay(races, model, {}, {tuneFrom: 1, evaluateFrom: 3, onScore(day, score) {
    scores.push([day, score.pairs, score.accuracy]);
  }});
  assert.deepEqual(seen, [0, 0, 2]);
  assert.deepEqual(scores, [[3, 6, 0.5], [3, 6, 0.5], [4, 6, 0.5]]);
  assert.equal(result.evaluation.logLoss, 0.693147);
  assert.equal(result.evaluation.accuracy, 0.5);
});

test("split-mains changes updates while both variants score the same comparisons", () => {
  assert.deepEqual(trainingFields(field, "each-main"), [field.slice(0, 2), field.slice(2)]);
  const make = sizes => ({create: () => ({
    snapshot: () => ({predicts: () => 0.5}),
    observe: rows => sizes.push(rows.length),
  })});
  const race = {day: 1, pool: "example", field};
  const whole = [], split = [];
  const a = replay([race], make(whole), {}, {tuneFrom: 1, evaluateFrom: 1});
  const b = replay([race], make(split), {}, {tuneFrom: 1, evaluateFrom: 1, training: "each-main"});
  assert.deepEqual(whole, [4]);
  assert.deepEqual(split, [2, 2]);
  assert.equal(a.evaluation.pairs, 6);
  assert.deepEqual(a.evaluation, b.evaluation);
});

test("all registered models tune and evaluate the sample on the same races", async () => {
  const path = new URL("../data/sample.orr.zip", import.meta.url);
  const dataset = await readDataset(path);
  dataset.counts.missingRaces = 3;
  dataset.counts.incomplete = 1;
  dataset.counts.private = "source note";
  const report = benchmark(dataset, {details: true});
  assert.deepEqual(report.models.map(model => model.id), models.map(model => model.id));
  assert.ok(report.models.every(m => Number.isFinite(m.evaluation.logLoss)));
  assert.equal(new Set(report.models.map(m => m.evaluation.pairs)).size, 1);
  assert.equal(report.races.length, report.protocol.evaluationRaces);
  const summary = benchmark(dataset);
  assert.equal(summary.races, undefined);
  assert.equal(summary.dataset.sha256, undefined);
  assert.equal(summary.dataset.missingRaces, 3);
  assert.equal(summary.dataset.incomplete, 1);
  assert.equal(summary.dataset.private, undefined);
  assert.deepEqual(summary.models, report.models);
});

test("TrueSkill starts at even odds and learns a field with tied finishers", () => {
  const model = models.find(({id}) => id === "trueskill");
  const state = model.create(model.candidates[0]);
  const lineup = field.slice(0, 3).map(({id}) => ({id}));
  assert.equal(state.snapshot(lineup).predicts("A", "B"), 0.5);
  state.observe([{id: "A", place: 1}, {id: "B", place: 2}, {id: "C", place: 2}]);
  const snapshot = state.snapshot(lineup);
  assert.ok(snapshot.predicts("A", "B") > 0.5);
  assert.ok(snapshot.predicts("A", "C") > 0.5);
  // The upstream message-passing approximation can differ slightly across tied positions.
  assert.ok(Math.abs(snapshot.predicts("B", "C") - 0.5) < 0.001);
});

test("Glicko-1 learns from one batch of field-weighted opponents", () => {
  const model = models.find(({id}) => id === "glicko1");
  const c = 10;
  const state = model.create({c});
  const date = "2024-01-01";
  const lineup = field.map(({id}) => ({id}));
  const snapshot = state.snapshot(lineup, date);
  state.observe(field, date);
  const initial = new GlickoPlayer(1500, 200);
  const games = Array.from({length: 3}, () => ({opponent: initial, score: 1, weight: 1 / Math.sqrt(3)}));
  const expected = rateGlicko(idleGlicko(initial, {c}), games);
  assert.equal(state.rating("A"), expected.rating);
  assert.equal(snapshot.predicts("A", "D"), 0.5);
  assert.ok(state.snapshot(lineup, date).predicts("A", "D") > 0.5);
});

test("rolling Glicko settings depend only on races before the scored window", () => {
  const races = Array.from({length: 24}, (_, day) => ({
    day, pool: "example", field, date: new Date(Date.UTC(2024, 0, day + 1)).toISOString().slice(0, 10),
  }));
  const original = studyGlicko({races}, "Example");
  assert.equal(original.differences.tunedVersusGlicko1.logLoss.interval, null);
  assert.equal(original.protocol.samples, 0);
  const changed = races.map(race => race.day < 20 ? race : {...race, field: field.map(racer => ({
    ...racer, place: field.length + 1 - racer.place,
  }))});
  const altered = studyGlicko({races: changed}, "Example");
  assert.equal(original.windows.length, 3);
  assert.deepEqual(original.windows.slice(0, 2), altered.windows.slice(0, 2));
  for (const id of ["glicko1", "glicko2", "reference"]) {
    const a = original.windows.at(-1)[id], b = altered.windows.at(-1)[id];
    assert.deepEqual(a.settings, b.settings);
    assert.deepEqual(a.validation, b.validation);
    assert.notEqual(a.test.logLoss, b.test.logLoss);
    assert.equal(original.totals[id].races, 11);
    assert.equal(original.totals[id].pairs, 66);
  }
});

test("rating-eligible replay excludes both unrated events and unrated fields", async t => {
  const dir = await mkdtemp(join(tmpdir(), "racerank-lab-rated-"));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const path = join(dir, "races.orr.zip");
  const events = Array.from({length: 7}, (_, day) => ({
    day,
    ...(day === 0 && {rating_eligible: false}),
    fields: [{field_id: `race-${day}`, pool_id: "club", ...(day === 1 && {rating_eligible: false}),
      finish: field.map(({id, place}) => ({racer_id: id, place})),
      qualifying: [{racer_id: "D", place: 1}, {racer_id: "A", place: 2}, {racer_id: "absent", place: 3}]}],
  }));
  await writeFile(path, await packSeason(buildSeason(events, "club")));
  const all = await readDataset(path);
  const rated = await readDataset(path, {ratedOnly: true});
  assert.equal(all.races.length, 7);
  assert.deepEqual(rated.races, all.races.slice(2));
  const withQualifying = await readDataset(path, {ratedOnly: true, includeQualifying: true});
  assert.deepEqual(withQualifying.races[0].qualifying, [["lab:D", 1], ["lab:A", 2]]);
});

test("qualifying affects both Glicko models only after the race day is learned", () => {
  const date = "2024-01-01";
  const race = {qualifying: field.map(({id, place}) => [id, field.length + 1 - place])};
  for (const id of ["glicko1", "glicko2"]) {
    const model = models.find(model => model.id === id);
    const settings = model.candidates[0];
    const finishOnly = model.create(settings);
    const withQualifying = model.create({...settings, qualifyingWeight: 1});
    assert.equal(withQualifying.snapshot(field, date).predicts("A", "D"), 0.5);
    finishOnly.observe(field, date, race);
    withQualifying.observe(field, date, race);
    assert.ok(finishOnly.snapshot(field, date).predicts("A", "D") > 0.5);
    assert.equal(withQualifying.snapshot(field, date).predicts("A", "D"), 0.5);
  }
});

test("settings use every earlier day and stay fixed if later finishes change", () => {
  const races = Array.from({length:8}, (_, day) => ({day, date:"2026-01-0"+(day+1), pool:"cup", field}));
  const before = benchmark({races});
  assert.equal(before.protocol.tuneFrom, 0);
  assert.equal(before.protocol.evaluateFrom, 6);
  const changed = benchmark({races:races.map(r=>r.day<6 ? r :
    {...r,field:field.map(p=>({...p,place:5-p.place}))})});
  for (const [i,model] of before.models.entries()) {
    assert.ok(model.candidates.length > 0);
    for (const candidate of model.candidates) assert.equal(candidate.validation.races,6);
    assert.equal(model.evaluation.races,2);
    assert.deepEqual(changed.models[i].settings,model.settings);
    assert.deepEqual(changed.models[i].candidates,model.candidates);
  }
});
