import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { readDataset } from "../lib/dataset.js";
import { studyRules } from "../lib/rule-study.js";

try {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {
    output: {type: "string"}, label: {type: "string", default: "Local dataset"},
    help: {type: "boolean", short: "h"},
  }});
  if (values.help) {
    console.log("Usage: npm run study:rules -- DATASET.orr.zip [--label NAME] [--output REPORT.json]");
  } else {
    if (!positionals.length) throw new Error("Pass one ORR season per run.");
    const result = studyRules(await readDataset(positionals), values.label);
    const json = JSON.stringify(result, null, 2) + "\n";
    if (values.output) await writeFile(values.output, json, {mode: 0o600, flag:"wx"});
    else process.stdout.write(json);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
