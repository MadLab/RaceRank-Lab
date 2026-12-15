import {reportCounts} from "./report-counts.js";
import {rankingVariant, ratingProfile} from "./racerank.js";
import {replay} from "./replay.js";
export {rankingVariant};

const reference = ["default", "Defaults with age weighting off", {}];
export const variants = [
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

export function studyRules(dataset, label) {
  const {races} = dataset;
  const days = [...new Set(races.map(race => race.day))];
  const evaluateFrom = days[Math.floor(days.length * 0.75)];
  const anchor = races.find(race => race.day === evaluateFrom).date;
  const profiles = {};
  const cases = variants.map(([id, name, {training, ...settings}]) => {
    profiles[id] = ratingProfile({...settings, anchor});
    const {evaluation} = replay(races, {create: rankingVariant}, {...settings, anchor},
      {tuneFrom: evaluateFrom, evaluateFrom, training});
    if (!evaluation.pairs) throw Error("No decisive comparisons in the held-out period.");
    return {id, name, evaluation};
  });
  return {dataset: {label, ...reportCounts(dataset.counts)}, protocol: {days: days.length, holdoutFraction: 0.25}, profiles, cases};
}
