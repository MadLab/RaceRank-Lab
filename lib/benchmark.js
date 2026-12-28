import {reportCounts} from "./report-counts.js";
import { models, leagueModels } from "./models.js";
import {forecastModel, checkCalendar} from "./benchmark-forecasts.js";
import {replay as replayChronological, round, daysOf} from "./replay.js";
import {finishDay} from "./multi-day.js";
import {decisive, priorOrders} from "./race-data.js";
export function replay(races, model, params, options) {
  checkCalendar(races);
  return replayChronological(races, forecastModel(model), params, options);
}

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

export function benchmark(dataset, {training = "class-wide", details = false, label = "Local dataset", dataVersion,
    qualifying = false, ratedOnly = false, league = false, onModel} = {}) {
  if (!["class-wide", "each-main"].includes(training)) throw new Error("Use class-wide or each-main training.");
  if (league && (qualifying || training !== "class-wide")) throw new Error("League comparisons use full finishing orders.");
  const finishes = dataset.races.filter(r => !r.trainingOnly);
  const {races, restore} = league ? leagueInputs(finishes) : {races: finishes};
  checkCalendar(races);
  const days = daysOf(races);
  const tuneFrom = days[0];
  const evaluateFrom = days[Math.floor(days.length * 0.75)];
  const development = races.filter(race => finishDay(race) < evaluateFrom);
  const heldOut = races.filter(race => race.day >= evaluateFrom);
  const scoredRaces = heldOut.filter(decisive).length;
  if (!scoredRaces) throw Error("No decisive comparisons in the held-out period.");
  if (!development.some(decisive)) throw Error("No decisive comparisons for tuning.");
  const qualifyingFields = qualifying ? priorOrders(races, "qualifying", evaluateFrom, {training}) : 0;
  if (qualifying && !qualifyingFields) throw Error("The qualifying comparison needs usable prior qualifying orders.");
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
    return {model: forecastModel(model), params, candidates, run};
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
    dataset: {label, ...reportCounts(dataset.counts), ...(details && dataset.provenance && {inputs:dataset.provenance}), ...(dataVersion ? {version: dataVersion} : {}), ...(details && dataset.sha256 ? {sha256: dataset.sha256} : {})},
    protocol: {forecastVersion: 4, training, days: days.length, tuneFrom, evaluateFrom, evaluationRaces: heldOut.length, scoredRaces,
      ...(qualifying && {qualifying, qualifyingFields}), ...(ratedOnly && {ratedOnly})},
    models: entries.map(({model, params, candidates, run}) => ({
      id: model.id, label: model.label, version: model.version, ...(model.source && {source: model.source}), settings: params, candidates,
      ...(model.profile && {profile: model.profile(params)}), validation: run.tuning, evaluation: run.evaluation,
      ...(run.diverged && {diverged: run.diverged}), ...(run.fit && {fit: run.fit}),
    })),
    ...(details ? {races: raceReports} : {}),
  };
}
