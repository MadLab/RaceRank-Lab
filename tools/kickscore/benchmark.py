"""Run upstream KickScore on Lab-approved, chronological finishing orders."""

from argparse import ArgumentParser
from collections import defaultdict
from importlib.metadata import version
from itertools import combinations
import json
from math import isfinite, log
from pathlib import Path
from statistics import fmean

import kickscore as ks


SETTINGS = {
    "observation": "probit",
    "kernel": "exponential",
    "variance": 1.0,
    "lengthScaleDays": 730.0,
    "fitter": "recursive",
    "fitMethod": "ep",
    "learningRate": 0.5,
    "tolerance": 0.001,
    "maxIterations": 60,
}
COMMIT = "078898901de05740c83864416c397929517c2264"


def pairs(field):
    """Use the same untied pair targets as the Lab and a stable ordering."""
    for (left, left_place), (right, right_place) in combinations(sorted(field), 2):
        if left_place != right_place:
            yield left, right, int(left_place < right_place)


def register(model, races):
    for name in dict.fromkeys(name for race in races for name, _ in race["field"]):
        if name not in model.item:
            model.add_item(name, ks.kernel.Exponential(
                var=SETTINGS["variance"], lscale=SETTINGS["lengthScaleDays"],
            ), fitter=SETTINGS["fitter"])


def fit(model):
    return model.fit(
        method=SETTINGS["fitMethod"], lr=SETTINGS["learningRate"],
        tol=SETTINGS["tolerance"], max_iter=SETTINGS["maxIterations"],
    )


def predict(model, race, day):
    for left, right, outcome in pairs(race["field"]):
        probability, _ = model.probabilities([left], [right], t=day)
        if not isfinite(probability) or not 0 <= probability <= 1:
            raise RuntimeError("KickScore returned an invalid probability")
        yield probability, outcome


def observe(model, race, day):
    for left, right, outcome in pairs(race["field"]):
        winner, loser = (left, right) if outcome else (right, left)
        model.observe([winner], [loser], t=day)


def replay(races, evaluation_start, on_race):
    states = {}
    fits = nonconverged = 0
    # Forecast a race on its first day. Learn from it after its last.
    starting, finished = defaultdict(list), defaultdict(list)
    for race in races:
        starting[race["day"]].append(race)
        finished[race.get("endDay", race["day"])].append(race)
    for day in sorted(starting.keys() | finished.keys()):
        pools = defaultdict(list)
        for race in starting.get(day, []):
            pools[race["pool"]].append(race)
        for pool, pool_races in pools.items():
            if pool not in states:
                states[pool] = ks.BinaryModel(obs_type=SETTINGS["observation"])
            model = states[pool]
            register(model, pool_races)
            if day >= evaluation_start:
                if model.last_t >= day:
                    raise ValueError("Prediction must precede all observations that day")
                fits += 1
                if not fit(model):
                    nonconverged += 1
                for race in pool_races:
                    on_race(list(predict(model, race, day)))
        for race in finished.get(day, []):
            observe(states[race["pool"]], race, day)
    return fits, nonconverged


class Tally:
    def __init__(self):
        self.rows = []
        self.bins = [[0, 0.0, 0.0] for _ in range(5)]

    def add(self, results):
        if not results:
            return
        scores = []
        for p, outcome in results:
            clipped = max(1e-9, min(1 - 1e-9, p))
            correct = 0.5 if p == 0.5 else int((p > 0.5) == bool(outcome))
            scores.append((correct, -log(clipped if outcome else 1 - clipped), (p - outcome) ** 2))
            confidence = max(p, 1 - p)
            row = self.bins[min(4, int((confidence - 0.5) * 10))]
            row[0] += 1
            row[1] += confidence
            row[2] += correct
        self.rows.append((len(results), *(fmean(column) for column in zip(*scores))))

    def result(self):
        if not self.rows:
            raise ValueError("No evaluation pairs")
        pair_counts, accuracy, log_loss, brier = zip(*self.rows)
        return {
            "races": len(self.rows),
            "pairs": sum(pair_counts),
            "accuracy": round(fmean(accuracy), 6),
            "logLoss": round(fmean(log_loss), 6),
            "brier": round(fmean(brier), 6),
            "calibration": [
                {"confidenceFrom": 0.5 + index / 10, "pairs": count,
                 "confidence": round(confidence / count, 6) if count else None,
                 "accuracy": round(accuracy / count, 6) if count else None}
                for index, (count, confidence, accuracy) in enumerate(self.bins)
            ],
        }


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Normalized Lab input from prepare.mjs")
    parser.add_argument("--max-iterations", type=int, default=SETTINGS["maxIterations"],
                        help="Increase the fit iteration cap if convergence is incomplete")
    args = parser.parse_args()
    if args.max_iterations < 1:
        parser.error("--max-iterations must be positive")
    SETTINGS["maxIterations"] = args.max_iterations
    if version("kickscore") != "0.2.0":
        raise RuntimeError("Install the pinned upstream KickScore v0.2.0 source")
    data = json.loads(args.input.read_text())
    tally = Tally()
    fits, nonconverged = replay(data["races"], data["evaluateFrom"], tally.add)
    evaluation = tally.result()
    if any(evaluation[key] != value for key, value in data["reference"].items()):
        raise RuntimeError("Evaluation counts differ from the reference Lab report")
    output = {
        "id": "kickscore",
        "label": "KickScore",
        "version": "KickScore 0.2.0",
        "settings": SETTINGS,
        "evaluation": evaluation,
        "offlineFit": {
            "source": f"https://github.com/lucasmaystre/kickscore/tree/{COMMIT}",
            "policy": "Growing history; fit only with finished races on earlier dates",
            "fits": fits,
            "nonconverged": nonconverged,
        },
    }
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
