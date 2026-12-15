"""Small, auditable binary classifier. No training platform or API key required."""

from dataclasses import dataclass
from itertools import groupby
from math import exp, sqrt
from operator import mul
from statistics import fmean


def features(order):
    return (
        order.prior_late,
        order.shortfall,
        int(not order.confirmed),
        order.congestion,
        order.changes,
        int(order.shortfall > 0 and not order.confirmed),
    )


def standardize(values, means, scales):
    return tuple((v - m) / s for v, m, s in zip(values, means, scales))


def sigmoid(value):
    if value < 0:
        e = exp(value)
        return e / (1 + e)
    return 1 / (1 + exp(-value))


@dataclass(frozen=True)
class LogisticModel:
    means: tuple
    scales: tuple
    weights: tuple
    intercept: float

    def contributions(self, order):
        z = standardize(features(order), self.means, self.scales)
        return tuple(v * w for v, w in zip(z, self.weights))

    def predict(self, order):
        return sigmoid(self.intercept + sum(self.contributions(order)))

    def explain(self, order):
        labels = (
            f"Supplier late rate {order.prior_late:.0%}",
            f"Transit shortfall {order.shortfall}d" if order.shortfall > 0
            else f"Schedule buffer {-order.shortfall}d",
            "Supplier confirmed" if order.confirmed else "Unconfirmed shipment",
            f"Lane congestion {order.congestion:.0%}",
            f"Schedule changes {order.changes}",
            "Unconfirmed and time short" if order.shortfall > 0 and not order.confirmed
            else "No combined timing flag",
        )
        impacts = zip(self.contributions(order), labels)
        ranked = sorted(impacts, key=lambda pair: abs(pair[0]), reverse=True)
        return [("↑ " if weight > 0 else "↓ ") + label for weight, label in ranked[:2]]


def fit(rows, epochs=100, learning_rate=0.8, penalty=0.01):
    """Minimize mean logistic loss plus L2 penalty by full-batch descent."""
    if not rows or len({r.late for r in rows}) != 2:
        raise ValueError("Training requires examples of both outcomes")
    raw = [features(r.order) for r in rows]
    means = tuple(map(fmean, zip(*raw)))
    scales = tuple(
        sqrt(fmean((v - mean) ** 2 for v in col)) or 1.0
        for col, mean in zip(zip(*raw), means)
    )
    # First column is an unpenalized intercept.
    x = [(1.0,) + standardize(v, means, scales) for v in raw]
    y = [r.late for r in rows]
    columns = tuple(zip(*x))
    weights = [0.0] * len(columns)
    for _ in range(epochs):
        residual = [
            sigmoid(sum(map(mul, weights, v))) - label
            for v, label in zip(x, y)
        ]
        for i, column in enumerate(columns):
            gradient = sum(map(mul, column, residual)) / len(rows)
            if i:
                gradient += penalty * weights[i]
            weights[i] -= learning_rate * gradient
    return LogisticModel(means, scales, tuple(weights[1:]), weights[0])


def auc(labels, scores):
    """Probability a randomly chosen late order outranks an on-time order."""
    positives = sum(labels)
    negatives = len(labels) - positives
    if positives == 0 or negatives == 0:
        raise ValueError("ROC AUC needs examples of both classes")
    below, wins = 0, 0.0
    for _, group in groupby(sorted(zip(scores, labels)), key=lambda item: item[0]):
        outcomes = [y for _, y in group]
        pos = sum(outcomes)
        neg = len(outcomes) - pos
        wins += pos * (below + neg / 2)
        below += neg
    return wins / (positives * negatives)


def evaluate(model, train, test):
    labels = [r.late for r in test]
    result = {"train_n": len(train), "test_n": len(test), "late_rate": fmean(labels)}
    for prefix, scores in (
        ("", [model.predict(r.order) for r in test]),
        ("baseline_", [r.order.prior_late for r in test]),
    ):
        result[prefix + "auc"] = auc(labels, scores)
        result[prefix + "brier"] = fmean((s - y) ** 2 for s, y in zip(scores, labels))
    return {key: round(value, 4) for key, value in result.items()}
