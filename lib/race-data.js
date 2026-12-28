import {currentTables, rounds, orderClass} from "./orr.js";
import {finishDay} from "./multi-day.js";
import {hasHeatInputs, heatInputs} from "./heat-inputs.js";

function orders(race, round, seasonClasses, {includeSpeed, includeQualifying, selected, ratedOnly, secondaryTarget, division}) {
  const tables = currentTables(race);
  const groups = new Map();
  for (const table of tables) {
    if (secondaryTarget && table.kind !== secondaryTarget) continue;
    if (division !== undefined && (table.division ?? null) !== division) continue;
    const primary = ["finish", "official"].includes(table.kind);
    const eligible = (table.scope ?? "participant") === "participant" && table["x-ore-whole-race"] !== false &&
      (!primary || table["x-ore-heat"] == null || table["x-ore-whole-race"] === true);
    if (selected && hasHeatInputs(table) && (!primary || !eligible)) {
      throw Error("A selected heat or finish weight requires a primary participant order.");
    }
    if (!eligible) continue;
    if (!primary) {
      if (!(includeSpeed && table.kind === "speed" || includeQualifying && table.kind === "qualifying")) continue;
      if (ratedOnly && table["x-lab-rated"] === false) continue;
    }
    const pool = orderClass(race, round, table, seasonClasses);
    if (round.classes?.length && !round.classes.includes(pool)) continue;
    const legacy = selected ? undefined : table["x-lab-field"];
    if (table.field !== undefined && legacy !== undefined) throw Error("Ambiguous contest key.");
    const contest = JSON.stringify([race.event.id,pool,table.field ?? legacy ?? null]);
    const key = table.division != null ? JSON.stringify([race.event.id,pool,table.field ?? legacy ?? null,table.division]) :
      legacy ?? JSON.stringify(table.field == null ? [race.event.id,pool] : [race.event.id,pool,table.field]);
    if (!groups.has(key)) groups.set(key, {id: key, pool: pool ?? "open", division: table.division, contest});
    const group = groups.get(key);
    if (!Array.isArray(table.entries)) throw new Error(round.id + ": missing classification entries.");
    if (group[table.kind] || group.pool !== (pool ?? "open") || group.division !== table.division) {
      throw new Error(round.id + ": ambiguous " + table.kind + " order.");
    }
    group[table.kind] = table;
  }
  return [...groups.values()].filter(g => g.finish || g.official || g.speed || ((selected || secondaryTarget) && g.qualifying));
}

