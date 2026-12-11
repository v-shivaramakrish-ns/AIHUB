import { useApp } from '../store.jsx';
import { navigate } from '../lib.js';
import { Button, Icon } from '../ui.jsx';
import Pal from './Pal.jsx';

/** Big friendly "connect an org" panel with a Salesforce character. The button opens the Connected orgs page. */
export default function NeedOrg({ what }) {
  return (
    <div className="need-org">
      <div className="need-art" aria-hidden="true">
        <Pal name="astro" size={230} />
        <span className="need-glow" />
      </div>
      <div className="need-copy">
        <div className="need-kicker"><Icon name="cloud" size={14} />Salesforce org needed</div>
        <h2>Connect an org to get started</h2>
        <p>{what ? `${what} works on a Salesforce org.` : 'This feature works on a Salesforce org.'} Connect one once and every tool can use it. Stratos opens the Salesforce login in your browser, you click Allow, and you are done.</p>
        <div className="row wrap" style={{ gap: 10, marginTop: 6 }}>
          <Button variant="primary" icon="link" onClick={() => navigate('/orgs')}>Connect an org</Button>
        </div>
        <ul className="need-steps">
          <li><span>1</span>Pick Sandbox or Production</li>
          <li><span>2</span>Log in with Salesforce in your browser</li>
          <li><span>3</span>Come back here, the org is connected</li>
        </ul>
      </div>
    </div>
  );
}

/** Shows the page only when an org is connected; otherwise the connect-an-org panel takes its place. */
export function OrgRequired({ what, children }) {
  const { connectedOrgs, orgsLoaded } = useApp();
  if (!orgsLoaded) return <div className="loading-block"><span className="spin" /> <span className="pulse">Loading…</span></div>;
  if (!connectedOrgs.length) return <NeedOrg what={what} />;
  return children;
}
