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

## Reading results

- Forecasts use only earlier dates. The default split reserves the last quarter of finish dates. Set `evaluateFrom` to an exact later test date to change it. A separate training calendar can include extra races. Keep event IDs and dates consistent across editions.
- Accuracy, log loss and Brier score average untied pairs within each field and then weight fields equally. Lower losses are better. Probability ties earn half credit for accuracy. Calibration bins count pairs.
- Differences are the case minus the baseline. A 95% interval uses 4,000 fixed-seed resamples of blocks of scored dates. `blockDays` defaults to 14. A single block gives no interval.
- Opponents are repeat opponents if they met in the same test class on an earlier date. A pair counts as returning if either member last appeared more than `inactiveDays` ago, by default 183 days. Otherwise the pair counts as a debut if either is new, or recent if both have prior results. Tied finishes contribute to meeting history.
- Each group averages only fields with qualifying pairs. Compare group coverage before interpreting a change in accuracy.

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
