import test from "node:test";
import assert from "node:assert/strict";
import {prepareStudy, rankingVariant, rankSeason} from "../lib/research.js";
import {parseDataset} from "../lib/race-data.js";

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

// A championship runs 10–12 January. A club race falls on its second day.
const calendar = championship => season([
  {id: "opener", date: "2026-01-01", order: "abcd"},
  {id: "championship", date: "2026-01-10", date_end: "2026-01-12", order: championship},
  {id: "club-night", date: "2026-01-11", order: "bacd"},
]);

test("a race cannot inform forecasts for dates before it finished", () => {
  function clubForecasts(championship) {
    const seen = [];
    prepareStudy(calendar(championship), {evaluateFrom: "2026-01-11"}).run({create(params) {
      const state = rankingVariant(params);
      return {...state, snapshot(field, date) {
        const snapshot = state.snapshot(field, date);
        if (date === "2026-01-11") seen.push(snapshot.predicts("club:a", "club:d"));
        return snapshot;
      }};
    }});
    return seen;
  }
  const forecast = clubForecasts("abcd");
  assert.equal(forecast.length, 1);
  assert.deepEqual(forecast, clubForecasts("dcba"));
});

test("multi-day races take their final day, and single-day races keep their date", () => {
  const {races} = parseDataset(calendar("abcd"), {minimumDays: 1});
  assert.deepEqual(races.map(r => [r.event, r.date]),
    [["opener", "2026-01-01"], ["club-night", "2026-01-11"], ["championship", "2026-01-12"]]);
  assert.equal(rankSeason(calendar("abcd")).ratings[0].as_of, "2026-01-12");
});

test("an end date before the start is rejected", () => {
  assert.throws(() => parseDataset(season([
    {id: "backwards", date: "2026-01-10", date_end: "2026-01-09", order: "abcd"},
  ]), {minimumDays: 1}), /end date/);
});
