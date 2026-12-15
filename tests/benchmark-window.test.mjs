import test from "node:test";
import assert from "node:assert/strict";
import {benchmarkTimeline} from "../lib/benchmark-window.js";
import {exampleWindow} from "../lib/example-windows.js";
import {rankingVariant} from "../lib/racerank.js";

const date = n => "2026-01-0"+n;
const race = (day,pool,names,tie=false) => ({date:date(day),pool,
  field:names.split("").map((id,i)=>({id,place:tie?1:i+1}))});
const plan={evaluation:date(3)};

test("the scoring boundary keeps whole dates and learns only from earlier dates in the same pool",()=>{
  const rows=[race(1,"a","xy"),race(2,"a","zw"),race(3,"b","xy"),race(3,"a","xz"),
    race(3,"a","zx"),race(3,"a","xy",true),race(4,"a","xyz")];
  const report=benchmarkTimeline(rows,plan);
  assert.deepEqual(report.phases.map(p=>[p.days,p.results]),[[2,2],[2,5]]);
  assert.deepEqual([report.pairs,report.previouslySeenPairs,report.rematches],[6,5,2]);
  const relative=benchmarkTimeline(rows,{...plan,relativeDates:true});
  assert.ok(relative.phases.every(p=>!("firstDate" in p) && !("lastDate" in p)));
});

test("drawn chess games count and colors do not determine a rematch",()=>{
  const games=[1,2,3].map(n=>({date:date(n),white:n===1?"a":"b",black:n===1?"b":"a",outcome:"draw"}));
  const {pairs,rematches}=benchmarkTimeline(games,{...plan,chess:true});
  assert.deepEqual([pairs,rematches],[1,1]);
  assert.throws(()=>benchmarkTimeline(games,{...plan,evaluation:date(1),chess:true}));
  assert.throws(()=>benchmarkTimeline(games.reverse(),{...plan,chess:true}));
});
test("RC splits observed dates, preserving all fields on the cutoff date",()=>{
  const rows=[1,2,2,2,3,4,5].map(n=>race(n,"a","xy"));
  const plan=exampleWindow("rc",rows);
  assert.equal(plan.evaluation,date(5));
  assert.equal(plan.relativeDates,true);
  assert.equal(benchmarkTimeline(rows,plan).phases[0].results,6);
});
test("RaceRank priors, field weights and odds change only when selected",()=>{
  const normal=rankingVariant({}), adjusted=rankingVariant({startPrior:-100,logOddsScale:1.5});
  const field=race(1,"a","xyz").field;
  for(const state of [normal,adjusted]) state.observe(field,date(1));
  const a=normal.snapshot([...field,{id:"n"}],date(2));
  const b=adjusted.snapshot([...field,{id:"n"}],date(2));
  assert.equal(a.rating("n")-b.rating("n"),100);
  assert.equal(a.rating("x"),b.rating("x"));
  assert.ok(b.predicts("x","z")>a.predicts("x","z"));
  assert.throws(()=>rankingVariant({logOddsScale:0}));
  assert.throws(()=>rankingVariant({startPrior:"invalid"}));
});
