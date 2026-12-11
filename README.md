# Stratos · Salesforce command center

Stratos is a local web app for Salesforce delivery teams. It helps developers, admins, architects, managers and directors get orgs ready, review code, size backlogs, check org health and keep up with releases. Everything runs on your machine.

| Area | Module | What it does |
| --- | --- | --- |
| **Workspace** | Dashboard | The first page: KPIs with trends, run activity and outcomes, a quality trend, the latest deployment gate, what needs attention, time saved and an at-a-glance view of every org. Filter by org and by 7, 30 or 90 days. Links to the workflows below |
| | Org readiness (Life Sciences) | Choose the readiness document version (built-in or uploaded), validate an org, fix items, then **deploy** what passed (blocked on issues unless *Partial deploy* is ticked) |
| | Deployment gate | Path-style go or no-go: validate in the target org (check-only), PMD scan, Apex tests, coverage against a 90% bar, then **Approved for deployment**. Saved on the server after every step, so it continues after a refresh or restart |
| | Compare | Org vs org (presence **and content** diff, optional `package.xml` scope), post-deployment check on one org, file vs file |
| | Reports | Every run is saved in `data/runs`; re-open it, delete it, or export it as **Word, PDF, image (PNG) or CSV** |
| | Logs | Every run with its result plus every error and warning, in one list. Filter by passed, failed or warnings, type, time and text; export as CSV |
| **Quality** (one *Overview* entry; the two tools open from it) | Test Case Generator | Connect Jira, enter a story number, Cursor writes structured test cases, download them as **Excel** |
| | Validate feature | Upload test cases (Excel or CSV) or reuse Stratos ones. Cursor plans read-only checks, Stratos runs them in the org as a chosen user, Cursor judges each case and recommends fixes. Dashboard with passed, failed, missing and AI recommendations, export to Excel, Word, PDF, image or CSV |
| **Code & health** | Code review | PMD rules plus built-in Stratos rules for governor limits, best practices, naming and spacing (no Java needed for those), your own PMD ruleset and project standards. Shows the issues, then fixes them with AI if you say so, with old against new, copy, export and **Deploy to org** |
| | Impact analysis | Drop or paste a package.xml: every place in the org that uses each component (Apex, triggers, flows, LWC, Aura, Visualforce, layouts, Lightning pages, objects, validation rules, workflow, permissions, reports, email templates), the feature headers in the code (`/* SF-323 Account Switch */`), AI on what could break, and a donut by area |
| | XML generator | Builds a package.xml from a typed list, file paths or a Copado user story or promotion link, and checks or fixes a pasted one (it says *All good* or lists what it fixed). Copy, download as .txt or .xml, or open it in Impact analysis |
| | Localization | Turns an Excel of API names, labels and translations into a Salesforce `.stf` translation file (Source type) for Translation Workbench. Blank translations can be filled by Cursor and are marked for review |
| | Effort estimation | Upload requirements and get Fibonacci points per story, with a justification (drivers, includes, excludes). Edit, save, export. Optional AI second opinion |
| | Org health scan | Architect review: coverage, hard-coded IDs, legacy automation, trigger patterns, Security Health Check, admin access, idle licenses, storage, failing jobs |
| | Know your org | Edition, clouds and features, licenses, installed packages, data and file storage, every Salesforce limit, and metadata counts against their allowances (objects, fields, labels, Apex, flows, LWC, Aura and more), with cautions and a green, orange or red headroom rating |
| **Insights** | Salesforce Pulse | Current and upcoming releases with release notes, Trust status and maintenance for your orgs, Salesforce blogs, learning sessions and events |
| | Activity | Everything you did, newest first: sign-ins, runs, jobs, Cursor requests and changes. Private to you |
| | Roadmap | What is planned next, drawn as a road with no dates (GitHub feature-branch comparison first) |
| **AI** | Ask AI (round button, bottom right) | Chat with Cursor from inside Stratos. ChatGPT and Claude appear as coming soon. Text-only (no tools), so token use stays small; tokens are shown per reply |
| **Settings** | Connections | Salesforce CLI, Cursor plan, AI sign-in, Java and PMD, with the exact fix (steps, commands, link) for anything missing on this computer. Jira (live), SharePoint folders (live: link, path or Browse, one per purpose), GitHub (coming soon) |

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

