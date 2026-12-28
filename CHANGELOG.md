# Changelog

## Unreleased

- Predict a multi-day race as of its first day and learn from it once its `date_end` has passed. The Lab learned it on the first day, so its result could inform forecasts for races held before it finished.
- Report when standard Glicko-2 ratings diverge. Fields of about 30 or more can push them past any plausible value.
- Report how many Whole-History Rating fits stopped at the iteration limit.
- Order tied racers by ID, so the order of rows in a file no longer changes TrueSkill ratings.

## 2026-12-17

- Read ORR 0.7 seasons and write new race and season files in that format. The [CSV importer](https://robertgentel.github.io/csv-to-orr/) uses the same default.
- Use eligible overall results once when a contest also lists division standings. A study can still select one division explicitly.
- Install Multiplayer Elo, SpringRank, Whole-History Rating and KickScore from npm. The [published comparisons](reports/07-league-examples.md) keep the settings and versions they were run with.

## 2026-12-15

- Added FPV racing to the sport examples and showed where each benchmark switches from learning to scored predictions.
- Updated the RaceRank Pro results and applied Glicko-2 updates after each race.
- Adjusted the chess calibration chart to show the range of probabilities the models actually predicted.

## 2026-12-14

- Added [reproducible studies](studies/README.md) for comparing rule interpretations and measuring ranking stability.
