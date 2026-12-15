// Optional diagnostics for the actual training pools in an interpretation.
// Only counts and numerical summaries are returned. The observer never trains a model.
const defaults = {minimumPool: 30, topFraction: 0.1, followupDays: 180, idleDays: 365, thinStarts: 3};
const dateIndex = date => Date.parse(date) / 86400000;
const calendarDate = day => new Date(day * 86400000).toISOString().slice(0, 10);
const fraction = (n, total) => total ? n / total : null;

export function qualityPlan(settings, start, through) {
  if (settings === undefined) return;
  if (!settings || Object.getPrototypeOf(settings) !== Object.prototype ||
      Object.keys(settings).some(key => !Object.hasOwn(defaults, key) && !["displays", "include"].includes(key))) {
    throw Error("Expected a ranking quality settings object with known options.");
  }
  const {include, displays = [], ...overrides} = settings;
  const options = {...defaults, ...overrides};
  for (const [key, value] of Object.entries(options)) {
    if (key === "topFraction" ? !(Number.isFinite(value) && value > 0 && value <= 1) :
        !Number.isSafeInteger(value) || value <= 0) throw Error("Invalid quality setting " + key);
  }
  if (include !== undefined && typeof include !== "function") throw Error("Expected a quality include function.");
  if (!Array.isArray(displays)) throw Error("Expected a list of quality displays.");
  const scores = new Map([["raw", null]]);
  for (const display of displays) {
    const {id, explain} = display ?? {};
    if (typeof id !== "string" || !id.trim() || scores.has(id) || typeof explain !== "function") {
      throw Error("Each quality display needs an explain function and a unique ID other than raw.");
    }
    scores.set(id, explain);
  }
  return {options, scores, include, start: dateIndex(start), stop: dateIndex(through)};
}

function numericStanding(snapshot, id) {
  if (typeof snapshot?.standing !== "function") throw Error("Ranking quality requires snapshot.standing(id).");
  const row = snapshot.standing(id);
  if (!Number.isFinite(row?.rating) || !Number.isSafeInteger(row.events) || row.events < 0 ||
      (row.events === 0 ? row.last_raced !== null : typeof row.last_raced !== "string")) {
    throw Error("Ranking quality requires rating, cumulative events and last_raced.");
  }
  // Display callbacks receive a detached numerical view, never model internals.
  const {rating, events, last_raced, uncertainty, volatility, missed, effectiveStarts} = row;
  if (effectiveStarts !== undefined && (!Number.isFinite(effectiveStarts) || effectiveStarts < 0)) {
    throw Error("Ranking quality requires finite nonnegative effective starts.");
  }
  return Object.freeze({rating, events, last_raced, uncertainty, volatility, missed,
    ...(effectiveStarts !== undefined && {effectiveStarts})});
}

function periodLineup(period) {
  const ids = new Set();
  for (const race of period.races) {
    for (const {id} of race.field) ids.add(id);
    for (const [id] of race.speed ?? race.qualifying ?? []) ids.add(id);
  }
  return [...ids].sort().map(id => ({id}));
}

function statistics(values) {
  values.sort((a, b) => a - b);
  function percentile(q) {
    if (!values.length) return null;
    const index = q * (values.length - 1);
    const a = Math.floor(index), b = Math.ceil(index);
    return values[a] + (index - a) * (values[b] - values[a]);
  }
  return {count: values.length, median: percentile(0.5), p90: percentile(0.9)};
}

// Rank each display independently. Everyone tied at the cutoff gets a seat.
function leaders(rows, date, explain, topFraction) {
  const entries = [];
  for (const [id, row] of rows) {
    if (!explain) {
      entries.push({id, score: row.rating});
      continue;
    }
    const result = explain(row, date);
    if (!Number.isFinite(result?.score) || typeof result.active !== "boolean") {
      throw Error("Expected a finite quality display score and boolean activity.");
    }
    if (result.active) entries.push({id, score: result.score});
  }
  entries.sort((a, b) => b.score - a.score);
  // Avoid inventing an extra seat when decimal fractions round just above
  // an integer (for example, 7% of a hundred entries).
  const seats = entries.length * topFraction;
  let n = Math.ceil(seats - seats * Number.EPSILON);
  while (n < entries.length && entries[n].score === entries[n - 1].score) n++;
  return {active: entries.length, top: new Set(entries.slice(0, n).map(row => row.id))};
}

