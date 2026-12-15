import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {exampleReportFiles} from "../lib/example-reports.js";
import {leagueModels} from "../lib/models.js";
import {checkExample} from "../tools/check-example.mjs";

const read = name => JSON.parse(readFileSync(new URL("../reports/" + name + ".json", import.meta.url)));

test("every sport compares both RaceRank models and per-race Glicko-2 on the same holdout", () => {
  assert.ok(!leagueModels.some(m => m.id.startsWith("racerank-pro")));
  for (const name of Object.values(exampleReportFiles)) {
    const report = read(name);
    checkExample(report);
    const version = id => report.models.find(m => m.id === id).version;
    assert.match(version("standard-glicko2"), /per race.*symmetric forecast/);
    assert.equal(version("glicko2"), "RaceRank 0.5.0");
  }
});

test("a precomputed result cannot carry individual forecasts or change coverage", () => {
  const report = read(exampleReportFiles.rc);
  const row = report.models.find(m => m.id === "racerank-pro");
  row.evaluation.forecasts = [];
  assert.throws(() => checkExample(report));
  delete row.evaluation.forecasts;
  row.evaluation.pairs++;
  assert.throws(() => checkExample(report), /pair count/);
});

test("the scoring date, history coverage and phase sizes must match the report", () => {
  for (const breakReport of [
    r => r.protocol.timeline.phases[0].results++,
    r => r.protocol.timeline.phases[1].firstDate = r.protocol.timeline.phases[0].lastDate,
    r => r.protocol.timeline.rematches = r.protocol.timeline.previouslySeenPairs + 1,
    r => r.protocol.evaluateFrom++,
    r => r.protocol.tuneFrom++,
  ]) {
    const report = read(exampleReportFiles.f1);
    breakReport(report);
    assert.throws(() => checkExample(report));
  }
});

test("FPV publishes aggregate results and no individual forecasts", () => {
  const report = read(exampleReportFiles.fpv);
  assert.equal(report.protocol.timeline.previouslySeenPairs,report.protocol.timeline.pairs);
  assert.doesNotMatch(JSON.stringify(report), /lab:entrant-|\.orr\.zip/);
  const row = report.models[0];
  row.evaluation.forecasts = [];
  assert.throws(() => checkExample(report));
  delete row.evaluation.forecasts;
  report.dataset.entrants = [];
  assert.throws(() => checkExample(report));
});
