import {buildSeason, packSeason} from "../lib/write-orr.js";
import { writeFileSync } from "node:fs";

// A made-up season with irregular attendance, a newcomer and occasional upsets.
const racers = ["Ari", "Beck", "Cam", "Dev", "Ellis", "Frankie", "Gray", "Hollis", "Indigo", "Jules", "Kit", "Lane"];
let seed = 84739;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const events = [];
for (let round = 0; round < 42; round++) {
  const day = round * 5 + (round % 4);
  const event = {day, practice: round % 8 === 0, fields: []};
  for (const pool of ["Series A", "Series B"]) {
    const poolOffset = pool === "Series A" ? 0 : 2;
    const eligible = racers.slice(poolOffset).filter((_, i) => i < racers.length - poolOffset - 1 || round >= 18);
    const entered = eligible.filter(() => random() > 0.16);
    while (entered.length < 4) entered.push(eligible.find(name => !entered.includes(name)));
    const pace = name => {
      const i = racers.indexOf(name);
      return 12 - i * 0.34 + (name === "Lane" ? 5 : 0) + (name === "Gray" ? round * 0.055 : 0);
    };
    const qualifying = entered.map(id => ({id, score: pace(id) + (random() - 0.5) * 5}))
      .sort((a, b) => b.score - a.score);
    const cut = Math.ceil(qualifying.length * 0.6);
    const finish = [qualifying.slice(0, cut), qualifying.slice(cut)].flatMap((main, index) =>
      main.map(({id}) => ({id, main: index + 1, score: pace(id) + (random() - 0.5) * 7}))
        .sort((a, b) => b.score - a.score));
    const rows = finish.map(({id, main}, i) => ({racer_id: id, place: i + 1, main_id: main}));
    if (round % 10 === 5 && rows.length > 5) rows[4].place = rows[3].place;
    event.fields.push({
      field_id: `Round ${round + 1} · ${pool}`,
      pool_id: pool,
      finish: rows,
      qualifying: qualifying.map(({id}, i) => ({racer_id: id, place: i + 1})),
    });
  }
  events.push(event);
}
writeFileSync(new URL("../data/sample.orr.zip", import.meta.url), await packSeason(buildSeason(events, "sample")));
