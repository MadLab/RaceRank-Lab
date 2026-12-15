// Shared by standalone studies and callers supplying their own rating engine.
import {freeze, studyInputs} from "./study-inputs.js";
import {replay, round} from "./replay.js";
import {decisive} from "./race-data.js";
export {rankingVariant, ratingProfile} from "./racerank.js";
export {rankSeason} from "./rank-season.js";
export {openCollection, selectInputs} from "./orr.js";

export {compareStandings} from "./standings-study.js";
export {compareInterpretations} from "./interpretation-study.js";

// Compare orders, without interpreting a displayed score as a probability.
function compare(fields, policies) {
  if (!fields.length) throw Error("Run with captureStandings enabled before comparing scores.");
  const names = new Set();
  return policies.map(({id, score}) => {
    if (typeof id !== "string" || !id.trim() || names.has(id) || typeof score !== "function") {
      throw Error("Each policy needs a unique ID and score function.");
    }
    names.add(id);
    let races = 0, pairs = 0, total = 0;
    for (const {date, rows} of fields) {
      const values = rows.map(row => score(row.state, date));
      if (!values.every(Number.isFinite)) throw Error(id + ": non-finite score.");
      let count = 0, correct = 0;
      for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
        if (rows[i].place === rows[j].place) continue;
        count++;
        correct += values[i] === values[j] ? 0.5 : Number((values[i] > values[j]) === (rows[i].place < rows[j].place));
      }
      if (!count) continue;
      races++;
      pairs += count;
      total += correct / count;
    }
    return {id, races, pairs, accuracy: races ? round(total / races) : null};
  });
}

// Parse the selected ORR evidence once. Each run creates fresh model state per pool.
// Only evaluation lineups are retained, and only when requested by the caller.
export function prepareStudy(source, {
  evaluateFrom, ratedOnly = false, includeQualifying = false, includeSpeed = false, pools = {},
  selected = false, practiceEvents,
} = {}) {
  const {races, counts} = studyInputs(source, {
    ratedOnly, includeQualifying, includeSpeed, pools, selected, practiceEvents,
  }, 2);
  const dates = [...new Set(races.filter(r => !r.trainingOnly).map(r => r.date))];
  const start = evaluateFrom ?? dates[Math.floor(dates.length * 0.75)];
  const first = races.find(race => race.date === start);
  if (!first || !dates.includes(start) || start === races[0].date) throw Error("Select a race day after at least one training day.");
  const boundary = first.day;
  if (!races.some(r => r.day >= boundary && decisive(r))) throw Error("No decisive comparisons in the held-out period.");
  const protocol = Object.freeze({
    ...counts, days: dates.length, evaluateFrom: start, ratedOnly, includeQualifying, includeSpeed,
    pools: Object.freeze({...pools}),
    ...(selected && {selected, practiceEvents: Object.freeze([...(practiceEvents ?? [])])}),
  });
  return {
    protocol,
    run(model, params = {}, {captureStandings = false} = {}) {
      const fields = [];
      function capture(race, order, snapshot) {
        if (typeof snapshot.standing !== "function") throw Error("Provide standing(id) for score comparisons.");
        const rows = order.map(({id, place}) => ({
          place, state: freeze(structuredClone(snapshot.standing(id))),
        }));
        fields.push({date: race.date, rows});
      }
      const {evaluation} = replay(races, model, params, {
        tuneFrom: boundary, evaluateFrom: boundary, capture: captureStandings ? capture : undefined,
      });
      return {evaluation, compare: policies => compare(fields, policies)};
    },
  };
}
