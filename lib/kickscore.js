import {KickScore} from "@madlab/kickscore-js";
import {leagueInputs, replay} from "./benchmark.js";

const settings = {variance: 1, lengthScaleDays: 730, learningRate: 0.5, tolerance: 0.001, maxIterations: 60};
const asDay = date => Date.parse(date) / 86_400_000;

export function compareKickScore(dataset, evaluateFrom, expected, onProgress, onField) {
  const {races} = leagueInputs(dataset.races);
  let fits = 0, nonconverged = 0, completed = 0;
  const progressInterval = Math.max(1, Math.ceil(expected.races / 100));
  const model = {
    create() {
      const score = new KickScore(settings);
      let fittedDay;
      return {
        snapshot(field, date) {
          const day = asDay(date);
          if (day !== fittedDay) {
            if (score.lastDay >= day) throw new Error("KickScore must predict before recording results for that day.");
            const {converged} = score.fit(settings);
            fittedDay = day;
            fits++;
            if (!converged) nonconverged++;
          }
          return {predicts: (a, b) => score.predict(a, b, day)};
        },
        observe(field, date) {
          const day = asDay(date);
          const order = [...field].sort((a, b) => a.id.localeCompare(b.id));
          for (const [index, a] of order.entries()) {
            for (let next = index + 1; next < order.length; next++) {
              const b = order[next];
              if (a.place === b.place) continue;
              const [winner, loser] = a.place < b.place ? [a.id, b.id] : [b.id, a.id];
              score.addGame({winner, loser, day});
            }
          }
        },
      };
    },
  };
  const {evaluation} = replay(races, model, settings, {tuneFrom: evaluateFrom, evaluateFrom, onScore(day, score) {
    onField?.(day, score);
    completed++;
    if (completed === 1 || completed === expected.races || completed % progressInterval === 0) {
      onProgress?.(completed, expected.races);
    }
  }});
  if (evaluation.races !== expected.races || evaluation.pairs !== expected.pairs) {
    throw new Error("KickScore did not score the same races and pairs as the other models.");
  }
  return {
    id: "kickscore", label: "KickScore", version: "KickScore JS 0.1.0",
    source: "https://github.com/MadLab/kickscore-js/tree/9c624ff5a1d13b36d41c25d6f2194690eca4a06c",
    settings, evaluation, fit: {fits, nonconverged},
  };
}
