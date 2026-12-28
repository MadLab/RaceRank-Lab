import test from "node:test";
import {execFile} from "node:child_process";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {promisify} from "node:util";
import assert from "node:assert/strict";
import {compareInterpretations, prepareStudy, rankingVariant, rankSeason} from "../lib/research.js";
import {studyGlicko} from "../lib/glicko-study.js";
import {replayHistory} from "../lib/replay-history.js";
import {replay} from "../lib/replay.js";
import {chessGames} from "../lib/orr.js";
import {parseDataset, priorOrders} from "../lib/race-data.js";
import {benchmark} from "../lib/benchmark.js";
import {benchmarkTimeline} from "../lib/benchmark-window.js";

const people = ["a", "b", "c", "d"];
function season(events) {
  return {
    season: {orr: "0.7", kind: "season", calendar: {id: "club", name: "Club"}, season: {id: "2026"},
      rounds: events.map(({id, date}) => ({id, event: id, date, status: "run"}))},
    races: events.map(({id, date, date_end, order}) => ({orr: "0.7", kind: "race",
      event: {id, date, ...(date_end && {date_end}), name: id, sport: "drone-racing"},
      classes: [{id: "open", name: "Open"}], participants: people.map(id => ({id, ref: "club:" + id})),
      classifications: [{id: "finish", kind: "finish", class: "open",
        entries: [...order].map((id, i) => ({participant: id, position: i + 1}))}]})),
  };
}

// A championship runs 10–12 January. Other races fall on its second and last days, and the day after.
const calendar = (championship, club) => season([
  {id: "opener", date: "2026-01-01", order: "abcd"},
  {id: "championship", date: "2026-01-10", date_end: "2026-01-12", order: championship},
  {id: "club-night", date: "2026-01-11", order: club},
  {id: "last-day", date: "2026-01-12", order: "acbd"},
  {id: "next-day", date: "2026-01-13", order: "abcd"},
]);

// Forecasts of a beating d on one date, with a given championship and club night order.
function forecasts(date, championship, club, evaluateFrom = "2026-01-10") {
  const seen = [];
  prepareStudy(calendar(championship, club), {evaluateFrom}).run({create(params) {
    const state = rankingVariant(params);
    return {...state, snapshot(field, on) {
      const snapshot = state.snapshot(field, on);
      if (on === date) seen.push(snapshot.predicts("club:a", "club:d"));
      return snapshot;
    }};
  }});
  return seen;
}

test("a multi-day race cannot inform forecasts for races held before it finished", () => {
  const forecast = forecasts("2026-01-11", "abcd", "bacd");
  assert.equal(forecast.length, 1);
  assert.deepEqual(forecast, forecasts("2026-01-11", "dcba", "bacd"));
  assert.deepEqual(forecasts("2026-01-12", "abcd", "bacd"), forecasts("2026-01-12", "dcba", "bacd"));
});

test("races held during a multi-day race cannot inform its forecast", () => {
  const forecast = forecasts("2026-01-10", "abcd", "abcd");
  assert.equal(forecast.length, 1);
  assert.deepEqual(forecast, forecasts("2026-01-10", "abcd", "dcba"));
});

test("a multi-day race informs forecasts from the day after it finished", () => {
  assert.equal(forecasts("2026-01-13", "abcd", "bacd").length, 1);
  assert.notDeepEqual(forecasts("2026-01-13", "abcd", "bacd"), forecasts("2026-01-13", "dcba", "bacd"));
});

test("every comparison model waits for a multi-day race to finish", () => {
  const days = Array.from({length: 12}, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  // The championship runs from day 10 to day 12, the last three days, which are held out.
  const reports = ["abcd", "dcba"].map(championship => benchmark(parseDataset(season([
    ...days.map((date, i) => ({id: "race-" + i, date, order: ["abcd", "bacd", "acbd"][i % 3]})),
    {id: "championship", date: days[9], date_end: days[11], order: championship},
  ])), {league: true, details: true}).races);
  const daily = races => races.filter(r => !r.id.includes("championship"))
    .map(r => r.pairs.map(p => [p.a, p.b, p.probabilities]).sort());
  assert.equal(daily(reports[0]).length, 3);
  assert.deepEqual(daily(reports[0]), daily(reports[1]));
});

test("settings are not chosen from a race that finishes in the held-out period", () => {
  const events = Array.from({length: 12}, (_, i) => ({id: "race-" + i,
    date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), order: ["abcd", "bacd", "acbd"][i % 3]}));
  const candidates = ["abcd", "dcba"].map(order => benchmark(parseDataset(season([...events,
    {id: "championship", date: "2026-01-08", date_end: "2026-01-11", order}])), {league: true}).models.map(m => m.candidates));
  assert.deepEqual(candidates[0], candidates[1]);
});

