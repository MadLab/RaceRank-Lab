import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseDataset } from "./race-data.js";

export { trainingFields } from "./race-data.js";

export async function readDataset(path, options) {
  const bytes = await readFile(path);
  return {...parseDataset(JSON.parse(bytes), options), sha256: createHash("sha256").update(bytes).digest("hex")};
}
