import {test} from "node:test";
import assert from "node:assert/strict";
import {Ranking} from "@madlab/racerank/algorithm";
import {compareInterpretations, prepareStudy, rankingVariant, rankSeason} from "@madlab/racerank-lab/research";
import {buildSeason} from "../lib/write-orr.js";
import {parseDataset} from "../lib/race-data.js";
import {observePeriod, ratingPeriods} from "../lib/periods.js";

const order = ids => [...ids].map((id, i) => ["lab:" + id, i + 1]);
const field = (id, ids) => ({field_id: id, pool_id: "open",
  finish: [...ids].map((racer_id, i) => ({racer_id, place: i + 1}))});
const heat = (name, ids, weight = 1, kind = "race") =>
  ({session: "s", heat: name, kind, weight, order: order(ids)});
const selected = {selected: true, includeSpeed: true};
const model = {create: rankingVariant};

function example() {
  const source = buildSeason([
    {day: 0, fields: [field("one", "abc"), field("two", "bad")]},
    {day: 2, fields: [field("final", "bac")]},
  ], "demo");
  const tables = source.races[0].classifications;
  tables.push({...structuredClone(tables[0]), kind: "speed", id: "speed"});
  tables[0]["x-ore-heats"] = [heat("z", "cb", 0.5, "qualifying"), heat("a", "ba", 0.75),
    heat("p", "ac", 0.2, "practice"), heat("b", "ca", 0)];
  tables[0]["x-ore-heat-mode"] = "replace";
  tables[0]["x-ore-finish-weight"] = 0.25;
  return source;
}

test("only selected complete primary orders can carry weighted heat evidence", () => {
  for (const change of [
    (t, h) => h.push(h[0]),
    (t, h) => h.push(heat("other", "da")),
    (t, h) => h.push(heat("other", "aa")),
    (t, h) => h.push(heat("other", "a")),
    (t, h) => { h[0].order[0][1] = 0; },
    (t, h) => { h[0].kind = "invalid"; },
    (t, h) => { h[0].weight = -1; },
    (t, h) => { h[0].session = ""; },
    (t, h) => { h[0].heat = null; },
    t => { t["x-ore-heats"] = null; },
    t => { t["x-ore-heat-mode"] = "other"; },
    t => { t["x-ore-finish-weight"] = Infinity; },
    t => { t.complete = false; },
    t => { t.entries[0].position = null; },
    t => { t["x-ore-heat"] = "heat-only"; },
    (t, h, speed) => { speed["x-ore-heats"] = h; },
    (t, h, speed) => { speed["x-ore-finish-weight"] = 0; },
  ]) {
    const source = example();
    const [first, , speed] = source.races[0].classifications;
    change(first, first["x-ore-heats"], speed);
    assert.throws(() => prepareStudy(source, selected), /heat|primary/i);
    assert.ok(parseDataset(source, {minimumDays: 1}).races.every(r => !r.heats && r.finishWeight === undefined));
  }
});

test("per-field replacement affects only shared race pairs and leaves speed and the other field intact", () => {
  for (const heatMode of ["add", "replace"]) {
    const source = example();
    source.races[0].classifications[0]["x-ore-heat-mode"] = heatMode;
    const {races} = parseDataset(source, {...selected, minimumDays: 1, practiceEvents: ["r1"]});
    const period = ratingPeriods(races)[0];
    const state = rankingVariant({speedWeight: 0.4, practiceWeight: 0.5, fieldExponent: 1});
    observePeriod(state, period);
    const rank = new Ranking(state.profile.rules);
    const scale = 2 ** -0.5;
    rank.addEvent({date: period.date, practice: true, fields: [
      {stage: "finish", order: order("abc"), weight: 0.25 * scale,
        includePair: (a, b) => heatMode === "add" || a === "lab:c" || b === "lab:c"},
      {stage: "speed", order: order("abc"), weight: scale},
      {stage: "finish", order: order("cb"), weight: 0.5},
      {stage: "finish", order: order("ba"), weight: 0.75},
      {stage: "finish", order: order("ac"), weight: 0.2},
      {stage: "finish", order: order("bad"), weight: scale},
    ]});
    assert.deepEqual(state.rows(period.date), rank.leaderboard(period.date));
    assert.ok(state.rows(period.date).every(r => r.events === 1));
    assert.match(rankSeason(source, undefined, selected).ratings[0].method, /heat/);
  }
});

