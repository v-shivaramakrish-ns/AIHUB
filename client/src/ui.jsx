import { useEffect, useRef, useState } from 'react';
import { useApp } from './store.jsx';
import { orgLabel, useCountUp } from './lib.js';
import Pal from './components/Pal.jsx';

const P = {
  home: 'M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  compare: 'M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM13 6h3a2 2 0 0 1 2 2v7M11 18H8a2 2 0 0 1-2-2V9',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8',
  cloud: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  plug: 'M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z',
  db: 'M12 8c4.97 0 9-1.34 9-3s-4.03-3-9-3-9 1.34-9 3 4.03 3 9 3zM21 12c0 1.66-4 3-9 3s-9-1.34-9-3M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M21 12a9 9 0 0 0-15-6.7L3 8M3 3v5h5M3 12a9 9 0 0 0 15 6.7l3-2.7M21 21v-5h-5',
  arrowRight: 'M5 12h14M12 5l7 7-7 7',
  arrowLeft: 'M19 12H5M12 19l-7-7 7-7',
  chevRight: 'm9 18 6-6-6-6',
  chevDown: 'm6 9 6 6 6-6',
  chevsRight: 'm6 17 5-5-5-5M13 17l5-5-5-5',
  chevsLeft: 'm11 17-5-5 5-5M18 17l-5-5 5-5',
  x: 'M18 6 6 18M6 6l12 12',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  play: 'M6 3l14 9-14 9z',
  wrench: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
  alert: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  check: 'M20 6 9 17l-5-5',
  checkCircle: 'M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3',
  xCircle: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM15 9l-6 6M9 9l6 6',
  trash: 'M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
  sparkles: 'M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2zM5 3v4M3 5h4M19 17v4M17 19h4',
  layers: 'M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  hand: 'M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-2a2 2 0 0 0-4 0',
  lock: 'M5 11h14v11H5zM8 11V7a4 4 0 0 1 8 0v4',
  printer: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
  external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  flask: 'M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21.5h11.6a2 2 0 0 0 1.7-3L14 9V3M7 15h10',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z',
  monitor: 'M2 3h20v14H2zM8 21h8M12 17v4',
  unplug: 'M19 5l3-3M2 22l3-3M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4zM7.5 13.5 10 11M10.5 16.5 13 14M12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0z',
  gauge: 'M12 14l4-4M3.34 19a10 10 0 1 1 17.32 0',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0',
  pencil: 'M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5zM15 5l4 4',
  palette: 'M12 22a10 10 0 1 1 10-10c0 2.76-2.24 4-5 4h-1.5a1.5 1.5 0 0 0-1.06 2.56A1.5 1.5 0 0 1 13.5 21 1.5 1.5 0 0 1 12 22zM7.5 10.5h.01M10.5 7h.01M15 7.5h.01M17 11h.01',
  panelLeft: 'M3 3h18v18H3zM9 3v18M16 15l-3-3 3-3',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9z',
  activity: 'M22 12h-4l-3 9L9 3l-3 9H2',
  calendar: 'M3 4h18v18H3zM16 2v4M8 2v4M3 10h18',
  trending: 'M22 7 13.5 15.5 8.5 10.5 2 17M16 7h6v6',
  target: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  sunrise: 'M17 18a5 5 0 0 0-10 0M12 2v7M4.22 10.22l1.42 1.42M1 18h2M21 18h2M18.36 11.64l1.42-1.42M23 22H1M8 6l4-4 4 4',
  coffee: 'M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2',
  type: 'M4 7V4h16v3M9 20h6M12 4v16',
  rows: 'M3 3h18v18H3zM3 9h18M3 15h18',
  rocket: 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2zM9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5',
  headset: 'M3 14v-2a9 9 0 0 1 18 0v2M21 15a2 2 0 0 1-2 2h-1v-6h1a2 2 0 0 1 2 2zM3 15a2 2 0 0 0 2 2h1v-6H5a2 2 0 0 0-2 2zM18 17v1a3 3 0 0 1-3 3h-3',
  heart: 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z',
  bank: 'M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3',
  globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z',
  code: 'm16 18 6-6-6-6M8 6l-6 6 6 6M14.5 4l-5 16',
  ruler: 'M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0zM14.5 12.5l2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2',
  news: 'M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2M18 14h-8M15 18h-5M10 6h8v4h-8z',
  terminal: 'M4 17l6-6-6-6M12 19h8',
  cpu: 'M4 4h16v16H4zM9 9h6v6H9zM9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3',
  star: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  award: 'M12 15a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM8.21 13.89 7 23l5-3 5 3-1.21-9.12',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8',
  message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  chart: 'M18 20V10M12 20V4M6 20v-6',
  copy: 'M9 9h13v13H9zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  stop: 'M6 6h12v12H6z',
  filter: 'M22 3H2l8 9.46V19l4 2v-8.54z',
  compass: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM16.24 7.76l-2.12 6.36-6.36 2.12 2.12-6.36z',
  briefcase: 'M2 7h20v14H2zM16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16',
  image: 'M3 3h18v18H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l4 2',
  bug: 'M8 2l1.88 1.88M14.12 3.88 16 2M9 7.13v-1a3 3 0 1 1 6 0v1M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6zM12 20v-9M6.53 9C4.6 8.8 3 7.1 3 5M6 13H2M3 21c0-2.1 1.7-3.9 3.8-4M20.97 5c0 2.1-1.6 3.8-3.5 4M22 13h-4M17.2 17c2.1.1 3.8 1.9 3.8 4',
  crown: 'M2 18h20M3 7l4.5 4L12 4l4.5 7L21 7l-2 11H5z',
  wifi: 'M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  gitBranch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  route: 'M6 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 16h5.5a3.5 3.5 0 0 0 0-7H9.5a3.5 3.5 0 0 1 0-7H15',
  flag: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7',
  clipboard: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9zM9 12l2 2 4-4',
  userCheck: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM16 11l2 2 4-4',
  github: 'M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22',
};

