import { Ranking, Player, loadRules, pairGames, winChance } from "@madlab/racerank/algorithm";
import metadata from "@madlab/racerank/package.json" with {type:"json"};
import {week} from "./rating-period.js";
import { Player as GlickoPlayer, idle as idleGlicko, rate as rateGlicko } from "@madlab/glicko2/glicko1";
import { expectedScore as eloWin, rate as rateElo } from "@madlab/multiplayer-elo";
import { rating, rate, predictWin } from "openskill";
import { plackettLuce } from "openskill/models";
import { TrueSkill } from "ts-trueskill";
import { EloMmr, Player as MmrPlayer, Rating as MmrRating } from "elo-mmr";
import { standardGlicko2 } from "./standard-glicko2.js";
import { bradleyTerry } from "./bradley-terry.js";
import { springRank, springRankSettings, wholeHistoryRating, wholeHistorySettings } from "./history-models.js";

function glickoForecast(players, rules) {
  return {
    rating: id => players.get(id).rating,
    predicts(a, b) {
      const x = players.get(a), y = players.get(b);
      return winChance(x.rating, x.rd, y.rating, y.rd, rules);
    },
  };
}

function qualifyingOrder(race, field) {
  if (!race?.qualifying) return [];
  const runners = new Set(field.map(({id}) => id));
  return race.qualifying.filter(([id]) => runners.has(id));
}

function withSequentialQualifying(model, useQualifying) {
  if (!useQualifying) return model;
  return {...model, observe(field, date, race) {
    const qualifying = qualifyingOrder(race, field).map(([id, place]) => ({id, place}))
      .sort((a, b) => a.place - b.place || a.id.localeCompare(b.id));
    if (qualifying.length >= 2) model.observe(qualifying, date);
    model.observe(field, date);
  }};
}

function glicko2({tau, startingRd, startingVolatility, qualifyingWeight = 0}) {
  const rating = {tau, age_half_life_years: null};
  if (startingRd !== undefined) rating.starting_rd = startingRd;
  if (startingVolatility !== undefined) rating.starting_volatility = startingVolatility;
  if (qualifyingWeight) rating.speed_weight = qualifyingWeight;
  const rules = loadRules(undefined, {rating, practice: {weight: 1}});
  const rank = new Ranking(rules);
  const player = (id, date) => rank.players.has(id)
    ? rank.on(id, date, true)
    : new Player(rank.cfg.starting_rating, rank.cfg.starting_rd, rank.cfg.starting_volatility);
  return {
    snapshot(field, date) {
      const players = new Map(field.map(({id}) => [id, player(id, date)]));
      return glickoForecast(players, rules);
    },
    rating: (id, date) => player(id, date).rating,
    observe(field, date, race) {
      const finish = field.map(row => [row.id, row.place]);
      const speed = qualifyingWeight ? qualifyingOrder(race, field) : [];
      rank.addEvent({date, finish, speed}, date);
    },
  };
}

function glicko1({c, startingRd, qualifyingWeight = 0}) {
  const rules = loadRules();
  const {starting_rating: startingRating, starting_rd: defaultRd, max_rd: maxRd} = rules.rating;
  const ratings = new Map();
  const idleOptions = {c, maxRd};

  function beforePeriod(id, period, prior = startingRating) {
    const last = ratings.get(id);
    return last ? idleGlicko(last.player, {...idleOptions, periods: Math.max(0, period - last.period - 1)})
      : new GlickoPlayer(prior, startingRd ?? defaultRd);
  }

  function newcomerPrior(period) {
    const active = [...ratings.values()].filter(last => period - last.period <= 52);
    if (!rules.rating.newcomer_at_class_average || !active.length) return startingRating;
    return active.reduce((sum, {player}) => sum + player.rating, 0) / active.length;
  }

  return {
    snapshot(field, date) {
      const period = week(date);
      return glickoForecast(new Map(field.map(({id}) => [id, beforePeriod(id, period)])), rules);
    },
    rating: id => ratings.get(id)?.player.rating ?? startingRating,
    observe(field, date, race) {
      const period = week(date);
      const prior = field.some(({id}) => !ratings.has(id)) ? newcomerPrior(period) : startingRating;
      const before = new Map(field.map(({id}) => [id, beforePeriod(id, period, prior)]));
      const games = pairGames(field.map(({id, place}) => [id, place]), 1);
      if (qualifyingWeight) {
        const qualified = pairGames(qualifyingOrder(race, field), qualifyingWeight);
        for (const [id, results] of Object.entries(qualified)) games[id].push(...results);
      }
      for (const [id, results] of Object.entries(games)) {
        // Apply one period of uncertainty growth for the field being rated, as in the Glicko-2 replay.
        const player = rateGlicko(idleGlicko(before.get(id), idleOptions),
          results.map(([opponent, score, weight]) => ({opponent: before.get(opponent), score, weight})), {maxRd});
        ratings.set(id, {player, period});
      }
    },
  };
}

function elo({k, qualifyingWeight}) {
  const ratings = new Map();
  const current = id => ratings.get(id) ?? 1500;
  return withSequentialQualifying({
    snapshot(field) {
      const before = new Map(field.map(({id}) => [id, current(id)]));
      return {rating: id => before.get(id), predicts: (a, b) => eloWin(before.get(a), before.get(b))};
    },
    rating: current,
    observe(field) {
      const next = rateElo(field.map(({id, place}) => ({rating: current(id), place})), {k});
      field.forEach(({id}, index) => ratings.set(id, next[index]));
    },
  }, qualifyingWeight);
}

