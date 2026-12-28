# Whole-History Rating and SpringRank benchmarks

The Whole-History Rating reference runner uses the MIT-licensed Python implementation at release `v3.7.1` and NumPy `2.3.5`. The browser and league CLI use the pinned MadLab JavaScript port for Whole-History Rating. [Python reference](https://github.com/pfmonville/whole_history_rating/tree/83ea2af052818facd8444d57c13d47f776487971) · [JavaScript port](https://www.npmjs.com/package/@madlab/whole-history-rating-js/v/0.1.0)

Run from the Lab directory with Node 22 or newer and Python 3.11 or newer.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r tools/offline/requirements-whr.txt
node tools/import-public-results.mjs f1db-2026 F1DB_DIR --output /tmp/f1.orr.zip
node tools/offline/export-targets.mjs . f1-2023-26 /tmp/f1.orr.zip > /tmp/f1-targets.json
OPENBLAS_NUM_THREADS=1 python tools/offline/whole-history-rating.py /tmp/f1-targets.json > /tmp/f1-whr.json
```

`F1DB_DIR` is the extracted JSON folder of the pinned F1DB release. [Data sources](../../data/README.md)

Use the relevant published JSON report stem and original dataset to export another benchmark’s targets. For `f1-2026`, first run `node tools/import-public-results.mjs f1db-2026 F1DB_DIR --output f1.orr.zip` and supply the ZIP. The exporter applies the rated-only filter for `rc-tuned`. Keep exported targets local because they include participant-level finishing orders. The runner writes a model row with aggregate metrics to standard output and fit diagnostics to standard error. It checks the scored field and comparison counts against the published report.

For each classified field, the runner makes one match for each pair with different finishing places. Each match has zero handicap and one winner. Tied pairs are skipped in both fitting and scoring. Separate rating pools are fitted independently. All predictions for a day come from WHR fits on strictly earlier days. Each day’s finishing orders are added after all its predictions have been scored.

The runner uses the upstream uncertainty-integrated point prediction. An unseen racer starts at the upstream neutral rating. Two known racers with no prior chain of comparisons receive even odds. Each scored field contributes equal weight to accuracy, log loss, and Brier score.

The pinned default WHR drift parameter is `w2 = 300`. The runner warm-starts after the first scored day. It stops at gradient infinity norm below `0.01` or at the fixed cap of 100 initial iterations and 30 per later fit. Some fits reach the cap, so the reported scores describe this bounded computation. The runner reports how often a fit reached the cap and its largest final gradient. All settings are fixed before scoring.

## SpringRank

Run `npm ci` and pass the same exported targets to `node tools/offline/springrank.mjs /tmp/f1-targets.json`. The runner uses the pinned JavaScript port with no regularization and fits the probability scale from the earlier matchups. Each untied pair contributes one win, each division is fitted independently, and all races on a date are predicted before learning any of their results. The runner uses the Lab’s shared scoring and checks both the scored race count and pair count. [SpringRank package](https://www.npmjs.com/package/@madlab/springrank-js/v/0.1.0)

---

**Related projects** · [Whole-History Rating in JavaScript](https://github.com/MadLab/whole-history-rating-js) · [SpringRank in JavaScript](https://github.com/MadLab/springrank-js)

[RaceRank Lab](https://madlab.github.io/RaceRank-Lab/) was created by [Robert Gentel](https://madlab.com/is/robertgentel) with support from [MadLab](https://madlab.com).
