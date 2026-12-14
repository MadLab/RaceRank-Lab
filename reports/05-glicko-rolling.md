# Can tuned RaceRank Glicko-2 beat Glicko-1 on later races?

The original comparison evaluated one held-out period and used the same starting uncertainty of 200 for both Glicko models. This follow-up uses three non-overlapping test windows and gives both models the same budget to tune starting uncertainty and the scale of uncertainty growth. It measures prediction quality under the Lab’s finish-order protocol. [Original Glicko comparison](04-glicko1.md)

## How the test works

- The first 40% of race days warm up the ratings. The next 15% select settings, and the 15% after that test them. The window rolls forward twice. When a new test window begins, the previous window is available for tuning. Settings are fixed within each test window. Ratings continue to learn as results arrive, after every prediction for that day has been made.
- Both models use the same classified finishes, newcomer prior rule, field weights, and probability formula. Each tries nine settings. Both try starting rating deviations of 150, 200, and 350. Glicko-1 tries inactivity growth constants of 5, 10, and 20. RaceRank Glicko-2 tries initial volatility of 0.035, 0.06, and 0.12, with RaceRank’s default `tau` of 0.5 held fixed. The two growth settings have different meanings and units in their respective formulas.
- Log loss selects settings and is the primary out-of-sample measure. It penalizes confident misses. We also report accuracy and Brier score. Each race gets equal weight. The reference RaceRank run uses starting deviation 200 and initial volatility 0.06 with the same finish-only replay and age weighting disabled.
- Difference intervals resample paired blocks of 14 consecutive race days within each test window, using 4,000 deterministic draws. The pairing keeps both models on the same outcomes. The intervals describe variation within these archives conditional on the selected settings. Recurring racers can still create dependence between blocks.
- The full historical run includes all 2,241 classified fields. A second run uses 1,945 fields the source marked eligible for rating. It excludes a field from both training and scoring if the event or field was marked ineligible. The three windows are defined over the remaining race days.

### Learning from past qualifying

The qualifying experiment adds an older qualifying order to the rating update after that day’s forecasts have been scored. It uses qualifying places as a proxy for pace. Forecasts still predict later finishing orders. Both Glicko models learn from the same prior finish and qualifying orders. Each tries four qualifying weights relative to the finishing order, from zero through full weight. Both use a starting deviation of 350 in this exploratory experiment. Glicko-1 uses `c` of 10 and RaceRank uses initial volatility 0.06 and `tau` of 0.5. The finish-only RaceRank reference in this experiment uses those same settings with zero qualifying weight.

## Results

| Test data and inputs | Scored fields | Tuned Glicko-1 accuracy | RaceRank accuracy | Tuned Glicko-1 log loss | RaceRank log loss | RaceRank reference log loss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All historical results, finish order | 1,051 | 68.358% | 68.370% | 0.591057 | 0.591239 | 0.592638 |
| Rating-eligible historical results, finish order | 873 | 68.013% | 67.972% | 0.592377 | 0.592475 | 0.592618 |
| Rating-eligible historical results, with qualifying | 873 | 69.178% | 69.174% | 0.583491 | 0.583336 | 0.591189 |
| Synthetic archive, finish order | 2,218 | 76.260% | 76.071% | 0.503222 | 0.505716 | 0.523248 |
| Synthetic archive, with qualifying | 2,218 | 76.461% | 76.387% | 0.492720 | 0.493865 | 0.517419 |

**Tuning alone did little on the rating-eligible archive.** Glicko-2’s log loss improved by 0.000143 over its reference settings. Its log loss was 0.000097 above tuned Glicko-1, with a paired interval from −0.000006 to +0.000199. On all classified historical fields the corresponding gap was +0.000182, with a paired interval from +0.000061 to +0.000303. Both models selected higher starting uncertainty repeatedly, but the eligible-field comparison gives little support for a default change.

**Past qualifying produced the largest historical gain.** Relative to the matched RaceRank reference with zero qualifying weight, it improved accuracy from 68.214% to 69.174% and reduced log loss by 0.007853. The paired intervals were +0.470 to +1.391 percentage points for accuracy and −0.011349 to −0.004405 for log loss. Given identical qualifying and finishing inputs, RaceRank had lower log loss than Glicko-1 in all three historical windows. Its pooled advantage was small, 0.000154, with a paired interval from −0.000274 to −0.000035 for RaceRank minus Glicko-1. Their accuracy differed by less than 0.01 percentage points.

### Why synthetic scores differ

The generator matches coarse distributions such as field sizes and race-day gaps. It creates racer strength, gradual improvement, attendance, and separate noisy performances for qualifying and finals. Qualifying also decides the starting groups in split finals. It has no explicit model for mechanical failures or abrupt changes in a racer’s setup or pace. On this seed, the models reached about 76% finish-only accuracy compared with about 68% in the historical archive. The synthetic archives are useful for reproducible experiments. Use eligible historical races to evaluate changes intended for real clubs. [Generator](../lib/synthetic-archive.js) · [Aggregate profile](../data/synthetic-profile.json)

### What to take back to the sites

Preserve qualifying or measured pace data through imports and ranking calculations. The measured gain is against a finish-only reference. For a site that already uses pace, evaluate the current configuration as the reference, including the site’s uncertainty cap, practice weights, and rating periods. Compare both predictions on later races and changes to the published leaderboards.

Both archives informed earlier exploratory studies. The chronological windows keep future results out of setting selection and forecasts, and the archives remain familiar to the researchers. A rule change promoted to the RaceRank default should also be checked against leaderboard behavior and later races from a club or season outside these archives.

## Reproduce the synthetic comparison

```sh
npm ci
npm run synthetic -- --output synthetic-archive.orr.zip
npm run study:glicko -- synthetic-archive.orr.zip --label "Synthetic archive" --output glicko-rolling.json
npm run study:glicko -- synthetic-archive.orr.zip --qualifying --label "Synthetic archive with qualifying" --output glicko-qualifying.json
```

The public results contain aggregate scores and selected settings for all five runs. [Aggregate results](glicko-rolling-results.json)
