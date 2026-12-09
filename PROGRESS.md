# Progress log

Running log of what is built, what was verified and what comes next. Read this first when resuming work.

## Status: v0.8.0 (2026-12-07)

### Profiles: the users sheet decides who is an Admin (2026-12-09)
- Everyone who signs in is added to the Logins sheet as **Developer**. An owner changes a Profile cell to `Admin` by hand, and that person (and only that person) sees the Admin Console after signing in again.
- Sign-in now waits up to 8 seconds for the login flow, which must answer `{ "profile": "..." }` (a Response step). New profile logic is in `server/lib/flows.js` (`recordLogin`, `profileFrom`, a 24-hour memory in `data/system/roles.json`); the session carries `profile` (`server/lib/auth.js`); `/api/health` says `adminConsole` only for Admins and `profile` for everyone.
- Every `/api/console` route is guarded on the server (`consoleLib.assertAdmin`), not just hidden in the menu. The password sign-in does not count as Admin.
- Self-test with a faked flow covers the sheet answer, Developer default, sheet unreachable, flow without a Response step, and demotion. **The flow itself must be changed to look up the row and answer** (see `docs/sheets-and-flows.md`); until then nobody is an Admin.

### Admin Console (2026-12-09)
- **Profile menu > Admin Console** (local only) opens a chat with a Cursor agent that changes this project. Each request gets its own branch and folder under `data/console-work/`, starts from the latest `origin/main`, and is reviewed with its diff.
- **Checks** run `npm run check` and the client build in that folder, and each result is tied to the exact files it checked. **Publish to Vercel** pushes that commit to `main` only when those checks passed and `main` has not moved on; **Keep on this computer** commits to the branch only; **Discard** removes the folder and branch; **Revert** prepares a new request that undoes a published change.
- Server: `server/lib/console.js`, routes `/api/console...` in `server/index.js`, and `/api/health` now says `adminConsole`. Page: `client/src/pages/AdminConsole.jsx`, `admin-console.css`.
- Self-test: a throw-away repository checks the publish gate, publish to origin `main`, refusal when `main` moved, and discard.
- Not tested end to end with a live agent. Vercel updates only the web page; server changes reach people when they pull. See `docs/admin-console.md`.

### Suggestions folder and sheet (2026-12-09)
- **SharePoint, Add a folder** has a new purpose, *Suggestions*. Every idea shared in Stratos (`POST /api/feedback`) is added to `Stratos Suggestions.xlsx` in each connected Suggestions folder (`lib/sharepoint.js` `mirrorSuggestion`, `lib/xlsx.js` `createSheet` / `appendRecords`). The first idea creates the sheet with one column per value; later ideas only append rows, never a second header, and a new value adds a column. Only the first sheet is rewritten, written to a temp file then renamed. If the file is open in Excel the idea is queued (up to 200) and added with the next idea. The folder row shows how many were added and how many are waiting.
- Test: `scripts/selftest.js` *Suggestions sheet: columns and header once, then only rows*, plus an end-to-end run through the API.

### Post-deployment steps check, sign-in rework, home page revamp (2026-12-08)
- **Compare, Post-deployment check** now starts with *Manual steps (Excel, Word or PDF)* (`engine/pdsteps.js`, `POST /api/compare/steps`, `components/StepsResults.jsx`). Each step is read from the file, the components it names (fields, objects, flows, Apex, permission sets, and so on) are looked up in the org, and the result is `verified`, `failed`, `partial`, `manual` or `error`. Names that were only guessed and not found become *manual*, never a false failure; data loads, approvals and steps without a name are listed for a person to verify, with the reason. The report (Word, Excel, PDF, CSV) keeps verified, not found and needs-manual apart. The old package.xml check is still there as *Deployed components*.
- **Sign-in popup**: a linear path with an animated tick per step, plain wording (the Cursor SDK is a library inside Stratos), a note that reports and settings are saved on this computer under `data/`, an *Install it for me* action for the SDK, a *Start Stratos* action (`stratos://start`, set up once with `npm run setup` or `Setup Stratos.cmd`), browser Allow prompt handling, readable errors, and an animated loading screen after *Sign in with Cursor*.
- **Home page** rebuilt (`Landing.jsx`, `landing.css`): violet, orange and pink; word reel, tilting product window, scroll-scrubbed statement, pinned capability story, AI section, and no results shown, only what Stratos can do.
- **Left menu** restored to the full-height flush panel.
- **Sign-in popup** is a compact two-column window with no scrollbar: summary and the one main button on the left, the checks (or the steps to fix one check) on the right. Cursor sign-in opens as a small centred window that closes itself and refocuses the Stratos tab when it is done. Salesforce mascots (Einstein, Codey, Appy, Astro) appear on the home page and in the app; the home page lists only a few highlights, not the whole menu.
- The `stratos://` launcher registry entry is only written when someone runs `npm run setup`.

