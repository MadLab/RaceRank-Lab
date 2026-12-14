import {rounds} from "./orr.js";

function orders(race, round) {
  const tables = race.classifications ?? [];
  if (new Set(tables.map(t => t.id)).size !== tables.length) throw new Error(round.id + ": duplicate classification ID.");
  const replaced = new Set(tables.map(t => t.supersedes).filter(Boolean));
  const groups = new Map();
  for (const table of tables) {
    if (replaced.has(table.id) || (table.scope ?? "participant") !== "participant" ||
        !["finish", "official", "qualifying"].includes(table.kind)) continue;
    const pool = table.class ?? (race.classes?.length === 1 ? race.classes[0].id : undefined)
      ?? (round.classes?.length === 1 ? round.classes[0] : undefined);
    if (!pool && (race.classes?.length > 1 || round.classes?.length > 1)) throw new Error(round.id + ": missing class.");
    if (round.classes?.length && !round.classes.includes(pool)) continue;
    const key = table["x-lab-field"] ?? JSON.stringify([race.event.id, pool]);
    if (!groups.has(key)) groups.set(key, {id: key, pool: pool ?? "open"});
    const group = groups.get(key);
    if (!Array.isArray(table.entries)) throw new Error(round.id + ": missing classification entries.");
    if (group[table.kind] || group.pool !== (pool ?? "open")) throw new Error(round.id + ": ambiguous " + table.kind + " order.");
    group[table.kind] = table;
  }
  return [...groups.values()].filter(g => g.finish || g.official);
}

export function parseDataset(source, {ratedOnly = false, includeQualifying = false, minimumDays = 5} = {}) {
  const events = rounds(source);
  const races = [], ids = new Set();
  let fields = 0, withoutResults = 0;
  // Preserve the study clock, moving its origin back by whole weeks for older archives.
  const epoch = Date.UTC(2000, 0, 3);
  const earliest = events.reduce((t, e) => Math.min(t, Date.parse(e.date)), epoch);
  const origin = epoch + Math.floor((earliest - epoch) / 6048e5) * 6048e5;
  for (const {race, round, date} of events) {
    const people = new Map();
    for (const person of race.participants ?? []) {
      if (!person.id || people.has(person.id)) throw new Error(round.id + ": missing or duplicate participant ID.");
      people.set(person.id, person.ref);
    }
    function rows(table) {
      const result = new Map();
      for (const row of table?.entries ?? []) {
        if (["dns", "dq", "nc"].includes(row.status) || !Number.isInteger(row.position) || row.position < 1) continue;
        const id = people.get(row.participant);
        if (typeof id !== "string" || !/^[a-z0-9_-]+:.+/.test(id)) {
          throw new Error(round.id + ": participant " + row.participant + " needs a stable ORR ref across races.");
        }
        if (!result.has(id) || row.position < result.get(id).place) {
          result.set(id, {id, place: row.position, main: row["x-lab-main"] ?? null});
        }
      }
      return result;
    }
    const groups = orders(race, round);
    if (!groups.length) withoutResults++;
    for (const {id, pool, finish, official, qualifying} of groups) {
      if (ids.has(id)) throw new Error("Duplicate field: " + id);
      ids.add(id);
      fields++;
      const table = finish ?? official;
      if (ratedOnly && (race["x-lab-rated"] === false || table["x-lab-rated"] === false)) continue;
      const runners = rows(table);
      if (runners.size < 2) continue;
      const grid = includeQualifying ? [...rows(qualifying).values()].filter(r => runners.has(r.id)).map(r => [r.id, r.place]) : [];
      races.push({id, pool, day: (Date.parse(date) - origin) / 864e5, date, practice: race["x-lab-practice"] === true,
        field: [...runners.values()].sort((a, b) => a.place - b.place || a.id.localeCompare(b.id)),
        ...(grid.length >= 2 && {qualifying: grid})});
    }
  }
  races.sort((a, b) => a.day - b.day);
  if (!races.length) throw new Error("Include a finish or official order with at least two placed racers.");
  if (new Set(races.map(race => race.day)).size < minimumDays) {
    throw new Error("Use an ORR season with classified results on at least five different days.");
  }
  return {races, counts: {events: events.length, fields, usable: races.length, withoutResults}};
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
