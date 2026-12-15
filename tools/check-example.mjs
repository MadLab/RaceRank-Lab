import assert from "node:assert/strict";

const unit = value => Number.isFinite(value) && value >= 0 && value <= 1;
const keys = (record, expected) => assert.deepEqual(Object.keys(record).sort(), expected.split(" ").sort());

// Published examples include one precomputed model. Only aggregate metrics and
// the public evaluation settings belong in its row.
export function checkExample(report) {
  const {models, protocol} = report;
  const chess = protocol.outcomes === "chess-wdl";
  const {timeline} = protocol;
  assert.ok(timeline, "Missing benchmark timeline");
  if (!chess) {
    keys(report, "schemaVersion dataset protocol models");
    keys(report.dataset, "label events fields usable withoutResults");
    keys(protocol, "training days tuneFrom evaluateFrom evaluationRaces timeline");
    for (const model of models) {
      keys(model.evaluation, "races pairs accuracy logLoss brier calibration");
      for (const bin of model.evaluation.calibration) keys(bin, "confidenceFrom pairs confidence accuracy");
    }
  }
  assert.equal(timeline.unit, chess ? "game" : "day");
  const {phases, pairs, previouslySeenPairs, rematches} = timeline;
  assert.deepEqual(phases.map(p => p.kind), ["learn","predict"]);
  assert.equal(phases.reduce((sum,p)=>sum+p.results,0), report.dataset.usable);
  assert.equal(phases[1].results, protocol.evaluationRaces);
  if (chess) {
    assert.equal(protocol.warmupGames, 0);
    assert.equal(phases[0].results, protocol.calibrationGames);
    assert.equal(phases[0].firstDate, protocol.calibrationFrom);
    assert.ok(phases[0].lastDate < protocol.evaluateFrom && protocol.evaluateFrom <= phases[1].firstDate);
  } else {
    assert.equal(phases.reduce((sum,p)=>sum+p.days,0),protocol.days);
    assert.ok(protocol.tuneFrom < protocol.evaluateFrom);
  }
  for (const [i,p] of phases.entries()) {
    assert.ok(Number.isSafeInteger(p.results) && Number.isSafeInteger(p.days) && p.days>0 && p.days<=p.results);
    if (timeline.relativeDates) {
      assert.ok(!("firstDate" in p) && !("lastDate" in p));
    } else {
      for (const date of [p.firstDate,p.lastDate]) assert.equal(new Date(date).toISOString().slice(0,10),date);
      assert.ok(p.firstDate <= p.lastDate && (!i || phases[i-1].lastDate < p.firstDate));
      if (!chess) {
        const day = (Date.parse(p.firstDate) - Date.UTC(2000,0,3)) / 86400000;
        assert.equal(day, i === 0 ? protocol.tuneFrom : protocol.evaluateFrom);
      }
    }
  }
  assert.ok([pairs,previouslySeenPairs,rematches].every(Number.isSafeInteger));
  assert.ok(0<=rematches && rematches<=previouslySeenPairs && previouslySeenPairs<=pairs);
  assert.equal(pairs,models[0].evaluation.pairs,"Timeline pair count");
  assert.equal(new Set(models.map(m => m.id)).size, models.length, "Duplicate benchmark entry");
  const pro = models.filter(m => m.id.startsWith("racerank-pro"));
  assert.equal(pro.length, 1, "Expected one RaceRank Pro result");
  const [row] = pro;
  keys(row, "id label version settings evaluation");
  assert.equal(row.id, "racerank-pro");
  assert.equal(row.label, "RaceRank Pro");
  assert.equal(row.version, "2");
  const {settings, evaluation} = row;
  keys(settings, chess ? "inputs precomputed calibration" : "inputs precomputed logOddsScale");
  assert.equal(settings.inputs, "results");
  assert.equal(settings.precomputed, true);
  if (chess) assert.equal(settings.calibration, "chess-wdl");
  else assert.ok(Number.isFinite(settings.logOddsScale) && settings.logOddsScale > 0);

  keys(evaluation, "races pairs accuracy logLoss brier calibration" + (chess ? " decisiveAccuracy outcomes" : ""));
  assert.equal(evaluation.races, protocol.scoredRaces ?? protocol.evaluationRaces);
  assert.ok(Number.isSafeInteger(evaluation.pairs) && evaluation.pairs > 0);
  for (const model of models) {
    assert.equal(model.evaluation.races, evaluation.races, model.id + " field count");
    assert.equal(model.evaluation.pairs, evaluation.pairs, model.id + " pair count");
    if (chess) assert.deepEqual(model.evaluation.outcomes, evaluation.outcomes);
  }
  if (chess) {
    keys(evaluation.outcomes, "white draw black");
    const counts = Object.values(evaluation.outcomes);
    assert.ok(counts.every(n => Number.isSafeInteger(n) && n >= 0));
    assert.equal(counts.reduce((sum, n) => sum + n, 0), evaluation.races);
    assert.ok(unit(evaluation.decisiveAccuracy));
  }
  assert.ok(unit(evaluation.accuracy));
  assert.ok(Number.isFinite(evaluation.brier) && evaluation.brier >= 0 && evaluation.brier <= (chess ? 2 : 1));
  assert.ok(Number.isFinite(evaluation.logLoss) && evaluation.logLoss >= 0);
  let total = 0;
  for (const bin of evaluation.calibration) {
    keys(bin, "confidenceFrom pairs confidence accuracy");
    assert.ok(unit(bin.confidenceFrom) && Number.isSafeInteger(bin.pairs) && bin.pairs >= 0);
    for (const value of [bin.confidence, bin.accuracy]) assert.ok(bin.pairs ? unit(value) : value === null);
    total += bin.pairs;
  }
  assert.equal(total, evaluation.pairs);
}
