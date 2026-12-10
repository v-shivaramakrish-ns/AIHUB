# Admin Console

The Admin Console is a chat inside Stratos that changes Stratos itself. Open it from the profile menu. You describe the change in plain words, a Cursor agent makes it, and you decide whether it goes live.

## Where it runs

- Only on the computer where Stratos runs. A hosted server never offers it, and the profile menu item is hidden there.
- **For now every signed-in person can open it**, because the users sheet is not connected yet and nobody can be marked Admin. It is never offered on a hosted server. Publishing still needs the person's own Git access to the repository, so someone with read-only access can try changes but cannot publish them.
- To limit it to admins again, start Stratos with `STRATOS_ADMIN_GATE=1`. Then only people whose **Profile is Admin** in the users sheet can open it. Everyone who signs in is added as Developer; to make someone an Admin, change their Profile cell to `Admin` in the sheet by hand. The menu item is hidden for everyone else, and the server refuses every console request from them. See `docs/sheets-and-flows.md` for how the profile reaches Stratos.
- This is a permission, not a lock on the computer. Each person runs their own copy of Stratos, so someone who edits their own copy of the code can skip the check. What stops them from changing the shared project is that publishing needs a push to GitHub, which needs their own GitHub access.

## Working in it

- **Start screen (Stratos Lab).** Cards for building, fixing and researching. *Add a new automation tool* opens a short set of questions first: name, what it does, which menu group, whether it goes on the dashboard Launchpad, all clouds or only some, whether it needs a Salesforce org, whether it uses AI, and who may use it. The answers become the message. If a request leaves any of that open, the agent is told to ask numbered questions with suggested defaults before it changes a file, and a *Use your suggested defaults* chip appears.
- **Model.** The box under the chat has a model picker. *Settings default* uses the model from Settings. Picking another one starts a fresh agent for that request with the earlier messages repeated to it.
- **Change or Research.** Research only reads and reports.
- **Voice.** The microphone next to Send turns speech into text in the box (the same button is in the AI chat window). Press it, speak, press it again to stop. Nothing is sent until you press Send. It uses the speech recognition built into Chrome and Edge, so it needs an internet connection and a microphone the browser may use. It is hidden in browsers without it, and the Cursor built-in browser cannot do it: open Stratos in Chrome or Edge.
- **What it is doing.** While it works, the page lists each backend step as it happens: fetching the latest main, creating the branch, loading the Cursor SDK, connecting the agent, sending your message, then every file it reads or edits. If nothing new arrives for 10 seconds the line says how long it has been quiet.
- **Tokens.** The header shows tokens for this request, for the Admin Console this month, and for everything this month. Every reply also shows its model, tokens in and out, and time.
- **Room to work.** The Requests and Review panes fold away to a thin bar. *New tab* opens the console on a page of its own (`#/admin-console/full`) with the whole window.
- **History.** Requests are saved per person under the Stratos data folder and come back after a restart. On a computer, that folder is shared by every copy of Stratos (`%LOCALAPPDATA%\Stratos\users`), so a restart or an update does not lose them.

## How a change moves

1. **Request.** Each request gets its own branch, `admin/<short-title>-<id>`, and its own folder under `data/console-work/`. The branch starts from the latest `main` on GitHub, not from your local copy.
2. **Agent.** A Cursor agent edits files in that folder. It is told not to commit, push, reset or merge. Its replies stream into the chat.
3. **Review.** The changed files and the diff appear on the right. Nothing has been committed yet.
4. **Checks.** *Run checks* runs `npm run check` and the client build in that folder. Each one is recorded against the exact files it checked.
5. **Keep or publish.**
   - *Keep on this computer* commits the change to its branch. Nothing is pushed.
   - *Publish to Git* pushes the commit to `main` on GitHub. Everyone gets it the next time they update Stratos. It is allowed only when the checks passed on the same files, and only when `main` on GitHub has not moved since the request started.
   - *Discard* removes the folder and branch. Nothing is pushed.
6. **After publishing.** The request's folder and local branch are removed. The commit stays in `main`'s history. *Revert this change* creates a new request that reverts it, which you still check and publish.

## Limits to know before you use it

- **A change under `server/` or `scripts/` needs a restart.** People get it when they update Stratos, and Stratos restarts itself then. The console shows a warning when a change touches those folders.
- **Your uncommitted work is not included.** Requests start from `origin/main`. If you have unpushed edits in your own copy, they are not part of any request, and a publish does not carry them.
- **Publishing deploys to everyone.** That is why it asks for confirmation and needs passing checks.
- **The agent can run commands.** The Cursor SDK's local agent works in the request's folder. The SDK documentation available to this project does not show a per-command approval hook, so the console does not promise that each command is approved. The safeguards are the separate folder and branch, the checks before publishing, and the confirmation before publishing.
- **Not tested end to end with a live agent.** The git steps (branch, checks gate, publish to a repository, refusal when main has moved, discard) are covered by the self-test with a throw-away repository. Run one real request on a test change before you rely on it.
- **Requests are not retried.** If a publish fails (for example, the network drops), the request stays as it was and you can publish again.

## Where things live

| What | Where |
| --- | --- |
| Server logic | `server/lib/console.js` |
| Routes | `server/index.js` (`/api/console...`) |
| Page | `client/src/pages/AdminConsole.jsx`, `admin-console.css` |
| Request records (per person) | `<Stratos data folder>/users/<id>/console/requests.json` |
| Working folders | `data/console-work/<id>/` |

## Self-test

`npm run check` includes a test that makes a throw-away repository with an origin and checks that:
- publishing is refused until the checks pass on the same files,
- a later edit needs new checks,
- a publish reaches `main` on the origin and removes its folder,
- a publish is refused when `main` has moved on,
- discarding removes the folder and branch.
