import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { benchmark } from "../lib/benchmark.js";
import { readDataset } from "../lib/dataset.js";

const example = new URL("../data/sample.orr.zip", import.meta.url);
const help = `Usage: npm run compare -- [season.orr.zip | season.orr.json race.orr.json ...] [--training class-wide|each-main]
                         [--revisions pins.json] [--league] [--qualifying] [--rated-only] [--output report.json] [--label "Dataset label"] [--data-version ID] [--details]

The default dataset is the public sample season. Results are aggregate by default. Use --details for local race-level analysis.`;

try {
  const {values, positionals} = parseArgs({
    allowPositionals: true,
    options: {revisions:{type:"string"}, training: {type: "string", default: "class-wide"}, output: {type: "string"},
      label: {type: "string"}, "data-version": {type: "string"}, summary: {type: "boolean"}, details: {type: "boolean"},
      league: {type: "boolean"}, qualifying: {type: "boolean"}, "rated-only": {type: "boolean"}, help: {type: "boolean", short: "h"}},
  });
  if (values.help) {
    console.log(help);
  } else {
    if (values.details && values.summary) throw Error("Choose --summary or --details.");
    if (values.league && !positionals.length) throw new Error("Pass an ORR season to run a league comparison.");
    if (values.league && (values.qualifying || values.training !== "class-wide")) {
      throw new Error("League comparisons use full finishing orders. Omit --qualifying and --training each-main with --league.");
    }
    const location = positionals.length ? positionals : example;
    const {qualifying, "rated-only": ratedOnly} = values;
    const selections = values.revisions ? JSON.parse(await readFile(values.revisions,"utf8")) : [];
    const dataset = await readDataset(location, {selections, ratedOnly, includeQualifying: qualifying});
    const report = benchmark(dataset, {
      qualifying, ratedOnly, league: values.league,
      training: values.training, details: !!values.details, label: values.label ?? (positionals.length ? "Local dataset" : "Sample season"),
      dataVersion: values["data-version"] ?? (positionals.length ? undefined : "sample-v1"),
    });
    const json = JSON.stringify(report, null, 2) + "\n";
    if (values.output) await writeFile(values.output, json, {mode: 0o600, flag:"wx"});
    else process.stdout.write(json);
    for (const model of report.models) {
      console.error(`${model.label} · log loss ${model.evaluation.logLoss} · accuracy ${model.evaluation.accuracy} · ${model.evaluation.pairs} comparisons`);
      if (model.fit?.nonconverged) console.error(`  ${model.fit.nonconverged} of ${model.fit.fits} fits stopped at the iteration limit.`);
      if (model.diverged) console.error(`  Ratings diverged for ${model.diverged} racers. Do not use this score as a baseline.`);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
