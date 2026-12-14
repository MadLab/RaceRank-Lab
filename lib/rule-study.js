import { Player, Ranking, loadRules, shown, winChance } from "@madlab/racerank/algorithm";
import { replay } from "./benchmark.js";

const reference = ["default", "Defaults with age weighting off", {}];
const variants = [
  reference,
  ["field-equal", "Equal total weight for every field", {fieldExponent: 1}],
  ["field-full", "One game per opponent", {fieldExponent: 0}],
  ["newcomer-rd-100", "Starting uncertainty 100", {rating: {starting_rd: 100}}],
  ["newcomer-rd-350", "Starting uncertainty 350", {rating: {starting_rd: 350}}],
  ["newcomer-fixed", "Fixed starting rating of 1500", {rating: {newcomer_at_class_average: false}}],
  ["age-2", "Two-year age half-life", {rating: {age_half_life_years: 2}}],
  ["age-4", "Four-year age half-life", {rating: {age_half_life_years: 4}}],
  ["age-8", "Eight-year age half-life", {rating: {age_half_life_years: 8}}],
  ["volatility-uncapped", "Remove the volatility cap", {rating: {max_volatility: null}}],
  ["pull-none", "No pull toward 50%", {predict: {pull: 1, pull_per_100_uncertainty: 0}}],
  ["pull-fixed", "Fixed pull toward 50%", {predict: {pull_per_100_uncertainty: 0}}],
  ["displayed", "Rounded and capped display probability", {displayed: true}],
  ["practice-half", "Half weight for practice", {practiceWeight: 0.5}],
  ["practice-none", "Skip practice in training", {practiceWeight: 0}],
  ["each-main", "Train on separate mains", {training: "each-main"}],
];

function rankingVariant({rating, predict, fieldExponent = 0.5, displayed = false, practiceWeight = 1, anchor}) {
  const rules = loadRules(undefined, {rating: {age_half_life_years: null, ...rating}, ...(predict && {predict})});
  const rank = new Ranking(rules);
  const player = (id, date) => rank.players.has(id)
    ? rank.on(id, date, true)
    : new Player(rank.cfg.starting_rating, rank.cfg.starting_rd, rank.cfg.starting_volatility);
  return {
    snapshot(field, date) {
      const players = new Map(field.map(({id}) => [id, player(id, date)]));
      return {
        predicts(a, b) {
          const x = players.get(a), y = players.get(b);
          const probability = winChance(x.rating, x.rd, y.rating, y.rd, rules);
          return displayed ? shown(probability, rules) / 100 : probability;
        },
      };
    },
    observe(field, date, {practice}) {
      if (practice && practiceWeight === 0) return;
      // RaceRank already divides per-pair weight by sqrt(n - 1). The multiplier changes that exponent.
      rank.cfg.practice_weight = (field.length - 1) ** (0.5 - fieldExponent) * (practice ? practiceWeight : 1);
      rank.addEvent({date, practice: true, finish: field.map(row => [row.id, row.place])}, anchor);
    },
  };
}

export function studyRules(dataset, label) {
  const {races} = dataset;
  const days = [...new Set(races.map(race => race.day))];
  const evaluateFrom = days[Math.floor(days.length * 0.75)];
  const anchor = races.find(race => race.day === evaluateFrom).date;
  const cases = variants.map(([id, name, {training, ...settings}]) => {
    const {evaluation} = replay(races, {create: rankingVariant}, {...settings, anchor},
      {tuneFrom: evaluateFrom, evaluateFrom, training});
    return {id, name, evaluation};
  });
  return {dataset: {label, ...dataset.counts}, protocol: {days: days.length, holdoutFraction: 0.25}, cases};
}
