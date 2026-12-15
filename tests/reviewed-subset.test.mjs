import test from "node:test";
import assert from "node:assert/strict";
import {parseDataset} from "../lib/race-data.js";

const marker = "x-ore-reviewed-subset";
function sample() {
  const people = [{id:"a",ref:"club:a"}, {id:"b",ref:"club:b"}];
  const table = {
    id:"finish",kind:"finish",published:true,entries:[{participant:"b",position:2},{participant:"a",position:5}],
  };
  const races = [1,2].map(i => ({
    orr:"0.6", event:{id:"e"+i,date:"2026-04-0"+i}, participants:structuredClone(people),
    classifications:[structuredClone(table)],
  }));
  Object.assign(races[0].classifications[0], {
    evidence:{results:{coverage:"partial"}},
    [marker]:{digest:"a".repeat(64), selection:["e1","r1","2026-04-01","finish","finish",null,null,
      [["b","club:b",2,null],["a","club:a",5,null]]]},
  });
  return {races,season:{orr:"0.6",kind:"season",calendar:{id:"club",name:"Club"},season:{id:"spring"},
    rounds:[{id:"r1",event:"e1"},{id:"r2",event:"e2"}]}};
}
const parse = (source,selected=true) => parseDataset(source,{selected,minimumDays:1});

test("a reviewed subset is used only in an explicitly selected study",()=>{
  const source=sample();
  const raw=parse(source,false);
  assert.equal(raw.counts.incomplete,1);
  assert.deepEqual(raw.races.map(r=>r.event),["e2"]);
  const selected=parse(source);
  assert.equal(selected.races.length,2);
  assert.deepEqual(selected.races[0].field.map(row=>[row.id,row.place]),[["club:b",2],["club:a",5]]);
  delete source.races[0].classifications[0][marker];
  assert.deepEqual(parse(source).races.map(r=>r.event),["e2"]);
});

test("a stale selection cannot authorize different entrants, dates, contests or places",()=>{
  for (const change of [
    (t,r)=>r.participants[0].ref="other:a", (t,r)=>r.event.date="2026-04-03",
    (t,r,s)=>s.rounds[0].id="changed", (t,r,s)=>s.classes=[{id:"changed"}],
    t=>t.id="changed", t=>t.field="other",
    t=>t.entries.reverse(), t=>t.entries[0].position=1, t=>t.entries[0].status="dns",
    t=>t.evidence.results.coverage="lost", t=>delete t.evidence,
    t=>delete t[marker].selection, t=>t[marker].digest="malformed", t=>t[marker]=null,
  ]) {
    const source=sample();
    change(source.races[0].classifications[0],source.races[0],source.season);
    assert.throws(()=>parse(source),/stale or invalid reviewed subset/);
    assert.deepEqual(parse(source,false).races.map(r=>r.event),["e2"]);
  }
});
