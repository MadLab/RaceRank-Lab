# Real-data benchmarks

RaceRank Lab compares models on a specific set of results. These examples show why it helps to run the comparison on the league you want to predict.

| Competition | Results used | Later results scored | Most correct picks | Lowest log loss |
| --- | ---: | ---: | --- | --- |
| Formula 1, 2026 | 422 Grands Prix from 2006–2026 | 23 | RaceRank F1, 80.69% | RaceRank F1, 0.4287 |
| RC Racing | 1,332 class results | 252 | RaceRank RC, 70.09% | RaceRank RC, 0.5854 |
| World Rowing Championships, men's single sculls | 151 races | 41 | Bradley–Terry, 73.78% | KickScore, 0.5442 |
| 3×3 Speedcubing, championship finals | 24 finals | 6 | RaceRank and Glicko-1, 64.51% | RaceRank, 0.64504 |
| 1,500 m Speed Skating, World Cup Division A | 55 races | 18 | Glicko-2, 75.76% | Field-weighted Elo, 0.4932 |
| Speed Climbing, World Cup qualification | 32 fields | 8 | Elo-MMR, 79.15% | Elo-MMR, 0.4428 |
| 100 m Sprinting, National Athletics League | 251 fields | 61 | Bradley–Terry, 69.43% | Bradley–Terry, 0.5707 |
| 50 m freestyle, International Swimming League | 40 fields | 14 | Bradley–Terry, 83.59% | Bradley–Terry, 0.3294 |

Within each competition, all models predict the same later finishing orders. For rowing, speedcubing, speed skating, speed climbing, sprinting, and swimming, the earliest 40% of race days initialize the ratings, the next 35% tune the models with multiple candidates, and the rest score their predictions. A higher accuracy means a model more often favored the racer who finished ahead. A lower log loss means it assigned better odds to the outcomes.

- **RC Racing.** The test uses RC classes from one private anonymized archive. We fixed every model’s settings before the final 20% of race days and scored 11,292 head-to-head predictions. RaceRank RC led the open models on accuracy, log loss, and Brier score. [Aggregate results](rc-tuned.json) · [Earlier open-model comparison](rc.json)
- **Formula 1.** RaceRank F1 is a first-pass proprietary experiment from RacingRank that adapts data processing and ratings to F1. We used the 2006–2017 races to initialize ratings and 2018–2022 for development. The models then updated chronologically and scored the 23 Grands Prix in 2026. Every model drew from the same F1DB source and used information available before each prediction. The test scores 3,580 comparisons among classified finishers. Across this single season, RaceRank F1 led the open models on accuracy, log loss, and Brier score. [2026 aggregate results](f1-2026.json) · [Archived 2006–2025 comparison](f1.json)
- **Rowing.** Bradley–Terry had the highest accuracy and narrowly led TrueSkill on Brier score. KickScore had the lowest log loss. The 41 scored races cluster within championship editions, and many fields share athletes. [Aggregate results](rowing.json)
- **Speedcubing.** RaceRank and Glicko-1 tied on accuracy across the six scored finals. Their log loss differed by about 0.00003 across 930 pairwise predictions. [Aggregate results](cubing.json) · [World Cube Association source](https://www.worldcubeassociation.org/export/results)
- **Speed skating.** The test scores 3,304 pairwise predictions across 18 later World Cup Division A races. Glicko-2 had the highest accuracy. Field-weighted Elo had the lowest log loss and Brier score. [Aggregate results](skating.json) · [ISU source](https://live.isuresults.eu/)
- **Speed climbing.** The test scores 10,280 pairwise predictions across eight later qualification fields. Elo-MMR narrowly led field-weighted Elo on accuracy, log loss, and Brier score. The sample uses qualification rankings for athletes with valid timed ascents. [Aggregate results](climbing.json) · [World Climbing calendar](https://www.worldclimbing.com/calendar)
- **100 m sprinting.** The test scores 1,006 pairwise predictions across five meet days between August 2025 and September 2026. Bradley–Terry led on accuracy, log loss, and Brier score. The models update men's and women's fields separately using finishing places. Thirty-four of the 285 official fields were omitted because their ranked finishers could not all be matched to distinct athlete IDs and recorded times. [Aggregate results](sprinting.json) · [National Athletics League results](https://data.opentrack.run/en-gb/o/GBR/NAL/)
- **50 m freestyle swimming.** The test scores 385 pairwise predictions across 14 individual fields on five later dates in the 2020 season. Models learn separately from the men's and women's results, and forecasts for the same date all use ratings from before that date. Bradley–Terry led on accuracy, log loss, and Brier score. Its accuracy was less than a quarter of a percentage point ahead of OpenSkill in this short test. [Aggregate results](swimming.json) · [International Swimming League archive](https://isl.global/archives)

The standalone Glicko-2 entry uses its standard rating defaults, equal-weight head-to-head outcomes, and calendar-week updates. RaceRank is a separate entry with its own field weights, newcomer priors, and probability rules. The Lab estimates outcome probabilities from each model’s predicted field. Each race contributes equal weight to the headline scores.

Whole-History Rating and KickScore run offline for selected examples and score the same evaluation fields as the browser models. Both fit strictly earlier results before each day’s forecasts. Whole-History Rating uses a fixed iteration cap and reports the number of capped fits in its model row. Published KickScore fits converged at the recorded tolerance. [Whole-History Rating settings](../tools/offline/README.md) · [KickScore settings](../tools/kickscore/README.md)

[Run a league comparison on RaceRank Lab](https://madlab.github.io/RaceRank-Lab/#test) · [Sources and reproduction](../data/README.md)
