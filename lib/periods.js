import {trainingFields} from "./race-data.js";
import {requiresHeatSupport} from "./heat-inputs.js";

// Keep the ORR calendar order of rounds within a day. A shared pool does
// not merge finish orders, and two meetings on a date are independent.
export function ratingPeriods(races) {
  const periods = [];
  for (let i = 0; i < races.length;) {
    const first = races[i++];
    const fields = [first];
    while (first.round != null && i < races.length && races[i].round === first.round &&
        races[i].event === first.event && races[i].date === first.date) fields.push(races[i++]);
    const attendance = new Map();
    for (const [, step] of [...Map.groupBy(fields, r => r.period ?? 1)].sort(([a], [b]) => a - b)) {
      step.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
      for (const [pool, group] of Map.groupBy(step, r => r.pool)) {
        const mode = group[0].attendance ?? "period";
        if (group.some(r => (r.attendance ?? "period") !== mode) ||
            (attendance.has(pool) && attendance.get(pool) !== mode)) {
          throw Error("One attendance policy is required per round and pool.");
        }
        periods.push({pool, date: first.date, races: group,
          continueAttendance: mode === "round" && attendance.has(pool)});
        attendance.set(pool, mode);
      }
    }
  }
  return periods;
}

export function observePeriod(state, {races, date, continueAttendance}, training = "class-wide") {
  if (races.some(requiresHeatSupport)) {
    if (training !== "class-wide") throw Error("Keep selected heat inputs with their original fields.");
    if (state.supportsHeats !== true || typeof state.observePeriod !== "function") {
      throw Error("Selected heats or weighted finishes require supportsHeats and observePeriod.");
    }
  }
  const rows = training === "class-wide" ? races : races.flatMap(r =>
    trainingFields(r.field, training).map(field => {
      const ids = new Set(field.map(row => row.id));
      return {...r, field, qualifying: r.qualifying?.filter(([id]) => ids.has(id))};
    }));
  if (!rows.length) return;
  if (typeof state.observePeriod === "function") {
    state.observePeriod(rows, date, {continueAttendance});
  } else {
    if (continueAttendance || (rows.length > 1 && rows.some(r => r.explicitPeriod))) {
      throw Error("This period requires a model with observePeriod.");
    }
    for (const race of rows) state.observe(race.field, date, race);
  }
}
