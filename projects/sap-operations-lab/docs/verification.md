# Local verification record

All data in this run was synthetic. Testing used Node.js 24.24.0, Python 3.12.16, OR-Tools 9.15.6755, SAP CAP 10.2.3 and the SAPUI5 1.136.0 Fiori pages.

| Suite | Passed | Coverage |
| --- | ---: | --- |
| Finance engine | 19 | Offsetting groups, identity reuse, duplicate lines, malformed approvals, split rounding, lineage swaps, currency separation and incomplete scope |
| MCP integration | 5 | Both stdio and authenticated loopback profiles, initialization, session separation, invalid input and prohibited operations |
| CLI and audit | 6 | SQLite metadata, linked outcomes, invalid scope, privacy checks and refusal to repurpose an unrelated database |
| Local model adapter | 6 | Mocked structured model output, closed intent selection, unavailable service, rejection of extra fields and untrusted requests |
| Investigation and replay | 6 | Prompt selection, scope, expiration, record references, donor eligibility and reproducibility |
| Single-file dashboard | 1 | Bundle boot, case changes, blocked scenarios, expansion and escaped input |
| Python scheduling | 17 | Independent feasibility checks, scenario parity, 48 seeded small models, dependency cycle, timeout, donor policy and timing |
| CAP and OData | 11 | Local roles, denial of writes, case and evidence data, metadata, Fiori entry points, routing and multipart reads |
| **Total** | **71** | **All passed in the full run** |

A further integration check launched the Python solver from Node, verified the HOLD baseline and returned the conditional two-order schedule. This check is separate from the 71 tests.

## Scripted evaluation

The [evaluation record](../demo/evaluation.json) contains the individual prompts, tool sequences and citations. The local router chose the expected sequence for all 22 curated prompts, including three scope clarifications. Across the six finance cases and five maintenance scenarios, the run found zero false READY outcomes, zero unsupported reference IDs, zero infeasible plans accepted and zero calls outside the ten read-only tools.

The median of 19 in-process investigations was 1.545 ms in the saved run. This single-machine measurement uses a fresh local finance calculation and a recorded maintenance result. It excludes setup, clarifications, network transport, Python scheduling, model inference, UI rendering and any live SAP service. It is not a production latency estimate or a measure of language-model accuracy.

## Browser checks

- Verified the dashboard across all six batches. Opened FI-401 evidence for F2 and MAP-17, checked the $20 million example and verified that asking for an override kept HOLD.
- Opened the maintenance timeline, inspected transfer timing and the donor-at-reserve rejection, and verified a 10:30 arrival would imply 12:30 completion.
- Loaded both SAPUI5 list reports against a local CAP instance using the two demonstration roles via a local test harness. Opened the FI-401 and AM-01 object pages and verified 11 and five supporting rows respectively. The standalone SAPUI5 library emitted app-state, property validation and card diagnostics. Case navigation and evidence rendering worked. Launchpad-dependent personalization, sharing and card features were not validated.

## Limits

The default assistant uses a finite set of question patterns. Unsupported phrasing may return the current case summary. Model adapter tests use mocked responses. No real model, deployed Joule tenant, live SAP API, BTP authorization, HANA Cloud database or production identity was tested. No SAP write path or business approval mechanism exists in the demo.

From the project root, use `node test-all.cjs --full` after following the [setup instructions](../README.md). Run `node evaluate.cjs` separately with `PM_PYTHON` unset for a fresh local measurement.
