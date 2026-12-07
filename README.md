# Stratos · Salesforce command center

Stratos is a local web app for Salesforce delivery teams. It helps developers, admins, architects, managers and directors get orgs ready, review code, size backlogs, check org health and keep up with releases. Everything runs on your machine.

| Area | Module | What it does |
| --- | --- | --- |
| **Workspace** | Org readiness (Life Sciences) | Choose the readiness document version (built-in or uploaded), validate an org, fix items, then **deploy** what passed (blocked on issues unless *Partial deploy* is ticked) |
| | Deployment gate | Path-style go or no-go: validate in the target org (check-only), PMD scan, Apex tests, coverage against a 90% bar, then **Approved for deployment**. Saved on the server after every step, so it continues after a refresh or restart |
| | Documents | Upload Word / Excel / XML / text and map it to automated checks |
| | Compare | Org vs org (presence **and content** diff, optional `package.xml` scope), post-deployment check on one org, file vs file |
| | Reports | Every run is saved in `data/runs`; re-open it, delete it, or export it as **Word, PDF, image (PNG) or CSV** |
| | Error log | Anything that failed (server or browser) with details; export as CSV |
| **Quality** | Test Case Generator | Connect Jira, enter a story number, Cursor writes structured test cases, download them as **Excel** |
| | Validate feature | Upload test cases (Excel or CSV) or reuse Stratos ones. Cursor plans read-only checks, Stratos runs them in the org as a chosen user, Cursor judges each case and recommends fixes. Dashboard with passed, failed, missing and AI recommendations, export to Excel, Word, PDF, image or CSV |
| **Best practices** | PMD code scan | Upload a ruleset and components (or pull code from an org), run PMD, download a Word report |
| | Story sizing kit | Upload requirements and get Fibonacci points per story, with a justification (drivers, includes, excludes). Edit, save, export. Optional AI second opinion |
| | Org health scan | Architect review: coverage, hard-coded IDs, legacy automation, trigger patterns, Security Health Check, admin access, idle licenses, storage, failing jobs |
| **Insights** | Salesforce Pulse | Current and upcoming releases with release notes, Trust status and maintenance for your orgs, Salesforce blogs, learning sessions and events |
| | Activity | Everything you did, newest first: sign-ins, runs, jobs, Cursor requests and changes. Private to you |
| | Roadmap | What is planned next, drawn as a road with no dates (GitHub feature-branch comparison first) |
| **AI** | Ask AI (round button, bottom right) | Chat with Cursor from inside Stratos. ChatGPT and Claude appear as coming soon. Text-only (no tools), so token use stays small; tokens are shown per reply |
| **Settings** | Connections | Salesforce CLI, Cursor plan, AI sign-in, Java and PMD. Jira (live), SharePoint and GitHub (coming soon) |

Checks, scans, gates and estimates are deterministic rules, so they cost **no AI tokens**. Tokens are spent only when Cursor writes or judges something: the AI assistant, *AI second opinion*, Test Case Generator and Validate feature.

---

## 1. Requirements

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | 18+, 22.19+ recommended on company networks (tested on 25) | The server |
| Salesforce CLI (`sf`) | v2 | Org logins; Stratos borrows the CLI's sessions |
| Java | 11+ | PMD code scan |
| PMD 7 | bundled with Salesforce Code Analyzer | PMD code scan: `sf plugins install @salesforce/sfdx-scanner`, or set `HUB_PMD_HOME` |
| Cursor account | any plan | **Sign-in.** The first page is *Continue with Cursor*, and the AI assistant uses the same account |

The server has one runtime npm dependency, `@cursor/sdk`, which does the Cursor sign-in and powers the AI assistant. Run `npm install` once. The React UI is pre-built into `client/dist`.

Run `npm run doctor` to check everything in one go.

## 2. Quick start

```bash
npm install                     # once: installs the Cursor SDK used for sign-in
sf org login web --alias dev    # once per org (or use Connected orgs in the UI)
npm start                       # opens http://localhost:4317
```

`npm run serve` starts without opening a browser. Set `PORT` to change the port.

### Sign in with Cursor
The first page shows one button, **Continue with Cursor**. It opens the Cursor sign-in in a new tab and the page continues on its own. Your **name and email come from that Cursor account** (not from the computer). **Sign out** is in the profile menu at the top right.

