// A race lasting several days is forecast from what was known on its first day.
// Its result can inform other forecasts only once its last day is over.
const copies = new WeakMap();

export const finishDay = race => race.endDay ?? race.day;

// Races in the order their results became known, dated by the day they finished.
// Single-day races are returned as they are. Copies are shared, so callers can
// match a race by identity.
export function asLearned(races) {
  return races.map(race => {
    if (race.endDay === undefined) return race;
    if (!copies.has(race)) {
      const {endDay, endDate, ...rest} = race;
      copies.set(race, Object.freeze({...rest, day: endDay, date: endDate}));
    }
    return copies.get(race);
  }).sort((a, b) => a.day - b.day);
}
