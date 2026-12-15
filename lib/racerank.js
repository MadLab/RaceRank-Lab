import {Ranking, loadRules, winChance, week} from "@madlab/racerank/algorithm";
import metadata from "@madlab/racerank/package.json" with {type: "json"};

// Store the resolved numerical rules, including defaults, with each experiment.
// A half-life needs a fixed anchor. Elapsed-time uncertainty is independent.
export function ratingProfile({rating = {}, predict, fieldExponent = 0.5, displayed = false,
    startPrior = "mean", logOddsScale = 1, practiceWeight = 1, speedWeight = 0, qualifyingWeight = 0, anchor} = {}) {
  if (speedWeight && qualifyingWeight) throw Error("Choose one secondary order.");
  if (![fieldExponent, speedWeight, qualifyingWeight].every(n => Number.isFinite(n) && n >= 0)) {
    throw Error("Invalid rating weights.");
  }
  if (startPrior !== "mean" && startPrior !== "fixed" && !Number.isFinite(startPrior)) {
    throw Error("Use a fixed start, the active mean or a point offset from that mean.");
  }
  if (!Number.isFinite(logOddsScale) || logOddsScale <= 0) throw Error("Use a positive log odds scale.");
  const secondary = qualifyingWeight ? "qualifying" : speedWeight ? "speed" : null;
  const rules = loadRules({
    rating: {age_half_life_years: null, ...rating, ...(secondary && {speed_weight: qualifyingWeight || speedWeight})},
    practice: {weight: practiceWeight}, ...(predict !== undefined && {predict}),
  });
  if (rules.rating.age_half_life_years && (typeof anchor !== "string" || !/^\d{4}-\d\d-\d\d$/.test(anchor)
      || !Number.isFinite(Date.parse(anchor)) || new Date(anchor).toISOString().slice(0,10) !== anchor)) {
    throw Error("Supply a valid age weighting anchor.");
  }
  return {id: "racerank", version: metadata.version, rules, secondary, fieldExponent, displayed,
    ...(startPrior !== "mean" && {startPrior}), ...(logOddsScale !== 1 && {logOddsScale}),
    anchor: rules.rating.age_half_life_years ? anchor : null};
}

// Display convention used by the published prediction study.
function shown(probability) {
  const percent = probability * 100;
  return Math.min(90, Math.max(10, percent >= 50 ? Math.floor(percent) : Math.ceil(percent))) / 100;
}

// Replacement is local to this field. A pair can meet repeatedly in heats
// but lose its overall finish comparison only once.
function remainingPairs(heats) {
  const meetings = new Map();
  for (const {order, kind, weight} of heats) {
    if (!weight || kind === "practice" || kind === "qualifying") continue;
    const members = new Set(order.map(([id]) => id));
    for (const id of members) {
      if (!meetings.has(id)) meetings.set(id, []);
      meetings.get(id).push(members);
    }
  }
  return (a, b) => !meetings.get(a)?.some(members => members.has(b));
}

export function rankingVariant(settings) {
  const profile = ratingProfile(settings);
  const {rules, secondary, fieldExponent, displayed, anchor} = profile;
  const rank = new Ranking(rules);
  let attendanceOpen = false;
  // An offset applies only if there is an active field to borrow from.
  function newcomer(date) {
    if (profile.startPrior === undefined) return undefined;
    if (profile.startPrior === "fixed") return rules.rating.starting_rating;
    const current = week(date);
    let total = 0, count = 0;
    for (const [id, player] of rank.players) {
      if (current - rank.lastWeek.get(id) > 52) continue;
      total += player.rating;
      count++;
    }
    return count ? total / count + profile.startPrior : rules.rating.starting_rating;
  }
  function observePeriod(races, date, {continueAttendance = false} = {}) {
    const fields = [];
    for (const race of races) {
      const add = (stage, order, weight = 1, includePair) => {
        if (!order || order.length < 2 || weight === 0) return;
        // RaceRank already scales by 1 / sqrt(n - 1). Adjust each board separately.
        fields.push({stage, order, practice: race.practice ?? false, includePair,
          weight: weight * (order.length - 1) ** (0.5 - fieldExponent)});
      };
      if (secondary) add("speed", race[secondary]);
      if (race.trainingOnly) continue;
      const heats = race.heats ?? [];
      add("finish", race.field.map(r => [r.id, r.place]), race.finishWeight,
        race.heatMode === "replace" ? remainingPairs(heats) : undefined);
      for (const heat of heats) add("finish", heat.order, heat.weight);
    }
    // A zero-signal leg does not open attendance for this round.
    if (!continueAttendance) attendanceOpen = false;
    if (fields.length) {
      const before = rank.racesHeld;
      // Age the training sample to the study boundary. Subsequent results
      // arrive at full weight on their own date, after that day's forecasts.
      const cutoff = anchor && date < anchor ? anchor : date;
      rank.addEvent({date, fields, continueAttendance: attendanceOpen, newcomerRating: newcomer(date)}, cutoff);
      if (rank.racesHeld > before) attendanceOpen = true;
    }
  }
  return {
    profile,
    supportsHeats: true,
    observePeriod,
    observe(field, date, race = {}) { observePeriod([{...race, field}], date); },
    rows: date => rank.leaderboard(date),
    rating: (id, date) => rank.prior(id, date, newcomer(date)).rating,
    snapshot(field, date) {
      const players = rank.priors(field.map(({id}) => id), date, newcomer(date));
      return {
        rating: id => players.get(id).rating,
        standing(id) {
          if (rank.players.has(id)) return rank.state(id, date);
          const prior = players.get(id);
          return {rating: prior.rating, uncertainty: prior.rd, events: 0, missed: 0, last_raced: null};
        },
        predicts(a, b) {
          const x = players.get(a), y = players.get(b);
          let p = winChance(x.rating, x.rd, y.rating, y.rd, rules);
          if (profile.logOddsScale && p > 0 && p < 1 && p !== 0.5) {
            p = 1 / (1 + Math.exp(-profile.logOddsScale * (Math.log(p) - Math.log1p(-p))));
          }
          return displayed ? shown(p) : p;
        },
      };
    },
  };
}
