// Gemeinsame Bausteine: Symbole, Server-Aufrufe, Dialoge, Menüs, Meldungen, Formatierung
import { BRAND_PATHS } from './brands.js';

// ---------------------------------------------------------------- Symbole (Strichzeichnungen 24×24)
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
  pen: '<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M3 10h18M8 2.5v4M16 2.5v4"/>',
  clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2"/>',
  queue: '<path d="M3 6h13M3 12h13M3 18h9"/><path d="m17 15 4 3-4 3z" fill="currentColor"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  images: '<rect x="7" y="7" width="14" height="14" rx="2.5"/><circle cx="12" cy="12" r="1.6"/><path d="m21 17-2.6-2.6a1.8 1.8 0 0 0-2.5 0L10 20.5"/><path d="M3 15V5a2 2 0 0 1 2-2h10"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M7 3v18M17 3v18M3 7.5h4M3 12h18M3 16.5h4M17 7.5h4M17 16.5h4"/>',
  video: '<rect x="2" y="5" width="14" height="14" rx="2.5"/><path d="m16 10 6-3.5v11L16 14"/>',
  clapper: '<path d="M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="m4 11-.8-3.4a1 1 0 0 1 .7-1.2l13.6-3.3a1 1 0 0 1 1.2.7L19.5 7 4 11Z"/><path d="m8.5 5.8 2.7 3.6M13.7 4.6l2.6 3.5"/>',
  layers: '<path d="m12 2 9.5 5L12 12 2.5 7z"/><path d="m2.5 12 9.5 5 9.5-5"/><path d="m2.5 17 9.5 5 9.5-5"/>',
  'circle-dot': '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  pin: '<path d="M12 22v-6"/><path d="M9 3h6l-1 6 4 4H6l4-4z"/>',
  text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  chart: '<path d="M3 3v18h18"/><path d="m7 15 4-5 3 3 5-7"/>',
  bars: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  trend: '<path d="m3 17 6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  'trend-down': '<path d="m3 7 6 6 4-4 8 8"/><path d="M14 17h7v-7"/>',
  message: '<path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.2A8.5 8.5 0 1 1 21 12z"/>',
  messages: '<path d="M14 9a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5c0 1.2.4 2.3 1.1 3.2L2 15l3.2-1A5 5 0 0 0 7 14h2a5 5 0 0 0 5-5z"/><path d="M10 17a5 5 0 0 0 5 3h2c.6 0 1.3-.1 1.8-.3L22 21l-1.1-2.8A5 5 0 0 0 17 10h-.5"/>',
  reply: '<path d="m9 17-5-5 5-5"/><path d="M4 12h11a5 5 0 0 1 5 5v2"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M9 13v1.5M15 13v1.5M2 13v3M22 13v3"/><circle cx="12" cy="3" r="1"/>',
  wand: '<path d="m15 4-11 11 5 5 11-11z"/><path d="m13 6 5 5M19 2v3M17.5 3.5h3M5 3v2M4 4h2M20 17v3M18.5 18.5h3"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  'user-plus': '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7Z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  bookmark: '<path d="M19 21 12 16 5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  send: '<path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4z"/>',
  rocket: '<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1z"/><path d="m12 15-3-3a22 22 0 0 1 2-4A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2z"/><path d="M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  search: '<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>',
  filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'check-circle': '<circle cx="12" cy="12" r="9.5"/><path d="m8 12 3 3 5-6"/>',
  'x-circle': '<circle cx="12" cy="12" r="9.5"/><path d="m15 9-6 6M9 9l6 6"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 16v-4M12 8h.01"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  import: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  'folder-open': '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  more: '<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>',
  'more-h': '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'chevron-left': '<path d="m15 18-6-6 6-6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-up': '<path d="m18 15-6-6-6 6"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7M19 12H5"/>',
  'arrow-right': '<path d="M5 12h14M12 5l7 7-7 7"/>',
  'arrow-up': '<path d="M12 19V5M5 12l7-7 7 7"/>',
  'arrow-down': '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor"/><circle cx="15" cy="6" r="1.3" fill="currentColor"/><circle cx="9" cy="12" r="1.3" fill="currentColor"/><circle cx="15" cy="12" r="1.3" fill="currentColor"/><circle cx="9" cy="18" r="1.3" fill="currentColor"/><circle cx="15" cy="18" r="1.3" fill="currentColor"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M9 3v18"/><path d="m15 9-3 3 3 3"/>',
  star: '<path d="M11.5 2.3a.6.6 0 0 1 1 0l2.8 5.7 6.3.9a.6.6 0 0 1 .3 1l-4.5 4.4 1 6.3a.6.6 0 0 1-.8.6L12 18.3l-5.6 2.9a.6.6 0 0 1-.8-.6l1-6.3-4.5-4.4a.6.6 0 0 1 .3-1l6.3-.9z"/>',
  'star-fill': '<path d="M11.5 2.3a.6.6 0 0 1 1 0l2.8 5.7 6.3.9a.6.6 0 0 1 .3 1l-4.5 4.4 1 6.3a.6.6 0 0 1-.8.6L12 18.3l-5.6 2.9a.6.6 0 0 1-.8-.6l1-6.3-4.5-4.4a.6.6 0 0 1 .3-1l6.3-.9z" fill="currentColor"/>',
  recycle: '<path d="M7 19H4.8a1.8 1.8 0 0 1-1.6-2.7L7.5 9M11 19h8.2a1.8 1.8 0 0 0 1.6-2.7l-1.2-2.1M14 16l-3 3 3 3M8.3 13.6 7.5 9l-4.6 1.2"/><path d="m9.3 5.6 1.1-1.9a1.8 1.8 0 0 1 3.1 0l3.9 6.8M16.4 6.3l1 4.4-4.4 1"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2.5"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1" fill="currentColor"/><circle cx="17.5" cy="10.5" r="1" fill="currentColor"/><circle cx="8.5" cy="7.5" r="1" fill="currentColor"/><circle cx="6.5" cy="12.5" r="1" fill="currentColor"/><path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 2-2c0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3a2 2 0 0 1 2-2h2.4A5.6 5.6 0 0 0 22 9.8C22 5.5 17.5 2 12 2z"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
  target: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/>',
  smile: '<circle cx="12" cy="12" r="9.5"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  frown: '<circle cx="12" cy="12" r="9.5"/><path d="M16 16s-1.5-2-4-2-4 2-4 2M9 9h.01M15 9h.01"/>',
  meh: '<circle cx="12" cy="12" r="9.5"/><path d="M8 15h8M9 9h.01M15 9h.01"/>',
  tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.5" fill="currentColor"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  crown: '<path d="m2 18 2-11 5 5 3-7 3 7 5-5 2 11z"/><path d="M4 21h16"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3.3a2.5 2.5 0 0 0 2.5 2.8z"/>',
  power: '<path d="M18.4 6.6a9 9 0 1 1-12.8 0M12 2v10"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  'calendar-plus': '<rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M3 10h18M8 2.5v4M16 2.5v4M12 13v6M9 16h6"/>',
  'calendar-check': '<rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M3 10h18M8 2.5v4M16 2.5v4M9 16l2 2 4-4"/>',
};

