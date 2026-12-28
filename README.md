# RaceRank Lab

RaceRank Lab compares how well rating models predict later results. Each model sees the same competitors before a race and receives the finishing order after it makes its predictions.

[Browser lab](https://madlab.github.io/RaceRank-Lab/) · [Benchmark results](reports/07-league-examples.md) · [Data sources](data/README.md) · [Rule studies](reports/05-glicko-rolling.md) · [Changelog](CHANGELOG.md)

## Compare a season

Open an [Open Race Record](https://github.com/robertgentel/open-race-record) season or convert CSV results in the browser. Files stay on your device. The Lab compares ten open models on the same race days. **Run KickScore** adds a separate calculation that can take longer on large datasets.

The results table shows accuracy, log loss and Brier score. The calibration chart compares predicted probabilities with observed outcomes. The published examples also include scores for proprietary models such as [**RaceRank Pro**](https://racerank.ing/). Every model predicts the same matchups using only results from earlier dates. [Scores and methods](reports/07-league-examples.md)

## Rank a season

Open a collection and choose **Download RaceRank season** or run the following command.

```sh
npm run rank -- data/sample.orr.zip --output ranked.season.orr.json
```

Open the resulting season JSON in the ORR viewer. The Lab replays each class with the installed RaceRank defaults through the last usable date. One usable race is sufficient. The default export orders competitors by raw rating. The export adds ratings to a copy of the season and preserves existing standings. It includes participant names and callsigns when available, so review it before sharing. The comparison uses a separate evaluation and tuning process.

## Run a comparison locally

The CLI uses the same league comparison and is useful for repeated studies and larger archives. Use Node 22.12 or newer. The Lab imports its algorithm and records the installed version in new reports and season exports.

```sh
npm ci
npm run compare -- data/sample.orr.zip --league --output report.json
```

Comparisons show aggregate results by default. Add `--details` for race-level analysis. In the browser, select **Open ORR season** and choose your local files. For smaller seasons, enable **Show individual forecasts on this device** to inspect the predictions. Turning this off, switching to a published example or opening another season clears the individual results.

## Try a season

Choose **Try 16 kart races** to run the [Fictional Kart League](data/examples/kart-league.orr.zip) directly. The CSV importer offers the same 80 finishes and six drivers with stable racer IDs. The [two-class example](data/sample.orr.zip) covers 42 rounds.

## Import a spreadsheet

The [CSV converter](https://robertgentel.github.io/csv-to-orr/) includes example files and a preview of the converted results. See the [ORR specification](https://github.com/robertgentel/open-race-record/blob/main/spec/orr.md) for the race and season fields.

Choose **Import CSV** and select the files or try the sample. Use one row per racer, race and class. Match a stable racer ID, date and finishing position. Map a race ID to distinguish races on the same day. Qualifying, heats and finals should be separated before import. Choose **Use season in Lab** to start, or download the converted ORR ZIP for later.

The importer runs on your device. Its only handoff is an ORR collection file, processed by the same loader as **Open ORR season**. The CLI, ranking algorithms and benchmarks accept ORR inputs only.

## Bring your own results

Use a collection ZIP containing one season and its races, or select a season file and its race files together. The Lab reads ORR 0.4 through 0.7. The examples keep their original versions. New race and season files use ORR 0.7. Overlapping series do not add extra copies of a round to a benchmark. Try the [sample season](data/sample.orr.zip). The CLI also accepts loose files.

If a class has both overall and division results for the same contest, the Lab uses the overall order when it has at least two eligible racers. Otherwise, the Lab compares racers within each division. This keeps the same finish from counting twice.

The Lab uses `open-race-record` for ORR validation and season archives. ZIPs support up to 4,094 races and 64 MiB compressed and expanded. The build copies the lazy-loaded importer from `csv-to-orr/element`. Only converted ORR files enter the Lab.

```sh
node tools/compare.mjs league.season.orr.json races/*.orr.json --league
```

- Link each completed round's `event` to a race's `event.id`. A race can serve multiple rounds if each names a disjoint set of classes and the orders identify their classes. Planned, cancelled and moved rounds are skipped. If a completed race is missing, declare the event and reason in the ORR collection. The Lab skips these gaps. Reports count missing races and incomplete orders separately. An unexplained omission stops the comparison. ZIP manifests use local paths and SHA-256 checksums. The Lab never downloads linked files.
- Use at least five different days with two or more placed participants per field. The race date takes precedence over the round date. A race with a `date_end` is predicted from what was known before its first day, and its result informs other predictions from the day after it ends. All races on one day use the same pre-race ratings.
- Give each placed participant a stable `ref` such as `club:47`. Local IDs may change between races. Names are optional. The Lab cannot infer identity from a reused ID or a similar name.
- Keep class IDs consistent across rounds. A single class can be inherited from the race, round or season. Give each order an explicit class when there is a choice. The Lab uses participant `finish` orders, falling back to `official`, and ignores superseded tables. Ties share a position. DNS, DQ, NC and unplaced entries are skipped. Each placed ref must be unique within its classification.
- The CLI can use `qualifying` orders with `--qualifying`. The Lab's optional ORR extensions preserve data for specific studies. `x-lab-field` pairs orders for separate fields within a class, `x-lab-main` groups entries for split training, `x-lab-rated` controls inclusion with `--rated-only`, and `x-lab-practice` marks practice races. Chess uses `x-lab-side` for white and black. `x-lab-source` and `x-lab-synthetic` document source and generator settings.
- Reports remain JSON. The benchmark tests predictions of later finishes. Season scoring rules, championship points and dropped rounds do not alter those finishes.

## Rating periods

Two simultaneous finals can share a rating pool while keeping their own results. RaceRank calculates both from one starting state. A competitor in both finals earns one appearance and receives the evidence from both. Distinct rounds on the same date update in calendar order. Predictions for that date always use earlier days only. See [comparing interpretations](studies/interpretations.md) for ordered legs and other models.

RaceRank studies and season exports start with age weighting off. Uncertainty still grows with elapsed time. New entrants use the same starting estimate for forecasting and rating. The resolved settings and model version accompany study results and appear in `x-lab-profile` on exported rating boards.

## Test your own rating model

Run this example as an ES module in the Lab checkout. It compares two scoring policies using one replay of the sample season. Replace the path to try your own ORR archive.

```js
import {readFile} from "node:fs/promises";
import {openCollection, prepareStudy, rankingVariant, selectInputs} from "@madlab/racerank-lab/research";

const bytes = await readFile("data/sample.orr.zip");
const source = await selectInputs(await openCollection([{name: "sample.orr.zip", bytes}]));
const study = prepareStudy(source);
const model = {create: rankingVariant};
const run = study.run(model, {}, {captureStandings: true});
const comparison = run.compare([
  {id: "rating", score: row => row.rating},
  {id: "conservative", score: row => row.rating - row.uncertainty},
]);
console.table(comparison);
```

Each class has its own ratings by default. To share a model across two classes, use `prepareStudy(source, {pools: {pro: "open", sport: "open"}})`. Each field keeps its own finish order. The default evaluation starts about three quarters of the way through the race days. Set `evaluateFrom` to choose a later race day after at least one training day. You can include either speed or qualifying as secondary evidence.

If your engine has already selected the eligible ORR results, call `prepareStudy(source, {selected: true, practiceEvents: ["practice-01"]})`. This mode ignores embedded `x-lab-*` settings and pairs orders by event, class and optional ORR `field`. List each practice event ID once, or omit the list for an all-competition season. Unknown IDs and a second eligibility filter (`ratedOnly: true`) are rejected.

The Lab calls `model.create(params)` once per pool. Its `snapshot(lineup, date)` returns a `predicts(a, b)` function for the probability that a beats b. Provide `standing(id)` for score comparisons. The example expects a rating and uncertainty in that state. The Lab takes all forecasts for a day before calling `observePeriod(races, date, {continueAttendance})` or the model's individual `observe(field, date, race)` method.

Read `run.evaluation` for forecast metrics. Calling `run.compare` again reuses the saved standings. It measures how often each score orders pairs correctly, giving equal weight to each race. The optional `rankSeason(source, {method, score})` export lets you describe and apply your own display score when exporting a season.

## Run a saved study

[Compare interpretations](studies/interpretations.md) to test different divisions, corrections or weights against the same finishes.

Use a [study recipe](studies/README.md) to compare rules over the same ORR inputs. Save the report and replay it to verify the inputs, model versions and results.

```sh
npm run study -- studies/qualifying.json data/sample.orr.zip --output result.json
npm run study -- --replay result.json data/sample.orr.zip
```

## How the benchmark works

Each published sport has a [competition calendar](reports/07-league-examples.md#scoring-windows). Its timeline marks the first scored date, the earlier results available to the models and the number of dates behind each score.

In **Learn**, each candidate predicts every earlier race day using the ratings available before that day. In **Predict**, the settings for each run stay fixed. Only predictions from this second period count toward the displayed scores. Models can choose which results update ratings. Every model must predict the same fields.

RaceRank and RaceRank Pro are tuned individually for each sport, with the highest-accuracy configurations retained. Other models use their published benchmark settings.

For uploaded seasons, the Lab uses the first 75% of distinct race days for Learn, rounded down, and the rest for Predict. Each race day is predicted as a batch before any of that day's results update the models. Each prediction is conditional on the classified field later recorded for the race. Tied pairs are skipped for scoring and can still update the models.

Accuracy, log loss and Brier score weight each scored race equally. Calibration groups individual pairs by the confidence of the predicted favorite. Lower log loss and Brier scores are better. The CLI records versions, settings and race-level details in each detailed report.

New comparisons record `protocol.forecastVersion: 4`. The Lab averages both directions of the standard Glicko-2 prediction so the two win probabilities sum to one. It treats forecasts within 10⁻¹² of 50% as even and checks dates before replay. Published examples retain the versions used when they ran.

The league comparisons show standard Glicko-2 and RaceRank separately. Standard Glicko-2 uses the standalone library defaults and gives each head-to-head result equal weight. It updates after each race. Simultaneous fields in a rating period share opening ratings. Empty calendar weeks still increase uncertainty. RaceRank uses the library’s racing field weights, newcomer priors, and probability rules. [RaceRank rule guide](https://github.com/MadLab/RaceRank/blob/main/docs/why.md) · [Glicko-2 library](https://github.com/MadLab/glicko2)

The Lab uses [Multiplayer Elo 0.1.0](https://www.npmjs.com/package/@madlab/multiplayer-elo/v/0.1.0) for field-weighted Elo.

Elo-MMR uses the JavaScript port at version 1.3.1. The Lab derives head-to-head probabilities from the player and performance uncertainty using a logistic approximation. [JavaScript implementation](https://github.com/chad3814/elo-mmr) · [Original Elo-MMR project](https://github.com/EbTech/Elo-MMR)

Bradley–Terry fits racer strengths from past head-to-head comparisons. Ties contribute half a win to each racer. On installation, the Lab compiles the pinned TypeScript source for Node and the browser. If you disabled install scripts, run `node tools/prepare-bradley-terry.mjs` after installing dependencies. [Pinned Bradley–Terry implementation](https://github.com/willcoffey/bradley-terry/tree/5d48a4763d29ffe00b5d4a8fd49fbe1e859be01f)

All ten examples include SpringRank, Whole-History Rating and KickScore. The examples and uploaded seasons use the JavaScript packages [SpringRank](https://www.npmjs.com/package/@madlab/springrank-js), [Whole-History Rating](https://www.npmjs.com/package/@madlab/whole-history-rating-js) and [KickScore](https://www.npmjs.com/package/@madlab/kickscore-js). The Python reference runners remain available for checks against archived reports. [SpringRank and Whole-History Rating runners](tools/offline/README.md) · [KickScore runner](tools/kickscore/README.md)

TrueSkill uses a pinned upstream implementation with [stable Gaussian tail calculations](lib/stable-trueskill.js) for large fields and unlikely results. [ts-trueskill](https://github.com/scttcper/ts-trueskill) · [TrueSkill comparison](reports/03-trueskill.md)

Glicko-1 uses the original Glicko entry point from MadLab’s Glicko-2 package. The Lab uses RaceRank’s field weights and forecasting rules for the comparison. [Glicko-1 release](https://github.com/MadLab/glicko2/releases/tag/v0.2.0) · [Glicko-1 comparison](reports/04-glicko1.md) · [Rolling Glicko benchmark](reports/05-glicko-rolling.md)

### Standalone JavaScript ports

MadLab maintains these model ports for Node.js and browsers. [Whole-History Rating](https://github.com/MadLab/whole-history-rating-js) · [SpringRank](https://github.com/MadLab/springrank-js) · [KickScore](https://github.com/MadLab/kickscore-js)

## Develop

```sh
npm test
npm run build
```

Serve `_site/` over HTTP to preview the browser build GitHub Pages uses.

## Submit a rating model

For an open model, [open an issue](https://github.com/MadLab/RaceRank-Lab/issues/new) with a link to the implementation and instructions for reproducing its predictions. For proprietary code, [arrange private access](https://madlab.com/listens) and agree on which results may be published before sharing code.

## Related projects

- [Open Race Record](https://robertgentel.github.io/open-race-record/spec/guide.html) describes the race and season files the Lab reads.
- [CSV to ORR](https://robertgentel.github.io/csv-to-orr/) turns a spreadsheet into a season ZIP.
- [RaceRank](https://github.com/MadLab/RaceRank) calculates ratings from finish and speed orders using [Glicko-2](https://github.com/MadLab/glicko2).

---

Created by [Robert Gentel](https://madlab.com/is/robertgentel) with support from [MadLab](https://madlab.com). [Apache 2.0](LICENSE)
