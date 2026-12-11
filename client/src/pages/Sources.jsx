import { useMemo, useState } from 'react';
import { Icon, IconTile, SearchBox, Tabs, matches } from '../ui.jsx';

// Where the knowledge in each feature comes from. Every entry says who wrote it (`kind`), what Stratos takes from it
// and, when there is a public page for it, a link. Keep this honest: if Stratos wrote a rule itself, say so.
const KINDS = {
  sf: { label: 'Salesforce', tip: 'Published by Salesforce, or read from Salesforce itself' },
  oss: { label: 'Open source', tip: 'Written by an open source project and used as it is' },
  own: { label: 'Written by Stratos', tip: 'Written for Stratos from general good practice. Not a copy of anyone\'s standard' },
  you: { label: 'Your documents', tip: 'Comes from files and settings that you provide' },
  ai: { label: 'AI assistant', tip: 'Produced by the Cursor AI assistant, so read it before you rely on it' },
  ext: { label: 'Other website', tip: 'Published by another company' },
};

const L = {
  pmdApex: 'https://pmd.github.io/pmd/pmd_rules_apex.html',
  pmdSecurity: 'https://pmd.github.io/pmd/pmd_rules_apex_security.html',
  pmdPerf: 'https://pmd.github.io/pmd/pmd_rules_apex_performance.html',
  pmdDesign: 'https://pmd.github.io/pmd/pmd_rules_apex_design.html',
  pmdVf: 'https://pmd.github.io/pmd/pmd_rules_visualforce.html',
  pmdRulesets: 'https://pmd.github.io/pmd/pmd_userdocs_making_rulesets.html',
  pmdReleases: 'https://github.com/pmd/pmd/releases',
  govLimits: 'https://developer.salesforce.com/docs/atlas.en-us.apexcode.meta/apexcode/apex_gov_limits.htm',
  limitsSheet: 'https://developer.salesforce.com/docs/atlas.en-us.salesforce_app_limits_cheatsheet.meta/salesforce_app_limits_cheatsheet/salesforce_app_limits_platform_apexgov.htm',
  secureCoding: 'https://developer.salesforce.com/docs/atlas.en-us.secure_coding_guide.meta/secure_coding_guide/',
  apexBest: 'https://developer.salesforce.com/docs/atlas.en-us.apexcode.meta/apexcode/apex_code_best_practices.htm',
  triggerBest: 'https://developer.salesforce.com/docs/atlas.en-us.apexcode.meta/apexcode/apex_triggers_bestpract.htm',
  metaApi: 'https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/meta_intro.htm',
  metaDeploy: 'https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/meta_deploy.htm',
  manifest: 'https://developer.salesforce.com/docs/atlas.en-us.api_meta.meta/api_meta/manifest_samples.htm',
  toolingApi: 'https://developer.salesforce.com/docs/atlas.api_tooling.meta/api_tooling/intro_api_tooling.htm',
  restLimits: 'https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_limits.htm',
  cli: 'https://developer.salesforce.com/tools/salesforcecli',
  codeAnalyzer: 'https://github.com/forcedotcom/code-analyzer',
  status: 'https://status.salesforce.com',
  releaseNotes: 'https://help.salesforce.com/s/articleView?id=release-notes.salesforce_release_notes.htm',
  healthCheck: 'https://help.salesforce.com/s/articleView?id=sf.security_health_check.htm',
  jiraApi: 'https://developer.atlassian.com/cloud/jira/platform/rest/v3/intro/',
  estimation: 'https://www.atlassian.com/agile/project-management/estimation',
  cursorDocs: 'https://cursor.com/docs',
};

