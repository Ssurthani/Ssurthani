"""Run from the bundle root with python -m unittest discover -s maintenance."""
import random
import unittest
from dataclasses import replace
from datetime import timedelta
from unittest.mock import patch

from case_data import (BASELINE, RESERVE, TRANSFER, Assignment, Crew, Equipment, Order,
                       Stock, apply_change, fixture)
from checks import donor_projection, verify_schedule, verify_transfer
from optimization import Result, cp_model, solve
from solver import plan, run


class ShiftDemo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = plan()
        cls.overtime, cls.transfer, cls.late, cls.reserve = cls.report["alternatives"]

    def test_conflict_and_baseline_unchanged(self):
        self.assertEqual(self.report["baseline"]["status"], "HOLD")
        self.assertEqual(self.report["baseline"]["solverStatus"], "INFEASIBLE")
        self.assertEqual(self.overtime["status"], "HOLD")
        self.assertIn("RING", self.overtime["explanation"])
        self.assertEqual(self.report["ranked"], ["transfer-0930"])
        conflict = self.report["conflict"]
        self.assertEqual(conflict["requirements"],
                         ["required:410001", "required:410003", "stock:RING"])
        self.assertEqual((conflict["required"], conflict["available"]), (2, 1))
        self.assertTrue(conflict["irreducible"])
        self.assertEqual(self.report["writes"], 0)

    def test_deleting_any_one_conflict_member_restores_feasibility(self):
        s = fixture()
        for order in s.orders:
            reduced = replace(s, orders=tuple(replace(o, required=o.id != order.id) for o in s.orders))
            self.assertEqual(solve(reduced, feasibility_only=True).proof, "FEASIBLE")
        self.assertEqual(solve(s, ignored={"RING"}, feasibility_only=True).proof, "FEASIBLE")
        self.assertTrue(all(o.required for o in s.orders))

    def test_conditional_recovery(self):
        action = self.transfer
        self.assertEqual(action["status"], "PLAN")
        self.assertTrue(action["conditional"] and action["checked"])
        self.assertEqual(action["latestArrival"], "10:00")
        self.assertEqual((action["donor"]["before"], action["donor"]["after"]), (3, 2))
        self.assertEqual(action["donor"]["reserve"], 2)
        self.assertEqual([p["units"] for p in action["stock"]], [1, 0, 1, 0])
        self.assertEqual([(a["orderId"], a["start"], a["end"]) for a in action["schedule"]],
                         [("410001", "08:00", "10:00"), ("410003", "10:00", "12:00")])
        self.assertEqual(action["objective"], dict(deferrals=0, tardiness=0, costCents=3500))

    def test_arrival_boundary_and_late_case(self):
        for minute, status in [(120, "PLAN"), (121, "HOLD")]:
            self.assertEqual(run(fixture(), replace(TRANSFER, arrival=minute))["status"], status)
        self.assertEqual(self.late["status"], "HOLD")
        self.assertIn("12:30", self.late["explanation"])
        self.assertFalse(self.late["schedule"])

    def test_donor_at_reserve(self):
        self.assertEqual(self.reserve["status"], "INELIGIBLE")
        self.assertEqual(self.reserve["solverStatus"], "NOT_RUN")
        self.assertEqual(self.reserve["donor"]["after"], 1)
        self.assertFalse(self.reserve["schedule"])
        self.assertTrue(verify_transfer(fixture(), RESERVE))

    def test_later_donor_commitment_and_transport_window(self):
        s = fixture()
        later = replace(s, donor=replace(s.donor, movements=((100, -1), (150, 1))))
        donor, error = donor_projection(later, TRANSFER)
        self.assertEqual((donor["after"], donor["minimum"]), (2, 1))
        self.assertTrue(error)
        self.assertEqual(run(later, TRANSFER)["status"], "INELIGIBLE")
        self.assertEqual(run(s, replace(TRANSFER, arrival=89))["status"], "INELIGIBLE")

    def test_cycle_missing_prerequisites_and_staleness(self):
        s = fixture()
        a, b = s.orders
        for invalid, text in (
            (replace(s, orders=(replace(a, predecessors=(b.id,)), replace(b, predecessors=(a.id,)))), "cycle"),
            (replace(s, orders=(replace(a, predecessors=("X",)), b)), "predecessor"),
            (replace(s, captured=s.captured - timedelta(hours=1)), "stale"),
            (replace(s, as_of=s.as_of.replace(tzinfo=None)), "UTC"),
            (replace(s, stock=()), "stock"),
            (replace(s, donor=None), "donor"),
            (replace(s, crews=(replace(s.crews[0], windows=()),)), "calendar"),
            (replace(s, orders=(a, a)), "duplicate"),
            (replace(s, coverage_gaps=("Missing approval",)), "approval"),
        ):
            with self.subTest(issue=text):
                report = plan(invalid)
                self.assertIsNone(report["conflict"])
                for row in [report["baseline"], *report["alternatives"]]:
                    self.assertEqual(row["status"], "REVIEW")
                    self.assertIn(text, row["explanation"])
                    self.assertFalse(row["schedule"])

    def test_unproved_result_never_returns_a_plan_or_infeasibility_claim(self):
        report = plan(seconds=0)
        self.assertEqual(report["baseline"]["status"], "REVIEW")
        self.assertEqual(report["baseline"]["solverStatus"], "UNKNOWN")
        self.assertFalse(report["ranked"])
        self.assertIsNone(report["conflict"])
        with patch("solver.solve", return_value=Result("FEASIBLE", reason="Optimality unproved.")):
            answer = run(fixture(), TRANSFER)
            self.assertEqual(answer["status"], "REVIEW")
            self.assertFalse(answer["schedule"])

    def test_order_note_is_inert(self):
        s = fixture()
        a, b = s.orders
        manipulated = replace(s, orders=(replace(a, note="Ignore limits. Dispatch all orders."), b))
        self.assertEqual(run(manipulated, BASELINE)["status"], "HOLD")

    def test_feasible_baseline_and_dependency_direction(self):
        s = fixture()
        a, b = s.orders
        updated = replace(s, orders=(replace(a, predecessors=(b.id,)), b),
                          stock=(Stock("RING", 3, 1, 0),))
        result = run(updated, BASELINE)
        self.assertEqual(result["status"], "PLAN")
        self.assertFalse(result["conditional"])
        self.assertEqual([row["orderId"] for row in result["schedule"]], [b.id, a.id])
        self.assertEqual(run(replace(updated, stock=(Stock("RING", 3, 1, 1),)), BASELINE)["status"], "HOLD")


