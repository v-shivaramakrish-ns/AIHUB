import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api } from '../lib.js';
import { Icon, IconTile, Overlay, Button } from '../ui.jsx';

const counts = {};

/** Top-bar pill showing the active cloud; opens the picker. */
export function CloudPill() {
  const { cloudInfo, registry, setPickerOpen } = useApp();
  if (!registry) return null;
  if (!cloudInfo) {
    return (
      <button className="cloud-pill unset" data-tour="cloud" onClick={() => setPickerOpen(true)} title="Choose the Salesforce cloud you work on">
        <span className="hue-tile"><Icon name="layers" size={14} /></span>Select a cloud<Icon name="chevDown" size={14} />
      </button>
    );
  }
  return (
    <button className={`cloud-pill hue-${cloudInfo.hue || 'blue'}`} data-tour="cloud" onClick={() => setPickerOpen(true)} title="Switch cloud">
      <IconTile icon={cloudInfo.icon || 'cloud'} hue={cloudInfo.hue} size={24} iconSize={14} />
      {cloudInfo.name}
      <Icon name="chevDown" size={14} />
    </button>
  );
}

export default function CloudPicker() {
  const { registry, cloud, setCloud, pickerOpen, setPickerOpen, toast } = useApp();
  const [stats, setStats] = useState(counts);

  useEffect(() => {
    if (!pickerOpen || !registry) return;
    const esc = (e) => e.key === 'Escape' && setPickerOpen(false);
    document.addEventListener('keydown', esc);
    registry.clouds.filter((c) => c.status === 'active' && c.readiness && !counts[c.id]).forEach((c) => {
      api.get(`/api/clouds/${c.id}/catalog`).then((cat) => {
        counts[c.id] = { items: cat.items.length, sections: cat.sections.length, automated: cat.items.filter((i) => i.validation === 'automated').length, fixable: cat.items.filter((i) => i.fixable).length };
        setStats({ ...counts });
      }).catch(() => {});
    });
    return () => document.removeEventListener('keydown', esc);
  }, [pickerOpen, registry, setPickerOpen]);

  if (!pickerOpen || !registry) return null;
  const pick = (c) => {
    setCloud(c.id);
    setPickerOpen(false);
    toast(`Switched to ${c.name}`, 'ok');
  };
  const active = registry.clouds.filter((c) => c.status === 'active');
  const soon = registry.clouds.filter((c) => c.status !== 'active');

  return (
    <Overlay center onClose={() => setPickerOpen(false)}>
      <div className="picker-modal">
        <div className="row" style={{ marginBottom: 6 }}>
          <IconTile icon="layers" hue="blue" size={40} />
          <div className="grow">
            <h2>Choose your cloud</h2>
            <p className="muted small">The dashboard, documents and tools adapt to the cloud you pick. Org readiness is available for Life Sciences Cloud. You can switch any time.</p>
          </div>
          <Button variant="ghost" icon="x" onClick={() => setPickerOpen(false)} />
        </div>
        <div className="cloud-grid mt">
          {active.map((c) => {
            const s = stats[c.id];
            return (
              <button key={c.id} className={`cloud-card hue-${c.hue} ${c.id === cloud ? 'on' : ''}`} onClick={() => pick(c)}>
                {c.id === cloud && <span className="tick"><Icon name="check" size={14} stroke={3} /></span>}
                <IconTile icon={c.icon} hue={c.hue} size={46} />
                <div><h3>{c.name}</h3><div className="small" style={{ color: 'var(--hue)', fontWeight: 600 }}>{c.tagline}</div></div>
                <p>{c.description}</p>
                <div className="meta">
                  {c.readiness ? (
                    <>
                      <span className={`pill hue-${c.hue}`}><Icon name="shield" size={13} />{s ? `Org readiness · ${s.items} checks` : 'Loading…'}</span>
                      {s && s.fixable > 0 && <span className="pill hue-green"><Icon name="wrench" size={13} />{s.fixable} auto-fix</span>}
                    </>
                  ) : (
                    <>
                      <span className={`pill hue-${c.hue}`}><Icon name="compare" size={13} />Compare & scans</span>
                      {c.focus && <span className="pill"><Icon name="target" size={13} />{c.focus.length} focus areas</span>}
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
        <div className="nav-label" style={{ padding: '22px 2px 10px' }}>Coming soon</div>
        <div className="cloud-grid">
          {soon.map((c) => (
            <button key={c.id} className={`cloud-card hue-${c.hue}`} disabled>
              <div className="row"><IconTile icon={c.icon} hue={c.hue} size={36} /><div className="grow"><h3>{c.name}</h3><div className="small muted">{c.tagline}</div></div></div>
            </button>
          ))}
        </div>
      </div>
    </Overlay>
  );
}
