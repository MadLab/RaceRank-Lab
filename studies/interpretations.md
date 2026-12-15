# Comparing interpretations

Suppose Pro and Sport race separately. A club wants to see whether combining them for ratings improves forecasts. Choose the two original finish orders as the test. Train one case on separate classes, a second on separate fields in a shared rating pool, and a third on an explicitly combined ORR season. Every case then predicts the same within-class pairs. Combining the training fields cannot earn extra credit for invented cross-class outcomes.

## Try the included season

```sh
npm run study:interpretations -- studies/interpretations.json data/examples/kart-league.orr.zip --output result.json
npm run study:interpretations -- --replay result.json data/examples/kart-league.orr.zip
```

The [example recipe](interpretations.json) varies field weight. The first case is the baseline. The report records the recipe, software version, input fingerprints and aggregate scores. Keep the source collections with the recipe. Replay requires the same inputs and rejects a changed report.

## Supply a second interpretation

Save this as divisions.json. Pass the organizer season as the positional input and add `--source combined=combined.orr.zip`. Class IDs must match your files. Use the same stable participant references in both collections.

```json
{
  "version": 1,
  "id": "divisions",
  "question": "Which training fields best predict the separate finals?",
  "cases": [
    {"id": "separate"},
    {"id": "shared", "pools": {"pro": "open", "sport": "open"}},
    {
      "id": "combined",
      "source": "combined",
      "evaluationPools": {"pro": "open", "sport": "open"}
    }
  ]
}
```

A case without a source trains on the test collection. The optional `pools` map assigns training classes to rating pools. `evaluationPools` connects each test class to a differently named training pool. The same method compares a corrected record against an earlier edition. Use the accepted finishes for the common test and supply the earlier collection as an alternative training source. Resolve identities and select revisions before the study.

## Simultaneous fields and successive legs

A rating period groups fields from one event, round and pool. RaceRank observes the group in one update. Field IDs set a stable order inside that update. Same-day rounds retain their calendar order. The report distinguishes the number of fields from the number of periods.

In preselected inputs only, the optional classification extension `x-ore-period` sets a positive integer step within the round, starting at 1 by default. A qualifier or speed order shares the step of its finish. Use one `x-ore-attendance` setting for the whole round and pool. The default `period` counts each step as an appearance. With `round`, a second leg can change the rating while counting only one appearance across the legs.

For example, two separate qualifying heats feeding one final could train on two fields at step 1 and a single field at step 2. Each input field still needs an eligible order. The Lab does not generate the final or infer advancement.

Models implementing `observePeriod(races, date, {continueAttendance})` receive the complete group. Each race has its own `field`, `practice` flag and optional secondary order. With round attendance the flag is true after the first step. Models exposing only `observe` process individual fields in stable order. An explicit simultaneous group or continued attendance requires the period method.

## Independent speed or qualifying orders

With `selected: true`, set `includeSpeed` or `includeQualifying` to pass that order's full selected roster into training. A racer can post a time without entering the final. A standalone secondary order arrives at the adapter with `trainingOnly: true` and an empty `field`. It can train a forecast for the first finish on a later date.

For `rankingVariant`, choose the matching `speedWeight` or `qualifyingWeight`. Zero disables the order, including attendance for a standalone board. The report counts available training orders before later scored results in their pool, regardless of the model weight. When present, `training.speedOnly` and `training.qualifyingOnly` count the standalone subset.

## Forecast a different outcome

By default, `compareInterpretations` forecasts finish orders. To test which model predicts a later speed or qualifying board, keep the same cases and set `target.order` in the JavaScript API.

```js
const finish = compareInterpretations({target: {source}, cases});
const pace = compareInterpretations({target: {source, order: "speed"}, cases});
```

The choices are `"finish"`, `"speed"` and `"qualifying"`. Each study uses the chosen order's dates and full eligible roster for its evaluation pairs, first meetings and return histories. Standalone boards count even when a final is missing. Ordinary status filters still apply. A speed target never substitutes a qualifying board. The choice leaves each case's training options unchanged. To train a model on speed too, supply `includeSpeed: true` in its options and a positive model weight.

