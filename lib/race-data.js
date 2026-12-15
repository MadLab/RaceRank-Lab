import {currentTables, rounds, orderClass} from "./orr.js";

function orders(race, round, includeSpeed, selected) {
  const tables = currentTables(race);
  const groups = new Map();
  for (const table of tables) {
    if ((table.scope ?? "participant") !== "participant" ||
        !(includeSpeed && table.kind==="speed") && !["finish", "official", "qualifying"].includes(table.kind)) continue;
    const pool = orderClass(race, round, table);
    if (round.classes?.length && !round.classes.includes(pool)) continue;
    const legacy = selected ? undefined : table["x-lab-field"];
    if (table.field !== undefined && legacy !== undefined) throw Error("Ambiguous contest key.");
    const key = legacy ?? JSON.stringify(table.field == null ? [race.event.id,pool] : [race.event.id,pool,table.field]);
    if (!groups.has(key)) groups.set(key, {id: key, pool: pool ?? "open"});
    const group = groups.get(key);
    if (!Array.isArray(table.entries)) throw new Error(round.id + ": missing classification entries.");
    if (group[table.kind] || group.pool !== (pool ?? "open")) throw new Error(round.id + ": ambiguous " + table.kind + " order.");
    group[table.kind] = table;
  }
  return [...groups.values()].filter(g => g.finish || g.official || (includeSpeed && g.speed));
}

export function parseDataset(source, {
  ratedOnly = false, includeQualifying = false, includeSpeed = false, minimumDays = 5,
  selected = false, practiceEvents,
} = {}) {
  if (source.histories?.length) throw new Error("Select verified inputs before comparing.");
  const events = rounds(source);
  if (typeof selected !== "boolean") throw Error("Expected a boolean for selected.");
  if (selected && ratedOnly) throw Error("A preselected study cannot apply ratedOnly again.");
  if (!selected && practiceEvents !== undefined) throw Error("practiceEvents requires selected: true.");
  const practiceIds = new Set();
  if (practiceEvents !== undefined) {
    if (!Array.isArray(practiceEvents)) throw Error("Expected practiceEvents to be an array of event IDs.");
    const available = new Set(source.races.map(race => race.event.id));
    for (const id of practiceEvents) {
      if (typeof id !== "string" || !id.trim() || practiceIds.has(id)) throw Error("Expected distinct practice event IDs.");
      if (!available.has(id)) throw Error("Unknown practice event: " + id);
      practiceIds.add(id);
    }
  }
  const races = [], ids = new Set();
  let fields = 0, withoutResults = 0, incomplete = 0;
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
      if (table?.complete === false || ["partial","missing","lost","not-applicable"].includes(table?.evidence?.results?.coverage)) {
        incomplete++;
        return result;
      }
      for (const row of table?.entries ?? []) {
        if (!Number.isInteger(row.position) || row.position < 1) continue;
        if (!selected && ["dns", "dq", "nc"].includes(row.status)) continue;
        const id = people.get(row.participant);
        if (typeof id !== "string" || !/^[a-z0-9_-]+:.+/.test(id)) {
          throw new Error(round.id + ": participant " + row.participant + " needs a stable ORR ref across races.");
        }
        if (result.has(id)) throw new Error(round.id + ": repeated racer ref in classification.");
        result.set(id, {id, place: row.position, main: selected ? null : row["x-lab-main"] ?? null});
      }
      return result;
    }
    const groups = orders(race, round, includeSpeed, selected);
    const practice = selected ? practiceIds.has(race.event.id) : race["x-lab-practice"] === true;
    if (!groups.length) withoutResults++;
    for (const {id, pool, finish, official, qualifying, speed} of groups) {
      if (ids.has(id)) throw new Error("Duplicate field: " + id);
      ids.add(id);
      fields++;
      const table = finish ?? official;
      if (ratedOnly && (race["x-lab-rated"] === false || (table ?? speed)["x-lab-rated"] === false)) continue;
      const runners = rows(table);
      const timed = includeSpeed && (!ratedOnly || speed?.["x-lab-rated"]!==false) ?
        [...rows(speed).values()].map(r=>[r.id,r.place]) : [];
      if (runners.size < 2 && timed.length < 2) continue;
      const grid = includeQualifying ? [...rows(qualifying).values()].filter(r => runners.has(r.id)).map(r => [r.id, r.place]) : [];
      races.push({id, pool, day: (Date.parse(date) - origin) / 864e5, date, practice,
        field: [...runners.values()].sort((a, b) => a.place - b.place),
        ...(timed.length>=2 && {speed:timed}), ...(runners.size<2 && {trainingOnly:true}),
        ...(grid.length >= 2 && {qualifying: grid})});
    }
  }
  races.sort((a, b) => a.day - b.day);
  if (!races.length) throw new Error("Include a finish or official order with at least two placed racers.");
  if (new Set(races.map(race => race.day)).size < minimumDays) {
    throw new Error("Use an ORR season with classified results on at least " + (minimumDays === 5 ? "five" : minimumDays) + " different days.");
  }
  return {races, ...(source.provenance && {provenance:source.provenance}), counts: {events: events.length, fields, usable: races.length, withoutResults, ...(incomplete && {incomplete})}};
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
