# Supply risk forecasting and freight optimization

**Which shipments should a buyer expedite with $1,200 left in the weekly budget?**

A servo drive has a 42.81% chance of arriving late. A bearing kit has a 92.75% chance. If the buyer can afford only one, the servo drive has the higher expected payoff because a delay would disrupt a more expensive operation.

This Python project combines a late-delivery classifier with an exact budget optimizer for an SAP S/4HANA-style purchasing workflow. All orders, suppliers, costs and outcomes are **synthetic**. It runs locally and makes no changes to an ERP system.

[**Open the interactive demo locally**](index.html) · Download the HTML file using GitHub’s download button and open it in a browser. It works offline. Adjust the budget or the share of loss avoided. The dashboard recomputes the optimal plan in your browser using forecasts from the saved Python run. Select any order to see its cost and risk drivers.

![The freight planner with a 1,200 dollar budget and a projected benefit of 2,670.42 dollars](preview.png)

[Inspect the 12-order example](./demo.json) · [Forecast model](./model.py) · [Decision logic](./planner.py) · [Tests](./test_planner.py)

## Run the analysis

Use Python 3.12 or later in this directory. The standard library is sufficient.

```sh
python3 -B planner.py
python3 -B planner.py --budget 750 --effectiveness 0.65
python3 -B planner.py --budget 1200 --effectiveness 0.30
python3 -B -m unittest -v
```

The command prints one JSON report. Each run trains the model, evaluates it against later orders and builds a proposed expediting list. Decrease the assumed effectiveness to see which orders lose their economic justification.

## Follow the decision

```mermaid
flowchart TD
    A[Historical purchase orders] --> B[Split by decision and outcome dates]
    B --> C[Train logistic regression]
    B --> D[Later holdout orders]
    C --> E[Evaluate against supplier prior]
    D --> E
    C --> F[Score current orders]
    G[Open order snapshots] --> F
    F --> H[Estimate net benefit per shipment]
    I[Fees, disruption costs and assumed effectiveness] --> H
    H --> J[Optimize within budget]
    J --> K[Buyer reviews recommendations]
```

For each shipment, the planner multiplies the probability of delay by the assumed disruption cost and the fraction of loss an expedite would prevent. It then subtracts the freight fee. The planner rounds each probability to four decimals and each net benefit to cents.

| Purchase order | Material | Late risk | Loss if late | Freight fee | Expected net benefit at 65% |
| --- | --- | ---: | ---: | ---: | ---: |
| 4500100006 | Servo drive | 42.81% | $3,800 | $200 | $857.41 |
| 4500100005 | Bearing kit | 92.75% | $1,600 | $150 | $814.60 |
| 4500100002 | Bearing kit | 33.65% | $900 | $350 | −$153.15 |

The last order stays out of the plan even if funds remain. The optimizer solves a **0/1 knapsack** over positive recommendations, with each order eligible once. It tracks the best value for every reachable spend and prefers lower spending when benefits tie. Tests compare the solution against all 4,096 possible subsets at seven budgets.

### Scenario results

| Available budget | Assumed loss avoided | Expedites | Fees committed | Expected net benefit |
| ---: | ---: | ---: | ---: | ---: |
| $750 | 65% | 4 | $750 | $2,144.65 |
| $1,200 | 65% | 5 | $1,150 | $2,670.42 |
| $1,500 | 65% | 6 | $1,450 | $2,928.45 |
| $1,200 | 30% | 4 | $950 | $679.29 |

At the default budget, buying in descending risk order while skipping unprofitable and unaffordable options would yield $2,484.37 in expected net benefit. The optimized plan adds **$186.05 in this simulation**. These figures are estimates under assumed intervention effects. No actual savings were measured.

## How the forecast was evaluated

[The generator](./history.py) creates 12 unique order snapshots per day. It assigns each supplier a fixed prior late rate, simulates lane conditions and introduces a shift in delay rates in September. The model sees transit shortfall, supplier prior, confirmation status, congestion, schedule changes and a timing interaction. Freight fees and estimated disruption costs enter the planning step only.

- **Training** uses 2,832 orders whose outcomes were available before September 1, 2026.
- **Evaluation** uses 1,177 orders scored from September 1 onward with outcomes available before December 15. The late rate was 31.95%.
- **Timing** matters because the label becomes available the morning after the promised date. Orders crossing the training cutoff and outstanding outcomes at the evaluation cutoff are excluded.
- **Forecasting** uses 12 separate orders as of December 15. Their records have no outcome fields.

| Holdout score | Supplier prior alone | L2 logistic regression |
| --- | ---: | ---: |
| ROC AUC, higher is better | 0.5944 | 0.7892 |
| Brier score, lower is better | 0.2383 | 0.1704 |

The classifier uses full-batch gradient descent and scales features using training data only. Each order shows its two largest absolute contributions to the model's log-odds relative to the training mean. An up arrow raises the forecast and a down arrow lowers it. These drivers explain the prediction without establishing cause.

## What a pilot would need

The synthetic data-generating process shares predictors with the classifier. The reported performance demonstrates the pipeline on that scenario and cannot establish accuracy on a supplier network.

A procurement pilot would need time-stamped purchase order schedule lines, confirmations, goods receipts and carrier quotes. Buyers would need to agree on a late-delivery definition for partial shipments and review each proposed action. A controlled pilot would estimate how much expediting actually prevents losses before using the dollar values in a business case. The current optimizer assumes independent orders, a single budget and no shared freight discounts.
