// Benchmark forecasts have a different contract from directional scores
// inside rating updates. Preserve the underlying models for direct studies.
import {models, leagueModels} from "./models.js";
import {stableTrueSkill} from "./stable-trueskill.js";

export function forecastModel(model) {
  if (!leagueModels.includes(model) && !models.includes(model)) return model;
  const standard = model.id === "standard-glicko2";
  const stable = model.id === "trueskill";
  const implementation = stable ? stableTrueSkill : model;
  return {
    ...model,
    version: stable ? stableTrueSkill.version : standard ? model.version + " / per race / symmetric forecast" : model.version,
    create(params = {}) {
      const settings = model.id === "glicko1" ? {c: 10, ...params} : params;
      const state = implementation.create(settings);
      return {...state, snapshot(...args) {
        const forecast = state.snapshot(...args);
        return {...forecast, predicts(a, b) {
          const p = forecast.predicts(a, b);
          // Each direction discounts only the opponent's uncertainty.
          // Give the two forecasts equal weight, including on a debut.
          const chance = standard ? 0.5 + (p - forecast.predicts(b, a)) / 2 : p;
          return Math.abs(chance - 0.5) <= 1e-12 ? 0.5 : chance;
        }};
      }};
    },
  };
}

export function checkCalendar(races) {
  let previous;
  for (const race of races) {
    if (!Number.isFinite(race.day) || (previous && race.day < previous.day)) {
      throw Error("Benchmark races must be in chronological order.");
    }
    if (previous && previous.date != null && race.date != null) {
      const sameDate = previous.date === race.date;
      if (previous.date > race.date || sameDate !== (previous.day === race.day)) {
        throw Error("Benchmark dates must agree with their day numbers.");
      }
    }
    previous = race;
  }
}
