import Papa from "papaparse";
import {readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {parseArgs} from "node:util";

const readJson = async (directory, file) => JSON.parse(await readFile(join(directory, file), "utf8"));
const epoch = Date.UTC(2000, 0, 3);
const day = date => (Date.parse(`${date}T00:00:00Z`) - epoch) / 864e5;
const validPlace = row => Number.isInteger(row.positionNumber) && row.positionNumber > 0;
const competitorIds = () => {
  const ids = new Map();
  return name => {
    if (!ids.has(name)) ids.set(name, `entrant-${ids.size + 1}`);
    return ids.get(name);
  };
};

async function formulaOne(directory) {
  const [races, results, quals] = await Promise.all([
    "f1db-races.json", "f1db-races-race-results.json", "f1db-races-qualifying-results.json",
  ].map(file => readJson(directory, file)));
  const finishByRace = Map.groupBy(results.filter(validPlace), row => row.raceId);
  const qualifyingByRace = Map.groupBy(quals.filter(validPlace), row => row.raceId);
  const id = competitorIds();
  const places = rows => rows.map(row => ({racer_id: id(row.driverId), place: row.positionNumber}));
  return races.filter(race => race.year >= 2006 && race.year <= 2025 && (finishByRace.get(race.id)?.length ?? 0) >= 2)
    .map(race => ({day: day(race.date), fields: [{field_id: `race-${race.id}`, pool_id: "formula-one",
      finish: places(finishByRace.get(race.id)), qualifying: places(qualifyingByRace.get(race.id) ?? [])}]}));
}

async function rowing(directory) {
  const readCsv = async name => {
    const {data, errors} = Papa.parse(await readFile(join(directory, name), "utf8"), {header: true, skipEmptyLines: true});
    if (errors.length) throw new Error(`Could not read ${name}.`);
    return data;
  };
  const [races, crew] = await Promise.all([readCsv("race.csv"), readCsv("crew.csv")]);
  const crewByRace = Map.groupBy(crew, row => row.race);
  const id = competitorIds();
  const completed = races.filter(row => row.class === "M1x" && row.junior === "senior"
    && row.descr?.startsWith("WCH ") && Number(row.time_2000m) > 0);
  const fields = Map.groupBy(completed, row => JSON.stringify([row.date, row.descr, row.class, row.number, row.round]));
  return [...fields.values()].filter(rows => rows.length >= 2).map((rows, i) => {
    const sorted = [...rows].sort((a, b) => Number(a.time_2000m) - Number(b.time_2000m));
    let place = 0, lastTime;
    const finish = sorted.map((row, j) => {
      const racers = crewByRace.get(row.id);
      if (racers?.length !== 1) throw new Error("Each single scull must have exactly one named athlete.");
      const [{athlete, birthday}] = racers;
      const time = Number(row.time_2000m);
      if (time !== lastTime) place = j + 1;
      lastTime = time;
      return {racer_id: id(JSON.stringify([athlete, birthday])), place};
    });
    if (new Set(finish.map(row => row.racer_id)).size !== finish.length) throw new Error("Duplicate athlete in a rowing field.");
    return {day: day(sorted[0].date), fields: [{field_id: `rowing-${i + 1}`, pool_id: "rowing-m1x", finish}]};
  });
}

try {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {output: {type: "string"}}});
  const [source, dir] = positionals;
  if (positionals.length !== 2 || !values.output || !["f1db", "rowing"].includes(source)) {
    throw new Error("Usage: node tools/import-public-results.mjs f1db|rowing SOURCE_DIRECTORY --output DATASET.json");
  }
  const events = await (source === "f1db" ? formulaOne(dir) : rowing(dir));
  await writeFile(values.output, JSON.stringify({schema_version: 1, events}) + "\n", {mode: 0o600});
  console.log(`Imported ${events.length} events from ${source}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
