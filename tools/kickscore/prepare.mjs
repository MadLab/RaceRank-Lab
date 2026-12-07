import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const [labDir, reportPath, input, mode = "standard"] = process.argv.slice(2);
if (!labDir || !reportPath || !input || !["standard", "rated", "f1db-2026"].includes(mode)) {
  throw new Error("Usage: node prepare.mjs LAB_DIR REPORT INPUT [standard|rated|f1db-2026]");
}

const read = async path => JSON.parse(await readFile(path));
const {parseDataset} = await import(pathToFileURL(resolve(labDir, "lib/race-data.js")));
const epoch = Date.UTC(2000, 0, 3);
const asDay = date => (Date.parse(date) - epoch) / 864e5;

async function formulaOne(dir) {
  const [schedule, results] = await Promise.all([
    read(resolve(dir, "f1db-races.json")), read(resolve(dir, "f1db-races-race-results.json")),
  ]);
  const groups = Map.groupBy(results.filter(row => row.year >= 2006 && row.year <= 2026
    && Number.isInteger(row.positionNumber) && row.positionNumber > 0), row => row.raceId);
  return {schema_version: 1, events: schedule.flatMap(race => {
    const rows = groups.get(race.id);
    if (!rows || rows.length < 2) return [];
    return [{day: asDay(race.date), fields: [{field_id: String(race.id), pool_id: "f1",
      finish: rows.map(({driverId, positionNumber}) => ({racer_id: driverId, place: positionNumber}))}]}];
  })};
}

const source = mode === "f1db-2026" ? await formulaOne(input) : await read(input);
const report = await read(reportPath);
const dataset = parseDataset(source, {ratedOnly: mode === "rated"});
if (report.dataset.usable !== dataset.counts.usable) throw new Error("Dataset size differs from the reference");
const evaluateFrom = mode === "f1db-2026" ? asDay("2026-01-01") : report.protocol.evaluateFrom;
if (!Number.isInteger(evaluateFrom)) throw new Error("Missing evaluation start date");
if (report.protocol.training !== "class-wide") throw new Error("Expected class-wide fields");
const reference = report.models[0].evaluation;
const inputData = {
  evaluateFrom,
  reference: {races: reference.races, pairs: reference.pairs},
  races: dataset.races.map(({day, pool, field}) => ({day, pool, field: field.map(({id, place}) => [id, place])})),
};
console.log(JSON.stringify(inputData));
