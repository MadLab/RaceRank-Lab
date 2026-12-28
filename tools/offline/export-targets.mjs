import {readFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {pathToFileURL} from "node:url";

const [repo, study, data] = process.argv.slice(2);
if (!repo || !study || !data) {
  throw new Error("Usage: node export-targets.mjs LAB_DIR STUDY DATASET.orr.zip");
}
const lab = resolve(repo);
const read = async path => JSON.parse(await readFile(path, "utf8"));
const {readDataset} = await import(pathToFileURL(join(lab, "lib/dataset.js")));
const report = await read(join(lab, "reports", study + ".json"));
const epoch = Date.UTC(2000, 0, 3);
const asDay = date => (Date.parse(date) - epoch) / 864e5;

const dataset = await readDataset(data, {ratedOnly: study === "rc-tuned"});
if (dataset.counts.usable !== report.dataset.usable) throw new Error("Report and dataset sizes differ");
const from = study === "f1-2026" ? asDay("2026-01-01") : report.protocol.evaluateFrom;
if (!Number.isInteger(from)) throw new Error("Missing published evaluation boundary");
const races = dataset.races.map(({day, endDay, pool, field}) => ({
  day, ...(endDay !== undefined && {endDay}), pool, finish: field.map(({id, place}) => [id, place]),
}));
const target = report.models[0].evaluation;
console.log(JSON.stringify({study, from, expected: {races: target.races, pairs: target.pairs}, races}));
