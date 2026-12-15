import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {calibrationRuns, calibrationView} from "../lib/calibration.js";
import {exampleReportFiles} from "../lib/example-reports.js";

const read = sport => JSON.parse(readFileSync(new URL("../reports/" + exampleReportFiles[sport] + ".json", import.meta.url)));

test("calibration lines break across empty groups without losing isolated observations", () => {
  const a = {confidence: 0.51, accuracy: 0.49, pairs: 20};
  const b = {confidence: 0.62, accuracy: 0.5, pairs: 2};
  const empty = {confidence: null, accuracy: null, pairs: 0};
  const c = {confidence: 0.91, accuracy: 1, pairs: 1};
  assert.deepEqual(calibrationRuns([a, b, empty, empty, c]), [[a, b], [c]]);
  assert.deepEqual(calibrationRuns([empty]), []);
  assert.deepEqual(calibrationRuns([a, b, c], {chess: true}), [[a], [b], [c]]);
});

test("zoomed chess spreads the main groups across both axes and leaves every game in full range", () => {
  const {models} = read("chess");
  const zoom = calibrationView(models, {chess: true, zoomed: true});
  assert.ok(zoom.zoomed);
  assert.equal(zoom.series.length, models.length - 2);
  const points = zoom.series.flatMap(model => model.runs.flat());
  assert.ok(points.every(bin => bin.pairs >= 10));
  for (const [axis, field] of [[zoom.x, "confidence"], [zoom.y, "accuracy"]]) {
    const values = points.map(bin => bin[field] * 100);
    assert.ok(Math.min(...values) >= axis.min && Math.max(...values) <= axis.max);
    assert.ok(Math.max(...values) - Math.min(...values) > (axis.max - axis.min) / 2);
  }
  const full = calibrationView(models, {chess: true});
  assert.equal(full.series.length, models.length);
  for (const {id, runs} of full.series) {
    const {evaluation} = models.find(model => model.id === id);
    assert.deepEqual(runs.flat(), evaluation.calibration.filter(bin => bin.pairs));
    assert.equal(runs.flat().reduce((n, bin) => n + bin.pairs, 0), evaluation.races);
    assert.ok(runs.every(run => run.length === 1 || run.every(bin => bin.pairs >= 10)));
  }
});

test("a small chess sample falls back to full range and constant values produce finite axes", () => {
  const point = {pairs: 1, accuracy: 1, confidence: 1};
  const models = [{id: "example", evaluation: {calibration: [point]}}];
  const options = {chess: true, zoomed: true};
  const small = calibrationView(models, options);
  assert.equal(small.zoomed, false);
  assert.deepEqual(small.series[0].runs, [[point]]);
  point.pairs = 10;
  const {x, y} = calibrationView(models, options);
  for (const axis of [x, y]) assert.ok(axis.min < axis.max && axis.max === 100);
});

test("every racing example keeps its full set of confidence groups and its 50–100% scale", () => {
  for (const sport of Object.keys(exampleReportFiles).filter(sport => sport !== "chess")) {
    const {models} = read(sport);
    const {x, series} = calibrationView(models, {zoomed: true});
    assert.deepEqual(x, {min: 50, max: 100, step: 10});
    assert.deepEqual(series.flatMap(line => line.runs.flat()),
      models.flatMap(model => model.evaluation.calibration.filter(bin => bin.pairs)));
  }
});
