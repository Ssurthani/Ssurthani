import json
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import Mock, patch

from copilot import CASES, HERE, analyze
from evaluate import GOLD, metrics
from sap_adapter import propose

INDEX = {c["id"]: c for c in CASES}
CREDIT = INDEX["SO-1048"]
VALID = {"policy_id": "OTC-01", "evidence_ids": ["DLV-1048", "CREDIT-81"]}


def response(content, finish="stop"):
    message = SimpleNamespace(content=content)
    return SimpleNamespace(choices=[SimpleNamespace(message=message, finish_reason=finish)])


class RoutingTests(unittest.TestCase):
    def test_gold_and_retrieval(self):
        rows, errors = metrics()
        self.assertEqual(errors, [])
        self.assertEqual(rows["Question"]["hit@3"], 3)
        self.assertEqual(rows["Question + status"]["hit@3"], 7)

    def test_demo_reproduces_offline_output(self):
        saved = json.loads((HERE / "demo.json").read_text(encoding="utf-8"))
        self.assertEqual(saved, [analyze(c) for c in CASES])

    def test_same_question_different_owners(self):
        cases = [INDEX[f"INV-{i}"] for i in (2206, 2207, 2208)]
        self.assertEqual(len({c["question"] for c in cases}), 1)
        self.assertEqual([analyze(c)["owner"] for c in cases],
                         ["Customer master data", "Product master data", "SD and finance integration"])

    def test_required_evidence_removal_forces_escalation(self):
        for case in CASES:
            result = analyze(case)
            if result["decision"] == "route":
                for evidence in result["evidence"]:
                    with self.subTest(case=case["id"], omit=evidence["id"]):
                        subset = [f for f in case["facts"] if f["id"] != evidence["id"]]
                        self.assertEqual(analyze(dict(case, facts=subset))["decision"], "escalate")

    def test_two_holds_are_detected_even_with_a_one_policy_shortlist(self):
        self.assertIn("Multiple", analyze(INDEX["SO-1162"], k=1)["reason"])

    def test_missing_retrieval_is_never_replaced_by_the_first_hit(self):
        self.assertIn("shortlist", analyze(INDEX["INV-2207"], k=1)["reason"])

    def test_invalid_records_fail_closed(self):
        for key, value in [("field", "unrecognized"), ("value", "unknown"), ("id", "DLV-1048")]:
            case = deepcopy(CREDIT)
            case["facts"][0][key] = value
            self.assertEqual(analyze(case)["decision"], "escalate")

    def test_unresolved_cases_never_invoke_the_model(self):
        reviewer = Mock()
        for case in CASES:
            if GOLD[case["id"]] is None:
                result = analyze(case, propose=reviewer)
                self.assertFalse(result["model_called"])
        reviewer.assert_not_called()

    def test_accepted_review_uses_only_source_text(self):
        result = analyze(CREDIT, propose=lambda packet: VALID)
        self.assertTrue(result["model_called"])
        self.assertEqual(result["policy"], "OTC-01")
        self.assertEqual(result["action"], analyze(CREDIT)["action"])
        self.assertEqual({e["id"] for e in result["evidence"]}, set(VALID["evidence_ids"]))

    def test_abstention_and_invalid_proposals(self):
        for proposal in [
            {"policy_id": "ABSTAIN", "evidence_ids": []},
            dict(VALID, policy_id="OTC-07"),
            dict(VALID, evidence_ids=["CREDIT-81", "DLV-9999"]),
            dict(VALID, evidence_ids=["CREDIT-81", "ADR-1048"]),
            dict(VALID, evidence_ids=["CREDIT-81", "CREDIT-81"]),
            dict(VALID, evidence_ids=["CREDIT-81"]),
            dict(VALID, evidence_ids=[{}]),
            dict(VALID, action="Release order"),
            None,
        ]:
            with self.subTest(proposal=proposal):
                result = analyze(CREDIT, propose=lambda packet: proposal)
                self.assertEqual(result["decision"], "escalate")
                self.assertNotIn("Release order", json.dumps(result))

    def test_provider_failure_does_not_silently_approve_or_leak(self):
        reviewer = Mock(side_effect=RuntimeError("sensitive-response"))
        result = analyze(CREDIT, propose=reviewer)
        self.assertEqual(result["decision"], "escalate")
        self.assertIsNone(result["model_called"])
        self.assertNotIn("sensitive-response", json.dumps(result))


@patch.dict("os.environ", {"OTC_DEPLOYMENT_ID": "fixture"})
class AdapterContractTests(unittest.TestCase):
    def test_sdk_shape_and_packet(self):
        create = Mock(return_value=response(json.dumps(VALID)))
        result = analyze(CREDIT, propose=lambda packet: propose(packet, create=create))
        self.assertEqual(result["policy"], "OTC-01")
        args = create.call_args.kwargs
        self.assertEqual(args["deployment_id"], "fixture")
        packet = json.loads(args["messages"][1]["content"])
        self.assertEqual(set(packet), {"question", "facts", "candidates"})
        self.assertEqual(len(packet["candidates"]), 3)

    def test_truncated_non_json_and_duplicate_key_answers_are_rejected(self):
        for reply in [response("{}", "length"), response("text"), response('{"x":1,"x":2}')]:
            with self.assertRaises(ValueError):
                propose({}, create=Mock(return_value=reply))


if __name__ == "__main__":
    unittest.main()
