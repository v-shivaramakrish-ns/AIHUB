'use strict';
// Used by the setup files the Admin Console generates (Stratos-Setup.cmd and Stratos-Apply-Changes.cmd). It saves
// settings in this computer's Stratos without starting it:
//   node scripts/apply-settings.js --website https://stratos-scc.vercel.app --sheet "AI Hub\Login Users\Users.xlsx"
// --website  the page that may talk to this Stratos (also used by the Start Stratos button)
// --sheet    where OneDrive keeps the sign-in workbook on this computer, relative to the OneDrive folder
// An empty value is skipped. The Git repository is not set here: the command file does that with Git itself.
const hosting = require('../server/lib/hosting');

const args = process.argv.slice(2);
const value = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1].trim() : ''; };

(async () => {
  const body = {};
  if (value('website')) body.website = value('website');
  if (value('sheet')) body.sheetFolder = value('sheet');
  if (!Object.keys(body).length) { console.log('Nothing to apply.'); return; }
  await hosting.save(body, { verify: false });
  if (body.website) console.log(`Website saved: ${body.website}`);
  if (body.sheetFolder) console.log(`Sign-in sheet path saved: ${body.sheetFolder}`);
})().catch((e) => { console.error(`Could not save the settings: ${e.message}`); process.exit(1); });