Check each report's dates and coverage before drawing conclusions. A faster lap and a better finish are different outcomes and can have different entrants. Compare models within each test.

## Test individual heats

Use `selected: true` only for trusted ORR inputs prepared by your selection code. A complete primary finish or official order can carry `x-ore-heats`, a list of `{session, heat, kind, weight, order}` objects. Each `order` contains at least two distinct `[participantRef, place]` pairs drawn from that field. Set `x-ore-finish-weight` to scale the overall finish, with 1 as the default. Zero keeps the finish available for evaluation while excluding it from training.

The default `x-ore-heat-mode` is `add`. With `replace`, RaceRank skips the overall comparison for each pair that met in a positive-weight race heat in that field. Practice and qualifying heats never displace an overall comparison. Speed stays independent. Each heat uses its own field size and weight. All fields in a period share one update and at most one appearance per entrant.

An injected model state must declare `supportsHeats: true` and read `heats`, `heatMode` and `finishWeight` from each race in `observePeriod`. Forecasts still use only earlier dates. When present, `training.heats` and `training.heatPairs` count positive-weight input orders and their unordered pairs before the last scored date for each pool. Repeated meetings count once per heat.

## Test signals alone and together

Use a factorial study to ask whether a signal improves forecasts by itself and whether it still helps when the model already uses other signals. In the JavaScript API, list each factor once and supply one case for every combination. Start with the empty baseline. The remaining cases can appear in any order.

```js
const factors = ["pace", "form"];
const cases = [[], ["pace"], ["form"], ["pace", "form"]].map(enabled => ({
  id: enabled.join("+") || "baseline",
  enabled,
  model,
  params: {usePace: enabled.includes("pace"), useForm: enabled.includes("form")}
}));
const report = compareInterpretations({target: {source}, factors, cases});
console.log(report.factorial.effects);
```

Here the model reads `usePace` and `useForm` in `create(params)`. The `enabled` list labels each case for comparison. Set the corresponding model parameters or training options yourself and keep other choices fixed.

Each effect reports the change in accuracy, log loss and Brier score when the named factor turns on. For pace in this example, `alone` compares pace with the baseline, `withOthers` compares pace plus form with form alone, and `average` weights both comparisons equally. A negative log loss difference means better forecasts.

Four factors require 16 cases and give eight paired comparisons per factor. The Lab averages scores across configurations on each scored date before resampling whole blocks of dates. Each field keeps its original weight. Every metric has a `difference` and a 95% `interval`, with `null` for the interval when only one block is available.

## Reading results

- Forecasts use only earlier dates. The default split reserves the last quarter of target dates. Set `evaluateFrom` to an exact later test date to change it. A separate training calendar can include extra races. Keep event IDs and dates consistent across editions.
- Accuracy, log loss and Brier score average untied pairs within each field and then weight fields equally. Lower losses are better. Probability ties earn half credit for accuracy. Calibration bins count pairs.
- Differences are the case minus the baseline. A 95% interval uses 4,000 fixed-seed resamples of blocks of scored dates. `blockDays` defaults to 14. A single block gives no interval.
- Opponents are repeat opponents if they met in the same test class on an earlier date. A pair counts as returning if either member last appeared more than `inactiveDays` ago, by default 183 days. Otherwise the pair counts as a debut if either is new, or recent if both have prior results. Ties contribute to meeting history.
- Each group averages only fields with qualifying pairs. Compare group coverage before interpreting a change in accuracy.

## Ranking quality

Two models can forecast similar results while producing very different leaderboards. Pass `quality: {}` to `compareInterpretations` to inspect the raw boards for every case. The example below uses the default thresholds and adds a display that deducts uncertainty and shows only recent competitors.

```js
import {compareInterpretations, rankingVariant} from "@madlab/racerank-lab/research";

const model = {create: rankingVariant};
const report = compareInterpretations({
  target: {source},
  cases: [
    {id: "reference", model},
    {id: "wider-prior", model, params: {rating: {starting_rd: 300}}}
  ],
  quality: {
    minimumPool: 30,
    topFraction: 0.1,
    followupDays: 180,
    idleDays: 365,
    thinStarts: 3,
    displays: [{
      id: "recent",
      explain(row, date) {
        const days = (Date.parse(date) - Date.parse(row.last_raced)) / 86400000;
        return {score: row.rating - row.uncertainty, active: days < 365};
      }
    }]
  }
});
console.log(report.cases.map(c => c.quality));
```

