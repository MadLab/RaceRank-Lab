import {test} from "node:test";
import assert from "node:assert/strict";
import {readCollection} from "../lib/dataset.js";
import {prepareStudy} from "@madlab/racerank-lab/research";

const input=await readCollection(new URL("../data/examples/kart-league.orr.zip",import.meta.url));
test("display policies reuse one model pass and expose aggregate metrics",()=>{
  const study=prepareStudy(input);
  let updates=0;
  const model={create(){
    const rows=new Map();
    return {
      snapshot(lineup) {
        for (const row of lineup) assert.deepEqual(Object.keys(row),["id"]);
        return {predicts:()=>0.5,standing:id=>({value:rows.get(id)??0,privateDetail:"private-marker"})};
      },
      observe(field){
        updates++;
        for (const row of field) rows.set(row.id,-row.place);
      },
    };
  }};
  const run=study.run(model,{}, {captureStandings:true});
  const scores=run.compare([{id:"neutral",score:()=>1},{id:"last",score:s=>s.value}]);
  assert.equal(scores[0].accuracy,0.5);
  assert.equal(scores[1].pairs,run.evaluation.pairs);
  assert.equal(run.compare([{id:"last",score:s=>s.value}])[0].accuracy,scores[1].accuracy);
  assert.equal(updates,study.protocol.usable);
  assert.doesNotMatch(JSON.stringify({study,run,scores}),/private-marker/);
  assert.throws(()=>run.compare([{id:"bad",score:()=>NaN}]),/finite/);
  assert.throws(()=>run.compare([{id:"bad",score:s=>++s.value}]),TypeError);
  assert.throws(()=>study.run(model).compare([]),/captureStandings/);
});

test("the holdout begins on a complete later day",()=>{
  assert.throws(()=>prepareStudy(input,{evaluateFrom:input.races[0].event.date}),/training/);
  assert.throws(()=>prepareStudy(input,{evaluateFrom:"2100-12-31"}),/training/);
  assert.throws(()=>prepareStudy({...input,histories:[{}]}),/verified/);
});

test("pool selection shares state across classes without creating cross-class pairs",()=>{
  const copy = structuredClone(input);
  for (const race of copy.races) {
    const first = race.classifications[0];
    const [a,b,c,d] = first.entries;
    race.classifications = [
      {...first,id:"one",class:"a",entries:[a,b]},
      {...first,id:"two",class:"b",entries:[c,d]},
    ];
  }
  const pools = {a:"all",b:"all"};
  const study = prepareStudy(copy,{pools});
  pools.a = "changed";
  let created=0;
  const model={create() {
    created++;
    return {
      snapshot(lineup) {
        assert.equal(lineup.length,2);
        return {predicts:()=>0.5};
      },
      observe(field,date,race) {
        assert.equal(field.length,2);
        assert.equal(race.pool,"all");
        assert.ok(["a","b"].includes(race.sourceClass));
      },
    };
  }};
  study.run(model);
  assert.equal(created,1);
  assert.equal(study.protocol.pools.a,"all");
  assert.throws(()=>prepareStudy(copy,{pools:{a:""}}),/pool/);
});

test("partial finish evidence is excluded without discarding later rounds",()=>{
  const copy=structuredClone(input);
  copy.races[0].classifications[0].evidence={results:{coverage:"partial"}};
  const study=prepareStudy(copy);
  assert.equal(study.protocol.incomplete,1);
  assert.equal(study.protocol.usable,copy.races.length-1);
});

function observations(study) {
  const rows = [];
  study.run({create: () => ({
    snapshot: () => ({predicts: () => 0.5}),
    observe: (field, date, race) => rows.push(race),
  })});
  return rows;
}

test("preselected studies use native contest keys and explicit practice events only", () => {
  const copy = structuredClone(input);
  const [first, second] = copy.races;
  first["x-lab-practice"] = true;
  first["x-lab-rated"] = false;
  const finish = first.classifications[0];
  finish["x-lab-field"] = "legacy";
  finish["x-lab-rated"] = false;
  finish.entries[0]["x-lab-main"] = "A";

  const legacy = observations(prepareStudy(copy, {selected: false}))[0];
  assert.equal(legacy.id, "legacy");
  assert.equal(legacy.practice, true);
  assert.equal(legacy.field[0].main, "A");
  assert.equal(prepareStudy(copy, {ratedOnly: true}).protocol.usable, copy.races.length - 1);

  finish.field = "morning";
  first.classifications.push({...finish, id: "other", field: "evening"});
  second.classifications[0]["x-lab-field"] = "legacy";
  assert.throws(() => prepareStudy(copy), /Ambiguous contest key/);
  const practiceEvents = [second.event.id];
  const study = prepareStudy(copy, {selected: true, practiceEvents});
  practiceEvents.length = 0;
  const races = observations(study);
  assert.equal(races.length, copy.races.length + 1);
  assert.deepEqual(races.slice(0, 3).map(r => JSON.parse(r.id)), [
    [first.event.id, finish.class, "morning"],
    [first.event.id, finish.class, "evening"],
    [second.event.id, finish.class],
  ]);
  assert.deepEqual(races.slice(0, 3).map(r => r.practice), [false, false, true]);
  assert.equal(races[0].field[0].main, null);
  assert.deepEqual(study.protocol.practiceEvents, [second.event.id]);
  assert.ok(observations(prepareStudy(copy, {selected: true})).every(r => !r.practice));
});

test("preselected orders keep explicit DNS, DQ and NC places while ordinary studies skip them", () => {
  for (const status of ["dns", "dq", "nc"]) {
    const copy = structuredClone(input);
    const entries = copy.races[0].classifications[0].entries;
    const placed = entries.at(-2), unplaced = entries.at(-1);
    placed.status = unplaced.status = status;
    delete unplaced.position;
    const ordinary = observations(prepareStudy(copy))[0].field;
    const selected = observations(prepareStudy(copy, {selected: true}))[0].field;
    assert.deepEqual(ordinary.map(row => row.place), entries.slice(0, -2).map(row => row.position));
    assert.deepEqual(selected.map(row => row.place), entries.slice(0, -1).map(row => row.position));
  }
});

test("preselected studies reject conflicting flags and invalid practice IDs", () => {
  const id = input.races[0].event.id;
  assert.throws(() => prepareStudy(input, {selected: "yes"}), /boolean/);
  assert.throws(() => prepareStudy(input, {practiceEvents: [id]}), /requires selected/);
  assert.throws(() => prepareStudy(input, {selected: true, ratedOnly: true}), /ratedOnly/);
  for (const practiceEvents of [null, id, {}, [null], [1], [" "], [id, id], ["unlisted"]]) {
    assert.throws(() => prepareStudy(input, {selected: true, practiceEvents}), /practice/);
  }
});
