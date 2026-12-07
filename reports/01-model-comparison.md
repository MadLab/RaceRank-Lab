# How well do three rating models predict racing results?

We replayed the same finish orders with RaceRank Glicko-2, field-weighted Elo, and OpenSkill Plackett–Luce. The benchmark asked each model to predict which of two classified racers would finish ahead given the racers in that field.

## The results

The archive contained 1,393 events and 2,252 class results. There were 2,241 fields with at least two classified racers. The later, held-out test covered 612 class results and 99,194 scored pairings. The public sample test covered 22 results and 841 pairings.

| Model | Archive log loss ↓ | Archive accuracy ↑ | Archive Brier ↓ | Sample log loss ↓ | Sample accuracy ↑ |
|---|---:|---:|---:|---:|---:|
| RaceRank Glicko-2 | **0.590** | **68.8%** | **0.202** | **0.554** | **72.6%** |
| Field-weighted Elo | 0.599 | 67.7% | 0.206 | 0.565 | 71.3% |
| OpenSkill Plackett–Luce | 0.728 | 65.4% | 0.226 | 0.728 | 71.8% |

Glicko-2 had the lowest log loss on both datasets. Elo came close on the archive. OpenSkill picked the sample winner ahead of Elo slightly more often, yet its probabilities produced higher loss. In the archive's highest-confidence bin, OpenSkill predicted its favorites would win **96.4%** of pairs and they won **86.7%**. In the same bin, Glicko-2 predicted **93.3%** and its favorites won **97.3%**. The calibration chart shows both patterns.

## What we held fixed

- Each model saw the same classified finishers, finishing places and ties. Practice results with usable finish orders also counted.
- The first 40% of days warmed up the ratings. The next 35% chose settings. The final days evaluated the selected settings. Results became available only after all forecasts for that day were made.
- Glicko-2 used RaceRank v0.2.0 with age weighting switched off for chronological evaluation. Elo divided its K factor by the square root of field size minus one. OpenSkill treated each racer as a team of one and used its two-racer win prediction for each evaluated pair. [RaceRank release](https://github.com/MadLab/RaceRank/tree/v0.2.0) · [RaceRank rating rules](https://github.com/MadLab/RaceRank/blob/main/docs/why.md#ratings)
- The Elo implementation is now available as a standalone package. Its specification explains the all-pairs update, field-size weight and prior work. [Multiplayer Elo specification](https://github.com/MadLab/Multiplayer-Elo/blob/v0.1.0/spec.md)
- Before a racer's first rated appearance, forecasts used each model's starting prior. When RaceRank added a newcomer after the forecast, it applied its usual class-average rule where available.
- We tested three settings per model. The selected archive settings were Glicko-2 tau 0.8, Elo K 64, and OpenSkill beta 6. The selected sample settings were tau 0.5, K 32, and beta 6.
- Reported accuracy, log loss and Brier scores average the pair scores within each race, then average across races. Calibration uses individual pairs. Ties remain in model updates and are skipped for accuracy and probability scoring.

This measures finishing order among the observed classified racers. Predicting who will enter, start or complete a race would be a different test. Results depend on the chosen archive, the racing rules and the parameter ranges. The sample report is fully reproducible from the public fixture. The historical input stays private and this repo includes its aggregate report.

## Reproduce the public comparison

```sh
npm ci
npm run compare -- --output sample-report.json
```

Open the generated report in the browser explorer to inspect where the models disagreed. See the [README](../README.md) for local build instructions. A follow-up can compare class-wide training with separate mains, using the same held-out class-wide finishes for scoring.
