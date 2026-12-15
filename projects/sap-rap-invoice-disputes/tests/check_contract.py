"""Offline source wiring checks. Use ADT for activation and ABAP Unit."""

import csv
from decimal import Decimal
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"


def source(filename):
    return (SRC / filename).read_text(encoding="utf-8").lower()


def captures(pattern, code):
    return set(re.findall(pattern, code, flags=re.MULTILINE))


class Contract(unittest.TestCase):
    def test_table_mapping_and_projection(self):
        table = source("zivd_case.tabl.asddl")
        view = source("zi_ivd_dispute.ddls.asddls")
        mapping = source("zi_ivd_dispute.bdef.asbdef").split("mapping for zivd_case")[1]
        projection = source("zc_ivd_dispute.ddls.asddls")
        columns = captures(r"^\s*(?:key\s+)?(\w+)\s*:", table) - {"client"}
        pairs = captures(r"^\s*(?:key\s+)?(\w+)\s+as\s+(\w+),?\s*$", view)
        self.assertGreater(len(columns), 10)
        self.assertEqual(columns, {db for db, _ in pairs})
        mapped = captures(r"^\s*(\w+)\s*=\s*(\w+);", mapping)
        self.assertEqual(pairs, {(db, cds) for cds, db in mapped})
        fields = captures(r"^\s*(?:key\s+)?(\w+),?\s*$", projection)
        self.assertEqual({cds for _, cds in pairs}, fields)

    def test_action_wiring(self):
        bdef = source("zi_ivd_dispute.bdef.asbdef")
        projection = source("zc_ivd_dispute.bdef.asbdef")
        ui = source("zc_ivd_dispute.ddls.asddls")
        handler = source("zbp_i_ivd_dispute.clas.locals_imp.abap")
        actions = captures(r"^\s*action\s*\([^)]*\)\s+(\w+)\s+result", bdef)
        self.assertEqual({"submitforreview", "approveclaim", "rejectclaim"}, actions)
        self.assertEqual(actions, captures(r"dataaction:\s*'(\w+)'", ui))
        self.assertEqual(actions, captures(r"for action dispute~(\w+)", handler))
        for name in actions:
            self.assertIn(f"use action {name};", projection)
            self.assertIn(f"method {name}.", handler)
            self.assertEqual(ui.count(f"dataaction: '{name}'"), 2)

    def test_sample_expectations(self):
        with (ROOT / "tests" / "cases.csv").open(encoding="utf-8") as sample:
            rows = list(csv.DictReader(sample))
        self.assertGreaterEqual(len(rows), 5)
        for row in rows:
            valid = all(row[key].strip() for key in ("supplier", "invoice", "reason"))
            valid &= 0 < Decimal(row["disputed_amount"]) <= Decimal(row["invoice_amount"])
            self.assertEqual("accept" if valid else "reject", row["expected_save"], row)

    def test_local_links(self):
        for page in ROOT.rglob("*.md"):
            for link in captures(r"\]\(([^)]+)\)", page.read_text(encoding="utf-8")):
                if not link.startswith(("https://", "#")):
                    self.assertTrue((page.parent / link).is_file(), f"{page.name}: {link}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
