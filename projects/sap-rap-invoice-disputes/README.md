# Vendor invoice disputes

[**Live demo →**](https://ssurthani.github.io/Ssurthani/invoice-disputes/) · Simulate draft validation, submission and reviewer decisions in the browser. The live demo runs independently of an ABAP system.

An accounts payable analyst receives a $50,000 invoice for a shipment worth $45,000. The analyst needs to flag the $5,000 difference, explain the short delivery, and send a claim for review. This ABAP Cloud portfolio project models that decision in a draft-enabled RAP business object.

**Status** · Source and test cases are available for review. Activation, ABAP Unit execution, and SAP Fiori elements preview still require an SAP development system. All examples use fictional data.

[Set up in ADT](docs/setup.md) · [Walk through a claim](docs/demo.md) · [Read the behavior handler](src/zbp_i_ivd_dispute.clas.locals_imp.abap) · [See the unit tests](src/zcl_ivd_rules.clas.testclasses.abap)

## How a dispute moves through review

```mermaid
stateDiagram-v2
    [*] --> OPEN : Save a valid claim
    OPEN --> REVIEW : Submit for review
    REVIEW --> APPROVED : Approve
    REVIEW --> REJECTED : Reject
    APPROVED --> [*]
    REJECTED --> [*]
```

A draft is an editing state in RAP. The business status describes the review itself. A user can save and edit an open claim. Submission freezes the claim details. Only a saved claim in review can receive a decision. The two terminal states record the decision without posting anything to the general ledger.

The same [transition rule](src/zcl_ivd_rules.clas.abap) controls which actions appear enabled and checks the current state again inside the action handler. The save validation also rejects missing supplier IDs, invoice references, or reasons, and flags amounts outside the permitted range.

## What to inspect

| Layer | Implementation |
| --- | --- |
| Persistence | [Active table](src/zivd_case.tabl.asddl) with a managed UUID, USD amounts and change timestamps. ADT generates the draft table in the target system. |
| Business object | [Root CDS entity](src/zi_ivd_dispute.ddls.asddls) and [managed behavior](src/zi_ivd_dispute.bdef.asbdef) with draft preparation, ETags and three bound actions. |
| Logic | [Handler](src/zbp_i_ivd_dispute.clas.locals_imp.abap) uses Entity Manipulation Language (EML) for transactional reads and updates. The [rule class](src/zcl_ivd_rules.clas.abap) isolates the amount and status decisions. |
| User interface | [Projection](src/zc_ivd_dispute.ddls.asddls) provides list columns, filters, search, header actions and an activity facet. [Projection behavior](src/zc_ivd_dispute.bdef.asbdef) exposes the operations. |
| Service | [Service definition](src/zui_ivd_disputes.srvd.srvdsrv) exposes `Disputes`. Create an OData V4 UI binding in ADT for the List Report and Object Page preview. |

## Verification

Run the following command from the project directory with Python 3.10 or later. It checks source references across the RAP layers and validates the sample scenarios. It cannot compile ABAP or verify the SAP runtime.

```bash
python3 tests/check_contract.py
```

The separate ABAP Unit suite covers amount boundaries and 25 status combinations, including an unknown state. See [the test walkthrough](docs/demo.md) for SAP-side checks.

## Scope

This is an independent, single-user sandbox exercise. The global authorization handler permits all operations for anyone with access to this demo service. There is no row-level access control or separation of duties. Use only synthetic data and restrict the binding to the developer. A shared implementation would need role checks, supplier and invoice verification, duplicate detection, and a decision history. The service does not connect to a live ERP or issue payments.