const FEATURES = [
  {
    id: 'gate', group: 'Deliver', icon: 'rocket', hue: 'blue', title: 'Deployment gate',
    what: 'A release is checked before it is approved.',
    uses: [
      { kind: 'sf', name: 'Metadata API validate-only deployment', note: 'Salesforce itself decides whether the package would deploy, and runs the Apex tests. Stratos reports its answer.', url: L.metaDeploy },
      { kind: 'oss', name: 'PMD and the Stratos rules', note: 'The same code review as the Code review page. See that entry.' },
      { kind: 'own', name: 'Gate verdict', note: 'The pass or fail logic (what blocks a release and what only warns) was written by Stratos.' },
    ],
  },
  {
    id: 'readiness', group: 'Deliver', icon: 'shield', hue: 'green', title: 'Org readiness',
    what: 'An org is checked against your readiness document.',
    uses: [
      { kind: 'you', name: 'Your readiness document', note: 'Every requirement comes from the document you upload or pick from SharePoint. Stratos does not add its own.' },
      { kind: 'sf', name: 'Your org, read through Salesforce APIs', note: 'Settings, metadata and permissions are read with the Metadata and Tooling APIs.', url: L.metaApi },
      { kind: 'own', name: 'Matching of document lines to checks', note: 'How a sentence in the document is turned into a check is Stratos logic and can be wrong. Unmatched lines are shown as manual.' },
    ],
  },
  {
    id: 'compare', group: 'Deliver', icon: 'compare', hue: 'violet', title: 'Compare',
    what: 'Two orgs, packages, zips or files are compared.',
    uses: [
      { kind: 'sf', name: 'Metadata API retrieve', note: 'The components of each side are retrieved from Salesforce in the same format that deployments use.', url: L.metaApi },
      { kind: 'own', name: 'Comparison engine', note: 'Matching components, ignoring noise such as order and whitespace, and listing the differences, is Stratos code.' },
    ],
  },
  {
    id: 'testcases', group: 'Quality', icon: 'flask', hue: 'teal', title: 'Test cases',
    what: 'A Jira story becomes ready-to-run test cases.',
    uses: [
      { kind: 'ext', name: 'Jira Cloud REST API', note: 'The story, its description and acceptance criteria are read from your Jira.', url: L.jiraApi },
      { kind: 'ai', name: 'Cursor AI assistant', note: 'The test cases are written by the AI from that story, so review them.', url: L.cursorDocs },
    ],
  },
  {
    id: 'validate', group: 'Quality', icon: 'checkCircle', hue: 'green', title: 'Validate a feature',
    what: 'Test cases are checked against what exists in an org.',
    uses: [
      { kind: 'you', name: 'Your test cases', note: 'From the Test cases page or a file you provide.' },
      { kind: 'sf', name: 'Your org, read through Salesforce APIs', note: 'Fields, objects, flows and permissions named in the test cases are looked up in the org.', url: L.toolingApi },
      { kind: 'own', name: 'Matching logic', note: 'How a test step is tied to a component is written by Stratos.' },
    ],
  },
  {
    id: 'review', group: 'Code & health', icon: 'code', hue: 'violet', title: 'Code review',
    what: 'Apex and Visualforce are reviewed for security, limits and good practice.',
    uses: [
      { kind: 'oss', name: 'PMD rules', note: 'Rules written and maintained by the PMD project. Stratos runs them and shows the result; it does not change them. Security, performance, error-prone, best-practice, design and code-style categories are used.', url: L.pmdApex },
      { kind: 'oss', name: 'PMD security rules', note: 'SOQL injection, cross-site scripting, sharing and CRUD checks, which run as priority 1 and 2.', url: L.pmdSecurity },
      { kind: 'oss', name: 'PMD performance and design rules', note: 'Operations in loops, complexity and method size.', url: L.pmdPerf },
      { kind: 'own', name: 'Stratos recommended ruleset', note: 'Which PMD rules are on, and at what priority, is a choice made by Stratos from the PMD categories above. It is used when you do not bring your own ruleset.', url: L.pmdRulesets },
      { kind: 'you', name: 'Your ruleset', note: 'If you upload a PMD ruleset or pick one from SharePoint, only your rules run.', url: L.pmdRulesets },
      { kind: 'own', name: 'Stratos rules', note: 'Governor limits (queries, DML, callouts and emails in loops, unbounded queries), best practices, naming and formatting. These were written for Stratos from general Salesforce good practice and the published governor limits. They are not copied from a Salesforce checklist, so treat them as guidance.', url: L.govLimits },
      { kind: 'sf', name: 'Governor limit numbers', note: 'The numbers quoted in findings are Salesforce\'s published limits. They are written into Stratos and are not looked up live, so check the cheat sheet if Salesforce changes them.', url: L.limitsSheet },
      { kind: 'sf', name: 'Secure coding and Apex best practices', note: 'The reasoning behind many security and trigger findings.', url: L.secureCoding },
      { kind: 'you', name: 'Project standards', note: 'A standards template you add (a document, or from SharePoint) is read and applied on top.' },
      { kind: 'ai', name: 'Suggested fixes', note: 'The old and new code in a suggested fix is produced by the AI assistant. Nothing is deployed without you confirming it.', url: L.cursorDocs },
    ],
  },
  {
    id: 'impact', group: 'Code & health', icon: 'target', hue: 'amber', title: 'Impact analysis',
    what: 'Every place a component is used.',
    uses: [
      { kind: 'sf', name: 'Your org\'s code and metadata', note: 'Apex, flows, layouts and more are read live from the org and searched for each component in your package.xml.', url: L.toolingApi },
      { kind: 'own', name: 'Search and grouping', note: 'How a use is found, and how uses are grouped into features, is Stratos logic. A match is a reference by name, so dynamic references can be missed.' },
    ],
  },
  {
    id: 'xml', group: 'Code & health', icon: 'layers', hue: 'teal', title: 'XML generator',
    what: 'A package.xml is built or fixed.',
    uses: [
      { kind: 'sf', name: 'package.xml format', note: 'The structure and the metadata type names follow the Metadata API.', url: L.manifest },
      { kind: 'ext', name: 'Copado user stories', note: 'When you give Copado links or story numbers, the story\'s components are read from your org.' },
      { kind: 'own', name: 'Repair rules', note: 'Fixes such as sorting, removing duplicates and correcting type name case are Stratos code.' },
    ],
  },
  {
    id: 'localization', group: 'Code & health', icon: 'type', hue: 'violet', title: 'Localization',
    what: 'A Salesforce .stf translation file is built from your Excel.',
    uses: [
      { kind: 'sf', name: 'Translation file format', note: 'The header, the Source type, the KEY and LABEL columns and the escaping of tabs and line breaks follow the file Salesforce exports from Translation Workbench.' },
      { kind: 'you', name: 'Your Excel', note: 'The keys and the translations are exactly what you wrote. Stratos does not check a key against your org, so copy keys from a Source file exported from Translation Workbench.' },
      { kind: 'ai', name: 'Optional translation by Cursor', note: 'Only when you choose it: rows with no translation are sent to Cursor, through your own account. Each one is marked in a review sheet, because machine translations need a human check.', url: L.cursorDocs },
    ],
  },
  {
    id: 'sizing', group: 'Code & health', icon: 'ruler', hue: 'rose', title: 'Effort estimation',
    what: 'Story points are estimated for a set of user stories.',
    uses: [
      { kind: 'own', name: 'Driver model', note: 'Each factor that adds effort (objects, flows, integrations, security and so on) and its weight was chosen by Stratos. It is an opinion and not an industry standard. The reasons are shown beside every estimate.' },
      { kind: 'ext', name: 'Fibonacci story points', note: 'The scale is the common agile one.', url: L.estimation },
      { kind: 'ai', name: 'Optional AI refinement', note: 'When you ask for it, the AI adjusts an estimate and says why.', url: L.cursorDocs },
    ],
  },
  {
    id: 'health', group: 'Code & health', icon: 'activity', hue: 'green', title: 'Org health',
    what: 'An org is scored on limits, security and technical debt.',
    uses: [
      { kind: 'sf', name: 'Security Health Check score', note: 'Read from the org as Salesforce calculates it.', url: L.healthCheck },
      { kind: 'sf', name: 'Org limits', note: 'Storage and API usage come from the limits Salesforce reports for the org.', url: L.restLimits },
      { kind: 'sf', name: 'Apex code size limit', note: 'Compared with the 6 MB limit Salesforce documents.', url: L.limitsSheet },
      { kind: 'own', name: 'Checks, thresholds and score', note: 'Which checks run, the warning and failure levels, and the severity weighting that makes the percentage were chosen by Stratos.' },
    ],
  },
  {
    id: 'kyo', group: 'Code & health', icon: 'globe', hue: 'blue', title: 'Know your org',
    what: 'What an org is and how much room it has left.',
    uses: [
      { kind: 'sf', name: 'Salesforce APIs', note: 'Edition, licenses, packages, limits, storage and metadata counts are read from the org. Nothing is changed.', url: L.restLimits },
      { kind: 'sf', name: 'Published edition allowances', note: 'Allowances that Salesforce does not report through the API (for example custom objects per edition) are the published defaults, and the page labels them as such.', url: L.limitsSheet },
      { kind: 'own', name: 'Headroom rating and cautions', note: 'The percentages at which something is called tight, and the overall rating, are Stratos\'s.' },
    ],
  },
  {
    id: 'deploy', group: 'Code & health', icon: 'upload', hue: 'amber', title: 'Deploy fixes to an org',
    what: 'Accepted fixes are deployed.',
    uses: [
      { kind: 'sf', name: 'Metadata API deployment', note: 'The deployment itself, and its result, is Salesforce\'s.', url: L.metaDeploy },
      { kind: 'ai', name: 'The code being deployed', note: 'The fixed code was written by the AI and confirmed by you.', url: L.cursorDocs },
    ],
  },
  {
    id: 'pulse', group: 'Insights', icon: 'news', hue: 'rose', title: 'Salesforce Pulse',
    what: 'The current release, what is next and maintenance windows.',
    uses: [
      { kind: 'sf', name: 'Salesforce Trust status', note: 'Your org\'s instance, its release and planned maintenance, from Salesforce\'s public status service.', url: L.status },
      { kind: 'sf', name: 'Release notes', note: 'The link for each release goes to Salesforce\'s own release notes.', url: L.releaseNotes },
      { kind: 'ext', name: 'Blogs and news feeds', note: 'Salesforce Developers Blog, Salesforce Admins, Salesforce Architects, Salesforce Newsroom and Salesforce Ben. They are read as public feeds and shown with a link back to each article.', url: 'https://developer.salesforce.com/blogs' },
      { kind: 'own', name: 'Release calendar', note: 'Three releases a year (Spring, Summer, Winter), counted forward from a known API version. The dates are typical ones worked out by Stratos, so they can be a few days off. Your org\'s real release comes from the Trust status above.', url: L.releaseNotes },
    ],
  },
  {
    id: 'ai', group: 'Setup', icon: 'sparkles', hue: 'violet', title: 'AI assistant',
    what: 'The chat and everything the AI writes.',
    uses: [
      { kind: 'ai', name: 'Cursor', note: 'The model and your plan are Cursor\'s. Stratos sends it the question and only the parts of your work that it needs.', url: L.cursorDocs },
      { kind: 'sf', name: 'Salesforce CLI', note: 'Used on your computer to sign in to orgs and to run some checks.', url: L.cli },
    ],
  },
  {
    id: 'pmdtool', group: 'Setup', icon: 'download', hue: 'blue', title: 'PMD program itself',
    what: 'The engine that runs the PMD rules.',
    uses: [
      { kind: 'sf', name: 'Salesforce Code Analyzer', note: 'Stratos uses the PMD 7 copy that comes with it (the sfdx-scanner plugin) when it is installed. It needs Java on your computer.', url: L.codeAnalyzer },
      { kind: 'oss', name: 'PMD releases', note: 'Or a copy of PMD 7 you download yourself and point HUB_PMD_HOME at.', url: L.pmdReleases },
    ],
  },
];

