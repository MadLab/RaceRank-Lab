import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { archiveDefaults, generateArchive } from "../lib/synthetic-archive.js";

try {
  const {values} = parseArgs({options: {
    days: {type: "string", default: String(archiveDefaults.days)},
    seed: {type: "string", default: String(archiveDefaults.seed)},
    output: {type: "string"},
    help: {type: "boolean", short: "h"},
  }});
  if (values.help) {
    console.log(`Usage: npm run synthetic -- [--days ${archiveDefaults.days}] [--seed ${archiveDefaults.seed}] [--output dataset.json]`);
  } else {
    const archive = generateArchive({days: Number(values.days), seed: Number(values.seed)});
    const json = JSON.stringify(archive) + "\n";
    if (values.output) await writeFile(values.output, json);
    else process.stdout.write(json);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
