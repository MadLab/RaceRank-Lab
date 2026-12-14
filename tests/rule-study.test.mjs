import assert from "node:assert/strict";
import { test } from "node:test";
import { replay } from "../lib/benchmark.js";
import { readDataset } from "../lib/dataset.js";
import { models } from "../lib/models.js";
import { studyRules } from "../lib/rule-study.js";

test("rule variants score the same finishes and the reference matches the RaceRank adapter", async () => {
  const dataset = await readDataset(new URL("../data/sample.orr.zip", import.meta.url));
  const {cases} = studyRules(dataset, "Sample");
  const days = [...new Set(dataset.races.map(race => race.day))];
  const evaluateFrom = days[Math.floor(days.length * 0.75)];
  const reference = replay(dataset.races, models[0], {tau: 0.5}, {tuneFrom: evaluateFrom, evaluateFrom}).evaluation;
  assert.deepEqual(cases.find(row => row.id === "default").evaluation, reference);
  for (const {evaluation} of cases) {
    assert.equal(evaluation.pairs, reference.pairs);
    assert.equal(evaluation.races, reference.races);
  }
  for (const id of ["field-equal", "newcomer-fixed", "age-2", "pull-none", "each-main"]) {
    assert.notEqual(cases.find(row => row.id === id).evaluation.logLoss, reference.logLoss);
  }
});
