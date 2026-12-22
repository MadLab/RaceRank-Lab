// Rebuild the single-sculls season from the pinned CC0 archive (race.csv and crew.csv).
// node docs/review-2026-12/build-rowing.mjs ROWING_DIR OUTPUT.orr.zip
import {readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import Papa from "papaparse";
import {buildSeason, packSeason} from "../../lib/write-orr.js";

const [dir, output] = process.argv.slice(2);
const csv = name => Papa.parse(readFileSync(join(dir, name), "utf8"), {header: true, skipEmptyLines: true}).data;
const crews = Map.groupBy(csv("crew.csv"), row => row.race);
const rows = csv("race.csv").filter(r => ["M1x", "W1x"].includes(r.class) && r.junior === "senior" &&
  r.weight === "open" && r.descr?.startsWith("WCH ") && Number(r.time_2000m) > 0);
const ids = new Map();
function racer(row) {
  const [{athlete, birthday}] = crews.get(row.id);
  const key = athlete.split(" ")[0] + birthday; // One athlete's given name is spelled two ways.
  if (!ids.has(key)) ids.set(key, "entrant-" + (ids.size + 1));
  return ids.get(key);
}
const events = [];
for (const field of Map.groupBy(rows, r => [r.date, r.class, r.number, r.round].join("|")).values()) {
  if (field.length < 2) continue;
  field.sort((a, b) => a.time_2000m - b.time_2000m);
  let place = 0, last;
  const finish = field.map((row, i) => {
    if (row.time_2000m !== last) place = i + 1;
    last = row.time_2000m;
    return {racer_id: racer(row), place};
  });
  events.push({day: (Date.parse(field[0].date) - Date.UTC(2000, 0, 3)) / 864e5,
    fields: [{field_id: "rowing-" + (events.length + 1), pool_id: field[0].class, finish}]});
}
writeFileSync(output, await packSeason(buildSeason(events, "rowing")), {mode: 0o600});
console.log(events.length, "fields,", ids.size, "athletes");