/** Stratos brand mark: gradient tile with a flowing "S" and a spark. */
export function Logo({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" style={{ flex: 'none', display: 'block' }} aria-label="Stratos">
      <defs>
        <linearGradient id="stratos-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4f46e5" />
          <stop offset="0.55" stopColor="#2563eb" />
          <stop offset="1" stopColor="#06b6d4" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#stratos-g)" />
      <path d="M22.5 10.2c-1.2-1.5-3.2-2.2-5.6-2.2-3.4 0-5.6 1.7-5.6 4.2 0 5.6 11.4 3 11.4 8.3 0 2.5-2.4 3.9-5.8 3.9-2.6 0-4.7-.9-5.9-2.6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="24.6" cy="7.4" r="1.7" fill="#fde68a" />
    </svg>
  );
}

export function Icon({ name, size = 18, stroke = 1.8, style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', ...style }}>
      <path d={P[name] || P.info} />
    </svg>
  );
}

/** A small SharePoint mark (three overlapping circles with an S) for buttons that read from SharePoint. */
export function SharePointMark({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flex: 'none' }}>
      <circle cx="27" cy="15" r="13" fill="#036C70" />
      <circle cx="34" cy="27" r="11" fill="#1A9BA1" />
      <circle cx="26" cy="37" r="9" fill="#37C6D0" />
      <rect x="3" y="13" width="23" height="23" rx="3.5" fill="#03787C" />
      <text x="14.5" y="30.5" textAnchor="middle" fontSize="17" fontWeight="700" fill="#fff" fontFamily="Segoe UI, Arial, sans-serif">S</text>
    </svg>
  );
}

export function Button({ variant = '', size = '', icon, iconRight, loading, children, className = '', ...rest }) {
  return (
    <button className={`btn ${variant} ${size} ${!children ? 'icon' : ''} ${className}`} disabled={loading || rest.disabled} {...rest}>
      {loading ? <span className="spin" /> : icon && <Icon name={icon} size={size === 'sm' ? 14 : 16} />}
      {children}
      {iconRight && <Icon name={iconRight} size={size === 'sm' ? 14 : 16} />}
    </button>
  );
}

export const Badge = ({ tone = 'manual', children, dot }) => (
  <span className={`badge tone-${tone}`}>{dot && <i className="dot" />}{children}</span>
);

