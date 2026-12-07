# RaceRank Lab

Find out which rating algorithm best predicts your league. [Open RaceRank Lab](https://madlab.github.io/RaceRank-Lab/)

Choose a CSV or Lab JSON file, match the CSV columns to your results, and run the comparison. The page reads your data and compares ten open models on the same later races on your device. The published examples cover Formula 1, RC racing, sprinting, rowing, speedcubing, speed skating, speed climbing, swimming, and classical chess. [Data sources](data/README.md)

Select **Run KickScore** below the scores to add its aggregate results and calibration for the same races. The browser runs it in the background and shows its progress. Large files can take longer.

The league comparison uses finishing orders. Comparing how different input rules affect your league is planned. The repository also records our [rule research](reports/05-glicko-rolling.md) and [ratings library](https://github.com/MadLab/RaceRank).

## Submit a rating model

Anyone can submit an open-source or proprietary model. Provide runnable code and instructions so we can benchmark it ourselves. For proprietary models, contact us first to arrange private access. We’ll keep the code private and agree with you on what benchmark results we can publish. [Suggest an open-source model](https://github.com/MadLab/RaceRank-Lab/issues/new) · [Arrange a private submission](https://madlab.com/listens)

## Run a comparison locally

The CLI uses the same league comparison and is useful for repeated studies and larger archives. It requires Node 22 or newer.

```sh
npm ci
npm run compare -- /path/to/results.json --league --output report.json
```

Add `--summary` to publish aggregate findings. To run the comparison in your browser, upload your race results using **Use your own results** on the Lab page.

## Bring your own results

On the page, CSV columns map to race date, racer, and numbered finish position. Class and race ID are optional. Use a race ID when the same class races more than once that day. Dates use YYYY-MM-DD. The JSON format below works on the page and in the CLI. Keep racer IDs stable within each rating pool.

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

Supply at least five days of results. Days are nonnegative offsets from the start of the dataset. Places may tie. The runner skips DNS and disqualified entries, keeps the first best place where a racer appears twice, and uses fields with at least two classified racers. League comparisons read finishing orders. Dates shared by multiple races use the same pre-race ratings.

Use `--summary` to write aggregate results without the dataset fingerprint or any race and racer details. The historical archive input stays private. Only its aggregate report is in this repository.

## How the benchmark works

The first 40% of distinct race days warm up each model. The next 35% select a setting for that model. The remaining days measure performance. Each race day is predicted as a batch before any of that day's results update the models. Each prediction is conditional on the classified field later recorded for the race. Tied pairs are skipped for scoring and can still update the models.

Accuracy, log loss and Brier score weight each scored race equally. Calibration groups individual pairs by the confidence of the predicted favorite. Lower log loss and Brier scores are better. The CLI records versions, settings and race-level details in each detailed report.

The league comparisons show standard Glicko-2 and RaceRank separately. Standard Glicko-2 uses the standalone library defaults and updates on calendar weeks, with unweighted head-to-head outcomes. RaceRank uses the library’s racing field weights, newcomer priors, and probability rules. [RaceRank rule guide](https://github.com/MadLab/RaceRank/blob/main/docs/why.md) · [Glicko-2 library](https://github.com/MadLab/glicko2)

To run RaceRank on a spreadsheet and see rankings and championships, open the [RaceRank Playground](https://madlab.github.io/RaceRank/).

The field-weighted Elo model comes from MadLab's standalone Multiplayer Elo library, pinned to the tested GitHub release. [Multiplayer Elo v0.1.0](https://github.com/MadLab/Multiplayer-Elo/tree/v0.1.0)

Elo-MMR uses the JavaScript port at version 1.3.1. The Lab derives head-to-head probabilities from the player and performance uncertainty using a logistic approximation. [JavaScript implementation](https://github.com/chad3814/elo-mmr) · [Original Elo-MMR project](https://github.com/EbTech/Elo-MMR)

Bradley–Terry fits racer strengths from past head-to-head comparisons. Ties contribute half a win to each racer. On installation, the Lab compiles the pinned TypeScript source for Node and the browser. If you disabled install scripts, run `node tools/prepare-bradley-terry.mjs` after installing dependencies. [Pinned Bradley–Terry implementation](https://github.com/willcoffey/bradley-terry/tree/5d48a4763d29ffe00b5d4a8fd49fbe1e859be01f)

All eight published sports also include SpringRank, Whole-History Rating and KickScore. League comparisons use the MadLab JavaScript ports of SpringRank and Whole-History Rating. The published racing scores for Whole-History Rating and KickScore use their pinned Python implementations. Chess uses the JavaScript ports. [SpringRank and Whole-History Rating runners](tools/offline/README.md) · [KickScore runner](tools/kickscore/README.md)

TrueSkill uses a pinned upstream implementation from npm. [ts-trueskill](https://github.com/scttcper/ts-trueskill) · [TrueSkill comparison](reports/03-trueskill.md)

Glicko-1 uses the original Glicko entry point from MadLab’s Glicko-2 package. The Lab uses RaceRank’s field weights and forecasting rules for the comparison. [Glicko-1 release](https://github.com/MadLab/glicko2/releases/tag/v0.2.0) · [Glicko-1 comparison](reports/04-glicko1.md) · [Rolling Glicko benchmark](reports/05-glicko-rolling.md)

### Standalone JavaScript ports

MadLab maintains these model ports for Node.js and browsers. [Whole-History Rating](https://github.com/MadLab/whole-history-rating-js) · [SpringRank](https://github.com/MadLab/springrank-js) · [KickScore](https://github.com/MadLab/kickscore-js)

## Develop

```sh
npm test
npm run build
```

Serve `_site/` over HTTP to preview the browser build GitHub Pages uses.

When publishing a MadLab model port, verify that its GitHub repo is public and flag private repos before linking to them. Credit the original work and link to MadLab, the live Lab, and related ports from the port’s README. Add a link back from this README. In the Lab’s results, link to the implementation that produced the scores.

Apache 2.0. [MadLab](https://madlab.com/)