### AI-themed home page and floating workspace (2026-12-08)
- **Home page** (`pages/Landing.jsx`, `landing.css`, `components/AiVisuals.jsx`): scroll-driven. A pinned product tour swaps the on-screen mock-up (gate, readiness, test cases, compare, PMD, health) as you scroll; large words slide sideways; section headings rise word by word; cards jump in; the *How it works* line fills with scroll; a progress bar runs across the top; the hero fades and drifts. A dark *Stratos AI* section shows an assistant answering and the AI tools orbiting the AI core. Narrow screens replace the pinned tour with a card grid. The three number cards stay, now right-aligned with a count-up; the hero wording chips were removed and the Cloudy mascot was replaced by the AI core.
- **AI logos**: `client/public/brands/<id>.png|svg` (agentforce, einstein, claude, chatgpt, cursor, gemini); a letter tile shows until the file exists.
- **Floating workspace** (`components/workspace.css`, `CommandPalette.jsx`, `ActionDock.jsx`): floating rounded menu that folds into an icon rail, floating glass top bar, search palette on Ctrl/Cmd K or `/` (pages, actions, orgs, clouds, reports, or ask the AI), quick-action dock whose actions follow the page, springy popups, lifted cards on hover, and a cross-fade when the theme changes (View Transitions API, skipped for *Reduce motion*).
- Tour has a new *Search* step; its last steps now cover the dock.

### Prerequisite validation, guided tour, task-based menu, dashboard revamp (2026-12-08)
- **Sign-in popup runs a full prerequisite check** (`components/SignInModal.jsx`, `signin.css`, `server/lib/precheck.js`). *Validate* runs every step in turn: Node.js 18+, storage folder, Cursor SDK, Cursor connection, Salesforce CLI (required), Java 11+ and PMD (recommended, warn only). Hosted mode adds *Stratos on this computer* and *website access*. A failed step opens a *What to do* panel (numbered steps, copyable commands, link) and its own *Run again*; checks that passed are not repeated. *Sign in with Cursor* unlocks only when all required steps pass.
- **`GET /api/auth/checks/:id`** now answers `{ id, ok, level: 'ok'|'warn'|'fail', detail, fix?: { steps[], commands[], url, urlLabel }, tookMs }` for `node, storage, sdk, cursor, sfcli, java, pmd`. Never throws; unknown ids are `fail`.
- **Guided tour** (`components/Tour.jsx`, `tourSteps.js`, `tour.css`): 20 steps that move across pages and spotlight real elements. Starts on first sign-in; the per-user preference `tourSeen` (saved on the server) stops it from returning. Replay from the profile menu, *In-App Guidance*, below Theme. Keys: arrows/Enter, Esc to leave.
- **Menu grouped by task** (Dashboard, Deliver, Quality, Code & health, Insights, Setup) with a hint on each item and an animated selection pill. Page headers use the menu group as eyebrow and the menu label as title. No version numbers are shown in the app.
- **Dashboard**: Launchpad of workflows, a four-step *Get started* card for new users, KPIs, run activity, needs-attention, tabbed details; org-specific panels appear only after an org is chosen.
- **PMD**: rule names and file paths wrap instead of being cut off (`.wrap-all`, `.hbar.stack`); the same fix is applied across other pages.
- **Plan & usage**: new *Time saved* KPI, *Where your Salesforce API calls go*, an empty state that hides empty charts until there is activity.
- **Motion**: `motion` library (`components/Motion.jsx`): page fades, gliding menu pill, animated popup; honours the *Reduce motion* preference.
- **Characters**: `Mascot` shows `client/public/characters/<name>.png` (`astro`, `einstein`) when present and falls back to Cloudy, the original mascot. Official Salesforce art must be supplied by the team (see the README in that folder).

### Public home page and sign-in popup (2026-12-08)
- **Home page replaces the login and "start Stratos" screens** (`pages/Landing.jsx`, `components/Brand.jsx`, `components/SignInModal.jsx`, `main.jsx`, `styles.css` `.ld-*` and `.su-*`). Anyone who is not signed in sees a Salesforce-themed website: animated sky hero with a cloud mascot, features, how it works, what is included, closing call to action. *Sign in* is at the top right. `Login.jsx` and `Helper.jsx` are deleted.
- **Sign-in popup with a prerequisite path**: Stratos on this computer (hosted page only, rechecks itself every 4 s and offers a copy-start-command button), Cursor connection, Salesforce CLI (recommended, not blocking). Each step has its own *Run again*. When the required steps pass, the black *Sign in with Cursor* button turns on.
- **`GET /api/auth/checks/:id`** (`server/lib/precheck.js`, public): runs `cursor` or `sfcli` and answers `{ id, ok, detail, tookMs }`; never throws. `auth.reachCursor({ force })` skips its 10-minute cache. Covered by a self-test.
- Not yet deployed to Vercel; local Stratos serves it from `client/dist`.

