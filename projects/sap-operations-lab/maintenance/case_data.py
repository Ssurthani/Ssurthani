"""Immutable synthetic shift. All offsets are whole minutes from the dated anchor."""
from dataclasses import dataclass, replace
from datetime import datetime, timedelta


@dataclass(frozen=True)
class Order:
    id: str
    equipment: str
    duration: int = 120
    skill: str = "mechanic"
    part: str = "RING"
    units: int = 1
    predecessors: tuple[str, ...] = ()
    required: bool = True
    deadline: int = 240           # Hard latest completion
    due: int = 240                # Soft target for weighted tardiness
    weight: int = 1
    release: int = 0
    note: str = ""                # Inert business text


@dataclass(frozen=True)
class Crew:
    id: str
    skills: tuple[str, ...]
    windows: tuple[tuple[int, int], ...]
    premium_cents: int = 0         # Approved additional cost per assignment


@dataclass(frozen=True)
class Equipment:
    id: str
    windows: tuple[tuple[int, int], ...]


@dataclass(frozen=True)
class Stock:
    part: str
    on_hand: int
    committed: int
    reserve: int
    # Signed, confirmed movements after opening commitments have been deducted.
    # All movements at a minute settle before that minute's consumption.
    movements: tuple[tuple[int, int], ...] = ()

    @property
    def opening(self):
        return self.on_hand - self.committed


@dataclass(frozen=True)
class Snapshot:
    plant: str
    shift_id: str
    timezone: str
    anchor: datetime
    captured: datetime
    as_of: datetime
    orders: tuple[Order, ...]
    crews: tuple[Crew, ...]
    equipment: tuple[Equipment, ...]
    stock: tuple[Stock, ...]
    donor_plant: str
    donor: Stock
    lead: int
    horizon: int = 300
    max_age_minutes: int = 30
    coverage_gaps: tuple[str, ...] = ()
    policy: str = "PM-RESERVE-07"

    def clock(self, minute):
        return (self.anchor + timedelta(minutes=minute)).strftime("%H:%M")


@dataclass(frozen=True)
class Scenario:
    id: str
    label: str
    cost_cents: int = 0
    extra_minutes: int = 0
    arrival: int | None = None
    quantity: int = 0
    donor_on_hand: int | None = None


@dataclass(frozen=True)
class Assignment:
    order_id: str
    crew: str
    start: int
    end: int


def fixture():
    """The opening balances are gross less recorded commitments exactly once."""
    return Snapshot(
        plant="A", shift_id="AM-01", timezone="Europe/Berlin",
        anchor=datetime.fromisoformat("2026-12-17T08:00:00+01:00"),
        captured=datetime.fromisoformat("2026-12-17T07:50:00+01:00"),
        as_of=datetime.fromisoformat("2026-12-17T07:55:00+01:00"),
        orders=(Order("410001", "P-01"), Order("410003", "P-03")),
        crews=(Crew("M1", ("mechanic",), ((0, 240),)),),
        equipment=(Equipment("P-01", ((0, 300),)), Equipment("P-03", ((0, 300),))),
        stock=(Stock("RING", 2, 1, 0),),
        donor_plant="B", donor=Stock("RING", 4, 1, 2), lead=90,
    )


BASELINE = Scenario("baseline", "Current shift")
OVERTIME = Scenario("overtime", "Add one hour of crew time", 6500, extra_minutes=60)
TRANSFER = Scenario("transfer-0930", "Transfer by 09:30", 3500, arrival=90, quantity=1)
LATE = replace(TRANSFER, id="transfer-1030", label="Transfer at 10:30", arrival=150)
RESERVE = replace(TRANSFER, id="donor-minimum", label="Plant B at reserve", donor_on_hand=3)
SCENARIOS = BASELINE, OVERTIME, TRANSFER, LATE, RESERVE


def apply_change(snapshot, scenario):
    """Build an isolated receiving-site model. The caller must verify donor eligibility."""
    crews = snapshot.crews
    stock = snapshot.stock
    if scenario.extra_minutes:
        crew = crews[0]
        start, end = crew.windows[-1]
        windows = crew.windows[:-1] + ((start, end + scenario.extra_minutes),)
        crews = (replace(crew, windows=windows),) + crews[1:]
    if scenario.arrival is not None:
        stock = tuple(
            replace(item, movements=item.movements + ((scenario.arrival, scenario.quantity),))
            if item.part == snapshot.donor.part else item
            for item in stock
        )
    return replace(snapshot, crews=crews, stock=stock)
