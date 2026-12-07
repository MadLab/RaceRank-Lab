import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { benchmark } from "../lib/benchmark.js";
import { readDataset } from "../lib/dataset.js";

const example = new URL("../data/sample.json", import.meta.url);
const help = `Usage: npm run compare -- [dataset.json] [--training class-wide|each-main]
                         [--output report.json] [--label "Dataset label"] [--data-version ID] [--summary]

The default dataset is the public sample season. Use --summary for aggregate output.`;

try {
  const {values, positionals} = parseArgs({
    allowPositionals: true,
    options: {training: {type: "string", default: "class-wide"}, output: {type: "string"},
      label: {type: "string"}, "data-version": {type: "string"}, summary: {type: "boolean"}, help: {type: "boolean", short: "h"}},
  });
  if (values.help) {
    console.log(help);
  } else {
    if (positionals.length > 1) throw new Error("Pass one dataset per run.");
    const location = positionals[0] ?? example;
    const dataset = await readDataset(location);
    const report = benchmark(dataset, {
      training: values.training, details: !values.summary, label: values.label ?? (positionals.length ? "Local dataset" : "Sample season"),
      dataVersion: values["data-version"] ?? (positionals.length ? undefined : "sample-v1"),
    });
    const json = JSON.stringify(report, null, 2) + "\n";
    if (values.output) await writeFile(values.output, json, {mode: 0o600});
    else process.stdout.write(json);
    for (const model of report.models) {
      console.error(`${model.label} · log loss ${model.evaluation.logLoss} · accuracy ${model.evaluation.accuracy} · ${model.evaluation.pairs} comparisons`);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