Run `npm run doctor` to check everything in one go. You do not have to: when Stratos starts it looks for the Salesforce CLI, Java and PMD itself. Anything missing is named on the Dashboard banner and on **Settings > Connections**, with the steps and commands for your operating system (see *Connections* below).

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

### Hosting the web page (Vercel or any static host)
The screens can be hosted as an ordinary website while everything that does the work (Cursor, the Salesforce CLI, PMD, your orgs) stays on each person's own computer. The hosted page talks to the Stratos running on the visitor's computer at `http://127.0.0.1:4317`. Next.js is not needed: the page is a plain Vite and React build.

**Put the page on Vercel without Git** (the project folder has a `vercel.json` and a `.vercelignore`, so `data/`, the server and everything private are never uploaded):
1. Once: `npx vercel login`. Sign in with the account you want to own the site.
2. From the Stratos folder run `npm run deploy:web`. The first time it asks a few questions: accept the defaults and keep the project name. It prints the site address, for example `https://stratos-abc.vercel.app`.
3. After every change, run `npm run deploy:web` again. The Vercel dashboard does not take a zip, so without Git each update is one command. Connecting a Git repository is the only way to publish automatically on every change.
4. Vercel's site settings, if you prefer the dashboard: *Root Directory* `client`, or leave it empty. Either works because both folders have a config.

