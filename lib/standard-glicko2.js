import {Player, expectedScore, rate} from "@madlab/glicko2";
import {week} from "./rating-period.js";

export function standardGlicko2() {
  const ratings = new Map();
  let currentWeek;
  const pending = new Map();
  const before = new Map();

  function open(when) {
    if (currentWeek === when) return;
    for (const [id, games] of pending) {
      ratings.set(id, {player: rate(before.get(id), games), week: currentWeek});
    }
    pending.clear();
    before.clear();
    currentWeek = when;
  }

  function player(id) {
    if (before.has(id)) return before.get(id);
    const last = ratings.get(id);
    let value = last?.player ?? new Player();
    if (last) {
      for (let missed = last.week + 1; missed < currentWeek && value.rd < 350; missed++) value = rate(value, []);
    }
    before.set(id, value);
    return value;
  }

  return {
    snapshot(field, date) {
      open(week(date));
      const players = new Map(field.map(({id}) => [id, player(id)]));
      return {rating: id => players.get(id).rating, predicts: (a, b) => expectedScore(players.get(a), players.get(b))};
    },
    rating(id, date) {
      open(week(date));
      return player(id).rating;
    },
    observe(field, date) {
      open(week(date));
      for (const a of field) {
        const games = pending.get(a.id) ?? [];
        for (const b of field) {
          if (a.id !== b.id) games.push({opponent: player(b.id), score: a.place === b.place ? 0.5 : Number(a.place < b.place)});
        }
        pending.set(a.id, games);
        player(a.id);
      }
    },
  };
}