The observation window begins on `evaluateFrom` and closes the day before the final target date. Forecasting still includes that final date. The observer reads the same training periods as the forecasts, once per rating pool. A competitor in two pools counts in both.

- **Movement** uses absolute changes in raw rating after each period for previously rated entrants, including smaller pools. A continued leg counts when it changes the rating state. The median and 90th percentile interpolate between adjacent observations.
- **Debuts** count first rated appearances in a pool with at least `minimumPool` entrants after that day's racing. A secondary order can establish a rating. Each entrant must have a complete follow-up window. The raw board includes every rated entrant. Each display ranks only its active entrants. The top group takes the chosen fraction of each board, rounded up, including all ties at the cutoff.
- **Retention** is the share of top debutants also in the top group at the end of the follow-up day. They can lose a place and regain it. A return on that day counts. `noReturn` counts top debutants without a later start by that day. `stillTopNoReturn` counts those who also retained a top place.
- **Closing boards** pool top seats across qualifying pools, including pools that stopped racing. `thinShare` counts entrants with at most `thinStarts` appearances and `idleShare` counts those absent for at least `idleDays`. Each share uses that display's seats as its denominator. Empty denominators give `null`.
- **Cross-class debuts** appear in `cases[i].groups.crossClassDebut`. These are forecast pairs where someone is appearing in a target class for the first time after an earlier result in a different target class. The groups use original classes and preceding dates, including when a case trains classes together.

The JavaScript API accepts a private `quality.include(ref)` predicate for board membership. The filter leaves training and forecast targets intact. Choose the target collection separately when evaluating only verified finishes. Reports contain aggregate diagnostics and the supplied display IDs. Keep your callback code with the study for reproducibility.

Use a model with read-only snapshots and `standing(id)` returning `rating`, cumulative `events` and `last_raced` (null before the first rating). The observer consults the entrants in each period after learning it. Display callbacks receive a frozen numerical view with those fields and any `uncertainty`, `volatility`, `missed` and `effectiveStarts` values at the requested date. A weighted experience total in `effectiveStarts` must be finite and nonnegative. Thin histories always use the actual event count. Use pure callbacks. Additional board snapshots can increase runtime on large seasons.

## Integrate a rating engine

Import `compareInterpretations` and `compareStandings` from `@madlab/racerank-lab/research`. Each case supplies a fresh model with the same interface as `prepareStudy`. Use the engine's selected ORR records and selection options for each case.

```js
const result = compareInterpretations({
  target: organizer,
  strengthThreshold: 1500,
  cases: [
    {id: "separate", ...organizer, model, displays},
    {id: "combined", ...combined, model, evaluationPools: {pro: "open", sport: "open"}}
  ]
});
const movement = compareStandings(archive, current, {top: 10});
```

Each input contains `source` and optional `options`. Supply model settings as `params`. A strength threshold groups fields by the baseline's mean pre-race rating. It requires a numeric `snapshot.standing(id).rating`. Optional `displays` contain an ID and an `explain(standing, date)` function returning a finite score and a boolean active flag. These comparisons reuse the same model states and report accuracy and coverage for all, active-only and returning pairs.

Standings are arrays of pools with `pool` and `entries`. Each entry supplies `pilot`, `rating`, `score`, `active` and `position`. Use null positions for inactive entries. The comparison reports additions, removals, activity changes, rating and score movements, rank movements among shared active entries, top overlap including cutoff ties and reversals among untied pairs. Matching uses the pool and participant together. A change in pool membership counts as leaving one pool and joining another.

Equal scores share a place by default. A board with `ties: "consecutive"` numbers equal scores in stable participant ID order. Top membership and movement use the displayed positions. Pairs with equal scores in either snapshot never count as reversals.
