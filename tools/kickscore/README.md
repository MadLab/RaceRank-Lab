# KickScore offline benchmarks

These tools produce an aggregate model entry for an existing RaceRank Lab report. The entry uses the official MIT-licensed KickScore implementation at v0.2.0 and Git commit `078898901de05740c83864416c397929517c2264`. [Upstream source](https://github.com/lucasmaystre/kickscore/tree/078898901de05740c83864416c397929517c2264) · [License](https://github.com/lucasmaystre/kickscore/blob/078898901de05740c83864416c397929517c2264/LICENSE)

Each untied pair in a race is one binary probit result. The model estimates one independent time series per racer in each division. Settings use a recursive fitter, an exponential covariance kernel with unit variance and a length scale of 730 days, and expectation propagation with damping. All examples use the same model preset. The RC report uses an iteration cap of 180. One of 185 fits reached that cap, and increasing the cap from 60 changed accuracy by 0.006 percentage points.

For each scored day and division, the model is fitted on all available results from earlier dates. It predicts all events in that division on that day before any of their results are added. The model is then allowed to learn from that day's results for future dates. Previous scored dates become history. This uses growing history with no retrospective smoothing through future observations. The Python dependencies are for offline use.

The input preparer uses the Lab's parser and evaluation cutoffs. It checks dataset size against the report, and the runner checks both scored race and pair counts. Each race contributes equal weight in aggregate accuracy, log loss, and Brier score. Calibration bins count pairs. The runner preserves the ordinary probability output from KickScore, aside from the same log-loss clipping applied by the Lab. Its aggregate convergence diagnostic counts fits that reached the iteration cap. If a fit reaches the cap, rerun with a larger `--max-iterations` value and check the diagnostic again.

## Reproduce

Install the pinned Python dependencies in a virtual environment and use the existing Lab Node dependencies. The input is the ORR collection ZIP that generated the corresponding report. For the locked 2026 F1 report, convert the F1DB split directory with `node tools/import-public-results.mjs f1db-2026 F1DB_DIR --output f1.orr.zip`, pass that ZIP and choose `f1db-2026`. For an archive whose existing report uses rated results only, choose `rated`.

```sh
python -m venv .venv
.venv/bin/pip install -r requirements.txt
umask 077
node prepare.mjs /path/to/RaceRank-Lab /path/to/report.json /path/to/dataset.orr.zip standard > input.json
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 NUMBA_NUM_THREADS=1 .venv/bin/python benchmark.py input.json > model-entry.json
.venv/bin/python -m unittest -v test_benchmark.py
```

Only the model entry is suitable for adding to a public report. Keep the prepared input private because it contains per-race data.

---

**Related projects** · [KickScore in JavaScript](https://github.com/MadLab/kickscore-js)

[RaceRank Lab](https://madlab.github.io/RaceRank-Lab/) was created by [Robert Gentel](https://madlab.com/is/robertgentel) with support from [MadLab](https://madlab.com).
