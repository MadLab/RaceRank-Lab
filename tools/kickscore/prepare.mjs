import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const [labDir, reportPath, input, mode = "standard"] = process.argv.slice(2);
if (!labDir || !reportPath || !input || !["standard", "rated", "f1db-2026"].includes(mode)) {
  throw new Error("Usage: node prepare.mjs LAB_DIR REPORT INPUT [standard|rated|f1db-2026]");
}

const read = async path => JSON.parse(await readFile(path));
const {readDataset} = await import(pathToFileURL(resolve(labDir, "lib/dataset.js")));
const epoch = Date.UTC(2000, 0, 3);
const asDay = date => (Date.parse(date) - epoch) / 864e5;

const report = await read(reportPath);
const dataset = await readDataset(input, {ratedOnly: mode === "rated"});
if (report.dataset.usable !== dataset.counts.usable) throw new Error("Dataset size differs from the reference");
const evaluateFrom = mode === "f1db-2026" ? asDay("2026-01-01") : report.protocol.evaluateFrom;
if (!Number.isInteger(evaluateFrom)) throw new Error("Missing evaluation start date");
if (report.protocol.training !== "class-wide") throw new Error("Expected class-wide fields");
const reference = report.models[0].evaluation;
const inputData = {
  evaluateFrom,
  reference: {races: reference.races, pairs: reference.pairs},
  races: dataset.races.map(({day, endDay, pool, field}) => ({day, ...(endDay !== undefined && {endDay}), pool, field: field.map(({id, place}) => [id, place])})),
};
console.log(JSON.stringify(inputData));
