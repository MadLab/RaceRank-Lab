import importlib.util
from pathlib import Path
import unittest


SPEC = importlib.util.spec_from_file_location(
    "kickscore_benchmark", Path(__file__).with_name("benchmark.py")
)
benchmark = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(benchmark)


def race(day, pool, a_wins):
    return {"day": day, "pool": pool, "field": [["a", 1 if a_wins else 2], ["b", 2 if a_wins else 1]]}


def predictions(races):
    output = []
    benchmark.replay(races, 2, output.append)
    return output


class PastOnlyTest(unittest.TestCase):
    def test_same_day_observations_are_hidden_and_future_races_do_not_change_prefix(self):
        history = [race(1, "open", True)]
        dates = [race(2, "open", True), race(2, "open", False), race(3, "open", False)]
        original = predictions(history + dates)
        perturb = predictions(history + [race(2, "open", False), *dates[1:]])
        self.assertGreater(original[0][0][0], 0.5, "Earlier result should affect the prediction")
        self.assertAlmostEqual(original[0][0][0], original[1][0][0])
        self.assertAlmostEqual(original[1][0][0], perturb[1][0][0])
        self.assertNotAlmostEqual(original[2][0][0], perturb[2][0][0])
        self.assertEqual(original[:2], predictions(history + dates[:2]))

    def test_a_multi_day_race_is_learned_after_its_last_day(self):
        def later(long_result):
            return predictions([race(1, "open", True), {**race(2, "open", long_result), "endDay": 4},
                                race(3, "open", True), race(4, "open", True), race(5, "open", True)])
        first, reversed_result = later(True), later(False)
        self.assertEqual(first[1][0], reversed_result[1][0])
        self.assertEqual(first[2][0], reversed_result[2][0])
        self.assertNotAlmostEqual(first[3][0][0], reversed_result[3][0][0])

    def test_same_racer_ids_do_not_share_state_across_divisions(self):
        history = [race(1, "open", True), race(1, "masters", False)]
        p_open, p_masters = predictions(history + [
            race(2, "open", True), race(2, "masters", True),
        ])
        self.assertGreater(p_open[0][0], 0.5)
        self.assertLess(p_masters[0][0], 0.5)

    def test_race_equal_score_and_ties(self):
        score = benchmark.Tally()
        score.add([(0.8, 1), (0.8, 1)])
        score.add([(0.8, 0)])
        score.add([])
        result = score.result()
        self.assertEqual(result["races"], 2)
        self.assertEqual(result["pairs"], 3)
        self.assertEqual(result["accuracy"], 0.5)
        self.assertEqual(list(benchmark.pairs([["a", 1], ["b", 1], ["c", 3]])), [
            ("a", "c", 1), ("b", "c", 1),
        ])


if __name__ == "__main__":
    unittest.main()
