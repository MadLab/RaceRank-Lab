import {parseDataset} from "../lib/race-data.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { generateArchive } from "../lib/synthetic-archive.js";

test("the archive seed reproduces the same race histories", () => {
  const first = generateArchive({days: 40, seed: 12});
  assert.deepEqual(generateArchive({days: 40, seed: 12}), first);
  assert.notDeepEqual(generateArchive({days: 40, seed: 13}).races, first.races);
});

test("the default archive has unique entries and valid mains with recurring racers", () => {
  const archive = generateArchive();
  const {races} = parseDataset(archive, {includeQualifying: true});
  assert.equal(new Set(races.map(r => r.day)).size, archive.season["x-lab-synthetic"].days);
  assert.equal(new Set(races.map(r => r.id)).size, races.length);
  const ids = races.flatMap(r => r.field.map(row => row.id));
  assert.ok(new Set(ids).size < ids.length / 4);
  let split = 0;
  for (const race of races) {
    const finishers = new Set(race.field.map(row => row.id));
    assert.equal(finishers.size, race.field.length);
    assert.deepEqual(new Set(race.qualifying.map(([id]) => id)), finishers);
    const mains = Map.groupBy(race.field, row => row.main);
    if (mains.size > 1) {
      assert.ok(!mains.has(null));
      assert.ok([...mains.values()].every(main => main.length >= 2));
      split++;
    }
  }
  assert.ok(split > 0);
});