export const STATUS = {
  ready: { tone: 'ok', label: 'Ready', icon: 'checkCircle' },
  pass: { tone: 'ok', label: 'Pass', icon: 'checkCircle' },
  present: { tone: 'ok', label: 'Present', icon: 'checkCircle' },
  notReady: { tone: 'bad', label: 'Not ready', icon: 'xCircle' },
  fail: { tone: 'bad', label: 'Fail', icon: 'xCircle' },
  missing: { tone: 'bad', label: 'Missing', icon: 'xCircle' },
  blocked: { tone: 'block', label: 'Blocked', icon: 'lock' },
  review: { tone: 'warn', label: 'Needs review', icon: 'alert' },
  warn: { tone: 'warn', label: 'Review', icon: 'alert' },
  error: { tone: 'warn', label: 'Error', icon: 'alert' },
  manual: { tone: 'manual', label: 'Manual', icon: 'hand' },
  onlySource: { tone: 'info', label: 'Only in source', icon: 'arrowRight' },
  onlyTarget: { tone: 'gold', label: 'Only in target', icon: 'arrowLeft' },
  both: { tone: 'ok', label: 'In both', icon: 'check' },
  missingBoth: { tone: 'bad', label: 'In neither org', icon: 'xCircle' },
  different: { tone: 'warn', label: 'Different', icon: 'alert' },
  same: { tone: 'ok', label: 'Identical', icon: 'check' },
  onlyA: { tone: 'info', label: 'Only in A', icon: 'arrowRight' },
  onlyB: { tone: 'gold', label: 'Only in B', icon: 'arrowLeft' },
  changed: { tone: 'warn', label: 'Changed', icon: 'alert' },
};

export function StatusPill({ status }) {
  const s = STATUS[status] || { tone: 'manual', label: status };
  return <Badge tone={s.tone}><Icon name={s.icon} size={12} stroke={2.2} />{s.label}</Badge>;
}

export const StatusIcon = ({ status, size = 16 }) => {
  const s = STATUS[status] || STATUS.manual;
  return <span style={{ color: `var(--${{ ok: 'ok', bad: 'bad', block: 'block', warn: 'warn', manual: 'manual', info: 'info', gold: 'gold' }[s.tone]})` }}><Icon name={s.icon} size={size} /></span>;
};

const VALIDATION = {
  automated: { tone: 'cyan', label: 'Automated', title: 'Fully verified through Salesforce APIs' },
  partial: { tone: 'accent', label: 'Partial', title: 'Some checks are automated, some need manual confirmation' },
  manual: { tone: 'manual', label: 'Manual', title: 'Cannot be verified through the API' },
};
export const ValidationBadge = ({ level }) => {
  const v = VALIDATION[level] || VALIDATION.manual;
  return <span title={v.title}><Badge tone={v.tone}>{v.label}</Badge></span>;
};

/** Number that counts up from 0 when it appears; non-numeric values render as-is. */
export function Num({ value, suffix = '', decimals = 0 }) {
  const n = typeof value === 'number' ? value : /^-?\d+(\.\d+)?$/.test(String(value ?? '')) ? Number(value) : null;
  const v = useCountUp(n ?? 0);
  if (n == null) return <>{value}</>;
  return <span className="num">{v.toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals })}{suffix}</span>;
}

export function ScoreRing({ value = 0, size = 132, label = 'Ready', color, stroke = 8 }) {
  const r = (size - stroke - 4) / 2;
  const c = 2 * Math.PI * r;
  const [shown, setShown] = useState(0);
  useEffect(() => { const t = requestAnimationFrame(() => setShown(value)); return () => cancelAnimationFrame(t); }, [value]);
  const n = useCountUp(value);
  const tone = color || (value >= 80 ? 'var(--ok)' : value >= 50 ? 'var(--warn)' : 'var(--bad)');
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--track)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={tone} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)} style={{ transition: 'stroke-dashoffset 1s cubic-bezier(0.2, 0.7, 0.2, 1)', filter: `drop-shadow(0 0 6px color-mix(in srgb, ${tone} 35%, transparent))` }} />
      </svg>
      <div className="ring-label"><div><b style={size < 100 ? { fontSize: Math.round(size / 4.2) } : undefined}>{Math.round(n)}%</b>{label && <span>{label}</span>}</div></div>
    </div>
  );
}

