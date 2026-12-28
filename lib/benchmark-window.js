// Benchmark phases always contain whole competition dates. A competitor may
// appear in multiple fields on a date without gaining history during that date.
export function benchmarkTimeline(rows, {evaluation, chess = false, relativeDates = false}) {
  if (!rows.length || !evaluation) throw Error("Invalid benchmark window.");
  const phases = ["learn", "predict"].map(kind => ({kind, days: 0, results: 0}));
  for (const [i, {date}] of rows.entries()) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date ||
        (i && rows[i-1].date > date)) throw Error("Invalid benchmark date or order.");
  }
  const pools = new Map();
  let pending = [];
  let pairs = 0, previouslySeenPairs = 0, rematches = 0;
  for (const [date, group] of Map.groupBy(rows, r => r.date)) {
    const phase = phases[date < evaluation ? 0 : 1];
    phase.days++;
    phase.results += group.length;
    if (!relativeDates) {
      phase.firstDate ??= date;
      phase.lastDate = date;
    }
    // A result adds history from the day after its race finished.
    pending = pending.filter(({endDate, apply}) => {
      if (endDate >= date) return true;
      apply();
      return false;
    });
    for (const row of group) {
      const pool = chess ? "chess" : row.pool;
      if (!pools.has(pool)) pools.set(pool, {entrants: new Set(), meetings: new Set()});
      const {entrants, meetings} = pools.get(pool);
      const field = chess ? [{id:row.white}, {id:row.black}] : row.field;
      const current = [];
      for (let i=0; i<field.length; i++) for (let j=i+1; j<field.length; j++) {
        const a = field[i], b = field[j];
        const key = JSON.stringify([a.id, b.id].sort());
        current.push(key);
        if (phase.kind !== "predict" || (!chess && a.place === b.place)) continue;
        pairs++;
        if (entrants.has(a.id) && entrants.has(b.id)) previouslySeenPairs++;
        if (meetings.has(key)) rematches++;
      }
      pending.push({endDate: row.endDate ?? date, apply() {
        for (const {id} of field) entrants.add(id);
        for (const key of current) meetings.add(key);
      }});
    }
  }
  if (!pairs || phases.some(p => !p.days)) throw Error("The benchmark needs learning and prediction dates with usable results.");
  return {unit: chess ? "game" : "day", ...(relativeDates && {relativeDates}), phases, pairs, previouslySeenPairs, rematches};
}
