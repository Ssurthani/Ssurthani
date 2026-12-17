# Ledger · SAP CAP invoice coding

[**Live demo →**](https://ssurthani.github.io/Ssurthani/invoice-coding/) · Try the recommendation rules on sample postings in your browser. The hosted example runs without a CAP server.

Ledger helps an accounts payable analyst decide which G/L account, cost center and profit center belong on a supplier invoice. It checks approved postings against active combinations, shows the records behind each suggestion and flags ambiguous cases for human review.

**SAP Cloud Application Programming Model · Node.js · CDS · OData V4 · SQLite**

![Ledger showing three supporting freight postings and two excluded records](docs/preview.png)

## Run locally

Use Node.js 24 and npm. The app loads synthetic CSV fixtures into an in-memory database at startup. The default demo runs without cloud credentials.

```sh
npm ci
npm test
npm start
```

Open [the invoice form](http://localhost:4004/) and choose a sample case. Try changing the company code on the freight invoice from US01 to US02 to see how the same supplier maps to a different account.

| Sample | Result | Reason |
| --- | --- | --- |
| Freight | Suggest 610100 / LOG-10 / PC-EAST | Three of four eligible postings support inbound freight. One retired and one unapproved record are excluded. |
| Split history | Review | Two equally frequent assignments leave no majority. |
| High value | Review | An $18,500 invoice exceeds the demo approval threshold. |
| New supplier | Review | No eligible postings exist for this supplier. |

## Decision flow

```mermaid
flowchart TD
    A[Invoice form] --> B[CAP recommend action]
    B --> C[(SQLite posting history and policy)]
    C --> D[Validate each account combination]
    D --> E{Enough evidence and within limit?}
    E -->|No| F[Review without account codes]
    E -->|Yes| G[Suggest codes with posting IDs]
    G -. Optional counts only .-> H[Gemini explanation]
```

A historical posting qualifies only if the company, supplier and expense category match exactly, the posting was approved, and the full account combination remains enabled for that company and category. At least two records must qualify. A single combination must account for **more than half** of those records. A vote share measures agreement in the sample, not the probability of a correct decision.

The demo handles positive USD amounts up to two decimal places. It withholds recommendations above $10,000. These are example policies for this project. The app never writes to a financial system.

## Inspect the service

The [CDS model](db/schema.cds) defines the two source entities. The [service contract](srv/coding.cds) exposes read-only projections and one action. The [CAP handler](srv/coding.js) filters records before calling the [decision logic](domain/rules.js).

```sh
curl -X POST 'http://localhost:4004/odata/v4/coding/recommend' \
  -H 'Content-Type: application/json' \
  -d '{"company":"US01","supplier":"Northline Cargo","category":"Freight","amount":1480}'
```

Inspect [metadata](http://localhost:4004/odata/v4/coding/$metadata), [postings](http://localhost:4004/odata/v4/coding/Postings) or [combination policy](http://localhost:4004/odata/v4/coding/Combinations). The sample returns `SUGGEST` with evidence from AP-001, AP-002 and AP-003. Invalid amounts return HTTP 400.

## Optional Gemini explanation

The [Vertex AI adapter](domain/explain.js) can add one explanatory sentence to a successful suggestion. Only aggregate counts enter the prompt. Supplier names, account numbers, amounts and posting IDs remain in the local app. The model has no authority to change the assignment. A timeout, invalid response or missing credential leaves the deterministic result intact.

For a local trial, use an authorized Google Cloud project with Vertex AI enabled and a Gemini model supported by the [global endpoint](https://docs.cloud.google.com/gemini/platform/resources/locations). Set `VERTEX_PROJECT` to the project ID and `VERTEX_MODEL` to the model ID in your shell. With an authenticated Google Cloud CLI, start the service using a short-lived token.

```sh
VERTEX_TOKEN="$(gcloud auth print-access-token)" npm start
```

Cloud inference may incur charges. Restart with a fresh token when it expires. Never commit tokens. Leave these variables unset for the offline demo.

## Verification and scope

- `npm test` runs seven tests covering rule decisions, simulated Vertex AI responses and real HTTP requests against CAP and SQLite. The rejected-input and blocked-write tests intentionally produce 400 and 405 logs.
- `npm run test:rules` runs the domain tests using Node alone.
- The browser demo uses plain HTML, CSS and JavaScript. The screenshot shows the local service with synthetic data.
- This independent portfolio project uses CAP development authentication and local SQLite. The Vertex AI adapter was tested with simulated responses. Live cloud inference, SAP BTP deployment and S/4HANA connectivity have not been verified.
