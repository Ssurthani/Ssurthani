# SAP S/4HANA Cutover Reconciliation Agent

**Both systems show $20,000 in debits. Why is the migration batch on hold?**

I built this demo to show how a finance controller can trace an allocation error back to the source transaction. In batch **FI-401**, one $1,250 posting is in the wrong G/L account under the approved mapping. The two account differences cancel out in the trial balance.

[**Live demo →**](https://ssurthani.github.io/Ssurthani/operations/#cutover) · [Offline HTML](https://raw.githubusercontent.com/Ssurthani/Ssurthani/main/projects/sap-operations-lab/Operations%20Lab.html) · [View the FI-401 evidence](../demo/finance.json)

The dashboard uses synthetic data, runs the calculations in the browser and needs no SAP tenant.

## Walk through FI-401

1. Open **Cutover** and select **FI-401**. Both systems also show $20,000 in credits. The total difference is zero.
2. Under **Account detail**, choose **Expand all** to compare the rehearsal, approved mapping and observed postings.
3. In **Case assistant**, select **F2**. ECC document `1900000123`, line `002`, links to target row `T2`. Under v7, rule `MAP-17` moves this line from `62001000` to `61001000`.

| Debit account | Rehearsal v6 | Approved v7 | S/4HANA | Actual less v7 |
| --- | ---: | ---: | ---: | ---: |
| 61001000 · Travel expenses | $12,250 | $13,500 | $12,250 | −$1,250 |
| 62001000 · External services | $7,750 | $6,500 | $7,750 | +$1,250 |
| **Total** | **$20,000** | **$20,000** | **$20,000** | **$0** |

**Decision · HOLD.** The target matches rehearsal. Only the transformation log can confirm which version ran. The FI reconciliation lead should check that log before changing a posting. Adding the absolute differences would count F2 twice.

Switch to **FI-402** to see the corrected allocation pass all seven checks. **FI-403** returns REVIEW because a target row is missing from the extract. **FI-404** scales the example to $20 million with a $125,000 difference. READY means the controller can review the batch. A person still approves cutover.

## Run locally

With Node.js 24, run these commands from `projects/sap-operations-lab` in the cloned repository.

```sh
node cli.cjs finance FI-401 "What changed since rehearsal?"
node cli.cjs finance FI-401 "Trace F2 to its source document"
node --test cutover-agent/test/engine.test.cjs
```

## How I built it

- The [reconciliation engine](engine.cjs) applies two mapping versions to the same [frozen source](fixtures.cjs). It compares all expected and observed posting groups, keeping currencies, posting sides, profit centers and reversals separate.
- The engine uses integer minor units, deterministic rounding for splits and contributor references for merges. Checking each contributor catches equal-value transaction swaps even when account balances match.
- The [five read-only tools](core.cjs) expose the snapshot, balances, mapping replay, exception trace and final assessment. The dashboard uses rule-based question routing. The local CAP service and Fiori views are available separately.

This prototype covers historical-detail examples. It cannot post journal entries, change mappings or approve a migration. Live SAP data ingestion and Joule deployment are outside this demo.

[Project setup](../README.md) · [Verification results](../docs/verification.md) · [MCP tools and Joule Studio handoff](../docs/agents.md) · [Maintenance Recovery](../maintenance/README.md)
