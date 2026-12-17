# Local SAP CAP review service

Open the Fiori elements list report for a role, select a case and inspect the assessment and supporting evidence on its object page. The service serves synthetic records from this repository. The portable dashboard at the project root works independently of this optional service.

## Start from the project root

Use Node.js 24 and npm. Install from the lockfile, run the integration suite and start the loopback service.

```sh
cd cap
npm ci
npm test
npm start
```

Open [the role selector](http://127.0.0.1:4004/). Keep the terminal open while using the service. Stop it with Ctrl+C. Set the environment variable `PORT` before starting if port 4004 is in use. Use the exact host `127.0.0.1` shown by the server.

| View | Demo user | Demo password | OData V4 root |
| --- | --- | --- | --- |
| [Cutover reconciliation](http://127.0.0.1:4004/finance/) | `controller` | `demo-fi` | `/odata/v4/finance/` |
| [Maintenance recovery](http://127.0.0.1:4004/maintenance/) | `planner` | `demo-pm` | `/odata/v4/maintenance/` |

Enter the role’s demo credentials in the browser prompt. Use a separate browser profile or a private window to switch roles because browsers may cache HTTP Basic credentials. If you see a 403 response after changing roles, close the private session and open a fresh one.

The list reports use SAPUI5 1.136.0 from `https://ui5.sap.com`. The browser needs internet access to load that library. The OData services run locally after dependency installation. No SAP tenant or SAP account is used.

## Read the cases directly

The following examples use curl. On Windows PowerShell, invoke `curl.exe` explicitly. Each command prompts for the corresponding demo password.

```sh
curl -u controller 'http://127.0.0.1:4004/odata/v4/finance/Cases?$filter=id%20eq%20%27FI-401%27&$expand=evidence'
curl -u planner 'http://127.0.0.1:4004/odata/v4/maintenance/Cases?$expand=evidence'
```

The finance case reports a HOLD for FI-401 and asks the reviewer to check the transformation log. The maintenance case preserves the baseline HOLD even when the 09:30 transfer can recover the schedule. The UI offers no posting, release or approval actions.

## Data and access controls

- `serve.js` loads each domain through `../cases.cjs` once at startup. Restart after changing fixtures or regenerating the maintenance replay. The default maintenance view uses the saved solver output. For a fresh solve at startup, set `PM_PYTHON` to the path of the project’s Python interpreter.
- SQLite stores the local snapshot in memory. The bootstrap transaction populates separate tables for finance and maintenance. Evidence keys include both case ID and evidence ID, so a repeated check ID cannot mix the records of different cases.
- The two CAP services require distinct roles. All exposed entities are read-only. Local HTTP Basic identities in `package.json` are public demo credentials. The startup script binds to loopback, rejects foreign origins and refuses production mode. Keep this service local and use synthetic inputs.
- `srv/review.cds` defines access rules and the Fiori annotations. Both apps in `app/` use a list report and an object page with evidence rows. The project’s portable dashboard adds the interactive variance and crew timeline views.
- `npm test` starts an ephemeral loopback server. Tests compare case records and expanded evidence with engine output, exercise read filters and multipart requests, check UI component files and OData metadata, and verify unauthorized requests and writes fail. They do not render the external SAPUI5 library or validate a tenant deployment.

For a managed deployment, replace the demonstration identities and ephemeral data store, map service roles to approved identities, apply the required record-level scope and test the selected UI5 version within the target environment.
