# Boundaries and data flow

The unit of investigation is one frozen finance batch or one dated maintenance shift. Both domains expose small read-only contracts. The browser and command line use the same in-process functions that the MCP adapter exposes. The CAP service projects their case summaries into separate SQLite tables at startup.

```mermaid
flowchart LR
    B["Offline browser"] --> R["Rule-based tool selection"]
    CLI["CLI or optional local classifier"] --> R
    R --> S["Domain tool session"]
    M["One MCP process per agent"] --> S
    S --> F["Finance engine"]
    S --> P["Solver replay or Python solver"]
    F --> D["Synthetic ECC, target and mappings"]
    P --> T["Synthetic orders, calendars and stock"]
    C["CAP startup"] --> F
    C --> P
    C --> Q["SQLite case and evidence tables"]
    U["Fiori list and object pages"] --> A["Role-scoped OData V4"]
    A --> Q
    CLI -. optional metadata .-> L["SQLite runs and separate reviews"]
```

The portable HTML runs without a server. It embeds both synthetic domains for convenient comparison. It does not implement user authentication. The Fiori apps and MCP services are separate integration surfaces. The local assistant calls domain functions directly. A Joule-to-MCP-to-CAP request path remains a deployment design.

## Finance evidence

[Fixtures](../cutover-agent/fixtures.cjs) generate source and target postings, mapping approvals and control totals. The [engine](../cutover-agent/engine.cjs) uses positive, safe integer minor units with an explicit debit or credit side, reversal flag and currency precision. It validates extract controls, posting identities, approvals, rules and lineage. Source identity includes system, client, company, ledger, period, document, line, currency type and currency. The demo uses synthetic approval references. A SHA-256 digest detects a changed snapshot relative to its recorded fingerprint. It cannot establish who approved an input.

Reconciliation compares the union of mapped company, ledger, period, account, profit center, currency type, currency, posting side and reversal groups. For each group the mapping effect is v7 less v6. The residual is observed less v7. The engine checks the source contribution to every target posting and preserves splits and merges. A split uses integer basis points with largest-remainder rounding and breaks equal remainders in rule order.

A missing extract or ambiguous rule suppresses speculative group differences. A duplicate identity or another verified blocking check retains HOLD even if coverage is incomplete. READY requires passing all checks. This prototype supports the historical-detail fixtures. An opening-balance scope returns REVIEW. Key-date comparison, carryforward handling, clearing checks and governed input import require separate integration.

## Maintenance evidence

The [maintenance package](../maintenance/README.md) models a dated single shift with qualified crews, equipment calendars, precedence, deadlines, confirmed stock and a donor reserve. OR-Tools CP-SAT or bounded exhaustive enumeration finds a feasible schedule and minimizes deferral count, weighted delay and cost lexicographically. An independent checker verifies candidate schedules. Unproven results produce REVIEW.

The saved solver response includes a fingerprint of the synthetic inputs. The replay file additionally holds a digest of the full result. A domain session fingerprints the returned bundle including its execution mode. Each digest has a different scope. Live local solver mode runs Python on inspection and again on final assessment. A different result invalidates the investigation. Replay mode verifies the saved response and evaluates its recorded proofs.

## Access and operations

- A new inspection revokes the session’s previous snapshot. Each opaque snapshot expires in 15 minutes. Scope, fingerprint and requested evidence are checked on follow-up calls.
- The stdio process exposes one tool profile. HTTP uses a separate local process and bearer token per profile, validates the host and origin and isolates initialized sessions. The local token identifies a client. It conveys no SAP end-user identity.
- CAP serves two read-only OData services with separate local roles. SAPUI5 is loaded from the SAP CDN. Fiori list reports and object pages display the role’s cases and evidence. The detailed allocation chart and crew timeline are in the offline dashboard.
- The optional CLI audit records metadata in a dedicated SQLite database. Reviews reference a run ID and have a separate table. This file is a demonstration log with no tamper-proofing or enterprise retention controls.
- Free text cannot provide a tool name, verdict, SQL query, URL or executable command. Typed local model output can select one recognized investigation. It cannot write an assessment or directly call an SAP service.

## From prototype to a tenant

A production implementation needs an approved inbound extract or read adapter, a governed evidence store, end-user authorization, authenticated HTTPS and an independently tested SAP environment. The supplied architecture identifies G/L line items, maintenance operations and product availability as potential sources. Validate API metadata, edition, ledger and carryforward coverage, stock commitment treatment and communication arrangements before adopting any of them. Check that the service can establish individual identity and case scope. If it cannot, restrict machine clients to approved summaries and require a separate authorized review session for detail.

No BTP workload, HANA Cloud persistence, Joule configuration or S/4HANA connection is provisioned by these files.