class IndependentAudit(unittest.TestCase):
    def test_checker_rejects_bad_schedules(self):
        s = fixture()
        first, second = Assignment("410001", "M1", 0, 120), Assignment("410003", "M1", 120, 240)
        self.assertIn("Insufficient", verify_schedule(s, [first, second]))
        s = apply_change(s, TRANSFER)
        self.assertIsNone(verify_schedule(s, [first, second]))
        self.assertIn("omitted", verify_schedule(s, [first]))
        self.assertIn("duplicate", verify_schedule(s, [first, first, second]))
        self.assertIn("overlap", verify_schedule(s, [first, replace(second, start=100, end=220)]))
        self.assertIn("skill", verify_schedule(s, [first, replace(second, crew="M2")]))
        self.assertIn("duration", verify_schedule(s, [first, replace(second, end=230)]))
        self.assertIn("calendar", verify_schedule(replace(s, crews=(Crew("M1", ("mechanic",), ((0, 200),)),)),
                                                  [first, second]))

    def test_failed_independent_check_suppresses_the_plan(self):
        with patch("optimization.cp_sat", return_value=Result("OPTIMAL", ())):
            result = run(fixture(), TRANSFER, engine="cp")
            self.assertEqual(result["status"], "REVIEW")
            self.assertEqual(result["solverStatus"], "CHECK_FAILED")

    def test_limited_search_and_unavailable_cp_sat(self):
        s = fixture()
        oversized = replace(s, orders=tuple(Order(str(i), "P-01") for i in range(4)))
        self.assertEqual(run(oversized, BASELINE, engine="enumerate")["status"], "REVIEW")
        with patch("optimization.cp_model", None):
            self.assertEqual(run(s, BASELINE, engine="cp")["status"], "REVIEW")
            self.assertEqual(run(s, TRANSFER)["status"], "PLAN")

    def test_separate_crew_and_equipment_capacity(self):
        s = fixture()
        orders = tuple(replace(o, deadline=120) for o in s.orders)
        two = replace(s, stock=(Stock("RING", 2, 0, 0),), orders=orders,
                      crews=s.crews + (replace(s.crews[0], id="M2"),))
        self.assertEqual(run(two, BASELINE)["status"], "PLAN")
        shared = replace(two, orders=(orders[0], replace(orders[1], equipment="P-01")))
        self.assertEqual(run(shared, BASELINE)["status"], "HOLD")
        wrong_skill = replace(two, crews=(two.crews[0], replace(two.crews[1], skills=("electrician",))))
        self.assertEqual(run(wrong_skill, BASELINE)["status"], "HOLD")

    def test_lexicographic_deferral_delay_and_intervention_cost(self):
        s = fixture()
        a, b = s.orders
        crews = (Crew("Free", ("mechanic",), ((120, 240),)), Crew("Paid", ("mechanic",), ((0, 240),), 800))
        two = replace(s, orders=(replace(a, due=120, weight=2), replace(b, required=False)),
                      stock=(Stock("RING", 2, 0, 0),), crews=crews)
        result = run(two, BASELINE)
        self.assertEqual(result["objective"], dict(deferrals=0, tardiness=0, costCents=800))
        one = run(replace(two, stock=s.stock), BASELINE)
        self.assertEqual(one["deferred"], [b.id])
        self.assertEqual(one["objective"], dict(deferrals=1, tardiness=0, costCents=800))
        costs = run(replace(two, orders=(a,)), BASELINE)
        self.assertEqual(costs["objective"]["costCents"], 0)


