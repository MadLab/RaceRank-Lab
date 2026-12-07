import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const epoch = Date.UTC(2000, 0, 3);
const syntheticDate = day => new Date(epoch + day * 864e5).toISOString().slice(0, 10);

export async function readDataset(path, {ratedOnly = false, includeQualifying = false} = {}) {
  const bytes = await readFile(path);
  const source = JSON.parse(bytes);
  if (source.schema_version !== 1 || !Array.isArray(source.events)) {
    throw new Error("Expected a version 1 dataset with an events array.");
  }
  const raceIds = new Set(), races = [];
  let fieldCount = 0;
  for (const event of source.events) {
    if (!Number.isInteger(event.day) || event.day < 0 || !Array.isArray(event.fields)) {
      throw new Error("Each event needs a nonnegative integer day and a fields array.");
    }
    for (const field of event.fields) {
      const { field_id: id, pool_id: pool, finish } = field;
      if (typeof id !== "string" || !id || raceIds.has(id) || typeof pool !== "string" || !pool || !Array.isArray(finish)) {
        throw new Error("Each field needs a unique field_id, a pool_id and a finish array.");
      }
      raceIds.add(id);
      fieldCount++;
      if (ratedOnly && (event.rating_eligible === false || field.rating_eligible === false)) continue;
      const runners = new Map();
      for (const row of finish) {
        if (typeof row.racer_id !== "string" || !row.racer_id) throw new Error("Each finish row needs a racer_id.");
        if (row.outcome === "dns" || row.outcome === "dsq" || !Number.isInteger(row.place) || row.place < 1) continue;
        const entry = {id: row.racer_id, place: row.place, main: row.main_id ?? null};
        const existing = runners.get(entry.id);
        if (!existing || entry.place < existing.place) runners.set(entry.id, entry);
      }
      if (runners.size >= 2) {
        const qualifying = includeQualifying && Array.isArray(field.qualifying)
          ? field.qualifying.filter(row => runners.has(row.racer_id) && Number.isInteger(row.place) && row.place > 0)
            .map(row => [row.racer_id, row.place]) : [];
        races.push({id, pool, day: event.day, date: syntheticDate(event.day), practice: event.practice === true,
          field: [...runners.values()].sort((a, b) => a.place - b.place || a.id.localeCompare(b.id)),
          ...(qualifying.length >= 2 && {qualifying})});
      }
    }
  }
  races.sort((a, b) => a.day - b.day);
  if (new Set(races.map(race => race.day)).size < 5) {
    throw new Error("Use a dataset with classified results on at least five different days.");
  }
  return {
    races,
    counts: {events: source.events.length, fields: fieldCount, usable: races.length,
      withoutResults: source.events_without_results?.length ?? 0},
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export function trainingFields(field, training) {
  if (training === "class-wide") return [field];
  const groups = new Map();
  for (const row of field) {
    if (row.main == null) continue;
    if (!groups.has(row.main)) groups.set(row.main, []);
    groups.get(row.main).push(row);
  }
  return groups.size >= 2 ? [...groups.values()].filter(group => group.length >= 2) : [field];
}
