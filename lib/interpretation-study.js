import {rounds} from "./orr.js";
import {freeze, studyInputs} from "./study-inputs.js";
import {asLearned, finishDay} from "./multi-day.js";
import {decisive} from "./race-data.js";
import {round, tally} from "./replay.js";
import {observePeriod, ratingPeriods} from "./periods.js";
import {pairedDifference, samples} from "./paired.js";
import {factorialPlan} from "./factorial.js";
import {qualityPlan, qualityObserver} from "./quality.js";

function check(value, message) {
  if (!value) throw Error(message);
}

function distinct(rows, label) {
  const ids = new Set();
  for (const row of rows) {
    check(typeof row?.id === "string" && row.id.trim() && !ids.has(row.id), "Missing or duplicate " + label + " ID.");
    ids.add(row.id);
  }
}

// Training and evaluation can have different calendars. Compare calendar dates,
// since two ORR collections need not share the same numeric day origin.
function eventDates(source) {
  const events = new Map();
  for (const {race, round, date, endDate} of rounds(source)) {
    if (!events.has(race.event.id)) events.set(race.event.id, new Map());
    const byClass = events.get(race.event.id);
    for (const id of round.classes?.length ? round.classes : [null]) byClass.set(id, date + "/" + endDate);
  }
  return events;
}

function checkDates(source, dates) {
  for (const [event, days] of eventDates(source)) {
    const original = dates.get(event);
    if (!original) continue;
    const all = new Set(original.values());
    for (const [id, date] of days) {
      // A transformed class can inherit a date only when the event is unambiguous.
      const expected = original.get(id) ?? (all.size === 1 ? [...all][0] : null);
      check(expected === date, "The same event has different or ambiguous dates in training and evaluation.");
    }
  }
}

// Within one comparison, cases often differ only in model settings. Share
// the immutable training calendar by source and options identity, never state.
function trainingCalendars(targetSource, start) {
  const dates = eventDates(targetSource);
  const sources = new Map([[targetSource, new Map()]]);
  return (source, options) => {
    if (!sources.has(source)) {
      checkDates(source, dates);
      sources.set(source, new Map());
    }
    const calendars = sources.get(source);
    if (!calendars.has(options)) {
      const races = asLearned(studyInputs(source, options).races);
      check(races[0].date < start, "Each case needs evidence before evaluation.");
      const periods = ratingPeriods(races);
      // studyInputs already freezes each race. Models also receive the group.
      for (const period of periods) {
        Object.freeze(period.races);
        Object.freeze(period);
      }
      calendars.set(options, {periods: Object.freeze(periods), available: new Set(races.map(r => r.pool))});
    }
    return calendars.get(options);
  };
}

function trainer(spec, target, calendar, classes, plan) {
  const {model, params = {}, source = target.source, options = target.options,
    evaluationPools = {}} = spec;
  check(typeof model?.create === "function", "Supply a model for each case.");
  const {periods, available} = calendar(source, options);
  check(evaluationPools && Object.getPrototypeOf(evaluationPools) === Object.prototype &&
    Object.keys(evaluationPools).every(key => classes.has(key)), "Unknown evaluation class.");
  const pools = new Map();
  const lastScored = new Map();
  for (const [id, end] of classes) {
    const pool = Object.hasOwn(evaluationPools, id) ? evaluationPools[id] :
      options?.pools && Object.hasOwn(options.pools, id) ? options.pools[id] : id;
    check(available.has(pool), "Map each evaluated class to a training pool using evaluationPools.");
    pools.set(id, pool);
    if (end && (!lastScored.has(pool) || end > lastScored.get(pool))) lastScored.set(pool, end);
  }
  const states = new Map();
  function state(pool) {
    if (!states.has(pool)) states.set(pool, model.create(structuredClone(params)));
    return states.get(pool);
  }
  const quality = plan && qualityObserver(plan);
  const training = {fields: 0, periods: 0, practice: 0, speed: 0, qualifying: 0};
  return {
    training, quality,
    predict({sourceClass, date}, lineup) {
      while (training.periods < periods.length && periods[training.periods].date < date) {
        const period = periods[training.periods++];
        const current = state(period.pool);
        quality?.before(current, period);
        observePeriod(current, period);
        quality?.after(current, period);
        for (const race of period.races) {
          training.fields++;
          // Count a secondary signal only where it could inform a later score.
          if (!(race.date < lastScored.get(race.pool))) continue;
          if (race.practice) training.practice++;
          if (race.speed) training.speed++;
          if (race.qualifying) training.qualifying++;
          if (race.trainingOnly) {
            const key = race.speed ? "speedOnly" : "qualifyingOnly";
            training[key] = (training[key] ?? 0) + 1;
          }
          for (const {order, weight} of race.heats ?? []) if (weight > 0) {
            training.heats = (training.heats ?? 0) + 1;
            training.heatPairs = (training.heatPairs ?? 0) + order.length * (order.length - 1) / 2;
          }
        }
      }
      return state(pools.get(sourceClass)).snapshot(lineup, date);
    },
  };
}