**No Vercel account or no CLI access:** run `npm run build:web`, then upload or zip the folder `client/dist` to any static host (Netlify Drop, Azure Static Web Apps or a storage account's static website, an internal web server).

**On each person's computer** start Stratos with the hosted address allowed. Nothing is allowed by default, and only exact addresses work:
- Windows PowerShell: `$env:STRATOS_ALLOWED_ORIGINS = "https://stratos-abc.vercel.app"; npm run serve`
- Mac or Linux: `STRATOS_ALLOWED_ORIGINS=https://stratos-abc.vercel.app npm run serve`

The hosted page shows the exact command, with the right address filled in, when it cannot reach Stratos (*Start Stratos on this computer*), and a separate message when Stratos is running but was started without the address.

How it works and what it does not do:
- The page signs in through that local Stratos with Cursor, exactly as before. Because the page and Stratos are on different addresses, the session travels as a bearer token kept in the browser (`localStorage`, key `hub.token`) instead of a cookie. Stratos adds CORS headers only for the listed addresses. Any other website is refused, including its preflight request.
- Stratos must be started by each person. The Cursor app window does not need to be open: Stratos uses the Cursor SDK and the Cursor sign-in, not the app. The terminal running Stratos has to stay open while the page is used.
- Browsers allow a hosted `https` page to call `127.0.0.1`. Chrome and Edge may ask once to let the site reach other apps on the device: choose Allow. Safari is stricter and may block it. Use Chrome or Edge.
- Anything saved (reports, settings) is on the person's own computer in `data/`, not on Vercel. Vercel's free Hobby plan is for non-commercial use. Check what your company allows before putting a work tool there.
- `STRATOS_ALLOWED_ORIGINS` is separate from team hosting below. Do not list a site you do not control.

### Hosting for a team
Set environment variables and start the server. It then listens on all addresses, and every request needs a Cursor sign-in.

| Variable | Meaning |
| --- | --- |
| `STRATOS_HOSTED=1` | Hosted mode. Also turned on when `HOST` is set to a non-local address. Listens on `0.0.0.0` unless `HOST` is set |
| `STRATOS_ALLOWED_DOMAINS` | **Required.** Comma list of email domains allowed in, for example `pwc.com` |
| `STRATOS_ALLOWED_EMAILS` | Extra individual emails allowed in |
| `STRATOS_ORGS` | Optional. Comma list of org aliases or usernames visible to users. Default is every org logged in to the Salesforce CLI on the server |
| `STRATOS_SESSION_HOURS` | Sign-in lifetime, default 24 |
| `STRATOS_DATA_DIR` | Where workspaces are stored, for example a mounted disk. Default is `./data`. Setting it also keeps each person's folder (`users/`) inside it |
| `STRATOS_USERS_DIR` | Where each person's own folder (run history, settings, logs) is kept. On a person's own computer the default is `%LOCALAPPDATA%\Stratos\users` (Windows) or `~/.local/share/Stratos/users`, so the history is the same for every copy of Stratos on that computer, and survives a re-clone, a rename or an update. The first start of a copy merges its old `data/users` folder into it. Hosted servers and setups that set `STRATOS_DATA_DIR` keep `data/users` as before |
| `PORT` / `HOST` | Port (default 4317) and address |
| `STRATOS_ALLOWED_ORIGINS` | Comma list of exact website addresses (such as `https://stratos-abc.vercel.app`) that may use this Stratos from the browser, when the web page is hosted elsewhere. Empty by default, which allows none. See *Hosting the web page* |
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

1. **Dashboard** (the first menu item, the page Stratos opens on)
   - An insight page, not a launcher. Pick **All orgs** or one org, and a period of 7, 30 or 90 days. Everything below follows that choice.
   - **Setup banner**: appears when the Salesforce CLI, Java or PMD is missing on this computer and links to *Connections*, which explains exactly what to install.
   - **Five KPIs** with a trend line and a change against the previous period: runs, pass rate, items needing attention, time saved and orgs live.
   - **Run activity**: stacked columns per day (per week for 90 days) split into passed, needs a look and failed. **Outcomes** is a donut of the same split.
   - **Quality trend**: lines for org health, readiness, feature validation and gate test coverage over time, drawn from the scores each run already holds.
   - **Deployment gate**: the latest go or no-go with its coverage, plus a strip of the last twelve gates.
   - **Needs attention**: the latest result of each check that did not pass (failed gates, failed validations, health findings, drift, expired org sessions, errors this week, missing tools), failed items first.
   - **Where time was saved** (an estimate, see below) and the AI tokens used this month, a **Salesforce release** reminder from Pulse, and **Orgs at a glance**: health, last gate, last validation and last activity for each connected org. Click a row to focus the dashboard on that org.
   - **Recent activity** with a result badge, and **Launchpad** links to the deployment gate, org readiness (Life Sciences only), compare and the post-deployment check. Those four have no menu item of their own.
   - Passed, failed and needs a look are decided the same way here and in the Logs, by `runOutcome` in `client/src/lib.js`: a gate fails when it is not approved, a validation when a case fails, a health scan when a check fails, a readiness check when items are not ready, a PMD scan when its quality gate fails, a post-deployment check when components are missing. An org comparison with differences, and a validation with only blocked cases, count as *needs a look*.
   - *Saved time* is an estimate. *Without Stratos* is what a developer realistically spends with Cursor / AI chat and the Setup pages: the midpoint of a per-item range plus fixed overhead (for example 1.5-4 min per automated readiness check + 10-20 min write-up; manual readiness items are not counted; 2-5 min per health check; 1-2.5 min per code review file; 2-5 min per story). After the first items the rest go faster (batched prompts, repeated patterns), and one piece of work is capped at one working day (8 h), because a bigger job is split between people. *With Stratos* is the measured run time plus review time, which grows with the number of findings to read. Each activity shows its basis; the ranges are in `MANUAL` in `server/lib/reports.js`.
   - If no org is connected, a card links to Connected orgs.
2. **Choosing a cloud**: on first use the top-bar pill shows **Select a cloud**. Readiness appears in the menu only for Life Sciences; other clouds use Compare and the scans. Org readiness, Compare and the Deployment gate open from *Launchpad* on the Dashboard.
3. **Org readiness** (Life Sciences)
   - **Readiness document**: the bar at the top shows the document in use. Pick another version, or **Upload** a new prerequisites file (CSV / Excel / Word / PDF, see *Template*); it is matched to built-in checks and saved as a new version, so a new readiness standard does not overwrite the old one.
   - Tick prerequisites (dependencies are added automatically), set inputs, pick an org and click **Run validation**. **Score** = ready / (total - manual).
   - Errors are listed in a red panel and in every export. **Fix** applies an automated remediation after you confirm.
   - **Deploy**: after a validation, the deploy panel lists what would be applied. It is blocked while issues exist; tick **Partial deploy** to apply only what can be deployed. Each deployment is saved as its own report (applied, failed, held back, readiness after) and re-validates the org.
   - **Show last result** re-opens the latest run with all export options.
4. **Code review** (*Code & health > Code review*)
   - **What to check**: the Stratos rules run without Java or PMD. *Governor limits* (SOQL, DML, callouts, emails and event publishing inside loops, queries with no WHERE or LIMIT), *Best practices* (sharing, hardcoded ids, empty catch blocks, SeeAllData, tests without asserts, logic in triggers, debug statements, console.log and eval in LWC), *Naming* (classes, test classes, methods, constants) and *Spacing* (mixed tabs and spaces, trailing spaces, long lines, keyword and brace spacing). PMD categories are added when PMD and Java are connected.
   - **Project standards**: upload your team's coding template (Word, PDF, Excel, text or markdown). The AI follows it when fixing.
   - **Fixing**: after the issues are shown, *Do you want Stratos to fix these issues?* offers to fix up to 30 files, optionally only priority 1 to N. AI fixes one file at a time without changing behaviour (same signatures, comments and feature headers kept). Each fix is checked again with the Stratos rules, and a fix whose braces no longer pair up is rejected. You get old against new side by side for every file, what changed and what was not fixed, **Copy** and download per file, **Export fixed files (.zip)** in `force-app` layout, and **Deploy to org**.
   - **Deploy to org** (also used for other fixes): pick the org, and Stratos shows *These components will be deployed to this org* with the username, whether it is production, and the component list. Nothing is deployed until you press *Deploy N component(s) to {username}*. Sandboxes can skip tests; production always runs local tests. It is a real deployment (not check-only) and Salesforce rolls everything back if anything fails. It runs on the server and you get a notification when it is done; the result is saved in History.
   - **PMD ruleset**: tick built-in categories (the default is *Stratos recommended*), and/or upload your own PMD 7 ruleset XML.
   - **Code**:
     - Upload `.cls`, `.trigger`, `.page`, `.component`, `.js` or `.html` files, or a `.zip` of `force-app`.
     - Or pick an org: Stratos reads unmanaged Apex classes and triggers, and optionally Visualforce and LWC JavaScript, into a temporary folder that is deleted after the scan. Drop a **package.xml** to scan only its members; members not found in the org are listed as notes.
   - **Results**:
     - A quality gate: it fails on priority 1-2 findings.
     - Findings by priority and category, top rules (with *Explain with AI*), the files needing most attention, and a filterable findings table.
     - **Word report** and CSV downloads.
   - The recommended ruleset raises governor-limit (SOQL/DML in loops), hard-coded ID, CRUD/sharing and injection rules so they fail the gate.
5. **Effort estimation** (was *Story sizing*)
   - **Input**: upload Word, Excel, PDF, CSV or text, or paste stories. Use one story per row (a Title/Summary column; Description and Acceptance criteria columns are used if present), or start each story with an ID like `US-101` or with "As a …".
   - **How points are worked out**: each story starts at 1 point. Drivers found in the text add weight: integration +3, data migration +3, custom UI +2, Apex +2, complex rules +2, mobile +2, document generation +2, automation +1.5, security +1, reporting +1, notifications +1, data model +1, packages +1, open questions +2. Six or more acceptance criteria, or a long description, add scope. The total is rounded to Fibonacci (1, 2, 3, 5, 8, 13, 21). Configuration-only stories are capped at 3, and 13+ suggests splitting.
   - **Per story**: confidence, type, drivers, what the estimate **includes** and **excludes**, and a one-line justification.
   - **Adjusting**: change points from the dropdown and **Save changes**. Set team velocity to forecast sprints.
   - **AI second opinion**: sends a compact JSON summary of up to 25 stories to Cursor and shows the AI's suggestion next to yours.
   - Export as **Word** (summary, estimates table, per-story details) or **CSV**.
6. **Org health scan**: pick an org and run. It makes about 16-20 read-only API calls and takes a few seconds. You get a score ring, scores by area (code quality, automation, security, users and licenses, limits and storage, operations) and findings with recommendations and *Ask AI*. Download the Word report.
   - **Impact analysis**: drop, paste or hand over (from the XML generator) a package.xml and pick an org. A broken package.xml is fixed first and the fixes are listed. Two independent searches run and their results are merged: Salesforce's dependency API (`MetadataComponentDependency`) and a full text search of the org's Apex classes and triggers, Visualforce, LWC, Aura, email templates, flows, layouts, Lightning pages, objects (fields, formulas, validation rules, list views), workflow, permission sets and profiles, custom metadata, reports and dashboards. Each reference shows the line and snippet, its area and impact level (logic is high; UI, access and data model are medium; the rest low), and the feature header above it, for example `/* SF-323 Account Switch */`. Fields count as *exact* when the object is named too, otherwise *possible*. With AI on, it names the features at risk, why, and what to retest. The Coverage card lists what could not be read: hidden managed code, and names built at run time (dynamic SOQL, `Type.forName`), cannot be found by any tool.
   - **XML generator**: three ways in. *Type a list* accepts `Type: A, B` lines, a `Type:` heading followed by names, rows copied from a grid, source paths (`force-app/.../classes/X.cls`, `objects/Account/fields/Tier__c.field-meta.xml`) and bare names (`Account.Tier__c`, `Invoice__c`, `X.cls`). *Copado link* reads user stories (Lightning or Classic links, ids or names like `US-0012345`) and promotions from the selected org; deletions go into a separate destructiveChanges.xml. *Paste or fix XML* checks a package.xml strictly and says either **All good** (returned unchanged) or **Your package.xml had issues. Stratos fixed them** with each problem and fix listed. Copy, download as .txt or .xml, or **Open in Impact analysis**.
   - **Localization** (Code & health): download the Excel template (a *Localization* sheet and a *Guide* sheet), fill one row for each label, upload it, choose the language and create the file. Each row has **Metadata Type**, **API Name**, **Label Type**, **Label** (the default-language text), **Localized Text** and optionally a **Full Key**, which is used as it is instead of the first three (the key is `Type.API Name.Label Type`). The template holds three dummy test rows (a field label and a custom label translated into Spanish, and a whole key with no translation, to try Cursor); they are used like any other row, so delete them before a real run. Rows whose Notes start with *Example* are skipped. The `.stf` file has the same header as a file exported from Translation Workbench, with `Language code` set to the language you chose, `Type: Source` and one `KEY<tab>LABEL` line for each translated row; tabs, line breaks and carriage returns in text are written as `\t`, `\n` and `\r`. A row with no Localized Text is left out, or, if you tick the option and signed in with Cursor, translated by Cursor (only those labels are sent, through your own account) and marked in a review Excel that has the same columns, so you can fix it and upload it again. Stratos does not check keys against an org: copy exact keys from a Source file exported from Translation Workbench. In Salesforce, add the language under *Translation Language Settings*, then use *Translation Workbench > Import*.
   - **Know your org**: pick an org. It reads the edition, instance and locale, the clouds and features in use (from licenses, packages, users and data), user, permission set and package licenses with expiry dates, installed packages, every limit Salesforce reports (`/limits`), data and file storage used and free, the largest objects by records, and metadata counts with the room left where Salesforce sets an allowance (custom objects and fields per object by edition, 15,000 custom labels, 6,000,000 Apex characters, 250 MB of static resources, 100 scheduled Apex jobs, 100 Experience Cloud sites and more). Cautions are raised at 75% (orange) and 90% (red), for coverage under 75%, retired Process Builder and workflow rules, expiring licenses and users who have not logged in for 90 days. The headroom rating is the average over everything measured: green from 80%, orange from 60%, red below. Allowances not reported by the API are the published defaults for the edition, and are labelled that way.
   - **Working in the background**: Code review, Know your org, Impact analysis, Deployment gate, Test cases, Feature validation, AI fixes and Deploy to org run on the server. Open any other page and come back: the same page shows the job still running, or its result. The top bar shows **n running** with each job's step and progress, and **Activity** lists running and recent jobs (with search). Long requests that wait on a page (comparing orgs, validating or deploying a readiness check, org health, effort estimation) also show in the tray while they run, but their own page looks idle if you leave and return, so stay on it until they finish.
   - **Code review file view**: click a class or file (in *Classes and files with issues*, in the findings table or in the fixed files) to open it on its own page. The code is shown with every broken line highlighted by priority, the rule message under the line, and a searchable list of the issues on the right with next and previous. **Back to results** returns to where you were. The code of files with findings is kept with each review (reviews made before this version did not keep it).
   - **Needs your attention**: results open with a banner that lists what is wrong first (failed gate, at-risk limits, high-impact references, failed tests or components) with a button that jumps to it. Rows with problems are tinted red (broken) or amber (check this) in tables. Every list has a search box.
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
   - **Readable answers**: replies are formatted as Markdown. Titles are bold, comparisons come as tables, steps as numbered lists, code in blocks with a Copy button. Long tables scroll sideways instead of squeezing.
   - **Interactive**: the assistant streams its answer, then offers 2 or 3 clickable next steps (and often a short question back). **Try again** re-asks the last question, **Copy** copies the answer, and **Quick questions** on the empty screen start a chat in one click. Tools that need clean JSON (story sizing, test cases) use a plain mode without these formatting rules.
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
11. **Test Case Generator** (*Quality > Overview*, then its tile)
    - **Connect Jira** once: Jira Cloud uses your email and an API token, Server or Data Center a personal access token. The token is tested, encrypted (AES-256-GCM) and saved in your own workspace only.
    - Enter a story number (or paste a story), optionally pick an org so Cursor sees the real custom object names, choose how many cases and a focus.
    - Cursor writes positive, negative, boundary and security cases with persona, preconditions, steps and expected result. Download the **Excel** workbook (Test cases sheet with empty Status and Notes columns, plus a Story sheet), Word, PDF or CSV, or click **Validate in an org**.
12. **Validate feature** (*Quality > Overview*, then its tile)
    - Pick the org, optionally a username to run as, and upload the test cases (the Test cases Excel works as is, or any sheet with ID, Title, Steps and Expected result columns), or choose test cases written by Stratos.
    - Steps: read the cases, connect as the user (profile, role, permission sets), Cursor plans read-only checks per case, Stratos runs them, Cursor judges every case, then Cursor writes recommendations.
    - Checks: object and field exist, object and field access for that user, record types, active flows, triggers, validation rules and Apex classes, custom permissions, and SELECT queries (limit 20).
    - The dashboard shows totals, passed, failed and cases that need a manual run, what is missing with how to fix it, the evidence per check and AI recommendations. Export as Excel, Word, PDF, image or CSV.
    - Stratos reads the org and never changes it. It does not click through the UI yet, so cases that can only be proven in the UI are marked as needing a manual run. UI end-to-end testing is on the roadmap.
13. **Activity** (*Insights*): your own timeline of sign-ins, runs, jobs, Cursor requests (model, tokens and the start of the question) and every change you made, grouped by day. Stored in `logs/activity.log` in your workspace.
14. **Roadmap** (*Insights*): planned work as a road, with no dates. At the end of the road, **More ideas welcome** opens a form. It shows who is sending it (name and email from the sign-in), a category (High Value, Good to Have, Nice to Have, Exploratory Idea, with its meaning shown underneath) and a box for the idea. Ideas from everyone are appended to `data/system/ideas.jsonl` (one JSON object per line: time, user, email, category, text) so the owner can read them, and each one is also noted in the sender's Activity.
15. **Connections**: status of the Salesforce CLI, the Cursor plan, AI sign-in, Java and PMD. Orgs are managed only on *Connected orgs*. **When something is missing on this computer**, its card says what Stratos found (for example *PMD was not found on this computer, so code scans cannot run*), which features need it, the steps and the commands for this operating system (with a copy button), and a download link. Press **Connect** to look again once it is installed; the card then turns green, or says *Still not found*. Install the tool, then restart Stratos so it sees the new `PATH`. Until then the *PMD code scan* page shows *PMD is not connected on this computer* with a link to Connections, its tile on *Best practices* shows *Needs setup*, and the Dashboard shows the setup banner. The same checks run for every person on their own computer, so a copy of Stratos sent to a colleague tells them what they still need. *PMD code analyzer* means Stratos found its own PMD 7 copy (from Salesforce Code Analyzer or `HUB_PMD_HOME`) and Java on the machine that runs Stratos. It is not read from Cursor. Results are cached and re-checked in the background, so the page opens instantly. **Integrations**: Jira shows whether you connected it on the Test cases page. GitHub is coming soon, and **Connect** only opens the service's login in a new browser tab. **SharePoint folders** are described next.
    - **SharePoint folders**: connect as many folders as you need, each with a purpose: *Readiness documents* (Excel, CSV, Word, PDF), *Story sizing* (Excel, CSV, Word, PDF), *PMD rulesets* (XML), *Reports* (Stratos copies each finished Word report to `Stratos/<org>/<kind>`), *Suggestions* (every idea shared with **Share an idea or feedback** is added as a row in `Stratos Suggestions.xlsx`: the first idea creates the sheet with a column for each value (Date, Name, Email, Category, Suggestion, Page), later ideas only add rows and never repeat the header, a new kind of value adds a column, and if the file is open in Excel the idea waits and is added with the next one) or *Other files*. A folder is given as a **SharePoint link** (the address from the browser bar, which Stratos turns into the matching folder on this computer using what the OneDrive app records about each synced library), a **path**, or with **Browse**, which lists only the folders OneDrive keeps on this computer. **Check** shows what Stratos found before you connect. Each connected folder lists its files as *Ready*, *Syncing* or *Skipped* with the reason. A file is *ready* only when it has a supported type, is not empty or temporary (`~$…`) and has not changed for 15 seconds. Sharing links that start with `/:f:/` hide the folder path and are refused with an explanation. The OneDrive app does the uploading and downloading, so no Microsoft sign-in is needed. Each person syncs the library once on their own computer, and hosted servers cannot use this. The panel stays hidden until you click the **SharePoint** card, and your connected folders are saved per person, so they are still there after you sign out and in. **Org readiness** reads from them: the **SharePoint** button next to *Upload new document* lists every connected folder alphabetically; pick one and Stratos shows *Fetching prerequisites…*, reads the newest ready file in that folder, turns it into the readiness document in use (the bar then names the SharePoint folder instead of *built-in*) and sends a notification when it is loaded. Choosing an unchanged file again reuses the version already loaded. Using Story sizing and PMD folder files comes next, once the real files exist.
16. **Connected orgs** (left menu): Stratos only offers orgs you *connect*, a subset of your CLI logins. Status shows *Connected*, *Session expired* or *Not found in CLI*.
17. **Plan & usage** (left menu): the Cursor plan (Enterprise gets a gold card), activities, API calls, AI tokens, **effort saved by activity**, a heat map and the activity log. The "without Stratos" times behind effort saved are not hard-coded guesses: after a Cursor sign-in, Stratos asks Cursor once (a few tokens, kept in `system/effort-model.json`) how long a developer really takes for each kind of work by hand: minutes per item, set-up and write-up time, and how much faster they get on a long list. The Usage page says which model answered and when, and **Ask Cursor again** refreshes it. Only answers that make sense are kept; until Cursor has answered (or for email guests, who have no Cursor), built-in values are used and the page says so. One piece of work is always capped at a working day.
18. **Reports**: filter by kind. Each row has **Export** (Word, PDF, image, CSV, plus Excel for test cases and validations) next to Delete.
19. **Logs** (*Workspace > Logs*, replaces the Error log): one list of everything Stratos did. Every run appears with its result, together with the errors and warnings that did not make a report (failed requests, server errors, browser errors). Filter by **All, Passed, Failed or Warnings** (each with a count), by type, by time (24 hours, 7 or 30 days) and by text. Click a run to open its report, or an error for its details. **Export CSV** saves what the filters show; **Clear errors** removes only the logged errors and warnings and keeps your runs. Errors are kept in `data/logs/errors.json` (newest 500, secrets scrubbed).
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
                                              ├─ lib/pdf.js   reads text-based PDFs (headings, lists, tables), no dependencies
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
| POST | `/api/compare/orgs`, `/api/compare/package`, `/api/compare/files`, `/api/compare/steps`, `/api/documents/parse` | compare and documents; `/api/compare/steps` takes `{ org, fileName, content(base64) }` (Excel, Word or PDF of manual post-deployment steps) and returns a run that separates verified, not found, partly verified and manual steps |
| POST | `/api/auth/fix/install-sdk` | installs the bundled Cursor SDK from the sign-in popup (local only) |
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
| GET | `/api/auth/checks/:id` | public. Prerequisite check for the sign-in popup (`node`, `storage`, `sdk`, `cursor`, `sfcli`, `java`, `pmd`); answers `{ id, ok, level, detail, fix?, tookMs }` where `level` is `ok`, `warn` (recommended) or `fail` |
| GET / POST / DELETE | `/api/auth/session`, `/api/auth/login`, `/api/auth/login/:id`, `/api/auth/logout`, `/api/auth/admin` | public. Admin takes `{ password? }`. Every other `/api` route answers 401 `{ code: 'auth' }` without a sign-in |
| POST | `/api/gate` | `{ target, source:'zip'\|'org', zip?{name,content}, sourceOrg?, manifest?{name,content}, tests?, threshold? }` starts a deployment gate job |
| POST | `/api/clouds/:id/catalogs/sharepoint` | Read the newest ready file of a connected folder (`{folderId, file?}`) and make it the readiness document in use |
| GET / POST / DELETE | `/api/sharepoint`, `/api/sharepoint/browse?path=`, `/api/sharepoint/check`, `/api/sharepoint/folders`, `/api/sharepoint/folders/:id` | SharePoint folders: status with the files in each, folder picker (synced folders only), try a link or path `{ input, purpose }`, connect `{ name?, purpose: 'readiness'\|'sizing'\|'pmd'\|'reports'\|'suggestions'\|'other', input }`, disconnect |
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
- **Integrations**: the Jira token is encrypted with AES-256-GCM and saved in your own workspace (`data/`, never in the project files), only used to read issues and never sent to the browser. Hosted servers accept only `https` Jira addresses on public hosts unless listed in `STRATOS_JIRA_HOSTS`. GitHub only opens the provider's login page. SharePoint uses no login: Stratos reads and writes the folders OneDrive syncs to this computer. The folder picker refuses any folder outside those synced folders, and a hosted server turns SharePoint folders off.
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
| *PDF could not be read* | Stratos reads text-based PDFs. A scanned PDF (pictures of pages) has no text to read and a password-protected one cannot be opened: export it again from the source as a PDF with real text, or upload the Word or Excel version |
| Port in use | PowerShell: `$env:PORT=4400; npm start` |
| Slow file operations | The project is in OneDrive; exclude `client/node_modules` and `node_modules` from sync |

## 9. Roadmap
See `PROGRESS.md`.