/** Multi-segment donut (counts per status) with the score in the middle. Segment colours are hex without '#'. */
export function Donut({ segments = [], value, size = 150, label, stroke = 16 }) {
  const total = segments.reduce((n, s) => n + (s.value || 0), 0);
  const r = (size - stroke - 4) / 2;
  const c = 2 * Math.PI * r;
  const [on, setOn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(t); }, []);
  const n = useCountUp(value ?? 0);
  let acc = 0;
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--track)" strokeWidth={stroke} fill="none" />
        {total > 0 && segments.filter((s) => s.value).map((s) => {
          const len = (s.value / total) * c;
          const el = <circle key={s.label} cx={size / 2} cy={size / 2} r={r} stroke={s.color?.startsWith('var') ? s.color : `#${s.color}`} strokeWidth={stroke} fill="none"
            strokeDasharray={`${on ? Math.max(0, len - 2) : 0} ${c}`} strokeDashoffset={-acc} style={{ transition: 'stroke-dasharray 1s cubic-bezier(0.2, 0.7, 0.2, 1)' }} />;
          acc += len;
          return el;
        })}
      </svg>
      {value != null && <div className="ring-label"><div><b style={size < 130 ? { fontSize: Math.max(11, Math.round(size / 4.6)) } : undefined}>{Math.round(n)}%</b>{label && size >= 90 && <span>{label}</span>}</div></div>}
    </div>
  );
}

export const DonutLegend = ({ segments }) => (
  <div className="donut-legend">
    {segments.map((s) => <div key={s.label} className="it"><i style={{ background: s.color?.startsWith('var') ? s.color : `#${s.color}` }} />{s.label}<b><Num value={s.value} /></b></div>)}
  </div>
);

const GATES = {
  orgs: { pal: 'appy', icon: 'cloud', hue: 'teal', title: 'Connect a Salesforce org to get started', text: 'Stratos uses your Salesforce CLI logins. Connect an org once and every tool can use it.', label: 'Connect an org', to: '/orgs' },
  cli: { pal: 'codey', icon: 'terminal', hue: 'blue', title: 'Connect the Salesforce CLI to get started', text: 'Install or sign in to the Salesforce CLI. Logins stay in the CLI profile of the machine that runs Stratos.', label: 'Open connections', to: '/connections' },
  jira: { pal: 'appy', icon: 'grid', hue: 'blue', title: 'Connect Jira to get started', text: 'Sign in from Connections. The login opens in a new browser tab and stays in your browser.', label: 'Go to integrations', to: '/connections' },
  sharepoint: { pal: 'appy', icon: 'file', hue: 'teal', title: 'Connect a SharePoint folder to get started', text: 'Sync your SharePoint library in OneDrive, then connect its folders on Connections with a link or the folder picker.', label: 'Open connections', to: '/connections' },
  github: { pal: 'codey', icon: 'code', hue: 'violet', title: 'Connect GitHub to get started', text: 'Sign in from Connections. The login opens in a new browser tab and stays in your browser.', label: 'Go to integrations', to: '/connections' },
  ai: { pal: 'einstein', icon: 'sparkles', hue: 'rose', title: 'Sign in with Cursor to use AI', text: 'Open the AI button (bottom right) and sign in. The login opens in your browser.', label: 'Open connections', to: '/connections' },
};
/** Friendly "not connected yet" panel with a link to where the user connects. */
export function ConnectGate({ kind = 'orgs', title, text, action }) {
  const g = GATES[kind] || GATES.orgs;
  return (
    <div className={`gate-card hue-${g.hue}`}>
      <Pal name={g.pal} size={86} className="gate-pal" fallback={<IconTile icon={g.icon} hue={g.hue} size={52} />} />
      <div className="grow"><h3>{title || g.title}</h3><p>{text || g.text}</p></div>
      {action || <a className="btn primary" href={`#${g.to}`}><Icon name="arrowRight" size={16} />{g.label}</a>}
    </div>
  );
}

export function Stat({ label, value, tone, icon, onClick, active }) {
  return (
    <div className={`stat ${onClick ? 'click' : ''}`} onClick={onClick} style={active ? { borderColor: 'var(--accent)' } : undefined}>
      <div className="l">{icon && <span className={`tone-${tone}`} style={{ background: 'none', border: 0, display: 'inline-flex' }}><Icon name={icon} size={14} /></span>}{label}</div>
      <div className="v"><Num value={value} /></div>
    </div>
  );
}

export const Card = ({ title, subtitle, actions, children, className = '', style }) => (
  <div className={`card ${className}`} style={style}>
    {(title || actions) && (
      <div className="card-head">
        <div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>
        {actions && <div className="row">{actions}</div>}
      </div>
    )}
    {children}
  </div>
);

