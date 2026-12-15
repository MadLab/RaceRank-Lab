import test from "node:test";
import assert from "node:assert/strict";
import {compareStandings} from "../lib/standings-study.js";

function row(pilot, position, score, rating = 100) {
  return {pilot, position, score, rating, active: position !== null};
}
const board = entries => [{pool:"private-pool", entries}];

test("membership, score, rating and rank have distinct populations", () => {
  const before = board([
    row("private-a",1,100), row("b",2,90), row("c",2,90), row("d",4,70),
    row("e",5,60), row("f",null,105), row("g",null,50),
  ]);
  const after = board([
    row("b",1,110,112), row("private-a",2,95), row("c",3,90), row("h",3,90),
    row("f",5,80), row("d",null,65), row("g",null,50),
  ]);
  const result = compareStandings(before,after,{top:2});
  assert.deepEqual(result.before,{pools:1,entries:7,active:5,archived:2});
  assert.deepEqual(result.after,result.before);
  assert.equal(result.shared,6);
  assert.equal(result.added,1);
  assert.equal(result.dropped,1);
  assert.equal(result.archived,1);
  assert.equal(result.reactivated,1);
  assert.deepEqual(result.rank,{count:3,improved:1,declined:2,unchanged:0,meanAbsolute:1,maxAbsolute:1});
  assert.deepEqual(result.rating,{count:6,improved:1,declined:0,unchanged:5,meanAbsolute:2,maxAbsolute:12});
  assert.deepEqual(result.score,{count:6,improved:1,declined:3,unchanged:2,meanAbsolute:55/6,maxAbsolute:25});
  assert.deepEqual(result.pairs,{comparable:2,inversions:1,rate:0.5});
  assert.deepEqual(result.top,{limit:2,before:3,after:2,overlap:2,retention:2/3,jaccard:2/3});
  assert.doesNotMatch(JSON.stringify(result), /private-/);
  before[0].entries.reverse();
  after[0].entries.reverse();
  const copy = structuredClone([before,after]);
  assert.deepEqual(compareStandings(before,after,{top:2}),result);
  assert.deepEqual([before,after],copy);
});

test("pool boundaries isolate pair counts, membership and top cutoff ties", () => {
  const first = {pool:"one",entries:[row("a",1,99),row("b",2,90)]};
  const second = {pool:"two",entries:[row("a",1,100),row("b",2,90)]};
  const tied = {pool:"two",entries:[row("a",1,90),row("b",1,90)]};
  const result = compareStandings([first,second],[tied,first],{top:1});
  assert.equal(result.shared,4);
  assert.deepEqual(result.pairs,{comparable:1,inversions:0,rate:0});
  assert.deepEqual(result.top,{limit:1,before:2,after:3,overlap:2,retention:1,jaccard:2/3});
  const moved = compareStandings([first],[second]);
  assert.equal(moved.shared,0);
  assert.equal(moved.added,2);
  assert.equal(moved.dropped,2);
  assert.equal(moved.top.overlap,0);
  assert.deepEqual(moved.pairs,{comparable:0,inversions:0,rate:null});
});

test("empty populations and archived-only boards have no rank or pair movement", () => {
  const empty = compareStandings([],[]);
  assert.deepEqual(empty.top,{limit:10,before:0,after:0,overlap:0,retention:null,jaccard:null});
  assert.equal(empty.score.meanAbsolute,null);
  assert.equal(empty.score.maxAbsolute,null);
  const archived = compareStandings(board([row("a",null,80)]),board([row("a",null,90)]));
  assert.equal(archived.score.improved,1);
  assert.equal(archived.rank.count,0);
  assert.equal(archived.rank.maxAbsolute,null);
  assert.equal(archived.pairs.rate,null);
});

test("invalid positions, ties, identifiers and numeric states are rejected on either side", () => {
  const a = row("a",1,90);
  for (const invalid of [
    null, [null], [{pool:"",entries:[]}], [{pool:"x"}], [...board([]),...board([])],
    board([a,a]), board([row("",1,3)]), board([row("a",0,90)]), board([row("a",2,90)]),
    board([a,row("b",2,90)]), board([a,row("b",1,80)]), board([a,row("b",2,100)]),
    board([{...a,active:false}]), board([{...a,active:1}]), board([{...a,position:null}]),
    board([row("a",null,Infinity)]), board([row("a",1,0,NaN)]),
  ]) {
    assert.throws(()=>compareStandings(invalid,[]));
    assert.throws(()=>compareStandings([],invalid));
  }
  for (const top of [0,-1,1.5,"2",NaN]) assert.throws(()=>compareStandings([],[],{top}),/cutoff/);
});

test("pair counts agree with exhaustive comparisons under ties and changing availability", () => {
  let seed = 77;
  const random = n => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0) % n);
  function generate() {
    const entries = [];
    for (let i=0;i<40;i++) {
      if (random(6)===0) continue;
      entries.push(row(String(i),random(5)===0 ? null : 1,random(7)));
    }
    for (const r of entries) {
      if (r.active) r.position = 1 + entries.filter(t=>t.active && t.score>r.score).length;
    }
    return entries;
  }
  for (let round=0;round<100;round++) {
    const a = generate(), b = generate();
    const places = new Map(b.filter(r=>r.active).map(r=>[r.pilot,r.position]));
    const shared = a.filter(r=>r.active && places.has(r.pilot));
    let comparable = 0, inversions = 0;
    for (const x of shared) for (const y of shared) {
      if (x.position >= y.position || places.get(x.pilot)===places.get(y.pilot)) continue;
      comparable++;
      if (places.get(x.pilot)>places.get(y.pilot)) inversions++;
    }
    const result = compareStandings(board(a),board(b));
    assert.deepEqual(result.pairs,{comparable,inversions,rate:comparable ? inversions/comparable : null});
  }
});

test("large reverse order counts more than 32 bits of inversions", () => {
  const n = 100000;
  const a = Array.from({length:n},(_,i)=>row(String(i),i+1,n-i));
  const b = a.map((r,i)=>row(r.pilot,n-i,i));
  const pairs = n * (n-1) / 2;
  assert.deepEqual(compareStandings(board(a),board(b)).pairs,{comparable:pairs,inversions:pairs,rate:1});
});

test("consecutive places change the displayed cutoff but equal scores never create pair evidence", () => {
  const shared = board([row("b",1,10), row("a",1,10), row("c",3,9)]);
  const numbered = board([row("b",2,10), row("a",1,10), row("c",3,9)]);
  const reversed = board([row("b",1,11), row("a",2,10), row("c",3,9)]);
  assert.throws(() => compareStandings(shared, numbered), /ties/);
  numbered[0].ties = "consecutive";
  const result = compareStandings(shared, numbered, {top:1});
  assert.equal(result.rank.declined, 1);
  assert.equal(result.top.before, 2);
  assert.equal(result.top.after, 1);
  for (const [a, b] of [[numbered, reversed], [reversed, numbered]]) {
    assert.deepEqual(compareStandings(a,b).pairs, {comparable:2,inversions:0,rate:0});
  }
  numbered[0].entries[0].position = 1;
  numbered[0].entries[1].position = 2;
  assert.throws(() => compareStandings(shared, numbered), /ties/);
});
