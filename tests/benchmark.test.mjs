import assert from "node:assert/strict";
import { test } from "node:test";
import { Player as GlickoPlayer, idle as idleGlicko, rate as rateGlicko } from "@madlab/glicko2/glicko1";
import { benchmark, replay } from "../lib/benchmark.js";
import { readDataset, trainingFields } from "../lib/dataset.js";
import { models } from "../lib/models.js";

const field = [
  {id: "A", place: 1, main: "first"},
  {id: "B", place: 2, main: "first"},
  {id: "C", place: 3, main: "second"},
  {id: "D", place: 4, main: "second"},
];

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
  const result = replay(races, model, {}, {tuneFrom: 1, evaluateFrom: 3});
  assert.deepEqual(seen, [0, 0, 2]);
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
  const path = new URL("../data/sample.json", import.meta.url);
  const dataset = await readDataset(path);
  const report = benchmark(dataset);
  assert.deepEqual(report.models.map(model => model.id), models.map(model => model.id));
  assert.ok(report.models.every(m => Number.isFinite(m.evaluation.logLoss)));
  assert.equal(new Set(report.models.map(m => m.evaluation.pairs)).size, 1);
  assert.equal(report.races.length, report.protocol.evaluationRaces);
  const summary = benchmark(dataset, {details: false});
  assert.equal(summary.races, undefined);
  assert.equal(summary.dataset.sha256, undefined);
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
