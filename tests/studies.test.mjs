import {test} from "node:test";
import assert from "node:assert/strict";
import {readDataset} from "../lib/dataset.js";
import {inputOptions,runStudy} from "../lib/studies.js";
import {studyRules} from "../lib/rule-study.js";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
import {run} from "../tools/study.mjs";
import reference from "../studies/reference.json" with {type:"json"};
import qualifying from "../studies/qualifying.json" with {type:"json"};

const kart=new URL("../data/examples/kart-league.orr.zip",import.meta.url);
test("study reports retain aggregate counts and replay pins only",async()=>{
  const data=await readDataset(kart);
  const pin={kind:"race",id:"r1",revision:"v1"};
  data.provenance={content:"digest",revisions:[{...pin,by:"marker-author"}],notes:"marker-notes"};
  data.counts.details=["marker-details"];
  data.counts.missingRaces=3;
  data.counts.incomplete=2;
  for(const race of data.races) for(const entry of race.field) {
    entry.id="marker-ref:"+entry.id;
    entry.name="marker-name";
    entry.callsign="marker-alias";
  }
  const report=runStudy(data,reference);
  assert.deepEqual(report.dataset.inputs,{content:"digest",revisions:[pin]});
  assert.equal(report.dataset.events,16);
  assert.equal(report.dataset.missingRaces,3);
  assert.equal(report.dataset.incomplete,2);
  const rules=studyRules(data,"Sample");
  assert.deepEqual(rules.dataset.missingRaces,3);
  assert.doesNotMatch(JSON.stringify(rules),/marker-/);
  data.counts.incomplete="marker-details";
  assert.throws(()=>studyRules(data,"Sample"),/Invalid count/);
  assert.doesNotMatch(JSON.stringify(report),/marker-/);
});

test("standard recipe reproduces all sixteen rule comparisons",async()=>{
  const data=await readDataset(kart);
  const report=runStudy(data,reference);
  assert.equal(report.results.length,16);
  assert.deepEqual(report.results.map(({id,name,evaluation})=>({id,name,evaluation})),studyRules(data,"kart").cases);
  assert.equal(report.results[1].vsBaseline.logLoss.interval,null);
});

test("altering test outcomes cannot change validation or the selected case",async()=>{
  const data=await readDataset(new URL("../data/sample.orr.zip",import.meta.url),inputOptions(qualifying));
  const a=runStudy(data,qualifying);
  for (const race of data.races) if (race.date>=qualifying.testFrom)
    for (const row of race.field) row.place=1000-row.place;
  const b=runStudy(data,qualifying);
  assert.ok(a.selected);
  assert.equal(a.selected,b.selected);
  assert.deepEqual(a.results.map(r=>r.validation),b.results.map(r=>r.validation));
  assert.notDeepEqual(a.results[0].evaluation,b.results[0].evaluation);
});

test("mistyped settings and empty study windows fail explicitly",async()=>{
  const data=await readDataset(kart);
  const recipe={...reference,cases:[{id:"default"},{id:"alt",settings:{rating:{starting_rd_:100}}}]};
  assert.throws(()=>runStudy(data,recipe),/Unknown study setting/);
  assert.throws(()=>runStudy(data,{...reference,testFrom:"2000-01-01"}),/Choose/);
  assert.throws(()=>runStudy(data,{...reference,validationFrom:"2000-02-30"}),/Invalid study date/);
  assert.throws(()=>runStudy(data,{...recipe,cases:[{id:"default"},{id:"other",model:"unknown"}]}),/adapter/);
});

test("replay checks inputs, results and versions, and never overwrites a report",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"study-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,"report.json");
  const args=[new URL("../studies/reference.json",import.meta.url).pathname,kart.pathname,"--output",path];
  const saved=spawnSync(process.execPath,["tools/study.mjs",...args],{encoding:"utf8",cwd:new URL("../",import.meta.url)});
  assert.equal(saved.status,0,saved.stderr);
  await assert.rejects(run(args),/EEXIST/);
  const verify=()=>run(["--replay",path,kart.pathname]);
  assert.match(await verify(),/Verified saved study/);
  const doc=JSON.parse(readFileSync(path));
  doc.results[0].version="changed";
  writeFileSync(path,JSON.stringify(doc));
  await assert.rejects(verify(),/differs/);
  doc.dataset.sha256="wrong";
  writeFileSync(path,JSON.stringify(doc));
  await assert.rejects(verify(),/fingerprint/);
});

test("selection can begin on the first date, or after earlier training",async()=>{
  const data=await readDataset(kart);
  const start=i=>data.races[i].date;
  const compare=i=>runStudy(data,{...reference,validationFrom:start(i),cases:[{id:"default"},{id:"alt",settings:{fieldExponent:0.25}}]});
  assert.equal(compare(0).results[0].validation.races,12);
  assert.equal(compare(4).results[0].validation.races,8);
  assert.throws(()=>compare(12),/Invalid validation/);
  assert.throws(()=>runStudy(data,{...reference,testFraction:undefined,testFrom:start(0)}),/Invalid validation/);
});
