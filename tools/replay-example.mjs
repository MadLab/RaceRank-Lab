import {readFile,writeFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {readDataset,readCollection} from "../lib/dataset.js";
import {exampleReportFiles} from "../lib/example-reports.js";
import {replayExample} from "../lib/replay-example.js";
import {chessGames} from "../lib/orr.js";
import {benchmarkChess} from "../lib/chess-benchmark.js";
import {benchmarkTimeline} from "../lib/benchmark-window.js";
import {exampleWindow} from "../lib/example-windows.js";

const [sport,input,output] = process.argv.slice(2);
if (!Object.hasOwn(exampleReportFiles,sport) || !input) {
  throw Error("Usage: node tools/replay-example.mjs SPORT SOURCE.orr.zip [OUTPUT.json]");
}
const file = new URL("../reports/"+exampleReportFiles[sport]+".json",import.meta.url);
const original = JSON.parse(await readFile(file,"utf8"));
let report;
if (sport === "chess") {
  const source = chessGames(await readCollection(input));
  const plan = exampleWindow(sport,source.games);
  const modelSettings = Object.fromEntries(original.models.map(model=>[model.id,model.settings]));
  report = benchmarkChess(source,{calibrationFrom:original.protocol.calibrationFrom,evaluateFrom:plan.evaluation,modelSettings});
  report.protocol.timeline = benchmarkTimeline(source.games.toSorted((a,b)=>a.date.localeCompare(b.date)),plan);
} else {
  const data = await readDataset(input,{ratedOnly:sport==="rc"});
  const settings = Object.fromEntries(original.models.map(m=>[m.id,m.settings]));
  report = replayExample(sport,data,settings,original.dataset.label);
}
assert.deepEqual(report.protocol.timeline,original.protocol.timeline,"Coverage differs from the example.");
const open = original.models.filter(m=>!m.settings.precomputed);
assert.equal(report.models.length,open.length);
for (const model of report.models) {
  const expected = open.find(row=>row.id===model.id);
  assert.ok(expected, model.id+" is missing in the saved example");
  if (sport === "chess") {
    assert.deepEqual(model.drawColorCalibration, expected.drawColorCalibration, model.id+" calibration differs");
    assert.deepEqual(model.validation, expected.validation, model.id+" learning scores differ");
  }
  assert.deepEqual(model.evaluation,expected.evaluation,model.id+" evaluation differs");
  if (model.diverged) console.warn(model.id+" ratings diverged for "+model.diverged+" racers. Its score is not a fair baseline.");
}
if (output) await writeFile(output,JSON.stringify(report,null,2)+"\n");
console.log("Verified",report.models.length,"open entries on",report.protocol.evaluationRaces,"results.");
