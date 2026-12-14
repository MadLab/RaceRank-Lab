import {readFile,writeFile} from "node:fs/promises";
import {parseArgs} from "node:util";
import {readCollection} from "../lib/dataset.js";
import {rankSeason} from "../lib/rank-season.js";

try {
  const {positionals, values} = parseArgs({allowPositionals:true, options:{revisions:{type:"string"},output:{type:"string"}}});
  if (!positionals.length) throw new Error("Usage: npm run rank -- season.orr.zip [--revisions pins.json] --output ranked.season.orr.json");
  const pins = values.revisions ? JSON.parse(await readFile(values.revisions,"utf8")) : [];
  const season = rankSeason(await readCollection(positionals,pins));
  const json = JSON.stringify(season, null, 2) + "\n";
  if (values.output) await writeFile(values.output, json, {flag:"wx", mode:0o600});
  else process.stdout.write(json);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
