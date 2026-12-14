import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {basename} from "node:path";
import {openCollection} from "./orr.js";
import {parseDataset} from "./race-data.js";

export {trainingFields} from "./race-data.js";

export async function readCollection(paths) {
  const inputs = await Promise.all([paths].flat().map(async path => ({
    name: basename(path instanceof URL ? path.pathname : path), bytes: await readFile(path),
  })));
  return openCollection(inputs);
}

export async function readDataset(paths, options) {
  const source = await readCollection(paths);
  const sha256 = createHash("sha256").update(JSON.stringify(source)).digest("hex");
  return {...parseDataset(source, options), sha256};
}