const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name] || P.info}</svg>`;
export const icon = (name, cls = '') => `<i data-icon="${name}" class="${cls}">${svg(name)}</i>`;
export function setIcon(el, name) {
  const i = el.matches('i[data-icon]') ? el : el.querySelector('i[data-icon]');
  if (i) { i.dataset.icon = name; i.innerHTML = svg(name); }
}

// Plattform-Logo als farbiges Kästchen. size: '', 's', 'l', 'xl'
export const PF_COLORS = {
  instagram: '#E1306C', tiktok: '#111111', youtube: '#FF0000', facebook: '#1877F2', pinterest: '#E60023', linkedin: '#0A66C2',
  x: '#000000', threads: '#000000', bluesky: '#1185FE', mastodon: '#6364FF', telegram: '#26A5E4', reddit: '#FF4500',
};
// Farben für Diagramme (gut unterscheidbar, auch bei dunklen Logos)
export const PF_CHART = {
  instagram: '#ec4899', tiktok: 'var(--chart-tiktok)', youtube: '#ef4444', facebook: '#3b82f6', pinterest: '#f43f5e', linkedin: '#0ea5e9',
  x: '#a3a3a3', threads: 'var(--chart-threads)', bluesky: '#38bdf8', mastodon: '#818cf8', telegram: '#2dd4bf',
};
export const PF_NAMES = {
  instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', pinterest: 'Pinterest', linkedin: 'LinkedIn',
  x: 'X', threads: 'Threads', bluesky: 'Bluesky', mastodon: 'Mastodon', telegram: 'Telegram',
};
export function pf(platform, size = '', tip = true) {
  const path = BRAND_PATHS[platform];
  return `<span class="pf ${platform} ${size}" style="--c:${PF_COLORS[platform] || '#888'}"${tip ? ` data-tip="${PF_NAMES[platform] || platform}"` : ''}>${path ? `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>` : esc((platform || '?')[0].toUpperCase())}</span>`;
}

export function avatar(account, size = '') {
  const initial = esc(((account?.name || account?.handle || '?').trim()[0] || '?').toUpperCase());
  const img = account?.avatar ? `<img src="${esc(account.avatar)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  return `<span class="avatar ${size}">${initial}${img}${account?.platform ? pf(account.platform, 's', false) : ''}</span>`;
}

