import {reportCounts} from "./report-counts.js";
// Only trusted JS supplies model implementations. Recipe files are data.
import {replay} from "./replay.js";
import {pairedDifference, samples} from "./paired.js";
import {inputPins} from "./orr.js";
import {priorOrders} from "./race-data.js";
import {ratingProfile} from "./racerank.js";
import {rankingVariant,variants} from "./rule-study.js";
import metadata from "@madlab/racerank/package.json" with {type:"json"};

function check(ok,message) { if (!ok) throw new Error(message); }
function keys(value,allowed) {
  check(value && typeof value==="object" && !Array.isArray(value),"Expected a settings object");
  for (const key of Object.keys(value)) check(allowed.includes(key),"Unknown study setting: "+key);
}
function settings(s) {
  keys(s,["rating","predict","training","practiceWeight","fieldExponent","displayed","qualifyingWeight","speedWeight"]);
  if (s.training!==undefined) check(["class-wide","each-main"].includes(s.training),"Unknown training field");
  if (s.displayed!==undefined) check(typeof s.displayed==="boolean","Invalid displayed flag");
  for (const key of ["fieldExponent","practiceWeight","qualifyingWeight","speedWeight"]) {
    if (key in s) check(Number.isFinite(s[key]) && s[key]>=0,"Invalid "+key);
  }
  check(!(s.speedWeight && s.qualifyingWeight),"Choose one secondary order");
  check(!(s.training==="each-main" && (s.speedWeight || s.qualifyingWeight)),"Secondary orders need class-wide training");
  if ("rating" in s) {
    keys(s.rating,["starting_rating","starting_rd","starting_volatility","tau","max_rd","max_volatility","age_half_life_years","newcomer_at_class_average"]);
    for (const [key,n] of Object.entries(s.rating)) {
      if (key==="newcomer_at_class_average") check(typeof n==="boolean","Expected newcomer boolean");
      else if (n===null) check(["age_half_life_years","max_volatility"].includes(key),"Invalid "+key);
      else check(Number.isFinite(n) && (key==="starting_rating" || n>0),"Invalid "+key);
    }
  }
  if ("predict" in s) {
    keys(s.predict,["pull","pull_per_100_uncertainty","pull_from_uncertainty"]);
    check(Object.values(s.predict).every(n=>Number.isFinite(n) && n>=0),"Invalid prediction settings");
  }
}

export function studyCases(recipe) {
  keys(recipe,["version","id","question","cases","baseline","blockDays","testFrom","validationFrom","testFraction","ratedOnly"]);
  check(recipe.version===1 && [recipe.id,recipe.question].every(s=>typeof s==="string" && s.trim()),"Name a version 1 study and question");
  check(recipe.ratedOnly===undefined || typeof recipe.ratedOnly==="boolean","Invalid ratedOnly");
  const cases=recipe.cases==="standard-rules" ? variants.map(([id,name,settings])=>({id,name,settings})) : recipe.cases;
  check(Array.isArray(cases) && cases.length>=2,"Supply a baseline and alternatives");
  const ids=new Set();
  for (const row of cases) {
    keys(row,["id","name","settings","model"]);
    check(typeof row.id==="string" && row.id.trim() && !ids.has(row.id),"Missing or duplicate case");
    ids.add(row.id);
    if (row.name!==undefined) check(typeof row.name==="string","Invalid case name");
    if (row.model===undefined || row.model==="racerank") settings(row.settings===undefined ? {} : row.settings);
    else check(typeof row.model==="string" && row.model.trim(),"Specify a model name");
  }
  check(ids.has(recipe.baseline),"Missing baseline");
  return structuredClone(cases);
}

export function inputOptions(recipe) {
  const cases=studyCases(recipe);
  return {ratedOnly:recipe.ratedOnly===true,
    includeQualifying:cases.some(c=>c.settings?.qualifyingWeight>0),
    includeSpeed:cases.some(c=>c.settings?.speedWeight>0)};
}

function dateBoundary(days,date) {
  check(typeof date==="string" && /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0,10)===date,"Invalid study date");
  const index=days.findIndex(d=>d.date>=date);
  check(index>=0,"Boundary needs later scoring days");
  return index;
}

