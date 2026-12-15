import {test} from "node:test";
import assert from "node:assert/strict";
import {compareInterpretations, rankingVariant} from "@madlab/racerank-lab/research";
import {buildSeason} from "../lib/write-orr.js";

const entries = ids => [...ids].map((racer_id, i) => ({racer_id, place: i + 1}));
const field = (ids, pool_id = "open") => ({field_id: "first", pool_id, finish: entries(ids)});
const source = rows => buildSeason(rows.map(([day, ids, pool]) => ({day, fields: [field(ids, pool)]})), "demo");
const season = source([[0, "abc"], [1, "na"], [1, "bn"], [1, "mc"], [2, "ba"], [4, "ma"]]);

// Rating reflects only the most recent finish. Increase uncertainty as time passes.
function model(counter = {}) {
  return {create() {
    const current = new Map();
    let last;
    return {
      observePeriod(rows, date) {
        counter.observations = (counter.observations ?? 0) + 1;
        last = date;
        for (const race of rows) for (const {id, place} of race.field) {
          current.set(id, {rating: 2000 - 100 * place, events: (current.get(id)?.events ?? 0) + 1,
            last_raced: date, internal: "private-meta"});
        }
      },
      snapshot(lineup, date) {
        assert.ok(!last || date >= last);
        assert.ok(lineup.every(row => Object.keys(row).join() === "id"));
        const skill = id => current.get(id)?.rating ?? 1500;
        return {
          standing(id) {
            const past = current.get(id);
            if (!past) return {rating: 1500, events: 0, last_raced: null};
            return {...past, effectiveStarts: counter.effectiveStarts,
              uncertainty: 100 + (Date.parse(date) - Date.parse(past.last_raced)) / 86400000};
          },
          predicts(a, b) {
            assert.ok(!last || date > last);
            return 0.5 + Math.sign(skill(a) - skill(b)) * 0.25;
          },
        };
      },
    };
  }};
}

const settings = {minimumPool: 5, topFraction: 0.2, followupDays: 2, idleDays: 2, thinStarts: 1};
function study(input = season, quality, cases = [{id: "one", model: model()}, {id: "two", model: model()}]) {
  return compareInterpretations({target: {source: input}, cases, quality, evaluateFrom: input.races[1].event.date});
}

test("quality measures real periods, daily debuts, unreturned leaders, ties and exact-date displays", () => {
  const active = {id: "recent", explain(row, date) {
    assert.ok(Object.isFrozen(row));
    assert.equal(row.internal, undefined);
    assert.equal(row.uncertainty, 100 + (Date.parse(date) - Date.parse(row.last_raced)) / 86400000);
    return {score: row.rating, active: row.uncertainty < 102};
  }};
  const report = study(season, {...settings, displays: [active]});
  const quality = report.cases[0].quality;
  assert.deepEqual(quality, report.cases[1].quality);
  assert.deepEqual(quality.moves, {count: 6, median: 100, p90: 100});
  assert.equal(quality.debuts.eligible, 2);
  const [raw, recent] = quality.boards;
  assert.deepEqual(raw.debuts, {top: 1, share: 0.5, stillTop: 1, retention: 1, noReturn: 1, stillTopNoReturn: 1});
  assert.equal(recent.debuts.top, 1);
  assert.equal(recent.debuts.retention, 0);
  assert.deepEqual(quality.end, {asOf: "2000-01-06", pools: 1, entrants: 5});
  assert.deepEqual(raw.end, {active: 5, seats: 2, thin: 1, thinShare: 0.5, idle: 1, idleShare: 0.5});
  assert.deepEqual(recent.end, {active: 2, seats: 1, thin: 0, thinShare: 0, idle: 0, idleShare: 0});
  assert.doesNotMatch(JSON.stringify(report), /lab:|private-meta|internal/);
});

test("diagnostics leave training, forecasts, display calls and unrequested reports unchanged", () => {
  function run(quality) {
    const log = {};
    let calls = 0;
    const displays = [{id: "shown", explain(row) { calls++; return {score: row.rating, active: true}; }}];
    const report = study(season, quality, [{id: "base", model: model(log), displays}, {id: "other", model: model()}]);
    return {log, calls, report};
  }
  const plain = run(), observed = run(settings);
  assert.equal(observed.log.observations, 5);
  assert.equal(observed.calls, 10);
  delete observed.report.protocol.quality;
  for (const row of observed.report.cases) {
    delete row.quality;
    delete row.groups.crossClassDebut;
  }
  assert.deepEqual(observed, plain);
  const variant = structuredClone(season);
  const entries = variant.races.at(-1).classifications[0].entries;
  for (const entry of entries) entry.position = 3 - entry.position;
  assert.deepEqual(study(variant, settings).cases[0].quality, study(season, settings).cases[0].quality);
});

test("a follow-up includes that day's last return, never the final forecast date", () => {
  const input = source([[0, "abc"], [1, "da"], [2, "ef"], [3, "da"], [3, "cd"], [4, "ab"]]);
  const {quality} = study(input, {...settings, minimumPool: 4}).cases[0];
  assert.equal(quality.debuts.eligible, 1);
  const [raw] = quality.boards;
  assert.equal(raw.debuts.top, 1);
  assert.equal(raw.debuts.stillTop, 0);
  assert.equal(raw.debuts.noReturn, 0);
  assert.equal(raw.debuts.retention, 0);
});