### Added in v0.8.0: look and feel
- **Black circle fixed**: the login page root class `.lg` also matched `avatar lg` in the profile menu, so the menu showed a full-screen dark layer. The login root is now `lg-root`.
- **Midnight Indigo palette** (replaces the brown). Chosen from current SaaS dashboard practice: a deep navy sidebar, a cool light canvas, white cards, one indigo accent (`#4f46e5`, `#8b93ff` in dark) and fixed green, amber and red for status only. Indigo is the default accent, and an earlier saved "blue" choice maps to it.
- **Home redesign**: a navy and indigo hero with three actions (gate, Jira test cases, Ask AI) and four live stat tiles, the org focus bar, a featured Deployment gate band with an animated four-step path and the last gate result, and a feature explorer with category tabs and a search box. Org readiness shows when the selected cloud has it.
- **Roadmap**: the shipped chips and "You are here" row are gone.
- **Connections**: titles wrap instead of being cut off, the Internet access and Salesforce orgs cards are removed (orgs live only on Connected orgs), the Integrations header no longer overlaps, and the PMD card says what was found.
- **Sidebar**: the menu is now Workspace (*Dashboard*, *Reports*, *Logs*), Quality (*Overview*), Best practices (*Overview*), Insights and Settings. Test Case Generator and Validate feature open from the Quality overview (`pages/Quality.jsx`); PMD code scan, Story sizing and Org health open from the Best practices overview. Org readiness, Compare and the Deployment gate no longer have menu items and open from *Launchpad* on the Dashboard. The top bar shows the parent as a link (for example *Quality > Test Case Generator*). **Documents** was removed (page, menu item, registry entry); the `/api/documents/parse` route stays because Compare uses it.
- **Dashboard** (`pages/Dashboard.jsx`, replaces Home): an insight page instead of a launcher. The hero buttons (gate, Test Case Generator, Ask AI) are gone. It has an org filter and a 7, 30 or 90 day period; five KPIs with a trend line and a change against the previous period; run activity (stacked columns) and outcomes (donut); a quality trend line chart (health, readiness, validation, gate coverage); the latest deployment gate with a strip of the last twelve; needs attention; time saved and AI tokens; a Salesforce release reminder; an orgs-at-a-glance table; recent activity; and *Launchpad* links. Charts are plain CSS and SVG in `components/Charts.jsx`, so there is still no chart dependency. `runOutcome` in `lib.js` decides passed, failed or needs a look for every run kind, and the Dashboard and Logs share it. Fixes an old bug where the Home gate card read `approved` from a summary that did not carry it.
- **Logs** (`pages/Logs.jsx`, replaces the Error log): every run plus every error and warning in one list, with chips for **All, Passed, Failed and Warnings** (with counts), a type filter, a time filter and a text search, click-through to the report or the error details, CSV export of the filtered view, and *Clear errors* (keeps runs). `/errors` still opens it.
- **Missing tools are explained** (`fixFor` in `server/lib/connections.js`): the Salesforce CLI, Java, PMD and the Cursor SDK each return the problem in plain words, the features that need it, the steps and commands for this operating system, and a download link. Connections shows this on the card with copy buttons and a **Connect** button that looks again and says *Still not found* if it is not there. The Dashboard shows a setup banner, the PMD page shows *PMD is not connected on this computer* with a link, and the PMD tile on Best practices shows *Needs setup*. PMD scan errors from the server now also point to Connections. New self-test: *a missing tool says what is wrong, what needs it and how to install it*. Checked by hiding Java, the CLI and PMD from a test run, which reported all three with the right steps.
- **SharePoint folders** (`server/lib/sharepoint.js`, `components/SharePointFolders.jsx`): the single reports folder became any number of folders, each with a purpose (readiness documents, PMD rulesets, reports, other). A folder is added by SharePoint link, path or a **Browse** picker. A link becomes a local folder by matching it against the libraries the OneDrive app reports (`HKCU\Software\SyncEngines\Providers\OneDrive`, `MountPoint` and `UrlNamespace`), and the long `?id=` address form works too. Sharing links (`/:f:/`) are refused with an explanation. **Check** previews a folder before it is connected. Each folder lists its files as ready, syncing or skipped with the reason; a file is ready when its type is supported, it is not empty or temporary and it has not changed for 15 seconds. Browse is limited to the synced folders. The earlier single folder shows as a reports folder. Reports are copied to every reports folder. Connections shows *n of m folders ready*. Verified against this computer's real OneDrive (the `AI Hub` link resolved, a missing subfolder and a sharing link gave clear messages) and by a new self-test. **Next**: use the Readiness and PMD folders as readiness document versions and PMD rulesets once the real files are uploaded, so their format is known.
- **Web page on its own host** (`vercel.json`, `client/vercel.json`, `.vercelignore`, `scripts/build-web.js`, `pages/Helper.jsx`, `lib.js`, `server/lib/auth.js`, `server/index.js`): the screens can be hosted on Vercel or any static host while Stratos, Cursor, the Salesforce CLI and PMD stay on each person's computer. The page is built with `VITE_HELPER_URL=http://127.0.0.1:4317` and calls that address; every request goes through `lib.js` (`apiUrl`, bearer token in `localStorage`, `openApiPage` for the printable report). The local Stratos answers only websites listed in `STRATOS_ALLOWED_ORIGINS` (exact addresses, none by default): CORS headers, a preflight answer that includes the private-network header Chrome asks for, cross-site posts from unlisted sites still refused. A sign-in from a listed site returns the session as a bearer token instead of a cookie, which a different address cannot keep. When Stratos cannot be reached the page shows *Start Stratos on this computer* with the exact command for this site address, and a separate message when Stratos runs but does not allow the site. `npm run deploy:web` publishes from the folder with no Git, `npm run build:web` makes `client/dist` for any other host, and `.vercelignore` keeps `data/` and the server out of the upload. Verified in a real browser against a second local server (page on one port, Stratos on another: sign-in screen, not-allowed message and not-running message), with HTTP checks of the preflight, an unlisted site, token sign-in and sign-out, and new self-tests. Not tested: an actual Vercel deployment (needs the person's account) and Chrome's local-network prompt on a real https site.
- **Refinement pass**: softer card shadows, larger radii, uppercase table headers, gradient primary buttons, calmer hover effects.