// Predict all fields for a date before training on any of them. Training-only
// secondary boards can affect later predictions but are never forecast targets.
export function runStudy(dataset,recipe,{adapters=new Map()}={}) {
  const cases=studyCases(recipe);
  const {races}=dataset;
  check(races.every((r,i)=>!i || r.day>=races[i-1].day),"Input must be chronological");
  const days=[...new Map(races.filter(r=>!r.trainingOnly).map(r=>[r.day,r])).values()];
  const fraction=recipe.testFraction;
  check((recipe.testFrom!==undefined)!==(fraction!==undefined),"Choose testFrom or testFraction");
  if (fraction!==undefined) check(Number.isFinite(fraction) && fraction>0 && fraction<1,"Invalid test fraction");
  const test=fraction===undefined ? dateBoundary(days,recipe.testFrom) : Math.floor(days.length*(1-fraction));
  const tune=recipe.validationFrom===undefined ? test : dateBoundary(days,recipe.validationFrom);
  check(test<days.length && (recipe.validationFrom===undefined || tune<test) &&
    races[0].day<days[test].day,"Invalid validation or test window");
  const block=recipe.blockDays ?? 7;
  check(Number.isSafeInteger(block) && block>0,"Invalid blockDays");
  const scored=cases.map(({id,name,model="racerank",settings:params={}})=>{
    const adapter=model==="racerank" ? {version:metadata.version,create:rankingVariant} : adapters.get(model);
    check(adapter?.version && typeof adapter.create==="function","Missing versioned study adapter: "+model);
    const {training="class-wide",...config}=params;
    check(["class-wide","each-main"].includes(training),"Unknown training field");
    const evidence = {};
    for (const key of ["speed","qualifying"]) {
      if (!(params[key+"Weight"] > 0)) continue;
      evidence[key] = priorOrders(races, key, days[test].day, params);
      check(evidence[key],"No usable "+key+" orders");
    }
    const testDays=days.slice(test).map(()=>({races:0,pairs:0,accuracy:0,logLoss:0,brier:0}));
    const byDay=new Map(days.slice(test).map((r,i)=>[r.day,testDays[i]]));
    const {tuning,evaluation}=replay(races,adapter,{...config,anchor:days[tune].date},{
      training,tuneFrom:days[tune].day,evaluateFrom:days[test].day,
      onScore(day,score) {
        const row=byDay.get(day);
        if (!row) return;
        row.races++;
        for (const k of ["pairs","accuracy","logLoss","brier"]) row[k]+=score[k];
      }
    });
    check(evaluation.pairs && (test===tune || tuning.pairs),"No decisive comparisons in study window");
    return {id,...(name && {name}),model,version:adapter.version,settings:params,testDays,evidence,
      ...(model==="racerank" && {profile:ratingProfile({...config,anchor:days[tune].date})}),
      ...(tune<test && {validation:tuning}),evaluation};
  });
  const baseline=scored.find(c=>c.id===recipe.baseline);
  const blocks=Math.ceil((days.length-test)/block);
  const results=scored.map(({testDays,...row})=>{
    const delta=pairedDifference([{trial:{testDays},base:baseline}],"trial","base",block);
    return {...row,vsBaseline:delta};
  });
  const selected=tune<test ? scored.reduce((a,b)=>a.validation.logLoss<=b.validation.logLoss?a:b).id : null;
  const inputs=dataset.provenance && inputPins(dataset.provenance);
  const qualifyingOnly=races.filter(r=>r.trainingOnly && r.qualifying).length;
  return {schemaVersion:1,recipe:structuredClone(recipe),
    dataset:{...reportCounts(dataset.counts),sha256:dataset.sha256,inputs,
      speedOnly:races.filter(r=>r.trainingOnly && r.speed).length,...(qualifyingOnly && {qualifyingOnly})},
    protocol:{trainingFrom:races[0].date,validationFrom:tune<test?days[tune].date:null,
      testFrom:days[test].date,through:days.at(-1).date,scoringDays:days.length-test,blockDays:block,blocks,
      resamples:results[0].vsBaseline.logLoss.interval ? samples : 0,seed:49717,
      unit:"equal race weight",selection:selected?"lowest validation log loss":null},
    selected,results};
}
