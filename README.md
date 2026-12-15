# Sai Vignesh Surthani

**SAP Fiori developer · Finance and procurement applications**  
[LinkedIn](https://www.linkedin.com/in/saivigneshsurthani)  /  [GitHub](https://github.com/Ssurthani)

I build SAPUI5 applications for people who review invoices, investigate disputes and approve purchases. I work with SAP S/4HANA data through OData and SAP Gateway, and use Node.js on Google Cloud for custom services.

I’m especially interested in how much evidence a system should show before someone acts on a recommendation. In the invoice coding demo, you can see the postings behind a suggested account and what happens when those records disagree.

## SAP projects

These independent projects use fictional suppliers, invoices and purchase requests.

| Project | What to try | Implementation |
| --- | --- | --- |
| [Invoice coding assistant](https://github.com/Ssurthani/Ssurthani/tree/main/projects/sap-cap-invoice-coding) | Compare a freight invoice with a case where past postings split evenly. See why only one receives a coding suggestion. | SAP CAP, Node.js, CDS, OData V4, SQLite. Optional Gemini explanations. |
| [Vendor invoice disputes](https://github.com/Ssurthani/Ssurthani/tree/main/projects/sap-rap-invoice-disputes) | Follow a $5,000 shortage from draft to decision. Inspect the rules that prevent an invalid claim or a second approval. | ABAP RAP, CDS and Fiori elements annotations. Source and test cases are ready for SAP activation. |
| [Purchase approvals](https://github.com/Ssurthani/Ssurthani/tree/main/projects/ui5-purchase-approvals) | Switch reviewers and try approving your own request. Follow the handoff from a manager to finance. | SAPUI5 and JavaScript, with simulated roles and decision history. |

<details>
<summary>See the invoice coding assistant in action</summary>

![The assistant shows a suggested freight account, three supporting entries and two excluded records.](https://raw.githubusercontent.com/Ssurthani/Ssurthani/main/projects/sap-cap-invoice-coding/docs/preview.png)

For the sample freight invoice, three of four eligible postings point to the same account. The app excludes one unapproved record and one inactive combination. A reviewer can inspect the supporting IDs before deciding.

</details>

## Tools I use

| Area | Skills |
| --- | --- |
| SAP applications | SAPUI5, Fiori elements, SAP Business Application Studio, SAP Fiori tools, Launchpad spaces and pages |
| Integration | SAP S/4HANA, OData, SAP Gateway, local annotations, SAP BTP subaccounts and destinations |
| Cloud and AI | Node.js, Cloud Run, Gemini on Vertex AI, Vertex AI Search, Cloud Storage, Cloud SQL, retrieval and validation, SAP Joule enablement |
| Software development | JavaScript, HTML, CSS, Python, C#, SQL, Git, React, FastAPI |

## Leadership at UNC Charlotte

**180 Degrees Consulting · Officer and Secretary**  
I worked with a youth mentoring nonprofit to explore how grant renewal would affect staffing. I built an Excel cash-flow forecast for three cases — full renewal, half renewal and no renewal — and used it to identify when funding could run short. I also helped define project scope and coordinated client check-ins.

**Telugu Student Association · Treasurer**  
I managed the chapter budget and tracked expenses with fellow student leaders so we could compare spending against the funds available.

## Certifications and training

| Provider | Certifications and training |
| --- | --- |
| SAP | SAP Fiori Application Developer · SAP Integration Developer · SAP Generative AI Developer · SAP Joule Studio Developer |
| Amazon Web Services | AWS Certified Solutions Architect – Associate · AWS Certified AI Practitioner · AWS Certified Cloud Practitioner |
| Google Cloud | Associate Cloud Engineer |
| Microsoft | Microsoft Excel |

## More code

- [Simple Task Manager](https://github.com/Ssurthani/simple-task-manager) pairs a React task list with an Express API and MongoDB.
- [Sandwich Maker API](https://github.com/Ssurthani/fastapi-sandwich-crud) uses FastAPI, Pydantic and SQLAlchemy to create, read, update and delete recipes in SQLite.
