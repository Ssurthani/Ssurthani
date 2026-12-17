"""Read-only recovery planner for the two synthetic plant sites."""
import argparse
import hashlib
import json
from dataclasses import asdict, replace

from case_data import BASELINE, OVERTIME, SCENARIOS, TRANSFER, apply_change, fixture
from checks import donor_projection, evidence_gaps, verify_transfer
from optimization import engine_name, score, solve


def conflict_set(s, engine, seconds):
    """Deletion filter over mandatory-order and material assumptions.

    Calendars, precedence, durations and crew qualifications stay fixed. This
    diagnostic never relaxes the plan returned to the maintenance planner.
    """
    clauses = [f"required:{o.id}" for o in s.orders if o.required]
    clauses += [f"stock:{item.part}" for item in s.stock]

    def probe(keep):
        orders = tuple(replace(o, required=f"required:{o.id}" in keep) for o in s.orders)
        ignore = {item.part for item in s.stock if f"stock:{item.part}" not in keep}
        return solve(replace(s, orders=orders), engine, seconds, ignore, True).proof

    for clause in list(clauses):
        rest = [r for r in clauses if r != clause]
        proof = probe(rest)
        if proof == "INFEASIBLE":
            clauses = rest
        elif proof != "FEASIBLE":
            return None
    # Removing additional restrictions preserves every earlier feasibility witness.
    orders = [o for o in s.orders if f"required:{o.id}" in clauses]
    stocks = [i for i in s.stock if f"stock:{i.part}" in clauses]
    deadline = max((o.deadline for o in orders), default=s.horizon)
    window = [s.clock(0), s.clock(min(deadline, s.horizon))]
    resource, needed, available = "Scheduling constraints", None, None
    explanation = "The required work conflicts with the authorized resources or operating windows."
    if len(stocks) == 1:
        stock = stocks[0]
        resource = stock.part
        needed = sum(o.units for o in orders if o.part == resource)
        available = stock.opening - stock.reserve + sum(q for t, q in stock.movements if t <= deadline)
        if needed > available:
            explanation = (f"Orders {', '.join(o.id for o in orders)} need {needed} {resource} "
                           f"by {window[1]}. Plant {s.plant} has {available} available.")
        else:
            explanation = f"{resource} is unavailable at a required start or reserve checkpoint."
    return dict(orders=[o.id for o in orders], resource=resource, required=needed,
                available=available, window=window, requirements=clauses,
                explanation=explanation, irreducible=True,
                fixedConstraints=["crew", "equipment", "calendars", "dependencies", "deadlines"])


def receipt_limit(s, engine, seconds):
    """Find the last receiving-site minute that works with one extra unit.

    Earlier receipt can only help receiving-site feasibility. Donor availability
    and transport eligibility are checked separately at each actual candidate.
    """
    lo, hi, latest = 0, s.horizon, None
    while lo <= hi:
        mid = (lo + hi) // 2
        trial = apply_change(s, replace(TRANSFER, arrival=mid))
        proof = solve(trial, engine, seconds, feasibility_only=True).proof
        if proof == "FEASIBLE":
            latest, lo = mid, mid + 1
        elif proof == "INFEASIBLE":
            hi = mid - 1
        else:
            return None
    return latest


def stock_series(s, assignments, change):
    item = next(i for i in s.stock if i.part == s.donor.part)
    units = item.opening
    points = [dict(time=s.clock(0), units=units, event="Opening after commitments")]
    events = [(t, 0, q, "Confirmed movement") for t, q in item.movements]
    if change.arrival is not None:
        events.append((change.arrival, 0, change.quantity, "Proposed receipt"))
    by_id = {o.id: o for o in s.orders}
    for a in assignments:
        order = by_id[a.order_id]
        if order.part == item.part:
            events.append((a.start, 1, -order.units, "Start " + a.order_id))
    for minute, _, qty, event in sorted(events):
        units += qty
        points.append(dict(time=s.clock(minute), units=units, event=event))
    return points


def run(s, change, engine="auto", seconds=10, latest=None, conflict=None):
    gaps = evidence_gaps(s)
    data = dict(id=change.id, label=change.label, status="REVIEW", conditional=change != BASELINE,
                solverStatus="NOT_RUN", explanation="", arrival=None, latestArrival=None,
                donor=None, stock=[], schedule=[], deferred=[], objective=None,
                evidenceIds=["SHIFT-" + s.shift_id, "MODEL-" + change.id],
                late=[], recovered=[], coverageGaps=gaps, checked=False,
                interventionCostCents=change.cost_cents)
    if gaps:
        data["explanation"] = " ".join(gaps)
        return data
    if latest is not None:
        data["latestArrival"] = s.clock(latest)
    if change.arrival is not None:
        data["arrival"] = s.clock(change.arrival)
        data["evidenceIds"].extend([s.policy, f"STOCK-{s.donor_plant}"])
        donor, error = donor_projection(s, change)
        data["donor"] = donor
        if bool(error) != bool(verify_transfer(s, change)):
            data.update(explanation="Donor checks disagree.", solverStatus="CHECK_FAILED")
            return data
        if error:
            data.update(status="INELIGIBLE", explanation=error)
            return data
    model = apply_change(s, change)
    data["stock"] = stock_series(s, (), change)
    result = solve(model, engine, seconds)
    data["solverStatus"] = result.proof
    if result.proof == "INFEASIBLE":
        msg = "No schedule satisfies all mandatory constraints."
        if change == OVERTIME and conflict and conflict["resource"] == s.donor.part:
            msg = f"An extra crew hour leaves the {s.donor.part} shortage unresolved."
        if change.arrival is not None and latest is not None and change.arrival > latest:
            msg = f"Receipt at {s.clock(change.arrival)} misses the latest viable start of {s.clock(latest)}."
            needs = [o for o in s.orders if o.required and o.part == s.donor.part]
            if needs and len({o.duration for o in needs}) == 1:
                msg += f" A {needs[0].duration}-minute operation would finish at {s.clock(change.arrival + needs[0].duration)}."
        data.update(status="HOLD", explanation=msg)
        return data
    if result.proof != "OPTIMAL":
        data["explanation"] = result.reason
        return data
    by_id = {o.id: o for o in s.orders}
    rows = sorted(result.assignments, key=lambda a: (a.start, a.order_id))
    scheduled = {a.order_id for a in rows}
    deferred, late, premium, _ = score(model, rows)
    objective = dict(deferrals=deferred, tardiness=late, costCents=change.cost_cents + premium)
    schedule = [dict(orderId=a.order_id, crew=a.crew, equipment=by_id[a.order_id].equipment,
                     start=s.clock(a.start), end=s.clock(a.end)) for a in rows]
    message = "All mandatory operations fit their authorized windows."
    if change.arrival is not None:
        message = (f"With a confirmed receipt at {s.clock(change.arrival)}, all mandatory orders fit. "
                   f"Plant {s.donor_plant} would retain {data['donor']['after']} after departure.")
    data.update(status="PLAN", schedule=schedule, stock=stock_series(s, rows, change),
                deferred=sorted(set(by_id) - scheduled), objective=objective, checked=True,
                late=[a.order_id for a in rows if a.end > by_id[a.order_id].due],
                explanation=message)
    return data