function eloMmr({qualifyingWeight}) {
  const engine = new EloMmr();
  const players = new Map();
  const playerFor = id => players.get(id) ?? new MmrPlayer(new MmrRating());
  return withSequentialQualifying({
    snapshot(field) {
      const ratings = new Map(field.map(({id}) => {
        const player = playerFor(id);
        const {mu, sig} = player.approximatePosterior;
        const [performance, drift] = engine.sigPerformanceAndDrift(1, player.numEvents);
        return [id, {mu, variance: sig ** 2 + performance ** 2 + drift}];
      }));
      return {rating: id => ratings.get(id).mu, predicts(a, b) {
        const left = ratings.get(a), right = ratings.get(b);
        // Match the variance of the difference in the two performance estimates to a logistic curve.
        const scale = Math.sqrt(3 * (left.variance + right.variance)) / Math.PI;
        return 1 / (1 + Math.exp((right.mu - left.mu) / scale));
      }};
    },
    rating: id => playerFor(id).approximatePosterior.mu,
    observe(field, date) {
      const groups = Map.groupBy([...field].sort((a, b) => a.place - b.place), row => row.place);
      const standings = [];
      for (const group of groups.values()) {
        const first = standings.length;
        const last = first + group.length - 1;
        for (const {id} of group) {
          const player = playerFor(id);
          players.set(id, player);
          standings.push([player, first, last]);
        }
      }
      engine.roundUpdate(standings, new Date(date));
    },
  }, qualifyingWeight);
}

function openskill({beta, qualifyingWeight}) {
  const ratings = new Map();
  const current = id => ratings.get(id) ?? rating();
  const options = {model: plackettLuce, beta};
  return withSequentialQualifying({
    snapshot(field) {
      const teams = new Map(field.map(({id}) => [id, [current(id)]]));
      return {
        rating: id => teams.get(id)[0].mu,
        predicts: (a, b) => predictWin([teams.get(a), teams.get(b)], options)[0],
      };
    },
    rating: id => current(id).mu,
    observe(field) {
      const next = rate(field.map(({id}) => [current(id)]), {...options, rank: field.map(row => row.place)});
      field.forEach(({id}, i) => ratings.set(id, next[i][0]));
    },
  }, qualifyingWeight);
}

function trueskill({beta, qualifyingWeight}) {
  const engine = new TrueSkill(25, 25 / 3, beta);
  const ratings = new Map();
  const current = id => ratings.get(id) ?? engine.createRating();
  return withSequentialQualifying({
    snapshot(field) {
      const teams = new Map(field.map(({id}) => [id, [current(id)]]));
      return {
        rating: id => teams.get(id)[0].mu,
        predicts(a, b) {
          const first = teams.get(a), second = teams.get(b);
          return first[0].mu === second[0].mu ? 0.5 : engine.winProbability(first, second);
        },
      };
    },
    rating: id => current(id).mu,
    observe(field) {
      const next = engine.rate(field.map(({id}) => [current(id)]), field.map(({place}) => place));
      field.forEach(({id}, index) => ratings.set(id, next[index][0]));
    },
  }, qualifyingWeight);
}

export const models = [
  {id: "glicko2", label: "RaceRank Glicko-2", version: "RaceRank " + metadata.version,
    create: glicko2, candidates: [{tau: 0.5}, {tau: 0.3}, {tau: 0.8}]},
  {id: "elo", label: "Field-weighted Elo", version: "Multiplayer Elo 0.1.0",
    create: elo, candidates: [{k: 32}, {k: 16}, {k: 64}]},
  {id: "openskill", label: "OpenSkill Plackett–Luce", version: "openskill 5.0.1",
    create: openskill, candidates: [{beta: 25 / 6}, {beta: 3}, {beta: 6}]},
  {id: "trueskill", label: "TrueSkill", version: "ts-trueskill 5.1.0",
    create: trueskill, candidates: [{beta: 25 / 6}, {beta: 3}, {beta: 6}]},
  {id: "glicko1", label: "Glicko-1", version: "MadLab Glicko-1 0.2.0",
    create: glicko1, candidates: [{c: 10}, {c: 5}, {c: 20}]},
  {id: "elo-mmr", label: "Elo-MMR", version: "elo-mmr 1.3.1", create: eloMmr, candidates: [{}]},
  {id: "bradley-terry", label: "Bradley–Terry", version: "willcoffey/bradley-terry 5d48a47",
    create: ({qualifyingWeight}) => withSequentialQualifying(bradleyTerry(), qualifyingWeight), candidates: [{}]},
];

export const leagueModels = [
  {id: "standard-glicko2", label: "Glicko-2", version: "MadLab Glicko-2 0.2.0", create: standardGlicko2, candidates: [{}]},
  ...models.map(model => model.id === "glicko2" ? {...model, label: "RaceRank"} : model),
  {id: "springrank", label: "SpringRank", version: "SpringRank JS 0.1.0", create: springRank, candidates: [springRankSettings]},
  {id: "whole-history-rating", label: "Whole-History Rating", version: "Whole-History Rating JS 0.1.0",
    source: "https://github.com/MadLab/whole-history-rating-js/tree/a1856170665f356956caf31fe5a891eed93d155f",
    create: wholeHistoryRating, candidates: [wholeHistorySettings]},
];
