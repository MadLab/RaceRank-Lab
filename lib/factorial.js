import {pairedDifference} from "./paired.js";

// Every case scored the same fields. Average scores within each date, keeping
// the original number of fields so a larger design adds no observations.
function meanDays(arms) {
  return arms[0].map(({races, pairs}, i) => {
    const day = {races, pairs, accuracy: 0, logLoss: 0, brier: 0};
    for (const arm of arms) {
      day.accuracy += arm[i].accuracy / arms.length;
      day.logLoss += arm[i].logLoss / arms.length;
      day.brier += arm[i].brier / arms.length;
    }
    return day;
  });
}

// Validate before training. Index each subset by one bit per factor so case
// order and the order of names inside a subset never affect the arithmetic.
export function factorialPlan(factors, cases) {
  if (!Array.isArray(factors) || !factors.length) throw Error("Supply a nonempty list of factors.");
  const bits = new Map();
  for (const factor of factors) {
    if (typeof factor !== "string" || !factor.trim() || bits.has(factor)) throw Error("Missing or duplicate factor.");
    bits.set(factor, 2 ** bits.size);
  }
  if (cases.length !== 2 ** bits.size) throw Error("Supply exactly one case per factor subset.");
  const indices = new Array(cases.length);
  for (const [i, {enabled}] of cases.entries()) {
    if (!Array.isArray(enabled)) throw Error("Each factorial case needs an enabled array.");
    let mask = 0;
    for (const name of enabled) {
      const bit = bits.get(name);
      if (!bit || (mask & bit)) throw Error("Unknown or repeated enabled factor.");
      mask |= bit;
    }
    if (!i && mask) throw Error("The baseline must have no enabled factors.");
    if (indices[mask] !== undefined) throw Error("Duplicate factor subset.");
    indices[mask] = i;
  }

  return (scores, blockDays) => {
    const arms = indices.map(i => scores[i]);
    const baseline = arms[0];
    for (const days of arms) {
      if (days.length !== baseline.length || days.some((day, i) => day.date !== baseline[i].date ||
        day.races !== baseline[i].races || day.pairs !== baseline[i].pairs)) {
        throw Error("Factorial cases must score the same results on each date.");
      }
    }
    const compare = (on, off) => pairedDifference([{on: {testDays: on}, off: {testDays: off}}], "on", "off", blockDays);
    const effects = [...bits].map(([factor, bit]) => {
      const on = arms.filter((_, mask) => mask & bit);
      const off = arms.filter((_, mask) => !(mask & bit));
      return {factor, alone: compare(on[0], off[0]), withOthers: compare(on.at(-1), off.at(-1)),
        average: compare(meanDays(on), meanDays(off))};
    });
    return {factors: [...bits.keys()], effects};
  };
}
