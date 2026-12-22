# Real-data benchmarks

How well do earlier results predict the next race? Each example marks when scoring starts. The Lab predicts every matchup on a date before learning any result from that date.

| Competition and scores | Total results | Scored | Scored dates | Comparisons | Highest accuracy | Lowest log loss |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| [RC Racing](rc-tuned.json) | 1,332 | 252 | 136 | 11,292 | RaceRank Pro, 69.86% | RaceRank, 0.5911 |
| [FPV Racing · repeat competitors](fpv.json) | 686 | 131 | 98 | 4,980 | RaceRank Pro, 87.11% | RaceRank Pro, 0.3399 |
| [Formula 1 · 2023–2026](f1-2023-26.json) | 422 | 93 | 93 | 14,085 | RaceRank Pro, 79.04% | RaceRank Pro, 0.4538 |
| [Speed Climbing · World Cup Qualification](climbing.json) | 210 | 46 | 23 | 62,942 | RaceRank Pro, 80.70% | RaceRank Pro, 0.4305 |
| [Speed Skating · 1,500 m World Cup](skating.json) | 91 | 22 | 12 | 4,064 | RaceRank Pro, 76.35% | RaceRank, 0.4828 |
| [World Rowing Championships · single sculls](rowing.json) | 237 | 108 | 13 | 1,273 | RaceRank Pro, 78.52% | RaceRank Pro, 0.4643 |
| [3×3 Speedcubing · championship finals](cubing.json) | 42 | 12 | 12 | 1,650 | RaceRank Pro, 66.11% | RaceRank, 0.6438 |
| [100 m Sprinting · National Athletics League](sprinting.json) | 251 | 107 | 8 | 1,702 | RaceRank Pro, 70.11% | RaceRank Pro, 0.5748 |
| [Swimming · ISL 50 m freestyle](swimming.json) | 76 | 36 | 18 | 992 | RaceRank Pro, 77.65% | KickScore, 0.4720 |
| [Classical chess · rated tournament games](chess.json) | 2,795 | 1,201 | 84 | 1,201 | Field-weighted Elo, 52.37% | Bradley–Terry, 1.0023 |

## Reading the scores

A racing prediction asks which of two classified competitors will finish ahead. The task assumes the classified field is known. It does not predict who will start or retire. We average the comparisons in a field, give each field equal weight, skip tied places when scoring and give an even forecast half credit. A chess game is one prediction with three possible outcomes.

Compare scores within a sport. Thousands of pairs can come from a handful of meet dates. In sprinting, 107 scored fields come from eight dates. In speedcubing, both competitors had an earlier result in only 592 of 1,650 scored pairs. Those examples test how models handle newcomers. A small lead can disappear on a different schedule.

FPV Racing focuses on established competitors. We selected all 143 pilots with at least 20 distinct race days in the same pool before September 1, 2024. We kept only those pilots in every period and required two different finishing places per field. Of the 143, 98 appeared in scored fields. All 4,980 scored pairs had prior results and 4,680 were rematches. This measures predictions among frequent competitors. It tells us little about newcomers.

## Scoring windows

Each sport has one cutoff for all models. The bar widths show how many competition dates fall on each side.

- **Learn** covers every earlier result. To compare settings, we predict each date using only the results available before that date. Models with fixed settings use this history to establish ratings.
- **Predict** covers the later results that count toward the scores. Settings stay fixed within each run. The models predict the full day, then update ratings before the next date. We compare RaceRank runs on these same Predict dates.

| Sport | Learn | Predict |
| --- | --- | --- |
| RC Racing | First 540 race days | Final 136 race days |
| FPV Racing | June 2016–August 2024 | September 2024–December 2026 |
| Formula 1 | 2006–2022 | 2023–2026 |
| Speed climbing | 2008–2022 | 2023–2026 |
| Speed skating | 2017–18 to 2023–24 | 2024–25 and 2025–26 |
| World Rowing | 2010, 2011, 2013 and 2014 | 2015 and 2017 |
| Speedcubing | 2003–2022 | 2023–2026 |
| Sprinting | 2022–2024 | 2025–2026 |
| Swimming | 2019–2020 | 2021 |
| Chess | March–August 2026 | September–November 2026 |

Both competitors count as experienced when each has appeared on an earlier date in the same rating pool. A rematch requires an earlier appearance together in the same field. Fields on the same date never count toward one another's history.

## Model settings

RaceRank and [RaceRank Pro](https://racerank.ing/) are tuned individually for each sport, with the highest-accuracy configurations retained. Other models use their published benchmark settings.

**Which results count toward ratings?** A model can predict a finish and still give that result no weight when updating its ratings. The FPV example measures field size after filtering to repeat competitors. Pro used at least three of those competitors for an update and RaceRank used at least four. Both predicted all 131 scored fields, including the 18 with only two members of the sample. The original races could have many more entrants.

For Formula 1 and rowing, RaceRank starts each calendar year by replaying the previous one and two calendar years, respectively. For sprinting, it updates ratings from fields of four or more. The scoring calendar stays the same for every model.

The open RaceRank settings include field weights, starting estimates and a confidence multiplier on the log odds. That multiplier preserves the predicted winner. Standard Glicko-2 gives each head-to-head result equal weight and averages the two directional forecasts. Simultaneous fields in one rating period share opening ratings. All racing models receive earlier finishing orders in the same pool. No qualifying or equipment data enter these comparisons.

The examples include aggregate results for proprietary models. Uploaded seasons run the open models. The JavaScript implementations of Whole-History Rating, SpringRank and KickScore run on all ten examples. KickScore reached its fitting limit in 5 of 185 RC fits, 2 of 98 FPV fits, 10 of 46 climbing fits and 1 of 22 skating fits. The predictions from those fits are included.

Chess models learn the probabilities of a White win, draw or Black win using the same three-outcome calibration method. The two baselines predict a draw every time or use earlier outcome frequencies. [Chess scoring and sources](../data/README.md#classical-chess)

[Run a comparison](https://madlab.github.io/RaceRank-Lab/#test) · [Data and reproduction](../data/README.md) · [Calendar definitions](../lib/example-windows.js) · [Archived 2026 F1 comparison](f1-2026.json)