test("rankings follow the finishing dates", () => {
  assert.equal(rankSeason(calendar("abcd", "bacd")).ratings[0].as_of, "2026-01-13");
  const last = calendar("abcd", "bacd");
  last.season.rounds.length = last.races.length = 3;
  assert.equal(rankSeason(last).ratings[0].as_of, "2026-01-12");
});

test("the timeline counts a multi-day meeting once it has finished", () => {
  const {races} = parseDataset(calendar("abcd", "bacd"), {minimumDays: 1});
  assert.deepEqual(races.map(r => [r.event, r.date, r.endDate]), [["opener", "2026-01-01", undefined],
    ["championship", "2026-01-10", "2026-01-12"], ["club-night", "2026-01-11", undefined],
    ["last-day", "2026-01-12", undefined], ["next-day", "2026-01-13", undefined]]);
  const plan = {evaluation: "2026-01-11"};
  const before = races.filter(r => !["opener", "last-day"].includes(r.event));
  const {pairs, rematches} = benchmarkTimeline(before, plan);
  // Club night falls during the championship and repeats no meeting. The day after repeats all six.
  assert.deepEqual({pairs, rematches}, {pairs: 12, rematches: 6});
});

test("interpretation studies wait for a multi-day race to finish", () => {
  function run(championship, rounds) {
    const source = calendar(championship, "bacd");
    source.season.rounds.length = source.races.length = rounds;
    return compareInterpretations({target: {source}, evaluateFrom: "2026-01-11",
      cases: ["one", "two"].map(id => ({id, model: {create: rankingVariant}}))}).cases;
  }
  // Four rounds end on the championship's last day. The fifth is the day after.
  assert.deepEqual(run("abcd", 4), run("dcba", 4));
  assert.notDeepEqual(run("abcd", 5), run("dcba", 5));
});

test("an end date before the start is rejected", () => {
  assert.throws(() => parseDataset(season([
    {id: "backwards", date: "2026-01-10", date_end: "2026-01-09", order: "abcd"},
  ]), {minimumDays: 1}), /end date/);
});

test("rolling Glicko windows choose settings from finished races", () => {
  const events = Array.from({length: 40}, (_, i) => ({id: "race-" + i,
    date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), order: ["abcd", "bacd", "acbd"][i % 3]}));
  // The first test window opens on day 22. This race starts before it and ends after every window.
  const windows = ["abcd", "dcba"].map(order => studyGlicko(parseDataset(season([...events,
    {id: "long", date: events[19].date, date_end: "2026-03-01", order}])), "Test").windows);
  for (const id of ["glicko1", "glicko2"]) {
    assert.deepEqual(windows[0][0][id].settings, windows[1][0][id].settings);
    assert.deepEqual(windows[0][0][id].validation, windows[1][0][id].validation);
  }
});

test("replay history policies use finishing dates", () => {
  const {races} = parseDataset(season([
    {id: "opener", date: "2025-12-01", order: "abcd"},
    {id: "new-year", date: "2025-12-31", date_end: "2026-01-02", order: "dcba"},
    {id: "club-night", date: "2026-01-05", order: "abcd"},
    {id: "next-year", date: "2027-02-01", order: "abcd"},
  ]), {minimumDays: 1});
  function learned(history) {
    let seen;
    const model = {create() {
      seen = [];
      return {snapshot: () => ({predicts: () => 0.5}), observePeriod(fields, date) { seen.push([fields[0].event, date]); }};
    }};
    replay(races, replayHistory(model, races, history), {}, {tuneFrom: 0, evaluateFrom: 0});
    return seen;
  }
  // Entering 2027 replays the previous year, which now includes the race that finished in it.
  assert.deepEqual(learned({previousYears: 1}), [["new-year", "2026-01-02"], ["club-night", "2026-01-05"], ["next-year", "2027-02-01"]]);
  assert.deepEqual(learned({connected: true}).map(([event]) => event), ["opener", "new-year", "club-night", "next-year"]);
});

