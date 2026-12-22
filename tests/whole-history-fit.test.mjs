import test from "node:test";
import assert from "node:assert/strict";
import {replay} from "../lib/benchmark.js";
import {leagueModels} from "../lib/models.js";
import {wholeHistorySettings} from "../lib/history-models.js";

test("Whole-History Rating reports the fits that stopped at their limit", () => {
  const model = leagueModels.find(m => m.id === "whole-history-rating");
  const races = Array.from({length: 8}, (_, i) => ({id: "r" + i, pool: "open", day: i,
    date: `2026-01-0${i + 1}`, field: ["a", "b", "c"].map((id, j) => ({id, place: (i + j) % 3 + 1}))}));
  const fit = limits => replay(races, model, {...wholeHistorySettings, ...limits}, {tuneFrom: 0, evaluateFrom: 4}).fit;
  assert.deepEqual(fit({initialIterations: 1, dailyIterations: 1, fitTolerance: 1e-12}), {fits: 7, nonconverged: 7});
  assert.deepEqual(fit({initialIterations: 5000, dailyIterations: 5000}), {fits: 7, nonconverged: 0});
});
