# Order-to-cash exception copilot · SAP AI Core

**Three invoices fail to post. Which team should investigate?**

All three tickets ask the same question. The first invoice lacks a payer account assignment group, the second lacks a product group, and the third has both. A text search alone cannot tell the three owners apart. This prototype retrieves candidate procedures, checks the underlying sales and finance records, and recommends the next human reviewer with citations.

**Status** · The local path runs in Python with synthetic S/4HANA-style snapshots. The optional SAP AI Core adapter requests a second opinion through the generative AI hub. Its request and response handling have been tested with a simulated client. Live inference and S/4HANA connectivity have not been exercised. The tool has no posting or release capability.

[**Open the interactive demo locally**](index.html) · Download the HTML file using GitHub’s download button and open it in a browser. It works offline. Select **Compare posting failures** to compare three invoices, then filter for cases that need review. The dashboard replays [saved Python results](demo.json).

![Case queue, suggested handoff, supporting records and policy scores](preview.png)

[Browse 12 decision traces](demo.json) · [Inspect the routing rules](playbook.json) · [Review the AI Core adapter](sap_adapter.py)

## Run the demo

Use Python 3.10 or later in this directory. The offline commands require only the standard library.

```bash
python copilot.py INV-2206
python copilot.py INV-2207
python copilot.py INV-2208
python copilot.py SO-1162
python evaluate.py
python -m unittest -v
```

| Document | Decisive observation | Recommended owner |
| --- | --- | --- |
| INV-2206 | Payer group missing | Customer master data |
| INV-2207 | Product group missing | Product master data |
| INV-2208 | Both groups present | SD and finance integration |
| SO-1162 | Credit hold and incomplete shipping address | Escalate to the order-to-cash lead |

Try `python copilot.py INV-2207 --top-k 1`. With a single candidate, the most similar procedure misses the product issue. The tool escalates. Restore the default of three and compare the second and third candidates against the evidence.

## Decision flow

```mermaid
flowchart TD
    A[Ticket and status records] --> B[BM25 playbook shortlist]
    B --> U{Exactly one supported policy across all rules?}
    U -->|No| H[Escalate to a process owner]
    U -->|Yes| C{Is that policy shortlisted?}
    C -->|No| H
    C -->|Yes| D{Review mode}
    D -->|Offline| E[Render cited routing advice]
    D -->|SAP AI Core| F[Generative AI hub policy selection]
    F --> G{Exact policy and source IDs?}
    G -->|Yes| E
    G -->|No or unavailable| H
```

1. **Retrieve.** The parser converts status codes to plain language. BM25 ranks seven procedures against the question and observations. Scores measure word overlap weighted by rarity and document length.
2. **Check every procedure.** The decision engine checks the complete playbook for conflicting or simultaneous explanations. A second valid cause can fall below the retrieval cutoff. Missing criteria never count as agreement.
3. **Request an optional model review.** The SAP adapter provides the question, source records and shortlisted procedures. The model picks a procedure and its evidence IDs or abstains. It receives no answer key. It can veto a recommendation but cannot override the eligibility check.
4. **Verify the citations.** The app checks the selected policy and exact set of required source IDs. It renders the owner, reason and next step from reviewed templates. Unknown IDs, extra fields, provider failures and incomplete responses cause escalation.

### Example result

An excerpt from `python copilot.py SO-1048` shows why the credit team should review a shipment. The valid address is immaterial and is omitted from the final citations.

```json
{
  "decision": "route",
  "policy": "OTC-01",
  "owner": "Credit management",
  "evidence": [
    {"id": "CREDIT-81", "text": "The credit check placed a credit hold on the delivery."},
    {"id": "DLV-1048", "text": "Goods issue is pending."}
  ],
  "action": "Ask a credit controller to review exposure and the credit decision log before shipment."
}
```

## Offline evaluation

[The evaluation script](evaluate.py) compares the same seven routable questions with and without status context. Each has one expected policy. A hit means that policy appears among the first *k* results. Mean reciprocal rank gives more credit for putting it earlier and assigns zero to a miss.

| Retrieval input | Hit@1 | Hit@3 | MRR@3 |
| --- | ---: | ---: | ---: |
| Question alone | 2/7 | 3/7 | 0.357 |
| Question plus status records | 5/7 | 7/7 | 0.833 |

The deterministic route or escalation matched all 12 hand-labeled fixtures, including five cases requiring manual diagnosis. This small suite measures regression behavior on authored examples. It cannot establish production accuracy or model quality.

The [13 tests](test_copilot.py) cover evidence removal, conflicting statuses, multiple simultaneous holds, retrieval misses, forged and duplicate citations, unavailable inference and the mocked SDK contract. To regenerate [the offline traces](demo.json), run `python copilot.py all > demo.json`.

## Optional SAP AI Core review

Use a development resource group with an authorized OpenAI chat completions deployment in the SAP AI Core generative AI hub. This path uses a model deployment directly. It does not require a custom training job.

1. In a virtual environment, install `python -m pip install -r requirements-sap.txt`.
2. Configure the [SAP Cloud SDK for AI](https://help.sap.com/doc/generative-ai-hub-sdk/CLOUD/en-US/_reference/README_sphynx.html) outside the repository. For client credential authentication the SDK reads `AICORE_AUTH_URL`, `AICORE_CLIENT_ID`, `AICORE_CLIENT_SECRET`, `AICORE_BASE_URL` (ending in `/v2`) and `AICORE_RESOURCE_GROUP`. Use an approved secret manager or an SDK profile. Keep credentials out of source control and terminal history.
3. Set the app variable `OTC_DEPLOYMENT_ID` to the chat deployment ID in that resource group. The [native SDK wrapper](https://sap.github.io/ai-sdk/docs/python/examples/gen-ai-hub) routes the inference request.
4. Run `python copilot.py SO-1048 --sap` with synthetic fixtures only. This can consume paid inference capacity. Batch review is disabled.

The output includes the requested mode and a `model_called` field. A false value means the model was skipped. A null value means the adapter failed and delivery is uncertain. A true value means the adapter returned a proposal, which can still fail validation.

## Design limits

These seven procedures are illustrative local policies. Adapt them to the organization's configured document flow and approval responsibilities. The evidence checks validate agreement with the supplied records. A real integration would need authorized, time-stamped source reads, access control, data minimization and review of proposed routes by process owners.

Domain references from SAP · [Sales order fulfillment issues](https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/7b24a64d9d0941bda1afa753263d9e39/036d7e70b0814326b582d50f8f256799.html) · [Account determination errors](https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/ed84b70c199d4470ae2e5ccb93b2e45b/a570b6535fe6b74ce10000000a174cb4.html)
