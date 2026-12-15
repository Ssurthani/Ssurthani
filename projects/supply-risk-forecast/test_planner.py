"""Reproducibility, point-in-time, scoring and decision invariants."""

from dataclasses import replace
from itertools import combinations
import json
from pathlib import Path
import unittest

from history import AS_OF, CUTOFF, history, open_orders, split
from model import auc, features, fit, sigmoid
from planner import build, choose, opportunity


class ForecastTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.train, cls.test = split(history())
        cls.model = fit(cls.train)

    def test_no_future_outcomes(self):
        self.assertTrue(all(r.observed < CUTOFF for r in self.train))
        self.assertTrue(all(CUTOFF <= r.order.as_of < r.observed < AS_OF
                            for r in self.test))
        train_ids = {r.order.po for r in self.train}
        test_ids = {r.order.po for r in self.test}
        self.assertFalse(train_ids & test_ids)
        self.assertFalse((train_ids | test_ids) & {po.po for po in open_orders()})

    def test_immature_train_and_test_examples_are_purged(self):
        rows = list(history())
        pending = next(r for r in rows if r.order.as_of < CUTOFF <= r.observed)
        self.assertEqual(split([pending, rows[-1]]), ([], []))

    def test_costs_do_not_change_the_forecast(self):
        order = open_orders()[0]
        self.assertEqual(features(order), features(replace(order, cost=1, loss=50000)))

    def test_ranking_with_ties(self):
        self.assertEqual(auc([0, 1], [0.4, 0.4]), 0.5)
        self.assertEqual(auc([1, 0], [0.3, 0.9]), 0.0)
        self.assertEqual(auc([0, 1, 1], [0.1, 0.1, 0.9]), 0.75)
        with self.assertRaises(ValueError):
            auc([1, 1], [0.2, 0.4])

    def test_contributions_explain_full_logit(self):
        for order in open_orders():
            z = self.model.intercept + sum(self.model.contributions(order))
            self.assertAlmostEqual(sigmoid(z), self.model.predict(order))
            self.assertEqual(len(self.model.explain(order)), 2)
            self.assertTrue(0 < self.model.predict(order) < 1)

    def test_no_effect_means_no_expedites(self):
        opportunities = [opportunity(po, self.model, 0) for po in open_orders()]
        self.assertEqual(choose(opportunities, 9999)["selected"], [])

    def test_invalid_effectiveness(self):
        for effect in (-1, 1.1, float("nan")):
            with self.assertRaises(ValueError):
                build(effectiveness=effect)

    def test_frozen_demo_matches_default_run(self):
        saved = Path(__file__).with_name("demo.json").read_text(encoding="utf-8")
        self.assertEqual(json.loads(saved), build())


class DecisionTests(unittest.TestCase):
    def setUp(self):
        self.orders = [
            {"id": "A", "net": 24, "cost": 50},
            {"id": "B", "net": 15.01, "cost": 25},
            {"id": "C", "net": 15.02, "cost": 25},
            {"id": "D", "net": -5, "cost": 25},
        ]

    def test_exact_plan_can_beat_largest_single_item(self):
        self.assertEqual(choose(self.orders, 50),
                         {"selected": ["B", "C"], "spend": 50, "net_savings": 30.03})

    def test_ties_prefer_less_spend(self):
        self.orders[0]["net"] = 15.01
        self.assertEqual(choose(self.orders[:2], 50)["selected"], ["B"])

    def test_invalid_inputs(self):
        for invalid in (-1, 12.34):
            with self.assertRaises(ValueError):
                choose(self.orders, invalid)
        with self.assertRaises(ValueError):
            choose(self.orders * 2, 250)
        with self.assertRaises(ValueError):
            choose([{"id": "X", "net": 50, "cost": 0}], 250)

    def test_matches_exhaustive_search_on_demo(self):
        path = Path(__file__).with_name("demo.json")
        orders = json.loads(path.read_text(encoding="utf-8"))["orders"]
        feasible = [
            (sum(round(o["net"] * 100) for o in group), -sum(o["cost"] for o in group))
            for n in range(len(orders) + 1)
            for group in combinations(orders, n)
        ]
        for budget in (0, 199, 500, 750, 1200, 1500, 10000):
            with self.subTest(budget=budget):
                result = choose(orders, budget)
                expected = max(pair for pair in feasible if -pair[1] <= budget)
                self.assertEqual((round(result["net_savings"] * 100), -result["spend"]),
                                 expected)


if __name__ == "__main__":
    unittest.main()
