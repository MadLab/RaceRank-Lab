import {asLearned} from "./multi-day.js";
import {rankingVariant} from "./racerank.js";
import {ratingPeriods, observePeriod} from "./periods.js";
import {studyInputs} from "./study-inputs.js";
import {rounds, inputPins} from "./orr.js";

// Replay the default algorithm independently of benchmark tuning and holdout splits.
export function rankSeason(source, policy = {score:row=>row.rating, method:"Raw skill rating"},
    {rating, practiceWeight, selected, practiceEvents, pools} = {}) {
  if (typeof policy.score !== "function" || typeof policy.method !== "string" || !policy.method.trim()) {
    throw Error("Describe the leaderboard scoring method.");
  }
  const races = asLearned(studyInputs(source, {selected, practiceEvents, pools}).races);
  const season = structuredClone(source.season);
  const asOf = races.at(-1).date;
  const names = new Map(), people = new Map(), classes = new Map();
  for (const {race} of rounds(source)) {
    for (const p of race.participants) if (p.ref) names.set(p.ref, p);
    for (const c of race.classes ?? []) classes.set(c.id, c.name);
  }
  season.participants ??= [];
  season.classes ??= [];
  season.ratings ??= [];
  const ids = new Set(season.participants.map(p => p.id));
  for (const p of season.participants) if (p.ref) {
    if (people.has(p.ref)) throw new Error("Duplicate season ref: " + p.ref);
    people.set(p.ref, p.id);
  }
  let next = 1;
  function participant(ref) {
    if (!people.has(ref)) {
      while (ids.has("rr" + next)) next++;
      const id = "rr" + next++;
      const {name, callsign} = names.get(ref) ?? {};
      season.participants.push({id, ref, name, callsign});
      people.set(ref, id);
    }
    return people.get(ref);
  }
  const rankings = new Map();
  const methods = new Map();
  for (const race of races) {
    if (race.heats?.some(h => h.weight > 0)) methods.set(race.pool, "Per-field heat and finish weights.");
    else if ((race.finishWeight ?? 1) !== 1 && !methods.has(race.pool)) methods.set(race.pool, "Weighted finish orders.");
  }
  for (const period of ratingPeriods(races)) {
    if (!rankings.has(period.pool)) rankings.set(period.pool, rankingVariant({rating, practiceWeight, anchor: asOf}));
    observePeriod(rankings.get(period.pool), period);
  }
  const used = new Set(season.ratings.map(r => r.id));
  let index = 1;
  for (const [pool, ranking] of rankings) {
    if (!season.classes.some(c => c.id === pool)) season.classes.push({id:pool, name:classes.get(pool) || pool});
    while (used.has("rr-" + index)) index++;
    const board = ranking.rows(asOf).map(row => {
      const score = policy.score({...row}, asOf);
      if (!Number.isFinite(score)) throw Error("Expected a finite leaderboard score.");
      return {...row,score};
    }).sort((a,b)=>b.score-a.score);
    let rank = 0;
    season.ratings.push({
      id: "rr-" + index++, system: "RaceRank", version: ranking.profile.version, as_of: asOf, class: pool,
      "x-lab-profile": ranking.profile,
      ...(source.provenance && {"x-lab-inputs":inputPins(source.provenance)}),
      method: (methods.get(pool) ?? "Finish orders only.") + " " + policy.method,
      primary: "score", dimensions: [{key:"score", name:"Score", higher_is_better:true},
        {key:"rating", name:"Rating", higher_is_better:true}, {key:"events", name:"Events"}],
      entries: board.map((row, i) => {
        if (!i || board[i-1].score !== row.score) rank = i+1;
        return {participant:participant(row.pilot), values:{
          score:{value:row.score, rank, of:board.length},
          rating:{value:row.rating, uncertainty:row.uncertainty}, events:row.events,
        }};
      }),
    });
  }
  return season;
}
