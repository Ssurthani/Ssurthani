# Walk through a claim

Use the [setup guide](setup.md) to open the Fiori elements preview. The following are expected results for manual verification. They have not been observed in a live tenant.

## A short shipment

Choose **Create** and enter supplier `SUP-1001`, invoice `INV-8001`, invoice amount `50000.00`, disputed amount `5000.00` and reason `Short delivery of 100 cartons`. The application sets USD on creation.

1. Save the dispute and check that it opens with status **OPEN**. Search for `INV-8001` in the worklist and check the two amounts.
2. Edit the reason, discard the draft and reopen the saved claim. The original reason should remain.
3. Choose **Submit for review**. Confirm the status changes to **REVIEW**, further edits are unavailable and both decision actions are available.
4. Choose **Approve**. Refresh the worklist and filter on **APPROVED**. The claim should appear with all three business actions disabled.
5. Create the second row of [the sample file](../tests/cases.csv) with the same procedure. Submit and reject it. Verify that approval is unavailable after rejection.

## Boundary and recovery checks

| Test | Expected result |
| --- | --- |
| Enter $50.01 disputed against $50.00 | Save fails and the amount fields carry an error. Correct the claim to $50.00. The prior error clears on save. |
| Enter zero or a negative claim | Save fails. No active case appears. |
| Clear the reason or invoice reference | The form or the save validation requires the missing field. |
| Save a $0.01 claim against $1.00 | The amount is valid. |
| Try approving an open claim or submitting an unsaved draft | The action is unavailable. The handler also rejects an invalid transition if invoked directly. |
| Discard a new draft | The draft disappears without creating a saved dispute. |

## Verification record

Run the ABAP Unit suite on `ZCL_IVD_RULES` and capture its results separately from the UI checks. For each manual case record the ABAP environment release, expected and observed status, and any unexpected message. Share screenshots only after removing tenant identifiers, URLs and personal data.