/**
 * The top card of every result: title and export buttons on one line, then the chart on the left with its verdict
 * under it, and the numbers and facts on the right. `verdict` is { tone: 'ok' | 'bad' | 'warn', icon, text }.
 */
export function ReportHero({ title, subtitle, icon, actions, facts, verdict, chart, legend, children }) {
  const solo = !chart && !verdict;
  return (
    <Card className="rh">
      <div className="rh-top">
        <div className="rh-title">
          {icon}
          <div style={{ minWidth: 0 }}><h2>{title}</h2>{subtitle && <div className="small muted">{subtitle}</div>}</div>
        </div>
        {actions && <div className="rh-actions">{actions}</div>}
      </div>
      <div className={`rh-body ${solo ? 'solo' : ''}`} hidden={solo && !legend && !children && !facts}>
        {!solo && (
          <div className="rh-chart">
            {chart}
            {verdict && <span className={`gate-verdict ${verdict.tone}`}><Icon name={verdict.icon || 'info'} size={18} />{verdict.text}</span>}
          </div>
        )}
        <div className="rh-main">
          {(legend || children) && <div className="rh-stats">{legend}{children}</div>}
          {facts}
        </div>
      </div>
    </Card>
  );
}

export const Empty = ({ icon = 'info', title, text, action, pal }) => (
  <div className="empty">{pal ? <Pal name={pal} size={110} className="empty-pal" fallback={<div className="ic"><Icon name={icon} size={24} /></div>} /> : <div className="ic"><Icon name={icon} size={24} /></div>}<h3>{title}</h3>{text && <p style={{ maxWidth: 460 }}>{text}</p>}{action}</div>
);

export const Loading = ({ text = 'Loading…' }) => <div className="loading-block"><span className="spin" /> <span className="pulse">{text}</span></div>;

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.id} className={value === t.id ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.icon && <Icon name={t.icon} size={15} />}{t.label}{t.count != null && <span className="faint">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Search field for any list: magnifier, clear button, optional "n of m" count. Pair it with `matches()` to filter. */
export function SearchBox({ value, onChange, placeholder = 'Search', width = 240, shown, total, autoFocus }) {
  return (
    <label className="searchbox" style={{ width }}>
      <Icon name="search" size={15} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} spellCheck={false} />
      {value ? <button type="button" className="sb-x" title="Clear" aria-label="Clear search" onClick={() => onChange('')}><Icon name="x" size={13} stroke={2.4} /></button> : null}
      {value && total != null ? <span className="sb-n">{shown} of {total}</span> : null}
    </label>
  );
}

/**
 * Labelled facts for a report header: a small caption over each value, so nothing is a bare "a · b · c" line.
 * Items are { label, value, mono?, copy?, title? }; ones without a value are left out.
 */
