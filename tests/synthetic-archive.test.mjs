import assert from "node:assert/strict";
import { test } from "node:test";
import { generateArchive } from "../lib/synthetic-archive.js";

test("the archive seed reproduces the same race histories", () => {
  const first = generateArchive({days: 40, seed: 12});
  assert.deepEqual(generateArchive({days: 40, seed: 12}), first);
  assert.notDeepEqual(generateArchive({days: 40, seed: 13}).events, first.events);
});

test("the default archive has unique entries and valid mains with recurring racers", () => {
  const {events, synthetic} = generateArchive();
  const days = new Set(), fields = new Set(), racers = new Set();
  let splitFields = 0, entries = 0;
  for (const event of events) {
    days.add(event.day);
    for (const field of event.fields) {
      assert.ok(!fields.has(field.field_id));
      fields.add(field.field_id);
      const finishers = new Set(field.finish.map(row => row.racer_id));
      assert.equal(finishers.size, field.finish.length);
      assert.deepEqual(new Set(field.qualifying.map(row => row.racer_id)), finishers);
      for (const id of finishers) {
        assert.ok(id.startsWith(`${field.pool_id}-`));
        racers.add(id);
      }
      const mains = Map.groupBy(field.finish, row => row.main_id);
      if (mains.size > 1) {
        assert.ok(!mains.has(undefined));
        assert.ok([...mains.values()].every(main => main.length >= 2));
        splitFields++;
      }
      entries += finishers.size;
    }
  }
  assert.equal(days.size, synthetic.days);
  assert.ok(fields.size > days.size && racers.size < entries / 4 && splitFields > 0);
});
