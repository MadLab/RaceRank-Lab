# How does TrueSkill predict race finishes?

We added TrueSkill to the same chronological comparison used for Glicko-2, field-weighted Elo, and OpenSkill Plackett–Luce. The historical test scored 99,194 pairs. The synthetic archive test scored 146,206 pairs. Each model predicted the same fields before seeing any results from that day. [Original benchmark protocol](01-model-comparison.md#what-we-held-fixed)

| Model | Historical log loss ↓ | Historical accuracy ↑ | Synthetic log loss ↓ | Synthetic accuracy ↑ |
|---|---:|---:|---:|---:|
| RaceRank Glicko-2 | **0.590** | **68.8%** | 0.520 | 75.9% |
| Field-weighted Elo | 0.599 | 67.7% | **0.488** | 75.8% |
| OpenSkill Plackett–Luce | 0.728 | 65.4% | 0.541 | 74.2% |
| TrueSkill | 0.663 | 68.1% | 0.507 | **76.6%** |

TrueSkill had the second-highest accuracy on the historical archive. Its log loss ranked third. Across its 44,991 historical pairings with at least 90% predicted confidence, TrueSkill gave the favorite a 97.7% chance on average and the favorite won 87.9% of the time.

On the synthetic archive, TrueSkill led on accuracy and Brier score. Elo led on log loss. The synthetic results show how the models behave under the [simulator's assumptions](../README.md#benchmark-the-synthetic-archive). This comparison averages all scored races. A newcomer study can measure how TrueSkill and Glicko-2 behave over the first few starts separately.

## How TrueSkill was run

The Lab imports `ts-trueskill` v5.1.0. Each racer is a team of one. The library learns from the whole ranked field, including ties, and supplies the pre-race probabilities of one racer's performance exceeding another's. The scoring code skips tied pairs for every model. [TrueSkill paper](https://www.microsoft.com/en-us/research/wp-content/uploads/2006/01/TR-2006-80.pdf) · [Upstream implementation](https://github.com/scttcper/ts-trueskill)

We used the library's default starting mean of 25, starting deviation of 25/3, dynamics parameter of 25/300, and draw probability of 10%. We tested performance noise `beta` values of 3, 25/6, and 6 on the earlier tuning window. Both archives selected 6 before scoring the held-out days.

The field-weighted Elo baseline uses the same pinned implementation as the original comparison. [Multiplayer Elo v0.1.0](https://github.com/MadLab/Multiplayer-Elo/tree/v0.1.0)

## Reproduce the synthetic comparison

```sh
npm ci
npm run synthetic -- --output synthetic-archive.orr.zip
npm run compare -- synthetic-archive.orr.zip --summary --label "Synthetic archive" --data-version synthetic-archive-v1 --output true-skill-report.json
```

The aggregate reports include the candidate settings, accuracy, Brier score, and calibration bins. [Historical archive](archive-summary.json) · [Synthetic archive](trueskill-synthetic-summary.json) · [Explore in the Lab](https://madlab.github.io/RaceRank-Lab/)
