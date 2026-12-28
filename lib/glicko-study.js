import {reportCounts} from "./report-counts.js";
import {replay} from "./benchmark.js";
import {models} from "./models.js";
import {finishDay} from "./multi-day.js";
import {priorOrders} from "./race-data.js";

import {pairedDifference,sumScores,average,blockSize,samples} from "./paired.js";
export {pairedDifference};

const glicko1 = models.find(model => model.id === "glicko1");
const glicko2 = models.find(model => model.id === "glicko2");
const startingRds = [150, 200, 350];
const reference = {tau: 0.5, startingRd: 200, startingVolatility: 0.06};
const glicko2Candidates = startingRds.flatMap(startingRd => [0.035, 0.06, 0.12]
  .map(startingVolatility => ({tau: reference.tau, startingRd, startingVolatility})));
const glicko1Candidates = startingRds.flatMap(startingRd => [5, 10, 20].map(c => ({startingRd, c})));
function run(dataset, days, model, settings) {
  const empty = () => ({races: 0, pairs: 0, accuracy: 0, logLoss: 0, brier: 0});
  const byDay = days.map(empty), rows = [];
  const indexByDay = new Map(days.map((day, index) => [day, index]));
  function add(total, score) {
    total.races++;
    total.pairs += score.pairs;
    total.accuracy += score.accuracy;
    total.logLoss += score.logLoss;
    total.brier += score.brier;
  }
  replay(dataset.races, model, settings, {tuneFrom: days[0], evaluateFrom: days[0], onScore(day, score, race) {
    const index = indexByDay.get(day);
    add(byDay[index], score);
    rows.push({index, finish: finishDay(race), score});
  }});
  // Scores for days from start to boundary, leaving out races still running at the boundary.
  function known(start, boundary) {
    const totals = days.slice(start, boundary).map(empty);
    for (const {index, finish, score} of rows) {
      if (index >= start && index < boundary && finish < days[boundary]) add(totals[index - start], score);
    }
    return totals;
  }
  return {settings, byDay, known};
}

function evaluate(runs, start, boundary, end) {
  // Settings can depend only on results known before the test window. Earlier scores never see later race results.
  const [best] = runs.map(run => ({run, validation: average(sumScores(run.known(start, boundary)))}))
    .sort((a, b) => a.validation.logLoss - b.validation.logLoss);
  if (!best.validation.races) throw new Error("A tuning window has no non-tied results to score.");
  const testDays = best.run.byDay.slice(boundary, end);
  const test = average(sumScores(testDays));
  if (!test.races) throw new Error("A test window has no non-tied results to score.");
  return {settings: best.run.settings, validation: best.validation, test, testDays};
}

export function studyGlicko(dataset, label, {ratedOnly = false, qualifying = false} = {}) {
  const days = [...new Set(dataset.races.map(race => race.day))];
  if (days.length < 20) throw new Error("Use at least 20 race days for the rolling Glicko study.");
  const qualifyingFields = priorOrders(dataset.races, "qualifying", days[Math.floor(days.length * 0.55)]);
  if (qualifying && !qualifyingFields) throw Error("The qualifying study needs usable prior qualifying orders.");
  const weights = [0, 0.25, 0.5, 1];
  const fixedSettings = qualifying ? {...reference, startingRd: 350, qualifyingWeight: 0} : reference;
  const firstCandidates = qualifying ? weights.map(qualifyingWeight => ({startingRd: 350, c: 10, qualifyingWeight})) : glicko1Candidates;
  const secondCandidates = qualifying ? weights.map(qualifyingWeight => ({...fixedSettings, qualifyingWeight})) : glicko2Candidates;
  const fractions = [0.4, 0.55, 0.7, 0.85, 1];
  const [warmup, ...scoredDays] = fractions.map(fraction => Math.floor(days.length * fraction));
  const scoreDays = days.slice(warmup);
  const runCandidates = (model, candidates) => candidates.map(settings => run(dataset, scoreDays, model, settings));
  const first = runCandidates(glicko1, firstCandidates);
  const second = runCandidates(glicko2, secondCandidates);
  const fixed = second.filter(candidate => Object.entries(fixedSettings).every(([key, value]) => candidate.settings[key] === value));
  const boundaries = [0, ...scoredDays.map(count => count - warmup)];
  const windows = boundaries.slice(0, -2).map((start, i) => {
    const boundary = boundaries[i + 1], end = boundaries[i + 2];
    return {glicko1: evaluate(first, start, boundary, end), glicko2: evaluate(second, start, boundary, end),
      reference: evaluate(fixed, start, boundary, end)};
  });
  const differences = {
    tunedVersusGlicko1: pairedDifference(windows, "glicko2", "glicko1"),
    tunedVersusReference: pairedDifference(windows, "glicko2", "reference"),
  };
  return {
    schemaVersion: 1,
    dataset: {label, ...reportCounts(dataset.counts), days: days.length, ratedOnly, ...(qualifying && {qualifyingFields})},
    protocol: {fractions, tuningMetric: "logLoss", blockSize, samples: differences.tunedVersusGlicko1.logLoss.interval ? samples : 0, glicko1Candidates: firstCandidates,
      glicko2Candidates: secondCandidates, reference: fixedSettings},
    windows: windows.map(window => Object.fromEntries(Object.entries(window).map(([id, {settings, validation, test}]) =>
      [id, {settings, ...(id !== "glicko1" && {profile: glicko2.profile(settings)}), validation, test}]))),
    totals: Object.fromEntries(["glicko1", "glicko2", "reference"].map(id =>
      [id, average(sumScores(windows.flatMap(window => window[id].testDays)))])),
    differences,
  };
}
