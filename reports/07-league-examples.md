# Real-data benchmarks

Which model picks the winner most often? Which gives the best odds? The answers can differ. In Formula 1, Whole-History Rating made the most correct picks. Glicko-2 had the lowest log loss.

| Competition and scores | Results used | Scored | Highest accuracy | Lowest log loss |
| --- | ---: | ---: | --- | --- |
| [RC Racing](rc-tuned.json) | 1,332 | 252 | RaceRank Pro, 69.33% | RaceRank Pro, 0.5960 |
| [Formula 1, 2026](f1-2026.json) | 422 | 23 | Whole-History Rating, 80.39% | Glicko-2, 0.4377 |
| [Speed Climbing](climbing.json) | 32 | 8 | RaceRank Pro, 81.52% | RaceRank Pro, 0.4191 |
| [1,500 m Speed Skating](skating.json) | 55 | 18 | RaceRank Pro, 75.88% | Field-weighted Elo, 0.4932 |
| [World Rowing](rowing.json) | 151 | 41 | Glicko-2 and RaceRank Pro, 74.59% | RaceRank Pro, 0.5251 |
| [3×3 Speedcubing](cubing.json) | 24 | 6 | RaceRank Pro, 66.81% | RaceRank Pro, 0.6278 |
| [100 m Sprinting](sprinting.json) | 251 | 61 | RaceRank Pro, 70.06% | Bradley–Terry, 0.5707 |
| [50 m Freestyle](swimming.json) | 40 | 14 | KickScore, 84.86% | RaceRank Pro, 0.3107 |
| [Classical chess](chess.json) | 2,045 | 490 | TrueSkill, 55.71% | Whole-History Rating, 0.9900 |

## Reading the scores

Each racing prediction asks which of two classified competitors will finish ahead. We average the comparisons within a race, then give every race equal weight. We skip tied finishes when scoring. An even prediction earns half credit. Chess scores three possible outcomes per game, including draws.

Compare models within a row. The sports differ in field size, repeat participation and how much history the models have. Six speedcubing finals contain 930 comparisons, but many involve the same competitors. Small leads can change with the next event.

## What the models saw

Every model predicts the same fields before learning any results from that date. The models can learn from a scored result when predicting later dates. These are retrospective comparisons.

- **Climbing, skating, rowing, speedcubing, sprinting and swimming** use the earliest 40% of dates for initial ratings, the following 35% for choosing settings and the remaining dates for scoring.
- **Formula 1** uses 2006–2017 for initial ratings and 2018–2022 for development. Ratings continue to update through 2025. The 23 Grands Prix in 2026 provide 3,580 scored comparisons.
- **RC racing** scores the final 20% of dates across separate class pools. We reconstructed the private archive and reran every model on the same 11,292 scored comparisons. The field counts match the earlier archive, but some forecasts differ. Treat this as a new replay.
- **Chess** uses July–August 2026 for initial ratings. Every rating model uses the same formula for White’s advantage and draw probability, fitted separately on September–October. The 490 November games include 270 draws. Always predicting a draw gets 55.10% right.

## Model settings

Glicko-2 uses the standalone defaults and equal-weight comparisons. Each race updates the ratings. Simultaneous fields in a rating period share opening ratings. The Lab averages the two directional forecasts. The open RaceRank model uses its own field weights and newcomer settings.

RaceRank Pro is a proprietary model. Its precomputed scores use earlier results in each rating pool. For each racing sport, we selected a multiplier for the log odds from 0.8, 0.9, 1, 1.1 and 1.2 by lowest development log loss. This changes confidence while preserving the predicted winner. We fixed that multiplier before scoring. RC used the dates between the 40% and 80% cutoffs. Chess uses the same three-outcome calibration as the other rating models.

RC and chess use the JavaScript versions of Whole-History Rating and KickScore. The other examples use the Python references. In the RC replay, KickScore reached the iteration limit in 5 of 185 fits. The forecasts from those fits are included. Each linked report records its model versions and scores.

[Run a comparison](https://madlab.github.io/RaceRank-Lab/#test) · [Data and preparation](../data/README.md) · [History model settings](../tools/offline/README.md) · [KickScore settings](../tools/kickscore/README.md) · [Earlier RC comparison](rc.json) · [Earlier Formula 1 comparison](f1.json)
