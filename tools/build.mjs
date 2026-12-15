import {copyFile, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
import {exampleBundlePath, exampleReportFiles} from "../lib/example-reports.js";
import {checkExample} from "./check-example.mjs";

const root = new URL("../", import.meta.url);
const site = new URL("_site/", root);
const reports = new URL("reports/", site);
await mkdir(reports, {recursive: true});
for (const file of ["index.html", "lab.css"]) {
  await copyFile(new URL(`web/${file}`, root), new URL(file, site));
}
await writeFile(new URL(".nojekyll", site), "");
await copyFile(new URL("data/examples/kart-league.orr.zip", root), new URL("kart-league.orr.zip", site));
await copyFile(new URL("data/sample.orr.zip", root), new URL("sample.orr.zip", site));
await copyFile(new URL(import.meta.resolve("csv-to-orr/element")), new URL("csv-to-orr.js", site));
const scripts = ["lab.js", "league-worker.js", "kickscore-worker.js"];
await build({
  entryPoints: scripts.map(file => fileURLToPath(new URL(`web/${file}`, root))),
  outdir: fileURLToPath(site), bundle: true, format: "esm", target: "es2022", legalComments: "linked",
});
const kickscorePackage = new URL("node_modules/@madlab/kickscore-js/", root);
const kickscoreNotices = await Promise.all(["LICENSE", "LICENSES/kickscore.txt", "LICENSES/fdlibm.txt"]
  .map(file => readFile(new URL(file, kickscorePackage), "utf8")));
const kickscoreWorker = new URL("kickscore-worker.js", site);
await writeFile(kickscoreWorker, `/*! KickScore license notices\n${kickscoreNotices.join("\n")}*/\n${await readFile(kickscoreWorker, "utf8")}`);
const names = [...new Set(["rc", "f1", ...Object.values(exampleReportFiles)])];
const summaries = new Map();
for (const name of names) {
  const input = new URL(`reports/${name}.json`, root);
  const summary = JSON.parse(await readFile(input, "utf8"));
  if (summary.races !== undefined || summary.dataset.sha256 !== undefined) {
    throw new Error(`${name} must use aggregate-only output.`);
  }
  if (Object.values(exampleReportFiles).includes(name)) checkExample(summary);
  summaries.set(name, summary);
  await copyFile(input, new URL(`${name}.json`, reports));
}
const examples = Object.fromEntries(Object.entries(exampleReportFiles).map(([name, file]) => [name, summaries.get(file)]));
await writeFile(new URL(exampleBundlePath, site), JSON.stringify(examples));
for (const path of ["results-template.csv", "reports/sample.json", "reports/sample-split.json", "reports/archive-summary.json", "reports/f1-recent.json",
  "reports/model-comparison.txt", "datasets/synthetic-archive-v1.json.gz", "guide.txt", "league.js",
  "examples/f1-recent.json", "examples/f1-full.json", "examples/rowing-worlds.json"]) {
  await rm(new URL(path, site), {force: true});
}

// Refresh cached assets and reports together when their contents change.
const inputs = ["lab.css", "csv-to-orr.js", ...scripts, "kart-league.orr.zip", "sample.orr.zip", exampleBundlePath, ...names.map(name => `reports/${name}.json`)];
const hash = createHash("sha256");
for (const bytes of await Promise.all(inputs.map(path => readFile(new URL(path, site))))) hash.update(bytes);
const revision = hash.digest("hex").slice(0, 16);
const index = new URL("index.html", site);
await writeFile(index, (await readFile(index, "utf8")).replaceAll("__BUILD_REVISION__", revision));

console.log("Built the benchmark reports and browser runner.");
