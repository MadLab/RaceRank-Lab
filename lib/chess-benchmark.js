import {forecastModel} from "./benchmark-forecasts.js";
import {sparseBradleyTerry} from "./chess-bradley-terry.js";
import {leagueModels} from "./models.js";
import {KickScore} from "@madlab/kickscore-js";

const outcomes = ["white", "draw", "black"];
const decisiveOnly = new Set(["springrank", "whole-history-rating", "kickscore"]);
const kickScoreSettings = {variance: 1, lengthScaleDays: 730, learningRate: 0.5, tolerance: 0.001, maxIterations: 60};
const asDay = date => Date.parse(date) / 86_400_000;
const kickScore = {
  id: "kickscore", label: "KickScore", version: "KickScore JS 0.1.0",
  source: "https://github.com/MadLab/kickscore-js/tree/9c624ff5a1d13b36d41c25d6f2194690eca4a06c",
  candidates: [kickScoreSettings],
  create(settings) {
    const rating = new KickScore(settings);
    let fittedDay;
    const fit = {fits: 0, nonconverged: 0};
    return {
      fit,
      snapshot(field, date) {
        const day = asDay(date);
        if (day !== fittedDay) {
          if (rating.lastDay >= day) throw new Error("KickScore must predict before recording results for that day.");
          const {converged} = rating.fit(settings);
          fittedDay = day;
          fit.fits++;
          if (!converged) fit.nonconverged++;
        }
        return {predicts: (a, b) => rating.predict(a, b, day)};
      },
      observe([a, b], date, {day = asDay(date)} = {}) {
        if (a.place === b.place) return;
        const [winner, loser] = a.place < b.place ? [a.id, b.id] : [b.id, a.id];
        rating.addGame({winner, loser, day});
      },
    };
  },
};
export const chessRatingModels = [...leagueModels, kickScore].map(model => {
  if (model.id === "standard-glicko2") return forecastModel(model);
  if (model.id === "bradley-terry") return {...model, create: sparseBradleyTerry};
  return model;
}).map(model => ({...model, trainingOutcomes: decisiveOnly.has(model.id) ? "decisive-only" : "win-draw-loss"}));
const probabilityFloor = 1e-6;
const round = value => Number.isFinite(value) ? Math.round(value * 1e6) / 1e6 : null;
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const logOdds = p => Math.log(clamp(p, probabilityFloor, 1 - probabilityFloor) /
  clamp(1 - p, probabilityFloor, 1 - probabilityFloor));
const dot = (left, right) => left.reduce((sum, value, i) => sum + value * right[i], 0);

function features(ratingLogOdds) {
  return [[ratingLogOdds / 2, 0.5, 0], [0, 0, 1], [-ratingLogOdds / 2, -0.5, 0]];
}

function softmax(weights, predictors) {
  const scores = predictors.map(row => dot(weights, row));
  const max = Math.max(...scores);
  const relative = scores.map(value => Math.exp(value - max));
  const total = relative.reduce((sum, value) => sum + value, 0);
  return relative.map(value => value / total);
}

export function chessProbabilities(whiteStrength, weights) {
  return softmax(weights, features(logOdds(whiteStrength)));
}

export function fitChessCalibration(rows) {
  if (!rows.length) throw new Error("Chess calibration needs earlier games.");
  const observations = rows.map(({strength, actual}) => ({actual, predictors: features(logOdds(strength))}));
  const initial = [1, 0, 0];
  const lower = [0, -2, -3], upper = [4, 2, 3];
  const weights = [...initial];
  const penalty = 0.00001;
  for (let step = 0; step < 50; step++) {
    let movement = 0;
    for (const [i, weight] of weights.entries()) {
      let gradient = penalty * (weight - initial[i]);
      let curvature = penalty;
      for (const {actual, predictors} of observations) {
        const column = predictors.map(row => row[i]);
        const probabilities = softmax(weights, predictors);
        const expected = dot(probabilities, column);
        const variance = dot(probabilities, column.map(value => (value - expected) ** 2));
        gradient += (expected - column[actual]) / observations.length;
        curvature += variance / observations.length;
      }
      const next = clamp(weight - clamp(gradient / curvature, -0.5, 0.5), lower[i], upper[i]);
      movement = Math.max(movement, Math.abs(next - weight));
      weights[i] = next;
    }
    if (movement < 1e-7) break;
  }
  return weights;
}

export function chessGame({white, black, date, outcome}) {
  const actual = outcomes.indexOf(outcome);
  const field = [{id: white, place: actual === 2 ? 2 : 1}, {id: black, place: actual === 0 ? 2 : 1}];
  return {white, black, date, actual, field};
}

export function chessForecasts(games, model, settings, calibrationFrom, onFit) {
  const state = model.create(settings);
  const observations = [];
  for (const [day, batch] of Map.groupBy(games, game => game.date)) {
    const fields = batch.map(chessGame);
    if (day >= calibrationFrom) {
      for (const {white, black, actual} of fields) {
        const strength = state.snapshot([{id: white}, {id: black}], day).predicts(white, black);
        if (!Number.isFinite(strength) || strength < 0 || strength > 1) {
          throw new Error(`${model.id} returned invalid odds on ${day}.`);
        }
        observations.push({day, actual, strength});
      }
    }
    const period = {day: asDay(day)};
    for (const {field} of fields) state.observe(field, day, period);
  }
  if (state.fit) onFit?.(state.fit);
  return observations;
}