const GROUPS = ['Deliver', 'Quality', 'Code & health', 'Insights', 'Setup'];

function Tag({ kind }) {
  const k = KINDS[kind];
  return <span className={`src-tag src-${kind}`} title={k.tip}>{k.label}</span>;
}

function Feature({ f }) {
  return (
    <section className="src-card" id={`src-${f.id}`}>
      <header className="src-head">
        <IconTile icon={f.icon} hue={f.hue} size={44} />
        <div style={{ minWidth: 0 }}>
          <div className="eyebrow">{f.group}</div>
          <h2>{f.title}</h2>
          <p className="small muted" style={{ margin: 0 }}>{f.what}</p>
        </div>
      </header>
      <ul className="src-list">
        {f.uses.map((u) => (
          <li key={u.name}>
            <div className="src-top"><Tag kind={u.kind} /><b>{u.name}</b></div>
            <p>{u.note}</p>
            {u.url && <a className="src-link" href={u.url} target="_blank" rel="noreferrer noopener"><Icon name="external" size={13} />{u.url.replace(/^https?:\/\//, '').replace(/^www\./, '').slice(0, 70)}{u.url.length > 78 ? '…' : ''}</a>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function Sources() {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');

  const shown = useMemo(() => FEATURES.filter((f) => {
    if (kind !== 'all' && !f.uses.some((u) => u.kind === kind)) return false;
    return matches(q, f.title, f.what, f.group, ...f.uses.flatMap((u) => [u.name, u.note, KINDS[u.kind].label]));
  }).map((f) => (kind === 'all' ? f : { ...f, uses: f.uses.filter((u) => u.kind === kind) })), [q, kind]);

  const tabs = [{ id: 'all', label: 'All' }, ...Object.entries(KINDS).map(([id, k]) => ({ id, label: k.label }))];

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Setup</div>
          <h1>Sources</h1>
          <p>Where the rules, limits and checks in each feature come from, so you can see what is Salesforce's, what is open source, what Stratos wrote itself and what comes from your own documents. Links open the publisher's own page.</p>
        </div>
        <SearchBox value={q} onChange={setQ} placeholder="Search a feature or a source" width={280} shown={shown.length} total={FEATURES.length} />
      </div>

      <div className="src-legend">
        {Object.entries(KINDS).map(([id, k]) => (
          <div key={id} className="src-key"><Tag kind={id} /><span>{k.tip}.</span></div>
        ))}
      </div>

      <div style={{ margin: '4px 0 var(--gap)' }}><Tabs tabs={tabs} value={kind} onChange={setKind} /></div>

      {GROUPS.map((g) => {
        const items = shown.filter((f) => f.group === g);
        if (!items.length) return null;
        return (
          <div key={g} style={{ marginBottom: 'var(--gap)' }}>
            <div className="nav-label" style={{ padding: '6px 2px 10px' }}>{g}</div>
            <div className="src-grid">{items.map((f) => <Feature key={f.id} f={f} />)}</div>
          </div>
        );
      })}
      {!shown.length && <p className="muted">Nothing matches that search.</p>}
    </>
  );
}