// A visible order is evaluated separately from the model's probabilities.
// Report coverage so that dropping hard-to-predict rows is visible.
function displayMetric() {
  let races = 0, pairs = 0, total = 0;
  return {
    field() {
      let n = 0, correct = 0;
      return {
        add(a, b, outcome) {
          n++;
          correct += a === b ? 0.5 : Number((a > b) === Boolean(outcome));
        },
        finish() {
          if (!n) return;
          races++;
          pairs += n;
          total += correct / n;
        },
      };
    },
    result: () => ({races, pairs, accuracy: races ? round(total / races) : null}),
  };
}

function metrics(keys, create) {
  const groups = keys.map(id => [id, create()]);
  return {
    field: () => Object.fromEntries(groups.map(([id, metric]) => [id, metric.field()])),
    result: () => Object.fromEntries(groups.map(([id, metric]) => {
      const {calibration, ...score} = metric.result();
      return [id, score];
    })),
  };
}

function experiment(spec, model, strength) {
  const {id, displays = []} = spec;
  distinct(displays, "display");
  const policies = displays.map(({id, explain}) => {
    check(typeof explain === "function", "Provide explain(state, date) for each display.");
    return {id, explain, scores: metrics(["all", "active", "returning"], displayMetric)};
  });
  const evaluation = tally(), days = new Map();
  const groups = metrics(["firstMeeting", "repeatMeeting", "returning", "debut", "recent",
    ...(model.quality ? ["crossClassDebut"] : []),
    ...(strength ? ["belowThreshold", "atOrAboveThreshold"] : [])], tally);
  function predict(race, lineup, reference) {
    const {date} = race;
    const snapshot = model.predict(race, lineup);
    const states = policies.length || reference ? lineup.map(({id}) => {
      check(typeof snapshot.standing === "function", "A display or field strength study needs standing(id).");
      return freeze(structuredClone(snapshot.standing(id)));
    }) : [];
    if (reference) check(states.every(row => Number.isFinite(row?.rating)), "Field strength needs finite baseline ratings.");
    const scores = policies.map(policy => ({
      fields: policy.scores.field(),
      rows: states.map(row => {
        const {active, score} = policy.explain(row, date);
        check(typeof active === "boolean" && Number.isFinite(score), "Invalid display score or activity.");
        return {active, score};
      }),
    }));
    const all = evaluation.field(), slices = groups.field();
    return {
      meanRating: reference ? states.reduce((sum, row) => sum + row.rating, 0) / states.length : null,
      add(i, j, outcome, meeting, absence, band, crossover) {
        const p = snapshot.predicts(lineup[i].id, lineup[j].id);
        all.add(p, outcome);
        slices[meeting].add(p, outcome);
        slices[absence].add(p, outcome);
        if (band) slices[band].add(p, outcome);
        if (crossover) slices.crossClassDebut.add(p, outcome);
        for (const {fields, rows} of scores) {
          const a = rows[i], b = rows[j];
          fields.all.add(a.score, b.score, outcome);
          if (a.active && b.active) fields.active.add(a.score, b.score, outcome);
          if (absence === "returning") fields.returning.add(a.score, b.score, outcome);
        }
      },
      finish() {
        for (const field of Object.values(slices)) field.finish();
        for (const {fields} of scores) for (const field of Object.values(fields)) field.finish();
        const total = all.finish();
        if (!total) return;
        if (!days.has(date)) days.set(date, {date, races: 0, pairs: 0, accuracy: 0, brier: 0, logLoss: 0});
        const day = days.get(date);
        day.races++;
        for (const key of Object.keys(total)) day[key] += total[key];
      },
    };
  }
  return {
    predict,
    testDays: () => [...days.values()],
    result: () => ({id, training: model.training, evaluation: evaluation.result(), groups: groups.result(),
      displays: policies.map(({id, scores}) => ({id, ...scores.result()})),
      ...(model.quality && {quality: model.quality.result()})}),
  };
}

