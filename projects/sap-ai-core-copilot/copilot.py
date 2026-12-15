"""Read-only order-to-cash triage. Run with --help for examples."""

import argparse
import json
import math
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
CASES = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
PLAYBOOK = json.loads((HERE / "playbook.json").read_text(encoding="utf-8"))

# The same vocabulary drives the retrieval query and the human-readable evidence.
STATUS = {
    "credit": {"blocked": "The credit check placed a credit hold on the delivery.",
               "clear": "The credit check passed."},
    "goods_issue": {"posted": "Goods issue has posted.",
                    "pending": "Goods issue is pending."},
    "billing": {"blocked": "An active billing block prevents invoice creation.",
                "created": "The invoice has been created."},
    "posting": {"account_error": "Posting failed during revenue account determination."},
    "payer_group": {"missing": "The payer account assignment group is missing.",
                    "present": "The payer account assignment group is present."},
    "product_group": {"missing": "The product account assignment group is missing.",
                      "present": "The product account assignment group is present."},
    "receipt": {"posted": "An incoming bank receipt has posted."},
    "remittance": {"unmatched": "The remittance reference has no matching open invoice."},
    "ship_to": {"incomplete": "The delivery incompletion log shows an incomplete ship-to address.",
                "complete": "The ship-to address is complete."}
}


def describe(fact):
    return STATUS[fact["field"]][fact["value"]]


def tokens(text):
    stop = {"an", "the", "on", "to", "is", "and", "of", "has", "in", "a", "for", "this"}
    return [w for w in re.findall(r"[a-z0-9]+", text.lower()) if w not in stop]


def rank(case, *, k=3, with_facts=True):
    """BM25 over the curated playbook. A lexical score is not a probability."""
    query = case["question"]
    if with_facts:
        query += " " + " ".join(map(describe, case["facts"]))
    corpus = [Counter(tokens(p["title"] + " " + p["reason"])) for p in PLAYBOOK]
    n = len(corpus)
    mean_length = sum(sum(doc.values()) for doc in corpus) / n
    df = Counter(term for doc in corpus for term in doc)
    k1, b = 1.5, 0.75
    hits = []
    for policy, doc in zip(PLAYBOOK, corpus):
        length_term = k1 * (1 - b + b * sum(doc.values()) / mean_length)
        score = 0.0
        for term in sorted(set(tokens(query)) & doc.keys()):
            idf = math.log(1 + (n - df[term] + 0.5) / (df[term] + 0.5))
            score += idf * (doc[term] * (k1 + 1)) / (doc[term] + length_term)
        if score > 0:
            hits.append({"id": policy["id"], "title": policy["title"], "score": round(score, 3)})
    return sorted(hits, key=lambda h: (-h["score"], h["id"]))[:k]


def supported(policy, facts):
    """One citation per required field. Never infer a missing field from silence."""
    selected = []
    for field, expected in policy["requires"].items():
        matches = [f["id"] for f in facts if f["field"] == field and f["value"] == expected]
        if not matches:
            return []
        selected.append(min(matches))
    return selected


def analyze(case, *, propose=None, k=3):
    """propose(packet) is an optional model boundary. Only verified IDs can pass."""
    facts = case["facts"]
    result = {key: case[key] for key in ("id", "title", "question")}
    result.update(mode="offline" if propose is None else "sap-ai-core", retrieval=[],
                  decision="escalate", owner="Order-to-cash lead", policy=None,
                  evidence=[], model_called=False)

    def escalate(reason, action="Ask a process owner to verify the full document flow."):
        return dict(result, reason=reason, action=action)

    by_id = {}
    values = {}
    for fact in facts:
        try:
            key = fact["id"]
            if not isinstance(key, str) or not key or key in by_id:
                raise ValueError
            by_id[key] = describe(fact)
            values.setdefault(fact["field"], set()).add(fact["value"])
        except (KeyError, ValueError, TypeError):
            return escalate("A source record has an unknown status or an invalid evidence ID.")

    result["evidence"] = [{"id": key, "text": text} for key, text in by_id.items()]
    result["retrieval"] = rank(case, k=k)
    if any(len(v) > 1 for v in values.values()):
        return escalate("Two records disagree on the same status.",
                        "Reconcile the conflicting snapshots and confirm which one is current.")

    # Check the entire policy set so a second active issue cannot hide below top-k.
    matches = [(p, ids) for p in PLAYBOOK if (ids := supported(p, facts))]
    if not matches:
        return escalate("No playbook entry has all of its required evidence.",
                        "Request the missing status records or refer the case for manual diagnosis.")
    if len(matches) > 1:
        return escalate("Multiple exceptions have independent supporting evidence.",
                        "Assign a lead to coordinate the affected teams before shipment.")
    policy, required_ids = matches[0]
    by_policy = {p["id"]: p for p in PLAYBOOK}
    candidates = [by_policy[hit["id"]] for hit in result["retrieval"]]
    if policy not in candidates:
        return escalate("The supported policy fell outside the retrieved shortlist.")

    if propose is not None:
        # Neither the fixture's title nor the reference decision is a model input.
        packet = {"question": case["question"], "facts": facts, "candidates": candidates}
        try:
            proposal = propose(packet)
            result["model_called"] = True
        except Exception:
            # Never print raw SDK errors, tokens, service URLs or untrusted output.
            result["model_called"] = None  # Unknown whether the request reached the model.
            return escalate("The inference request failed or returned unreadable output.",
                            "Check the SAP SDK configuration and deployment with the service owner.")
        if not isinstance(proposal, dict) or set(proposal) != {"policy_id", "evidence_ids"}:
            return escalate("The model response failed the output contract.")
        proposed_ids = proposal["evidence_ids"]
        if proposal["policy_id"] == "ABSTAIN" and proposed_ids == []:
            return escalate("The model requested a human review.")
        if (proposal["policy_id"] != policy["id"] or not isinstance(proposed_ids, list)
                or not all(isinstance(s, str) for s in proposed_ids)
                or sorted(proposed_ids) != sorted(required_ids)):
            return escalate("The proposed route or citations failed the evidence check.")

    return dict(result, decision="route", policy=policy["id"], owner=policy["owner"],
                action=policy["action"], reason=policy["reason"],
                evidence=[{"id": key, "text": by_id[key]} for key in required_ids])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", help="Synthetic document ID or 'all' for offline evaluation")
    parser.add_argument("--sap", action="store_true", help="Request a single SAP AI Core review")
    parser.add_argument("--top-k", type=int, choices=range(1, len(PLAYBOOK) + 1), default=3)
    args = parser.parse_args()
    cases = {c["id"]: c for c in CASES}
    if args.case == "all":
        if args.sap:
            parser.error("Live requests require a single case ID.")
        output = [analyze(c, k=args.top_k) for c in CASES]
    else:
        if args.case not in cases:
            parser.error("Choose a case from cases.json or use all.")
        adapter = None
        if args.sap:
            from sap_adapter import propose
            adapter = propose
        output = analyze(cases[args.case], propose=adapter, k=args.top_k)
    print(json.dumps(output, indent=2))


if __name__ == "__main__":
    main()
