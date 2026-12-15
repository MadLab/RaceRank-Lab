import {test} from "node:test";
import assert from "node:assert/strict";
import {Ranking} from "@madlab/racerank/algorithm";
import {compareInterpretations, prepareStudy, rankingVariant} from "@madlab/racerank-lab/research";
import {buildSeason} from "../lib/write-orr.js";
import {parseDataset, priorOrders} from "../lib/race-data.js";
import {observePeriod, ratingPeriods} from "../lib/periods.js";
import {runStudy} from "../lib/studies.js";

const entries = ids => [...ids].map((racer_id, i) => ({racer_id, place: i + 1}));
const order = ids => [...ids].map((id, i) => ["lab:" + id, i + 1]);
const field = (field_id, finish, qualifying) =>
  ({field_id, pool_id: "open", finish: entries(finish), qualifying: entries(qualifying)});
const model = {create: rankingVariant};

function example(kind, days) {
  const source = buildSeason(days.map((fields, day) => ({day, fields})), "demo");
  if (kind === "speed") for (const race of source.races) {
    for (const table of race.classifications) if (table.kind === "qualifying") table.kind = kind;
  }
  return source;
}

for (const kind of ["speed", "qualifying"]) {
  const options = {selected: true, includeSpeed: kind === "speed", includeQualifying: kind === "qualifying"};
  const weight = kind + "Weight";
  test(kind + " targets use full recorded rosters with no finish substitution or same-day learning", () => {
    const source = example(kind, [
      [field("early", "", "abc")],
      [field("paired", "de", "abc"), field("standalone", "", "ab")],
      [field("later", "ba", "")],
    ]);
    const original = structuredClone(source);
    const compare = () => compareInterpretations({target: {source, order: kind}, cases: [
      {id: "off", model, options, params: {[weight]: 0}},
      {id: "on", model, options, params: {[weight]: 1}},
    ], quality: {minimumPool: 2}});
    const report = compare();
    assert.deepEqual(source, original);
    assert.equal(report.protocol.order, kind);
    assert.equal(report.protocol.through, source.races[1].event.date);
    const [off, on] = report.cases;
    assert.equal(off.evaluation.accuracy, 0.5);
    assert.equal(on.evaluation.accuracy, 1);
    assert.equal(on.evaluation.races, 2);
    assert.equal(on.evaluation.pairs, 4);
    assert.equal(on.groups.repeatMeeting.pairs, 4);
    assert.equal(on.training.fields, 1);
    assert.equal(on.training[kind + "Only"], 1);
    assert.equal(on.quality.end.entrants, 3);
    for (const table of source.races[1].classifications) if (table.kind === kind) {
      for (const row of table.entries) row.position = table.entries.length + 1 - row.position;
    }
    const changed = compare().cases[1];
    assert.equal(changed.evaluation.accuracy, 0);
    assert.deepEqual(changed.training, on.training);
    assert.deepEqual(changed.quality, on.quality);
  });

  test(kind + " targets retain ordinary status filtering and leave training options alone", () => {
    const source = example(kind, [[field("earlier", "ab", "ba")], [field("final", "cd", "abc")]]);
    source.races[1].classifications.find(t => t.kind === kind).entries[2].status = "dq";
    const compare = order => compareInterpretations({target: {source, order}, cases: [
      {id: "a", model, params: {[weight]: 1}}, {id: "b", model},
    ]});
    const [a] = compare(kind).cases;
    assert.equal(a.evaluation.accuracy, 1);
    assert.equal(a.evaluation.pairs, 1);
    assert.equal(a.training[kind], 0);
    assert.deepEqual(compare("finish"), compare(undefined));
    assert.throws(() => compare("other"), /target order/);
    assert.throws(() => compare(kind === "speed" ? "qualifying" : "speed"), /at least two/);
  });

  test(kind + " can train before the first finish without becoming a target or revealing same-day results", () => {
    const source = example(kind, [
      [field("earlier", "", "abc")],
      [field("trial", "", "bac"), field("final", "ab", "cba")],
    ]);
    const [first] = source.races[0].classifications;
    first["x-ore-period"] = 3;
    const {races} = parseDataset(source, {...options, minimumDays: 1});
    assert.deepEqual(races[0].field, []);
    assert.equal(races[0].trainingOnly, true);
    assert.equal(races[0].period, 3);
    assert.deepEqual(races[0][kind], order("abc"));
    assert.equal(priorOrders(races, kind, 1), 1);
    const compare = () => compareInterpretations({target: {source, options}, cases: [
      {id: "off", model, params: {[weight]: 0}}, {id: "on", model, params: {[weight]: 1}},
    ]});
    const before = compare();
    const [off, on] = before.cases;
    const study = runStudy({races}, {version: 1, id: "earlier", question: "Does the earlier order help?",
      baseline: "off", testFrom: races.at(-1).date, cases: [{id: "off"}, {id: "on", settings: {[weight]: 1}}]});
    assert.equal(study.dataset[kind + "Only"], 2);
    assert.deepEqual(study.results[1].evaluation, on.evaluation);
    assert.equal(off.evaluation.accuracy, 0.5);
    assert.equal(on.evaluation.accuracy, 1);
    assert.equal(on.training.fields, 1);
    assert.equal(on.training[kind], 1);
    assert.equal(on.training[kind + "Only"], 1);
    assert.equal(on.training[kind === "speed" ? "qualifyingOnly" : "speedOnly"], undefined);
    assert.equal(on.evaluation.races, 1);
    assert.equal(on.evaluation.pairs, 1);
    assert.equal(on.groups.repeatMeeting.pairs, 0);
    assert.equal(on.groups.debut.pairs, 1);
    for (const table of source.races[1].classifications) if (table.kind === kind) {
      for (const entry of table.entries) entry.position = 4 - entry.position;
    }
    assert.deepEqual(compare(), before);
    assert.deepEqual(prepareStudy(source, options).run(model, {[weight]: 1}).evaluation, on.evaluation);
    assert.throws(() => compareInterpretations({target: {source, options}, evaluateFrom: source.races[0].event.date,
      cases: [{id: "a", model}, {id: "b", model}]}), /finish date/);
    first["x-ore-heats"] = [];
    assert.throws(() => prepareStudy(source, options), /primary participant order/);
  });

  test(kind + " preserves an independent roster and groups simultaneous fields without extra appearances", () => {
    const source = example(kind, [[field("first", "ab", "cd"), field("second", "z", "abc")]]);
    const {races} = parseDataset(source, {...options, minimumDays: 1});
    assert.deepEqual(races[0][kind], order("cd"));
    assert.deepEqual(races[1].field, []);
    assert.equal(races[1].trainingOnly, true);
    const periods = ratingPeriods(races);
    assert.equal(periods.length, 1);
    const [period] = periods;
    for (const factor of [0, 0.5, 1]) {
      const state = rankingVariant({[weight]: factor});
      observePeriod(state, period);
      const expected = new Ranking(state.profile.rules);
      const fields = [{stage: "finish", order: order("ab")}];
      if (factor) for (const ids of ["cd", "abc"]) fields.push({stage: "speed", order: order(ids)});
      expected.addEvent({date: period.date, fields});
      assert.deepEqual(state.rows(period.date), expected.leaderboard(period.date));
      assert.equal(state.rows(period.date).length, factor ? 4 : 2);
      assert.ok(state.rows(period.date).every(r => r.events === 1));
    }
  });

  test(kind + " with zero weight opens no attendance on a standalone leg", () => {
    const source = example(kind, [[field("first", "", "ab"), field("second", "bc", "")]]);
    for (const [i, t] of source.races[0].classifications.entries()) {
      t["x-ore-period"] = i + 1;
      t["x-ore-attendance"] = "round";
    }
    const {races} = parseDataset(source, {...options, minimumDays: 1});
    const [first, next] = ratingPeriods(races);
    const state = rankingVariant({[weight]: 0});
    observePeriod(state, first);
    assert.deepEqual(state.rows(first.date), []);
    observePeriod(state, next);
    assert.deepEqual(state.rows(next.date).map(r => [r.pilot, r.events]), [["lab:b", 1], ["lab:c", 1]]);
  });
}

test("unselected qualifying still uses the recorded finish roster", () => {
  const source = example("qualifying", [[field("trial", "", "cb"), field("final", "ab", "cab")]]);
  const {races} = parseDataset(source, {includeQualifying: true, minimumDays: 1});
  assert.equal(races.length, 1);
  assert.deepEqual(races[0].qualifying, [["lab:a", 2], ["lab:b", 3]]);
});
