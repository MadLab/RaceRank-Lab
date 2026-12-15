// The chess report groups predictions by the probability of the most likely
// outcome. Keep very small groups as individual dots in the full view so one
// correct pick cannot extend a model's line all the way to 100% accuracy.
const minimumGames = 10;

export function calibrationRuns(bins, {chess = false, zoomed = false} = {}) {
  const runs = [];
  let previous;
  for (const bin of bins) {
    const sparse = chess && bin.pairs < minimumGames;
    if (bin.pairs && !(sparse && zoomed)) {
      if (!previous || sparse) runs.push([]);
      runs.at(-1).push(bin);
    }
    previous = bin.pairs && !sparse;
  }
  return runs;
}

// Tick bounds use percentage points. Round outwards and leave room around
// repeated values, even when all predictions have the same confidence.
function axis(values) {
  const low = Math.min(...values) * 100, high = Math.max(...values) * 100;
  const step = [1, 2, 5, 10, 20].find(n => high - low <= 5 * n);
  return {
    min: Math.max(0, Math.floor(low / step - 0.1) * step),
    max: Math.min(100, Math.ceil(high / step + 0.1) * step),
    step,
  };
}

export function calibrationView(models, {chess = false, zoomed = false} = {}) {
  const focus = chess && zoomed;
  const series = models.flatMap(({id, evaluation}) => {
    if (focus && (id === "chess-always-draw" || id === "chess-outcome-rate")) return [];
    const runs = calibrationRuns(evaluation.calibration, {chess, zoomed: focus});
    return runs.length ? [{id, runs}] : [];
  });
  const points = series.flatMap(line => line.runs.flat());
  if (focus && !points.length) return calibrationView(models, {chess});
  const floor = chess ? 100 / 3 : 50;
  const x = focus ? axis(points.map(b => b.confidence)) : {min: floor, max: 100, step: 10};
  const actual = points.map(b => b.accuracy);
  const y = focus ? axis([...actual, x.min / 100, x.max / 100])
    : {min: Math.floor(Math.min(floor / 100, ...actual) * 10) * 10, max: 100, step: 10};
  return {series, x, y, zoomed: focus};
}
