# Login and suggestion sheets: read before changing anything

Stratos writes two sheets in SharePoint through Power Automate flows:

- **Logins**: one row per email and login type (S.No, Name, Email, LoginType (Cursor or Email), FirstLoginDateTime, LastLoginDateTime, Profile, Status). The same person signing in with Cursor and with email is two rows.
- **Suggestions**: one row per idea shared in Stratos (Date, Name, Email, Category, Suggestion, Page).

The flow URLs live in `server/flows.json`. Each URL is a secret: anyone who has it can add rows to the sheet.

## Profiles: who is an Admin

The **Profile** column decides what a person can do. It is the only place that says who is an Admin.

- Everyone who signs in for the first time is added as **Developer**.
- To make someone an Admin, open the Logins sheet and change their Profile cell to `Admin`. Change it back to `Developer` to remove it.
- Only Admins see the Admin Console in Stratos, and the server refuses console requests from anyone else.
- A change reaches a person the next time they **sign out and sign in again**. A person who is already signed in keeps the profile they signed in with.

### What the login flow must do

Stratos sends the flow `name`, `email` (always lower case), `loginType` (`Cursor` or `Email`), `profile` (`Developer` for a new row), `status` (`Active`), `firstLoginDateTime`, `lastLoginDateTime`, then waits up to 8 seconds for the answer. The flow must:

1. Look for a row whose Email equals the email **and** whose LoginType equals `loginType` (compare with `toLower()` on both sides).
2. If there is **no row**, add one with S.No, Name, Email, LoginType, FirstLoginDateTime and LastLoginDateTime (both set to the sent time), Profile (`Developer`) and Status (`Active`).
3. If there **is a row**, update only LastLoginDateTime. **Do not touch Name, Profile or Status.**
4. Finish with a **Response** step (status 200, header `Content-Type: application/json`) whose body is `{ "profile": "<the Profile cell of that row>" }`.

Set up the flow once, with the owner's account, and keep the Excel file on a SharePoint team site owned by at least two people. Paste the flow's HTTP URL in `server/flows.json`, then paste the sheet's address in **Admin Console > Website and Git repository > Sign-in sheet** so admins can open it. Only admins get edit access to the sheet; people who sign in need none.

While the flow answers, Stratos does not write the OneDrive copy (`server/signin-sheet.json`). That copy is only used when the flow is not set up or does not answer.

Without the Response step Stratos treats everyone as Developer and writes `login-profile-missing` to `data/logs/activity.log`.

### Cautions for profiles

- **No flow URL, no admins.** If `loginFlowUrl` is empty, or the flow gives no profile, nobody is an Admin.
- **If the sheet cannot be reached**, a person keeps the profile the sheet last gave them for up to 24 hours (kept in `data/system/roles.json` on their computer). After that they are a Developer until the flow answers again. A stranger the sheet never answered for is a Developer.
- **The email comes from the Cursor account.** An Admin row must use the email the person's Cursor account has, not their Microsoft one.
- **Anyone who can edit the sheet can make an Admin.** Keep edit access to the sheet to the owners.
- **Sign-in waits for the flow, up to 8 seconds.** A slow flow slows the sign-in; a failed flow does not block it.
- **The password sign-in (`STRATOS_ADMIN_PASSWORD`) does not make an Admin.** It has no email, so it never reaches the sheet and never sees the console.

## Caution before you change anything

- **The flow runs under its owner's Microsoft account.** Every row is written with that account's connection, from any computer. If the owner's account is disabled or the owner leaves, the sheets stop updating until someone else sets up the flow.
- **Flows are not copied or moved automatically.** If the sheet is moved, renamed or replaced, the flow can break. Open the flow, pick the file again in the Excel steps, and save. The URL stays the same.
- **A new owner must rebuild the connections.** They create their own Excel and SharePoint connections in the flow and save it. Do not assume the flow follows the file.
- **Senders need no Microsoft access.** People who sign in or send an idea only need a Cursor account and internet access to Power Automate. They cannot open the sheet, which is intended.
- **The name and email in each row come from the Cursor account**, not from Microsoft. They may not be PwC addresses.
- **The table header is made once, by hand.** A flow cannot create a headed table from nothing. Create the Excel table with the headers above before the first row arrives.
- **The HTTP trigger may need a Power Automate license or be blocked by data-loss-prevention policy.** Check with IT before relying on it.
- **Failed suggestions are not retried.** The idea is still kept in `data/system/ideas.jsonl` on the sender's computer, but it will not reach the sheet unless someone adds it by hand. Login failures are not retried either.
- **A person without a flow URL in their copy of the project writes nothing to the sheet, and is always a Developer.** Their idea is still saved in Stratos, and the thank-you screen does not say the sheet was skipped.

## Changing a URL

1. Edit `server/flows.json` and paste the new URL.
2. Commit and push to `main`.
3. Everyone gets the change when they download or pull the project again. It does not reach people automatically. A Vercel deploy does not change it either, because the server runs on each person's computer.

Before committing URLs, check whether the GitHub repository is public. If it is, anyone can read the URLs there.

## Checking it works

- Sign in to Stratos, then look for the login row.
- Share an idea, then check the Suggestions table.
- If a row is missing, check the flow's run history in Power Automate for an error, and check `data/logs/activity.log` for `login-record-failed` or `suggestion-flow-failed`.