test("a prior order counts only once its race has finished", () => {
  const race = (id, day, endDay) => ({id, pool: "open", day, ...(endDay && {endDay}), qualifying: [["a", 1], ["b", 2]],
    field: [{id: "a", place: 1}, {id: "b", place: 2}]});
  assert.equal(priorOrders([race("one", 1), race("long", 2, 9), race("last", 5)], "qualifying", 5), 1);
});

test("a comparison rejects different finishing dates, and chess needs one date per game", () => {
  const target = calendar("abcd", "bacd"), source = structuredClone(target);
  delete source.races[1].event.date_end;
  const model = {create: rankingVariant};
  assert.throws(() => compareInterpretations({target: {source: target}, evaluateFrom: "2026-01-11",
    cases: [{id: "one", model}, {id: "two", model, source}]}), /different or ambiguous dates/);
  assert.throws(() => chessGames(season([{id: "game", date: "2026-01-01", date_end: "2026-01-02", order: "ab"}])), /its own date/);
});

test("a comparison counts meetings once the race has finished", () => {
  const source = season([
    {id: "opener", date: "2026-01-01", order: "ab"},
    {id: "championship", date: "2026-01-10", date_end: "2026-01-12", order: "abcd"},
    {id: "club-night", date: "2026-01-11", order: "abcd"},
  ]);
  const {groups} = compareInterpretations({target: {source}, evaluateFrom: "2026-01-10",
    cases: ["one", "two"].map(id => ({id, model: {create: rankingVariant}}))}).cases[0];
  // Only a and b have met before. Club night doesn't know the championship's meetings yet.
  assert.deepEqual([groups.firstMeeting.pairs, groups.repeatMeeting.pairs], [10, 2]);
});

test("offline runners receive finishing days", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lab-"));
  try {
    const source = calendar("abcd", "bacd"), {races} = parseDataset(source, {minimumDays: 1});
    const day = races.find(r => r.date === "2026-01-11").day;
    const rows = races.map(({day, endDay, pool, field}) => ({day, ...(endDay !== undefined && {endDay}), pool,
      finish: field.map(({id, place}) => [id, place])}));
    const run = async rows => {
      const file = join(dir, "targets.json");
      await writeFile(file, JSON.stringify({from: day, expected: {races: 1, pairs: 6}, races: rows}));
      const {stdout} = await promisify(execFile)(process.execPath,
        [fileURLToPath(new URL("../tools/offline/springrank.mjs", import.meta.url)), file]);
      return JSON.parse(stdout).evaluation;
    };
    // Club night is forecast during the championship, so reversing the championship changes nothing.
    const first = rows.slice(0, 3), reversed = structuredClone(first);
    reversed[1].finish = reversed[1].finish.toReversed().map(([id], i) => [id, i + 1]);
    assert.equal(first[1].endDay, first[1].day + 2);
    assert.deepEqual(await run(first), await run(reversed));
  } finally {
    await rm(dir, {recursive: true});
  }
});

test("time away is counted from the last day of a race", () => {
  const source = season([
    {id: "opener", date: "2026-01-01", order: "abcd"},
    {id: "championship", date: "2026-01-10", date_end: "2026-01-12", order: "abcd"},
    {id: "next-day", date: "2026-01-13", order: "abcd"},
  ]);
  for (const race of source.races) race.classifications.push({...race.classifications[0], id: "qualifying", kind: "qualifying"});
  for (const order of ["finish", "qualifying"]) {
    const {groups} = compareInterpretations({target: {source, order}, evaluateFrom: "2026-01-13", inactiveDays: 1,
      cases: ["one", "two"].map(id => ({id, model: {create: rankingVariant}}))}).cases[0];
    assert.equal(groups.recent.pairs, 6, order);
  }
});

test("an invalid end date is rejected", () => {
  assert.throws(() => parseDataset(season([
    {id: "typo", date: "2026-01-10", date_end: "2026-02-31", order: "abcd"},
  ]), {minimumDays: 1}), /valid YYYY-MM-DD/);
});