export function qualityObserver({options, scores, include, start, stop}) {
  const {minimumPool, followupDays, idleDays, thinStarts, topFraction} = options;
  const boards = [...scores.keys()].map(id => ({
    id, debuts: {top: 0, stillTop: 0, noReturn: 0, stillTopNoReturn: 0},
    end: {active: 0, seats: 0, thin: 0, idle: 0},
  }));
  const end = {asOf: calendarDate(stop - 1), pools: 0, entrants: 0};
  const debuts = {eligible: 0};
  const deltas = [], pools = new Map();

  // A scheduled check sees all periods on that date and no future observations.
  // Query fresh standings for displays so time-dependent uncertainty is current.
  function check(pool, day, {arrivals, followups}) {
    const {known, state} = pool;
    if (known.size < minimumPool) return;
    const date = calendarDate(day);
    const closing = day === stop - 1;
    if (closing) {
      end.pools++;
      end.entrants += known.size;
    }
    debuts.eligible += arrivals.length;
    let rows = known;
    if (scores.size > 1) {
      const lineup = Array.from(known.keys(), id => ({id}));
      const snapshot = state.snapshot(lineup, date);
      rows = new Map(lineup.map(({id}) => [id, numericStanding(snapshot, id)]));
    }
    for (const {id, debuts: stats, end: final} of boards) {
      const {active, top} = leaders(id === "raw" ? known : rows, date, scores.get(id), topFraction);
      for (const entrant of arrivals) if (top.has(entrant)) {
        stats.top++;
        pool.pending.get(day + followupDays).followups.push({board: id, entrant});
      }
      for (const item of followups) if (item.board === id) {
        const stayed = top.has(item.entrant);
        const absent = dateIndex(known.get(item.entrant).last_raced) === day - followupDays;
        stats.stillTop += Number(stayed);
        stats.noReturn += Number(absent);
        stats.stillTopNoReturn += Number(stayed && absent);
      }
      if (closing) {
        final.active += active;
        final.seats += top.size;
        for (const entrant of top) {
          const row = known.get(entrant);
          final.thin += Number(row.events <= thinStarts);
          final.idle += Number(day - dateIndex(row.last_raced) >= idleDays);
        }
      }
    }
  }

  function advance(pool, until) {
    for (const day of [...pool.pending.keys()].filter(day => day < until).sort((a, b) => a - b)) {
      const task = pool.pending.get(day);
      if (day === stop - 1 || task.arrivals.length || task.followups.length) check(pool, day, task);
      pool.pending.delete(day);
    }
  }

  function schedule(pool, day) {
    if (!pool.pending.has(day)) pool.pending.set(day, {arrivals: [], followups: []});
    return pool.pending.get(day);
  }

  function before(state, period) {
    if (!pools.has(period.pool)) {
      const pool = {known: new Map(), state, pending: new Map()};
      schedule(pool, stop - 1);
      pools.set(period.pool, pool);
    }
    advance(pools.get(period.pool), dateIndex(period.date));
  }

  function after(state, period) {
    const pool = pools.get(period.pool);
    const day = dateIndex(period.date);
    const lineup = periodLineup(period);
    const snapshot = state.snapshot(lineup, period.date);
    for (const {id} of lineup) {
      const prior = pool.known.get(id);
      if (!prior && include) {
        const keep = include(id);
        if (typeof keep !== "boolean") throw Error("Quality include must return a boolean.");
        if (!keep) continue;
      }
      const row = numericStanding(snapshot, id);
      if (row.last_raced !== period.date) {
        if (row.last_raced !== (prior?.last_raced ?? null) || row.events !== (prior?.events ?? 0)) {
          throw Error("Ranking quality found an inconsistent last_raced or event count.");
        }
        continue;
      }
      if (prior && row.events < prior.events) throw Error("Ranking quality requires cumulative event counts.");
      if (!prior && day >= start && day + followupDays < stop) {
        schedule(pool, day).arrivals.push(id);
        schedule(pool, day + followupDays);
      }
      // A zero-weight secondary can name someone already rated on this date.
      // Count a continued leg if it changes the rating state without a new start.
      if (prior && day >= start && (prior.events !== row.events || prior.rating !== row.rating ||
          prior.uncertainty !== row.uncertainty || prior.volatility !== row.volatility)) {
        const delta = Math.abs(row.rating - prior.rating);
        if (!Number.isFinite(delta)) throw Error("Ranking movement exceeds the numeric range.");
        deltas.push(delta);
      }
      pool.known.set(id, row);
    }
  }

  function result() {
    for (const pool of pools.values()) advance(pool, stop);
    for (const {debuts: stats, end: final} of boards) {
      stats.share = fraction(stats.top, debuts.eligible);
      stats.retention = fraction(stats.stillTop, stats.top);
      final.thinShare = fraction(final.thin, final.seats);
      final.idleShare = fraction(final.idle, final.seats);
    }
    return {moves: statistics(deltas), debuts, end, boards};
  }
  return {before, after, result};
}
