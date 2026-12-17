"""Input controls and independent, non-solver feasibility checks."""
from collections import defaultdict
from datetime import timedelta
from graphlib import CycleError, TopologicalSorter
from itertools import combinations


def nonnegative(*numbers):
    return all(type(n) is int and 0 <= n <= 10**9 for n in numbers)


def evidence_gaps(s):
    """Reject incomplete evidence before attempting a feasibility proof."""
    gaps = list(s.coverage_gaps)
    if not all((s.plant, s.shift_id, s.timezone, s.policy, s.donor_plant)):
        gaps.append("Missing shift, site or policy reference.")
    if not all(t and t.utcoffset() is not None for t in (s.as_of, s.captured, s.anchor)):
        gaps.append("Timestamps must include their UTC offset.")
    elif not (s.captured <= s.as_of <= s.anchor and
              s.as_of - s.captured <= timedelta(minutes=s.max_age_minutes)):
        gaps.append("Snapshot is stale or outside its planning window.")
    if not nonnegative(s.lead, s.horizon) or not 1 <= s.horizon <= 1440:
        return gaps + ["Missing or invalid planning horizon or transfer lead time."]
    for label, rows, attr in (("order", s.orders, "id"), ("crew", s.crews, "id"),
                              ("equipment", s.equipment, "id"), ("stock", s.stock, "part")):
        keys = [getattr(row, attr) for row in rows]
        if not keys or not all(keys) or len(set(keys)) != len(keys):
            gaps.append(f"Missing or duplicate {label} identity.")
    for r in (*s.crews, *s.equipment):
        if not r.windows or any(not nonnegative(a, b) or not a < b <= s.horizon
                                for a, b in r.windows):
            gaps.append(f"Missing or invalid calendar for {r.id}.")
    for crew in s.crews:
        if not crew.skills or not nonnegative(crew.premium_cents):
            gaps.append(f"Incomplete crew evidence for {crew.id}.")
    if not s.donor or s.donor.part not in {item.part for item in s.stock}:
        gaps.append("Missing donor or receiving-site material record.")
    for item in (*s.stock, s.donor):
        if item is None:
            continue
        if (not nonnegative(item.on_hand, item.committed, item.reserve)
                or item.committed > item.on_hand or item.movements is None
                or any(not nonnegative(t) or t > s.horizon or type(q) is not int
                       or abs(q) > 10**9 for t, q in item.movements)):
            gaps.append(f"Incomplete or inconsistent stock evidence for {item.part}.")
    graph = {o.id: o.predecessors for o in s.orders}
    for o in s.orders:
        if (not o.skill or o.equipment not in {e.id for e in s.equipment}
                or o.part not in {item.part for item in s.stock}
                or not nonnegative(o.duration, o.units, o.release, o.deadline, o.weight, o.due)
                or not o.duration or not o.weight or type(o.required) is not bool):
            gaps.append(f"Missing operation, skill, equipment or material detail for {o.id}.")
        if any(pred not in graph for pred in o.predecessors):
            gaps.append(f"Unknown predecessor for {o.id}.")
    try:
        tuple(TopologicalSorter(graph).static_order())
    except CycleError:
        gaps.append("Dependency cycle in order operations.")
    return gaps


def donor_projection(s, change):
    """Return a conditional timeline even if this transfer would breach policy."""
    if change.arrival is None:
        return None, None
    item = s.donor
    on_hand = item.on_hand if change.donor_on_hand is None else change.donor_on_hand
    balance = opening = on_hand - item.committed
    departure = change.arrival - s.lead
    if departure < 0 or change.arrival > s.horizon or change.quantity <= 0:
        return None, "The requested delivery falls outside the approved transport window."
    movements = defaultdict(int)
    for t, q in item.movements:
        movements[t] += q
    movements[departure] -= change.quantity
    points = [dict(time=s.clock(0), units=opening, event="Opening after commitments")]
    low = balance
    at_dispatch = None
    for t in sorted(movements):
        balance += movements[t]
        low = min(low, balance)
        if t == departure:
            at_dispatch = balance
        points.append(dict(time=s.clock(t), units=balance,
                           event="Proposed departure" if t == departure else "Confirmed movement"))
    donor = dict(plant=s.donor_plant, before=opening, reserve=item.reserve, after=at_dispatch,
                 minimum=low, departure=s.clock(departure), timeline=points)
    if low < item.reserve:
        return donor, (f"Plant {s.donor_plant} would fall to {low} {item.part}, "
                       f"below its reserve of {item.reserve}.")
    return donor, None


def verify_schedule(s, assignments, ignored_stock=frozenset()):
    """Check proposed assignments without using any solver expressions or domains.

    s is the shifted receiving model. ignored_stock is only used in diagnostic copies.
    """
    orders = {o.id: o for o in s.orders}
    crew = {c.id: c for c in s.crews}
    equipment = {e.id: e for e in s.equipment}
    assigned = {a.order_id: a for a in assignments}
    if len(assigned) != len(assignments) or set(assigned) - orders.keys():
        return "Unknown or duplicate assignment."
    if any(o.required and o.id not in assigned for o in s.orders):
        return "Required order omitted."
    for a in assignments:
        o = orders[a.order_id]
        if a.crew not in crew or o.skill not in crew[a.crew].skills:
            return "Crew skill mismatch."
        if (type(a.start) is not int or type(a.end) is not int or a.start < o.release
                or a.end > min(o.deadline, s.horizon) or a.end - a.start != o.duration):
            return "Invalid release, duration or completion time."
        for r in (crew[a.crew], equipment[o.equipment]):
            if not any(start <= a.start and a.end <= end for start, end in r.windows):
                return "Operation outside authorized calendar."
        if any(p not in assigned or assigned[p].end > a.start for p in o.predecessors):
            return "Predecessor missing or unfinished."
    for a, b in combinations(assignments, 2):
        if (a.start < b.end and b.start < a.end and
                (a.crew == b.crew or orders[a.order_id].equipment == orders[b.order_id].equipment)):
            return "Crew or equipment overlap."
    for item in s.stock:
        if item.part in ignored_stock:
            continue
        movements = defaultdict(int)
        for minute, qty in item.movements:
            movements[minute] += qty
        for a in assignments:
            o = orders[a.order_id]
            if o.part == item.part:
                movements[a.start] -= o.units
        level = item.opening
        if level < item.reserve:
            return "Opening balance below reserve."
        for minute in sorted(movements):
            level += movements[minute]
            if level < item.reserve:
                return f"Insufficient {item.part} at {s.clock(minute)}."
    return None


def verify_transfer(s, change):
    """Separate direct balance check for the hypothetical shipment."""
    if change.arrival is None:
        return None
    departure = change.arrival - s.lead
    donor = s.donor
    gross = change.donor_on_hand if change.donor_on_hand is not None else donor.on_hand
    initial = gross - donor.committed
    if departure < 0 or change.arrival > s.horizon or initial < donor.reserve or change.quantity <= 0:
        return "Invalid transfer timing, quantity or opening reserve."
    for minute in {departure, *(m for m, _ in donor.movements)}:
        available = initial + sum(q for t, q in donor.movements if t <= minute)
        if minute >= departure:
            available -= change.quantity
        if available < donor.reserve:
            return "Donor reserve breach."
    return None
