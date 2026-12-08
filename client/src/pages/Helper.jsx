import { useCallback, useEffect, useState } from 'react';
import { API_BASE, probeHelper } from '../lib.js';
import { Icon } from '../ui.jsx';

/**
 * Shown only when this page is hosted on its own (for example on Vercel) and the Stratos program on the visitor's computer
 * cannot be reached. It says which of the two things is wrong and gives the exact command to start it.
 */
export default function Helper({ onReady }) {
  const [state, setState] = useState({ running: false, allowed: false });
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState('');
  const origin = window.location.origin;

  const check = useCallback(async () => {
    setChecking(true);
    const r = await probeHelper();
    setState(r);
    setChecking(false);
    if (r.running && r.allowed) onReady();
  }, [onReady]);

  useEffect(() => {
    check();
    const t = setInterval(check, 4000);
    return () => clearInterval(t);
  }, [check]);

  const copy = (text, key) => {
    navigator.clipboard?.writeText(text).then(() => { setCopied(key); setTimeout(() => setCopied(''), 1500); }, () => {});
  };
  const win = `$env:STRATOS_ALLOWED_ORIGINS = "${origin}"; npm run serve`;
  const nix = `STRATOS_ALLOWED_ORIGINS=${origin} npm run serve`;
  const refused = state.running && !state.allowed;

  return (
    <div className="hp-root">
      <div className="hp-card">
        <div className="hp-top">
          <span className={`hp-dot ${refused ? 'warn' : 'bad'}`} />
          <div>
            <h1>{refused ? 'Stratos is running, but it does not allow this website' : 'Start Stratos on this computer'}</h1>
            <p>
              {refused
                ? 'Stratos is answering on this computer, but it was started without this website\u2019s address. Stop it (Ctrl+C in its terminal) and start it again with the command below.'
                : 'This website works with the Stratos program on your own computer, because that is where Cursor, the Salesforce CLI and your orgs are. It is not running yet.'}
            </p>
          </div>
        </div>

        <ol className="hp-steps">
          <li>
            <b>Once only:</b> install Node.js 18 or newer and get the Stratos folder from the person who shared this website with you. In that folder run <code>npm install</code>.
          </li>
          <li>
            <b>Every time:</b> open a terminal in the Stratos folder and run the command for your computer.
            <div className="hp-cmd"><span>Windows (PowerShell)</span><code>{win}</code><button type="button" onClick={() => copy(win, 'w')}>{copied === 'w' ? 'Copied' : 'Copy'}</button></div>
            <div className="hp-cmd"><span>Mac or Linux</span><code>{nix}</code><button type="button" onClick={() => copy(nix, 'n')}>{copied === 'n' ? 'Copied' : 'Copy'}</button></div>
          </li>
          <li>
            Leave that terminal open while you use this website. If your browser asks to let this website reach other apps on this device, choose <b>Allow</b>.
          </li>
        </ol>

        <div className="hp-foot">
          <span className="hp-status"><Icon name="refresh" size={14} />{checking ? 'Checking…' : `Looking for Stratos at ${API_BASE}`}</span>
          <button type="button" className="btn primary" onClick={check} disabled={checking}>Check again</button>
        </div>
      </div>
    </div>
  );
}
