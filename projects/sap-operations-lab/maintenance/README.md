# SAP Intelligent Maintenance Recovery Agent

**Can a plant finish two urgent orders by noon if it adds an hour of mechanic time?**

I built this demo to compare overtime with a spare-part transfer. Both orders need a RING, and Plant A has only one available after commitments. **The second RING must arrive by 10:00.** A proposed 09:30 delivery would let the crew finish on time while keeping Plant B at its reserve of two.

[Download the dashboard HTML](https://raw.githubusercontent.com/Ssurthani/Ssurthani/main/projects/sap-operations-lab/Operations%20Lab.html) · [View the solver evidence](../demo/maintenance.json)

Save the HTML file locally, open it in Edge or Chrome and select **Maintenance**. The dashboard replays a recorded OR-Tools run on synthetic data. No SAP tenant is required.

## Walk through shift AM-01

Select each row under **Recovery options**. Open **Stock movements & orders** to compare the receiving plant’s inventory with the donor’s projected balance.

| Scenario | Result | What changes |
| --- | --- | --- |
| Current shift | HOLD | Orders 410001 and 410003 each need a RING. Only one is available. |
| Add a crew hour | HOLD | Coverage extends to 13:00. Both deadlines remain noon and the second part is still missing. |
| Transfer by 09:30 | Conditional PLAN | Crew M1 works on 410001 from 08:00 to 10:00 and 410003 from 10:00 to noon. Plant B keeps two units. |
| Transfer at 10:30 | HOLD | The second two-hour operation would finish at 12:30. |
| Plant B starts at its reserve | INELIGIBLE | Shipping one unit would leave one, below the two-unit minimum. |

**The baseline stays on HOLD.** Materials planning must confirm release and arrival. The agent cannot reserve stock, transfer parts or dispatch orders.

## Run the solver locally

Run these commands from `projects/sap-operations-lab` in the cloned repository with Python 3.10 or later. The first command prints the schedule summary. The second returns the full evidence record.

```sh
python maintenance/solver.py
python maintenance/solver.py --json
python -m unittest discover -s maintenance -v
```

The solver selects OR-Tools CP-SAT when available. The dependency-free fallback enumerates feasible crew and start-minute combinations for small cases, with a limit of two million candidate combinations. Use `--engine enumerate` to select it directly.

For CP-SAT and the two additional comparison tests, install the pinned dependency in an active virtual environment. I tested Python 3.12 with OR-Tools 9.15.6755.

```sh
python -m pip install -r maintenance/requirements.txt
python maintenance/solver.py --engine cp --json
python -m unittest discover -s maintenance -v
```

Use `--seconds 0` to simulate a run without proof. The solver returns REVIEW and withholds the schedule. Each optimization and diagnostic check has its own time limit. Explicitly requesting an unavailable CP-SAT engine also returns REVIEW.

## How I built it

- [Shift data](case_data.py) defines the five scenarios. The model counts integer minutes from 08:00 in Berlin on 17 December 2026, at UTC+01:00. It checks freshness at the frozen 07:55 planning time. This demo covers one shift without a time change.
- [Scheduling](optimization.py) enforces mandatory work, finish-to-start dependencies, crew qualifications, crew and equipment capacity, authorized windows, hard deadlines and parts availability at each start. Each operation runs continuously with one crew, one equipment item and one material line. Opening commitments count once. Confirmed movements settle before consumption at the same minute.
- The solver minimizes deferrals, weighted minutes late against soft due dates, then approved cost in cents. Each stage preserves the previous optimum. Ties use order ID, earliest start and crew ID. The example transfer costs 3,500 cents and overtime costs 6,500 cents. Fixed intervention costs affect ranking across feasible options.
- [Conflict analysis](solver.py) removes one mandatory order or stock requirement at a time in test copies, keeping calendars, skills, timing and dependencies fixed. Every remaining requirement is necessary for that conflict. Another conflict could be smaller. A binary search finds the latest feasible receipt of one additional RING. Each proposal also has to satisfy transport time and donor reserves.
- [Independent checks](checks.py) verify assignments and donor balances. Stale or invalid evidence, a dependency cycle, an unproven result or a failed check withholds the schedule. [Tests](test_maintenance.py) compare CP-SAT against exhaustive enumeration on the five scenarios and 48 additional small cases.

The JSON includes the input fingerprint, date, time zone, UTC offsets, policy, operations, solver proof, evidence IDs, schedule and both plants’ stock timelines. For unsuccessful options, the receiving balance can include opening stock, confirmed movements and a hypothetical receipt. It never assumes consumption from an infeasible schedule.

The CLI accepts no live order feed, SAP credentials or write operations. Live integration would need approved calendars, stock commitments, receipt confirmations, lead times, reserve policies and timestamps.

[Project setup](../README.md) · [Verification results](../docs/verification.md) · [MCP tools and Joule Studio handoff](../docs/agents.md) · [Cutover Reconciliation](../cutover-agent/README.md)
