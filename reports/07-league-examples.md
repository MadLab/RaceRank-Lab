# Real-data benchmarks

RaceRank Lab compares models on a specific set of results. These examples show why it helps to run the comparison on the league you want to predict.

| Competition | Results used | Later results scored | Most correct picks | Lowest log loss |
| --- | ---: | ---: | --- | --- |
| Formula 1, 2026 | 422 Grands Prix from 2006–2026 | 23 | RaceRank Pro, 80.90% | RaceRank Pro, 0.4282 |
| RC Racing | 1,332 class results | 252 | RaceRank Pro, 70.23% | RaceRank Pro, 0.5848 |
| World Rowing Championships, men's single sculls | 151 races | 41 | RaceRank Pro, 75.33% | RaceRank Pro, 0.5038 |
| 3×3 Speedcubing, championship finals | 24 finals | 6 | RaceRank Pro, 66.55% | RaceRank Pro, 0.6139 |
| 1,500 m Speed Skating, World Cup Division A | 55 races | 18 | RaceRank Pro, 76.12% | RaceRank Pro, 0.4924 |
| Speed Climbing, World Cup qualification | 32 fields | 8 | RaceRank Pro, 80.79% | RaceRank Pro, 0.4351 |
| 100 m Sprinting, National Athletics League | 251 fields | 61 | RaceRank Pro, 72.30% | RaceRank Pro, 0.5159 |
| 50 m freestyle, International Swimming League | 40 fields | 14 | RaceRank Pro, 85.12% | Whole-History Rating, 0.3236 |

Within each competition, all models predict the same later finishing orders. For rowing, speedcubing, speed skating, speed climbing, sprinting, and swimming, the earliest 40% of race days initialize the ratings, the next 35% tune the open models with multiple candidates, and the rest score their predictions. A higher accuracy means a model more often favored the racer who finished ahead. A lower log loss means it assigned better odds to the outcomes.

RaceRank Pro is [RacingRank](https://racingrank.com/)’s proprietary rating technology, professionally calibrated for individual disciplines. RacingRank offers custom league calibration by proposal. RaceRank Pro led accuracy and Brier score in all eight of these historical Lab comparisons and led log loss in seven. Mean accuracy was 75.92%, giving each discipline equal weight. Each comparison uses the same scored events for every model. Some RaceRank Pro editions used additional discipline-specific inputs.

- **RC Racing.** The test uses RC classes from one private anonymized archive. We fixed every open model’s settings before the final 20% of race days and scored 11,292 head-to-head predictions. RaceRank Pro led on accuracy, log loss, and Brier score. [Aggregate results](rc-tuned.json) · [Earlier open-model comparison](rc.json)
- **Formula 1.** For the open models, we used the 2006–2017 races to initialize ratings and 2018–2022 for development. The models then updated chronologically and scored the 23 Grands Prix in 2026. Every open model drew from the same F1DB source and used information available before each prediction. The test scores 3,580 comparisons among classified finishers. Across this single season, RaceRank Pro led on accuracy, log loss, and Brier score. [2026 aggregate results](f1-2026.json) · [Archived 2006–2025 comparison](f1.json)
- **Rowing.** Among open models, Bradley–Terry had the highest accuracy and narrowly led TrueSkill on Brier score. KickScore had the lowest log loss. The 41 scored races cluster within championship editions, and many fields share athletes. [Aggregate results](rowing.json)
- **Speedcubing.** Among open models, RaceRank and Glicko-1 tied on accuracy across the six scored finals. Their log loss differed by about 0.00003 across 930 pairwise predictions. [Aggregate results](cubing.json) · [World Cube Association source](https://www.worldcubeassociation.org/export/results)
- **Speed skating.** The test scores 3,304 pairwise predictions across 18 later World Cup Division A races. Among open models, Glicko-2 had the highest accuracy. Field-weighted Elo had the lowest log loss and Brier score. [Aggregate results](skating.json) · [ISU source](https://live.isuresults.eu/)
- **Speed climbing.** The test scores 10,280 pairwise predictions across eight later qualification fields. Among open models, Elo-MMR narrowly led field-weighted Elo on accuracy, log loss, and Brier score. The sample uses qualification rankings for athletes with valid timed ascents. [Aggregate results](climbing.json) · [World Climbing calendar](https://www.worldclimbing.com/calendar)
- **100 m sprinting.** The test scores 1,006 pairwise predictions across five meet days between August 2025 and September 2026. Among open models, Whole-History Rating led on accuracy. Bradley–Terry had the lowest log loss and Brier score. The models update men's and women's fields separately using finishing places. Thirty-four of the 285 official fields were omitted because their ranked finishers could not all be matched to distinct athlete IDs and recorded times. [Aggregate results](sprinting.json) · [National Athletics League results](https://data.opentrack.run/en-gb/o/GBR/NAL/)
- **50 m freestyle swimming.** The test scores 385 pairwise predictions across 14 individual fields on five later dates in the 2020 season. Models learn separately from the men's and women's results, and forecasts for the same date all use ratings from before that date. Among open models, KickScore led on accuracy. Whole-History Rating had the lowest log loss and Brier score. [Aggregate results](swimming.json) · [International Swimming League archive](https://isl.global/archives)

The standalone Glicko-2 entry uses its standard rating defaults, equal-weight head-to-head outcomes, and calendar-week updates. RaceRank is a separate entry with its own field weights, newcomer priors, and probability rules. The Lab estimates outcome probabilities from each model’s predicted field. Each race contributes equal weight to the headline scores.

SpringRank, Whole-History Rating and KickScore are precomputed for all eight racing examples and score the same evaluation fields as the other models. Each fits strictly earlier results before each day’s forecasts. The reports record the number of capped fits. KickScore reached its cap in one of 185 RC fits. [SpringRank and Whole-History Rating settings](../tools/offline/README.md) · [KickScore settings](../tools/kickscore/README.md)

[Run a league comparison on RaceRank Lab](https://madlab.github.io/RaceRank-Lab/#test) · [Sources and reproduction](../data/README.md)
