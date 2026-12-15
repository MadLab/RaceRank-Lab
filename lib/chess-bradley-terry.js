// Sparse version of the Lab Bradley–Terry update. This preserves the
// ascending opponent order and the virtual neutral game in Newman's rule.
const initialStrength = 1;
const fitTolerance = 1e-6;
const maxIterations = 10_000;
const ratingFrom = strength => 1500 + 400 * Math.log10(strength);

export function sparseBradleyTerry() {
  const indices = new Map();
  const opponents = [];
  let strengths = [];
  let dirty = false;

  function indexFor(id) {
    if (!indices.has(id)) {
      indices.set(id, opponents.length);
      opponents.push(new Map());
      strengths.push(initialStrength);
    }
    return indices.get(id);
  }

  function outcome(index, opponent) {
    const row = opponents[index];
    if (!row.has(opponent)) row.set(opponent, {index: opponent, wins: 0, losses: 0});
    return row.get(opponent);
  }

  function fittedStrengths() {
    if (!dirty) return strengths;
    const rows = opponents.map(row => [...row.values()].sort((a, b) => a.index - b.index));
    const next = strengths.slice();
    for (let i = 0; i < maxIterations; i++) {
      let change = 0;
      for (const [index, row] of rows.entries()) {
        const previous = next[index];
        let numerator = 1 / (previous + 1), denominator = numerator;
        for (const opponent of row) {
          const strength = next[opponent.index];
          numerator += opponent.wins * strength / (previous + strength);
          denominator += opponent.losses / (previous + strength);
        }
        next[index] = numerator / denominator;
        change = Math.max(change, Math.abs(next[index] - previous) / previous);
      }
      if (change < fitTolerance) {
        strengths = next;
        dirty = false;
        return strengths;
      }
    }
    throw new Error("Bradley–Terry did not converge on these results.");
  }

  return {
    snapshot() {
      const fitted = fittedStrengths();
      const strengthFor = id => fitted[indices.get(id)] ?? initialStrength;
      return {
        rating: id => ratingFrom(strengthFor(id)),
        predicts(a, b) {
          const left = strengthFor(a), right = strengthFor(b);
          if (Math.abs(Math.log(left / right)) < fitTolerance) return 0.5;
          return left / (left + right);
        },
      };
    },
    observe([a, b]) {
      const left = indexFor(a.id), right = indexFor(b.id);
      const points = a.place < b.place ? 1 : a.place > b.place ? 0 : 0.5;
      const first = outcome(left, right), second = outcome(right, left);
      first.wins += points;
      first.losses += 1 - points;
      second.wins += 1 - points;
      second.losses += points;
      dirty = true;
    },
  };
}
