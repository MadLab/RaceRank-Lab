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
