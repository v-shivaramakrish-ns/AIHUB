import { fmtDate, timeAgo } from '../lib.js';
import { Button, Icon } from '../ui.jsx';

const STATE_ICON = { passed: 'check', failed: 'x', skipped: 'chevsRight', warn: 'alert' };
const STATE_TEXT = { pending: 'Waiting', running: 'Running', passed: 'Passed', failed: 'Failed', skipped: 'Not needed', warn: 'Passed with warnings' };

/**
 * Path-style progress for a server-side job: one node per step, a track that fills as steps finish and a goal flag
 * at the end. `goal` is the label of the flag ("Approved for deployment").
 */
export default function JobPath({ job, goal, onCancel, onRetry, onNew, busy }) {
  if (!job) return null;
  const steps = job.steps || [];
  const doneCount = steps.filter((s) => s.status !== 'pending' && s.status !== 'running').length;
  const running = steps.find((s) => s.status === 'running');
  const fill = steps.length ? ((doneCount + (running ? (running.progress || 0) / 100 : 0)) / steps.length) * 100 : 0;
  const outcome = job.outcome;
  const won = job.status === 'done' && outcome && outcome.tone !== 'bad' && outcome.tone !== 'warn';
  const lost = job.status === 'failed' || (job.status === 'done' && outcome && outcome.tone === 'bad');
  const live = job.status === 'running';
  const current = running || steps.find((s) => s.status === 'failed');
  const log = current && current.log ? current.log.slice(-4) : [];

  return (
    <div className={`jp ${live ? 'live' : ''} ${won ? 'won' : ''} ${lost ? 'lost' : ''}`}>
      <div className="jp-head">
        <div className="grow">
          <div className="eyebrow">{job.status === 'idle' ? 'Not started' : `${live ? 'In progress' : job.status === 'cancelled' ? 'Cancelled' : 'Finished'} · started ${timeAgo(job.createdAt)}`}</div>
          <h3>{job.title}</h3>
          {job.waiting && <div className="small jp-wait"><Icon name="clock" size={14} />{job.waiting}</div>}
        </div>
        <div className="row">
          {live && onCancel && <Button icon="stop" loading={busy === 'cancel'} onClick={onCancel}>Cancel</Button>}
          {!live && onRetry && <Button icon="refresh" loading={busy === 'retry'} onClick={onRetry}>Run again</Button>}
          {!live && onNew && <Button variant="ghost" icon="plus" onClick={onNew}>New</Button>}
        </div>
      </div>

      <div className="jp-road" style={{ '--n': steps.length + 1 }}>
        <div className="jp-track"><i style={{ width: `${Math.min(100, fill) * (steps.length / (steps.length + 1))}%` }} /></div>
        {steps.map((s, i) => (
          <div key={s.id} className={`jp-node ${s.status}`} style={{ animationDelay: `${i * 70}ms` }}>
            <div className="jp-dot">
              {s.status === 'running'
                ? <svg viewBox="0 0 36 36" className="jp-ring"><circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" className="v" style={{ strokeDashoffset: 94.2 * (1 - (s.progress || 4) / 100) }} /></svg>
                : null}
              {STATE_ICON[s.status] ? <Icon name={STATE_ICON[s.status]} size={16} stroke={2.6} /> : <span className="jp-num">{i + 1}</span>}
            </div>
            <div className="jp-label">{s.label}</div>
            <div className="jp-state">{s.status === 'running' && s.progress ? `${s.progress}%` : STATE_TEXT[s.status] || s.status}</div>
            {s.detail && <div className="jp-detail" title={s.detail}>{s.detail}</div>}
          </div>
        ))}
        <div className={`jp-node goal ${won ? 'passed' : lost ? 'failed' : 'pending'}`}>
          <div className="jp-dot"><Icon name={won ? 'award' : lost ? 'xCircle' : 'flag'} size={17} stroke={2.2} /></div>
          <div className="jp-label">{won ? (outcome.label || goal) : lost ? (outcome ? outcome.label : 'Stopped') : goal}</div>
          <div className="jp-state">{won ? 'Done' : lost ? 'Not reached' : live ? 'Ahead' : job.status === 'cancelled' ? 'Cancelled' : ''}</div>
        </div>
      </div>

      {(outcome && outcome.text && !live) || log.length ? (
        <div className="jp-foot small">
          {outcome && outcome.text && !live && <div className={`jp-outcome ${won ? 'ok' : lost ? 'bad' : 'warn'}`}><Icon name={won ? 'checkCircle' : 'info'} size={15} />{outcome.text}</div>}
          {live && log.map((l, i) => <div key={i} className="muted mono jp-log"><span className="faint">{fmtDate(l.at).split(', ').pop()}</span> {l.text}</div>)}
        </div>
      ) : null}
    </div>
  );
}