test("grouped adapters see deterministic, immutable prior evidence only", () => {
  const source = example();
  const first = source.races[0].classifications[0];
  first["x-ore-heats"].push({...heat("a", "cab"), session: "t"});
  source.races[1].classifications[0]["x-ore-heats"] = [heat("later", "cb")];
  const calls = [];
  const adapter = {create() {
    const state = rankingVariant();
    return {...state, observePeriod(rows, date, options) {
      calls.push(rows);
      state.observePeriod(rows, date, options);
    }};
  }};
  const compare = () => compareInterpretations({target: {source, options: selected},
    cases: [{id: "finish", model, options: {}}, {id: "heat", model: adapter}]});
  const before = compare();
  const [plain, weighted] = before.cases;
  assert.notEqual(plain.evaluation.logLoss, weighted.evaluation.logLoss);
  assert.deepEqual(weighted.evaluation, prepareStudy(source, selected).run(model).evaluation);
  assert.deepEqual(weighted.training, {fields: 2, periods: 1, practice: 0, speed: 1, qualifying: 0, heats: 4, heatPairs: 6});
  assert.equal(calls.length, 1);
  const [a, b] = calls[0];
  assert.equal(a.heatMode, "replace");
  assert.equal(a.finishWeight, 0.25);
  assert.equal(b.heats, undefined);
  assert.deepEqual(a.heats.map(h => h.session + h.heat), ["sa", "sb", "sp", "sz", "ta"]);
  assert.ok(Object.isFrozen(a.heats[0].order[0]));
  assert.ok(!JSON.stringify(before).includes("lab:"));
  first["x-ore-heats"].reverse();
  for (const h of first["x-ore-heats"]) h.order.reverse();
  source.races[0].classifications.reverse();
  source.races[1].classifications[0]["x-ore-heats"][0].order = order("bc");
  assert.deepEqual(compare(), before);
  assert.deepEqual(calls[0], calls[1]);
});

test("models must explicitly accept grouped heat inputs and weighted finishes", () => {
  const source = example();
  const first = source.races[0].classifications[0];
  for (const key of ["x-ore-finish-weight", "x-ore-heats"]) {
    const copy = structuredClone(first);
    delete copy[key];
    source.races[0].classifications[0] = copy;
    const study = prepareStudy(source, selected);
    assert.throws(() => study.run({create: () => ({observePeriod() {}})}), /supportsHeats/);
    assert.throws(() => study.run({create: () => ({supportsHeats: true, observe() {}})}), /observePeriod/);
  }
});

test("zero-signal first legs leave the next leg to open round attendance", () => {
  const source = example();
  const [first, second] = source.races[0].classifications;
  first["x-ore-finish-weight"] = 0;
  delete first["x-ore-heats"];
  first["x-ore-attendance"] = second["x-ore-attendance"] = "round";
  second["x-ore-period"] = 2;
  const board = rankSeason(source, undefined, selected).ratings[0];
  assert.deepEqual(board.entries.map(r => r.values.events).sort(), [1, 1, 2, 2]);
  assert.match(board.method, /Weighted finish orders/);
});

test("an official order defaults to additive heat evidence, even for repeated tied comparisons", () => {
  const source = example();
  const first = source.races[0].classifications[0];
  first.kind = "official";
  first["x-ore-heats"] = [heat("first", "ba"), heat("second", "ba")];
  first["x-ore-heats"][1].order[1][1] = 1;
  delete first["x-ore-heat-mode"];
  delete first["x-ore-finish-weight"];
  const {races} = parseDataset(source, {...selected, minimumDays: 1});
  assert.equal(races[0].heatMode, "add");
  assert.equal(races[0].finishWeight, 1);
  assert.deepEqual(races[0].heats[1].order, [["lab:a", 1], ["lab:b", 1]]);
  const report = compareInterpretations({target: {source, options: selected},
    cases: [{id: "finish", model, options: {}}, {id: "add", model}]});
  assert.equal(report.cases[1].training.heatPairs, 2);
});
