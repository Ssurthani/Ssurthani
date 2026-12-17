# Purchase approvals in SAPUI5

[**Live demo →**](https://ssurthani.github.io/Ssurthani/purchase-approvals/) · Try the SAPUI5 workflow with fictional requests and switch reviewer roles. Refresh to reset.

Explore a two-stage purchase requisition review in a browser. A department manager checks the business need, then a different finance reviewer signs off. Either reviewer can reject a request with a written reason.

**Portfolio simulation** · SAPUI5 with the Horizon theme · Plain JavaScript · Node.js test runner

Four fictional requests illustrate an unreviewed purchase, a finance handoff, a manager's own purchase and a previously rejected order. Currency is USD. Requests, users and decisions exist in the current page only.

![After manager approval, the role selector allows a finance reviewer to take over.](review.png)

## Run

Use Node.js 20 or newer. No package installation or SAP account is required. The browser needs internet access to load SAPUI5 from [SAP's hosted runtime](https://ui5.sap.com/).

```sh
npm test
npm start
```

Open [127.0.0.1:8080](http://127.0.0.1:8080/). The server binds to loopback and serves only the four web assets. Set the `PORT` environment variable to choose another port. Reload the page to reset all decisions. Tests can run offline.

## Try a review

1. As **Jules Chen**, select **PR-1042**, the $6,840 scanner request. Choose **Approve for finance**. The request stays in the pending total until the second review.
2. Switch **Acting as** to **Dana Ali** and approve the same request. Inspect the decision history and the updated pending total.
3. Select **PR-1043** as **Robin Park**. Robin holds both roles but already approved the purchase as a manager. Choose Dana to finish the review.
4. Open **PR-1044** as Jules, the requester. Self-review is blocked. Switch to Robin, try rejecting with an empty note, then enter a reason and reject.
5. Inspect **PR-1045**. A closed request has no further decision controls.

## Approval rules

```mermaid
flowchart LR
    M[Manager review] -->|Approve| F[Finance review]
    F -->|Approve| A[Approved]
    M -->|Reject with reason| R[Rejected]
    F -->|Reject with reason| R
```

Both handoffs require the appropriate role and exclude the requester. Finance also excludes the manager who reviewed the purchase. Closing a request locks the decision history for that page session. Notes are limited to 250 characters. The app stores amounts in integer cents.

## Source map

| File | Responsibility |
| --- | --- |
| [webapp/workflow.js](webapp/workflow.js) | Role checks, state transitions, audit entries and fictional fixtures |
| [webapp/app.js](webapp/app.js) | SAPUI5 queue, role selector, decision form and history |
| [test/workflow.test.js](test/workflow.test.js) | Six tests of the decision rules, including invalid actions and attempts to bypass review |
| [server.js](server.js) | Local static file server |

## Scope

The role picker demonstrates business rules. Anyone with browser tools can change this local simulation. There is no authentication, database, RAP backend, OData integration or live SAP system. A production version would need a trusted service to authenticate the reviewer, enforce permissions, protect against concurrent decisions and persist an audit trail. No purchase orders are created.

