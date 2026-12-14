import {read as readRecord, readSeason} from "open-race-record";

const decoder = new TextDecoder("utf-8", {fatal: true});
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
      const {season, races} = await readSeason(bytes);
      return {season, races};
    } else add(name, bytes);
  }
  function read(path) {
    try { return JSON.parse(decoder.decode(files.get(path))); }
    catch { throw new Error(path + ": expected an ORR JSON document."); }
  }
  let paths = [...files.keys()];
  const listed = new Map();
  if (files.has("collection.orr.json")) {
    const manifest = read("collection.orr.json");
    if (manifest.orr !== "0.4" || manifest.kind !== "collection" || !Array.isArray(manifest.files)) throw new Error("Invalid ORR collection.");
    paths = [];
    for (const item of manifest.files) {
      if (!["season", "race"].includes(item.kind)) continue;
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
    const id = doc?.kind === "season" ? doc.series?.id + "/" + doc.season?.id : doc?.event?.id;
    if (item && (item.kind !== (doc?.kind ?? "race") || (item.id && item.id !== id))) {
      throw new Error("Collection entry does not match " + path);
    }
    return doc;
  });
  if (docs.some(d => d?.orr !== "0.4" || !["season", "race"].includes(d.kind ?? "race"))) {
    throw new Error("Choose ORR 0.4 season and race files.");
  }
  const seasons = docs.filter(d => d.kind === "season");
  if (seasons.length !== 1) throw new Error("Include exactly one ORR season and its race files.");
  return {season: seasons[0], races: docs.filter(d => d.kind !== "season")};
}

export function rounds({season, races}) {
  if (season?.kind !== "season" || season.orr !== "0.4" || !Array.isArray(season.rounds)) {
    throw new Error("Expected an ORR 0.4 season with rounds.");
  }
  if (!season.series?.id || !season.season?.id) throw new Error("The ORR season needs series and season IDs.");
  const byId = new Map();
  for (const race of races) {
    const id = race.event?.id;
    if (!id || byId.has(id)) throw new Error("Missing or duplicate event ID: " + id);
    byId.set(id, race);
  }
  const result = [];
  const seen = new Set();
  for (const round of season.rounds) {
    if (!round.id || seen.has(round.id)) throw new Error("Missing or duplicate round ID: " + round.id);
    seen.add(round.id);
    if (["cancelled", "planned", "moved"].includes(round.status)) continue;
    const race = byId.get(round.event);
    if (!race) throw new Error("Missing or repeated race for round " + round.id + ": " + round.event);
    byId.delete(round.event);
    const date = race.event.date ?? round.date;
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date) throw new Error(round.id + ": supply a valid YYYY-MM-DD race date.");
    result.push({round, race, date});
  }
  return result;
}

export function chessGames(source) {
  const games = [];
  for (const {race, date} of rounds(source)) {
    const refs = new Map(race.participants.map(p => [p.id, p.ref]));
    for (const order of race.classifications.filter(t => t.kind === "finish")) {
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
