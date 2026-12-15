"""Evaluate retrieval independently of routing, without calling a model."""

from copilot import CASES, analyze, rank

# Hand-authored expected outcomes. None means mandatory human diagnosis.
GOLD = {
    "SO-1048": "OTC-01",
    "SO-1092": "OTC-02",
    "INV-2206": "OTC-03",
    "INV-2207": "OTC-04",
    "INV-2208": "OTC-05",
    "PAY-3021": "OTC-06",
    "SO-1123": "OTC-07",
    "SO-1159": None,
    "SO-1162": None,
    "INV-2221": None,
    "SO-1164": None,
    "SO-1178": None,
}


def metrics(cases=CASES):
    by_case = {c["id"]: c for c in cases}
    if set(by_case) != set(GOLD) or len(cases) != len(GOLD):
        raise ValueError("Each labeled document requires exactly one test case")

    routed = [c for c in cases if GOLD[c["id"]]]
    results = {}
    for variant, use_facts in [("Question", False), ("Question + status", True)]:
        positions = []
        for case in routed:
            hits = rank(case, with_facts=use_facts)
            target = GOLD[case["id"]]
            position = next((i for i, h in enumerate(hits, 1) if h["id"] == target), None)
            positions.append(position)
        results[variant] = {
            "hit@1": positions.count(1),
            "hit@3": sum(bool(p) for p in positions),
            "mrr@3": sum(1 / p for p in positions if p) / len(positions),
            "n": len(positions),
        }
    decisions = {case["id"]: analyze(case) for case in cases}
    errors = [
        doc_id for doc_id, expected in GOLD.items()
        if decisions[doc_id]["policy"] != expected
        or decisions[doc_id]["decision"] != ("route" if expected else "escalate")
    ]
    return results, errors


if __name__ == "__main__":
    rows, errors = metrics()
    for label, row in rows.items():
        print(f"{label:20} Hit@1 {row['hit@1']}/{row['n']}   "
              f"Hit@3 {row['hit@3']}/{row['n']}   MRR@3 {row['mrr@3']:.3f}")
    print(f"End-to-end decisions {len(GOLD) - len(errors)}/{len(GOLD)} matched")
    if errors:
        raise SystemExit(f"Unexpected outcomes for {', '.join(errors)}")