// ---------------------------------------------------------------- Server
export async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: { 'x-conpost-token': window.CONPOST_TOKEN || '' } };
  if (opts.body !== undefined) {
    if (opts.raw) { o.body = opts.body; Object.assign(o.headers, opts.headers || {}); }
    else { o.body = JSON.stringify(opts.body); o.headers['Content-Type'] = 'application/json'; }
  }
  let r;
  try { r = await fetch(path, o); } catch {
    throw new Error('Keine Verbindung zum Conpost-Server. Bitte Conpost neu starten.');
  }
  let data = null;
  try { data = await r.json(); } catch { /* keine JSON-Antwort */ }
  if (!r.ok) throw new Error((data && data.error) || `Fehler ${r.status}`);
  return data;
}

// Datei hochladen mit Fortschritt
export function uploadFile(file, onProgress, tags = []) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/media/upload');
    x.setRequestHeader('x-conpost-token', window.CONPOST_TOKEN || '');
    x.setRequestHeader('x-filename', encodeURIComponent(file.name));
    if (tags.length) x.setRequestHeader('x-tags', encodeURIComponent(JSON.stringify(tags)));
    x.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
    x.onload = () => {
      let d = null;
      try { d = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300) resolve(d);
      else reject(new Error(d?.error || `Fehler ${x.status}`));
    };
    x.onerror = () => reject(new Error('Hochladen fehlgeschlagen'));
    x.send(file);
  });
}

// ---------------------------------------------------------------- HTML-Hilfen
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function on(root, event, selector, fn) {
  root.addEventListener(event, (e) => {
    const t = e.target.closest(selector);
    if (t && root.contains(t)) fn(e, t);
  });
}
// Text mit Zeilenumbrüchen, Hashtags und Links hervorgehoben
export function richText(s) {
  return esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank">$1</a>').replace(/(^|\s)(#[\p{L}\p{N}_]+)/gu, '$1<span style="color:var(--a2)">$2</span>').replace(/\n/g, '<br>');
}

