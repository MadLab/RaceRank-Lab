import Papa from "papaparse";

export const columns = [
  {id: "date", label: "Race date", required: true, aliases: ["date", "racedate", "eventdate", "fecha", "day"]},
  {id: "racer", label: "Racer name or ID", required: true, aliases: ["racer", "racerid", "driver", "driverid", "name", "athlete", "athleteid", "competitor", "competitorid", "participant", "pilot", "piloto"]},
  {id: "place", label: "Finish position", required: true, aliases: ["place", "finish", "finishplace", "finishposition", "position", "pos", "rank", "puesto"]},
  {id: "pool", label: "Class or division", aliases: ["class", "classname", "category", "division", "pool", "poolid", "categoria"]},
  {id: "race", label: "Race or round ID", aliases: ["race", "raceid", "event", "eventid", "round", "roundid", "fieldid", "carrera"]},
];

export function parseCsv(text) {
  const {data, errors} = Papa.parse(text, {skipEmptyLines: "greedy"});
  const [header, ...rows] = data;
  if (errors.some(({code}) => code !== "UndetectableDelimiter")) throw new Error("The CSV contains an invalid quoted field.");
  if (!header || header.length < 3 || !rows.length) throw new Error("Use a CSV with a header row and results beneath it.");
  if (header.some(cell => !cell.trim())) throw new Error("Give each CSV column a name in the first row.");
  const headers = header.map(cell => cell.trim());
  const normalized = headers.map(cell => cell.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, ""));
  const mapping = Object.fromEntries(columns.map(({id, aliases}) => [id, normalized.findIndex(value => aliases.includes(value))]));
  return {headers, rows, mapping};
}

const epoch = Date.UTC(2000, 0, 3);

function dateValue(value) {
  if (/^\d+$/.test(value)) return Number(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const stamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== value) return NaN;
  return (stamp - epoch) / 864e5;
}

export function convertCsv({rows}, mapping) {
  const chosen = columns.filter(({id}) => mapping[id] >= 0);
  const required = columns.filter(({required}) => required);
  if (required.some(({id}) => !(mapping[id] >= 0))) throw new Error("Choose columns for the race date, racer, and finish position.");
  if (new Set(chosen.map(({id}) => mapping[id])).size !== chosen.length) throw new Error("Choose a different CSV column for each field.");
  const events = new Map();
  let minimum = Infinity;
  let skipped = 0;
  for (const [index, row] of rows.entries()) {
    const value = id => (row[mapping[id]] ?? "").trim();
    const rowNumber = index + 2;
    const placeText = value("place");
    if (!placeText || /^(dns|dnf|dq|dsq|nc)$/i.test(placeText)) {
      skipped++;
      continue;
    }
    const place = Number(placeText), rawDate = value("date"), day = dateValue(rawDate), racer = value("racer");
    if (!Number.isSafeInteger(place) || place < 1) throw new Error(`Result row ${rowNumber} needs a positive whole-number finish position.`);
    if (!Number.isSafeInteger(day) || day > 2_000_000) throw new Error(`Result row ${rowNumber} needs a YYYY-MM-DD date or a nonnegative day number.`);
    if (!racer) throw new Error(`Result row ${rowNumber} is missing a racer.`);
    const pool = value("pool") || "All racers";
    const race = value("race");
    if (!events.has(day)) events.set(day, new Map());
    const fields = events.get(day);
    const key = JSON.stringify([pool, race]);
    if (!fields.has(key)) fields.set(key, {title: [rawDate, race, pool].filter(Boolean).join(" · "), pool, finish: new Map()});
    const field = fields.get(key);
    if (field.finish.has(racer)) throw new Error(`Result row ${rowNumber} repeats a racer in the same race and class. Map a race ID column when your class races twice in one day.`);
    field.finish.set(racer, {racer_id: racer, place});
    minimum = Math.min(minimum, day);
  }
  let fieldNumber = 0;
  const origin = Math.floor(minimum / 7) * 7;
  return {skipped, source: {schema_version: 1, events: [...events].map(([day, fields]) => ({
    day: day - origin, fields: [...fields.values()].map(({title, pool, finish}) => ({
      field_id: `${title} [${++fieldNumber}]`, pool_id: pool, finish: [...finish.values()],
    })),
  }))}};
}
