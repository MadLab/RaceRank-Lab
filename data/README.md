# Data behind the Lab

## Published comparisons

Learn uses all eligible results before the scoring boundary. Predict starts at that boundary. Models predict all fields or games on a date before learning those results, then update their ratings for later dates. Model settings and any probability calibration stay fixed throughout Predict.

To reproduce the open entries, run `node tools/replay-example.mjs SPORT FILE.orr.zip` with the matching archive. This uses the settings in the report, including the rules for which results update a rating.

| Example | Source | Preparation | Learn | Predict |
| --- | --- | --- | --- | --- |
| RC Racing | Anonymized private club archive | The reconstructed calendar preserves time intervals on an offset origin. | 1,080 class results on the first 540 race days | 252 class results on the final 136 race days |
| FPV Racing | Private FPVRank finish archive | The cohort includes pilots with at least 20 distinct finish days in the same pool before September 1, 2024. Both periods use that cohort. | 555 fields from June 2016 through August 2024 | 131 fields from September 2024 through December 2026 |
| Formula 1 · 2023–2026 | [F1DB v2026.23.0](https://github.com/f1db/f1db/releases/tag/v2026.23.0) · [CC BY 4.0](https://github.com/f1db/f1db/blob/v2026.23.0/LICENSE) | Classified Grand Prix finishes | 329 races in 2006–2022 | 93 races in 2023–2026 |
| Speed Climbing | [World Climbing calendar](https://www.worldclimbing.com/calendar) · [Official result example](https://www.worldclimbing.com/events/ifsc-worldcup-s-trento-ita-2008/results/index?discipline=speed&category=men) | Official speed qualification at 105 senior World Cups and World Climbing Series meets. The importer uses the local opening date, keeps valid timed performances, and gives men's and women's fields separate pools. | 164 fields in 2008–2022 | 46 fields in 2023–2026 |
| 1,500 m Speed Skating | [ISU Speed Skating Results](https://live.isuresults.eu/) · [Public results API](https://api.isuresults.eu/) | Senior World Cup Division A. Stable ISU athlete IDs link official ranked finishes in separate men's and women's pools. | 69 fields in 2017–18 through 2023–24 | 22 fields in 2024–25 and 2025–26 |
| World Rowing Championships · single sculls | [CC0 Rowing World Championships archive](https://github.com/lindig/rowing-championships/tree/1a69e30c07c8b7c454e8aa28c5c13bd84ba40c79) · [World Rowing Championship Pacing Profile Project](https://github.com/danichusfu/rowing_pacing_profiles) · [Pinned timing-sheet transcription](https://github.com/danichusfu/rowing_pacing_profiles/blob/2ceb8a6f7bd092abc9e78fc8f35b4da89b29418c/rowing_world_championships.csv) | Senior open-weight 2,000 m fields in separate men's and women's single-scull pools. The importer matches timing-sheet dates and links athlete records by name and birth date before assigning stable IDs. | 129 fields in 2010, 2011, 2013 and 2014 | 108 fields in 2015 and 2017 |
| 3×3 Speedcubing | [World Cube Association results](https://www.worldcubeassociation.org/results) · [December 15, 2026 results export](https://exports.worldcubeassociation.org/results/WCA_export_v2_349_20261215T003016Z.tsv.zip) | World and continental finals. The sample uses official places for competitors with a valid average, links appearances by WCA ID, and uses published competition start dates. | 30 finals in 2003–2022 | 12 finals in 2023–2026 |
| 100 m Sprinting | [National Athletics League results on OpenTrack](https://data.opentrack.run/en-gb/o/GBR/NAL/) · [OpenTrack ODbL policy](https://opentrack.run/philosophy/opendata.html) | Official timed fields, with separate men's and women's pools. OpenTrack athlete IDs link appearances across meets. | 144 fields on 11 days in 2022–2024 | 107 fields on eight days in 2025–2026 |
| 50 m freestyle swimming | [International Swimming League archive](https://isl.global/archives) · [Pinned 2019 and 2020 timing books](https://github.com/gpilgrim2670/Pilgrim_Data/tree/8db965987d84d32981c1db03dd5a3ecd17ff4e5f/ISL) · [2021 Omega Timing exports](https://www.omegatiming.com/sports-timing-live-results?year=2021) | Individual short-course finals in separate men's and women's pools. The importer uses official session dates and classified places, retaining ties. | 40 finals in 2019–2020 | 36 finals in 2021 |
| Classical chess | [Lichess Broadcasts](https://database.lichess.org/#broadcasts) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | Games from the January–November 2026 broadcast archives with a long classical time control, a FIDE ID and a rating of at least 2300 for each player. [Methods and reproduction](#classical-chess) | 1,594 games from March 16 through August 31, 2026 | 1,201 games in September–November 2026 |

Race records from private RC and FPV studies remain in the source workspace. Only aggregate statistics appear in the published reports. Each benchmark uses a separate competition archive. [Scores and benchmark methods](../reports/07-league-examples.md) · [Calendar definitions](../lib/example-windows.js)

The speedcubing information is based on competition results owned and maintained by the World Cube Association, published as of December 15, 2026. The importer selects completed world and continental championships in the pinned export and keeps event `333`, final round `f` and a positive average. It uses the published finishing position. [World Cube Association results export](https://www.worldcubeassociation.org/export/results)

The earlier 24-final speedcubing comparison used the competition IDs below. The WCA competition results endpoint is `/api/v0/competitions/{id}/results`.

```text
Euro2014 AsianChampionship2014 WC2015 Euro2016 AsianChampionship2016 WC2017
Euro2018 AsianChampionship2018 SouthAmericanChampionship2018 WC2019
NAC2022 Euro2022 SAC2022 RubiksWCAAsianChampionship2022 WCAAfricanChampionship2022 OC2022
WC2023 NAC2024 SAC2024 Euro2024 RubiksWCAAfricanChampionship2024 RubiksWCAAsianChampionship2024 OC2024 WC2025
```

## Reproduce the named studies

Extract the split JSON data from the pinned F1DB release to reproduce the open-model Formula 1 results for 2023–2026. The `f1db` importer also supports the earlier 2006–2025 finishing-order comparison. For the archived 151-field men's rowing comparison, download `race.csv` and `crew.csv` from the pinned CC0 archive. The current rowing benchmark also uses the pinned timing-sheet transcription linked above. [Archived 2026-only F1 scores](../reports/f1-2026.json)

```sh
node tools/import-public-results.mjs f1db-2026 /path/to/f1db/package/data --output /tmp/f1-2026.orr.zip
node tools/replay-example.mjs f1 /tmp/f1-2026.orr.zip /tmp/f1-report.json
node tools/import-public-results.mjs f1db /path/to/f1db/package/data --output /tmp/f1.orr.zip
npm run compare -- /tmp/f1.orr.zip --league --summary --label 'Formula 1 · 2006–2025'
node tools/import-public-results.mjs rowing /path/to/rowing-championships --output /tmp/rowing.orr.zip
npm run compare -- /tmp/rowing.orr.zip --league --summary --label "World Rowing · men's single sculls"
```

To reproduce the sprint comparison, save the JSON exports for the meets in the National Athletics League season catalogs. Each meet export is available at `https://data.opentrack.run/x/YYYY/GBR/nal-MEET/json/`. Save each as `YYYY--nal-MEET.json` in one directory. The importer links the ranked athletes by their assigned A/B team bib where needed. It retains official, finished men's and women's 100 m fields with at least two uniquely identified, timed finishers, and drops the whole field if any ranked place fails those checks. [2022](https://data.opentrack.run/en-gb/s/nal/2022/) · [2023](https://data.opentrack.run/en-gb/s/nal/2023/) · [2024](https://data.opentrack.run/en-gb/s/nal/2024/) · [2025](https://data.opentrack.run/en-gb/s/nal/2025/) · [2026](https://data.opentrack.run/en-gb/s/nal/2026/) · [Example meet export](https://data.opentrack.run/x/2025/GBR/nal-champ-n1/json/)

```sh
node tools/import-public-results.mjs sprinting /path/to/nal-meet-exports --output /tmp/nal.orr.zip
node tools/replay-example.mjs sprinting /tmp/nal.orr.zip /tmp/nal-report.json
```

For the archived 2019–2020 swimming comparison, obtain the ISL timing books from the pinned mirror. The importer uses Python 3 and Poppler's `pdftotext`. It keeps the individual 50 m freestyle finals, excludes the separate skins events and relays, and uses the date printed on each timing page. It links appearances by normalized athlete names. We reconciled three spelling or given-name variants by hand and supplied them as a local JSON object mapping each variant to its canonical spelling. The current benchmark adds the same finals from 18 official Omega LENEX match exports for 2021 and uses normalized names to link appearances across seasons. Keep the books, name mapping, and normalized data local. [Archive notes](https://pilgrim.netlify.app/post/dataset-of-all-isl-results-season-1-and-2/) · [2021 Omega Timing results](https://www.omegatiming.com/sports-timing-live-results?year=2021)

```sh
python3 tools/import-isl-swimming.py /path/to/Pilgrim_Data/ISL --aliases /path/to/local-aliases.json --output /tmp/isl.orr.zip
npm run compare -- /tmp/isl.orr.zip --league --summary --label 'Swimming · ISL 50 m freestyle' --data-version isl-scm-50-free-2019-2020-v1
```

Use your own results on the Lab page to run a local experiment with the open models. [Benchmark methods](../reports/07-league-examples.md)

### Classical chess

This is a comparison of rating models on a filtered broadcast archive. It captures tournament games whose metadata identifies a long classical time control and both players, and omits games without moves, variants, games marked online, and dates that disagree with the broadcast UTC date by more than one day. Matching date and FIDE IDs in both colors identify duplicates. The importer removes conflicting outcomes for a matching key. Rating tags select the cohort. The replay learns player strength from earlier results.

The comparison has 11 open models, [RaceRank Pro](https://racerank.ing/), and two baselines. Standard Glicko-2, RaceRank, field-weighted Elo, OpenSkill, TrueSkill, Glicko-1 and Elo-MMR treat each draw as a tied finish for the rating update. Bradley–Terry learns from draws as half-wins. SpringRank, Whole-History Rating, KickScore and RaceRank Pro update ratings on decisive games. A Davidson-style softmax converts each rating model's head-to-head strength estimates into three outcome probabilities. It fits rating scale, White advantage, and draw weight on all 1,594 Learn predictions from March 16 through August 31, 2026. Every model is scored on all 1,201 Predict games in September–November. The always-draw and earlier-outcome-rate baselines show how much the draw frequency explains.

Accuracy scores the most likely outcome, sharing credit across ties. Log loss averages the negative log probability of the actual outcome. Categorical Brier score sums the squared errors of the three probabilities, giving a 0–2 range. The report's decisive accuracy compares White versus Black probability on games with a winner. Every game has equal weight. The scored period includes 358 White wins, 625 draws, and 218 Black wins.

Download the eleven January–November 2026 archives and their `sha256sums.txt` from Lichess. The importer requires Python 3.11+ and `zstd`. Keep archives and normalized rows local. The report contains only aggregate scores and source metadata. [Monthly archives](https://database.lichess.org/broadcast/)

```sh
python3 tools/import-lichess-broadcast.py /path/to/archives /tmp/chess-2026.orr.zip
node tools/replay-example.mjs chess /tmp/chess-2026.orr.zip /tmp/chess-report.json
```

The replay checks all 11 open models and both baselines against the published example, including the fitted draw and color parameters. Scoring starts on September 1, 2026. The published report also includes aggregate RaceRank Pro scores.

The chess report data is derived from Lichess Broadcasts and shared under CC BY-SA 4.0. [Source and attribution](https://database.lichess.org/#broadcasts) · [License](https://creativecommons.org/licenses/by-sa/4.0/)

---

**Related projects** · [Open Race Record](https://robertgentel.github.io/open-race-record/spec/guide.html) · [CSV to ORR](https://robertgentel.github.io/csv-to-orr/)

[RaceRank Lab](https://madlab.github.io/RaceRank-Lab/) was created by [Robert Gentel](https://madlab.com/is/robertgentel) with support from [MadLab](https://madlab.com).