export function Facts({ items, className = '' }) {
  const { toast } = useApp();
  const list = (items || []).filter((i) => i && i.value !== undefined && i.value !== null && i.value !== '');
  if (!list.length) return null;
  const copy = (v) => { navigator.clipboard?.writeText(String(v)).then(() => toast('Copied', 'ok'), () => {}); };
  return (
    <dl className={`facts ${className}`}>
      {list.map((i) => (
        <div key={i.label} className="fact" title={i.title}>
          <dt>{i.label}</dt>
          <dd className={i.mono ? 'mono' : ''}>
            {i.copy ? <button type="button" className="fact-copy" onClick={() => copy(i.value)} title="Click to copy">{i.value}<Icon name="copy" size={12} /></button> : i.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Banner at the top of a result that puts what is wrong first. Each item is { tone: 'bad' | 'warn', text, action? }
 * with action { label, onClick }. With no items and `okText`, shows a calm green "all clear" instead.
 */
export function Attention({ items, title = 'Needs your attention', okText }) {
  const list = (items || []).filter(Boolean);
  if (!list.length) {
    return okText ? <div className="attn ok"><Icon name="checkCircle" size={20} /><div className="grow"><b>{okText}</b></div></div> : null;
  }
  const worst = list.some((i) => i.tone === 'bad') ? 'bad' : 'warn';
  return (
    <div className={`attn ${worst}`} role="alert">
      <Icon name={worst === 'bad' ? 'xCircle' : 'alert'} size={20} />
      <div className="grow">
        <b>{title} <span className="attn-n">{list.length}</span></b>
        <ul>
          {list.map((i, k) => (
            <li key={k} className={i.tone || 'warn'}>
              <span className="attn-dot" />
              <span className="grow">{i.text}</span>
              {i.action && <button type="button" className="attn-act" onClick={i.action.onClick}>{i.action.label}<Icon name="arrowRight" size={13} stroke={2.2} /></button>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** True when every word typed appears somewhere in the given fields (case-insensitive). An empty search matches all. */
export function matches(q, ...fields) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fields.map((f) => (f == null ? '' : String(f))).join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function Overlay({ onClose, center, children }) {
  return <div className={`overlay ${center ? 'center' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>{children}</div>;
}

export function Modal({ title, onClose, children, footer }) {
  return (
    <Overlay onClose={onClose} center>
      <div className="modal">
        <div className="row" style={{ marginBottom: 14 }}><h2 className="grow">{title}</h2><Button variant="ghost" icon="x" onClick={onClose} /></div>
        {children}
        {footer && <div className="row mt" style={{ justifyContent: 'flex-end' }}>{footer}</div>}
      </div>
    </Overlay>
  );
}

export function Dropzone({ onFile, onFiles, multiple, accept, file, files, title = 'Drop a file here or click to browse', hint }) {
  const ref = useRef(null);
  const [over, setOver] = useState(false);
  const pick = (list) => {
    const arr = [...(list || [])];
    if (!arr.length) return;
    if (multiple && onFiles) onFiles(arr); else onFile(arr[0]);
  };
  const has = multiple ? files && files.length : file;
  const size = multiple ? (files || []).reduce((n, f) => n + f.size, 0) : file && file.size;
  return (
    <div className={`drop ${over ? 'over' : ''} ${has ? 'has' : ''}`} onClick={() => ref.current.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}>
      <input ref={ref} type="file" accept={accept} multiple={multiple} hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      <div className="ic"><Icon name={has ? 'checkCircle' : 'upload'} size={22} /></div>
      <b>{has ? (multiple ? `${files.length} file${files.length > 1 ? 's' : ''} selected` : file.name) : title}</b>
      <span className="muted small">{has ? `${(size / 1024).toFixed(1)} KB, click to add or replace` : hint}</span>
    </div>
  );
}

/** Small coloured icon tile used on cards and lists. */
export const IconTile = ({ icon, hue = 'blue', size = 40, iconSize }) => (
  <span className={`hue-tile hue-${hue}`} style={{ width: size, height: size, borderRadius: Math.round(size / 3.6) }}><Icon name={icon} size={iconSize || Math.round(size * 0.48)} stroke={2} /></span>
);

export function OrgSelect({ value, onChange, label = 'Target org', exclude }) {
  const { connectedOrgs, orgsLoading, orgsLoaded, refreshOrgs } = useApp();
  const ok = (o) => /^connected$/i.test(o.status);
  const list = connectedOrgs.filter((o) => o.username !== exclude).sort((a, b) => ok(b) - ok(a) || orgLabel(a).localeCompare(orgLabel(b)));
  // Nothing connected at all: no empty dropdown, just a way to connect one.
  if (orgsLoaded && !orgsLoading && !connectedOrgs.length) {
    return (
      <div className="field" style={{ minWidth: 260 }}>
        {label && <label>{label}</label>}
        <div className="need-inline"><span className="grow">No org connected yet.</span><a className="btn primary sm" href="#/orgs"><Icon name="link" size={14} />Connect an org</a></div>
      </div>
    );
  }
  return (
    <div className="field" style={{ minWidth: 260 }}>
      {label && <label>{label}</label>}
      <div className="row">
        <select className="select grow" value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">{orgsLoading ? 'Loading orgs…' : list.length ? 'Select a connected org' : 'No connected orgs'}</option>
          {list.map((o) => (
            <option key={o.username} value={o.username}>{ok(o) || o.status === 'Unknown' ? '' : '⚠ '}{orgLabel(o)}{o.alias ? `  (${o.username})` : ''}{o.isSandbox ? ' · sandbox' : o.isScratch ? ' · scratch' : ''}{ok(o) || o.status === 'Unknown' ? '' : ` · ${String(o.status || 'session expired').toLowerCase()}`}</option>
          ))}
        </select>
        <Button icon="refresh" title="Refresh org list" loading={orgsLoading} onClick={() => refreshOrgs(true)} />
      </div>
    </div>
  );
}
