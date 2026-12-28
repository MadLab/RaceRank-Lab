import {asLearned, finishDay} from "./multi-day.js";
import {observePeriod, ratingPeriods} from "./periods.js";

export const round = value => Math.round(value * 1e6) / 1e6;
const clamp = value => Math.max(1e-9, Math.min(1 - 1e-9, value));
export const daysOf = races => [...new Set(races.map(race => race.day))];

// On each day, the races to forecast and the results to learn from afterwards.
function calendar(races) {
  const starting = Map.groupBy(races, race => race.day);
  const finished = Map.groupBy(asLearned(races), race => race.day);
  return [...new Set([...starting.keys(), ...finished.keys()])].sort((a, b) => a - b)
    .map(day => ({day, starting: starting.get(day) ?? [], finished: finished.get(day) ?? []}));
}

export function tally() {
  const sum = {races: 0, pairs: 0, accuracy: 0, logLoss: 0, brier: 0};
  const bins = Array.from({length: 5}, (_, i) => ({confidenceFrom: i / 10 + 0.5, pairs: 0, confidence: 0, accuracy: 0}));
  function field() {
    const total = {accuracy: 0, logLoss: 0, brier: 0};
    let count = 0;
    return {
      add(probability, outcome) {
        count++;
        if (!Number.isFinite(probability) || probability < 0 || probability > 1) throw new Error("A model returned an invalid probability.");
        const p = clamp(probability);
        const correct = probability === 0.5 ? 0.5 : Number((probability > 0.5) === Boolean(outcome));
        total.accuracy += correct;
        total.logLoss -= Math.log(outcome ? p : 1 - p);
        total.brier += (probability - outcome) ** 2;
        const confidence = Math.max(probability, 1 - probability);
        const bin = bins[confidence < 0.6 ? 0 : confidence < 0.7 ? 1 :
          confidence < 0.8 ? 2 : confidence < 0.9 ? 3 : 4];
        bin.pairs++;
        bin.confidence += confidence;
        bin.accuracy += correct;
      },
      finish() {
        if (!count) return;
        sum.races++;
        sum.pairs += count;
        for (const key of Object.keys(total)) {
          total[key] /= count;
          sum[key] += total[key];
        }
        return {...total, pairs: count};
      },
    };
  }
  return {
    field,
    add(pairs) {
      const batch = field();
      for (const pair of pairs) batch.add(pair.probability, pair.outcome);
      return batch.finish();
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

function predict(race, state, details, capture) {
  const order = [...race.field].sort((a, b) => a.id.localeCompare(b.id));
  const snapshot = state.snapshot(order.map(({id}) => ({id})), race.date);
  capture?.(race, order, snapshot);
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

export function replay(races, model, params, {tuneFrom, evaluateFrom, training = "class-wide", details = false, onScore, capture}) {
  const states = new Map(), tuning = tally(), evaluation = tally(), reports = new Map();
  const stateFor = pool => {
    if (!states.has(pool)) states.set(pool, model.create(params));
    return states.get(pool);
  };
  for (const {day, starting, finished} of calendar(races)) {
    if (day >= tuneFrom) {
      for (const race of starting) {
        if (race.trainingOnly) continue;
        const isTest = day >= evaluateFrom;
        // Settings are chosen from results known before the held-out period.
        if (!isTest && finishDay(race) >= evaluateFrom) continue;
        const prediction = predict(race, stateFor(race.pool), isTest && details, isTest ? capture : undefined);
        const score = (isTest ? evaluation : tuning).add(prediction.pairs);
        if (score) onScore?.(day, score, race);
        if (isTest && details) reports.set(race.id, prediction);
      }
    }
    for (const period of ratingPeriods(finished)) observePeriod(stateFor(period.pool), period, training);
    if (details && day >= evaluateFrom) {
      for (const race of finished) {
        const state = stateFor(race.pool);
        if (!reports.has(race.id)) continue;
        for (const racer of reports.get(race.id).racers) {
          racer.expectedPlace = round(racer.expectedPlace);
          racer.after = round(state.rating(racer.id, race.date));
        }
      }
    }
  }
  let diverged = 0, fit;
  for (const state of states.values()) {
    diverged += state.diverged?.() ?? 0;
    if (!state.fit) continue;
    fit ??= {fits: 0, nonconverged: 0};
    fit.fits += state.fit.fits;
    fit.nonconverged += state.fit.nonconverged;
  }
  return {tuning: tuning.result(), evaluation: evaluation.result(), reports, ...(diverged && {diverged}), ...(fit && {fit})};
}
