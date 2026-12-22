// 95% intervals for the published RaceRank row minus each open model, resampling scored dates.
// node docs/review-2026-12/intervals.mjs SPORT FILE
import {compareKickScore} from "../../lib/kickscore.js";
import {leagueModels} from "../../lib/models.js";
import {load, run, random} from "./lib.mjs";

const [sport, file] = process.argv.slice(2);
const data = await load(sport, file);
const score = (id, settings = data.settings[id]) => run(data, id, settings, {learnFrom: data.from}).perRace;
const base = score("glicko2");
const others = new Map(leagueModels.filter(m => m.id !== "glicko2").map(m => [m.id, score(m.id)]));
const kickscore = [];
compareKickScore({races: data.races}, data.from, {races: base.length, pairs: base.reduce((n, x) => n + x.pairs, 0)},
  undefined, (day, s) => kickscore.push({day, ...s}));
others.set("kickscore", kickscore).set("RaceRank defaults", score("glicko2", {}));
const r = random(4);
for (const [id, rows] of others) {
  const text = ["accuracy", "logLoss"].map(metric => {
    const days = [...Map.groupBy(base.map((x, i) => ({day: x.day, d: x[metric] - rows[i][metric]})), x => x.day).values()]
      .map(day => [day.reduce((n, x) => n + x.d, 0), day.length]);
    const mean = sample => sample.reduce((n, x) => n + x[0], 0) / sample.reduce((n, x) => n + x[1], 0);
    const draws = Array.from({length: 4000}, () => mean(days.map(() => days[Math.floor(r() * days.length)]))).sort((a, b) => a - b);
    const scale = metric === "accuracy" ? 100 : 1;
    return `${metric} ${[mean(days), draws[100], draws[3899]].map(x => (x * scale).toFixed(3)).join(" / ")}`;
  });
  console.log(id.padEnd(22), text.join("   "));
}
