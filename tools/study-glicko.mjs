import {writeFile} from "node:fs/promises";
import {parseArgs} from "node:util";
import {readDataset} from "../lib/dataset.js";
import {studyGlicko} from "../lib/glicko-study.js";

try {
  const {values, positionals} = parseArgs({allowPositionals: true, options: {
    output: {type: "string"}, label: {type: "string", default: "Local dataset"}, "rated-only": {type: "boolean"},
    qualifying: {type: "boolean"},
    help: {type: "boolean", short: "h"},
  }});
  if (values.help) {
    console.log("Usage: npm run study:glicko -- DATASET.orr.zip [--rated-only] [--qualifying] [--label NAME] [--output REPORT.json]");
  } else {
    if (!positionals.length) throw new Error("Pass one ORR season per run.");
    const ratedOnly = values["rated-only"] ?? false;
    const qualifying = values.qualifying ?? false;
    const dataset = await readDataset(positionals, {ratedOnly, includeQualifying: qualifying});
    const result = studyGlicko(dataset, values.label, {ratedOnly, qualifying});
    const json = JSON.stringify(result, null, 2) + "\n";
    if (values.output) await writeFile(values.output, json, {mode: 0o600, flag:"wx"});
    else process.stdout.write(json);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
