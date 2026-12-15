import {readFile, writeFile} from "node:fs/promises";
import {isDeepStrictEqual, parseArgs} from "node:util";
import {fingerprint} from "open-race-record";
import metadata from "@madlab/racerank/package.json" with {type: "json"};
import {readCollection} from "../lib/dataset.js";
import {compareInterpretations} from "../lib/research.js";
import {rankingVariant, ratingProfile} from "../lib/racerank.js";
import {studyCases} from "../lib/studies.js";

function keys(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected a settings object");
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw Error("Unknown study setting: " + key);
}

const label = value => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value);

function validate(recipe) {
  keys(recipe, ["version", "id", "question", "cases", "ratedOnly", "evaluateFrom", "blockDays", "inactiveDays", "strengthThreshold"]);
  const {version, id, question, cases, ratedOnly} = recipe;
  if (!Array.isArray(cases)) throw Error("Supply a baseline and alternatives");
  // Reuse the rule study's RaceRank option checks. Interpretations train on
  // the supplied fields, with no implicit main splitting or age anchor.
  studyCases({version, id, question, ratedOnly, baseline: cases[0]?.id, cases: cases.map(row => {
    keys(row, ["id", "source", "settings", "pools", "evaluationPools"]);
    if (row.source !== undefined && !label(row.source)) throw Error("Expected a source label");
    if (row.settings?.training !== undefined || row.settings?.rating?.age_half_life_years != null) {
      throw Error("Interpretation studies require class-wide orders without age weighting");
    }
    return {id: row.id, settings: row.settings};
  })});
}

// Only explicit CLI arguments can point to files. A recipe or replay report
// names its collections by label so it can travel independently of the data.
async function collections(recipe, files, extra = []) {
  const paths = new Map([["target", files]]);
  const expected = new Set(recipe.cases.map(row => row.source ?? "target"));
  for (const pair of extra) {
    const split = pair.indexOf("=");
    const name = pair.slice(0, split);
    if (split <= 0 || split === pair.length - 1 || name === "target" || !expected.has(name)) {
      throw Error("Use --source label=file with a training source named in the recipe");
    }
    if (!paths.has(name)) paths.set(name, []);
    paths.get(name).push(pair.slice(split + 1));
  }
  for (const name of expected) if (!paths.has(name)) throw Error("Missing --source " + name + "=file");
  const sources = new Map(), pins = new Map();
  for (const [name, pathsForSource] of paths) {
    const source = await readCollection(pathsForSource);
    sources.set(name, source);
    pins.set(name, await fingerprint(source));
  }
  return {sources, inputs: Object.fromEntries(pins)};
}

export async function run(args) {
  const {positionals: [path, ...files], values} = parseArgs({args, allowPositionals: true, options: {
    source: {type: "string", multiple: true}, output: {type: "string"}, replay: {type: "boolean"},
  }});
  if (!path || !files.length || (values.replay && values.output)) {
    throw Error("Usage: npm run study:interpretations -- [--replay] recipe-or-report.json target.orr.zip [--source label=file] [--output new.json]");
  }
  const input = JSON.parse(await readFile(path, "utf8"));
  const recipe = values.replay ? input.recipe : input;
  validate(recipe);
  const model = {id: "racerank", version: metadata.version};
  const profiles = Object.fromEntries(recipe.cases.map(c => [c.id, ratingProfile(c.settings)]));
  const settingsSha256 = await fingerprint({model, recipe, profiles});
  if (values.replay && input.settingsSha256 !== settingsSha256) throw Error("Study settings or model version changed");
  const {sources, inputs} = await collections(recipe, files, values.source);
  if (values.replay && !isDeepStrictEqual(inputs, input.inputs)) throw Error("Study input fingerprint changed");

  const {evaluateFrom, blockDays, inactiveDays, ratedOnly = false} = recipe;
  const cases = recipe.cases.map(({id, source = "target", settings = {}, pools, evaluationPools}) => ({
    id, source: sources.get(source), model: {create: rankingVariant}, params: settings, evaluationPools,
    options: {pools, ratedOnly, includeSpeed: settings.speedWeight > 0, includeQualifying: settings.qualifyingWeight > 0},
  }));
  const comparison = compareInterpretations({
    target: {source: sources.get("target"), options: {ratedOnly}}, cases, evaluateFrom, blockDays, inactiveDays,
    strengthThreshold: recipe.strengthThreshold,
  });
  for (const [index, row] of comparison.cases.entries()) {
    for (const kind of ["speed", "qualifying"]) {
      if (cases[index].params[kind + "Weight"] > 0 && !row.training[kind]) throw Error("No usable prior " + kind + " orders");
    }
  }
  const json = JSON.stringify({schemaVersion: 1, recipe, model, profiles, settingsSha256, inputs, ...comparison}, null, 2) + "\n";
  if (values.replay) {
    if (!isDeepStrictEqual(input, JSON.parse(json))) throw Error("Study replay differs from saved report");
    return "Verified saved study " + recipe.id + "\n";
  }
  if (!values.output) return json;
  await writeFile(values.output, json, {flag: "wx", mode: 0o600});
  return "";
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  try { process.stdout.write(await run(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
