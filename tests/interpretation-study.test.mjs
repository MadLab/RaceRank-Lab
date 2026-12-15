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
