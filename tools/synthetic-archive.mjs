import {packSeason} from "../lib/write-orr.js";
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
    console.log(`Usage: npm run synthetic -- [--days ${archiveDefaults.days}] [--seed ${archiveDefaults.seed}] [--output dataset.orr.zip]`);
  } else {
    const archive = generateArchive({days: Number(values.days), seed: Number(values.seed)});
    const bytes = await packSeason(archive);
    if (values.output) await writeFile(values.output, bytes);
    else process.stdout.write(bytes);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
