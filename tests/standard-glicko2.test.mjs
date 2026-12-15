import assert from "node:assert/strict";
import {test} from "node:test";
import {Player, expectedScore, rate} from "@madlab/glicko2";
import {benchmark, replay} from "../lib/benchmark.js";
import {readDataset} from "../lib/dataset.js";
import {leagueModels} from "../lib/models.js";
import {standardGlicko2} from "../lib/standard-glicko2.js";

const finish = ["A", "B", "C"].map((id, i) => ({id, place: i + 1}));
const model = leagueModels.find(({id}) => id === "standard-glicko2");

test("standard Glicko-2 rates each race using all finish comparisons", () => {
  const state = standardGlicko2();
  state.observe(finish, "2026-01-05");
  const expected = rate(new Player(), [{opponent: new Player(), score: 1}, {opponent: new Player(), score: 1}]);
  assert.equal(state.rating("A", "2026-01-05"), expected.rating);
  assert.equal(state.rating("A", "2026-01-10"), expected.rating);
  assert.equal(state.rating("new racer", "2026-01-10"), 1500);
  assert.ok(state.snapshot(finish, "2026-01-10").predicts("A", "B") > 0.5);

  const debut = new Player();
  const lineup = [{id: "debut"}, {id: "A"}];
  const predict = date => state.snapshot(lineup, date).predicts("debut", "A");
  assert.equal(predict("2026-01-12"), expectedScore(debut, expected));
  assert.equal(predict("2026-01-19"), expectedScore(debut, rate(expected, [])));
  assert.equal(predict("2026-01-26"), expectedScore(debut, rate(rate(expected, []), [])));
});

test("standard Glicko-2 batches simultaneous fields with each entrant's period-opening rating", () => {
  const state = standardGlicko2();
  state.observePeriod([{field: finish.slice(0, 2)}, {field: finish.filter(({id}) => id !== "B")}], "2026-01-05");
  const expected = rate(new Player(), [{opponent: new Player(), score: 1}, {opponent: new Player(), score: 1}]);
  assert.equal(state.rating("A", "2026-01-05"), expected.rating);
});

test("same-day forecasts precede both race updates and show the final rating for the date", () => {
  const field = finish.slice(0, 2);
  const races = ["2026-01-05", "2026-01-05", "2026-01-06"].map((date, i) => ({
    id: i, pool: "open", day: i === 2 ? 2 : 1, date, field,
  }));
  const {reports} = replay(races, model, {}, {tuneFrom: 0, evaluateFrom: 0, details: true});
  assert.deepEqual(reports.get(0), reports.get(1));
  assert.equal(reports.get(0).pairs[0].probability, 0.5);
  const a = rate(new Player(), [{opponent: new Player(), score: 1}]);
  const b = rate(new Player(), [{opponent: new Player(), score: 0}]);
  const twice = rate(a, [{opponent: b, score: 1}]);
  assert.equal(reports.get(0).racers[0].after, Number(twice.rating.toFixed(6)));
  assert.equal(reports.get(2).racers[0].before, reports.get(0).racers[0].after);
  assert.ok(reports.get(2).pairs[0].probability > 0.5);
});

test("public kart holdout gives standard Glicko-2 80% pairwise accuracy", async () => {
  const dataset = await readDataset(new URL("../data/examples/kart-league.orr.zip", import.meta.url));
  const report = benchmark(dataset, {league: true, details: false});
  const {races, pairs, accuracy} = report.models.find(({id}) => id === model.id).evaluation;
  assert.deepEqual({races, pairs, accuracy}, {races: 4, pairs: 40, accuracy: 0.8});
});
