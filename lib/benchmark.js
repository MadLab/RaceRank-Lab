import { models, leagueModels } from "./models.js";
import {replay, round, daysOf} from "./replay.js";
export {replay};

function mergeReports(races, entries) {
  return races.map(race => {
    const forecasts = entries.map(({model, run}) => ({model: model.id, ...run.reports.get(race.id)}));
    const pairs = forecasts[0].pairs.map(({a, b, outcome}, i) => {
      const probabilities = Object.fromEntries(forecasts.map(f => [f.model, round(f.pairs[i].probability)]));
      const values = Object.values(probabilities);
      return {a, b, winner: outcome ? a : b, range: round(Math.max(...values) - Math.min(...values)), probabilities};
    }).sort((a, b) => b.range - a.range);
    return {id: race.id, day: race.day, pool: race.pool, practice: race.practice, fieldSize: race.field.length,
      disagreement: pairs[0]?.range ?? 0, pairs, racers: Object.fromEntries(forecasts.map(({model, racers}) => [model, racers]))};
  });
}

export function leagueInputs(races) {
  const unique = new Set();
  for (const race of races) for (const racer of race.field) unique.add(racer.id);
  const names = [...unique].sort((a, b) => a.localeCompare(b));
  const ids = new Map(names.map((name, i) => [name, `r${String(i).padStart(8, "0")}`]));
  return {
    races: races.map(race => ({...race, field: race.field.map(racer => ({...racer, id: ids.get(racer.id)}))})),
    restore: id => names[Number(id.slice(1))],
  };
}

export function benchmark(dataset, {training = "class-wide", details = true, label = "Local dataset", dataVersion,
    qualifying = false, ratedOnly = false, league = false, onModel} = {}) {
  if (!["class-wide", "each-main"].includes(training)) throw new Error("Use class-wide or each-main training.");
  if (league && (qualifying || training !== "class-wide")) throw new Error("League comparisons use full finishing orders.");
  const {races, restore} = league ? leagueInputs(dataset.races) : dataset;
  const qualifyingFields = qualifying ? races.filter(race => race.qualifying?.length >= 2).length : 0;
  if (qualifying && !qualifyingFields) throw new Error("The qualifying comparison needs races with qualifying orders.");
  const days = daysOf(races);
  const tuneFrom = days[Math.floor(days.length * 0.4)];
  const evaluateFrom = days[Math.floor(days.length * 0.75)];
  const development = races.filter(race => race.day < evaluateFrom);
  const heldOut = races.filter(race => race.day >= evaluateFrom);
  const entries = (league ? leagueModels : models).map(model => {
    const settings = model.candidates.map(params => qualifying ? {...params, qualifyingWeight: 1} : params);
    const candidates = settings.length === 1 ? [] : settings.map(params => {
      return {params, validation: replay(development, model, params, {tuneFrom, evaluateFrom, training}).tuning};
    });
    const best = [...candidates].sort((a, b) => (a.validation.logLoss ?? Infinity) - (b.validation.logLoss ?? Infinity))[0];
    const params = best?.params ?? settings[0];
    const run = replay(races, model, params, {tuneFrom, evaluateFrom, training, details});
    if (settings.length === 1) candidates.push({params, validation: run.tuning});
    onModel?.(model.label);
    return {model, params, candidates, run};
  });
  const raceReports = details ? mergeReports(heldOut, entries) : [];
  if (restore) {
    for (const race of raceReports) {
      for (const standings of Object.values(race.racers)) for (const row of standings) row.id = restore(row.id);
      for (const pair of race.pairs) {
        pair.a = restore(pair.a);
        pair.b = restore(pair.b);
        pair.winner = restore(pair.winner);
      }
    }
  }
  return {
    schemaVersion: 1,
    dataset: {label, ...dataset.counts, ...(details && dataset.provenance && {inputs:dataset.provenance}), ...(dataVersion ? {version: dataVersion} : {}), ...(details && dataset.sha256 ? {sha256: dataset.sha256} : {})},
    protocol: {training, days: days.length, tuneFrom, evaluateFrom, evaluationRaces: heldOut.length,
      ...(qualifying && {qualifying, qualifyingFields}), ...(ratedOnly && {ratedOnly})},
    models: entries.map(({model, params, candidates, run}) => ({
      id: model.id, label: model.label, version: model.version, ...(model.source && {source: model.source}), settings: params, candidates,
      validation: run.tuning, evaluation: run.evaluation,
    })),
    ...(details ? {races: raceReports} : {}),
  };
}