## Earlier: v0.7.0 (2026-12-05)

### Added in v0.7.0: login fix, deployment gate, Jira test cases, feature validation
- **Cursor login fix**: the cause of *Login failed or timed out* was the PwC TLS inspection. The browser trusts the company root certificate, Node did not, so the SDK's poll to `api2.cursor.sh/auth/poll` failed with `SELF_SIGNED_CERT_IN_CHAIN` three times and gave up while the browser showed success. `server/lib/netca.js` now adds the system certificates to Node at start-up (`tls.setDefaultCACertificates`, Node 22.19+) and writes them to `data/system/trusted-ca.pem` for child processes. Verification stays on. A reachability preflight runs before each login and errors are explained in plain words. The login page polls until the server answers instead of giving up.
- **Admin sign-in removed from the login screen** in v0.8.0. The API route remains only when `STRATOS_ADMIN_PASSWORD` is set.
- **Login page redesign**: split layout. The left side has an aurora background, a rotating serif headline, an animated gate preview and six feature cards. The right side is an ivory panel with the Cursor button, sign-in progress steps, and assurances. Salesforce and Cursor marks. Reduced-motion respected.
- **Home**: generic by default (hero chips, running jobs, *Start something*). A *Focus on an org* dropdown reveals the org panel (gate, validation or readiness, drift, activity, attention, recent runs). Readiness shows only for clouds with a readiness document. The org chip and Compare button left the hero. A *Cursor connected* chip was added.
- **Resumable jobs** (`server/lib/jobs.js`): per-user job files in `data/users/<id>/jobs/`, saved after every step and progress update, with attachments next to them. They continue after a page refresh. After a server restart, gates continue on their own, and Cursor jobs wait for their owner to sign in. Cancel never gets overwritten by progress. Routes `/api/jobs…`. The client hook is `useJob`, the path UI is `components/JobPath.jsx`.
- **Deployment gate** (`server/tools/gate`, `pages/Gate.jsx`): collect (zip in Metadata API or source format, or retrieve from a source org by package.xml), check-only validate, PMD (fails on P1 or P2), check-only test run, and coverage of the package's classes and triggers against a bar (90% by default, 75 to 100). It ends in *Approved for deployment* or *Not approved* with reasons. Salesforce async ids are kept so a restart resumes polling. Word, PDF, image and CSV report.
- **Jira + test cases** (`server/tools/qa`, `pages/TestCases.jsx`): Jira Cloud (email + API token) or Server/DC (PAT). The token is encrypted with `server/lib/secret.js`. Hosted SSRF guard. The story is read with its acceptance criteria (ADF converted to text). Cursor writes 3 to 40 cases as JSON. Excel export via the new `server/lib/xlsx.js` (no dependencies). The Jira tile in Connections is now live.
- **Validate feature** (`pages/ValidateFeature.jsx`): upload Excel or CSV (header detection) or reuse a Stratos run. A fixed list of read-only check types runs as the chosen user, in batches of 8 cases, up to 80 cases. Verdicts are passed, failed or needs a manual run, with missing, fix, confidence and evidence, plus AI recommendations. Dashboard and Excel, Word, PDF, image and CSV export.
- **Activity tracking**: every successful change request, Cursor request (model, tokens, start of the question), sign-in and job event goes to the person's `logs/activity.log`. A new *Activity* page shows it by day.
- **Roadmap page**: an animated road with stops and no dates. GitHub feature-branch comparison, UI end-to-end tests as a user, quick deploy after approval together with Copado automation (create the user story, promote, update, validate), then Jira write-back.
- **Ideas form**: *More ideas welcome* at the end of the Roadmap opens a popup with the sender pre-filled, a category dropdown (High Value, Good to Have, Nice to Have, Exploratory Idea, with descriptions) and a text box. `POST /api/feedback` appends to `data/system/ideas.jsonl` and logs `idea-submitted` in the sender's activity. Checked: short text and unknown categories get 400, a valid idea is saved with the name.
- **Look**: the sidebar is a dark navy panel with light text in every theme (it was brown in the first v0.8 build). The AI provider logos use `.prov-logo` (they used `.lg`, which clashed with the login page layout and made the ChatGPT and Claude tiles jump to the page corner). *Learning & events* on Pulse scrolls inside its card.
- **Tests added**: admin rules, certificate error text, token encryption, Excel round-trip and test-case reading (xlsx and CSV), source-format conversion and its refusal for objects, JSON extraction from AI replies, jobs (steps, stop on fail, privacy, attachments). The job test found a real bug, skipped steps were not saved after a stop, and it is fixed.
- **Verified**: `npm run check` passes and the client builds. After a restart the banner shows certificate trust, `npm run doctor` reports the Cursor sign-in server **reachable** (it failed before), and `/api/jobs` and `/api/activity` answer. **Not yet exercised**: a full Cursor sign-in in the browser after the fix, a gate against a real org, a real Jira, and a validation with Cursor.

