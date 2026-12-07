import { Ranking, Player, loadRules, winChance } from "@madlab/racerank";
import { rating, rate, predictWin } from "openskill";
import { plackettLuce } from "openskill/models";

function glicko2({tau}) {
  const rules = loadRules(undefined, { rating: {tau, age_half_life_years: null}, practice: {weight: 1} });
  const rank = new Ranking(rules);
  const player = (id, date) => rank.players.has(id)
    ? rank.on(id, date, true)
    : new Player(rank.cfg.starting_rating, rank.cfg.starting_rd, rank.cfg.starting_volatility);
  return {
    snapshot(field, date) {
      const players = new Map(field.map(({id}) => [id, player(id, date)]));
      return {
        rating: id => players.get(id).rating,
        predicts(a, b) {
          const x = players.get(a), y = players.get(b);
          return winChance(x.rating, x.rd, y.rating, y.rd, rules);
        },
      };
    },
    rating: (id, date) => player(id, date).rating,
    observe(field, date) {
      rank.addEvent({date, finish: field.map(row => [row.id, row.place])}, date);
    },
  };
}

const eloWin = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));

function elo({k}) {
  const ratings = new Map();
  const current = id => ratings.get(id) ?? 1500;
  return {
    snapshot(field) {
      const before = new Map(field.map(({id}) => [id, current(id)]));
      return {rating: id => before.get(id), predicts: (a, b) => eloWin(before.get(a), before.get(b))};
    },
    rating: current,
    observe(field) {
      const changes = new Map(field.map(({id}) => [id, 0]));
      const weight = k / Math.sqrt(field.length - 1);
      for (const [i, a] of field.entries()) {
        for (const b of field.slice(i + 1)) {
          const outcome = a.place === b.place ? 0.5 : 1;
          const change = weight * (outcome - eloWin(current(a.id), current(b.id)));
          changes.set(a.id, changes.get(a.id) + change);
          changes.set(b.id, changes.get(b.id) - change);
        }
      }
      for (const [id, change] of changes) ratings.set(id, current(id) + change);
    },
  };
}

function openskill({beta}) {
  const ratings = new Map();
  const current = id => ratings.get(id) ?? rating();
  const options = {model: plackettLuce, beta};
  return {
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
  };
}

export const models = [
  {id: "glicko2", label: "RaceRank Glicko-2", version: "RaceRank 0.2.0",
    create: glicko2, candidates: [{tau: 0.5}, {tau: 0.3}, {tau: 0.8}]},
  {id: "elo", label: "Field-weighted Elo", version: "Lab Elo 1",
    create: elo, candidates: [{k: 32}, {k: 16}, {k: 64}]},
  {id: "openskill", label: "OpenSkill Plackett–Luce", version: "openskill 5.0.1",
    create: openskill, candidates: [{beta: 25 / 6}, {beta: 3}, {beta: 6}]},
];
