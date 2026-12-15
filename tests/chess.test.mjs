import assert from "node:assert/strict";
import test from "node:test";
import {benchmarkChess, chessForecasts, chessProbabilities, chessRatingModels, fitChessCalibration, scoreChess} from "../lib/chess-benchmark.js";
import {bradleyTerry} from "../lib/bradley-terry.js";

test("chess engines follow their documented draw training policies", () => {
  const day = date => Date.parse(date) / 86_400_000;
  for (const model of chessRatingModels) {
    const predictAfter = (left, right) => {
      const state = model.create(model.candidates[0]);
      const record = (field, date) => state.observe(field, date, {day: day(date)});
      record([{id: "a", place: 1}, {id: "c", place: 2}], "2026-08-02");
      if (left !== undefined) record([{id: "a", place: left}, {id: "b", place: right}], "2026-08-11");
      return state.snapshot([{id: "a"}, {id: "b"}], "2026-08-21").predicts("a", "b");
    };
    const draw = predictAfter(1, 1);
    if (model.trainingOutcomes === "decisive-only") assert.equal(draw, predictAfter(), model.id);
    else assert(predictAfter(2, 1) < draw && draw < predictAfter(1, 2), model.id);
  }
});

test("sparse chess Bradley–Terry matches the Lab dense update across dates", () => {
  const sparse = chessRatingModels.find(({id}) => id === "bradley-terry").create();
  const dense = bradleyTerry();
  const ids = ["c", "b", "f", "a", "d", "e"];
  for (const [a, b, placeA, placeB] of [
    ["c", "b", 2, 1], ["a", "d", 1, 1], ["a", "b", 1, 2],
    ["e", "c", 2, 1], ["c", "a", 1, 1], ["d", "e", 1, 2], ["e", "c", 1, 2],
  ]) {
    const field = [{id: a, place: placeA}, {id: b, place: placeB}];
    dense.observe(field);
    sparse.observe(field);
    const expected = dense.snapshot(), actual = sparse.snapshot();
    for (const a of ids) {
      assert.equal(actual.rating(a), expected.rating(a));
      for (const b of ids) assert.equal(actual.predicts(a, b), expected.predicts(a, b));
    }
  }
});

test("all eleven chess models and two baselines score the same games", () => {
  const games = [
    {date: "2026-06-01", white: "a", black: "b", outcome: "white"},
    {date: "2026-07-01", white: "b", black: "a", outcome: "black"},
    {date: "2026-07-03", white: "a", black: "b", outcome: "draw"},
    {date: "2026-09-01", white: "a", black: "b", outcome: "black"},
    {date: "2026-09-01", white: "c", black: "a", outcome: "draw"},
  ];
  const options = {evaluateFrom: "2026-09-01"};
  const {models, protocol} = benchmarkChess({games}, options);
  assert.deepEqual([protocol.calibrationFrom, protocol.warmupGames, protocol.calibrationGames],
    ["2026-06-01", 0, 3]);
  const changed = benchmarkChess({games: games.map(game =>
    game.date >= options.evaluateFrom ? {...game, outcome: "white"} : game)}, options).models;
  assert.equal(models.length, 13);
  assert.equal(new Set(models.map(model => model.id)).size, 13);
  for (const [index, model] of models.entries()) {
    assert.equal(model.evaluation.pairs, 2);
    assert.deepEqual(model.evaluation.outcomes, {white: 0, draw: 1, black: 1});
    if (model.validation) assert.equal(model.validation.pairs, 3);
    assert.deepEqual(model.drawColorCalibration, changed[index].drawColorCalibration, model.id);
  }
  const legacy = benchmarkChess({games}, {...options, calibrationFrom: "2026-07-01"});
  assert.deepEqual([legacy.protocol.calibrationFrom, legacy.protocol.warmupGames, legacy.protocol.calibrationGames],
    ["2026-07-01", 1, 2]);
  assert.ok(legacy.models.filter(row => row.validation).every(row => row.validation.pairs === 2));
  const settings = {tau: 0.3, startPrior: "fixed", startingRd: 350, startingVolatility: 0.12};
  const tuned = benchmarkChess({games}, {...options, modelSettings: {glicko2: settings}}).models;
  const open = tuned.find(model => model.id === "glicko2");
  assert.deepEqual(open.settings, settings);
  assert.notDeepEqual(open.drawColorCalibration, models.find(model => model.id === "glicko2").drawColorCalibration);
  assert.deepEqual(tuned.filter(model => model.id !== "glicko2"), models.filter(model => model.id !== "glicko2"));
});

test("all games on a date predict before the first outcome from that date", () => {
  const model = {
    create() {
      let score = 0;
      return {
        snapshot(field) {
          assert(field.every(entry => entry.place === undefined));
          return {predicts: () => 0.5 + score * 0.05};
        },
        observe(field) {
          score += Math.sign(field[1].place - field[0].place);
        },
      };
    },
  };
  const first = {date: "2026-09-01", white: "a", black: "b", outcome: "white"};
  const games = [first, {...first, black: "c", outcome: "draw"}, {...first, date: "2026-09-02"}];
  const original = chessForecasts(games, model, {}, first.date);
  const changed = chessForecasts([{...first, outcome: "black"}, ...games.slice(1)], model, {}, first.date);
  assert.deepEqual(original.map(row => row.strength), [0.5, 0.5, 0.55]);
  assert.deepEqual(changed.map(row => row.strength), [0.5, 0.5, 0.45]);
  assert.deepEqual(original.map(row => row.actual), [0, 1, 0]);
});

test("shared calibration learns White advantage and draws from earlier results", () => {
  const observations = [0, 0, 1, 1, 1, 1, 1, 2].map(actual => ({strength: 0.5, actual}));
  const weights = fitChessCalibration(observations);
  const [white, draw, black] = chessProbabilities(0.5, weights);
  assert(draw > white && white > black);
  assert(Math.abs(white + draw + black - 1) < 1e-12);
});

test("three-way benchmark scores draws, probability ties, and categorical Brier", () => {
  const rows = [{actual: 0}, {actual: 1}, {actual: 2}];
  const alwaysDraw = scoreChess(rows, () => [0, 1, 0]);
  assert.equal(alwaysDraw.accuracy, 0.333333);
  assert.equal(alwaysDraw.logLoss, null);
  assert.equal(alwaysDraw.brier, 1.333333);
  assert.equal(alwaysDraw.decisiveAccuracy, 0.5);
  assert.deepEqual(alwaysDraw.outcomes, {white: 1, draw: 1, black: 1});
  assert.equal(scoreChess([rows[0]], () => [0.4, 0.4, 0.2]).accuracy, 0.5);
});
