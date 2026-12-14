import assert from "node:assert/strict";
import test from "node:test";
import {unzipSync, zipSync} from "fflate";
import {openCollection, rounds, chessGames} from "../lib/orr.js";
import {parseDataset} from "../lib/race-data.js";
import {packSeason} from "../lib/write-orr.js";
import {readCollection} from "../lib/dataset.js";

function fixture() {
  const season = {orr: "0.4", kind: "season", series: {id: "cup", name: "Cup"}, season: {id: "2025"}, rounds: []};
  const races = [];
  for (let i = 1; i <= 5; i++) {
    const id = "event-" + i;
    season.rounds.push({id: "round-" + i, status: "run", event: id, date: "2025-01-0" + i});
    const participants = ["a", "b", "c"].map((key, j) => ({id: "p" + (i + j), ref: "club:" + key}));
    const entries = participants.map((p, j) => ({participant: p.id, position: j + 1}));
    entries[2].status = "dq";
    races.push({orr: "0.4", kind: "race", event: {id, name: id, date: season.rounds.at(-1).date, sport: "cycling"},
      participants, classifications: [{id: "results", kind: "official", published: true, entries}]});
  }
  return {season, races};
}
const loose = (name, doc) => ({name, bytes: Buffer.from(JSON.stringify(doc))});
const archive = bytes => openCollection([{name: "test.zip", bytes}]);

test("loose files and an ORR collection replay the same five days without Lab extensions", async () => {
  const source = fixture();
  source.season.rounds.push({id: "future", status: "planned"}, {id: "rain", status: "cancelled"});
  const files = [source.season, ...source.races].map((doc, i) => loose(i + ".json", doc));
  const data = parseDataset(await openCollection(files.reverse()));
  assert.deepEqual(data, parseDataset(await archive(await packSeason(source))));
  assert.equal(data.races.length, 5);
  for (const race of data.races) assert.deepEqual(race.field.map(r => r.id), ["club:a", "club:b"]);
});

test("finish takes precedence, superseded orders are ignored and ties survive", () => {
  const source = fixture();
  const tables = source.races[0].classifications;
  tables.push({...tables[0], id: "old", kind: "finish"},
    {id: "final", kind: "finish", published: true, supersedes: "old",
      entries: [{participant: "p1", position: 1}, {participant: "p2", position: 1}]});
  assert.deepEqual(parseDataset(source).races[0].field.map(r => r.place), [1, 1]);
  tables.push({...tables[2], id: "other"});
  assert.throws(() => parseDataset(source), /ambiguous/);
});

test("incomplete seasons and unverifiable identities fail before benchmarking", () => {
  const source = fixture();
  delete source.races[0].participants[0].ref;
  assert.throws(() => parseDataset(source), /stable ORR ref/);
  source.races.pop();
  assert.throws(() => rounds(source), /round-5/);
  source.season.rounds.pop();
  source.races[0].event.date = "2026-02-30";
  assert.throws(() => rounds(source), /YYYY-MM-DD/);
});

test("reject non-ORR data and corrupted manifest members", async () => {
  await assert.rejects(openCollection([loose("old.json", {events: []})]), /ORR/);
  const files = unzipSync(await packSeason(fixture()));
  files["races/1.orr.json"][0] = 0;
  await assert.rejects(archive(zipSync(files)), /Missing or changed file/);
});

test("separate classes on the same date keep their own fields", () => {
  const source = fixture();
  const race = source.races[0];
  race.classes = [{id: "junior"}, {id: "open"}];
  race.classifications = race.classes.map(({id}) => ({...race.classifications[0], id, class: id}));
  const [a, b] = parseDataset(source).races;
  assert.equal(a.day, b.day);
  assert.notEqual(a.pool, b.pool);
});

test("all shipped ORR collections retain the reference field counts", async () => {
  for (const [name, count] of [["sample", 84], ["examples/f1-full", 399], ["examples/f1-recent", 68], ["examples/rowing-worlds", 151]]) {
    const source = await readCollection(new URL("../data/" + name + ".orr.zip", import.meta.url));
    assert.equal(parseDataset(source).races.length, count);
  }
});

test("chess games preserve colour and draws", () => {
  const source = fixture();
  for (const race of source.races) {
    const table = race.classifications[0];
    table.kind = "finish";
    table.entries = table.entries.slice(0, 2).map((e, i) => ({...e, "x-lab-side": i ? "white" : "black", position: 1}));
  }
  assert.deepEqual(chessGames(source).games[0], {white: "club:b", black: "club:a", outcome: "draw", date: "2025-01-01"});
});

import {rankSeason} from "../lib/rank-season.js";

test("short seasons rank without benchmarking or modifying published standings", async () => {
  const source = fixture();
  source.season.rounds.length = 1;
  source.races.length = 1;
  source.season.standings = [{published:true,entries:[{participant:"club:b",position:1,points:6}]}];
  const original = structuredClone(source);
  const season = rankSeason(source);
  assert.deepEqual(source, original);
  assert.deepEqual(season.standings, original.season.standings);
  const [rating] = season.ratings;
  assert.equal(rating.system, "RaceRank");
  assert.equal(rating.version, (await import("@madlab/racerank/package.json", {with: {type: "json"}})).default.version);
  assert.equal(rating.entries.length, 2);
  assert.equal(rating.entries[0].values.score.rank, 1);
  assert.ok(rating.entries[0].values.rating.uncertainty > 0);
  assert.equal(season.participants.find(p => p.id === rating.entries[0].participant).ref, "club:a");
  assert.throws(() => parseDataset(source), /five/);
});

test("the npm converter hands a complete season to the Lab as ORR", async () => {
  const {readCSV, convert, downloadData} = await import("csv-to-orr");
  const rows = ["Date,Racer ID,Name,Place"];
  for (let day = 1; day <= 5; day++) {
    rows.push(`2026-02-0${day},club:a,Ada,1`, `2026-02-0${day},club:b,Bea,2`);
  }
  const result = convert(readCSV(rows.join("\n")));
  const {data} = await downloadData(result, "season");
  const source = await archive(data);
  assert.deepEqual(source.races, JSON.parse(JSON.stringify(result.races)));
  assert.equal(parseDataset(source).races.length, 5);
});
