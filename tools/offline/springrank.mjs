import {readFile} from "node:fs/promises";
import {replay} from "../../lib/benchmark.js";
import {springRank, springRankSettings as settings} from "../../lib/history-models.js";

const [input] = process.argv.slice(2);
if (!input) throw new Error("Usage: node tools/offline/springrank.mjs TARGETS.json");
const targets = JSON.parse(await readFile(input, "utf8"));
if (!Number.isInteger(targets.from)) throw new Error("Missing evaluation boundary");
const races = targets.races.map(({day, endDay, pool, finish}) => ({
  day, ...(endDay !== undefined && {endDay}), pool, field: finish.map(([id, place]) => ({id, place})),
}));
if (races.some((race, index) => index && race.day < races[index - 1].day)) {
  throw new Error("The target races must be in chronological order");
}

let fits = 0, nonconverged = 0;
const model = {
  create: params => springRank(params, ({converged}) => {
    fits++;
    if (!converged) nonconverged++;
  }),
};
const {evaluation} = replay(races, model, settings, {tuneFrom: targets.from, evaluateFrom: targets.from});
if (evaluation.races !== targets.expected.races || evaluation.pairs !== targets.expected.pairs) {
  throw new Error("Evaluation counts differ from the reference Lab report");
}
console.log(JSON.stringify({
  id: "springrank", label: "SpringRank", version: "SpringRank JS 0.1.0", settings, evaluation,
  offlineFit: {
    source: "https://github.com/MadLab/springrank-js/tree/a61f28015620eb92cbbead827c93a8caaec44e45",
    policy: "Growing history; fit only with finished races on earlier dates",
    fits, nonconverged,
  },
}, null, 2));
