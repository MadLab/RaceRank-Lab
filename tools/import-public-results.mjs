import {buildSeason, packSeason} from "../lib/write-orr.js";
import Papa from "papaparse";
import {readdir, readFile, writeFile} from "node:fs/promises";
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

async function f1Study(dir) {
  const [schedule, results] = await Promise.all([
    readJson(dir, "f1db-races.json"), readJson(dir, "f1db-races-race-results.json"),
  ]);
  const groups = Map.groupBy(results.filter(row => row.year >= 2006 && row.year <= 2026 && validPlace(row)), row => row.raceId);
  return schedule.flatMap(race => {
    const rows = groups.get(race.id);
    if (!rows || rows.length < 2) return [];
    return [{day: day(race.date), fields: [{field_id: String(race.id), pool_id: "f1",
      finish: rows.map(({driverId, positionNumber}) => ({racer_id: driverId, place: positionNumber}))}]}];
  });
}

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

function sprintEntries(meet, event) {
  const teams = new Map(Object.values(meet.teams ?? {}).map(team => [team.teamId, team]));
  const entries = new Map();
  for (const athlete of Object.values(meet.competitors)) {
    if (athlete.isTeamEntry || athlete.gender !== event.category || !athlete.otAthleteId) continue;
    for (const entry of athlete.eventsEntered ?? []) {
      if (entry.eventId !== event.eventId) continue;
      const team = teams.get(athlete.teamId);
      const order = Number(entry.idx);
      const teamBib = order === 1 ? team?.bibA : order === 2 ? team?.bibB : undefined;
      for (const bib of [athlete.competitorId, teamBib]) {
        if (bib == null) continue;
        const key = String(bib);
        const candidates = entries.get(key) ?? new Set();
        candidates.add(athlete.otAthleteId);
        entries.set(key, candidates);
      }
    }
  }
  return entries;
}

async function sprinting(directory) {
  const files = (await readdir(directory)).filter(file => /^20(?:22|23|24|25|26)--nal-[\w-]+\.json$/.test(file)).sort();
  if (!files.length) throw new Error("Expected OpenTrack meet exports named YYYY--nal-MEET.json for 2022–2026.");
  const id = competitorIds();
  const fields = [];
  let official = 0, excluded = 0, withWind = 0;
  for (const file of files) {
    const meet = await readJson(directory, file);
    const meetDay = day(meet.date);
    if (!Number.isInteger(meetDay) || meetDay < 0 || !meet.events || !meet.competitors) throw new Error(`Invalid meet export ${file}.`);
    for (const event of Object.values(meet.events)) {
      if (String(event.eventCode) !== "100" || !["M", "F"].includes(event.category)) continue;
      const entries = sprintEntries(meet, event);
      for (const unit of event.units ?? []) {
        if (unit.resultsStatus !== "official" || unit.status !== "finished" || unit.published === false) continue;
        official++;
        const dayOfMeet = Number(unit.day ?? 1);
        const ranked = (unit.results ?? []).filter(row => Number.isInteger(Number(row.place)) && Number(row.place) > 0);
        const matched = ranked.map(row => {
          const athletes = entries.get(String(row.bib));
          return athletes?.size === 1 ? [...athletes][0] : undefined;
        });
        if (!Number.isInteger(dayOfMeet) || dayOfMeet < 1 || ranked.length < 2
          || matched.some(athlete => !athlete) || new Set(matched).size !== matched.length
          || ranked.some(row => !/^\d+\.\d{2,3}$/.test(String(row.performance)))) {
          excluded++;
          continue;
        }
        const finish = ranked.map((row, i) => ({racer_id: id(matched[i]), place: Number(row.place)}));
        const raceDay = meetDay + dayOfMeet - 1;
        const pool_id = event.category === "M" ? "men-100m" : "women-100m";
        fields.push({day: raceDay, fields: [{field_id: `sprint-${fields.length + 1}`, pool_id, finish}]});
        if (unit.windAssistance != null && unit.windAssistance !== "") withWind++;
      }
    }
  }
  const daysByAthlete = new Map();
  for (const {day: raceDay, fields: [field]} of fields) {
    for (const {racer_id: athlete} of field.finish) {
      const days = daysByAthlete.get(athlete) ?? new Set();
      days.add(raceDay);
      daysByAthlete.set(athlete, days);
    }
  }
  const repeatAthletes = [...daysByAthlete.values()].filter(days => days.size > 1).length;
  console.error(JSON.stringify({meetExports: files.length, official, excluded, withWind,
    athletes: daysByAthlete.size, repeatAthletes}));
  return fields;
}

try {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {output: {type: "string"}}});
  const [source, dir] = positionals;
  const importers = new Map([["f1db", formulaOne], ["f1db-2026", f1Study], ["rowing", rowing], ["sprinting", sprinting]]);
  if (positionals.length !== 2 || !values.output || !importers.has(source)) {
    throw new Error("Usage: node tools/import-public-results.mjs f1db|f1db-2026|rowing|sprinting SOURCE_DIRECTORY --output DATASET.orr.zip");
  }
  const events = await importers.get(source)(dir);
  await writeFile(values.output, await packSeason(buildSeason(events, source)), {mode: 0o600});
  console.log(`Imported ${events.length} events from ${source}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