- On your own computer the Cursor SDK keeps the sign-in in your user profile, so the next visit is one click. Sign out forgets it.
- Every person gets a private workspace (`data/users/<id>/`) with their own history, jobs, settings, Jira connection, connected orgs, uploaded readiness documents, activity and AI usage. If you already had data from an earlier version, the first person to sign in takes it over.
- **Company networks**: networks that inspect HTTPS (PwC and most corporate proxies) use their own root certificate. Browsers trust it, Node does not by default, so the Cursor sign-in used to end with *Login failed or timed out* even after approving in the browser. Stratos now adds the computer's trusted certificates to Node at start-up (Node 22.19 or later). The start-up banner shows `Certificates: Node + this computer's trusted certificates`. TLS verification stays on. On older Node start with `node --use-system-ca server/index.js`. `npm run doctor` checks that the Cursor sign-in server is reachable.
- **Cursor is the only way in.** The login page has one button. There is no admin shortcut.

### Sharing the folder
Copy the folder **without** `data/` and `node_modules/`, then on the other computer run `npm install`, `sf org login web` for their orgs and `npm start`. They sign in with their own Cursor account. `data/` holds your reports and settings, so do not include it. Nothing in the project holds a password or token.

### Hosting for a team
Set environment variables and start the server. It then listens on all addresses, and every request needs a Cursor sign-in.

| Variable | Meaning |
| --- | --- |
| `STRATOS_HOSTED=1` | Hosted mode. Also turned on when `HOST` is set to a non-local address. Listens on `0.0.0.0` unless `HOST` is set |
| `STRATOS_ALLOWED_DOMAINS` | **Required.** Comma list of email domains allowed in, for example `pwc.com` |
| `STRATOS_ALLOWED_EMAILS` | Extra individual emails allowed in |
| `STRATOS_ORGS` | Optional. Comma list of org aliases or usernames visible to users. Default is every org logged in to the Salesforce CLI on the server |
| `STRATOS_SESSION_HOURS` | Sign-in lifetime, default 24 |
| `STRATOS_DATA_DIR` | Where workspaces are stored, for example a mounted disk. Default is `./data` |
| `PORT` / `HOST` | Port (default 4317) and address |
| `STRATOS_COOKIE_SECURE=1` | Force the `Secure` cookie flag. It is also set automatically behind an HTTPS proxy that sends `X-Forwarded-Proto` |
| `STRATOS_ADMIN_PASSWORD` | Optional. Enables the hidden `POST /api/auth/admin` route for automation. The login page never shows it. Off when unset |
| `STRATOS_SECRET` | Key used to encrypt saved Jira tokens. Default is a random key in `data/system/secret.key`. Set it when several servers share one data folder |
| `STRATOS_JIRA_HOSTS` | Comma list of Jira hosts allowed on private addresses (for an on-premises Jira). Hosted servers otherwise refuse private and local addresses |

With no allowed domain or email the server refuses every sign-in rather than letting any Cursor user in. `GET /healthz` answers `{ ok: true }` for platform health checks.

What a hosted server needs and how it behaves:
- **Put it behind HTTPS** (a reverse proxy or the platform's TLS). Cookies are `HttpOnly` and `SameSite=Lax`.
- **Node 18+, the Salesforce CLI, Java 11+ and PMD** must be installed on the server. Run `npm run doctor` there.
- **Salesforce logins belong to the server.** Browser org login and CLI logout are disabled in hosted mode. The administrator runs `sf org login web --alias <name>` on the server, and each person then connects the orgs they need under *Connected orgs*. Use `STRATOS_ORGS` to limit which orgs people can see. A person can only use orgs they connected in their own workspace.
- **Each person's Cursor key stays in server memory** and is dropped on sign out, expiry or restart (people simply sign in again). It is never written to disk in hosted mode. The AI assistant, model list and token usage are per person.
- **Plan detection** reads the Cursor app on the machine, so on a hosted server it is off and people choose their plan under *Plan & usage*.
- **Restarts** keep every workspace (files) but sign everyone out. Unfinished deployment gates continue on their own. Test case and validation jobs need the person's Cursor sign-in, so they wait and continue when that person opens Stratos again.
- The Cursor SDK may keep assistant conversation records in its own state folder on the server. Treat that folder as private.

## 3. Using Stratos

1. **Home**
   - A greeting with a short description of what Stratos does, and chips: orgs live, **Cursor connected**, Cursor plan and AI tokens this month.
   - Jobs running on the server (gates, test cases, validations) with their current step.
   - *Start something* tiles, generic and not tied to an org.
   - **Focus on an org**: nothing is selected by default. Pick a connected org from the dropdown to see its latest deployment gate, last feature validation (or readiness, for clouds that have a readiness document), drift since the last compare, activity, what needs attention and recent runs on that org.
   - *Best practices & insights* tiles, your recent runs, *Try these* suggestions, *How Stratos works*, and **Effort saved**: a donut with a ring per activity. Saved time is an estimate. *By hand* is the midpoint of a per-item range plus fixed overhead (for example 2-5 min per automated readiness check + 10-20 min write-up; manual readiness items are not counted; 3-8 min per health check; 3-8 min per PMD file; 4-10 min per story). *With Stratos* is the measured run time plus review time, which grows with the number of findings to read. Each activity shows its basis; the ranges are in `MANUAL` in `server/lib/reports.js`.
   - If no org is connected, a card links to Connected orgs.
2. **Choosing a cloud**: on first use the top-bar pill shows **Select a cloud**. Readiness appears in the menu only for Life Sciences; other clouds use Compare and the scans.
3. **Org readiness** (Life Sciences)
   - **Readiness document**: the bar at the top shows the document in use. Pick another version, or **Upload** a new prerequisites file (CSV / Excel / Word, see *Template*); it is matched to built-in checks and saved as a new version, so a new readiness standard does not overwrite the old one.
   - Tick prerequisites (dependencies are added automatically), set inputs, pick an org and click **Run validation**. **Score** = ready / (total - manual).
   - Errors are listed in a red panel and in every export. **Fix** applies an automated remediation after you confirm.
   - **Deploy**: after a validation, the deploy panel lists what would be applied. It is blocked while issues exist; tick **Partial deploy** to apply only what can be deployed. Each deployment is saved as its own report (applied, failed, held back, readiness after) and re-validates the org.
   - **Show last result** re-opens the latest run with all export options.
4. **PMD code scan** (*Best practices > PMD code scan*)
   - **Ruleset**: tick built-in categories (the default is *Stratos recommended*), and/or upload your own PMD 7 ruleset XML.
   - **Code**:
     - Upload `.cls`, `.trigger`, `.page`, `.component`, `.js` or `.html` files, or a `.zip` of `force-app`.
     - Or pick an org: Stratos reads unmanaged Apex classes and triggers, and optionally Visualforce and LWC JavaScript, into a temporary folder that is deleted after the scan. Drop a **package.xml** to scan only its members; members not found in the org are listed as notes.
   - **Results**:
     - A quality gate: it fails on priority 1-2 findings.
     - Findings by priority and category, top rules (with *Explain with AI*), the files needing most attention, and a filterable findings table.
     - **Word report** and CSV downloads.
   - The recommended ruleset raises governor-limit (SOQL/DML in loops), hard-coded ID, CRUD/sharing and injection rules so they fail the gate.
5. **Story sizing kit**
   - **Input**: upload Word, Excel, CSV or text, or paste stories. Use one story per row (a Title/Summary column; Description and Acceptance criteria columns are used if present), or start each story with an ID like `US-101` or with "As a …".
   - **How points are worked out**: each story starts at 1 point. Drivers found in the text add weight: integration +3, data migration +3, custom UI +2, Apex +2, complex rules +2, mobile +2, document generation +2, automation +1.5, security +1, reporting +1, notifications +1, data model +1, packages +1, open questions +2. Six or more acceptance criteria, or a long description, add scope. The total is rounded to Fibonacci (1, 2, 3, 5, 8, 13, 21). Configuration-only stories are capped at 3, and 13+ suggests splitting.
   - **Per story**: confidence, type, drivers, what the estimate **includes** and **excludes**, and a one-line justification.
   - **Adjusting**: change points from the dropdown and **Save changes**. Set team velocity to forecast sprints.
   - **AI second opinion**: sends a compact JSON summary of up to 25 stories to Cursor and shows the AI's suggestion next to yours.
   - Export as **Word** (summary, estimates table, per-story details) or **CSV**.
6. **Org health scan**: pick an org and run. It makes about 16-20 read-only API calls and takes a few seconds. You get a score ring, scores by area (code quality, automation, security, users and licenses, limits and storage, operations) and findings with recommendations and *Ask AI*. Download the Word report.
7. **Compare**: pick a mode card.
   - **Org vs org**: choose source and target, then a `package.xml` (recommended) or metadata types. With **Compare file contents** on (default), components in both orgs are retrieved and diffed: changed fields and settings for XML, changed lines for code. You get counts for only in source, only in target, different content, identical and **in neither org** (package.xml members missing from both). Click a *Different* row to see the diff. Content diff covers up to 2,500 shared components.
   - **Post-deployment check**: one org plus a package.xml, for when you can only access the target.
   - **Zip or file diff**: upload two zips (for example two retrieves) and every file is matched by path and listed as added, removed or changed. Changed XML shows settings, code shows lines, binaries show a size change. A shared top folder or `main/default` is ignored. Two plain files are diffed too. Zips up to 120 MB are accepted.
   - **Metadata zip**: org vs org and post-deployment results have a **Metadata zip** button. Stratos runs the same Metadata API retrieve Workbench does and returns a zip (source, target or both orgs). It needs a live org session and no Workbench.
8. **Salesforce Pulse** (*Insights*)
   - **Release timeline**: previous, live (highlighted), sandbox preview and upcoming releases with icons, typical dates, the orgs on each release and release notes links.
   - **Your orgs on Trust**: pick an org to see its risk (low, medium or high), whether it is on the current, an older or a preview release, edition, instance, Trust status, incidents, next maintenance and trial end.
   - **Latest from Salesforce**: the Developers, Admins and Architects blogs, the Newsroom and Salesforce Ben.
   - **Learning & events**: learning posts from the feeds plus curated official events (Release Readiness Live, Dreamforce, TDX, World Tour, Trailhead Academy, community groups).
   - Data is cached for 3 hours and refreshed in the background, so it updates at least daily; use **Refresh** to reload now.
9. **AI assistant** (round button, bottom right). Cursor is the active provider; ChatGPT and Claude are shown as coming soon.
   - **First use**: click **Sign in with Cursor**. A browser window opens; after you approve, the Cursor SDK stores its key on this machine (`~/.cursor/sdk/auth.json`). Stratos never sees it. An API key in `CURSOR_API_KEY` also works.
   - **Skills**: ready-made prompts (Explain a PMD finding, Apex test outline, Review a user story, SOQL, Flow or Apex, Executive summary).
   - **Include page context**: adds a short summary of the page you are on (for example the PMD top rules or the sizing totals).
   - **Token use is kept low**: the agent has no tools, so it cannot read files or run commands; a short system preamble is sent only on the first turn; page context is opt-in and capped at 4,000 characters; and idle chats close after 30 minutes. Every reply shows its tokens, and *Plan & usage* lists them all.
10. **Deployment gate** (*Workspace*)
    - A path across the top shows each step and where the job is: Collect components, Validate in org, PMD code scan, Run Apex tests, Code coverage, then the goal flag **Approved for deployment**.
    - Input: the target org, a coverage bar (90% by default, 75 to 100), optional test class names, and either a package zip (Metadata API format with `package.xml`, or a zip of `force-app`) or a source org plus a `package.xml` to retrieve.
    - **Validate**: a check-only deploy with no tests. Production orgs that insist on tests are validated in the test step instead.
    - **PMD**: the recommended rules. The step fails on priority 1 or 2 findings.
    - **Tests**: a check-only deploy that runs the named tests, or the test classes in the package, or the org's local tests when there are none.
    - **Coverage**: measured on the classes and triggers in the package. Overall coverage must reach the bar.
    - Approved only when every step passed or was not needed. Nothing is deployed. The result is a report with steps, reasons, coverage per class, component errors and failed tests.
    - Every step is saved in `data/users/<id>/jobs/`, including the Salesforce deploy id, so a refresh shows the same job and a server restart picks up the running Salesforce job instead of starting again.
    - Not converted yet in source format: objects, fields and static resources. Use a Metadata API zip or the org option for those.
11. **Test Case Generator** (*Quality*)
    - **Connect Jira** once: Jira Cloud uses your email and an API token, Server or Data Center a personal access token. The token is tested, encrypted (AES-256-GCM) and saved in your own workspace only.
    - Enter a story number (or paste a story), optionally pick an org so Cursor sees the real custom object names, choose how many cases and a focus.
    - Cursor writes positive, negative, boundary and security cases with persona, preconditions, steps and expected result. Download the **Excel** workbook (Test cases sheet with empty Status and Notes columns, plus a Story sheet), Word, PDF or CSV, or click **Validate in an org**.
12. **Validate feature** (*Quality*)
    - Pick the org, optionally a username to run as, and upload the test cases (the Test cases Excel works as is, or any sheet with ID, Title, Steps and Expected result columns), or choose test cases written by Stratos.
    - Steps: read the cases, connect as the user (profile, role, permission sets), Cursor plans read-only checks per case, Stratos runs them, Cursor judges every case, then Cursor writes recommendations.
    - Checks: object and field exist, object and field access for that user, record types, active flows, triggers, validation rules and Apex classes, custom permissions, and SELECT queries (limit 20).
    - The dashboard shows totals, passed, failed and cases that need a manual run, what is missing with how to fix it, the evidence per check and AI recommendations. Export as Excel, Word, PDF, image or CSV.
    - Stratos reads the org and never changes it. It does not click through the UI yet, so cases that can only be proven in the UI are marked as needing a manual run. UI end-to-end testing is on the roadmap.
13. **Activity** (*Insights*): your own timeline of sign-ins, runs, jobs, Cursor requests (model, tokens and the start of the question) and every change you made, grouped by day. Stored in `logs/activity.log` in your workspace.
14. **Roadmap** (*Insights*): planned work as a road, with no dates. At the end of the road, **More ideas welcome** opens a form. It shows who is sending it (name and email from the sign-in), a category (High Value, Good to Have, Nice to Have, Exploratory Idea, with its meaning shown underneath) and a box for the idea. Ideas from everyone are appended to `data/system/ideas.jsonl` (one JSON object per line: time, user, email, category, text) so the owner can read them, and each one is also noted in the sender's Activity.
15. **Connections**: status of the Salesforce CLI, the Cursor plan, AI sign-in, Java and PMD. Orgs are managed only on *Connected orgs*. *PMD code analyzer* means Stratos found its own PMD 7 copy (from Salesforce Code Analyzer or `HUB_PMD_HOME`) and Java on the machine that runs Stratos. It is not read from Cursor. Results are cached and re-checked in the background, so the page opens instantly. **Integrations**: Jira shows whether you connected it on the Test cases page. SharePoint and GitHub are coming soon, and **Connect** only opens the service's login in a new browser tab.
16. **Connected orgs** (left menu): Stratos only offers orgs you *connect*, a subset of your CLI logins. Status shows *Connected*, *Session expired* or *Not found in CLI*.
17. **Plan & usage** (left menu): the Cursor plan (Enterprise gets a gold card), activities, API calls, AI tokens, **effort saved by activity**, a heat map and the activity log.
18. **Reports**: filter by kind. Each row has **Export** (Word, PDF, image, CSV, plus Excel for test cases and validations) next to Delete.
19. **Error log** (*Reports > Error log*): failed requests, server errors and browser errors with time, source, org and details. Export CSV or clear. Kept in `data/logs/errors.json` (newest 500, secrets scrubbed).
20. **Top-right menu**: Appearance (Light / Dark / Dim / Auto, accents, density, text size, reduce motion) and Notifications. A banner appears when the internet or a Salesforce call is slow or offline.

## 4. Architecture

```
Browser (React, client/dist) ──HTTP/JSON──▶ server/index.js (127.0.0.1:4317)
                                              ├─ engine/      readiness, checks, fixes, compare, doc matching
                                              ├─ tools/       plug-in tools: pmd/, sizing/, health/, gate/, qa/ (auto-loaded)
                                              ├─ lib/jobs.js  resumable server-side jobs, saved after every step
                                              ├─ lib/sf.js    Salesforce REST, Tooling, Metadata SOAP incl. check-only deploy (auth via sf CLI)
                                              ├─ lib/netca.js trusts the computer's certificates (company proxies)
                                              ├─ lib/xlsx.js + secret.js  Excel writer, token encryption
                                              ├─ lib/ai.js    Cursor SDK assistant (text-only), usage log
                                              ├─ lib/insights.js  releases, Trust, RSS feeds (3 h cache)
                                              ├─ lib/connections.js  status of everything Stratos uses
                                              ├─ lib/docx.js + zip.js  Word report writer (no dependencies)
                                              └─ lib/store.js runs, settings, notifications, activity log
