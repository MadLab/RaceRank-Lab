// What does choosing settings on the scored period buy? Random settings, scored on both periods.
// node docs/review-2026-12/tuning.mjs SPORT FILE MODEL [COUNT] [SEED]
import {load, run, random} from "./lib.mjs";

const [sport, file, id, count = "60", seed = "1"] = process.argv.slice(2);
const data = await load(sport, file);
const r = random(Number(seed));
const uniform = (a, b) => a + (b - a) * r();
const log = (a, b) => Math.exp(uniform(Math.log(a), Math.log(b)));
const histories = [undefined, undefined, undefined, {previousYears: 1}, {previousYears: 2}, {previousYears: 3}, {minimum: 4}, {connected: true}];
const draw = {
  glicko2() {
    const startingVolatility = log(0.03, 0.35), startingRd = uniform(80, 350);
    const history = histories[Math.floor(r() * histories.length)];
    return {tau: log(0.05, 1.2), startingRd, startingVolatility, maxVolatility: Math.max(startingVolatility, log(0.08, 2)),
      maxRd: Math.max(startingRd, uniform(200, 400)), fieldExponent: uniform(0, 1),
      startPrior: r() < 0.2 ? "fixed" : uniform(-300, 50), logOddsScale: uniform(0.8, 2), ...(history && {history})};
  },
  elo: () => ({k: log(4, 250)}),
  glicko1: () => ({c: log(2, 80), startingRd: uniform(80, 350)}),
  trueskill: () => ({beta: log(0.5, 15)}),
  openskill: () => ({beta: log(0.5, 30)}),
}[id];
const rows = Array.from({length: Number(count)}, () => {
  const settings = draw();
  return {settings, ...run(data, id, settings)};
});
const published = {settings: data.settings[id], ...run(data, id, data.settings[id])};
const show = ({predict, settings}) => `${(predict.accuracy * 100).toFixed(2)}%  ${predict.logLoss.toFixed(4)}  ${JSON.stringify(settings)}`;
const pick = score => rows.reduce((a, b) => score(b) > score(a) ? b : a);
console.log(`${sport} ${id}, ${rows.length} settings. Predict accuracy, log loss, settings:`);
console.log("published             ", show(published));
console.log("best Learn log loss   ", show(pick(x => -x.learn.logLoss)));
console.log("best Learn accuracy   ", show(pick(x => x.learn.accuracy)));
console.log("best PREDICT accuracy ", show(pick(x => x.predict.accuracy)));
for (const period of ["learn", "predict"]) {
  const below = rows.filter(x => x[period].accuracy < published[period].accuracy).length;
  console.log(`published ${period} accuracy beats ${(100 * below / rows.length).toFixed(0)}% of them`);
}
