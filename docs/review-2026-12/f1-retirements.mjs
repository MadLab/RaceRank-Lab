// Flip one data choice: rank Formula 1 retirements last instead of dropping them.
// node docs/review-2026-12/f1-retirements.mjs F1.orr.zip F1DB_DATA_DIR
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {load, run} from "./lib.mjs";

const [file, dir] = process.argv.slice(2);
const data = await load("f1", file);
const read = name => JSON.parse(readFileSync(join(dir, name), "utf8"));
const dates = new Map(read("f1db-races.json").map(r => [r.id, r.date]));
const byDate = new Map(data.races.map(r => [r.date, r]));
const results = Map.groupBy(read("f1db-races-race-results.json").filter(r => r.year >= 2006), r => r.raceId);
function races(withRetirements) {
  const out = [];
  for (const [id, rows] of results) {
    const field = rows.filter(r => r.positionNumber > 0).map(r => ({id: r.driverId, place: r.positionNumber}));
    if (field.length < 2) continue;
    const last = Math.max(...field.map(r => r.place)) + 1;
    if (withRetirements) field.push(...rows.filter(r => ["DNF", "NC"].includes(r.positionText)).map(r => ({id: r.driverId, place: last})));
    out.push({...byDate.get(dates.get(id)), field: field.sort((a, b) => a.place - b.place)});
  }
  return out.sort((a, b) => a.day - b.day);
}
for (const withRetirements of [false, true]) {
  console.log(withRetirements ? "retirements tied for last" : "classified finishers only");
  for (const id of ["glicko2", "standard-glicko2", "elo", "glicko1", "trueskill", "elo-mmr"]) {
    const {predict} = run(data, id, data.settings[id], {races: races(withRetirements), learnFrom: data.from});
    console.log("  " + id.padEnd(18), (predict.accuracy * 100).toFixed(2) + "%", predict.logLoss.toFixed(4));
  }
}
