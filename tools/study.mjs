import {readFile,writeFile} from "node:fs/promises";
import {parseArgs,isDeepStrictEqual} from "node:util";
import {readDataset} from "../lib/dataset.js";
import {inputOptions,runStudy} from "../lib/studies.js";

export async function run(args) {
  const {positionals:[path,...files],values}=parseArgs({args,allowPositionals:true,options:{
    replay:{type:"boolean"},output:{type:"string"},revisions:{type:"string"},"expect-sha256":{type:"string"}}});
  if (!path || !files.length) throw Error("Usage: npm run study -- [--replay] recipe-or-report.json season.orr.zip [--revisions pins.json] [--expect-sha256 HASH] [--output new.json]");
  const load=async p=>JSON.parse(await readFile(p,"utf8"));
  const input=await load(path);
  if (values.replay && (input.schemaVersion!==1 || !input.dataset?.sha256 || values.revisions || values["expect-sha256"])) {
    throw Error("Replay requires a saved report with its own input pins");
  }
  const recipe=values.replay ? input.recipe : input;
  const selections=values.replay ? input.dataset.inputs?.revisions ?? [] : values.revisions ? await load(values.revisions) : [];
  const dataset=await readDataset(files,{...inputOptions(recipe),selections});
  const expected=values.replay ? input.dataset.sha256 : values["expect-sha256"];
  if (expected!==undefined && dataset.sha256!==expected) throw Error("Study input fingerprint changed");
  const json=JSON.stringify(runStudy(dataset,recipe),null,2)+"\n";
  if (values.replay && !isDeepStrictEqual(input,JSON.parse(json))) throw Error("Study replay differs from saved report");
  if (values.output) {
    await writeFile(values.output,json,{flag:"wx",mode:0o600});
    return "";
  }
  return values.replay ? "Verified saved study "+recipe.id+"\n" : json;
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  try { process.stdout.write(await run(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
