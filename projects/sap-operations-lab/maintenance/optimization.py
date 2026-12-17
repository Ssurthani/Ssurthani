"""Exact, minute-resolution scheduling with two independent search methods."""
from collections import defaultdict
from dataclasses import dataclass
from itertools import product
from math import prod
from time import monotonic

from case_data import Assignment
from checks import verify_schedule

try:
    from ortools.sat.python import cp_model
except ImportError:
    cp_model = None


@dataclass(frozen=True)
class Result:
    proof: str
    assignments: tuple[Assignment, ...] = ()
    reason: str = ""


def engine_name(engine):
    if engine == "auto":
        return "cp" if cp_model is not None else "enumerate"
    if engine not in ("cp", "enumerate"):
        raise ValueError("Unknown optimization engine.")
    return engine


def score(s, assignments):
    """Lexicographic key. Cost is in cents and never added to a time or count."""
    a = {row.order_id: row for row in assignments}
    costs = {crew.id: crew.premium_cents for crew in s.crews}
    tardiness = sum(o.weight * max(0, a[o.id].end - o.due) for o in s.orders if o.id in a)
    tie = tuple((a[k].start, a[k].crew) if k in a else (s.horizon + 1, "")
                for k in sorted(o.id for o in s.orders))
    return len(s.orders) - len(a), tardiness, sum(costs[row.crew] for row in assignments), tie


def exhaustive(s, until, ignored, feasibility_only):
    """Enumerate every crew/start combination. Verify complete candidates directly."""
    domains = []
    for o in s.orders:
        domain = [] if o.required else [None]
        for c in s.crews:
            if o.skill not in c.skills:
                continue
            for start in range(o.release, min(s.horizon, o.deadline) - o.duration + 1):
                end = start + o.duration
                if any(left <= start and end <= right for left, right in c.windows):
                    domain.append(Assignment(o.id, c.id, start, end))
        domains.append(domain)
    if prod(map(len, domains)) > 2_000_000:
        return Result("UNKNOWN", reason="Enumeration limit exceeded. Use CP-SAT.")
    best, best_key = None, None
    for rows in product(*domains):
        if monotonic() >= until:
            return Result("UNKNOWN", reason="Enumeration timed out before proof.")
        assignments = tuple(row for row in rows if row is not None)
        if verify_schedule(s, assignments, ignored) is not None:
            continue
        if feasibility_only:
            return Result("FEASIBLE", assignments)
        key = score(s, assignments)
        if best_key is None or key < best_key:
            best, best_key = assignments, key
    return Result("OPTIMAL", best) if best is not None else Result("INFEASIBLE")


def cp_sat(s, until, ignored, feasibility_only):
    if cp_model is None:
        return Result("UNKNOWN", reason="CP-SAT was requested but OR-Tools is unavailable.")
    m = cp_model.CpModel()
    start, end, present, crew_vars = {}, {}, {}, {}
    by_crew, by_equipment = defaultdict(list), defaultdict(list)
    delay, cost, tie = [], [], {}
    crews = sorted(s.crews, key=lambda c: c.id)
    equipment = {e.id: e for e in s.equipment}

    def window(openings, selected, begin, finish, label):
        flags = []
        for n, (left, right) in enumerate(openings):
            inside = m.new_bool_var(f"{label}_window_{n}")
            m.add(begin >= left).only_enforce_if(inside)
            m.add(finish <= right).only_enforce_if(inside)
            flags.append(inside)
        m.add(sum(flags) == selected)

    for o in s.orders:
        k = o.id
        start[k] = b = m.new_int_var(0, s.horizon, f"start_{k}")
        end[k] = e = m.new_int_var(0, s.horizon, f"end_{k}")
        present[k] = p = m.new_bool_var(f"present_{k}")
        if o.required:
            m.add(p == 1)
        m.add(b >= o.release).only_enforce_if(p)
        m.add(e <= o.deadline).only_enforce_if(p)
        m.add(b == 0).only_enforce_if(p.Not())
        m.add(e == 0).only_enforce_if(p.Not())
        by_equipment[o.equipment].append(m.new_optional_interval_var(b, o.duration, e, p, k))
        window(equipment[o.equipment].windows, p, b, e, k)
        options, ranks = [], []
        for rank, c in enumerate(crews):
            if o.skill not in c.skills:
                continue
            label = f"{k}_{c.id}"
            crew_vars[k, c.id] = uses = m.new_bool_var(label)
            by_crew[c.id].append(m.new_optional_interval_var(b, o.duration, e, uses, label))
            window(c.windows, uses, b, e, label)
            options.append(uses)
            ranks.append(uses * rank)
            cost.append(uses * c.premium_cents)
        m.add(sum(options) == p)
        late = m.new_int_var(0, s.horizon, f"late_{k}")
        m.add_max_equality(late, [0, e - o.due])
        delay.append(o.weight * late)
        tie[k] = (b + (1 - p) * (s.horizon + 1)) * len(crews) + sum(ranks)

    for o in s.orders:
        for pred in o.predecessors:
            m.add(present[pred] >= present[o.id])
            m.add(start[o.id] >= end[pred]).only_enforce_if(present[o.id])
    for intervals in [*by_crew.values(), *by_equipment.values()]:
        m.add_no_overlap(intervals)
    for stock in s.stock:
        if stock.part in ignored:
            continue
        free = stock.opening - stock.reserve
        if free < 0:
            m.add(False)
        times, delta, active = [0], [free], [True]
        for minute, units in stock.movements:
            times.append(minute)
            delta.append(units)
            active.append(True)
        for o in s.orders:
            if o.part == stock.part:
                times.append(start[o.id])
                delta.append(-o.units)
                active.append(present[o.id])
        m.add_reservoir_constraint_with_active(times, delta, active, 0, sum(max(0, q) for q in delta))

    # A scenario's fixed intervention charge affects cross-scenario ranking only.
    objectives = [len(s.orders) - sum(present.values()), sum(delay), sum(cost)]
    objectives.extend(tie[k] for k in sorted(tie))
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    for target in ([None] if feasibility_only else objectives):
        remaining = until - monotonic()
        if remaining <= 0:
            return Result("UNKNOWN", reason="Optimization time limit reached before proof.")
        solver.parameters.max_time_in_seconds = remaining
        if target is not None:
            m.minimize(target)
        status = solver.solve(m)
        if status == cp_model.INFEASIBLE:
            return Result("INFEASIBLE")
        if status != cp_model.OPTIMAL and not (feasibility_only and status == cp_model.FEASIBLE):
            return Result(solver.status_name(status), reason="CP-SAT did not prove the requested result.")
        if target is not None:
            m.add(target == solver.value(target))
    assignments = tuple(
        Assignment(k, c, solver.value(start[k]), solver.value(end[k]))
        for (k, c), flag in crew_vars.items() if solver.value(flag)
    )
    return Result("FEASIBLE" if feasibility_only else "OPTIMAL", assignments)


def solve(s, engine="auto", seconds=10, ignored=frozenset(), feasibility_only=False):
    if seconds <= 0:
        return Result("UNKNOWN", reason="Time limit reached before any feasibility proof.")
    method = cp_sat if engine_name(engine) == "cp" else exhaustive
    result = method(s, monotonic() + seconds, ignored, feasibility_only)
    if result.proof == "OPTIMAL" or (feasibility_only and result.proof == "FEASIBLE"):
        issue = verify_schedule(s, result.assignments, ignored)
        if issue:
            return Result("CHECK_FAILED", reason=f"Independent feasibility check failed. {issue}")
    return result
