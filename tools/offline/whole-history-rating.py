"""Walk-forward Whole-History Rating using the Lab's recorded evaluation boundary."""

from collections import defaultdict
from importlib.metadata import version
from itertools import combinations, pairwise
import argparse
import json
import math
from pathlib import Path
import sys
import time

from whr import WHR


class Tally:
    def __init__(self):
        self.races = self.pairs = 0
        self.accuracy = self.log_loss = self.brier = 0.0
        self.bins = [[0, 0.0, 0.0] for _ in range(5)]

    def add(self, predictions):
        if not predictions:
            return
        correct = loss = brier = 0.0
        for probability, outcome in predictions:
            if not math.isfinite(probability) or not 0 <= probability <= 1:
                raise ValueError("WHR returned an invalid probability")
            if abs(probability - 0.5) < 1e-12:
                probability = 0.5
            p = max(1e-9, min(1 - 1e-9, probability))
            right = 0.5 if probability == 0.5 else int((probability > 0.5) == bool(outcome))
            confidence = max(probability, 1 - probability)
            bucket = self.bins[min(4, math.floor((confidence - 0.5) * 10))]
            bucket[0] += 1
            bucket[1] += confidence
            bucket[2] += right
            correct += right
            loss -= math.log(p if outcome else 1 - p)
            brier += (probability - outcome) ** 2
        n = len(predictions)
        self.pairs += n
        self.races += 1
        self.accuracy += correct / n
        self.log_loss += loss / n
        self.brier += brier / n

    def result(self):
        return {
            "races": self.races, "pairs": self.pairs,
            "accuracy": round(self.accuracy / self.races, 6) if self.races else None,
            "logLoss": round(self.log_loss / self.races, 6) if self.races else None,
            "brier": round(self.brier / self.races, 6) if self.races else None,
            "calibration": [
                {"confidenceFrom": i / 10 + 0.5, "pairs": n,
                 "confidence": round(confidence / n, 6) if n else None,
                 "accuracy": round(right / n, 6) if n else None}
                for i, (n, confidence, right) in enumerate(self.bins)
            ],
        }


class History:
    def __init__(self, initial_iterations, daily_iterations, tolerance):
        self.model = WHR({"pinned_draw": 0.0})
        self.initial_iterations = initial_iterations
        self.daily_iterations = daily_iterations
        self.tolerance = tolerance
        self.fits = 0
        self.capped_fits = 0
        self.max_gradient = 0.0
        self.iterations = 0
        self.cross_component_pairs = 0
        self.components = {}
        self.last_observed_day = None

    def fit(self, day):
        if self.last_observed_day is not None and self.last_observed_day >= day:
            raise AssertionError("A forecast fit received current or future outcomes")
        if not self.model.games or not self.model.games_since_last_fit:
            return
        cap = self.daily_iterations if self.fits else self.initial_iterations
        performed = 0
        while performed < cap:
            batch = min(5, cap - performed)
            self.model.iterate(batch)
            performed += batch
            gradient = self.model.max_gradient_norm()
            if not math.isfinite(gradient):
                raise ValueError("WHR did not return a finite fit")
            if gradient < self.tolerance:
                break
        self.fits += 1
        self.iterations += performed
        self.capped_fits += int(gradient >= self.tolerance)
        self.max_gradient = max(self.max_gradient, gradient)
        self.components = {
            racer: i for i, component in enumerate(self.model.connected_components())
            for racer in component
        }

    def predict(self, a, b):
        left, right = self.components.get(a), self.components.get(b)
        if left is not None and right is not None and left != right:
            self.cross_component_pairs += 1
            return 0.5
        return self.model.probability_future_match(a, b, account_for_uncertainty=True)[0]

    def observe(self, day, finish):
        for (a, place_a), (b, place_b) in combinations(finish, 2):
            if place_a == place_b:
                continue
            self.model.create_game(a, b, "B" if place_a < place_b else "W", day, 0)
        self.last_observed_day = day


def run(targets, initial_iterations, daily_iterations, tolerance):
    start = time.perf_counter()
    histories = defaultdict(lambda: History(initial_iterations, daily_iterations, tolerance))
    tally = Tally()
    races = targets["races"]
    if any(a["day"] > b["day"] for a, b in pairwise(races)):
        raise ValueError("The target races must be in chronological order")
    # Forecast a race on its first day. Learn from it after its last.
    starting, finished = defaultdict(list), defaultdict(list)
    for race in races:
        starting[race["day"]].append(race)
        finished[race.get("endDay", race["day"])].append(race)
    for day in sorted(starting.keys() | finished.keys()):
        current = starting.get(day, [])
        if day >= targets["from"]:
            for race in current:
                history = histories[race["pool"]]
                history.fit(day)
                tally.add([
                    (history.predict(a, b), int(place_a < place_b))
                    for (a, place_a), (b, place_b) in combinations(race["finish"], 2)
                    if place_a != place_b
                ])
        for race in finished.get(day, []):
            histories[race["pool"]].observe(day, race["finish"])
    result = tally.result()
    expected = targets["expected"]
    if result["races"] != expected["races"] or result["pairs"] != expected["pairs"]:
        raise ValueError(f"Scored {result['races']} races/{result['pairs']} pairs, expected {expected}")
    return {
        "id": "whole-history-rating", "label": "Whole-History Rating",
        "version": f"whole-history-rating {version('whole-history-rating')}",
        "settings": {"w2": 300, "initialIterations": initial_iterations,
                     "dailyIterations": daily_iterations, "fitTolerance": tolerance,
                     "accountForUncertainty": True},
        "evaluation": result,
        "offlineFit": {
            "source": "https://github.com/pfmonville/whole_history_rating/tree/83ea2af052818facd8444d57c13d47f776487971",
            "policy": "Growing history; fit only with finished races on earlier dates",
            "fits": sum(h.fits for h in histories.values()),
            "nonconverged": sum(h.capped_fits for h in histories.values()),
            "maxFinalGradient": round(max(h.max_gradient for h in histories.values()), 6),
            "crossComponentPairs": sum(h.cross_component_pairs for h in histories.values()),
        },
        "diagnostics": {"seconds": round(time.perf_counter() - start, 3),
                        "pools": len(histories), "iterations": sum(h.iterations for h in histories.values())},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("targets", type=Path)
    parser.add_argument("--initial-iterations", type=int, default=100)
    parser.add_argument("--daily-iterations", type=int, default=30)
    parser.add_argument("--fit-tolerance", type=float, default=0.01)
    args = parser.parse_args()
    if (min(args.initial_iterations, args.daily_iterations) < 1
            or not math.isfinite(args.fit_tolerance) or args.fit_tolerance <= 0):
        parser.error("Fit limits must be positive.")
    targets = json.loads(args.targets.read_text())
    row = run(targets, args.initial_iterations, args.daily_iterations, args.fit_tolerance)
    print(json.dumps(row.pop("diagnostics")), file=sys.stderr)
    print(json.dumps(row, indent=2))


if __name__ == "__main__":
    main()
