import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../ui.jsx';
import { useApp } from '../store.jsx';
import './mic.css';

// Speech to text for a chat box, using the speech recognition built into Chrome and Edge. Press the microphone, speak,
// and the words appear in the box as you talk, after whatever was already typed. Press it again to stop. Nothing is
// sent until you press Send. The browser sends the audio to its own speech service, so it needs an internet connection.
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

const BLOCKED = 'The microphone is blocked. Click the lock icon in the address bar, allow the microphone, then try again.';
const ERRORS = {
  'not-allowed': BLOCKED,
  'service-not-allowed': BLOCKED,
  'audio-capture': 'No microphone was found. Plug one in or check the sound settings.',
  network: 'Speech to text needs an internet connection, and a browser that has a speech service (Chrome or Edge). In the Cursor built-in browser, open Stratos in Chrome or Edge instead.',
  'language-not-supported': 'This browser cannot recognise your language.',
};

/** `get()` returns the text in the box, `set(text)` replaces it. */
export default function MicButton({ get, set, disabled = false, small = false }) {
  const { toast } = useApp();
  const [listening, setListening] = useState(false);
  const rec = useRef(null);
  const want = useRef(false); // true while the person wants to keep dictating
  const ignore = useRef(false); // true when what was heard must be dropped (the message was sent)
  const text = useRef({ get, set });
  useEffect(() => { text.current = { get, set }; });

  const begin = useCallback(() => {
    const r = new Recognition();
    r.lang = navigator.language || 'en-US';
    r.continuous = true;
    r.interimResults = true;
    // Words are added after what is already in the box, and the same session keeps adding to its own part.
    const had = text.current.get() || '';
    const base = had && !/\s$/.test(had) ? `${had} ` : had;
    const startedAt = Date.now();
    let failed = false;
    ignore.current = false;
    r.onresult = (e) => {
      if (ignore.current) return;
      let said = '';
      for (let i = 0; i < e.results.length; i += 1) said += e.results[i][0].transcript;
      text.current.set(base + said.trimStart());
    };
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      want.current = false;
      if (e.error === 'no-speech') return; // silence: dictation just stops
      failed = true;
      toast(ERRORS[e.error] || `Speech to text stopped (${e.error}).`, 'bad');
    };
    r.onend = () => {
      // Browsers end a long session by themselves; carry on while the person has not stopped it.
      if (want.current && !failed && Date.now() - startedAt > 800) { begin(); return; }
      want.current = false;
      rec.current = null;
      setListening(false);
    };
    rec.current = r;
    try { r.start(); setListening(true); } catch { want.current = false; rec.current = null; setListening(false); }
  }, [toast]);

  const toggle = () => {
    if (rec.current) { want.current = false; rec.current.stop(); return; } // stop keeps what was heard
    want.current = true;
    begin();
  };

  // Sending (or anything that locks the box) ends dictation and drops words still on their way.
  useEffect(() => {
    if (disabled && rec.current) { want.current = false; ignore.current = true; rec.current.abort(); }
  }, [disabled]);
  useEffect(() => () => { want.current = false; ignore.current = true; if (rec.current) rec.current.abort(); }, []);

  if (!Recognition) return null;
  return (
    <button type="button" className={`mic-btn ${small ? 'sm' : ''} ${listening ? 'on' : ''}`} disabled={disabled} aria-pressed={listening}
      title={listening ? 'Listening. Press to stop' : 'Speak instead of typing'} aria-label={listening ? 'Stop listening' : 'Speak instead of typing'} onClick={toggle}>
      <Icon name={listening ? 'stop' : 'mic'} size={small ? 14 : 16} stroke={2} />
    </button>
  );
}
