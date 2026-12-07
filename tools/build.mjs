import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { benchmark } from "../lib/benchmark.js";
import { readDataset } from "../lib/dataset.js";

const root = new URL("../", import.meta.url);
const site = new URL("_site/", root), reports = new URL("reports/", site);
await mkdir(reports, {recursive: true});
await cp(new URL("web/", root), site, {recursive: true});
await writeFile(new URL(".nojekyll", site), "");
await copyFile(new URL("README.md", root), new URL("guide.txt", site));
await copyFile(new URL("reports/01-model-comparison.md", root), new URL("model-comparison.txt", reports));

const dataset = await readDataset(new URL("data/sample.json", root));
for (const [name, training] of [["sample", "class-wide"], ["sample-split", "each-main"]]) {
  const report = benchmark(dataset, {training, label: "Sample season", dataVersion: "sample-v1"});
  await writeFile(new URL(name + ".json", reports), JSON.stringify(report) + "\n");
}

const aggregate = new URL("reports/archive-summary.json", root);
const summary = JSON.parse(await readFile(aggregate, "utf8"));
if (summary.races !== undefined || summary.dataset.sha256 !== undefined) {
  throw new Error("The public archive report must use aggregate-only output.");
}
await copyFile(aggregate, new URL("archive-summary.json", reports));
console.log("Built the Lab with the public sample reports and aggregate archive results.");
