// The in-app walkthrough. Each step can open a page (`route`) and highlight something on it (`target`, one selector or a
// list tried in order). A step whose target is not on screen (for example a feature this cloud does not show) is shown
// as a centred card, so the walkthrough never breaks. Keep the text short: one idea per step.

const HEAD = '.content .page-head';

export const TOUR = [
  { id: 'welcome', route: '/', mascot: 'astro', title: 'Welcome to Stratos', body: 'Stratos is where your Salesforce delivery comes together: deployment checks, test cases, code scans and org comparisons, with reports you can share. This short tour visits every area. Use the arrow keys or the buttons, and press Esc to leave at any time.' },
  { id: 'menu', route: '/', target: '[data-tour="sidebar"]', place: 'right', title: 'The menu is organised by what you want to do', body: 'Deliver, Quality, Code & health, Insights, Cloud specific and Setup. Each name says what is inside, and hovering over an item explains it. Pages you do not need yet stay out of the way.' },
  { id: 'cloud', route: '/', target: '[data-tour="cloud"]', place: 'right', title: 'Pick the cloud you work on', body: 'Cloud specific, on the left, is where you choose your cloud. Stratos adapts to it, and some tools, such as Org readiness, appear below it only for clouds that have them.' },
  { id: 'start', route: '/', target: ['[data-tour="dash-launch"]', '[data-tour="dash-head"]'], place: 'bottom', title: 'The dashboard starts with what you do most', body: 'The Launchpad opens the main workflows in one click. Once you have run something, this page also shows trends, results and anything that needs attention.' },

  { id: 'gate', route: '/gate', target: HEAD, place: 'bottom', title: 'Deployment gate', body: 'A go or no-go before a release. It validates the deployment, runs the PMD scan and your tests, and only approves when coverage reaches 90%. It keeps going if you close the page.' },
  { id: 'readiness', route: '/readiness', target: HEAD, place: 'bottom', title: 'Org readiness', body: 'Checks an org against your readiness document and fixes what can be fixed automatically. The document can come from a SharePoint folder or an upload.' },
  { id: 'compare', route: '/compare/orgs', target: HEAD, place: 'bottom', title: 'Compare', body: 'Find what differs between two orgs, a package.xml, zip files or single metadata files, down to the line.' },

  { id: 'testcases', route: '/quality/testcases', target: HEAD, place: 'bottom', title: 'Test cases', body: 'Give a Jira story key and get ready-to-run test cases as an Excel sheet.' },
  { id: 'validate', route: '/quality/validate', target: HEAD, place: 'bottom', title: 'Validate a feature', body: 'Upload test cases and Cursor checks each one against the org, then reports what passed, what failed and what to do next.' },

  { id: 'pmd', route: '/practices/pmd', target: HEAD, place: 'bottom', title: 'Code review', body: 'Finds PMD issues, naming and spacing problems and governor limit risks in Apex, Visualforce and Lightning code. It can fix them with AI, show old against new, and deploy the fix to an org.' },
  { id: 'sizing', route: '/practices/sizing', target: HEAD, place: 'bottom', title: 'Effort estimation', body: 'Estimates story points for a set of user stories and totals them, so planning starts from a number.' },
  { id: 'health', route: '/practices/health', target: HEAD, place: 'bottom', title: 'Org health', body: 'Scores an org on limits, security settings and technical debt, and shows what to fix first.' },

  { id: 'reports', route: '/history', target: HEAD, place: 'bottom', title: 'Reports', body: 'Everything you have run, kept in your own workspace. Open any report again, download it as Word, Excel or CSV, or print it to PDF.' },
  { id: 'pulse', route: '/insights', target: HEAD, place: 'bottom', title: 'Salesforce Pulse', body: 'The current release, what is coming next, maintenance windows for your orgs and the latest Salesforce news.' },
  { id: 'activity', route: '/activity', target: HEAD, place: 'bottom', title: 'Activity', body: 'A timeline of what you did and when, with the effort it saved.' },
  { id: 'roadmap', route: '/roadmap', target: HEAD, place: 'bottom', title: 'Roadmap', body: 'The road from where you are to a shipped release, and how your branches compare.' },

  { id: 'orgs', route: '/orgs', target: HEAD, place: 'bottom', title: 'Connected orgs', body: 'The orgs you can work with. They come from your Salesforce CLI logins, and Stratos never sees a password.' },
  { id: 'connections', route: '/connections', target: HEAD, place: 'bottom', title: 'Connections', body: 'Jira, SharePoint, GitHub and the tools on this computer. If something is missing, this page says exactly what to install.' },
  { id: 'usage', route: '/usage', target: HEAD, place: 'bottom', title: 'Plan & usage', body: 'Your Cursor plan, what each run cost in Salesforce API calls and how much time Stratos saved you.' },

  { id: 'search', route: '/', target: '[data-tour="search"]', place: 'bottom', title: 'Search and jump anywhere', body: 'Press Ctrl K (or Cmd K), or click here, to open a floating search over every page, org, cloud and report. It also runs actions like switching theme, and anything it cannot find can be asked of the assistant.' },
  { id: 'profile', route: '/', target: '[data-tour="profile"]', place: 'bottom-end', title: 'Your profile', body: 'Switch between light and dark, change how the app looks, manage notifications and sign out. You can replay this tour from here whenever you like, under In-App Guidance.' },
  { id: 'ai', route: '/', target: '[data-tour="ai"]', place: 'left', title: 'Ask AI and quick actions', body: 'Ask about what is on your screen: why a rule matters, how to fix a finding, what a result means. Hover over the buttons to reveal quick actions that fit the page you are on. Checks and scans never use AI; only this assistant does.' },
  { id: 'done', route: '/', mascot: 'einstein', title: 'You are all set', body: 'Start with the Launchpad, or connect an org first. Your work is saved in your own workspace and picks up where you left off.' },
];
