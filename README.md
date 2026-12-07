# RaceRank Lab

MadLab's open-source lab for evaluating rating systems on racing. Compare models on the same races, see where their predictions disagree, and reproduce the results locally.

[Model comparison](reports/01-model-comparison.md) · [RaceRank rule sensitivity](reports/02-rule-sensitivity.md) · [RaceRank library](https://github.com/MadLab/RaceRank)

## Run a comparison

Requires Node 22 or newer.

```sh
npm ci
npm run compare -- --output sample-report.json
```

This replays a made-up season with RaceRank Glicko-2, Glicko-1, field-weighted Elo, OpenSkill Plackett–Luce, and TrueSkill. Open the JSON report in the Lab to browse each held-out race, expected and actual finish positions, and race-day rating changes. The browser reads report files locally.

To compare what the models learn from whole classes versus separate mains, run both commands on the same dataset.

```sh
npm run compare -- ./dataset.json --training class-wide --output class-wide.json
npm run compare -- ./dataset.json --training each-main --output each-main.json
```

Both runs predict and score the same class-wide finish orders. The second run gives the models separate main results for learning when two or more mains are labeled. It uses the same chronological split.

## Benchmark the synthetic archive

The Lab build includes a compressed download of 2,500 generated race days. Unzip it before passing it to the CLI. You can also regenerate the same dataset locally or try another seed and day count.

```sh
npm run synthetic -- --output synthetic-archive.json
npm run compare -- synthetic-archive.json --summary --label "Synthetic archive" --data-version synthetic-archive-v1 --output synthetic-report.json
```

The generator uses a fixed seed and a [coarse historical profile](data/synthetic-profile.json) of race day gaps, fields per day, field sizes, practice and split-main rates, and newcomer frequency. The public profile pools observations across the archive and rounds the rates. To recreate it from a private dataset with the same schema, run `node tools/profile-archive.mjs PATH_TO_PRIVATE_DATASET` and review the summary before sharing it.

Racers, pools, relative dates, attendance, qualifiers and finish orders are drawn from the simulator. The simulator assumes some racers improve, others decline, and recent entrants are more likely to return. It generates qualifiers and final results from separate noisy performances. This archive supports reproducible tests of ranking and split-main behavior. Synthetic scores reflect those assumptions, so use historical holdouts to validate gains on real races.

## Bring your own results

Use one JSON file with this shape. Keep the racer IDs stable within each rating pool. The same day number should identify races whose result was unavailable to each other when predictions would have been made.

```json
{
  "schema_version": 1,
  "events": [{
    "day": 0,
    "fields": [{
      "field_id": "round-1",
      "pool_id": "class-1",
      "finish": [
        {"racer_id": "r01", "place": 1, "main_id": "a"},
        {"racer_id": "r02", "place": 2, "main_id": "a"}
      ]
    }]
  }]
}
```

Supply at least five days of results. Days are nonnegative offsets from the start of the dataset. Places may tie. The runner skips DNS and disqualified entries, keeps the first best place where a racer appears twice, and uses fields with at least two classified racers. Qualifying and lap data can travel in the input for later experiments. The first comparison uses finish orders alone.

Use `--summary` to write aggregate results without the dataset fingerprint or any race and racer details. The historical archive input stays private. Only its aggregate report is in this repository.

## How the benchmark works

The first 40% of distinct race days warm up each model. The next 35% select a setting for that model. The remaining days measure performance. Each race day is predicted as a batch before any of that day's results update the models. Each prediction is conditional on the classified field later recorded for the race. Tied pairs are skipped for scoring and can still update the models.

Accuracy, log loss and Brier score weight each scored race equally. Calibration groups individual pairs by the confidence of the predicted favorite. Lower log loss and Brier scores are better. The CLI records versions, settings and race-level details in each detailed report.

The Lab uses the RaceRank library for its Glicko-2 model, and RaceRank uses MadLab's standalone Glicko-2 library for the rating updates. RaceRank comes from the pinned GitHub release while npm publishing is pending. OpenSkill comes from npm. [RaceRank rule guide](https://github.com/MadLab/RaceRank/blob/main/docs/why.md) · [Glicko-2 library](https://github.com/MadLab/glicko2)

To run RaceRank on a spreadsheet and see rankings and championships, open the [RaceRank Playground](https://madlab.github.io/RaceRank/).

The field-weighted Elo model comes from MadLab's standalone Multiplayer Elo library, pinned to the tested GitHub release. [Multiplayer Elo v0.1.0](https://github.com/MadLab/Multiplayer-Elo/tree/v0.1.0)

TrueSkill uses a pinned upstream implementation from npm. [ts-trueskill](https://github.com/scttcper/ts-trueskill) · [TrueSkill comparison](reports/03-trueskill.md)

Glicko-1 uses the original Glicko entry point from MadLab’s Glicko-2 package. The Lab uses RaceRank’s field weights and forecasting rules for the comparison. [Glicko-1 release](https://github.com/MadLab/glicko2/releases/tag/v0.2.0) · [Glicko-1 comparison](reports/04-glicko1.md) · [Rolling Glicko benchmark](reports/05-glicko-rolling.md)

## Develop

```sh
npm test
npm run build
```

Serve `_site/` over HTTP to preview the same browser build GitHub Pages uses. `npm run sample` regenerates the public fixture deterministically.

Apache 2.0. [MadLab](https://madlab.com/)
