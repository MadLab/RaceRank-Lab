import {asLearned} from "./multi-day.js";
import {ratingPeriods} from "./periods.js";

function admittedRaces(races) {
  const admitted = new Set();
  const seen = new Map();
  for (const batch of Map.groupBy(asLearned(races), race => race.date).values()) {
    for (const race of batch) {
      const pool = seen.get(race.pool);
      if (!pool || race.field.filter(({id}) => pool.has(id)).length >= 2) admitted.add(race);
    }
    for (const race of batch) {
      if (!admitted.has(race)) continue;
      if (!seen.has(race.pool)) seen.set(race.pool, new Set());
      const pool = seen.get(race.pool);
      for (const {id} of race.field) pool.add(id);
    }
  }
  return admitted;
}

const yearOf = date => Number(date.slice(0, 4));

function calendarWindow(model, races, previousYears) {
  const periodsByPool = Map.groupBy(ratingPeriods(asLearned(races)), period => period.pool);
  return {
    ...model,
    create(settings) {
      let state = model.create(settings);
      let pool, year;
      function enterYear(date) {
        const nextYear = yearOf(date);
        if (year === nextYear) return;
        if (year !== undefined) {
          state = model.create(settings);
          for (const period of periodsByPool.get(pool) ?? []) {
            const periodYear = yearOf(period.date);
            if (periodYear >= nextYear) break;
            if (periodYear >= nextYear - previousYears) {
              state.observePeriod(period.races, period.date, {continueAttendance: period.continueAttendance});
            }
          }
        }
        year = nextYear;
      }
      return {
        ...state,
        snapshot(field, date) {
          enterYear(date);
          return state.snapshot(field, date);
        },
        rating(id, date) {
          return state.rating(id, date);
        },
        observePeriod(fields, date, options) {
          pool = fields[0].pool;
          enterYear(date);
          state.observePeriod(fields, date, options);
        },
      };
    },
  };
}

export function replayHistory(model, races, history) {
  if (history === undefined) return model;
  if (!history || typeof history !== "object" || Array.isArray(history)) throw Error("Invalid RaceRank replay history.");
  const keys = Object.keys(history);
  if (!keys.length) return model;
  const {minimum, connected, previousYears} = history;
  if (keys.length !== 1 || !(Number.isSafeInteger(minimum) && minimum >= 2 ||
      connected === true || Number.isSafeInteger(previousYears) && previousYears >= 1)) {
    throw Error("Choose one RaceRank replay history policy.");
  }
  if (previousYears) return calendarWindow(model, races, previousYears);

  const admitted = connected && admittedRaces(races);
  return {
    ...model,
    create(settings) {
      const state = model.create(settings);
      return {
        ...state,
        observePeriod(fields, date, options) {
          const selected = fields.filter(race => admitted ? admitted.has(race) : race.field.length >= minimum);
          if (selected.length) state.observePeriod(selected, date, options);
        },
      };
    },
  };
}
