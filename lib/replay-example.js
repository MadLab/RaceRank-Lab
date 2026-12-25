import {replay, leagueInputs} from "./benchmark.js";
import {leagueModels} from "./models.js";
import {forecastModel} from "./benchmark-forecasts.js";
import {compareKickScore} from "./kickscore.js";
import {benchmarkTimeline} from "./benchmark-window.js";
import {exampleWindow} from "./example-windows.js";
import {replayHistory} from "./replay-history.js";
import {reportCounts} from "./report-counts.js";

export function replayExampleModel(races, model, params, options) {
  const implementation = model.id === "glicko2"
    ? replayHistory(forecastModel(model), races, params.history)
    : model;
  return replay(races, implementation, params, options);
}

// Replay every open racing model with the example's published settings.
export function replayExample(sport, data, settings, label, onModel) {
  if (data.races.some(r=>r.trainingOnly)) throw Error("Examples require finishing orders.");
  const {races} = leagueInputs(data.races);
  const plan = exampleWindow(sport, races);
  const timeline = benchmarkTimeline(races, plan);
  const tuneFrom = races[0].day;
  const evaluateFrom = races.find(r=>r.date >= plan.evaluation).day;
  const protocol = {training:"class-wide", days:timeline.phases.reduce((n,p)=>n+p.days,0),
    tuneFrom, evaluateFrom, evaluationRaces:timeline.phases[1].results, timeline};
  const models = leagueModels.map(model => {
    const params = settings[model.id];
    if (!params) throw Error("Missing settings for " + model.id);
    const {evaluation, diverged, fit} = replayExampleModel(races, model, params, {tuneFrom:evaluateFrom, evaluateFrom});
    const {id, label, version, source} = forecastModel(model);
    onModel?.(id);
    return {id, label, version, ...(source && {source}), settings:params, evaluation, ...(diverged && {diverged}), ...(fit && {fit})};
  });
  models.push(compareKickScore(data, evaluateFrom, models[0].evaluation));
  if (models.some(m=>m.evaluation.pairs !== timeline.pairs || m.evaluation.races !== protocol.evaluationRaces)) {
    throw Error("Every model must cover the same scored fields and pairs.");
  }
  return {schemaVersion:1, dataset:{label,...reportCounts(data.counts)}, protocol, models};
}
