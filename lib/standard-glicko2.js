import {Player, expectedScore, rate} from "@madlab/glicko2";
import {week} from "./rating-period.js";

// Glicko-2 takes one step per rating period. In a large field, a full game against
// every opponent can overshoot, and ratings then grow without limit. No plausible
// rating is this far from the starting 1500, so count the racers who pass it.
const divergenceLimit = 3000;

export function standardGlicko2() {
  const ratings = new Map();
  const diverged = new Set();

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
      if (!results.length) continue;
      const player = rate(before.get(id), results);
      if (!(Math.abs(player.rating - 1500) <= divergenceLimit)) diverged.add(id);
      ratings.set(id, {player, week: currentWeek});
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
    diverged: () => diverged.size,
    observe(field, date) {
      observePeriod([{field}], date);
    },
  };
}
