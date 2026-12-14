import {replay} from "./benchmark.js";
import {models} from "./models.js";

const glicko1 = models.find(model => model.id === "glicko1");
const glicko2 = models.find(model => model.id === "glicko2");
const startingRds = [150, 200, 350];
const reference = {tau: 0.5, startingRd: 200, startingVolatility: 0.06};
const glicko2Candidates = startingRds.flatMap(startingRd => [0.035, 0.06, 0.12]
  .map(startingVolatility => ({tau: reference.tau, startingRd, startingVolatility})));
const glicko1Candidates = startingRds.flatMap(startingRd => [5, 10, 20].map(c => ({startingRd, c})));
const blockSize = 14;
const samples = 4000;

function sumScores(scores) {
  const sum = {races: 0, pairs: 0, accuracy: 0, logLoss: 0, brier: 0};
  for (const row of scores) {
    sum.races += row.races;
    sum.pairs += row.pairs;
    sum.accuracy += row.accuracy;
    sum.logLoss += row.logLoss;
    sum.brier += row.brier;
  }
  return sum;
}

function average(totals) {
  const {races, pairs, accuracy, logLoss, brier} = totals;
  return {races, pairs, accuracy: accuracy / races, logLoss: logLoss / races, brier: brier / races};
}

function run(dataset, days, model, settings) {
  const byDay = days.map(() => ({races: 0, pairs: 0, accuracy: 0, logLoss: 0, brier: 0}));
  const indexByDay = new Map(days.map((day, index) => [day, index]));
  replay(dataset.races, model, settings, {tuneFrom: days[0], evaluateFrom: days[0], onScore(day, score) {
    const total = byDay[indexByDay.get(day)];
    total.races++;
    total.pairs += score.pairs;
    total.accuracy += score.accuracy;
    total.logLoss += score.logLoss;
    total.brier += score.brier;
  }});
  return {settings, byDay};
}

function evaluate(runs, start, boundary, end) {
  // Settings can depend on validation days only. Earlier scores never see later race results.
  const [best] = runs.map(run => ({run, validation: average(sumScores(run.byDay.slice(start, boundary)))}))
    .sort((a, b) => a.validation.logLoss - b.validation.logLoss);
  if (!best.validation.races) throw new Error("A tuning window has no non-tied results to score.");
  const testDays = best.run.byDay.slice(boundary, end);
  const test = average(sumScores(testDays));
  if (!test.races) throw new Error("A test window has no non-tied results to score.");
  return {settings: best.run.settings, validation: best.validation, test, testDays};
}

export function pairedDifference(windows, left, right, daysPerBlock=blockSize) {
  const blockWindows = windows.map(window => {
    const a = window[left].testDays;
    const b = window[right].testDays;
    const blocks = [];
    for (let i = 0; i < a.length; i += daysPerBlock) {
      const x = sumScores(a.slice(i, i + daysPerBlock));
      const y = sumScores(b.slice(i, i + daysPerBlock));
      if (x.races !== y.races || x.pairs !== y.pairs) throw new Error("Models scored different results.");
      blocks.push({races: x.races, pairs: x.pairs, accuracy: x.accuracy - y.accuracy,
        logLoss: x.logLoss - y.logLoss, brier: x.brier - y.brier});
    }
    return blocks;
  });
  let seed = 49717;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const draws = Array.from({length: samples}, () => average(sumScores(blockWindows.flatMap(blocks =>
    blocks.map(() => blocks[Math.floor(random() * blocks.length)]))))).filter(draw => draw.races);
  const point = average(sumScores(blockWindows.flat()));
  const result = {};
  for (const key of ["accuracy", "logLoss", "brier"]) {
    const sorted = draws.map(draw => draw[key]).sort((a, b) => a - b);
    result[key] = {difference: point[key], interval: [sorted[Math.floor(sorted.length * 0.025)],
      sorted[Math.floor(sorted.length * 0.975)]]};
  }
  return result;
}

export function studyGlicko(dataset, label, {ratedOnly = false, qualifying = false} = {}) {
  const days = [...new Set(dataset.races.map(race => race.day))];
  if (days.length < 20) throw new Error("Use at least 20 race days for the rolling Glicko study.");
  const qualifyingFields = dataset.races.filter(race => race.qualifying?.length >= 2).length;
  if (qualifying && !qualifyingFields) throw new Error("The qualifying study needs races with qualifying orders.");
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
  return {
    schemaVersion: 1,
    dataset: {label, days: days.length, ratedOnly, ...(qualifying && {qualifyingFields})},
    protocol: {fractions, tuningMetric: "logLoss", blockSize, samples, glicko1Candidates: firstCandidates,
      glicko2Candidates: secondCandidates, reference: fixedSettings},
    windows: windows.map(window => Object.fromEntries(Object.entries(window).map(([id, {settings, validation, test}]) =>
      [id, {settings, validation, test}]))),
    totals: Object.fromEntries(["glicko1", "glicko2", "reference"].map(id =>
      [id, average(sumScores(windows.flatMap(window => window[id].testDays)))])),
    differences: {
      tunedVersusGlicko1: pairedDifference(windows, "glicko2", "glicko1"),
      tunedVersusReference: pairedDifference(windows, "glicko2", "reference"),
    },
  };
}
