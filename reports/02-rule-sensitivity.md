# Which RaceRank rules affect finish predictions?

We changed one RaceRank rule at a time and measured predictions on later race days. This is an exploratory follow-up to the [model comparison](01-model-comparison.md). It tests how particular settings behave within Glicko-2.

## How we tested

- We replayed the first 75% of race days to build ratings and then scored the last 25%. Every race on a day was predicted before any results from that day updated the model. Each variant scored the same non-tied pairs of classified finishers. As in the model comparison, eligibility required at least two classified finishers, regardless of the source's unrated flag. Log loss weights each race equally. Lower is better.
- The reference uses RaceRank v0.2.0, tau 0.5 and finish orders alone. Age weighting is off in the reference. The class-average starting rule applies when a racer enters the rating state after a result. Forecasts for unrated entrants use the configured starting rating and uncertainty.
- For the age variants, we discounted earlier results according to their age on the first held-out day. Results as they arrived in the held-out window got full weight. This tests refreshing a rating history at the start of a prediction window.
- The historical archive is a single retrospective sample that also informed the earlier model comparison. The synthetic archive is independently seeded and draws broad characteristics from the historical archive. We compared fixed variants and made no changes to RaceRank's defaults.

The historical holdout had **612 scored fields and 99,194 pairings**. The synthetic holdout had **1,250 scored fields and 146,206 pairings**. These tables report log loss. Small differences are descriptive because this study gives no uncertainty intervals.

## Rating updates

| Variant | Historical log loss ↓ | Synthetic log loss ↓ |
|---|---:|---:|
| Reference | 0.5897 | 0.5196 |
| Equal total weight per racer in each field | 0.6144 | 0.5726 |
| One full game per opponent | 0.5894 | 0.5046 |
| Starting uncertainty 100 | 0.6000 | 0.5334 |
| Starting uncertainty 350 | 0.5867 | 0.5143 |
| Fixed starting rating of 1500 | 0.5901 | 0.5189 |
| Age half-life of two years | 0.5903 | 0.5338 |
| Age half-life of four years | 0.5900 | 0.5271 |
| Age half-life of eight years | 0.5898 | 0.5231 |
| Remove volatility cap | 0.5897 | 0.5196 |

**Field size.** Equal total weight per racer in each field hurt predictions in both archives. Giving every opponent one full game improved log loss slightly on the historical archive and by more on the synthetic archive. The historical difference from the square-root rule was 0.0003.

**Newcomers.** Starting uncertainty of 350 beat 200 and 100 in both archives on this metric. A fixed rating of 1500 and the class-average prior scored close to each other. These scores average everyone. A study of early starts would show how much each prior affects the racers it was designed for.

**Age and volatility.** The four-year half-life scored within 0.0004 of no age weighting on the historical archive. No age weighting led on the synthetic archive. Removing the volatility cap produced the same scores to the reported precision, so these results give little evidence about extreme cases where the cap might matter.

[RaceRank rating rules](https://github.com/MadLab/RaceRank/blob/main/docs/why.md#ratings)

## Race structure and practice

| Variant | Historical log loss ↓ | Synthetic log loss ↓ |
|---|---:|---:|
| Reference | 0.5897 | 0.5196 |
| Train on separate mains where available | 0.6006 | 0.5398 |
| Half weight for practice | 0.5919 | 0.5220 |
| Skip practice in training | 0.5961 | 0.5259 |

The class-wide history and full weight for practice scored better on both archives at predicting the compiled finishes.

Mains with at least two racers teach the model about that group. Singleton mains have no opponents. When multiple main labels are available, the split variant uses the labeled groups. Both variants predict class-wide published finishes, which can include placements set by qualifying into different mains. Practice-weight variants change training while the scored outcomes stay the same.

[RaceRank result rules](https://github.com/MadLab/RaceRank/blob/main/docs/why.md#results) · [RaceRank practice rules](https://github.com/MadLab/RaceRank/blob/main/docs/why.md#practice-nights)

## Prediction probabilities

| Variant | Historical log loss ↓ | Synthetic log loss ↓ |
|---|---:|---:|
| Reference | 0.5897 | 0.5196 |
| No pull toward 50% | 0.5893 | 0.4861 |
| Fixed pull toward 50% | 0.5885 | 0.4881 |
| Score the rounded and bounded display probabilities | 0.5908 | 0.5229 |

A fixed pull scored best on the historical archive. Leaving out the pull scored best on the synthetic archive. The display convention raised log loss on both archives compared with the underlying probabilities.

Removing the pull leaves the underlying uncertainty adjustment in the win-probability formula. The display experiment applies the library's whole-percent rounding and 10% to 90% bounds together.

[RaceRank prediction rules](https://github.com/MadLab/RaceRank/blob/main/docs/why.md#predictions)

## Open studies

| Decision | Study design and data needed |
|---|---|
| Speed versus finish, fastest single lap versus consecutive laps, timing flags | Compare against later finishes and independently reviewed lap traces. Include timing anomalies, missing laps and short practice runs. The current archive has lap counts and qualifying positions. |
| Race-day reading, qualifying, bump-ups, missed legs, non-starters and knockouts | Compare the derived finish orders and flags with organizer-confirmed orders. Report correction accuracy by case type. |
| Rating periods and returning racers | Compare explicit daily, weekly and longer update schedules. Score returning racers separately by time away. |
| Leaderboard uncertainty penalty and missed-race fade | Compare how stable the rankings are, how they order racers who return, and how often a few good results displace established leaders. |
| Visitor ratings | Use verified visitor and home-club labels. Compare later predictions for locals and visitors separately. |
| Championship points, dropped rounds and ties | Replay documented season schedules and points policies. Measure how each choice responds to missed rounds, field size, podium finishes and ties. |
| Title forecasts | Replay seasons at each round using only the schedule and standings known at the time. Check forecast probabilities against eventual champions. |
| Season awards | Use histories with reliable debut dates and eligible seasons. Measure how often the criteria change winners across plausible definitions of rookie, improvement and shared awards. |

## Reproduce the synthetic study

```sh
npm ci
npm run synthetic -- --output synthetic-archive.orr.zip
npm run study:rules -- synthetic-archive.orr.zip --label "Synthetic archive" --output rule-results.json
```

The runner writes aggregate scores and calibration bins. The historical archive stays private. [The aggregate results for both datasets](02-rule-sensitivity.json) include log loss, Brier score, accuracy and calibration for every variant.
