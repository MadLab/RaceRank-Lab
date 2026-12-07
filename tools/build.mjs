import {copyFile, mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

const root = new URL("../", import.meta.url);
const site = new URL("_site/", root);
const reports = new URL("reports/", site);
await mkdir(reports, {recursive: true});
for (const file of ["index.html", "lab.css", "results-template.csv"]) {
  await copyFile(new URL(`web/${file}`, root), new URL(file, site));
}
await writeFile(new URL(".nojekyll", site), "");
await build({
  entryPoints: ["lab.js", "league-worker.js"].map(file => fileURLToPath(new URL(`web/${file}`, root))),
  outdir: fileURLToPath(site), bundle: true, format: "esm", target: "es2022", legalComments: "linked",
});
const examples = ["f1-recent", "f1-full", "rowing-worlds"];
await mkdir(new URL("examples/", site), {recursive: true});
for (const name of examples) {
  await copyFile(new URL(`data/examples/${name}.json`, root), new URL(`examples/${name}.json`, site));
}

const names = ["f1", "rowing"];
for (const name of names) {
  const input = new URL(`reports/${name}.json`, root);
  const summary = JSON.parse(await readFile(input, "utf8"));
  if (summary.races !== undefined || summary.dataset.sha256 !== undefined) {
    throw new Error(`${name} must use aggregate-only output.`);
  }
  await copyFile(input, new URL(`${name}.json`, reports));
}
for (const path of ["reports/sample.json", "reports/sample-split.json", "reports/archive-summary.json",
  "reports/model-comparison.txt", "datasets/synthetic-archive-v1.json.gz", "guide.txt", "league.js"]) {
  await rm(new URL(path, site), {force: true});
}

// Refresh cached assets and reports together when their contents change.
const inputs = ["lab.css", "lab.js", "league-worker.js", ...names.map(name => `reports/${name}.json`),
  ...examples.map(name => `examples/${name}.json`)];
const hash = createHash("sha256");
for (const bytes of await Promise.all(inputs.map(path => readFile(new URL(path, site))))) hash.update(bytes);
const revision = hash.digest("hex").slice(0, 16);
const index = new URL("index.html", site);
await writeFile(index, (await readFile(index, "utf8")).replaceAll("__BUILD_REVISION__", revision));

console.log("Built the browser runner, real race examples, and published studies.");
