import assert from "node:assert/strict";
import test from "node:test";
import {unzipSync, zipSync} from "fflate";
import {openCollection, rounds, chessGames} from "../lib/orr.js";
import {parseDataset} from "../lib/race-data.js";
import {buildSeason, packSeason} from "../lib/write-orr.js";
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

test("new studies produce a 0.7 season and 0.7 races", async () => {
  const source = buildSeason([{day: 1, fields: [{pool_id: "open", finish: [
    {racer_id: "a", place: 1}, {racer_id: "b", place: 2}
  ]}]}], "Cup");
  const {season, races} = await archive(await packSeason(source));
  assert.equal(season.orr, "0.7");
  assert.deepEqual(races.map(race => race.orr), ["0.7"]);
});

test("repacking an existing season preserves its original version and race count", async () => {
  for (const version of ["0.4", "0.5", "0.6", "0.7"]) {
    const source = fixture();
    if (version !== "0.4") {
      source.season.calendar = source.season.series;
      delete source.season.series;
    }
    source.season.orr = version;
    for (const race of source.races) race.orr = version;
    const restored = await archive(await packSeason(source));
    assert.equal(restored.season.orr, version);
    assert.deepEqual(restored.races.map(race => race.orr), Array(5).fill(version));
    assert.equal(parseDataset(restored).races.length, 5);
  }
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

test("the converter preserves the calendar and comparable results", async () => {
  const {readCSV, convert, downloadData, defaultOrrVersion} = await import("csv-to-orr");
  const rows = ["Date,Racer ID,Name,Place"];
  for (let day = 1; day <= 5; day++) {
    rows.push(`2026-02-0${day},club:a,Ada,1`, `2026-02-0${day},club:b,Bea,2`);
  }
  const csv = readCSV(rows.join("\n"));
  const result = convert(csv);
  assert.equal(defaultOrrVersion, "0.7");
  const {data} = await downloadData(result, "season");
  const source = await archive(data);
  assert.equal(source.season.orr, defaultOrrVersion);
  assert.equal(source.season.calendar.name, "CSV import");
  assert.ok(source.races.every(r => r.orr === defaultOrrVersion));
  assert.deepEqual(source.races, JSON.parse(JSON.stringify(result.races)));
  assert.equal(parseDataset(source).races.length, 5);
});

test("separate rounds may use disjoint classes from the same meeting exactly once", () => {
  const source = fixture();
  const race = source.races[0];
  race.classes = [{id:"a"},{id:"b"}];
  race.classifications = race.classes.map(({id})=>({...race.classifications[0], id, class:id}));
  const first = source.season.rounds[0];
  first.classes = ["a"];
  const second = {...first,id:"other",classes:["b"]};
  source.season.rounds.push(second);
  const fields = parseDataset(source).races.filter(r=>r.date === first.date);
  assert.deepEqual(fields.map(r=>r.pool),["a","b"]);
  second.classes=["a"];
  assert.throws(()=>rounds(source),/repeated/);
  delete second.classes;
  assert.throws(()=>rounds(source),/repeated/);
  second.classes=["b"];
  delete race.classifications[0].class;
  assert.throws(()=>parseDataset(source),/missing class/);
  delete race.classes;
  assert.throws(()=>parseDataset(source),/missing class/);
});

test("revision selection changes results without exporting history",async () => {
  const {default:orr}=await import("open-race-record");
  const {selectInputs}=await import("../lib/orr.js");
  const {rankSeason}=await import("../lib/rank-season.js");
  const source=fixture();
  const initial=await orr.startHistory(source.races[0]);
  const doc=structuredClone(initial.record);
  const [a,b]=doc.classifications[0].entries;
  a.position=2; b.position=1;
  const {record,history,head}=await orr.appendRevision(initial,doc,{by:"Official",at:"2026-12-14T00:00:00Z",
    reason:"Private case notes",action:"appeal",expectedHead:initial.head});
  source.races[0]=record;
  source.histories=[{id:doc.event.id,kind:"race",history,head}];
  const bundle=await archive(await orr.writeSeason(source));
  const latest=await selectInputs(bundle);
  const original=await selectInputs(bundle,[{id:doc.event.id,kind:"race",revision:initial.head}]);
  assert.throws(()=>parseDataset(bundle),/verified/);
  assert.equal(parseDataset(latest).races[0].field[0].id,"club:b");
  assert.equal(parseDataset(original).races[0].field[0].id,"club:a");
  assert.notEqual(latest.provenance.content,original.provenance.content);
  const ranked=rankSeason(original);
  assert.equal(ranked.ratings.at(-1)["x-lab-inputs"].revisions[0].revision,initial.head);
  assert.equal(orr.validate(ranked).valid,true);
  assert.ok(!JSON.stringify(ranked).includes("Private case notes"));
});
test("broken supersession cannot silently lose an entire race",()=>{
  const source=fixture();
  source.races[0].classifications[0].supersedes="results";
  assert.throws(()=>parseDataset(source),/Cyclic/);
  source.races[0].classifications[0].supersedes="missing";
  assert.throws(()=>parseDataset(source),/Missing superseded/);
});

test("speed-only boards train after same-day predictions and never score as finishes",async()=>{
  const {runStudy,inputOptions}=await import("../lib/studies.js");
  const {default:recipe}=await import("../studies/speed-weight.json",{with:{type:"json"}});
  const source=fixture();
  // A separate timed event on the first of two test days.
  const race=source.races[3];
  race.classifications[0].kind="speed";
  const [a,b]=race.classifications[0].entries;
  a.position=2; b.position=1;
  source.season.rounds[3].date=race.event.date="2025-01-03";
  const options={...inputOptions(recipe),minimumDays:4};
  const run=()=>runStudy(parseDataset(source,options),{...recipe,testFrom:"2025-01-03",testFraction:undefined});
  const withSpeed=run();
  assert.equal(withSpeed.dataset.speedOnly,1);
  assert.ok(withSpeed.results.every(c=>c.evaluation.pairs===2));
  assert.notEqual(withSpeed.results[0].evaluation.logLoss,withSpeed.results.at(-1).evaluation.logLoss);
  const control=runStudy(parseDataset(source,{minimumDays:4}),{...recipe,testFraction:0.5,cases:[{id:"finish-only"},{id:"control"}]});
  assert.deepEqual(withSpeed.results[0].evaluation,control.results[0].evaluation);
  // Keep an earlier neutral board so the speed recipe remains valid.
  const early=structuredClone(source.races[0].classifications[0]);
  early.id="tie"; early.kind="speed"; early.entries[1].position=1;
  source.races[0].classifications.push(early);
  const before=run();
  source.season.rounds[3].date=race.event.date="2025-01-04";
  const after=run();
  assert.deepEqual(before.results,after.results);
});

test("rules editions accompany history selection and stay outside benchmark inputs", async () => {
  const {default:orr}=await import("open-race-record");
  const {selectInputs}=await import("../lib/orr.js");
  const source=fixture();
  const rule={orr:"0.4",kind:"rules",id:"cup",version:"1",name:"Cup points",
    source:{status:"proposal",reference:"Club handbook"},profile:"season-points-v1",
    parameters:{points:{from:"official",by_position:[10,8],beyond:0}},
    tests:[{name:"Solo",input:{rounds:[{order:["a"]}]},
      expected:{standings:[{participant:"a",position:1,points:10}]}}]};
  source.season["x-orr-rule"]=await orr.ruleReference(rule);
  const first=await orr.startHistory(source.season);
  const next={...rule,version:"2"};
  const edited=await orr.appendRevision(first,{...first.record,"x-orr-rule":await orr.ruleReference(next)},
    {by:"Club",reason:"New handbook",at:"2026-01-01T00:00:00Z",action:"amend",expectedHead:first.head});
  const entry={kind:"season",id:"cup/2025"};
  const zip=await orr.writeSeason({...source,season:edited.record,rules:[rule,next],
    histories:[{...entry,history:edited.history,head:edited.head}]});
  const bundle=await archive(zip);
  const selected=await selectInputs(bundle,[{...entry,revision:first.head}]);
  assert.deepEqual(selected.season,first.record);
  assert.equal(selected.rules,undefined);
  const files=[source.season,...source.races].map((d,i)=>loose(i+".json",d));
  assert.deepEqual(await openCollection([...files,loose("rules.json",rule)]),source);
  await assert.rejects(openCollection([...files,loose("rules.json",next)]),/Missing rules edition/);
});

test("0.5 series sharing a round do not train a benchmark twice", async () => {
  const {default:orr}=await import("open-race-record");
  const old=fixture();
  const season=orr.upgrade(old.season);
  season.series=["league","cup"].map(id=>({id,name:id,rounds:[{round:season.rounds[0].id}]}));
  const races=old.races.map(r=>orr.upgrade(r));
  const bytes=await orr.writeSeason({season,races});
  const opened=await openCollection([{name:"winter.zip",bytes}]);
  assert.equal(opened.season.calendar.id,"cup");
  assert.equal(rounds(opened).length,rounds(old).length);
});

test("declared losses stay visible without adding starts or revealing private reasons",async()=>{
  const source=fixture();
  source.season.rounds.push({id:"r6",event:"lost",status:"run"});
  assert.throws(()=>parseDataset(source),/Missing or repeated/);
  source.missingRaces=[{event:"lost",reason:"Timing export unavailable"}];
  const reopened=await archive(await packSeason(source));
  assert.deepEqual(reopened.missingRaces,source.missingRaces);
  const result=parseDataset(reopened);
  assert.equal(result.counts.missingRaces,1);
  assert.equal(result.races.length,5);
  assert.ok(!JSON.stringify(result).includes("Timing export unavailable"));
  reopened.missingRaces[0].event="event-1";
  assert.throws(()=>parseDataset(reopened),/conflicting/);
});

test("only explicitly whole-race heat finishes supply a rating",()=>{
  const source=fixture();
  const table=source.races[0].classifications[0];
  table["x-ore-heat"]="only";
  const events=()=>parseDataset(source,{minimumDays:1}).races.length;
  assert.equal(events(),4);
  table["x-ore-whole-race"]=false;
  assert.equal(events(),4);
  table["x-ore-whole-race"]=true;
  assert.equal(events(),5);
});
