import assert from "node:assert/strict";
import test from "node:test";
import {leagueModels} from "../lib/models.js";
import {replayExampleModel} from "../lib/replay-example.js";

const model = leagueModels.find(row => row.id === "glicko2");
const race = (id, date, ids, pool = "main") => ({
  id, date, day: Date.parse(date) / 86_400_000, pool,
  field: ids.map((id, i) => ({id, place: i + 1})),
});
const score = (races, history) => {
  const evaluateFrom = races[0].day;
  return replayExampleModel(races, model, {tau: 0.5, history}, {evaluateFrom, tuneFrom: evaluateFrom, details: true});
};
const probability = (run, id) => run.reports.get(id).pairs[0].probability;

test("minimum size still scores small fields without teaching their outcomes", () => {
  const races = [race("small", "2026-01-01", ["a", "b"]),
    race("large", "2026-01-05", ["a", "b", "c"]), race("next", "2026-01-09", ["a", "b"])];
  const filtered = score(races, {minimum: 3});
  assert.equal(filtered.evaluation.races, 3);
  assert.equal(filtered.evaluation.pairs, 5);
  assert.equal(probability(filtered, "large"), 0.5);
  assert.ok(probability(score(races), "large") > 0.5);
  assert.ok(probability(filtered, "next") > 0.5);
});

test("connected history seeds every first-date field separately per pool and admits using prior dates only", () => {
  const races = [
    race("start1", "2026-01-01", ["a", "b"]),
    race("start2", "2026-01-01", ["c", "d"]),
    race("expand", "2026-01-05", ["a", "b", "e"]),
    race("same-date", "2026-01-05", ["e", "c", "f"]),
    race("later", "2026-01-09", ["c", "d"]),
    race("later-link", "2026-01-09", ["e", "c", "f"]),
    race("other-start", "2026-01-09", ["e", "f"], "other"),
    race("other-next", "2026-01-13", ["e", "f"], "other"),
  ];
  const filtered = score(races, {connected: true});
  const expected = score(races.filter(row => row.id !== "same-date"));
  assert.equal(filtered.evaluation.races, races.length);
  assert.deepEqual(filtered.reports.get("later-link"), expected.reports.get("later-link"));
  assert.ok(probability(filtered, "later") > 0.5);
  assert.ok(probability(filtered, "other-next") > 0.5);
});

test("calendar history replays the preceding complete years and current year to date", () => {
  const old = race("old", "2024-12-01", ["a", "b"]);
  const previous = race("previous", "2025-12-01", ["b", "a"]);
  const first = race("first", "2026-01-02", ["a", "b"]);
  const sameDay = race("same", first.date, ["b", "a"]);
  const later = race("later", "2026-03-02", ["a", "b"]);
  const actual = score([old, previous, first, sameDay, later], {previousYears: 1});
  const expected = score([previous, first, sameDay, later]);
  assert.equal(actual.evaluation.races, 5);
  for (const row of [first, sameDay, later]) assert.deepEqual(actual.reports.get(row.id), expected.reports.get(row.id));
});

test("history alternatives are exclusive and ignored by other models", () => {
  const races = [race("a", "2026-01-01", ["a", "b"]), race("b", "2026-01-05", ["a", "b"])];
  for (const history of [{minimum: 3, connected: true}, {previousYears: 0}, {connected: false}, null]) {
    assert.throws(() => score(races, history), /RaceRank replay history/);
  }
  const elo = leagueModels.find(row => row.id === "elo");
  const evaluateFrom = races[0].day;
  const options = {evaluateFrom, tuneFrom: evaluateFrom};
  assert.deepEqual(replayExampleModel(races, elo, {k: 32, history: {minimum: 3}}, options),
    replayExampleModel(races, elo, {k: 32}, options));
});
