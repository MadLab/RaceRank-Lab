# Data behind the Lab

## Published comparisons

| Example | Source | Preparation |
| --- | --- | --- |
| Formula 1 · 2026 | [F1DB v2026.23.0](https://github.com/f1db/f1db/releases/tag/v2026.23.0), [CC BY 4.0](https://github.com/f1db/f1db/blob/v2026.23.0/LICENSE). | All models predict the same classified Grand Prix finishes. The 2026 races were held out of the open models’ development. Each open model could learn from a race after predicting it. The Lab publishes aggregate results for RaceRank Pro, RacingRank’s proprietary rating technology. |
| RC Racing | Anonymized private club archive. The Lab shares aggregate scores and counts. | All models are scored on the final 252 class results from an archive of 1,332 rating-eligible RC results. The Lab publishes aggregate results for RaceRank Pro. |
| World Rowing Championships · men’s single sculls | [CC0 Rowing World Championships archive](https://github.com/lindig/rowing-championships/tree/1a69e30c07c8b7c454e8aa28c5c13bd84ba40c79), derived from the [World Rowing Championship Pacing Profile Project](https://github.com/danichusfu/rowing_pacing_profiles). | Senior men’s single sculls at six World Championships between 2010 and 2017. Each field uses official race grouping and positions derived from recorded 2,000 m finish times. The Lab uses athlete and birthday to link records during preparation and ships only stable IDs and places. |
| 3×3 Speedcubing | [World Cube Association results](https://www.worldcubeassociation.org/export/results) | 24 world and continental 3×3 finals from 2014–2025. We used official finishing positions for competitors with a valid average, linked appearances by WCA ID, and gave each competition its published start date. The Lab publishes aggregate scores. |
| 1,500 m Speed Skating | [ISU Speed Skating Results](https://live.isuresults.eu/) · [Public results API](https://api.isuresults.eu/) | 55 World Cup Division A races from 2021–22 through 2025–26. Men's and women's races use separate rating pools. The benchmark uses official ranked finishes and publishes aggregate scores. |
| Speed Climbing | [World Climbing calendar](https://www.worldclimbing.com/calendar) · [Official result example](https://www.worldclimbing.com/events/ifsc-world-cup-chamonix-2025/results/index?discipline=speed&category=women) | 32 qualification fields at 16 senior speed World Cups from 2023 through 2025. Qualification ranks come from the official results for athletes with a valid timed ascent. The men's and women's fields use separate rating pools and each event uses its local opening date. The Lab publishes aggregate scores. |
| 100 m Sprinting | [National Athletics League results on OpenTrack](https://data.opentrack.run/en-gb/o/GBR/NAL/) · [OpenTrack ODbL policy](https://opentrack.run/philosophy/opendata.html) | 251 official timed fields across 19 meet days from 2022 to 2026. OpenTrack athlete IDs link appearances across meets. The 122 men's fields and 129 women's fields use independent rating pools. The Lab publishes aggregate scores. |
| 50 m freestyle swimming | [International Swimming League archive](https://isl.global/archives) · [Pinned research mirror of the ISL timing books](https://github.com/gpilgrim2670/Pilgrim_Data/tree/8db965987d84d32981c1db03dd5a3ecd17ff4e5f/ISL) | 40 short-course fields on 18 dates across the 2019 and 2020 seasons, with separate rating pools for the men's and women's races. The Lab uses official finishing positions, keeps ties, and excludes one disqualification. The published report contains aggregate scores and counts. |
| Classical chess | [Lichess Broadcasts](https://database.lichess.org/#broadcasts), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | 2,045 standard chess games from July–November 2026, with 490 November games scored. Each game has a long classical time control and reports a FIDE ID and a rating of at least 2300 for both players. Models forecast White win, draw, and Black win. [Methods and reproduction](#classical-chess) |

Race records from private club studies remain in the source workspace. Their published study reports contain aggregate statistics. Each public example and every published study stays within its own competition.

The speedcubing sample uses the competition IDs below. The WCA competition results endpoint is `/api/v0/competitions/{id}/results`. Keep event `333`, final round `f`, and average greater than zero. Use the published `pos` as the finishing place.

```text
Euro2014 AsianChampionship2014 WC2015 Euro2016 AsianChampionship2016 WC2017
Euro2018 AsianChampionship2018 SouthAmericanChampionship2018 WC2019
NAC2022 Euro2022 SAC2022 RubiksWCAAsianChampionship2022 WCAAfricanChampionship2022 OC2022
WC2023 NAC2024 SAC2024 Euro2024 RubiksWCAAfricanChampionship2024 RubiksWCAAsianChampionship2024 OC2024 WC2025
```

## Reproduce the named studies

Extract the split JSON data from the pinned F1DB release to reproduce the archived 2006–2025 finishing-order comparison. For rowing, download `race.csv` and `crew.csv` from the pinned CC0 archive. The importer writes the normalized dataset to your chosen local path.

```sh
node tools/import-public-results.mjs f1db /path/to/f1db/package/data --output /tmp/f1.orr.zip
npm run compare -- /tmp/f1.orr.zip --league --summary --label 'Formula 1 · 2006–2025'
node tools/import-public-results.mjs rowing /path/to/rowing-championships --output /tmp/rowing.orr.zip
npm run compare -- /tmp/rowing.orr.zip --league --summary --label "World Rowing · men's single sculls"
```

To reproduce the sprint comparison, save the JSON exports for the meets in the National Athletics League season catalogs. Each meet export is available at `https://data.opentrack.run/x/YYYY/GBR/nal-MEET/json/`. Save each as `YYYY--nal-MEET.json` in one directory. The importer links the ranked athletes by their assigned A/B team bib where needed. It retains official, finished men's and women's 100 m fields with at least two uniquely identified, timed finishers, and drops the whole field if any ranked place fails those checks. [2022](https://data.opentrack.run/en-gb/s/nal/2022/) · [2023](https://data.opentrack.run/en-gb/s/nal/2023/) · [2024](https://data.opentrack.run/en-gb/s/nal/2024/) · [2025](https://data.opentrack.run/en-gb/s/nal/2025/) · [2026](https://data.opentrack.run/en-gb/s/nal/2026/) · [Example meet export](https://data.opentrack.run/x/2025/GBR/nal-champ-n1/json/)

```sh
node tools/import-public-results.mjs sprinting /path/to/nal-meet-exports --output /tmp/nal.orr.zip
npm run compare -- /tmp/nal.orr.zip --league --summary --label '100 m Sprinting · National Athletics League' --data-version opentrack-nal-2022-2026-v1
```

For swimming, obtain the ISL timing books from the pinned mirror. The importer uses Python 3 and Poppler's `pdftotext`. It keeps the individual 50 m freestyle finals, excludes the separate skins events and relays, and uses the date printed on each timing page. It links appearances by normalized athlete names. We reconciled three spelling or given-name variants by hand and supplied them as a local JSON object mapping each variant to its canonical spelling. Keep the books, name mapping, and normalized data local. [Archive notes](https://pilgrim.netlify.app/post/dataset-of-all-isl-results-season-1-and-2/)

```sh
python3 tools/import-isl-swimming.py /path/to/Pilgrim_Data/ISL --aliases /path/to/local-aliases.json --output /tmp/isl.orr.zip
npm run compare -- /tmp/isl.orr.zip --league --summary --label 'Swimming · ISL 50 m freestyle' --data-version isl-scm-50-free-2019-2020-v1
```

Use your own results on the Lab page to run a local experiment with the eight open models. The published F1 study documents the 2026 comparison. The rowing archive has 151 fields across six championship editions, so the number of seasons matters when interpreting the scores. [Benchmark methods](../reports/07-league-examples.md)

### Classical chess

This is a comparison of rating models on a filtered broadcast archive. It captures tournament games whose metadata identifies a long classical time control and both players, and omits games without moves, variants, games marked online, and dates that disagree with the broadcast UTC date by more than one day. Matching date and FIDE IDs in both colors identify duplicates. The importer removes conflicting outcomes for a matching key. Rating tags select the cohort. The replay learns player strength from earlier results.

The comparison has 11 open models, RaceRank Pro, and two baselines. Standard Glicko-2, RaceRank, field-weighted Elo, OpenSkill, TrueSkill, Glicko-1, and Elo-MMR use their Lab defaults and treat each draw as a tied finish for the rating update. Bradley–Terry learns from draws as half-wins. SpringRank, Whole-History Rating, and KickScore update ratings on decisive games. Each open model's head-to-head strength estimates pass through the same three-outcome calibration formula, and every row is scored on all 490 November games. A Davidson-style softmax fits rating scale, White advantage, and draw weight on September–October predictions, after a July–August warm-up. The calibration stays fixed in November. The rating models still learn from completed dates, with every game on a date predicted before any result from that date is processed. The always-draw and earlier-outcome-rate baselines show how much the draw frequency explains.

Accuracy scores the most likely outcome, sharing credit across ties. Log loss averages the negative log probability of the actual outcome. Categorical Brier score sums the squared errors of the three probabilities, giving a 0–2 range. The report's decisive accuracy compares White versus Black probability on games with a winner. Every game has equal weight. The November holdout includes 132 White wins, 270 draws, and 88 Black wins.

Download the five July–November 2026 archives and their `sha256sums.txt` from Lichess. The importer requires Python 3.11+ and `zstd`. Keep archives and normalized rows local. The report contains only aggregate scores and source metadata. [Monthly archives](https://database.lichess.org/broadcast/)

```sh
python3 tools/import-lichess-broadcast.py /path/to/archives /tmp/chess-2026.orr.zip
node tools/compare-chess.mjs /tmp/chess-2026.orr.zip /tmp/chess-report.json
```

This command reproduces seven of the open models and both baselines. The published report also holds aggregate scores for Bradley–Terry, SpringRank, Whole-History Rating, KickScore, and RaceRank Pro.

The chess report data is derived from Lichess Broadcasts and shared under CC BY-SA 4.0. [Source and attribution](https://database.lichess.org/#broadcasts) · [License](https://creativecommons.org/licenses/by-sa/4.0/)
