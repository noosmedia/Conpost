// Datenbank (SQLite, in Node eingebaut)
import { DatabaseSync } from 'node:sqlite';
import { DB_FILE } from './paths.js';

export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Entwickler-Zugang je Plattform (Client-ID / Client-Secret der eigenen App bei der Plattform)
CREATE TABLE IF NOT EXISTS platform_apps (
  platform TEXT PRIMARY KEY,
  client_id TEXT,
  secret TEXT,              -- verschlüsselt (JSON mit client_secret und weiteren Feldern)
  updated_at INTEGER
);

-- Verbundene Konten / Kanäle
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL,
  remote_id TEXT,
  name TEXT,
  handle TEXT,
  avatar TEXT,
  kind TEXT,                -- profile, page, channel, board-owner …
  credentials TEXT,         -- verschlüsselt (Tokens / App-Passwort)
  token_expires INTEGER,
  meta TEXT DEFAULT '{}',   -- z. B. Pinterest-Boards, Seiten-ID, Instagram-Business-ID
  status TEXT DEFAULT 'ok', -- ok, expired, error
  status_text TEXT,
  color TEXT,
  active INTEGER DEFAULT 1,
  demo INTEGER DEFAULT 0,
  created_at INTEGER,
  last_sync INTEGER
);

-- Mediathek
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file TEXT NOT NULL,       -- Dateiname im Medienordner
  original_name TEXT,
  type TEXT,                -- image, video
  mime TEXT,
  size INTEGER,
  width INTEGER,
  height INTEGER,
  duration REAL,
  thumb TEXT,
  title TEXT,
  caption TEXT,             -- vorgeschlagener Text (z. B. aus Import)
  tags TEXT DEFAULT '[]',
  folder TEXT,
  favorite INTEGER DEFAULT 0,
  evergreen INTEGER DEFAULT 0,  -- darf in der Automatik wiederverwendet werden
  used_count INTEGER DEFAULT 0,
  demo INTEGER DEFAULT 0,
  created_at INTEGER
);

-- Beiträge (ein Beitrag geht an mehrere Kanäle)
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT,
  caption TEXT,
  hashtags TEXT,
  first_comment TEXT,
  link TEXT,
  media TEXT DEFAULT '[]',     -- Medien-IDs in Reihenfolge
  overrides TEXT DEFAULT '{}', -- Text je Plattform
  status TEXT DEFAULT 'draft', -- draft, scheduled, queued, publishing, published, partial, failed
  scheduled_at INTEGER,
  published_at INTEGER,
  source TEXT DEFAULT 'manual',-- manual, import, queue, auto
  color TEXT,
  demo INTEGER DEFAULT 0,
  created_at INTEGER,
  updated_at INTEGER
);

-- Ziel je Kanal
CREATE TABLE IF NOT EXISTS post_targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  format TEXT,                 -- post, reel, story, short, video, pin, carousel, text
  options TEXT DEFAULT '{}',   -- z. B. board_id, privacy, title
  status TEXT DEFAULT 'pending', -- pending, publishing, published, failed, skipped
  remote_id TEXT,
  remote_url TEXT,
  error TEXT,
  attempts INTEGER DEFAULT 0,
  published_at INTEGER,
  views INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  saves INTEGER DEFAULT 0,
  reach INTEGER DEFAULT 0,
  stats_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_targets_post ON post_targets(post_id);
CREATE INDEX IF NOT EXISTS idx_targets_acc ON post_targets(account_id);

-- Tageswerte je Konto
CREATE TABLE IF NOT EXISTS account_stats (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day TEXT NOT NULL,           -- JJJJ-MM-TT
  followers INTEGER,
  following INTEGER,
  posts INTEGER,
  impressions INTEGER,
  reach INTEGER,
  views INTEGER,
  engagement INTEGER,
  profile_views INTEGER,
  PRIMARY KEY (account_id, day)
);

-- Kommentare (Posteingang)
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  target_id INTEGER REFERENCES post_targets(id) ON DELETE SET NULL,
  remote_id TEXT,
  remote_post_id TEXT,
  post_title TEXT,
  parent_remote_id TEXT,
  author TEXT,
  author_handle TEXT,
  author_avatar TEXT,
  text TEXT,
  created_at INTEGER,
  likes INTEGER DEFAULT 0,
  status TEXT DEFAULT 'new',   -- new, read, replied, done, hidden
  reply_text TEXT,
  replied_at INTEGER,
  replied_by TEXT,             -- manual, rule, ai
  sentiment TEXT,              -- positive, neutral, negative, question
  demo INTEGER DEFAULT 0,
  UNIQUE (account_id, remote_id)
);
CREATE INDEX IF NOT EXISTS idx_comments_status ON comments(status);

-- Automatik-Regeln (Auto-Antworten)
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  active INTEGER DEFAULT 1,
  platforms TEXT DEFAULT '[]', -- leer = alle
  match_type TEXT DEFAULT 'keywords', -- keywords, question, any, positive, negative
  keywords TEXT DEFAULT '[]',
  action TEXT DEFAULT 'reply', -- reply, ai_reply, hide, mark_done
  reply_text TEXT,
  delay_min INTEGER DEFAULT 0,
  only_once INTEGER DEFAULT 1,
  hits INTEGER DEFAULT 0,
  created_at INTEGER
);

-- Zeitplan (feste Sendezeiten der Warteschlange)
CREATE TABLE IF NOT EXISTS slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  weekday INTEGER NOT NULL,    -- 0 = Sonntag … 6 = Samstag
  time TEXT NOT NULL,          -- HH:MM
  accounts TEXT DEFAULT '[]',  -- Konten-IDs (leer = alle aktiven)
  active INTEGER DEFAULT 1
);

-- Verlauf
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER,
  kind TEXT,                   -- publish, error, comment, reply, sync, import, account, rule
  platform TEXT,
  text TEXT,
  ref TEXT
);
`);

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const DEFAULTS = {
  theme: 'dark',
  palette: 'aurora',
  animations: true,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Berlin',
  publicBaseUrl: '',
  aiKey: '',
  aiModel: 'claude-opus-5-5',
  aiTone: 'freundlich, locker, per du, kurz',
  aiAutoReply: false,
  autoReplyEnabled: true,
  queueEnabled: true,
  recycleEvergreen: false,
  statsIntervalMin: 60,
  commentsIntervalMin: 10,
  defaultHashtags: '',
  signature: '',
  demo: false,
  setupDone: false,
};

export function getSettings() {
  const out = { ...DEFAULTS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) {
    try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
  }
  return out;
}

export function setSettings(obj) {
  const st = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  tx(() => { for (const [k, v] of Object.entries(obj)) st.run(k, JSON.stringify(v)); });
  return getSettings();
}

export function log(kind, text, platform = null, ref = null) {
  db.prepare('INSERT INTO activity (at, kind, platform, text, ref) VALUES (?, ?, ?, ?, ?)').run(Date.now(), kind, platform, text, ref == null ? null : String(ref));
  db.prepare('DELETE FROM activity WHERE id IN (SELECT id FROM activity ORDER BY id DESC LIMIT -1 OFFSET 2000)').run();
}

export const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
export const now = () => Date.now();
export const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
// Tag vor n Kalendertagen (sommerzeitsicher)
export const dayAgo = (n) => { const d = new Date(); return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).getTime()); };
