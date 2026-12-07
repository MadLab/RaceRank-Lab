# Three real-data benchmarks

RaceRank Lab compares models on a specific set of results. These examples show why it helps to run the comparison on the league you want to predict.

| Competition | Results used | Later results scored | Most correct picks | Lowest log loss |
| --- | ---: | ---: | --- | --- |
| RC Racing | 1,332 class results | 336 | RaceRank, 68.08% | RaceRank, 0.5995 |
| Formula 1, 2006–2025 | 399 Grands Prix | 100 | Glicko-2, 77.98% | Glicko-2, 0.4652 |
| World Rowing Championships, men's single sculls | 151 races | 41 | TrueSkill, 72.07% | TrueSkill, 0.5688 |

Within each competition, all six models predict the same later finishing orders. The earliest 40% of race days initialize the ratings, the next 35% tune the models with multiple candidates, and the rest score their predictions. A higher accuracy means a model more often favored the racer who finished ahead. A lower log loss means it assigned better odds to the outcomes.

- **RC Racing.** The test uses RC classes from a private anonymized archive. It evaluates 17,697 head-to-head predictions and uses finishing order alone. RaceRank and Glicko-1 were close on both measures. [Aggregate results](rc.json)
- **Formula 1.** Finishing order reflects the driver and car together. Glicko-2 and Glicko-1 were close in this test. [Aggregate results](f1.json)
- **Rowing.** The 41 scored races cluster within championship editions, and many fields share athletes. The scores are descriptive for this archive and protocol. [Aggregate results](rowing.json)

The standalone Glicko-2 entry uses its standard rating defaults, equal-weight head-to-head outcomes, and calendar-week updates. RaceRank is a separate entry with its own field weights, newcomer priors, and probability rules. The Lab estimates outcome probabilities from each model’s predicted field. Each race contributes equal weight to the headline scores.

[Run a league comparison on RaceRank Lab](https://madlab.github.io/RaceRank-Lab/#test) · [Sources and reproduction](../data/README.md)
