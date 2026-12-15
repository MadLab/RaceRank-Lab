export const blockSize = 14;
export const samples = 4000;

export function sumScores(scores) {
  const sum = {races: 0, pairs: 0, accuracy: 0, logLoss: 0, brier: 0};
  for (const row of scores) {
    sum.races += row.races;
    sum.pairs += row.pairs;
    sum.accuracy += row.accuracy;
    sum.logLoss += row.logLoss;
    sum.brier += row.brier;
  }
  return sum;
}

export function average(totals) {
  const {races, pairs, accuracy, logLoss, brier} = totals;
  return {races, pairs, accuracy: accuracy / races, logLoss: logLoss / races, brier: brier / races};
}

export function pairedDifference(windows, left, right, daysPerBlock=blockSize) {
  if (!Number.isSafeInteger(daysPerBlock) || daysPerBlock < 1) throw Error("Invalid block size.");
  const blockWindows = windows.map(window => {
    const a = window[left].testDays;
    const b = window[right].testDays;
    if (a.length !== b.length || a.some((day, i) =>
      day.races !== b[i].races || day.pairs !== b[i].pairs)) throw Error("Models scored different results.");
    const blocks = [];
    for (let i = 0; i < a.length; i += daysPerBlock) {
      const x = sumScores(a.slice(i, i + daysPerBlock));
      const y = sumScores(b.slice(i, i + daysPerBlock));
      if (x.races !== y.races || x.pairs !== y.pairs) throw new Error("Models scored different results.");
      blocks.push({races: x.races, pairs: x.pairs, accuracy: x.accuracy - y.accuracy,
        logLoss: x.logLoss - y.logLoss, brier: x.brier - y.brier});
    }
    return blocks;
  });
  let seed = 49717;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  // Sampling within a single informative block cannot estimate uncertainty.
  const supported = blockWindows.every(blocks => blocks.filter(block => block.races).length >= 2);
  if (!blockWindows.length || blockWindows.some(blocks => !blocks.some(block => block.races))) {
    throw Error("No scored pairs in the comparison window.");
  }
  const draws = Array.from({length: supported ? samples : 0}, () => average(sumScores(blockWindows.flatMap(blocks =>
    blocks.map(() => blocks[Math.floor(random() * blocks.length)]))))).filter(draw => draw.races);
  const point = average(sumScores(blockWindows.flat()));
  const result = {};
  for (const key of ["accuracy", "logLoss", "brier"]) {
    const sorted = draws.map(draw => draw[key]).sort((a, b) => a - b);
    result[key] = {difference: point[key], interval: sorted.length ? [sorted[Math.floor(sorted.length * 0.025)],
      sorted[Math.floor(sorted.length * 0.975)]] : null};
  }
  return result;
}
