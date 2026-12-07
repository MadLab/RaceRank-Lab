import { readDataset } from "../lib/dataset.js";

const fieldSizes = [[2, 4], [5, 8], [9, 12], [13, 20], [21, 30], [31, 45], [46, 90]];
const fieldsPerDay = [[1, 1], [2, 2], [3, 3], [4, 4], [5, 8]];
const dayGaps = [[1, 1], [2, 3], [4, 7], [8, 14], [15, 35], [36, 120]];
const inRange = (value, [min, max]) => value >= min && value <= max;
const percent = (count, total, step = 1) => Math.round(count / total * 100 / step) * step;

function summarize(samples, ranges, describe = () => ({})) {
  const groups = ranges.map(range => samples.filter(sample => inRange(sample.value, range)));
  if (groups.some(group => group.length < 25) || groups.flat().length !== samples.length) {
    throw new Error("Every observation must fall in one range with at least 25 examples. Adjust the ranges for this archive.");
  }
  return groups.map((group, index) => ({range: ranges[index], weight: percent(group.length, samples.length), ...describe(group)}));
}

if (process.argv.length !== 3) throw new Error("Usage: node tools/profile-archive.mjs PATH_TO_PRIVATE_DATASET");
const {races} = await readDataset(process.argv[2]);
const days = new Map(), seen = new Map();
let newcomers = 0, entries = 0;
for (const {day, pool, field} of races) {
  days.set(day, (days.get(day) ?? 0) + 1);
  if (!seen.has(pool)) seen.set(pool, new Set());
  const racers = seen.get(pool);
  for (const {id} of field) {
    if (!racers.has(id)) newcomers++;
    racers.add(id);
    entries++;
  }
}

const dates = [...days.keys()];
const profile = {
  version: "race-profile-v1",
  fieldsPerDay: summarize([...days.values()].map(value => ({value: Math.min(value, 8)})), fieldsPerDay),
  dayGaps: summarize(dates.slice(1).map((day, index) => ({value: Math.min(day - dates[index], 120)})), dayGaps),
  fieldSizes: summarize(races.map(race => ({value: Math.min(race.field.length, 90), race})), fieldSizes, group => {
    const split = group.filter(({race}) => {
      const mains = new Set(race.field.map(row => row.main));
      return mains.size >= 2 && !mains.has(null);
    });
    return {
      practicePercent: percent(group.filter(({race}) => race.practice).length, group.length, 5),
      splitPercent: percent(split.length, group.length, 5),
    };
  }),
  newcomerPercent: percent(newcomers, entries),
};
process.stdout.write(JSON.stringify(profile, null, 2) + "\n");
