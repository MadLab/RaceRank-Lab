# How do Glicko-1 and Glicko-2 compare on racing results?

Glicko-1 joins the same chronological benchmark as the four existing models. The historical holdout scores 99,194 non-tied pairings. The synthetic archive holdout scores 146,206. Every model sees the same classified field and makes its forecasts before learning any results from that day. [Original benchmark protocol](01-model-comparison.md#what-we-held-fixed)

## Results

Accuracy measures how often the model favored the racer who finished ahead. Log loss also scores the probability the model assigned to the outcome, with a larger penalty for confident misses. Lower log loss is better.

| Model | Historical accuracy | Historical log loss | Synthetic accuracy | Synthetic log loss |
| --- | ---: | ---: | ---: | ---: |
| Glicko-1 | 68.80% | 0.5899 | 76.38% | 0.5045 |
| RaceRank Glicko-2 | 68.79% | 0.5897 | 75.88% | 0.5196 |
| TrueSkill | 68.06% | 0.6629 | 76.58% | 0.5074 |
| Field-weighted Elo | 67.67% | 0.5994 | 75.78% | 0.4880 |
| OpenSkill Plackett–Luce | 65.44% | 0.7281 | 74.15% | 0.5414 |

On the historical holdout, the Glicko models were nearly tied. Glicko-1 led accuracy by 0.0074 percentage points, and Glicko-2 had a 0.000205 advantage in log loss. On the synthetic holdout, Glicko-1 led Glicko-2 on both measures. TrueSkill had the highest synthetic accuracy, and Elo had the lowest synthetic log loss. The results describe these two archives and the settings tested.

## How the Lab ran Glicko-1

The Lab uses the original Glicko entry point in MadLab Glicko-2 v0.2.0. Both Glicko adapters start unrated entrants at 1500 in forecasts, use the current class average for newcomers when training and recent ratings are available, and start rating deviation at 200 with a cap of 350. They learn from one batch of head-to-head results per rated field, with pair weights scaled by the square root of the number of opponents. The Lab uses the same RaceRank function to convert their ratings and deviations to probabilities. [Glicko-1 source](https://github.com/MadLab/glicko2/blob/dbd565a3243b8cd908ccaf8d26c0d256629f899d/js/glicko1.js) · [RaceRank Glicko-2 source](https://github.com/MadLab/RaceRank/blob/8ef7a81859094da9a9fa3be338f39af1f5a203a1/js/racerank.js)

Glicko-1 adds uncertainty using a fixed constant `c`, once for each rated field and for each full intervening week without a result. It uses the classic Glicko rating update. Glicko-2 estimates a separate volatility for each racer. [Original Glicko method](https://www.glicko.net/glicko/glicko.pdf)

Settings were selected separately for each archive by log loss on the tuning window, before scoring the holdout. Glicko-1 tested `c` values of 5, 10, and 20 and selected 10 for the historical archive and 5 for the synthetic archive. Glicko-2 tested `tau` values of 0.3, 0.5, and 0.8. Both archives selected 0.8, with tuning-window log loss improvements over RaceRank's default of 0.5 of 0.000006 on historical results and 0.000012 on synthetic results. Those differences provide little reason to change RaceRank's default. [RaceRank defaults](https://github.com/MadLab/RaceRank/blob/8ef7a81859094da9a9fa3be338f39af1f5a203a1/rulesets/default.json)

## What the benchmark can tell us

Each archive contributes one chronological holdout. Pairings share racers and race days, so the pair counts measure how much the benchmark scored and cannot be treated as independent evidence. The whole-archive averages measure race-day forecasting. They can hide differences in how quickly ratings respond when a racer returns after a long break or their pace changes.

The rolling follow-up repeats the comparison across three chronological holdouts and estimates the uncertainty of the score differences using blocks of race days. Separate tests on returning racers and simulated seasons with known changes in skill can test how quickly ratings catch up. The synthetic result reflects the races produced by this generator. [Rolling Glicko benchmark](05-glicko-rolling.md)

The earlier RaceRank rule study gives a starting point. Raising newcomer rating deviation from 200 to 350 improved both accuracy and log loss on both archives. Giving each opponent full weight improved log loss but reduced accuracy, and changing the probability pull improved log loss while leaving the picks unchanged. Those were exploratory tests on these same archives. A direct follow-up should give both Glicko versions the same tuning opportunities and compare them on fresh races. [RaceRank rule sensitivity study](02-rule-sensitivity.md)

## Reproduce the synthetic comparison

```sh
npm ci
npm run synthetic -- --output synthetic-archive.orr.zip
npm run compare -- synthetic-archive.orr.zip --summary --label "Synthetic archive" --data-version synthetic-archive-v1 --output glicko1-report.json
```

The aggregate reports include candidate settings, accuracy, log loss, Brier score, and calibration bins. [Historical archive](archive-summary.json) · [Synthetic archive](glicko1-synthetic-summary.json) · [Explore the comparisons](https://madlab.github.io/RaceRank-Lab/)