```

```
clouds/registry.json        clouds, workspace jobs, best-practice tools, integrations (drives the UI)
clouds/<id>/catalog.json    readiness catalog per cloud (sales, service, lsc)
server/tools/<id>/index.js  best-practice tool plug-ins
ai/skills/*.md              AI assistant skills (prompt templates)
insights/sources.json       RSS feeds for Salesforce Pulse
insights/events.json        curated events and learning links
scripts/selftest.js         offline tests (npm run check)
scripts/doctor.js           environment check (npm run doctor)
data/                       runtime output: runs, settings, notifications, AI usage, cache (safe to delete; git-ignored)
```

## 5. Extending Stratos

Most extensions are data files, with no UI build needed. After any change run `npm run check`, then restart the server.

### Add or activate a cloud
1. Create `clouds/<id>/catalog.json`. Copy the structure of `clouds/sales/catalog.json`.
2. In `clouds/registry.json` give the cloud `"status": "active"`, an `icon` (any icon name from `client/src/ui.jsx`) and a `hue` (`blue`, `violet`, `teal`, `green`, `amber` or `rose`).
3. The cloud appears in the picker with its check counts.

### Add a best-practice tool (plug-in)
1. Create `server/tools/<id>/index.js`:
   ```js
   module.exports = {
     id: 'naming',
     kinds: ['naming'],                       // run kinds this tool saves
     register({ route }, { sf, store, parsers, ai, docx }) {
       route('POST', '/api/tools/naming/run', async ({ body }) => {
         const c = await sf.getConn(body.org);
         const fields = await sf.query(c, 'SELECT QualifiedApiName FROM FieldDefinition WHERE ...', { tooling: true });
         return store.saveRun({ kind: 'naming', title: 'Naming check', org: sf.orgInfo(c), summary: { score: 90, total: fields.length }, rows: [] });
       });
     },
     report(run, docx) {                       // enables "Word report" for this run kind
       return docx.create({ title: 'Naming conventions' }).heading('Summary').kv([['Score', `${run.summary.score}%`]]);
     },
     csv(run) { return 'a,b\r\n1,2'; },        // optional custom CSV
   };
   ```
   The server loads every folder in `server/tools` at start-up. Saved runs automatically appear in Reports, Notifications, Usage and the Word/CSV downloads.
2. Add a tile to `bestPractices` in `clouds/registry.json` (`route`, `icon`, `hue`, `audience`, `status: "active"`).
3. Add a page in `client/src/pages/` and a `case` in `client/src/App.jsx` (plus a `NAV` entry), then `npm --prefix client run build`.

The `docx` builder supports `heading(text, level)`, `paragraph(text | { text, bold, italic, color })`, `bullets([..])`, `kv([[k, v]])`, `table(columns, rows)` (columns: `{ label, width, get(row), fill?(row), bold?(row) }`) and `pageBreak()`.

### Add an AI skill
Create `ai/skills/<id>.md`:
```markdown
---
name: Review a permission set
description: Least-privilege review with risky permissions called out.
icon: lock
placeholder: Paste the permission set XML
---
Review this Salesforce permission set for least privilege. List risky permissions first.

{{input}}
```
`{{input}}` is replaced by what the user types. The skill shows up in the assistant immediately, with no restart.

### Add a Salesforce Pulse source or event
- **Feeds**: add `{ "id", "name", "url", "icon", "hue" }` to `insights/sources.json`. Any RSS or Atom feed works. `learningPattern` decides which posts get the *Learning* tag.
- **Events**: add entries to `insights/events.json`. Link to official pages and describe typical timing rather than inventing dates.

### Add a readiness check type
Add a function to `TYPES` in `server/engine/checks.js` that returns `{ status: 'pass' | 'fail' | 'warn' | 'manual', detail }`, then use it from a catalog item's `checks`. Existing types:

| Type | Parameters | Verifies |
| --- | --- | --- |
| `permissionSetsExist` | `permissionSets: [{name,label}]` | Permission sets exist |
| `userHasPermissionSets` | `permissionSets` | Connected user has them |
| `userHasPermissionSetLicenses` | `labels` | Connected user has the PSLs |
| `objectsExist` | `objects: [{name?,label?}]` | Objects available |
| `fieldsExist` | `object, fields` | Fields exist |
| `sharingModel` | `objects: [{name?,label?,internal?,external?}]` | Org-wide defaults |
| `metadataSetting` | `metadataType, fullName, expect` | Settings via `readMetadata`; `expect` keys may be dotted (`emailToCase.enableEmailToCase`) |
| `soqlCount` | `query, tooling?, min?, max?, passMsg?, failMsg?` | Generic record count |
| `packageInstalled` | `namespace` | Managed package installed |
| `profilesExist` | `names, expect?, requireUsers?` | Profiles, permissions, active users |
| `recordsExist` | `object, where?, min?` | Records exist |
| `flowActive` | `labelContains` | Active non-managed flow |
| `sharingRulesExist` | `objects` | Sharing rules |
| `manual` | `detail?` | Manual confirmation |

`kind: "heuristic"` turns a failure into *Needs review*. Inputs can be used in checks as `"$key"`, `{{key}}` or `{{key|list}}`.

### Add a fix type
Add a case to `server/engine/fix.js` (existing: `assignPermissionSets`, `updateSettings`) and reference it from a catalog item's `fix`.

### Change the UI
```bash
npm run build      # installs client deps and builds client/dist
npm run serve      # terminal 1: API on :4317
npm run dev        # terminal 2: Vite dev server on :5173 with hot reload
```

## 6. API (summary)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health`, `/api/registry`, `/api/clouds/:id/catalog` | |
| GET / POST | `/api/orgs`, `/api/orgs/:org/ping`, `/api/orgs/login`, `/api/orgs/connect`, `/api/orgs/disconnect` | org management |
| POST | `/api/validate`, `/api/fix` | readiness |
| POST | `/api/compare/orgs`, `/api/compare/package`, `/api/compare/files`, `/api/documents/parse` | compare and documents |
| GET / POST / DELETE | `/api/clouds/:id/catalogs`, `/api/clouds/:id/catalogs/active`, `/api/clouds/:id/catalogs/:cid`, `/api/catalog-template.csv` | readiness document versions; upload `{ fileName, content(base64), name?, activate? }` |
| GET / POST | `/api/runs/:id/deploy-plan`, `/api/deploy` | deploy `{ runId, partial }`; 409 when blocked and not partial |
| GET / DELETE | `/api/runs`, `/api/runs/:id` | history |
| GET | `/api/runs/:id/retrieve.zip?side=source\|target\|both` | metadata zip for a compare run, retrieved live |
| GET | `/api/runs/:id/report.docx`, `/api/runs/:id/report.html?print=1`, `/api/runs/:id/card`, `/api/runs/:id/export.csv` | Word, printable HTML (PDF), summary card (image export), CSV |
| GET / POST / DELETE | `/api/errors`, `/api/errors/export.csv` | error log |
| GET / POST | `/api/tools/pmd/status`, `/api/tools/pmd/run` | `{ categories[], ruleset?{name,content}, files?[{name,content}], org?, fromOrg?, minPriority }` |
| GET / POST | `/api/tools/sizing/model`, `/api/tools/sizing/analyze`, `/api/tools/sizing/:id`, `/api/tools/sizing/:id/refine` | analyse `{ files?, text?, velocity }`; update `{ stories:[{id,points,comment}], velocity }` |
| POST | `/api/tools/health/run` | `{ org }` |
| GET | `/api/connections?refresh=1`, `/api/insights?refresh=1` | |
| GET / POST / DELETE | `/api/auth/session`, `/api/auth/login`, `/api/auth/login/:id`, `/api/auth/logout`, `/api/auth/admin` | public. Admin takes `{ password? }`. Every other `/api` route answers 401 `{ code: 'auth' }` without a sign-in |
| POST | `/api/gate` | `{ target, source:'zip'\|'org', zip?{name,content}, sourceOrg?, manifest?{name,content}, tests?, threshold? }` starts a deployment gate job |
| GET / POST / DELETE | `/api/jira`, `/api/jira/issue/:key` | connect `{ base, authType:'cloud'\|'server', email?, token }`, read a story |
| POST | `/api/qa/testcases`, `/api/qa/validate` | `{ jiraKey \| story{title,text}, org?, count?, focus? }` and `{ org, runAs?, cases?{name,content} \| fromRun }` start jobs |
| GET / POST / DELETE | `/api/jobs?kind=`, `/api/jobs/:id`, `/api/jobs/:id/cancel`, `/api/jobs/:id/retry` | follow, cancel, re-run or delete a job |
| POST | `/api/feedback` | `{ category: 'High Value'\|'Good to Have'\|'Nice to Have'\|'Exploratory Idea', text }`, saved with the signed-in user |
| GET | `/api/runs/:id/export.xlsx`, `/api/activity?limit=` | Excel for test cases and validations, your activity newest first |
| GET | `/api/ai/status`, `/api/ai/models`, `/api/ai/skills` | |
| POST | `/api/ai/chat` | `{ conversationId?, message, context?, model? }`; streams NDJSON `{type:'text'}` events, then `{type:'done', text, usage}` |
| GET / POST | `/api/usage`, `/api/settings`, `/api/notifications…` | |

## 7. Security notes
- **Network**: locally the server listens on `127.0.0.1` only and answers only to `localhost`, which blocks DNS-rebinding. Hosted, it listens on all addresses and requires a Cursor sign-in on every API call, rejects cross-site writes (the `Origin` must match the host) and sends `nosniff`, frame-deny and no-referrer headers.
- **Sign-in**: sessions are random 256-bit tokens held in server memory. In hosted mode only emails on the allow list get in, and a Cursor account that shares no email is refused. The Cursor key is never sent to the browser.
- **Data**: each person's folder is chosen by the server from their Cursor account, never from a request, so one person cannot read another's reports.
- **Salesforce**: sessions come from the Salesforce CLI, and Stratos never stores passwords or tokens. Validation, scans, compares and health checks are read-only. Only **Fix** and **Deploy** write to an org, after you confirm, and both are saved as reports.
- **Integrations**: the Jira token is encrypted with AES-256-GCM and saved in your own workspace (`data/`, never in the project files), only used to read issues and never sent to the browser. Hosted servers accept only `https` Jira addresses on public hosts unless listed in `STRATOS_JIRA_HOSTS`. SharePoint and GitHub only open the provider's login page.
- **Gate and validation**: the deployment gate only runs check-only deploys. Validate feature only reads (describe, permission queries and SELECT queries capped at 20 rows).
- **Admin route**: off unless `STRATOS_ADMIN_PASSWORD` is set. When on, it is compared in constant time with a lock-out after 5 failures, and the login page does not link to it.
- **Certificates**: Stratos adds the operating system's trusted certificates to Node and never turns certificate checks off.
- **Error log**: messages are scrubbed of tokens and session IDs before they are written.
- **PMD**: org code is written to `data/work/` only for the duration of a scan, then deleted. Uploaded files are processed in memory or in that temporary folder.
- **Cursor**:
  - On a personal computer the plan is read from the Cursor app's local state, read-only and plan keys only. This is off when hosted.
  - The AI assistant runs with no tools in an empty workspace (`data/ai-workspace`), so it cannot read or change files.
  - Messages you send, and the page context if you enable it, go to Cursor.

## 8. Troubleshooting

| Symptom | Fix |
| --- | --- |
| *Can't reach the Stratos server* | The server stopped or is restarting; run `npm start` and retry |
| *Could not load @salesforce/core* | Install or update the Salesforce CLI, or set `HUB_SF_CORE` |
| Org shows *session expired* | `sf org login web --alias <alias>`, then Refresh |
| PMD not found | `sf plugins install @salesforce/sfdx-scanner` or set `HUB_PMD_HOME` (folder containing `lib/pmd-core-*.jar`) |
| Java not found | Install Java 11+ or set `JAVA_HOME` |
| *Login failed or timed out* after approving in the browser | The company network blocked Node's connection to `api2.cursor.sh`. Use Node 22.19 or later (Stratos then trusts the computer's certificates) or start with `node --use-system-ca server/index.js`. Run `npm run doctor` to check |
| A gate or validation says *Waiting for you to open Stratos* | It needs your Cursor sign-in after a restart. Sign in and open the page, it continues from the step it was on |
| Login says *SDK not installed* | `npm install` in the Stratos folder, then restart |
| Login says *not allowed on this server* | The administrator must add your email or domain to `STRATOS_ALLOWED_EMAILS` or `STRATOS_ALLOWED_DOMAINS` |
| Back at the login screen after a restart | Expected. Sign-ins live in memory, so sign in again and your workspace is intact |
| Pulse feeds offline | Behind a proxy, set `HTTPS_PROXY=http://proxy:port` and `NODE_USE_ENV_PROXY=1` before `npm start` |
| Port in use | PowerShell: `$env:PORT=4400; npm start` |
| Slow file operations | The project is in OneDrive; exclude `client/node_modules` and `node_modules` from sync |

## 9. Roadmap
See `PROGRESS.md`.
