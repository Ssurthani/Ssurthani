"""Score synthetic purchase orders and choose expediting actions under a budget."""

import argparse
from decimal import Decimal, ROUND_HALF_UP
import json

from history import AS_OF, history, open_orders, split
from model import evaluate, fit


def opportunity(order, model, effectiveness):
    # Quantize the probability shown to the reviewer before calculating dollars.
    risk = round(model.predict(order), 4)
    avoided = Decimal(str(risk)) * order.loss * Decimal(str(effectiveness))
    net = (avoided - order.cost).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return {
        "id": order.po,
        "supplier": order.supplier,
        "plant": order.plant,
        "material": order.material,
        "due": order.due.isoformat(),
        "risk": risk,
        "loss": order.loss,
        "cost": order.cost,
        "net": float(net),
        "drivers": model.explain(order),
    }


def choose(orders, budget):
    """Exact 0/1 knapsack by reachable spend, using integer cents as value."""
    if type(budget) is not int or budget < 0:
        raise ValueError("Budget must be a nonnegative whole dollar amount")
    if len({o["id"] for o in orders}) != len(orders):
        raise ValueError("Purchase order IDs must be unique")
    states = {0: (0, ())}
    for order in orders:
        cost = order["cost"]
        if type(cost) is not int or cost <= 0:
            raise ValueError("Expediting fees must be positive whole dollars")
        net = int(Decimal(str(order["net"])) * 100)
        if net <= 0:
            continue
        # Freeze the previous frontier so an order is selected at most once.
        for spend, (total, chosen) in list(states.items()):
            new_spend = spend + cost
            if new_spend > budget:
                continue
            if new_spend not in states or total + net > states[new_spend][0]:
                states[new_spend] = (total + net, chosen + (order["id"],))
    spend = max(states, key=lambda amount: (states[amount][0], -amount))
    cents, selected = states[spend]
    return {"spend": spend, "net_savings": cents / 100, "selected": list(selected)}


def build(budget=1200, effectiveness=0.65):
    if not 0 <= effectiveness <= 1:
        raise ValueError("Effectiveness must be between 0 and 1")
    train, test = split(history())
    model = fit(train)
    orders = [opportunity(po, model, effectiveness) for po in open_orders()]
    return {
        "as_of": AS_OF.isoformat(),
        "metrics": evaluate(model, train, test),
        "budget": budget,
        "effectiveness": effectiveness,
        **choose(orders, budget),
        "orders": orders,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--budget", type=int, default=1200, help="Whole USD")
    parser.add_argument("--effectiveness", type=float, default=0.65,
                        help="Assumed fraction of delay loss avoided, 0 to 1")
    args = parser.parse_args()
    try:
        result = build(args.budget, args.effectiveness)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2, ensure_ascii=False))