// Histories describe the target contests. They are independent of the training
// interpretation and only advance once every field on the date has been scored.
function walk(races, start, cases, inactiveDays, threshold, quality) {
  const histories = new Map();
  const seen = quality && new Set();
  let pending = [];
  for (const [date, fields] of Map.groupBy(races, race => race.date)) {
    pending = pending.filter(({race, people}) => {
      if (finishDay(race) >= fields[0].day) return true;
      for (let i = 0; i < people.length; i++) {
        people[i].last = Math.max(people[i].last ?? -Infinity, finishDay(race));
        for (let j = i + 1; j < people.length; j++) people[i].met.add(people[j]);
      }
      if (seen) for (const {id} of race.field) seen.add(id);
      return false;
    });
    for (const race of fields) {
      if (!histories.has(race.sourceClass)) histories.set(race.sourceClass, new Map());
      const history = histories.get(race.sourceClass);
      const rows = [...race.field].sort((a, b) => a.id < b.id ? -1 : 1);
      const people = rows.map(({id}) => {
        if (!history.has(id)) history.set(id, {last: null, met: new Set()});
        return history.get(id);
      });
      pending.push({race, people});
      if (date < start) continue;
      const crossing = seen && rows.map(({id}, i) => people[i].last === null && seen.has(id));
      const lineup = freeze(rows.map(({id}) => ({id})));
      const predictions = cases.map((item, i) => item.predict(race, lineup, i === 0 && threshold !== undefined));
      const mean = predictions[0].meanRating;
      check(threshold === undefined || Number.isFinite(mean), "Field strength needs finite baseline ratings.");
      const band = threshold === undefined ? null : mean < threshold ? "belowThreshold" : "atOrAboveThreshold";
      for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
        if (rows[i].place === rows[j].place) continue;
        const a = people[i], b = people[j];
        const meeting = a.met.has(b) ? "repeatMeeting" : "firstMeeting";
        const absent = row => row.last !== null && race.day - row.last > inactiveDays;
        const absence = absent(a) || absent(b) ? "returning" :
          a.last === null || b.last === null ? "debut" : "recent";
        const outcome = Number(rows[i].place < rows[j].place);
        const crossover = crossing && (crossing[i] || crossing[j]);
        for (const p of predictions) p.add(i, j, outcome, meeting, absence, band, crossover);
      }
      for (const p of predictions) p.finish();
    }
  }
}

// Select the test outcome independently of what each case can learn.
// Never reclassify a board in the source or in a case's training history.
function targets({source, options, order = "finish"}) {
  if (order === "finish") return studyInputs(source, options).races.filter(r => !r.trainingOnly);
  check(order === "speed" || order === "qualifying", "Select finish, speed or qualifying as the target order.");
  const flags = {...options, includeSpeed: order === "speed", includeQualifying: order === "qualifying"};
  return studyInputs(source, flags, 1, order).races.map(r => ({
    sourceClass: r.sourceClass, date: r.date, day: r.day,
    ...(r.endDay !== undefined && {endDay: r.endDay, endDate: r.endDate}),
    field: r[order].map(([id, place]) => ({id, place})),
  }));
}

export function compareInterpretations({target, cases, evaluateFrom, blockDays = 14,
  inactiveDays = 183, strengthThreshold, quality, factors}) {
  check(Array.isArray(cases) && cases.length >= 2, "Compare at least two interpretations.");
  distinct(cases, "case");
  const factorial = factors === undefined ? null : factorialPlan(factors, cases);
  check(Number.isSafeInteger(blockDays) && blockDays > 0 && Number.isSafeInteger(inactiveDays) &&
    inactiveDays >= 0, "Use positive block days and nonnegative inactivity days.");
  check(strengthThreshold === undefined || Number.isFinite(strengthThreshold), "Invalid strength threshold.");
  const races = targets(target);
  const dates = [...new Set(races.map(r => r.date))];
  const start = evaluateFrom ?? dates[Math.floor(dates.length * 0.75)];
  // Training evidence can consist entirely of secondary orders before the first finish.
  check(dates.includes(start), "Select a " + (target.order ?? "finish") + " date after an earlier training day.");
  const plan = qualityPlan(quality, start, dates.at(-1));
  const calendar = trainingCalendars(target.source, start);
  const classes = new Map();
  for (const race of races) if (race.date >= start) {
    if (!classes.has(race.sourceClass)) classes.set(race.sourceClass, null);
    if (decisive(race)) classes.set(race.sourceClass, race.date);
  }
  const runs = cases.map(spec => experiment(spec, trainer(spec, target, calendar, classes, plan),
    strengthThreshold !== undefined));
  walk(races, start, runs, inactiveDays, strengthThreshold, plan);
  const scores = runs.map(run => run.testDays());
  const baseline = scores[0];
  check(baseline.length, "No untied target pairs to evaluate.");
  const resample = baseline.length > blockDays;
  return {
    protocol: {baseline: cases[0].id, evaluateFrom: start, through: dates.at(-1), scoredDays: baseline.length,
      blockDays, samples: resample ? samples : 0, inactiveDays, strengthThreshold: strengthThreshold ?? null,
      ...(target.order && target.order !== "finish" && {order: target.order}),
      ...(plan && {quality: {...plan.options, filtered: !!plan.include}})},
    cases: runs.map((run, i) => {
      const result = run.result();
      if (!i) return result;
      const testDays = scores[i];
      const diff = pairedDifference([{current: {testDays}, baseline: {testDays: baseline}}], "current", "baseline", blockDays);
      return {...result, versusBaseline: diff};
    }),
    ...(factorial && {factorial: factorial(scores, blockDays)}),
  };
}
