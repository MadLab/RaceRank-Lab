import {fitSpringRank} from "@madlab/springrank-js";
import {WholeHistoryRating} from "@madlab/whole-history-rating-js";

export const springRankSettings = {alpha: 0, maxBeta: 20, tolerance: 1e-10};
export const wholeHistorySettings = {w2: 300, initialIterations: 100, dailyIterations: 30, fitTolerance: 0.01, accountForUncertainty: true};

function decisiveGames(field, addGame) {
  for (const [index, a] of field.entries()) {
    for (let next = index + 1; next < field.length; next++) {
      const b = field[next];
      if (a.place === b.place) continue;
      if (a.place < b.place) addGame(a.id, b.id);
      else addGame(b.id, a.id);
    }
  }
}

export function springRank(settings, onFit) {
  const comparisons = [];
  let fitted, lastFitSize;
  function fit() {
    if (comparisons.length !== lastFitSize) {
      fitted = fitSpringRank(comparisons, settings);
      lastFitSize = comparisons.length;
      onFit?.(fitted.diagnostics);
    }
    return fitted;
  }
  return {
    snapshot() {
      const {predict, scores} = fit();
      return {predicts: predict, rating: id => scores.get(id) ?? 0};
    },
    rating: id => fit().scores.get(id) ?? 0,
    observe: field => decisiveGames(field, (winner, loser) => comparisons.push({winner, loser})),
  };
}

export function wholeHistoryRating({w2, initialIterations, dailyIterations, fitTolerance, accountForUncertainty}) {
  const model = new WholeHistoryRating({w2});
  const parents = new Map();
  const forecast = {accountForUncertainty};
  const stats = {fits: 0, nonconverged: 0};
  let dirty = false, hasFitted = false;

  function root(id) {
    while (parents.get(id) !== id) {
      const parent = parents.get(id);
      id = parents.get(parent);
      parents.set(parent, id);
    }
    return id;
  }

  function record(winner, loser, day) {
    if (!parents.has(winner)) parents.set(winner, winner);
    if (!parents.has(loser)) parents.set(loser, loser);
    parents.set(root(loser), root(winner));
    model.addGame({winner, loser, day});
    dirty = true;
  }

  function fit() {
    if (!dirty) return;
    const {converged} = model.fit({maxIterations: hasFitted ? dailyIterations : initialIterations, tolerance: fitTolerance});
    stats.fits++;
    if (!converged) stats.nonconverged++;
    dirty = false;
    hasFitted = true;
  }

  function currentRating(id) {
    return model.history(id).at(-1)?.elo ?? 0;
  }

  return {
    fit: stats,
    snapshot() {
      fit();
      return {
        rating: currentRating,
        predicts(a, b) {
          if (parents.has(a) && parents.has(b) && root(a) !== root(b)) return 0.5;
          const probability = model.predict(a, b, forecast);
          return Math.abs(probability - 0.5) < 1e-12 ? 0.5 : probability;
        },
      };
    },
    rating(id) {
      fit();
      return currentRating(id);
    },
    observe: (field, date, race) => decisiveGames(field, (winner, loser) => record(winner, loser, race.day)),
  };
}
