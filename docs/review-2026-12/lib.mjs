// Shared by the review scripts. Pass the season built from public sources as FILE.
import {readFileSync} from "node:fs";
import {readDataset} from "../../lib/dataset.js";
import {leagueInputs} from "../../lib/benchmark.js";
import {leagueModels} from "../../lib/models.js";
import {replayExampleModel} from "../../lib/replay-example.js";
import {exampleWindow} from "../../lib/example-windows.js";
import {exampleReportFiles} from "../../lib/example-reports.js";

export const model = id => leagueModels.find(m => m.id === id);

export async function load(sport, file) {
  const {races} = leagueInputs((await readDataset(file)).races);
  const {evaluation} = exampleWindow(sport, races);
  const report = JSON.parse(readFileSync(new URL(`../../reports/${exampleReportFiles[sport]}.json`, import.meta.url)));
  return {races, from: races.find(r => r.date >= evaluation).day,
    settings: Object.fromEntries(report.models.map(m => [m.id, m.settings]))};
}

// `learn` scores the forecasts before the cutoff, `predict` those after it.
export function run(data, id, params, {races = data.races, learnFrom = races[0].day} = {}) {
  const perRace = [];
  const {tuning, evaluation} = replayExampleModel(races, model(id), params,
    {tuneFrom: learnFrom, evaluateFrom: data.from, onScore: (day, score) => perRace.push({day, ...score})});
  return {learn: tuning, predict: evaluation, perRace};
}

export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let v = Math.imul(seed ^ (seed >>> 15), seed | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 2 ** 32;
  };
}
