import {test} from "node:test";
import assert from "node:assert/strict";
import {Ranking, winChance} from "@madlab/racerank/algorithm";
import {rankingVariant, rankSeason, prepareStudy, compareInterpretations} from "@madlab/racerank-lab/research";
import {buildSeason} from "../lib/write-orr.js";
import {parseDataset} from "../lib/race-data.js";
import {ratingPeriods} from "../lib/periods.js";

const order = ids => [...ids].map((racer_id, i) => ({racer_id, place: i + 1}));
const field = (id, ids) => ({field_id: id, pool_id: "pro", finish: order(ids)});
function example() {
  return buildSeason([
    {day: 0, fields: [field("leg-b", "bca"), field("leg-a", "abc")]},
    {day: 2, fields: [field("final", "abc")]},
  ], "demo");
}

test("a single inherited class survives mixed declarations", () => {
  const source = example();
  source.season.classes = source.races[1].classes;
  delete source.races[0].classes;
  for (const table of source.races[0].classifications) delete table.class;
  const parse = () => parseDataset(source, {minimumDays: 1, selected: true}).races.map(r => r.pool);
  assert.deepEqual(parse(), ["pro", "pro", "pro"]);
  source.season.classes.push({id: "sport", name: "Sport"});
  assert.throws(parse, /missing class/);
});

test("simultaneous fields use one prior and attendance regardless of their file order", () => {
  const source = example();
  const before = rankSeason(source);
  source.races[0].classifications.reverse();
  assert.deepEqual(rankSeason(source), before);
  const board = before.ratings[0];
  assert.equal(board["x-lab-profile"].rules.rating.age_half_life_years, null);
  assert.ok(board.entries.every(row => row.values.events === 2));
  const changed = rankSeason(source, undefined, {rating: {age_half_life_years: 4}});
  assert.equal(changed.ratings[0]["x-lab-profile"].anchor, board.as_of);
  assert.notEqual(changed.ratings[0].entries[0].values.rating.value, board.entries[0].values.rating.value);
});

test("selected legs can be sequenced with separate or shared attendance", () => {
  const source = example();
  const [b, a] = source.races[0].classifications;
  a["x-ore-period"] = 1;
  b["x-ore-period"] = 2;
  const selected = () => rankSeason(source, undefined, {selected: true}).ratings[0];
  const steps = selected();
  assert.ok(steps.entries.every(row => row.values.events === 3));
  assert.ok(rankSeason(source).ratings[0].entries.every(row => row.values.events === 2));
  a["x-ore-attendance"] = "round";
  assert.throws(selected, /attendance/);
  b["x-ore-attendance"] = "round";
  const shared = selected();
  assert.ok(shared.entries.every(row => row.values.events === 2));
  const scores = board => board.entries.map(row => row.values.score.value);
  assert.deepEqual(scores(steps), scores(shared));
  [a["x-ore-period"], b["x-ore-period"]] = [2, 1];
  assert.notDeepEqual(scores(selected()), scores(shared));
  b["x-ore-period"] = 0;
  assert.throws(selected, /period/);
});

test("same-date rounds keep calendar order, and fields use the same periods in both study paths", () => {
  const source = example();
  const calendar = structuredClone(source);
  calendar.races[1].event.date = calendar.races[0].event.date;
  calendar.season.rounds.reverse();
  const set = parseDataset(calendar, {minimumDays: 1});
  assert.deepEqual(ratingPeriods(set.races).map(p => p.races.map(r => r.event)), [["r2"], ["r1", "r1"]]);
  for (const t of source.races[0].classifications) t["x-ore-period"] = 1;
  const options = {selected: true};
  const model = {create: rankingVariant};
  const study = prepareStudy(source, options);
  assert.throws(() => study.run({create: () => ({observe() {}})}), /observePeriod/);
  const result = study.run(model);
  const [first, second] = compareInterpretations({target: {source, options},
    cases: [{id: "primary", model}, {id: "repeat", model}]}).cases;
  assert.equal(first.training.fields, 2);
  assert.equal(first.training.periods, 1);
  assert.deepEqual(first.evaluation, result.evaluation);
  assert.deepEqual(first.evaluation, second.evaluation);
});

test("newcomers use the same pre-period state for forecast and training", () => {
  const model = rankingVariant();
  const rank = new Ranking(model.profile.rules);
  for (const [date, ids] of [["2024-11-15", "ab"], ["2025-11-01", "ac"]]) {
    const rows = order(ids).map(({racer_id: id, place}) => ({id, place}));
    model.observe(rows, date);
    rank.addEvent({date, finish: rows.map(r => [r.id, r.place])});
  }
  const date = "2025-12-01";
  const snap = model.snapshot([{id: "a"}, {id: "d"}], date);
  const a = rank.prior("a", date), d = rank.prior("d", date);
  assert.notEqual(d.rating, 1500);
  assert.equal(snap.standing("d").rating, d.rating);
  assert.equal(snap.predicts("a", "d"), winChance(a.rating, a.rd, d.rating, d.rd, rank.rules));
});

test("an age anchor discounts older results and leaves later study days at full weight", () => {
  const anchor = "2026-04-01", rating = {age_half_life_years: 1};
  const study = rankingVariant({rating, anchor});
  const manual = new Ranking(study.profile.rules);
  for (const date of ["2025-04-01", anchor, "2026-04-03"]) {
    const field = [{id:"a",place:1}, {id:"b",place:2}];
    study.observe(field, date);
    manual.addEvent({date, fields:[{stage:"finish",order:[["a",1],["b",2]]}]},
      date === "2025-04-01" ? anchor : date);
    assert.deepEqual(study.rows(date), manual.leaderboard(date));
  }
  assert.throws(() => rankingVariant({rating, anchor:"2026-02-30"}), /anchor/);
});