function outcomesCount(rows) {
  const counts = {white: 0, draw: 0, black: 0};
  for (const {actual} of rows) counts[outcomes[actual]]++;
  return counts;
}

export function scoreChess(rows, predict) {
  const bins = [1 / 3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map(confidenceFrom => ({
    confidenceFrom, pairs: 0, confidence: 0, accuracy: 0,
  }));
  let accuracy = 0, logLoss = 0, brier = 0, decisive = 0, decisiveAccuracy = 0;
  for (const row of rows) {
    const probabilities = predict(row);
    const confidence = Math.max(...probabilities);
    const choices = probabilities.filter(value => Math.abs(value - confidence) < 1e-12);
    const correct = Math.abs(probabilities[row.actual] - confidence) < 1e-12 ? 1 / choices.length : 0;
    accuracy += correct;
    logLoss -= Math.log(probabilities[row.actual]);
    brier += probabilities.reduce((sum, value, index) => sum + (value - Number(index === row.actual)) ** 2, 0);
    if (row.actual !== 1) {
      decisive++;
      const winner = Math.abs(probabilities[0] - probabilities[2]) < 1e-12 ? 0.5 : Number(probabilities[row.actual] > probabilities[2 - row.actual]);
      decisiveAccuracy += winner;
    }
    const bin = bins.findLast(value => confidence + 1e-12 >= value.confidenceFrom);
    bin.pairs++;
    bin.confidence += confidence;
    bin.accuracy += correct;
  }
  return {
    races: rows.length, pairs: rows.length, accuracy: round(accuracy / rows.length),
    logLoss: round(logLoss / rows.length), brier: round(brier / rows.length),
    decisiveAccuracy: round(decisiveAccuracy / decisive), outcomes: outcomesCount(rows),
    calibration: bins.map(bin => ({
      ...bin, confidence: round(bin.confidence / bin.pairs), accuracy: round(bin.accuracy / bin.pairs),
    })),
  };
}

export function calibratedChess(observations, evaluateFrom) {
  const validation = observations.filter(row => row.day < evaluateFrom);
  const weights = fitChessCalibration(validation);
  const [ratingScale, whiteEdge, drawWeight] = weights;
  const predict = row => chessProbabilities(row.strength, weights);
  return {
    drawColorCalibration: {ratingScale, whiteEdge, drawWeight},
    validation: scoreChess(validation, predict),
    evaluation: scoreChess(observations.filter(row => row.day >= evaluateFrom), predict),
  };
}

export function benchmarkChess({games, source}, {calibrationFrom, evaluateFrom, modelSettings = {}, onModel} = {}) {
  const ordered = [...games].sort((a, b) => a.date.localeCompare(b.date));
  const valid = new Set(outcomes);
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (ordered.some(({date, white, black, outcome}) => !datePattern.test(date) || !white || !black || white === black
    || !valid.has(outcome))) throw new Error("Invalid game in the normalized chess input.");
  const calibrationStart = calibrationFrom ?? ordered[0]?.date;
  const test = ordered.filter(game => game.date >= evaluateFrom)
    .map(game => ({actual: outcomes.indexOf(game.outcome)}));
  const earlier = ordered.filter(game => game.date < evaluateFrom)
    .map(game => ({actual: outcomes.indexOf(game.outcome)}));
  const warmupGames = ordered.filter(game => game.date < calibrationStart).length;
  const calibrationGames = earlier.length - warmupGames;
  if (!test.length || calibrationGames <= 0 || !datePattern.test(calibrationStart) || !datePattern.test(evaluateFrom)) {
    throw new Error("Chess needs earlier calibration games and a later test period.");
  }
  const models = chessRatingModels.map(model => {
    const settings = modelSettings[model.id] ?? model.candidates[0];
    let fit;
    const observations = chessForecasts(ordered, model, settings, calibrationStart, stats => { fit = stats; });
    const row = {id: model.id, label: model.label, version: model.version, settings,
      trainingOutcomes: model.trainingOutcomes, ...(model.source && {source: model.source}),
      ...calibratedChess(observations, evaluateFrom), ...(fit && {fit})};
    onModel?.(row);
    return row;
  });

  const earlierCounts = outcomesCount(earlier);
  const frequencies = outcomes.map(name => (earlierCounts[name] + 1) / (earlier.length + outcomes.length));
  models.push(
    {id: "chess-always-draw", label: "Always draw", settings: {}, evaluation: scoreChess(test, () => [0, 1, 0])},
    {id: "chess-outcome-rate", label: "Earlier outcome rates", settings: {frequencies},
      evaluation: scoreChess(test, () => frequencies)},
  );
  return {
    schemaVersion: 1,
    dataset: {label: "Classical chess · rated tournament games", usable: ordered.length, firstDate: ordered[0].date,
      lastDate: ordered.at(-1).date, source},
    protocol: {outcomes: "chess-wdl", calibrationFrom: calibrationStart, evaluateFrom, warmupGames, calibrationGames,
      evaluationRaces: test.length, excludedModels: []},
    models,
  };
}
