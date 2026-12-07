import {BradleyTerry} from "./generated/bradley-terry.mjs";

const initialStrength = 1;
const fitTolerance = 1e-6;
const maxIterations = 10_000;
const ratingFrom = strength => 1500 + 400 * Math.log10(strength);

export function bradleyTerry() {
  const indices = new Map();
  const wins = [];
  let strengths = [];
  let dirty = false;

  function indexFor(id) {
    if (indices.has(id)) return indices.get(id);
    const index = wins.length;
    indices.set(id, index);
    for (const row of wins) row.push(0);
    wins.push(Array(index + 1).fill(0));
    strengths.push(initialStrength);
    return index;
  }

  function fittedStrengths() {
    if (!dirty) return strengths;
    for (let i = 0; i < maxIterations; i++) {
      const [next, change] = BradleyTerry.computeNextIteration(strengths, wins);
      strengths = next;
      if (change < fitTolerance) {
        dirty = false;
        return strengths;
      }
    }
    throw new Error("Bradley–Terry did not converge on these results.");
  }

  function strengthFor(id, fitted) {
    return fitted[indices.get(id)] ?? initialStrength;
  }

  return {
    snapshot() {
      const fitted = fittedStrengths();
      return {
        rating: id => ratingFrom(strengthFor(id, fitted)),
        predicts(a, b) {
          const left = strengthFor(a, fitted), right = strengthFor(b, fitted);
          if (Math.abs(Math.log(left / right)) < fitTolerance) return 0.5;
          return left / (left + right);
        },
      };
    },
    rating: id => ratingFrom(strengthFor(id, fittedStrengths())),
    observe(field) {
      const indexed = field.map(({id, place}) => ({index: indexFor(id), place}));
      for (let i = 0; i < indexed.length; i++) {
        const a = indexed[i];
        for (let j = i + 1; j < indexed.length; j++) {
          const b = indexed[j];
          if (a.place === b.place) {
            wins[a.index][b.index] += 0.5;
            wins[b.index][a.index] += 0.5;
          } else if (a.place < b.place) {
            wins[a.index][b.index]++;
          } else {
            wins[b.index][a.index]++;
          }
        }
      }
      dirty = true;
    },
  };
}
