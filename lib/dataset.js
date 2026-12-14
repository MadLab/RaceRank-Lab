import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {basename} from "node:path";
import {openCollection,selectInputs} from "./orr.js";
import {parseDataset} from "./race-data.js";

export {trainingFields} from "./race-data.js";

export async function readCollection(paths,selections=[]) {
  const inputs = await Promise.all([paths].flat().map(async path => ({
    name: basename(path instanceof URL ? path.pathname : path), bytes: await readFile(path),
  })));
  return selectInputs(await openCollection(inputs),selections);
}

export async function readDataset(paths, options) {
  const source = await readCollection(paths, options?.selections);
  const sha256 = createHash("sha256").update(JSON.stringify(source)).digest("hex");
  return {...parseDataset(source, options), sha256};
}
