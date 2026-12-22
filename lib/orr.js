import orr, {read as readRecord, readSeason} from "open-race-record";

const decoder = new TextDecoder("utf-8", {fatal: true});
const supported = version => ["0.4","0.5","0.6","0.7"].includes(version);
const maxSize = 256 * 1024 ** 2;

export async function openCollection(inputs) {
  const files = new Map();
  let total = 0;
  function add(path, bytes) {
    if (files.has(path)) throw new Error("Duplicate file: " + path);
    if ((total += bytes.length) > maxSize) throw new Error("ORR input exceeds 256 MiB.");
    files.set(path, bytes);
  }
  for (const {name, bytes} of inputs) {
    if (bytes[0] === 80 && bytes[1] === 75) {
      if (inputs.length !== 1) throw new Error("Choose one ORR ZIP or loose ORR files.");
      const {season, races, histories, rules, missingRaces} = await readSeason(bytes);
      // Keep editions until revision selection. Workers only need recorded orders.
      return {season, races,...(missingRaces && {missingRaces}),...(histories?.length && {histories,...(rules?.length && {rules})})};
    } else add(name, bytes);
  }
  function read(path) {
    try { return JSON.parse(decoder.decode(files.get(path))); }
    catch { throw new Error(path + ": expected an ORR JSON document."); }
  }
  let paths = [...files.keys()];
  const listed = new Map();
  let missingRaces;
  if (files.has("collection.orr.json")) {
    const manifest = read("collection.orr.json");
    if (!supported(manifest.orr) || manifest.kind !== "collection" || !Array.isArray(manifest.files)) throw new Error("Invalid ORR collection.");
    missingRaces = manifest.missing_races;
    paths = [];
    for (const item of manifest.files) {
      if (item.kind==="history") throw new Error("Choose the original ZIP to verify its revision history.");
      if (!["season", "race", "rules"].includes(item.kind)) continue;
      if (!files.has(item.path)) throw new Error("Missing collection file: " + (item.path ?? item.id));
      if (item.sha256) {
        const digest = await crypto.subtle.digest("SHA-256", files.get(item.path));
        const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
        if (hex !== item.sha256) throw new Error("Checksum mismatch: " + item.path);
      }
      listed.set(item.path, item);
      paths.push(item.path);
    }
  }
  const docs = paths.map(path => {
    let doc;
    try { doc = readRecord(files.get(path)); }
    catch (error) { throw new Error(path + ": invalid ORR document. " + error.message); }
    const item = listed.get(path);
    const id = doc?.kind === "season" ? (doc.calendar ?? doc.series)?.id + "/" + doc.season?.id :
      doc?.kind === "rules" ? doc.id : doc?.event?.id;
    if (item && (item.kind !== (doc?.kind ?? "race") || (item.id && item.id !== id) ||
        (item.kind === "rules" && (item.id !== id || item.version !== doc.version)))) {
      throw new Error("Collection entry does not match " + path);
    }
    return doc;
  });
  if (docs.some(d => !supported(d?.orr) || !["season", "race", "rules"].includes(d.kind ?? "race"))) {
    throw new Error("Choose ORR season and race files.");
  }
  const seasons = docs.filter(d => d.kind === "season");
  if (seasons.length !== 1) throw new Error("Include exactly one ORR season and its race files.");
  const races = docs.filter(d => (d.kind ?? "race") === "race");
  const rules = docs.filter(d => d.kind === "rules");
  if (rules.length) await orr.resolveRules([seasons[0],...races],rules);
  return {season: seasons[0], races, ...(missingRaces !== undefined && {missingRaces})};
}

// Keep revision logs out of ranking exports and worker messages.
export async function selectInputs(source, selections=[]) {
  if (!source.histories?.length && !selections.length) return source;
  if (!orr.selectRevisions) throw new Error("A history-capable ORR package is required.");
  const {season,races,content,revisions,missingRaces} = await orr.selectRevisions(source,selections);
  return {season,races,...(missingRaces && {missingRaces}),provenance:{content,revisions}};
}

export function inputPins({content, revisions = []}) {
  return {content, revisions: revisions.map(({kind, id, revision}) => ({kind, id, revision}))};
}

export function currentTables(race) {
  const tables = race.classifications ?? [];
  const byId = new Map(tables.map(t=>[t.id,t]));
  if (byId.size!==tables.length) throw new Error("Duplicate classification ID.");
  const replaced = new Set(), checked = new Set();
  for (const t of tables) {
    let row=t;
    const chain=new Set();
    while (row.supersedes && !checked.has(row.id)) {
      if (chain.has(row.id)) throw new Error("Cyclic classification revisions.");
      chain.add(row.id);
      replaced.add(row.supersedes);
      row=byId.get(row.supersedes);
      if (!row) throw new Error("Missing superseded classification.");
    }
    for (const id of chain) checked.add(id);
  }
  return tables.filter(t=>!replaced.has(t.id));
}

