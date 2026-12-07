import {readFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {pathToFileURL} from "node:url";

const [repo, study, data] = process.argv.slice(2);
if (!repo || !study || !data) {
  throw new Error("Usage: node export-targets.mjs LAB_DIR STUDY DATASET_OR_F1DB_DIR");
}
const lab = resolve(repo);
const read = async path => JSON.parse(await readFile(path, "utf8"));
const {parseDataset} = await import(pathToFileURL(join(lab, "lib/race-data.js")));
const report = await read(join(lab, "reports", study + ".json"));
const epoch = Date.UTC(2000, 0, 3);
const asDay = date => (Date.parse(date) - epoch) / 864e5;

async function f1Source() {
  const [schedule, results] = await Promise.all([
    read(join(data, "f1db-races.json")),
    read(join(data, "f1db-races-race-results.json")),
  ]);
  const byRace = Map.groupBy(results.filter(row => row.year >= 2006 && row.year <= 2026
    && Number.isInteger(row.positionNumber) && row.positionNumber > 0), row => row.raceId);
  return {schema_version: 1, events: schedule.flatMap(race => {
    const rows = byRace.get(race.id);
    if (!rows || rows.length < 2) return [];
    return [{day: asDay(race.date), fields: [{field_id: String(race.id), pool_id: "f1",
      finish: rows.map(row => ({racer_id: row.driverId, place: row.positionNumber}))}]}];
  })};
}

const source = study === "f1-2026" ? await f1Source() : await read(data);
const dataset = parseDataset(source, {ratedOnly: study === "rc-tuned"});
if (dataset.counts.usable !== report.dataset.usable) throw new Error("Report and dataset sizes differ");
const from = study === "f1-2026" ? asDay("2026-01-01") : report.protocol.evaluateFrom;
if (!Number.isInteger(from)) throw new Error("Missing published evaluation boundary");
const races = dataset.races.map(({day, pool, field}) => ({
  day, pool, finish: field.map(({id, place}) => [id, place]),
}));
const target = report.models[0].evaluation;
console.log(JSON.stringify({study, from, expected: {races: target.races, pairs: target.pairs}, races}));
