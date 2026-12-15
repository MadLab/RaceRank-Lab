import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
import {buildSeason, packSeason} from "../lib/write-orr.js";
import demo from "../studies/interpretations.json" with {type: "json"};

const run = (...args) => spawnSync(process.execPath, ["tools/interpretations.mjs", ...args], {
  encoding: "utf8", cwd: new URL("../", import.meta.url),
});

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "interpretations-"));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return file => join(dir, file);
}

test("the example compares three field weights on the same outcomes", () => {
  const sample = run("studies/interpretations.json", "data/examples/kart-league.orr.zip");
  assert.equal(sample.status, 0, sample.stderr);
  const report = JSON.parse(sample.stdout);
  assert.deepEqual(report.recipe, demo);
  assert.deepEqual(report.cases.map(c => c.id), demo.cases.map(c => c.id));
  assert.ok(report.cases.every(c => c.evaluation.races === 4 && c.evaluation.pairs > 0));
  assert.match(report.inputs.target, /^[0-9a-f]{64}$/);
  assert.match(report.settingsSha256, /^[0-9a-f]{64}$/);
});

test("a revised training archive can use different pools and replay requires both inputs", async t => {
  const path = scratch(t), report = path("report.json"), recipe = path("recipe.json");
  const target = path("marker-target.orr.zip"), other = path("marker-alternate.orr.zip");
  const events = Array.from({length: 8}, (_, day) => ({day, fields: [{
    pool_id: "division", field_id: "r" + day,
    finish: [{racer_id: "marker-a", place: 1}, {racer_id: "marker-b", place: 2}],
  }]}));
  writeFileSync(target, await packSeason(buildSeason(events, "league")));
  for (const event of events) event.fields[0].pool_id = "open";
  events[5].fields[0].finish.reverse().forEach((row, i) => { row.place = i + 1; });
  writeFileSync(other, await packSeason(buildSeason(events, "league")));
  writeFileSync(recipe, JSON.stringify({...demo, id: "revision", question: "Did the correction matter?",
    cases: [{id: "recorded"}, {id: "updated", source: "revised", pools: {open: "all"}, evaluationPools: {division: "all"}}]}));
  const args = [target, "--source", "revised=" + other];
  const save = () => run(recipe, ...args, "--output", report);
  const saved = save();
  assert.equal(saved.status, 0, saved.stderr);
  if (process.platform !== "win32") assert.equal(statSync(report).mode & 0o777, 0o600);
  assert.match(save().stderr, /EEXIST/);
  const json = readFileSync(report, "utf8");
  assert.doesNotMatch(json, /marker-/);
  const doc = JSON.parse(json);
  assert.notEqual(doc.inputs.target, doc.inputs.revised);
  assert.notEqual(doc.cases[0].evaluation.logLoss, doc.cases[1].evaluation.logLoss);
  const replay = () => run("--replay", report, ...args);
  assert.equal(replay().status, 0);
  assert.match(run("--replay", report, target, "--source", "revised=" + target).stderr, /fingerprint/);
  writeFileSync(report, JSON.stringify({...doc, cases: []}));
  assert.match(replay().stderr, /differs/);
  doc.recipe.cases[0].settings = {practiceWeight: 0.5};
  writeFileSync(report, JSON.stringify(doc));
  assert.match(replay().stderr, /settings or model version changed/);
});

test("settings must be recognized and weighted orders must exist in training", t => {
  const recipe = scratch(t)("recipe.json");
  const check = row => {
    writeFileSync(recipe, JSON.stringify({...demo, cases: [{id: "base"}, {id: "trial", ...row}]}));
    const result = run(recipe, "data/examples/kart-league.orr.zip");
    assert.notEqual(result.status, 0);
    return result.stderr;
  };
  assert.match(check({model: "./script.js"}), /Unknown study setting/);
  assert.match(check({settings: {rating: {starting_rdd: 200}}}), /Unknown study setting/);
  assert.match(check({source: "alternative"}), /Missing --source/);
  assert.match(check({settings: {speedWeight: 0.5}}), /No usable prior speed/);
});
