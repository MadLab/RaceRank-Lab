import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

// Upstream ships a TypeScript entry point. Compile once for both Node and the browser.
const entry = new URL(import.meta.resolve("bradley-terry"));
const license = await readFile(new URL("../LICENSE", entry), "utf8");
await build({
  entryPoints: [fileURLToPath(entry)],
  outfile: fileURLToPath(new URL("../lib/generated/bradley-terry.mjs", import.meta.url)),
  bundle: true,
  format: "esm",
  platform: "neutral",
  banner: {js: `/*!\n${license.trim()}\n*/`},
});