// ---------------------------------------------------------------- Formatierung
const nf = new Intl.NumberFormat('de-DE');
export const num = (n) => (n == null || Number.isNaN(n) ? '–' : nf.format(Math.round(n)));
export function compact(n) {
  if (n == null || Number.isNaN(n)) return '–';
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Mio.';
  if (a >= 1e4) return (n / 1e3).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Tsd.';
  return nf.format(Math.round(n));
}
export const pct = (n, d = 1) => (n == null || Number.isNaN(n) ? '–' : n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d }) + ' %');
export const signed = (n) => (n == null ? '–' : (n > 0 ? '+' : n < 0 ? '−' : '±') + compact(Math.abs(n)));
export const bytes = (b) => (b == null ? '–' : b > 1e9 ? (b / 1e9).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' GB' : b > 1e6 ? (b / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB' : Math.round(b / 1e3) + ' KB');
export const duration = (s) => (s == null ? '' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const WEEKDAYS_SHORT = WD;
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export function dateTime(t) {
  if (!t) return '–';
  const d = new Date(t);
  return d.toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}
export const dateOnly = (t) => (t ? new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
export const timeOnly = (t) => (t ? new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '');
export function relTime(t) {
  if (!t) return '';
  const diff = t - Date.now();
  const a = Math.abs(diff);
  const fut = diff > 0;
  const f = (n, one, many) => `${fut ? 'in' : 'vor'} ${n} ${n === 1 ? one : many}`;
  if (a < 60000) return fut ? 'gleich' : 'gerade eben';
  if (a < 3600000) return f(Math.round(a / 60000), 'Minute', fut ? 'Minuten' : 'Minuten');
  if (a < 86400000) return f(Math.round(a / 3600000), 'Stunde', 'Stunden');
  if (a < 7 * 86400000) return f(Math.round(a / 86400000), fut ? 'Tag' : 'Tag', fut ? 'Tagen' : 'Tagen');
  return dateOnly(t);
}
// für <input type="datetime-local">
export const toLocalInput = (t) => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
export const fromLocalInput = (s) => (s ? new Date(s).getTime() : null);

export const STATUS_LABEL = {
  draft: 'Entwurf', scheduled: 'Geplant', queued: 'Warteschlange', publishing: 'Wird gepostet', published: 'Veröffentlicht',
  partial: 'Teilweise', failed: 'Fehlgeschlagen', pending: 'Wartet', skipped: 'Übersprungen', deleted: 'Auf Plattform gelöscht',
};
export const status = (s) => `<span class="status ${s}">${STATUS_LABEL[s] || s}</span>`;

// ---------------------------------------------------------------- Zahlen hochzählen
export function countUp(elm, to, { format = num, ms = 1200 } = {}) {
  if (to == null || Number.isNaN(to)) { elm.textContent = '–'; return; }
  if (document.documentElement.classList.contains('no-anim')) { elm.textContent = format(to); return; }
  const from = 0;
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / ms);
    const e = 1 - Math.pow(1 - p, 4);
    elm.textContent = format(from + (to - from) * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
export function animateCounters(root) {
  $$('[data-count]', root).forEach((e) => {
    const v = Number(e.dataset.count);
    const f = e.dataset.fmt === 'compact' ? compact : e.dataset.fmt === 'pct' ? pct : e.dataset.fmt === 'signed' ? signed : num;
    countUp(e, v, { format: f });
  });
}

// ---------------------------------------------------------------- Meldungen
export function toast(text, kind = 'info', ms = 4200) {
  const ico = { ok: 'check', bad: 'alert', warn: 'alert', info: 'info' }[kind] || 'info';
  const t = el(`<div class="toast ${kind}"><span class="t-ico">${icon(ico)}</span><div class="grow">${esc(text)}</div></div>`);
  document.getElementById('toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, ms);
}
export const toastError = (e) => toast(e?.message || String(e), 'bad', 7000);

// ---------------------------------------------------------------- Dialoge
// modal({ title, sub, body (HTML oder Element), foot (HTML), wide, onOpen(m, close) }) → { el, close }
export function modal({ title = '', sub = '', body = '', foot = '', size = '', onOpen, onClose, closable = true } = {}) {
  const back = el(`<div class="modal-back"><div class="modal ${size}" role="dialog" aria-modal="true">
    <div class="modal-head"><h2>${esc(title)}</h2>${closable ? `<button class="icon-btn small plain" data-close data-tip="Schließen (Esc)">${icon('x')}</button>` : ''}</div>
    ${sub ? `<div class="modal-sub">${sub}</div>` : ''}
    <div class="modal-body"></div>
    ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
  </div></div>`);
  const b = back.querySelector('.modal-body');
  if (typeof body === 'string') b.innerHTML = body; else if (body) b.append(body);
  document.body.append(back);
  let closed = false;
  const close = (v) => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', key);
    back.style.transition = 'opacity .18s';
    back.style.opacity = '0';
    setTimeout(() => back.remove(), 180);
    onClose && onClose(v);
  };
  const key = (e) => { if (e.key === 'Escape' && closable && !document.querySelector('.menu')) close(); };
  document.addEventListener('keydown', key);
  back.addEventListener('mousedown', (e) => { if (e.target === back && closable) close(); });
  back.querySelectorAll('[data-close]').forEach((x) => x.addEventListener('click', () => close()));
  const m = { el: back.querySelector('.modal'), body: b, close };
  onOpen && onOpen(m);
  setTimeout(() => back.querySelector('input:not([type=checkbox]):not([type=hidden]), textarea')?.focus(), 60);
  return m;
}

export function confirmDialog(text, { title = 'Bist du sicher?', ok = 'Ja', danger = false } = {}) {
  return new Promise((resolve) => {
    let res = false;
    modal({
      title, body: `<p class="dim" style="margin:0">${esc(text)}</p>`,
      foot: `<button class="btn" data-close>Abbrechen</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button>`,
      onOpen: (m) => m.el.querySelector('[data-ok]').addEventListener('click', () => { res = true; m.close(); }),
      onClose: () => resolve(res),
    });
  });
}

export function promptDialog(label, { title = '', value = '', ok = 'Speichern', placeholder = '', multiline = false } = {}) {
  return new Promise((resolve) => {
    let res = null;
    modal({
      title: title || label,
      body: `<div class="field"><label>${esc(label)}</label>${multiline ? `<textarea class="textarea" data-v placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="input" data-v value="${esc(value)}" placeholder="${esc(placeholder)}">`}</div>`,
      foot: `<button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>${esc(ok)}</button>`,
      onOpen: (m) => {
        const v = m.el.querySelector('[data-v]');
        const go = () => { res = v.value; m.close(); };
        m.el.querySelector('[data-ok]').addEventListener('click', go);
        if (!multiline) v.addEventListener('keydown', (e) => e.key === 'Enter' && go());
      },
      onClose: () => resolve(res),
    });
  });
}

// ---------------------------------------------------------------- Menüs
// items: [{ label, icon, action, danger }, '-' ]
export function menu(anchorOrEvent, items) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const m = el('<div class="menu"></div>');
  for (const it of items) {
    if (it === '-') { m.append(el('<hr>')); continue; }
    if (!it) continue;
    const b = el(`<button class="${it.danger ? 'danger' : ''}">${it.icon ? icon(it.icon) : ''}<span>${esc(it.label)}</span></button>`);
    b.addEventListener('click', () => { m.remove(); it.action && it.action(); });
    m.append(b);
  }
  document.body.append(m);
  const scale = Number(document.documentElement.style.zoom) || 1;
  let x, y;
  if (anchorOrEvent instanceof MouseEvent && !anchorOrEvent.currentTarget?.getBoundingClientRect) { x = anchorOrEvent.clientX; y = anchorOrEvent.clientY; }
  else {
    const a = anchorOrEvent instanceof Event ? (anchorOrEvent.currentTarget || anchorOrEvent.target) : anchorOrEvent;
    const r = (a.closest ? a.closest('button') || a : a).getBoundingClientRect();
    x = r.right - m.offsetWidth * scale; y = r.bottom + 6 * scale;
    if (anchorOrEvent.type === 'contextmenu') { x = anchorOrEvent.clientX; y = anchorOrEvent.clientY; }
  }
  x = Math.max(8, Math.min(x / scale, innerWidth / scale - m.offsetWidth - 8));
  y = Math.min(y / scale, innerHeight / scale - m.offsetHeight - 8);
  m.style.left = x + 'px';
  m.style.top = y + 'px';
  const off = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off, true); } };
  setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  return m;
}

// ---------------------------------------------------------------- Tooltips
export function initTooltips() {
  const tip = document.getElementById('tooltip');
  let cur = null;
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest('[data-tip]');
    if (!t || t === cur) return;
    cur = t;
    tip.textContent = t.dataset.tip;
    const r = t.getBoundingClientRect();
    tip.classList.add('on');
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    const scale = Number(document.documentElement.style.zoom) || 1;
    const x = (r.left + r.width / 2) / scale - tw / 2;
    let y = r.top / scale - th - 8;
    if (y < 6) y = r.bottom / scale + 8;
    tip.style.left = Math.max(6, Math.min(x, innerWidth / scale - tw - 6)) + 'px';
    tip.style.top = y + 'px';
  });
  document.addEventListener('mouseout', (e) => {
    if (cur && !cur.contains(e.relatedTarget)) { cur = null; tip.classList.remove('on'); }
  });
  document.addEventListener('mousedown', () => { cur = null; tip.classList.remove('on'); });
}

// ---------------------------------------------------------------- Kleinkram
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const empty = (ico, title, text = '', action = '') => `<div class="empty"><div class="e-ico">${icon(ico)}</div><h3>${esc(title)}</h3>${text ? `<p>${text}</p>` : ''}${action}</div>`;
export function busy(btn, on = true, label) {
  if (on) {
    btn.dataset.html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `${icon('refresh', 'spin')}<span>${esc(label || 'Bitte warten …')}</span>`;
  } else if (btn.dataset.html) {
    btn.innerHTML = btn.dataset.html;
    btn.disabled = false;
  }
}
export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('In die Zwischenablage kopiert', 'ok', 2000); } catch { toast('Kopieren nicht möglich', 'bad'); }
}