def plan(snapshot=None, engine="auto", seconds=10):
    s = fixture() if snapshot is None else snapshot
    engine = engine_name(engine)
    baseline = run(s, BASELINE, engine, seconds)
    conflict = latest = None
    if baseline["status"] == "HOLD":
        conflict = conflict_set(s, engine, seconds)
        if conflict:
            baseline["explanation"] = conflict["explanation"]
            if conflict["resource"] == s.donor.part:
                latest = receipt_limit(s, engine, seconds)
                baseline["latestArrival"] = s.clock(latest) if latest is not None else None
    options = [run(s, change, engine, seconds, latest, conflict) for change in SCENARIOS[1:]]
    eligible = [o for o in options if o["status"] == "PLAN"]
    if baseline["status"] == "HOLD":
        for o in eligible:
            o["recovered"] = [a["orderId"] for a in o["schedule"]]
    ranked = sorted(eligible, key=lambda o: (o["objective"]["deferrals"], o["objective"]["tardiness"],
                                             o["objective"]["costCents"], o["id"]))
    action = "Review the baseline with the maintenance planner."
    if baseline["status"] == "REVIEW":
        action = "Resolve evidence gaps or obtain a solver proof before planning."
    elif baseline["status"] == "HOLD":
        action = "Review the conflict with maintenance planning."
        if ranked and ranked[0]["donor"]:
            action = "Confirm release and arrival time with materials planning."
    orders = [dict(id=o.id, part=o.part, units=o.units, duration=o.duration, skill=o.skill,
                   equipment=o.equipment, predecessors=list(o.predecessors),
                   deadline=s.clock(o.deadline) if s.anchor and isinstance(o.deadline, int) else None,
                   required=o.required) for o in s.orders]
    evidence = ["SHIFT-" + s.shift_id, *["ORDER-" + o.id for o in s.orders],
                "STOCK-" + s.plant, "STOCK-" + s.donor_plant, s.policy]
    evidence.extend("MODEL-" + change.id for change in SCENARIOS)
    fingerprint = hashlib.sha256(json.dumps(dict(snapshot=asdict(s), scenarios=[asdict(c) for c in SCENARIOS]),
                                           default=str, sort_keys=True).encode()).hexdigest()
    return dict(plant=s.plant, shiftId=s.shift_id, date=s.anchor.date().isoformat() if s.anchor else None,
                timezone=s.timezone, asOf=s.as_of.isoformat() if s.as_of else None,
                captured=s.captured.isoformat() if s.captured else None, policy=s.policy,
                fingerprint=fingerprint, engine="OR-Tools CP-SAT" if engine == "cp" else "Exact enumeration",
                engineVersion="1.0", orders=orders, baseline=baseline, alternatives=options,
                conflict=conflict, owner="Materials planner", nextAction=action, evidenceIds=evidence,
                ranked=[o["id"] for o in ranked], synthetic=True, writes=0,
                availability=dict(crews=[asdict(c) for c in s.crews], equipment=[asdict(e) for e in s.equipment],
                                  stock=[asdict(i) for i in s.stock], donor=asdict(s.donor) if s.donor else None,
                                  leadMinutes=s.lead, anchor=s.anchor.isoformat() if s.anchor else None))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="Emit the complete replay to stdout.")
    parser.add_argument("--engine", choices=("auto", "cp", "enumerate"), default="auto")
    parser.add_argument("--seconds", type=float, default=10, help="Proof budget per solve.")
    args = parser.parse_args()
    report = plan(engine=args.engine, seconds=args.seconds)
    if args.json:
        print(json.dumps(report, ensure_ascii=True, allow_nan=False))
    else:
        print(f"Plant {report['plant']} | {report['shiftId']} | {report['date']} | {report['engine']}")
        for entry in [report["baseline"], *report["alternatives"]]:
            qualifier = " (conditional)" if entry["status"] == "PLAN" and entry["conditional"] else ""
            print(f"{entry['label']}  {entry['status']}{qualifier}  {entry['explanation']}")
            for row in entry["schedule"]:
                print(f"  {row['start']}-{row['end']}  {row['crew']}  {row['orderId']}")
        print(report["nextAction"], "No stock was reserved and no order was dispatched.")
