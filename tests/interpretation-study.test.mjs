import {test} from "node:test";
import assert from "node:assert/strict";
import {compareInterpretations, prepareStudy} from "../lib/research.js";
import {pairedDifference} from "../lib/paired.js";

function sample(days) {
  const races=days.map(([date,order],i)=>({
    orr:"0.6",event:{id:"r"+i,date},
    participants:[...order].map(id=>({id,ref:"local:"+id})),
    classifications:[{id:"result",kind:"finish",class:"pro",
      entries:[...order].map((participant,j)=>({participant,position:j+1}))}],
  }));
  return {races,season:{orr:"0.6",calendar:{id:"club"},season:{id:"s"},kind:"season",
    rounds:races.map(({event})=>({id:event.id,event:event.id,status:"run"}))}};
}
const source=sample([["2025-01-01","ab"],["2025-01-02","bc"],["2025-01-02","bc"],["2025-09-01","acb"]]);
const cold={create:()=>({observe(){},snapshot:()=>({predicts:()=>0.5})})};
const model={create({offset=0}={}) {
  const scores=new Map();
  let last;
  return {
    observe(field,date) {
      last=date;
      for (const row of field) scores.set(row.id,1500-row.place+offset);
    },
    snapshot(lineup,date) {
      assert.ok(!last || last<date);
      assert.ok(lineup.every(row=>Object.keys(row).join()==="id"));
      const score=id=>scores.get(id) ?? 1500;
      return {standing:id=>({rating:score(id),seen:scores.has(id),private:"secret"}),
        predicts:(a,b)=>0.5+Math.sign(score(a)-score(b))*0.25};
    },
  };
}};
const opts={target:{source},cases:[{id:"base",model},{id:"cold",model:cold}],evaluateFrom:"2025-01-02"};

test("all models predict the same fields with day-isolated strength, activity and meeting histories",()=>{
  const displays=[{id:"seen",explain:r=>({score:r.rating,active:r.seen})}];
  const args={...opts,blockDays:1,strengthThreshold:1500,cases:[{...opts.cases[0],displays},opts.cases[1]]};
  const report=compareInterpretations(args);
  const [a,b]=report.cases;
  assert.deepEqual(report,compareInterpretations(args));
  assert.deepEqual(a.evaluation,prepareStudy(source,{evaluateFrom:args.evaluateFrom}).run(model).evaluation);
  assert.equal(a.training.fields,3);
  assert.equal(a.evaluation.pairs,5);
  assert.equal(a.groups.firstMeeting.pairs,3);
  assert.equal(a.groups.repeatMeeting.pairs,2);
  assert.equal(a.groups.debut.pairs,2);
  assert.equal(a.groups.returning.pairs,3);
  assert.equal(a.groups.belowThreshold.pairs,5);
  assert.equal(a.displays[0].active.pairs,3);
  assert.equal(a.displays[0].all.pairs,5);
  assert.deepEqual(b.groups.belowThreshold.pairs,a.groups.belowThreshold.pairs);
  assert.equal(b.versusBaseline.accuracy.interval.length,2);
  assert.doesNotMatch(JSON.stringify(report),/local:|secret/);
});

test("an alternate class or correction changes training only, including an extra earlier training day",()=>{
  const other=sample([["2025-01-01","ba"],["2025-01-02","cb"],["2025-01-02","cb"],["2025-09-01","bca"],["1990-01-01","ac"]]);
  for (const race of other.races) race.classifications[0].class="open";
  const cases=[opts.cases[0],{id:"alternative",model,source:other}];
  assert.throws(()=>compareInterpretations({...opts,cases}),/evaluationPools/);
  cases[1].evaluationPools={pro:"open"};
  const [a,b]=compareInterpretations({...opts,cases}).cases;
  assert.equal(b.training.fields,4);
  assert.equal(a.evaluation.pairs,b.evaluation.pairs);
  assert.notEqual(a.evaluation.accuracy,b.evaluation.accuracy);
  assert.equal(b.versusBaseline.brier.interval,null);
  other.races[1].event.date="2025-01-01";
  assert.throws(()=>compareInterpretations({...opts,cases}),/dates/);
});

test("date checks allow different days for disjoint classes of a single event",()=>{
  const split=structuredClone(source);
  const [first]=split.races;
  delete first.event.date;
  first.classifications.push({...first.classifications[0],id:"sport",class:"sport"});
  Object.assign(split.season.rounds[0],{date:"2024-12-31",classes:["sport"]});
  split.season.rounds.push({id:"day2",date:"2025-01-01",event:"r0",classes:["pro"]});
  assert.equal(compareInterpretations({...opts,target:{source:split}}).cases[0].training.fields,4);
});

test("only identical training inputs share frozen periods within one comparison",()=>{
  const training=structuredClone(source),options={};
  const histories=[];
  const recorder={create(){
    const groups=[];
    histories.push(groups);
    return {
      observePeriod(rows) {
        assert.throws(()=>rows.pop(),TypeError);
        assert.throws(()=>{ rows[0].field[0].place=9; },TypeError);
        groups.push(rows);
      },
      snapshot:()=>({predicts:()=>0.5}),
    };
  }};
  const shared={source:training,options,model:recorder};
  const cases=[{...shared,id:"one"},{...shared,id:"two"},{...shared,id:"other options",options:{}},
    {...shared,id:"other source",source:structuredClone(training)}];
  const args={...opts,cases};
  compareInterpretations(args);
  assert.deepEqual(histories.map(h=>h.length),[3,3,3,3]);
  assert.equal(histories[0][0],histories[1][0]);
  assert.notEqual(histories[0][0][0],histories[2][0][0]);
  assert.notEqual(histories[0][0][0],histories[3][0][0]);
  compareInterpretations(args);
  assert.notEqual(histories[0][0],histories[4][0]);
  assert.throws(()=>compareInterpretations({...args,cases:[cases[0],{...cases[1],evaluationPools:{pro:"unknown"}}]}),
    /evaluationPools/);
});

