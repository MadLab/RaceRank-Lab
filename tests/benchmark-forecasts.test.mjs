import assert from "node:assert/strict";
import {test} from "node:test";
import {replay} from "../lib/benchmark.js";
import {forecastModel} from "../lib/benchmark-forecasts.js";
import {leagueModels} from "../lib/models.js";
import {StableTrueSkill} from "../lib/stable-trueskill.js";
import {TrueSkill} from "ts-trueskill";

const find = id => leagueModels.find(m => m.id === id);
const lookup = id => forecastModel(find(id));
const order = (ids, places = []) => [...ids].map((id, i) => ({id, place: places[i] ?? i + 1}));
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-12);

test("Glicko-2 benchmark forecasts account for both rating deviations without changing updates", () => {
  const raw = find("standard-glicko2").create({});
  const checked = lookup("standard-glicko2").create();
  const race = order("ab"), next = order("ac");
  const date = "2025-01-13";
  for (const state of [raw, checked]) state.observe(race, "2025-01-06");
  const one = raw.snapshot(next, date), two = checked.snapshot(next, date);
  assert.ok(Math.abs(one.predicts("a", "c") + one.predicts("c", "a") - 1) > 0.01);
  close(two.predicts("a", "c") + two.predicts("c", "a"), 1);
  assert.equal(two.rating("a"), one.rating("a"));
  assert.ok(two.predicts("a", "c") > 0.5);
  assert.ok(checked.snapshot(next, "2030-01-14").predicts("a", "c") < two.predicts("a", "c"));
});

test("floating point noise between tied entrants earns half credit in either row order", () => {
  const race = order("abcdefghij", [1,2,3,4,5,6,7,8,8,10]);
  for (const id of ["openskill", "springrank"]) {
    for (const reverse of [false, true]) {
      const model = lookup(id);
      const state = model.create(model.candidates[0]);
      const first = race.slice();
      if (reverse) [first[7], first[8]] = [first[8], first[7]];
      state.observe(first, "2025-01-06", {day: 1});
      const next = state.snapshot(order("hi"), "2025-01-07");
      assert.equal(next.predicts("h", "i"), 0.5);
      assert.equal(next.predicts("i", "h"), 0.5);
    }
  }
});

test("benchmark replay rejects a backwards calendar and inconsistent date grouping", () => {
  const race = (day, date) => ({day, date, pool: "cup", field: order("ab")});
  const a = race(1, "2025-01-06"), b = race(2, "2025-01-07");
  const run = rows => replay(rows, find("elo"), {k:32}, {tuneFrom:0, evaluateFrom:0});
  assert.throws(() => run([b,a,b]), /chronological/);
  assert.throws(() => run([a,{...b, date:a.date}]), /day numbers/);
  assert.throws(() => run([a,{...b, day:a.day}]), /day numbers/);
  assert.equal(run([a,a]).evaluation.accuracy, 0.5);
});

test("benchmark defaults initialize Glicko-1 and preserve custom estimators", () => {
  const g = lookup("glicko1").create();
  g.observe(order("ab"), "2025-01-06");
  assert.ok(g.rating("a") > 1500);
  const supplied = {id:"trueskill",create() { throw Error("custom"); }};
  assert.equal(forecastModel(supplied), supplied);
});

test("TrueSkill matches ordinary posteriors and limiting tail moments", () => {
  const base = new TrueSkill(), stable = new StableTrueSkill();
  const teams = Array.from({length:4}, () => [base.createRating()]);
  assert.deepEqual(stable.rate(teams,[1,2,2,4]), base.rate(teams,[1,2,2,4]));
  close(stable._vWin(-40.513190265769154,0),40.53784359858214);
  close(stable._wWin(-40.513190265769154,0),0.9993929497567682);
  close(stable._vDraw(42.17873043040884,0.5581666993520622),-41.64456265551239);
  close(stable._wDraw(42.17873043040884,0.5581666993520622),0.9994247131564858);
  assert.equal(stable._wWin(46,0), 0);
});

test("TrueSkill handles extreme reversals, qualifying and large orders", () => {
  const state = lookup("trueskill").create({qualifyingWeight:1});
  const rows = Array.from({length:948}, (_,i) => ({id: String(i), place:i+1}));
  const qualifying = rows.map(r=>[r.id,949-r.place]);
  state.observe(rows, "2025-01-06", {qualifying});
  const snap = state.snapshot(rows,"2025-01-07");
  for (const {id} of rows) assert.ok(Number.isFinite(snap.rating(id)));
  close(snap.predicts("0","947") + snap.predicts("947","0"),1);
});
