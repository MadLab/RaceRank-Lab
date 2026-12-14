import { models, leagueModels } from "./models.js";
import { trainingFields } from "./race-data.js";

const round = value => Math.round(value * 1e6) / 1e6;
const clamp = value => Math.max(1e-9, Math.min(1 - 1e-9, value));
const daysOf = races => [...new Set(races.map(race => race.day))];

function sameDay(races) {
  const groups = [];
  for (const race of races) {
    if (groups.at(-1)?.[0].day !== race.day) groups.push([]);
    groups.at(-1).push(race);
  }
  return groups;
}

function tally() {
  const sum = {races: 0, pairs: 0, accuracy: 0, logLoss: 0, brier: 0};
  const bins = Array.from({length: 5}, (_, i) => ({confidenceFrom: i / 10 + 0.5, pairs: 0, confidence: 0, accuracy: 0}));
  return {
    add(pairs) {
      if (!pairs.length) return;
      const total = {accuracy: 0, logLoss: 0, brier: 0};
      for (const {probability, outcome} of pairs) {
        if (!Number.isFinite(probability) || probability < 0 || probability > 1) throw new Error("A model returned an invalid probability.");
        const p = clamp(probability);
        const correct = probability === 0.5 ? 0.5 : Number((probability > 0.5) === Boolean(outcome));
        total.accuracy += correct;
        total.logLoss -= Math.log(outcome ? p : 1 - p);
        total.brier += (probability - outcome) ** 2;
        const confidence = Math.max(probability, 1 - probability);
        const bin = bins[Math.min(4, Math.floor((confidence - 0.5) * 10))];
        bin.pairs++;
        bin.confidence += confidence;
        bin.accuracy += correct;
      }
      sum.races++;
      sum.pairs += pairs.length;
      for (const key of Object.keys(total)) {
        total[key] /= pairs.length;
        sum[key] += total[key];
      }
      return {...total, pairs: pairs.length};
    },
    result() {
      return {
        races: sum.races, pairs: sum.pairs,
        accuracy: sum.races ? round(sum.accuracy / sum.races) : null,
        logLoss: sum.races ? round(sum.logLoss / sum.races) : null,
        brier: sum.races ? round(sum.brier / sum.races) : null,
        calibration: bins.map(bin => ({
          confidenceFrom: bin.confidenceFrom, pairs: bin.pairs,
          confidence: bin.pairs ? round(bin.confidence / bin.pairs) : null,
          accuracy: bin.pairs ? round(bin.accuracy / bin.pairs) : null,
        })),
      };
    },
  };
}

function predict(race, state, details) {
  const order = [...race.field].sort((a, b) => a.id.localeCompare(b.id));
  const snapshot = state.snapshot(order.map(({id}) => ({id})), race.date);
  const pairs = [];
  for (const [i, a] of order.entries()) {
    for (const b of order.slice(i + 1)) {
      if (a.place === b.place) continue;
      pairs.push({a: a.id, b: b.id, outcome: Number(a.place < b.place), probability: snapshot.predicts(a.id, b.id)});
    }
  }
  if (!details) return {pairs};
  const racers = order.map(({id, place}) => ({id, place, expectedPlace: 1, before: round(snapshot.rating(id))}));
  const byId = new Map(racers.map(racer => [racer.id, racer]));
  for (const pair of pairs) {
    byId.get(pair.a).expectedPlace += 1 - pair.probability;
    byId.get(pair.b).expectedPlace += pair.probability;
  }
  // Tied outcomes still belong to the predicted field even though the benchmark skips scoring their pairs.
  for (const [i, a] of order.entries()) {
    for (const b of order.slice(i + 1)) {
      if (a.place !== b.place) continue;
      const p = snapshot.predicts(a.id, b.id);
      byId.get(a.id).expectedPlace += 1 - p;
      byId.get(b.id).expectedPlace += p;
    }
  }
  return {pairs, racers};
}

export function replay(races, model, params, {tuneFrom, evaluateFrom, training = "class-wide", details = false, onScore}) {
  const states = new Map(), tuning = tally(), evaluation = tally(), reports = new Map();
  const stateFor = pool => {
    if (!states.has(pool)) states.set(pool, model.create(params));
    return states.get(pool);
  };
  for (const group of sameDay(races)) {
    const day = group[0].day;
    if (day >= tuneFrom) {
      for (const race of group) {
        if (race.trainingOnly) continue;
        const isTest = day >= evaluateFrom;
        const prediction = predict(race, stateFor(race.pool), isTest && details);
        const score = (isTest ? evaluation : tuning).add(prediction.pairs);
        if (score) onScore?.(day, score);
        if (isTest && details) reports.set(race.id, prediction);
      }
    }
    for (const race of group) {
      const state = stateFor(race.pool);
      for (const field of trainingFields(race.field, training)) state.observe(field, race.date, race);
    }
    if (details && day >= evaluateFrom) {
      for (const race of group) {
        const state = stateFor(race.pool);
        if (race.trainingOnly) continue;
        for (const racer of reports.get(race.id).racers) {
          racer.expectedPlace = round(racer.expectedPlace);
          racer.after = round(state.rating(racer.id, race.date));
        }
      }
    }
  }
  return {tuning: tuning.result(), evaluation: evaluation.result(), reports};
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
