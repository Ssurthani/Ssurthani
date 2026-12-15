"""Synthetic procurement snapshots. Each PO appears on one decision date only."""

from dataclasses import dataclass
from datetime import date, timedelta
from math import exp
from random import Random

START = date(2026, 1, 1)
CUTOFF = date(2026, 9, 1)
AS_OF = date(2026, 12, 15)

# Fictional supplier master: name, frozen historical late rate, planned transit days.
SUPPLIERS = (
    ("Northline", 0.09, 4),
    ("Riverbend", 0.16, 6),
    ("Pine Ridge", 0.06, 3),
    ("Westshore", 0.28, 7),
    ("Red Cedar", 0.13, 5),
    ("Ironcrest", 0.22, 4),
)
# Description and assumed disruption cost range, in hundreds of USD.
MATERIALS = (
    ("Bearing kit", 8, 19),
    ("Servo drive", 19, 41),
    ("Valve body", 12, 32),
    ("Seal pack", 4, 10),
    ("Relay module", 6, 22),
)


@dataclass(frozen=True)
class Snapshot:
    po: str
    as_of: date
    due: date
    supplier: str
    plant: str
    material: str
    prior_late: float
    transit: int
    confirmed: bool
    congestion: float
    changes: int
    cost: int
    loss: int

    @property
    def shortfall(self):
        # A positive value means planned transit exceeds time to the deadline.
        return self.transit - (self.due - self.as_of).days


@dataclass(frozen=True)
class Outcome:
    order: Snapshot
    late: int
    observed: date


def snapshot(rng, as_of, number):
    name, prior, transit = rng.choice(SUPPLIERS)
    material, low, high = rng.choice(MATERIALS)
    plant = rng.choice(("1100", "1200", "1300"))
    slack = rng.choice((-2, -1, 0, 1, 1, 2, 2, 3, 4))
    season = 0.15 if as_of.month >= 10 else 0
    congestion = min(1.0, round(rng.betavariate(2, 4) + season, 2))
    confirmed = rng.random() > 0.12 + prior * 0.45
    changes = rng.choices((0, 1, 2, 3), weights=(51, 31, 14, 4))[0]
    return Snapshot(
        po=str(4500000000 + number),
        as_of=as_of,
        due=as_of + timedelta(days=transit + slack),
        supplier=name,
        plant=plant,
        material=material,
        prior_late=prior,
        transit=transit,
        confirmed=confirmed,
        congestion=congestion,
        changes=changes,
        cost=25 * (rng.randint(2, 10) + transit),
        loss=100 * rng.randint(low, high),
    )


def history(seed=141):
    """The latent delay process is used only to generate labels."""
    rng = Random(seed)
    for i in range((AS_OF - START).days * 12):
        day = START + timedelta(days=i // 12)
        po = snapshot(rng, day, i)
        score = (
            -2.55
            + 4.7 * po.prior_late
            + 0.65 * po.shortfall
            + 1.05 * (not po.confirmed)
            + 1.6 * po.congestion
            + 0.34 * po.changes
            + 0.55 * (po.shortfall > 0 and not po.confirmed)
            + 0.25 * (day >= CUTOFF)
            + rng.gauss(0, 0.55)
        )
        is_late = int(rng.random() < 1 / (1 + exp(-score)))
        # A snapshot's label is released the morning after the due date.
        yield Outcome(po, is_late, po.due + timedelta(days=1))


def split(records):
    train, test = [], []
    for row in records:
        if row.observed < CUTOFF:
            train.append(row)
        elif CUTOFF <= row.order.as_of and row.observed < AS_OF:
            test.append(row)
    return train, test


def open_orders(seed=32):
    rng = Random(seed)
    return [snapshot(rng, AS_OF, 100000 + i) for i in range(1, 13)]
