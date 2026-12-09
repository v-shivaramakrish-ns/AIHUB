# Login and suggestion sheets: read before changing anything

Stratos writes two sheets in SharePoint through Power Automate flows:

- **Logins**: one row per person (Name, Email, Last logged in, Profile).
- **Suggestions**: one row per idea shared in Stratos (Date, Name, Email, Category, Suggestion, Page).

The flow URLs live in `server/flows.json`. Each URL is a secret: anyone who has it can add rows to the sheet.

## Caution before you change anything

- **The flow runs under its owner's Microsoft account.** Every row is written with that account's connection, from any computer. If the owner's account is disabled or the owner leaves, the sheets stop updating until someone else sets up the flow.
- **Flows are not copied or moved automatically.** If the sheet is moved, renamed or replaced, the flow can break. Open the flow, pick the file again in the Excel steps, and save. The URL stays the same.
- **A new owner must rebuild the connections.** They create their own Excel and SharePoint connections in the flow and save it. Do not assume the flow follows the file.
- **Senders need no Microsoft access.** People who sign in or send an idea only need a Cursor account and internet access to Power Automate. They cannot open the sheet, which is intended.
- **The name and email in each row come from the Cursor account**, not from Microsoft. They may not be PwC addresses.
- **The table header is made once, by hand.** A flow cannot create a headed table from nothing. Create the Excel table with the headers above before the first row arrives.
- **The HTTP trigger may need a Power Automate license or be blocked by data-loss-prevention policy.** Check with IT before relying on it.
- **Failed suggestions are not retried.** The idea is still kept in `data/system/ideas.jsonl` on the sender's computer, but it will not reach the sheet unless someone adds it by hand. Login failures are not retried either.
- **A person without a flow URL in their copy of the project writes nothing to the sheet.** Their idea is still saved in Stratos, and the thank-you screen does not say the sheet was skipped.

## Changing a URL

1. Edit `server/flows.json` and paste the new URL.
2. Commit and push to `main`.
3. Everyone gets the change when they download or pull the project again. It does not reach people automatically. A Vercel deploy does not change it either, because the server runs on each person's computer.

Before committing URLs, check whether the GitHub repository is public. If it is, anyone can read the URLs there.

## Checking it works

- Sign in to Stratos, then look for the login row.
- Share an idea, then check the Suggestions table.
- If a row is missing, check the flow's run history in Power Automate for an error, and check `data/logs/activity.log` for `login-record-failed` or `suggestion-flow-failed`.