export function parseDataset(source, {
  ratedOnly = false, includeQualifying = false, includeSpeed = false, minimumDays = 5,
  selected = false, practiceEvents, secondaryTarget, division,
} = {}) {
  if (source.histories?.length) throw new Error("Select verified inputs before comparing.");
  const events = rounds(source, {includeSpeed, includeQualifying});
  if (typeof selected !== "boolean") throw Error("Expected a boolean for selected.");
  if (selected && ratedOnly) throw Error("A preselected study cannot apply ratedOnly again.");
  if (division != null && (typeof division !== "string" || !division.trim())) throw Error("Expected a division name.");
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
  for (const {race, round, date, endDate} of events) {
    const people = new Map();
    for (const person of race.participants ?? []) {
      if (!person.id || people.has(person.id)) throw new Error(round.id + ": missing or duplicate participant ID.");
      people.set(person.id, person.ref);
    }
    function rows(table) {
      const result = new Map();
      const coverage = table?.evidence?.results?.coverage;
      const proof = table?.["x-ore-reviewed-subset"];
      if (selected && proof !== undefined) {
        // The engine verifies the original digest before selection. Ensure
        // that this preselected subset still carries exactly those places.
        const rows = table.entries.map(r => [r.participant, people.get(r.participant), r.position, r.status ?? null]);
        const pool = orderClass(race, round, table, source.season.classes);
        const selection = [race.event.id, round.id, date, table.id, table.kind, pool ?? null, table.field ?? null, rows,
          ...(table.division != null ? [table.division] : [])];
        if (coverage !== "partial" || table.complete !== undefined || rows.length < 2 ||
            rows.some(([, , place]) => !Number.isSafeInteger(place) || place < 1) ||
            typeof proof?.digest !== "string" || !/^[0-9a-f]{64}$/.test(proof.digest) ||
            JSON.stringify(proof.selection) !== JSON.stringify(selection)) {
          throw Error(round.id + ": stale or invalid reviewed subset.");
        }
      } else if (proof !== undefined || table?.complete === false || ["partial","missing","lost","not-applicable"].includes(coverage)) {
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
    const groups = orders(race, round, source.season.classes,
      {includeSpeed, includeQualifying, selected, ratedOnly, secondaryTarget, division});
    const practice = selected ? practiceIds.has(race.event.id) : race["x-lab-practice"] === true;
    if (!groups.length) withoutResults++;
    const excluded=table=>ratedOnly && (race["x-lab-rated"] === false || table["x-lab-rated"] === false);
    const overall = new Map();
    if (!selected && groups.some(g => g.division != null)) {
      const divided = new Set(groups.filter(g => g.division != null).map(g => g.contest));
      for (const {division, contest, finish, official} of groups) {
        const table = finish ?? official;
        if (division == null && divided.has(contest) && table && !excluded(table)) overall.set(contest, rows(table));
      }
    }
    for (const {id, pool, division, contest, finish, official, qualifying, speed} of groups) {
      if (division != null && overall.get(contest)?.size >= 2) continue;
      if (ids.has(id)) throw new Error("Duplicate field: " + id);
      ids.add(id);
      fields++;
      const table = finish ?? official;
      if (excluded(table ?? speed ?? qualifying)) continue;
      const runners = (division == null && overall.get(contest)) || rows(table);
      if (selected && finish && hasHeatInputs(official)) throw Error("Heat inputs must be on the primary finish order.");
      const evidence = selected && hasHeatInputs(table) ? heatInputs(table, runners) : {};
      // An upstream selector can supply an independent secondary roster.
      // A lone or incomplete primary never becomes a forecast target.
      const timed = [...rows(speed).values()].map(r => [r.id, r.place]);
      const grid = [...rows(qualifying).values()].filter(r => selected || secondaryTarget || runners.has(r.id)).map(r => [r.id, r.place]);
      const trainingOnly = runners.size < 2;
      if (trainingOnly && timed.length < 2 && grid.length < 2) continue;
      // Period annotations are trusted only on explicitly preselected evidence.
      const anchor = trainingOnly ? (timed.length >= 2 ? speed : qualifying) : table;
      const period = selected ? anchor["x-ore-period"] ?? 1 : 1;
      const attendance = selected ? anchor["x-ore-attendance"] ?? "period" : "period";
      if (!Number.isSafeInteger(period) || period < 1 || !["round", "period"].includes(attendance)) {
        throw Error("Invalid rating period or attendance.");
      }
      if (selected && [speed, qualifying].some(t => t &&
          ((t["x-ore-period"] ?? period) !== period || (t["x-ore-attendance"] ?? attendance) !== attendance))) {
        throw Error("Conflicting rating periods within a field.");
      }
      const explicitPeriod = selected && (Object.hasOwn(anchor, "x-ore-period") || Object.hasOwn(anchor, "x-ore-attendance"));
      races.push({id, pool, day: (Date.parse(date) - origin) / 864e5, date, practice,
        ...(endDate !== date && {endDay: (Date.parse(endDate) - origin) / 864e5, endDate}),
        event: race.event.id, round: round.id, period, attendance, explicitPeriod, ...evidence,
        ...(division != null && {division}),
        // Tied racers have no order of their own. Sort them by ID so the order of rows in a file cannot change a model.
        field: trainingOnly ? [] : [...runners.values()].sort((a, b) => a.place - b.place || (a.id < b.id ? -1 : 1)),
        ...(timed.length >= 2 && {speed: timed}), ...(trainingOnly && {trainingOnly: true}),
        ...(grid.length >= 2 && {qualifying: grid})});
    }
  }
  races.sort((a, b) => a.day - b.day);
  if (!races.length) throw new Error("Include a " + (secondaryTarget ?? "finish or official") + " order with at least two placed racers.");
  if (new Set(races.map(race => race.day)).size < minimumDays) {
    throw new Error("Use an ORR season with classified results on at least " + (minimumDays === 5 ? "five" : minimumDays) + " different days.");
  }
  return {races, ...(source.provenance && {provenance:source.provenance}), counts: {events: events.length, fields, usable: races.length, withoutResults,
    ...(source.missingRaces?.length && {missingRaces: source.missingRaces.length}), ...(incomplete && {incomplete})}};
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

export function decisive(race) {
  return !race.trainingOnly && race.field.some(row => row.place !== race.field[0].place);
}

// A board can inform a forecast only if a later, scored result uses its pool.
export function priorOrders(races, key, evaluateFrom, {training = "class-wide", practiceWeight = 1} = {}) {
  const last = new Map();
  for (const race of races) {
    if (race.day >= evaluateFrom && decisive(race)) last.set(race.pool, race.day);
  }
  return races.filter(race => {
    if (!(finishDay(race) < last.get(race.pool)) || !race[key]?.length || (!practiceWeight && race.practice)) return false;
    if (key === "speed" || training === "class-wide") return race[key].length >= 2;
    const qualified = new Set(race[key].map(([id]) => id));
    return trainingFields(race.field, training).some(field => field.filter(r => qualified.has(r.id)).length >= 2);
  }).length;
}