test("weighted starts reach quality displays only as finite nonnegative values", () => {
  const measure = effectiveStarts => study(season, {...settings, displays: [{id: "weighted", explain(row) {
    assert.ok(Object.isFrozen(row));
    assert.equal(row.effectiveStarts, effectiveStarts);
    return {score: row.rating, active: true};
  }}]}, ["a", "b"].map(id => ({id, model: model({effectiveStarts})})));
  for (const n of [0, 1.25]) measure(n);
  for (const n of [-1, NaN, Infinity, "1", null]) assert.throws(() => measure(n), /effective starts/);
});

test("private membership filters do not alter learning or expose membership", () => {
  const before = study(season, settings);
  const after = study(season, {...settings, include: id => id !== "lab:m"});
  assert.deepEqual(before.cases[0].evaluation, after.cases[0].evaluation);
  assert.equal(after.protocol.quality.filtered, true);
  assert.equal(after.cases[0].quality.end.pools, 0);
  assert.equal(after.cases[0].quality.debuts.eligible, 0);
  const [board] = after.cases[0].quality.boards;
  assert.equal(board.end.idleShare, null);
  assert.equal(board.debuts.retention, null);
  assert.equal(board.debuts.share, null);
  assert.doesNotMatch(JSON.stringify(after), /lab:|private-meta/);
});

test("cross-class forecasts use preceding target dates and the original classes under pooling", () => {
  const data = source([[0, "ab", "A"], [1, "cd", "A"], [1, "ef", "B"], [1, "ce", "B"],
    [2, "be", "B"], [3, "ea", "A"]]);
  const report = study(data, {...settings, minimumPool: 2}, [
    {id: "separate", model: model()}, {id: "shared", model: model(), options: {pools: {A: "all", B: "all"}}},
  ]);
  const [a, b] = report.cases;
  for (const row of [a, b]) {
    assert.equal(row.groups.crossClassDebut.pairs, 2);
    assert.equal(row.groups.crossClassDebut.races, 2);
  }
  assert.equal(a.quality.end.pools, 2);
  assert.equal(a.quality.end.entrants, 8);
  assert.equal(b.quality.end.pools, 1);
  assert.equal(b.quality.end.entrants, 6);
});

test("disabled secondary boards create neither debutants nor duplicate movement", () => {
  const data = source([[0, "ab"], [1, "ab"], [1, "ac"], [2, "ba"], [4, "ba"]]);
  data.races[2].classifications[0].kind = "speed";
  const options = {selected: true, includeSpeed: true};
  const adapter = {create: rankingVariant};
  const {cases: [off, on]} = study(data, {...settings, minimumPool: 2}, [
    {id: "off", model: adapter, options}, {id: "on", model: adapter, options, params: {speedWeight: 1}},
  ]);
  assert.equal(off.quality.end.entrants, 2);
  assert.equal(off.quality.moves.count, 4);
  assert.equal(on.quality.end.entrants, 3);
  assert.equal(on.quality.moves.count, 5);
  assert.equal(on.quality.debuts.eligible, 1);
});

test("invalid settings, incomplete model states and malformed displays fail clearly", () => {
  for (const value of [null, true, {thinStart: 1}, {topFraction: 1.1}, {minimumPool: 0}, {idleDays: -1},
    {followupDays: 0.5}, {thinStarts: "1"}, {include: 1}, {include: () => 1}, {displays: [{}]},
    {displays: [{id: "raw", explain() {}}]}]) {
    assert.throws(() => study(season, value), /quality/i);
  }
  const missing = {create: () => ({observePeriod() {}, snapshot: () => ({predicts: () => 0.5})})};
  assert.throws(() => study(season, settings, [{id: "a", model: missing}, {id: "b", model: model()}]), /standing/);
  assert.throws(() => study(season, {...settings, displays: [{id: "oops", explain: () => ({score: NaN})}]}), /finite/);
});

test("a shared period counts one movement per entrant across overlapping simultaneous fields", () => {
  const data = buildSeason([
    {day: 0, fields: [field("abc")]},
    {day: 1, fields: [field("ab"), {...field("bc"), field_id: "second"}]},
    {day: 2, fields: [field("ac")]},
  ], "demo");
  const adapter = {create: rankingVariant};
  const cases = [{id: "baseline", model: adapter}, {id: "other", model: adapter}];
  const compare = () => study(data, {...settings, minimumPool: 3, topFraction: 1, thinStarts: 2}, cases).cases[0].quality;
  const quality = compare();
  assert.equal(quality.moves.count, 3);
  assert.equal(quality.boards[0].end.thin, 3);
  data.races[1].classifications.reverse();
  assert.deepEqual(compare(), quality);
});

test("fractional cutoffs preserve integer seat counts, and no active entrants give null fractions", () => {
  const data = buildSeason([
    {day: 0, fields: [{...field(""), finish: Array.from({length: 100}, (_, i) => ({racer_id: "r" + i, place: i + 1}))}]},
    {day: 1, fields: [field("ab")]},
  ], "demo");
  const {quality} = study(data, {topFraction: 0.07, displays: [
    {id: "hidden", explain: () => ({score: 0, active: false})},
  ]}).cases[0];
  assert.equal(quality.end.entrants, 100);
  assert.equal(quality.boards[0].end.seats, 7);
  assert.equal(quality.boards[1].end.seats, 0);
  assert.equal(quality.boards[1].end.thinShare, null);
});

test("an observation cannot use activity from a future date", () => {
  const invalid = {create: () => ({
    observePeriod() {},
    snapshot: () => ({standing: () => ({rating: 1500, events: 1, last_raced: "2099-12-31"}), predicts: () => 0.5}),
  })};
  assert.throws(() => study(season, settings, [{id: "bad", model: invalid}, {id: "ok", model: model()}]), /last_raced/);
});