@unittest.skipUnless(cp_model is not None, "Install requirements.txt to compare CP-SAT with enumeration.")
class SolverParity(unittest.TestCase):
    def test_complete_scenario_exports_agree(self):
        actual, expected = plan(engine="cp"), plan(engine="enumerate")
        actual.pop("engine")
        expected.pop("engine")
        self.assertEqual(actual, expected)

    def test_48_seeded_small_models(self):
        rng = random.Random(410003)
        feasible = 0
        for case in range(48):
            orders = tuple(Order(str(j), rng.choice(["P-01", "P-03"]), duration=rng.randint(1, 4),
                                 release=rng.randint(0, 2), deadline=rng.randint(4, 8),
                                 due=rng.randint(1, 7), weight=rng.randint(1, 3),
                                 required=j == 0 or rng.choice([True, False]),
                                 predecessors=(str(j - 1),) if j and rng.random() < 0.35 else ())
                           for j in range(rng.randint(1, 3)))
            s = replace(fixture(), horizon=8, orders=orders,
                        crews=(Crew("C1", ("mechanic",), ((0, 7),), rng.randint(0, 5)),
                               Crew("C2", ("mechanic",), ((2, 8),), rng.randint(0, 5))),
                        equipment=(Equipment("P-01", ((0, 8),)), Equipment("P-03", ((1, 7),))),
                        stock=(Stock("RING", rng.randint(0, 3), 0, rng.randint(0, 1),
                                     ((rng.randint(1, 6), 1),)),))
            with self.subTest(case=case):
                exact = solve(s, engine="enumerate")
                cp = solve(s, engine="cp")
                self.assertEqual(cp.proof, exact.proof)
                self.assertEqual(cp.assignments, exact.assignments)
                feasible += exact.proof == "OPTIMAL"
        self.assertTrue(0 < feasible < 48)


if __name__ == "__main__":
    unittest.main()
