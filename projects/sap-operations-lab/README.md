# Operations Lab

Two local, read-only SAP workflow prototypes for finance controllers and plant planners. The examples use synthetic data. No SAP account is required.

[**Try cutover reconciliation**](https://ssurthani.github.io/Ssurthani/operations/#cutover) · [**Try maintenance recovery**](https://ssurthani.github.io/Ssurthani/operations/#maintenance) · [Offline HTML](Operations%20Lab.html)

Start with **Compare accounts** for the nine-step tour, or open the five-step maintenance tour directly. Choose **Exit tour** to explore the data. No installation or login is required.

| Agent | What you can investigate |
| --- | --- |
| [SAP S/4HANA Cutover Reconciliation](cutover-agent/README.md) | Why matching trial balances can still hide a misallocated posting |
| [SAP Intelligent Maintenance Recovery](maintenance/README.md) | Whether additional crew time or a part transfer can recover a shift |

Both agents share the dashboard, CAP service and test runner. Run the commands below from `projects/sap-operations-lab` after cloning this repository.

## Try the two cases

### Cutover reconciliation

1. Start with **FI-401**. ECC and S/4HANA each show $20,000 in debits and $20,000 in credits. Expand the two debit accounts to see the opposing $1,250 differences.
2. Select **F2** or **MAP-17** in the assistant. ECC document 1900000123, line 002, maps to 62001000 in v6 and 61001000 in v7. The observed posting still uses 62001000. Count the transfer once. Agreement with rehearsal is evidence to investigate. The transformation log is needed to establish which version ran.
3. Open **View checks** and **5 tool calls**. Ask “Who owns the next step?” The FI reconciliation lead should verify the log before anyone changes a posting.
4. Select **FI-404** for the separate $20 million example with a $125,000 transfer. Switch to **FI-402** to see a corrected load.

| Batch | Decision | Reason |
| --- | --- | --- |
| FI-401 | HOLD | Two debit groups disagree with v7 |
| FI-402 | READY | All seven checks pass and the controller can review |
| FI-403 | REVIEW | Three of four expected target rows are present |
| FI-404 | HOLD | The same rule affects $125,000 of $20 million |
| FI-405 | READY | The approved 60/40 split of F2 merges into two other target postings |
| FI-406 | HOLD | T1 and T2 reuse the same target identity |

### Maintenance recovery

Select **Maintenance**. The baseline stays on HOLD throughout the scenario comparison. Plant A has one usable RING after commitments and needs two. Select **Add one hour of crew time**, **Transfer by 09:30**, **Transfer at 10:30** and **Plant B at reserve**.

The 09:30 proposal allows order 410001 from 08:00 to 10:00 and 410003 from 10:00 to noon. The second RING must arrive by 10:00. Plant B would keep two, its minimum. A 10:30 arrival pushes completion to 12:30. A transfer from a donor starting with two is ineligible. Materials planning must confirm departure and receipt. Nothing is reserved or dispatched.

Each dashboard has a recorded walkthrough at the bottom. **Export evidence** saves a case JSON file without the typed questions. The [recorded conversations](demo/walkthroughs.json) include the demonstration questions, local tool calls and evidence IDs.

## Run from Windows

From PowerShell in the project folder, the launcher looks for installed runtimes and can also use bundled Codex desktop runtimes when available. It makes no global changes. Use synthetic questions only.

```powershell
.\lab.cmd finance FI-401 "Trace F2 to its source document"
.\lab.cmd maintenance AM-01 "Can overtime help?"
.\lab.cmd solve
.\lab.cmd test
.\lab.cmd evaluate
```

The **test** command runs the local suite. With a plain Python runtime, exact enumeration handles the small maintenance examples and two optional CP-SAT comparisons are skipped. The CAP tests run when CAP dependencies are installed. For the complete suite, follow the setup below.

## Full developer setup

The tested stack uses Node.js 24, npm, Python 3.12 and OR-Tools 9.15.6755. With Node and Python on PATH, install the optional dependencies locally. The commands below use a Windows virtual environment and avoid changing PowerShell execution settings.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r maintenance/requirements.txt
npm.cmd ci --prefix cap
$env:PM_PYTHON = (Resolve-Path .\.venv\Scripts\python.exe).Path
node test-all.cjs --full
```

On macOS or Linux, use `python3 -m venv .venv`, `.venv/bin/python -m pip install -r maintenance/requirements.txt`, `npm ci --prefix cap` and `PM_PYTHON="$PWD/.venv/bin/python" node test-all.cjs --full`.

| Task | Command or reference |
| --- | --- |
| Run finance | `node cli.cjs finance FI-401 "What changed since rehearsal?"` |
| Investigate maintenance | `node cli.cjs maintenance AM-01 "Show the schedule"` |
| Solve directly | `python maintenance/solver.py --json` |
| Run all core tests | `node test-all.cjs` |
| Rerun the scripted evaluation | `node evaluate.cjs` with PM_PYTHON unset |
| Regenerate recordings after changing synthetic fixtures | `node record.cjs` with a Python interpreter and OR-Tools available |
| Rebuild the single HTML file | `node ui/build.cjs` |
| Serve the Fiori list reports and object pages | [CAP and Fiori setup](cap/README.md) |
| Connect a local MCP client or prepare agent instructions | [Tool contracts and Joule handoff](docs/agents.md) |

The dashboard recomputes finance locally and reads a fingerprint-checked recording of the maintenance solver. Node uses the same maintenance recording by default. Set `PM_PYTHON` to a trusted Python executable for fresh solves through the CLI, MCP and CAP startup. The maintenance CLI prints which mode ran. The full test command uses replay for reproducible interaction tests and runs a fresh Python integration check separately.

## Optional local features

**Audit history.** Add `--audit lab.db` to a CLI question to capture the run ID, snapshot fingerprint, outcome, tool names, timing, versions and evidence references in SQLite. Append a separate reviewer record with `node cli.cjs review RUN_ID needs-evidence --audit lab.db`. The other choices are `acknowledged` and `escalated`. Reviews do not change the assessment. Prompts, answers and credentials are excluded from the database. A terminal may keep command history.

**Local model selection.** The default assistant routes supported questions using deterministic rules. With a trusted local Ollama installation and an already installed local model, run `node model.cjs MODEL_NAME finance FI-401 "Why is this batch held?"`. The adapter sends the question and fixed classification choices to loopback. A validated intent selects a fixed investigation. The service supplies all factual output. Only mocked model responses were tested. Keep sensitive data out of questions.

## Verification and scope

- [Test results and interpretation](docs/verification.md) and [22 scripted prompts](demo/evaluation.json)
- [Architecture and deployment boundaries](docs/architecture.md)
- [Maintenance solver and assumptions](maintenance/README.md)
- [Recorded FI-401 results](demo/finance.json) and [recorded solver results](demo/maintenance.json)

This package has no live ECC or S/4HANA ingestion, production identity provider, HANA Cloud database or deployed Joule agent. The Fiori apps use an external SAPUI5 library and local demo identities. The portable HTML contains all synthetic fixtures. Its local role switch is for demonstration. Keep real data out of it. No result authorizes a production change.