### Added in v0.6.0: sign in with Cursor, sharing and hosting
- **Login page** (`client/src/pages/Login.jsx`): one button, *Continue with Cursor*, with Salesforce, Stratos and Cursor marks and an animated background. Nothing else loads until `/api/auth/session` says signed in (`client/src/main.jsx`). A 401 with `code: 'auth'` from any call returns the user to this page.
- **Identity from Cursor**: `Cursor.me()` gives first name, last name and email (email prefix is the fallback). The OS user name is no longer used anywhere. The name edit box was removed. **Sign out** is in the profile menu and on *Appearance*. It also clears `hub.*` browser storage.
- **Server auth** (`server/lib/auth.js`, `context.js`): login through the SDK with `openBrowser:false` and the URL opened by the user's browser. Sessions are random tokens in memory with an `HttpOnly`, `SameSite=Lax` cookie. Every route needs a session unless registered `{ public: true }`. Writes are rejected when the `Origin` does not match the host, and local mode only answers to localhost.
- **Two modes**: local (default, 127.0.0.1, the SDK keeps the sign-in in the user's profile so one click signs in again) and hosted (`STRATOS_HOSTED=1` or a non-local `HOST`). Hosted uses `store: null` so the key is never written to disk, keeps it in the session, and refuses everyone unless `STRATOS_ALLOWED_DOMAINS` or `STRATOS_ALLOWED_EMAILS` is set.
- **Private workspaces**: `store.js` writes to `data/users/<id>/` using an `AsyncLocalStorage` user context, so no function takes a user argument. This covers runs, settings, notifications, logs, caches, readiness documents and AI usage. The first sign-in adopts old `data/` content once. `STRATOS_DATA_DIR` moves the folder.
- **AI per person**: each chat uses the person's own key (`Agent.create({ apiKey })`), chats are keyed by user and the usage log is per user. The old `/api/ai/login` and `/api/ai/logout` were removed.
- **Hosting safety**: hosted users can only use orgs they connected, optionally limited by `STRATOS_ORGS` (guard in `sf.getConn`). Browser org login, CLI logout and local Cursor plan detection are off. Added `/healthz`, security headers, and handlers so a stray rejection cannot stop the server.
- **Packaging**: `@cursor/sdk` moved from optional to a normal dependency because sign-in needs it. `npm run doctor` now reports mode and the allow list.
- **Tests added**: names from email, hosted access rules (fail closed, domain lookalikes), sessions and cookies, private workspaces, legacy data adoption.
- **Verified**: `npm run check` passes, the client builds, and a restarted local server returns 401 for every protected route, 403 for cross-site posts and wrong hosts, and starts a real Cursor sign-in that returns a cursor.com URL. A second instance in hosted mode refused sign-in with no allow list and accepted the flow with one. **Not yet exercised**: completing a real sign-in in the browser (so `Cursor.me()` name lookup, the first-login data adoption and sign out are untested end to end), and a real hosted deployment.

### Added in v0.5.0
- **Layout**: the sidebar closes with an arrow, and the top bar has an arrow to reopen it. The left menu holds Plan & usage, Connected orgs and Error log. The top-right menu holds Appearance and Notifications, and its theme switch has icons, so Auto now displays properly. The first run shows **Select a cloud**, and Readiness appears only for clouds with `"readiness": true` (LSC).
- **Dashboard**: a "daily org check" hero with its own org select and no default. Metrics follow the selected org. Also: count-up KPIs, an effort-saved donut with a ring per activity (estimates in `reports.js` `MANUAL`), and connect prompts. The Working-on card was removed.
- **Readiness**: document bar with a version select and upload (CSV, Excel or Word matched to built-in checks, plus a template); see `server/engine/catalog.js` and `catalogBuilder.js`. Also an errors panel, a deploy panel with **Partial deploy** (`server/engine/deploy.js`, blocked with 409), and deploy runs with their own report and re-validation.
- **Reports**: every run exports Word (with a summary donut card), PDF (printable HTML), PNG image and CSV. **Show result** buttons on Readiness, Compare, PMD and Health. History has kind filters and Export next to Delete.
- **Compare**: mode cards. Org vs org takes an optional package.xml scope and a content diff (XML settings and code lines), with counts for only-in-source, only-in-target, different, identical and in-neither, plus an expandable diff per component.
- **PMD**: package.xml scoping for From-org mode. The name filter was removed. Added a priority donut.
- **Pulse**: an org dropdown showing risk, version state, Trust status, incidents, next maintenance and trial. Added an icon timeline with the live release highlighted. Org queries run in parallel with timeouts, and stale cache is served while refreshing.
- **Connections**: faster (CLI version read from the install folder, in-process org list, cache plus background refresh, warm-up at start). Integrations are limited to Jira, SharePoint and GitHub, whose Connect buttons open the login in a new tab and store nothing in the project.
- **Error log**: `data/logs/errors.json` (server errors, failed writes and browser errors), with a page, details view, CSV export and clear.
- **AI**: round launcher and a provider picker (Cursor active; ChatGPT and Claude coming soon).
- **Look**: richer dark palette, animated gradient borders on tiles, entrance animations, a royal gold Enterprise plan card, and a slow or offline network banner.

### Added after v0.5.0 (2026-12-05)
- **Zip compare**: `compareZips` in `server/engine/compare.js`. Two zips are matched by normalised path and diffed per file (XML settings, code lines, binary size). Results page is `ZipResults`. Upload limit raised to 120 MB.
- **Metadata zip**: `GET /api/runs/:id/retrieve.zip?side=source|target|both` (`retrieveZip`). Retrieves live with the Metadata API and a generated package.xml, from the run rows. Button in `ReportActions`. Tested live on `lsctrail` (72 files).
- **Toasts** have a close cross. **Sidebar arrow** is a plain icon. **Connections** shows connected, needs attention and not connected tiles with a status badge and colour per card, and the node map was removed.
- **Effort saved** uses measured run time plus review time per activity (`MANUAL` in `reports.js`).
- **Writing rule**: UI text uses full stops and never semicolons. Catalog step lists keep `;` as a data separator only.

### Verified (v0.5.0)
- `npm run check`: all tests pass, including the registry, donut PNG, Word with card, HTML/PDF, catalog upload and line diff tests.
- The client builds. After restart, `/api/connections` answers in 73 ms (16 ms cached), `/api/insights` in 32 ms (cached), and the report.docx, report.html, card, catalogs, errors and usage endpoints return 200. deploy-plan returns 400 for non-readiness runs.
- Not yet exercised against a live org in this session: Deploy, Partial deploy and the content compare retrieve. Try them on a sandbox first.

### Added in v0.4.0
- **Brand**: renamed to **Stratos · Salesforce command center**, with a new gradient "S" logo and favicon (`Logo` in `ui.jsx`, `client/public/favicon.svg`).
- **Multi-cloud**:
  - Sales Cloud (24 items) and Service Cloud (20 items) catalogs are now active alongside LSC.
  - A cloud picker gallery opens from the Home card or the top-bar pill.
  - The Home *Cloud spotlight* changes with the chosen cloud.
  - `metadataSetting` now supports dotted `expect` keys.
- **Plug-in tools** (`server/tools/<id>/index.js`, auto-loaded) have three parts: `register({route}, ctx)`, `report(run, docx)` and an optional `csv(run)`.
- **Word reports**: a dependency-free `.docx` writer (`lib/docx.js` plus `writeZip` in `lib/zip.js`). `/api/runs/:id/report.docx` works for every run kind (readiness, the compare types, pmd, sizing, health), and `/api/runs/:id/export.csv` provides CSV.
- **PMD code scan** (`tools/pmd`):
  - Uses the PMD 7.11 bundled with Salesforce Code Analyzer and local Java 11.
  - Takes uploaded files or a zip, or pulls Apex, triggers, Visualforce and LWC JS from an org.
  - Accepts built-in categories and/or an uploaded ruleset.
  - The *Stratos recommended* ruleset raises SOQL/DML-in-loop, hard-coded IDs, CRUD/sharing (P2) and injection/XSS (P1).
  - Quality gate, results UI, Word report.
- **Story sizing kit** (`tools/sizing`):
  - Story extraction from docx, xlsx, csv, text or pasted input.
  - A transparent weighted driver model mapped to Fibonacci points, with confidence, type, includes/excludes and justification.
  - Editable points, velocity and sprint forecast.
  - *AI second opinion* through the Cursor SDK sends a compact JSON summary of up to 25 stories.
  - Word and CSV export.
- **Org health scan** (`tools/health`): 19 read-only checks in 6 areas (coverage, class coverage, API versions, hard-coded IDs, `without sharing`, Apex size limit, triggers per object, Workflow Rules, Process Builders, record-triggered flows, Security Health Check, Modify All Data, idle users, admins, storage, API usage, failed async jobs, scheduled jobs owned by inactive users). Severity-weighted score, Word report.
- **Best practices hub** (`/practices`): role filter (Developer, Architect, Manager, Director), coming-soon tiles and recent runs.
- **Salesforce Pulse** (`/insights`, `lib/insights.js`):
  - Release timeline from org API versions, with release-notes links (`release = api*2+128`).
  - Trust instance status and maintenance.
  - RSS feeds from `insights/sources.json`, plus curated events and learning (`insights/events.json`).
  - 3-hour cache in `data/cache`.
- **AI assistant** (`lib/ai.js`, `AiAssistant.jsx`):
  - Uses `@cursor/sdk` (optional dependency) with `tools: []` in an empty workspace and browser sign-in (`Cursor.auth.login`).
  - Streams NDJSON responses.
  - Skills come from `ai/skills/*.md`, and page context is opt-in.
  - Token usage is logged in `data/ai-usage.json` and shown per reply and in *Plan & usage*.
  - The model can be chosen (default `composer-2.5`).
- **Connections** page (it replaces Integrations; `lib/connections.js`): Salesforce CLI version, connected vs CLI orgs, Cursor plan, AI sign-in, Java, PMD and Trust/feeds reachability, coming-soon integrations. `npm run doctor` gives the same report in the terminal.
- **UI polish**:
  - Light theme has stronger borders (#d9dde5 / #c3c9d4), darker muted text and bolder headings.
  - Left-to-right sidebar gradients in Light, Dark and Dim.
  - New nav groups: Workspace, Best practices, Insights, Settings.
  - *Test* is renamed **Validate connection**.
  - Friendly *Can't reach the Stratos server* message with one automatic retry for reads, which fixes the raw "Failed to fetch".
- **README**: rewritten with an extensibility guide (cloud, tool plug-in, AI skill, Pulse source, check type, fix type).

### Verified (v0.4.0)
- `npm run check`: all self-tests pass, including the new release naming, docx round-trip, story sizing and report builder tests.
- The UI builds cleanly (Vite 8).
- Live against the running server:
  - **PMD**: a sample class gives 8 findings in about 3 s; the gate fails on 6 P2 findings; the Word report downloads.
  - **Sizing**: 3 stories size as 2 / 8 / 3 points with sensible notes; edit, Word and CSV work.
  - **Org health** on `lsctrail`: 19 checks, 16 API calls, 2.2 s, score 76%. Real findings: 0% coverage (tests never run), 2 classes with hard-coded IDs, Health Check 70%, 6 of 7 users idle.
  - **Connections**: 6 of 7 connected (the AI needs a one-time browser sign-in).
  - **Pulse**: lsctrail is on API 68, Winter '27; Trust IND138 is on *Winter '27 Patch 12.11*; all 5 feeds load (10 items each); 7 learning posts.
- **Not verified**: an AI chat round-trip, which needs the user to complete *Sign in with Cursor* in the browser.

### Known issues / notes
- The connected org `shiva.rama.krishnan.ns@lscdemo.com` is no longer in the CLI ("org cannot be found"). Re-login or disconnect it.
- The Trust *preview* endpoint returned no upcoming maintenances for IND138; the instance link opens the full Trust calendar.
- Future release dates are typical windows (Feb / Jun / Oct) and are labelled as such.

### Done (up to v0.3.0)
- **Server** (zero dependencies): HTTP + static hosting, JSON API, file-based run history and activity log.
- **Salesforce connector**: auth through the installed CLI's `@salesforce/core` (AuthInfo/Connection, auto refresh, single-flight refresh). REST, Tooling and Metadata SOAP (`readMetadata`, `listMetadata`, `updateMetadata`).
  - Note: on CLI 2.159 the `accessToken` returned by `sf org display --json` is not a usable bearer token. Do not go back to that approach.
- **LSC catalog** (`clouds/lsc/catalog.json`): 36 items across 8 sections from *Pre_Requisites_Life_Sciences_cloud_org.pdf*. 14 automated, 11 partial, 11 manual. Dependency graph drives the Blocked status.
- **Check engine**: 14 data-driven check types, input templating, heuristic vs automated distinction, readiness scoring.
- **Fixes**: assign permission sets to the connected user, and enable Settings via Metadata API (Surveys, Chatter, Translation Workbench).
- **Compare**: org vs org (listMetadata inventory incl. folder types, managed filter), package.xml vs org, file vs file (identity-keyed XML flattening).
- **Parsers**: .docx, .xlsx, package.xml, any metadata XML, text/markdown. Includes a built-in zip reader.
- **Documentation check**: keyword-phrase mapping of a document to catalog items, plus a list of unmatched headings.
- **UI** (React 19 + Vite 8, 20 npm packages): Home wizard (cloud > job), readiness two-pane selector with detail drawer, results dashboard (score ring, stats, ready/blocking/manual panels, section bars, expandable checks, fix modal), compare (3 tabs), documents, connected orgs (login, test), runs & reports, integrations (coming soon). HTML/CSV/PDF export.
- **Docs**: README (setup, architecture, extension guide, API, security, troubleshooting).

### Verified
- `npm run check`: offline self-tests pass (catalog integrity, templating, XML, document matching).
- Live read-only validation of all 36 items against org `lsctrail` (Enterprise Edition, API 68.0): finished in about 7 s with sensible results (score 16%: no lsc4ce package, OWD not private, territories off, etc.).

### Known limitations / assumptions to confirm on a real LSC org
- Heuristic object names to confirm: `InventoryCount`, `AccountPlan`, `CarePlan`, `ProviderAffiliationProduct`, `LifeSciMetadataCategory`, `LifeSciMetadataRecord`. They are matched by API name **or** label, so label differences are tolerated.
- `Health Cloud Starter` permission set API name assumed `HealthCloudStarter` (label match also works).
- Admin Console (mobile) settings are stored in package records; checks are manual until object names are confirmed in an org with `lsc4ce` installed.
- Org vs org compares component names and audit dates, not file contents (content diff needs `retrieve`).
- PDF upload not supported (convert to .docx).
- `useStored` selection keys are per cloud but only re-read on page load.

## Next steps (proposed order)
1. Sign in to Cursor from *Ask AI* and verify a chat round-trip and the sizing *AI second opinion*.
2. Coming-soon best-practice tools: naming conventions, access & permission audit, release readiness checklist.
3. Run against a real LSC org with `lsc4ce` installed and replace heuristics with exact checks.
4. More fixes: OWD changes, Territory2 enablement, profile cloning, Lightning app via metadata deploy.
5. Content-level org diff (retrieve + XML diff) and a Deploy module (check-only first).
6. Jira / Azure DevOps: push failed checks and story sizes to backlog items.
7. More clouds: Health Cloud, Financial Services, Experience Cloud catalogs.

## Change log
- 2026-12-05: v0.7.0. Cursor login fixed on company networks (system certificates), new login page, generic Home with an org focus dropdown, resumable server-side jobs, Deployment gate, Jira test cases with Excel, Validate feature, Activity page and Roadmap. Details are under *Added in v0.7.0*.
- 2026-12-05: v0.6.0. Sign in with Cursor as the first page, names from Cursor, sign out, private per-person workspaces, local and hosted modes, org guard and allow list for hosting. Details are under *Added in v0.6.0*.
- 2026-12-04: v0.5.0. Readiness document versions, deploy with partial deploy, multi-format exports and Show result, org content compare, error log, daily org dashboard, Pulse org risk, faster Connections and Pulse, and new look and animations. Details are under *Added in v0.5.0*.
- 2026-12-04: v0.4.0 "Stratos". Multi-cloud picker; PMD, story sizing and org health tools with Word reports; Salesforce Pulse; Cursor AI assistant; Connections; brand and theme refresh. Details are under *Added in v0.4.0*.
- 2026-12-04: v0.3.0 personalisation, notifications, usage charts.
  - Editable display name (profile menu pencil or *Appearance*), saved in `data/settings.json`; avatar initials re-centred.
  - Themes Light / Dark / Dim / Auto with refreshed palettes, 6 accent colours, density, text size, reduce motion (`preferences` in settings).
  - Colour-coded Home dashboard: time-of-day greeting, status chips, KPI tiles with sparklines, *Needs attention* panel.
  - Notification bell plus *Settings > Notifications* (in-app, desktop via browser, sound). `server/lib/store.js` creates a notification for every saved run, fix and document parse (`data/notifications.json`).
  - Plan & usage: Cursor plan auto-detected (`server/lib/cursor.js`, `node:sqlite` read-only, plan keys only), range selector, daily bar chart, breakdown by activity, 6-month heat map. The org limits card was removed; today's API requests now show in the org **Test** result instead (the `/limits` route was dropped).
  - Collapsible sidebar (close button or logo; logo in the top bar restores it).
- 2026-12-04: v0.2.0 UI revamp.
  - New design system: Inter (bundled via `@fontsource-variable/inter`), neutral palette, single accent, elevation shadows, Light / Dark / System themes.
  - Profile menu (top right) replaces the org and cloud chips: theme, last activity, shortcuts.
  - Simplified navigation and Home (4 primary actions, cloud dropdown, recent activity, getting-started checklist). Sidebar footer removed; connected-org count shown in green next to *Connected orgs*.
  - Hub-level connected orgs (`data/settings.json`): Connect / Disconnect (optional CLI logout). Seeded with `lsc` and `lsctrail` only; the other 33 CLI logins are untouched.
  - Plan & usage page: per-activity Salesforce API calls (tracked per connection), 0 AI tokens, org `/limits`, Cursor plan selector and dashboard link.
- 2026-12-04: v0.1.0 initial build.

- **Readiness from SharePoint**: `POST /api/clouds/:id/catalogs/sharepoint` reads the newest ready file in a connected folder (`sharepoint.readFile`), builds a catalog version tagged with `sharepoint {folder, file, modifiedAt}` (reused when unchanged), makes it active and notifies. The Org readiness bar has a SharePoint dropdown (alphabetical, `/api/sharepoint?scan=0` for speed) with a *Fetching prerequisites* state. Also: *Story sizing* folder purpose, the SharePoint card on Connections opens the folder panel on click, Dashboard *Where to start* is now *Launchpad*, KPI sparklines and the *Not right? Change* button are gone.
