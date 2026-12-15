import {Player, expectedScore, rate} from "@madlab/glicko2";
import {week} from "./rating-period.js";

export function standardGlicko2() {
  const ratings = new Map();

  function player(id, currentWeek) {
    const last = ratings.get(id);
    if (!last) return new Player();
    let value = last.player;
    for (let missed = last.week + 1; missed < currentWeek && value.rd < 350; missed++) {
      value = rate(value, []);
    }
    return value;
  }

  function observePeriod(races, date) {
    const currentWeek = week(date);
    const before = new Map();
    const games = new Map();
    for (const {field} of races) {
      if (field.length < 2) continue;
      for (const {id} of field) {
        if (!before.has(id)) {
          before.set(id, player(id, currentWeek));
          games.set(id, []);
        }
      }
      for (const a of field) {
        for (const b of field) {
          if (a.id !== b.id) {
            games.get(a.id).push({opponent: before.get(b.id), score: a.place === b.place ? 0.5 : Number(a.place < b.place)});
          }
        }
      }
    }
    for (const [id, results] of games) {
      if (results.length) ratings.set(id, {player: rate(before.get(id), results), week: currentWeek});
    }
  }

  return {
    snapshot(field, date) {
      const currentWeek = week(date);
      const players = new Map(field.map(({id}) => [id, player(id, currentWeek)]));
      return {rating: id => players.get(id).rating, predicts: (a, b) => expectedScore(players.get(a), players.get(b))};
    },
    rating(id, date) {
      return player(id, week(date)).rating;
    },
    observePeriod,
    observe(field, date) {
      observePeriod([{field}], date);
    },
  };
}