const validDate = date => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
  new Date(date).toISOString().slice(0, 10) === date;

export function rounds({season, races, missingRaces = []}, {includeQualifying = false, includeSpeed = false} = {}) {
  if (season?.kind !== "season" || !supported(season.orr) || !Array.isArray(season.rounds)) {
    throw new Error("Expected an ORR season with rounds.");
  }
  if (!(season.calendar ?? season.series)?.id || !season.season?.id) throw new Error("The ORR season needs calendar and season IDs.");
  const byId = new Map();
  for (const race of races) {
    const id = race.event?.id;
    if (!id || byId.has(id)) throw new Error("Missing or duplicate event ID: " + id);
    byId.set(id, race);
  }
  const missing = new Set();
  if (!Array.isArray(missingRaces)) throw Error("Invalid missing race declarations.");
  for (const row of missingRaces) {
    if (!row || typeof row.event !== "string" || !row.event.trim() || typeof row.reason !== "string" ||
        !row.reason.trim() || byId.has(row.event) || missing.has(row.event)) {
      throw Error("Invalid or conflicting missing race declaration.");
    }
    missing.add(row.event);
  }
  const gaps = new Set(), result = [];
  const seen = new Set(), usedClasses = new Map();
  for (const round of season.rounds) {
    if (!round.id || seen.has(round.id)) throw new Error("Missing or duplicate round ID: " + round.id);
    seen.add(round.id);
    if (["cancelled", "planned", "moved"].includes(round.status)) continue;
    if (missing.has(round.event)) {
      gaps.add(round.event);
      continue;
    }
    const race = byId.get(round.event);
    const classes = round.classes ?? [];
    const prior = usedClasses.get(round.event);
    if (!race || (prior && (!classes.length || !prior.size || classes.some(id => prior.has(id))))) {
      throw new Error("Missing or repeated race for round " + round.id + ": " + round.event);
    }
    if (new Set(classes).size !== classes.length) throw new Error(round.id + ": duplicate class.");
    if (prior && race.classes?.length !== 1 && race.classifications?.some(t =>
        !t.class && (t.scope ?? "participant") === "participant" && (["finish","official"].includes(t.kind)
          || (includeQualifying && t.kind === "qualifying") || (includeSpeed && t.kind === "speed")))) {
      throw new Error(round.id + ": missing class.");
    }
    usedClasses.set(round.event, new Set([...(prior ?? []), ...classes]));
    const start = race.event.date ?? round.date;
    // A finishing order is known once the event ends. Dating it from the first day
    // would let a multi-day race inform forecasts made before it finished.
    const date = race.event.date_end ?? start;
    if (!validDate(start) || !validDate(date)) throw new Error(round.id + ": supply a valid YYYY-MM-DD race date.");
    if (date < start) throw new Error(round.id + ": the end date is before the race date.");
    result.push({round, race, date, start});
  }
  if (gaps.size !== missing.size) throw Error("Unknown missing race declaration.");
  return result;
}

export function orderClass(race, round, table, seasonClasses = []) {
  if (table.class != null) return table.class;
  if (race.classes?.length === 1) return race.classes[0].id;
  if (race.classes?.length > 1 || round.classes?.length > 1) throw new Error(round.id + ": missing class.");
  if (round.classes?.length) return round.classes[0];
  if (seasonClasses.length > 1) throw new Error(round.id + ": missing class.");
  return seasonClasses[0]?.id;
}

export function chessGames(source) {
  const games = [];
  for (const {race, round, date} of rounds(source)) {
    const refs = new Map(race.participants.map(p => [p.id, p.ref]));
    for (const order of currentTables(race).filter(t => t.kind === "finish")) {
      if (round.classes?.length && !round.classes.includes(orderClass(race, round, order))) continue;
      const white = order.entries.find(e => e["x-lab-side"] === "white");
      const black = order.entries.find(e => e["x-lab-side"] === "black");
      if (order.entries.length !== 2 || !white?.position || !black?.position ||
          !refs.get(white.participant) || !refs.get(black.participant)) throw new Error("Incomplete chess game: " + order.id);
      games.push({date, white: refs.get(white.participant), black: refs.get(black.participant),
        outcome: white.position === black.position ? "draw" : white.position < black.position ? "white" : "black"});
    }
  }
  return {games, source: source.season["x-lab-source"]};
}
