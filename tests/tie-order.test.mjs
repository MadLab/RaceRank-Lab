import test from "node:test";
import assert from "node:assert/strict";
import {benchmark} from "../lib/benchmark.js";
import {readCollection} from "../lib/dataset.js";
import {parseDataset} from "../lib/race-data.js";

test("the order of rows in a file does not change any model", async () => {
  const source = await readCollection(new URL("../data/sample.orr.zip", import.meta.url));
  const reversed = structuredClone(source);
  for (const race of reversed.races) for (const table of race.classifications) table.entries.reverse();
  const [a, b] = [source, reversed].map(input => parseDataset(input));
  assert.ok(a.races.some(r => new Set(r.field.map(row => row.place)).size < r.field.length), "The sample has ties.");
  assert.deepEqual(a.races.map(r => r.field), b.races.map(r => r.field));
  assert.deepEqual(benchmark(a).models, benchmark(b).models);
});