test("invalid cohorts, clocks, model outputs and bootstrap inputs fail before reporting",()=>{
  const first={id:"invalid",model:{create:()=>({observe(){},snapshot:()=>({
    standing:()=>({rating:"1500"}),predicts:()=>NaN,
  })})}};
  const args={...opts,cases:[first,opts.cases[1]]};
  assert.throws(()=>compareInterpretations({...args,strengthThreshold:100}),/baseline ratings/);
  assert.throws(()=>compareInterpretations(args),/probability/);
  assert.throws(()=>compareInterpretations({...opts,cases:[first,first]}),/duplicate/);
  assert.throws(()=>compareInterpretations({...opts,blockDays:0}),/positive/);
  assert.throws(()=>pairedDifference([],"a","b",0),/block/);
  assert.throws(()=>pairedDifference([{a:{testDays:[{pairs:1},{pairs:2}]},b:{testDays:[{pairs:2},{pairs:1}]}}],"a","b"),/different/);
});

test("factorial effects pair forecasts on the same dates and preserve field weights",()=>{
  const factors=["pace","consistency","form","finishRate"];
  const combinations=factors.reduce((sets,name)=>[...sets,...sets.map(set=>[name,...set])],[[]]);
  const cases=combinations.map((enabled,i)=>{
    // Pace helps alone but hurts when combined with form. The other inputs are inert.
    const form=enabled.includes("form");
    const p=enabled.includes("pace") ? (form ? 0.25 : 0.75) : (form ? 0.625 : 0.5);
    return {id:String(i),enabled,params:{secret:"private"},model:{
      create:()=>({observe(){},snapshot:()=>({predicts:()=>p})}),
    }};
  });
  const target={source:sample([["2025-01-01","ab"],["2025-01-02","ab"],["2025-01-02","ab"],["2025-01-09","ba"]])};
  const args={...opts,target,cases,factors,blockDays:1};
  const report=compareInterpretations(args);
  const {factorial}=report;
  assert.deepEqual(factorial.factors,factors);
  assert.deepEqual(factorial.effects.map(e=>e.factor),factors);
  assert.deepEqual(factorial,compareInterpretations({...args,cases:[cases[0],...cases.slice(1).reverse()]}).factorial);
  assert.doesNotMatch(JSON.stringify(report),/local:|secret|private/);
  const [pace,,form]=factorial.effects;
  assert.deepEqual(pace.alone,report.cases[1].versusBaseline);
  assert.deepEqual(form.alone,report.cases[4].versusBaseline);
  assert.deepEqual(pace.alone.accuracy,{difference:1/6,interval:[-0.5,0.5]});
  assert.deepEqual(pace.withOthers.accuracy,{difference:-1/3,interval:[-1,1]});
  // The two fields on the first date resample together. Averaging separate
  // interval endpoints would produce [-0.75, 0.75] instead.
  assert.deepEqual(pace.average.accuracy,{difference:-1/12,interval:[-0.25,0.25]});
  assert.deepEqual(pace.average.brier,{difference:29/384,interval:[-1/128,15/128]});
  const logLoss=p=>-(2*Math.log(p)+Math.log(1-p))/3;
  const expected=(logLoss(0.75)-logLoss(0.5)+logLoss(0.25)-logLoss(0.625))/2;
  assert.ok(Math.abs(pace.average.logLoss.difference-expected)<1e-12);
  for (const i of [1,3]) for (const key of ["alone","withOthers","average"]) {
    for (const score of Object.values(factorial.effects[i][key])) {
      assert.deepEqual(score,{difference:0,interval:[0,0]});
    }
  }
});

test("factorial comparisons are optional and one scored date gives no interval",()=>{
  const cases=opts.cases.map((spec,i)=>({...spec,enabled:i ? ["pace"] : []}));
  const args={...opts,cases,evaluateFrom:"2025-09-01",blockDays:1};
  const {factorial,...standard}=compareInterpretations({...args,factors:["pace"]});
  assert.deepEqual(standard,compareInterpretations(args));
  for (const key of ["alone","withOthers","average"]) {
    const diff=factorial.effects[0][key];
    assert.deepEqual(diff,standard.cases[1].versusBaseline);
    for (const score of Object.values(diff)) assert.equal(score.interval,null);
  }
  const tied=structuredClone(source);
  for (const row of tied.races.at(-1).classifications[0].entries) row.position=1;
  assert.throws(()=>compareInterpretations({...args,factors:["pace"],target:{source:tied}}),/No untied/);
});

test("factorial studies require each subset exactly once with an empty baseline",()=>{
  const run=(factors,sets)=>compareInterpretations({...opts,factors,
    cases:sets.map((enabled,i)=>({id:String(i),model:cold,enabled}))});
  for (const bad of [null,"a",[],[""],["  "],["a",null],["a","a"]]) {
    assert.throws(()=>run(bad,[[],["a"]]),/factor/);
  }
  assert.throws(()=>run(["a","b"],[[],["a"]]),/subset/);
  assert.throws(()=>run(["a"],[[],["a"],["a"]]),/subset/);
  assert.throws(()=>run(["a"],[[],undefined]),/enabled array/);
  assert.throws(()=>run(["a"],[[],["b"]]),/Unknown/);
  assert.throws(()=>run(["a"],[[],["a","a"]]),/repeated/);
  assert.throws(()=>run(["a"],[["a"],[]]),/baseline/);
  assert.throws(()=>run(["a","b"],[[],["a"],["b","a"],["a","b"]]),/Duplicate factor subset/);
});
