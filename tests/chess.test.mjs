import assert from "node:assert/strict";
import test from "node:test";
import {chessForecasts, chessProbabilities, chessRatingModels, fitChessCalibration, scoreChess} from "../lib/chess-benchmark.js";

test("all listed chess engines update a draw between a win and a loss", () => {
  for (const model of chessRatingModels) {
    const predictAfter = (left, right) => {
      const state = model.create(model.candidates[0]);
      state.observe([{id: "a", place: 1}, {id: "c", place: 2}], "2026-08-02");
      state.observe([{id: "a", place: left}, {id: "b", place: right}], "2026-08-11");
      return state.snapshot([{id: "a"}, {id: "b"}], "2026-08-21").predicts("a", "b");
    };
    const draw = predictAfter(1, 1);
    assert(predictAfter(2, 1) < draw && draw < predictAfter(1, 2), model.id);
  }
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
