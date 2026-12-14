import {buildSeason} from "./write-orr.js";
import { readFileSync } from "node:fs";

const profile = JSON.parse(readFileSync(new URL("../data/synthetic-profile.json", import.meta.url), "utf8"));
export const archiveDefaults = {days: 2500, seed: 390827};

// Mulberry32 keeps the generated fixture reproducible across runs.
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

function draw(items, weight, random) {
  let position = random() * items.reduce((total, item) => total + weight(item), 0);
  for (const item of items) {
    position -= weight(item);
    if (position < 0) return item;
  }
  return items.at(-1);
}

export function generateArchive({days = archiveDefaults.days, seed = archiveDefaults.seed} = {}) {
  if (!Number.isInteger(days) || days < 5 || days > 20000) throw new Error("Use 5 to 20,000 race days.");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("Use a 32-bit unsigned seed.");

  const random = seededRandom(seed);
  const integer = ([min, max]) => min + Math.floor(random() * (max - min + 1));
  const sample = buckets => draw(buckets, bucket => bucket.weight, random);
  const noise = () => random() + random() + random() + random() - 2;
  const pools = Array.from({length: 24}, (_, index) => ({
    id: `pool-${index + 1}`, weight: 1 / (index + 3) ** 0.75, round: 0, serial: 0, roster: [],
  }));

  function createRacer(pool) {
    const racer = {id: `${pool.id}-r${++pool.serial}`, pace: noise() * 1.4,
      attendance: 0.15 + random(), improvement: noise() * 0.9, starts: 0, lastRound: pool.round};
    pool.roster.push(racer);
    return racer;
  }

  function simulateField(pool, size, split, sequence) {
    pool.round++;
    pool.roster = pool.roster.filter(racer => pool.round - racer.lastRound < 40);
    const available = [...pool.roster];
    const entrants = Array.from({length: size}, () => {
      const returning = available.length && random() >= profile.newcomerPercent / 100;
      const racer = returning
        ? draw(available, contender => contender.attendance / (1 + (pool.round - contender.lastRound) / 4), random)
        : createRacer(pool);
      if (returning) available.splice(available.indexOf(racer), 1);
      racer.starts++;
      racer.lastRound = pool.round;
      const form = racer.pace + racer.improvement * (1 - 1 / (1 + racer.starts / 8)) + noise() * 0.35;
      return {id: racer.id, form, qualifier: form + noise() * 0.75};
    }).sort((a, b) => b.qualifier - a.qualifier);

    const mainCount = split && size >= 4 ? Math.max(2, Math.ceil(size / 12)) : 1;
    const mains = Array.from({length: mainCount}, (_, index) =>
      entrants.slice(Math.ceil(index * size / mainCount), Math.ceil((index + 1) * size / mainCount)));
    const finish = mains.flatMap((main, index) => main
      .map(entrant => ({id: entrant.id, score: entrant.form + noise(), main: index + 1}))
      .sort((a, b) => b.score - a.score));
    let place = 0;

    return {
      field_id: `field-${sequence}`,
      pool_id: pool.id,
      finish: finish.map(({id, main}, index) => {
        if (index === 0 || finish[index - 1].main !== main || random() >= 0.0005) place = index + 1;
        return {racer_id: id, place, ...(mainCount > 1 ? {main_id: main} : {})};
      }),
      qualifying: entrants.map(({id}, index) => ({racer_id: id, place: index + 1})),
    };
  }

  const events = [];
  let day = 0, sequence = 0;
  for (let index = 0; index < days; index++) {
    if (index > 0) day += integer(sample(profile.dayGaps).range);
    const regular = [], practice = [];
    const poolChoices = [...pools];
    const fieldCount = integer(sample(profile.fieldsPerDay).range);
    for (let fieldIndex = 0; fieldIndex < fieldCount; fieldIndex++) {
      const pool = draw(poolChoices, candidate => candidate.weight, random);
      poolChoices.splice(poolChoices.indexOf(pool), 1);
      const bucket = sample(profile.fieldSizes);
      const field = simulateField(pool, integer(bucket.range), random() < bucket.splitPercent / 100, ++sequence);
      (random() < bucket.practicePercent / 100 ? practice : regular).push(field);
    }
    if (regular.length) events.push({day, fields: regular});
    if (practice.length) events.push({day, practice: true, fields: practice});
  }

  return buildSeason(events, "Synthetic archive", {"x-lab-synthetic": {profile: profile.version, days, seed}});
}
