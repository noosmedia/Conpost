// Conpost – Server
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { db, tx, J, getSettings, setSettings, log, dayKey, dayAgo } from './db.js';
import { encrypt, ACCESS_TOKEN } from './secrets.js';
import { APP_DIR, MEDIA_DIR, THUMB_DIR, PORT, HOST, BASE_URL } from './paths.js';
import { PLATFORMS, PLATFORM_ORDER, FORMATS } from './platforms/catalog.js';
import { adapter, getApp, setApp, appConfigured, withAccount } from './platforms/index.js';
import { importStream, importFolder, getMedia, shapeMedia, deleteMedia, signMedia, mimeOf, typeOf } from './media.js';
import { events, emit, publishPost, enqueue, reflowQueue, nextSlotTime, validateTarget, syncStats, syncComments, replyToComment, ruleMatches, startEngine, syncNow, captionFor } from './engine.js';
import { suggestReply, improveCaption, aiAvailable } from './ai.js';
import { setDemo } from './demo.js';
import { mediaHostConfigured, mediaHostPatch, testMediaHost, mediaHostBaseUrl, bridgeName, ensureBridge } from './mediahost.js';

const PUBLIC = path.join(APP_DIR, 'public');
const FONTS = {
  inter: path.join(APP_DIR, 'node_modules', '@fontsource-variable', 'inter', 'files'),
  outfit: path.join(APP_DIR, 'node_modules', '@fontsource-variable', 'outfit', 'files'),
};
const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => { throw new HttpError(400, msg); };
const notFound = (msg = 'Nicht gefunden') => { throw new HttpError(404, msg); };

function send(res, status, data, headers = {}) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': typeof data === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

async function readJson(req, limit = 20 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Anfrage zu groß');
    chunks.push(c);
  }
  const t = Buffer.concat(chunks).toString('utf8');
  if (!t) return {};
  try { return JSON.parse(t); } catch { bad('Ungültige Daten'); }
}

function serveFile(req, res, file, { cache = false, download = false } = {}) {
  let st;
  try { st = fs.statSync(file); } catch { return send(res, 404, 'Nicht gefunden'); }
  if (!st.isFile()) return send(res, 404, 'Nicht gefunden');
  const ext = path.extname(file).toLowerCase();
  const type = STATIC_MIME[ext] || mimeOf(file);
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache ? 'public, max-age=86400' : 'no-cache' };
  if (download) headers['Content-Disposition'] = `attachment; filename="${path.basename(file)}"`;
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? Number(m[1]) : 0;
    let end = m && m[2] ? Number(m[2]) : st.size - 1;
    if (!m[1] && m[2]) { start = st.size - Number(m[2]); end = st.size - 1; }
    if (start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    end = Math.min(end, st.size - 1);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

// ------------------------------------------------------------------ Hilfen
// Rückkehr-Adresse auf diesem Rechner (bzw. über die eingestellte öffentliche Adresse)
const localRedirectUri = (platform) => {
  const host = PLATFORMS[platform]?.redirectHost;
  const base = String(getSettings().oauthBaseUrl || '').trim().replace(/\/+$/, '') || (host ? `http://${host}:${PORT}` : BASE_URL);
  return base + (PLATFORMS[platform]?.redirectPath || `/oauth/callback/${platform}`);
};
// Plattformen, die nur https erlauben, kehren über eine Seite in der Medienablage zurück,
// die sofort an die lokale Adresse weiterleitet.
const usesBridge = (platform) => !!PLATFORMS[platform]?.httpsBridge && !/^https:/.test(localRedirectUri(platform)) && mediaHostConfigured();
const redirectUri = (platform) => (usesBridge(platform) ? `${mediaHostBaseUrl()}/${bridgeName(platform)}` : localRedirectUri(platform));

function shapeAccount(a) {
  const last = db.prepare('SELECT * FROM account_stats WHERE account_id = ? ORDER BY day DESC LIMIT 1').get(a.id) || {};
  const { credentials, ...rest } = a;
  return { ...rest, meta: J(a.meta, {}), followers: last.followers ?? null, platformName: PLATFORMS[a.platform]?.name };
}

function shapePost(p, withTargets = true) {
  const out = { ...p, media: J(p.media, []), overrides: J(p.overrides, {}) };
  out.mediaItems = out.media.map(getMedia).filter(Boolean).map(({ path: _p, ...m }) => m);
  if (withTargets) {
    out.targets = db.prepare(`SELECT t.*, a.platform, a.name AS account_name, a.handle, a.avatar, a.demo AS account_demo FROM post_targets t
      JOIN accounts a ON a.id = t.account_id WHERE t.post_id = ? ORDER BY t.id`).all(p.id).map((t) => {
      const options = J(t.options, {});
      const strip = (m) => { if (!m) return null; const { path: _p, ...rest } = m; return rest; };
      return {
        ...t, options,
        mediaItems: (Array.isArray(options.media) ? options.media : []).map(Number).map(getMedia).filter(Boolean).map(strip),
        coverItem: options.cover_media ? strip(getMedia(Number(options.cover_media))) : null,
      };
    });
    // Vorschaubild für Listen: gemeinsame Medien, sonst die eigenen Medien des ersten Kanals
    out.previewItems = out.mediaItems.length ? out.mediaItems : (out.targets.find((t) => t.mediaItems.length)?.mediaItems || []);
  }
  return out;
}

const POST_FIELDS = ['title', 'caption', 'hashtags', 'first_comment', 'link', 'color'];

function savePost(id, b) {
  const media = Array.isArray(b.media) ? b.media.map(Number).filter(Boolean) : [];
  const targets = Array.isArray(b.targets) ? b.targets.filter((t) => t && t.account_id) : [];
  const now = Date.now();
  return tx(() => {
    if (!id) {
      const r = db.prepare(`INSERT INTO posts (title, caption, hashtags, first_comment, link, color, media, overrides, status, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`).run(
        b.title || '', b.caption || '', b.hashtags || '', b.first_comment || '', b.link || '', b.color || null,
        JSON.stringify(media), JSON.stringify(b.overrides || {}), b.source || 'manual', now, now);
      id = Number(r.lastInsertRowid);
    } else {
      const old = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
      if (!old) notFound('Beitrag nicht gefunden');
      if (old.status === 'publishing') bad('Der Beitrag wird gerade veröffentlicht.');
      const sets = POST_FIELDS.filter((f) => b[f] !== undefined);
      db.prepare(`UPDATE posts SET ${[...sets.map((f) => `${f} = ?`), 'media = ?', 'overrides = ?', 'updated_at = ?'].join(', ')} WHERE id = ?`)
        .run(...sets.map((f) => b[f] ?? ''), JSON.stringify(media), JSON.stringify(b.overrides || {}), now, id);
      // bereits veröffentlichte Ziele behalten, offene ersetzen
      db.prepare("DELETE FROM post_targets WHERE post_id = ? AND status != 'published'").run(id);
    }
    const published = new Set(db.prepare("SELECT account_id FROM post_targets WHERE post_id = ? AND status = 'published'").all(id).map((r) => r.account_id));
    const ins = db.prepare('INSERT INTO post_targets (post_id, account_id, format, options) VALUES (?, ?, ?, ?)');
    for (const t of targets) {
      if (published.has(Number(t.account_id))) continue;
      ins.run(id, Number(t.account_id), t.format || 'post', JSON.stringify(t.options || {}));
    }
    return id;
  });
}

function applyAction(id, b) {
  const action = b.action || 'draft';
  const count = db.prepare('SELECT COUNT(*) AS n FROM post_targets WHERE post_id = ?').get(id).n;
  if (action !== 'draft' && !count) bad('Bitte mindestens einen Kanal auswählen.');
  if (action === 'draft') db.prepare("UPDATE posts SET status = 'draft', scheduled_at = NULL WHERE id = ? AND status NOT IN ('published','partial')").run(id);
  else if (action === 'schedule') {
    const t = Number(b.scheduled_at);
    if (!t) bad('Bitte Datum und Uhrzeit wählen.');
    if (t < Date.now() - 60000) bad('Der Zeitpunkt liegt in der Vergangenheit.');
    db.prepare("UPDATE posts SET status = 'scheduled', scheduled_at = ? WHERE id = ?").run(t, id);
  } else if (action === 'queue') enqueue(id);
  else if (action === 'now') {
    db.prepare("UPDATE posts SET status = 'scheduled', scheduled_at = ? WHERE id = ?").run(Date.now(), id);
    publishPost(id).catch(() => {});
  }
  emit('post', { id });
}

// Ordnerauswahl
function listDir(p) {
  const home = os.homedir();
  const dir = path.resolve(p || home);
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { bad('Ordner nicht lesbar'); }
  const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort((a, b) => a.localeCompare(b, 'de'));
  const files = entries.filter((e) => e.isFile() && typeOf(e.name)).length;
  const places = [
    { name: 'Persönlicher Ordner', path: home },
    ...['Bilder', 'Pictures', 'Videos', 'Downloads', 'Schreibtisch', 'Desktop'].map((n) => ({ name: n, path: path.join(home, n) })).filter((x) => fs.existsSync(x.path)),
  ];
  try {
    const gvfs = `/run/user/${process.getuid()}/gvfs`;
    for (const n of fs.readdirSync(gvfs)) places.push({ name: n.replace(/^smb-share:.*server=([^,]+).*share=([^,]+).*/, '$2 ($1)'), path: path.join(gvfs, n), net: true });
  } catch {}
  if (process.platform === 'win32') {
    // Windows: vorhandene Laufwerke C:, D:, …
    for (const l of 'CDEFGHIJKLMNOPQRSTUVWXYZ') if (fs.existsSync(`${l}:\\`)) places.push({ name: `Laufwerk ${l}:`, path: `${l}:\\`, drive: true });
  }
  for (const base of ['/media/' + os.userInfo().username, '/mnt', '/Volumes']) {
    try { for (const n of fs.readdirSync(base)) places.push({ name: n, path: path.join(base, n), drive: true }); } catch {}
  }
  return { path: dir, parent: path.dirname(dir) !== dir ? path.dirname(dir) : null, dirs, files, places };
}

// Inhaltsplan importieren (CSV oder JSON)
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const sep = (text.split('\n')[0].match(/;/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}

function parseWhen(s) {
  if (!s) return null;
  s = String(s).trim();
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2}))?$/.exec(s);
  if (m) { const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]); return new Date(y, m[2] - 1, m[1], m[4] || 9, m[5] || 0).getTime(); }
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(s);
  if (m) return new Date(m[1], m[2] - 1, m[3], m[4] || 9, m[5] || 0).getTime();
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

function importPlan(body) {
  const text = String(body.text || '');
  let rows = [];
  if (text.trim().startsWith('[') || text.trim().startsWith('{')) {
    const j = JSON.parse(text);
    rows = Array.isArray(j) ? j : j.posts || [];
  } else rows = parseCsv(text);
  const accounts = db.prepare('SELECT * FROM accounts WHERE active = 1').all();
  const out = { created: 0, errors: [] };
  const pick = (r, ...keys) => { for (const k of keys) if (r[k] != null && String(r[k]).trim() !== '') return String(r[k]).trim(); return ''; };
  rows.forEach((r, i) => {
    try {
      const plats = pick(r, 'plattformen', 'platforms', 'kanäle', 'kanaele', 'channels').toLowerCase().split(/[\s,;|]+/).filter(Boolean);
      const fmt = pick(r, 'format', 'typ', 'type').toLowerCase();
      const mediaRef = pick(r, 'medien', 'media', 'datei', 'file', 'bild', 'video');
      const media = [];
      for (const ref of mediaRef.split(/[|,]+/).map((x) => x.trim()).filter(Boolean)) {
        const m = /^\d+$/.test(ref) ? db.prepare('SELECT id FROM media WHERE id = ?').get(Number(ref))
          : db.prepare('SELECT id FROM media WHERE original_name = ? OR file = ? ORDER BY id DESC').get(ref, ref);
        if (m) media.push(m.id); else out.errors.push(`Zeile ${i + 2}: Datei „${ref}“ ist nicht in der Mediathek`);
      }
      const targets = accounts.filter((a) => !plats.length || plats.includes(a.platform) || plats.includes(String(a.id))).map((a) => {
        const p = PLATFORMS[a.platform];
        const hasVideo = media.some((id) => getMedia(id)?.type === 'video');
        let f = fmt && p.formats.includes(fmt) ? fmt : null;
        if (!f) f = hasVideo ? (p.formats.find((x) => ['reel', 'short', 'video'].includes(x)) || p.formats[0]) : (media.length ? (p.formats.includes('post') ? 'post' : p.formats[0]) : (p.formats.includes('text') ? 'text' : p.formats[0]));
        return { account_id: a.id, format: f, options: {} };
      });
      const id = savePost(null, {
        title: pick(r, 'titel', 'title'), caption: pick(r, 'text', 'caption', 'beschreibung', 'description'),
        hashtags: pick(r, 'hashtags', 'tags'), first_comment: pick(r, 'erster kommentar', 'first_comment'), link: pick(r, 'link', 'url'),
        media, targets, source: 'import',
      });
      const when = parseWhen(pick(r, 'datum', 'date', 'zeit', 'zeitpunkt', 'scheduled_at', 'when'));
      if (when && when > Date.now()) db.prepare("UPDATE posts SET status = 'scheduled', scheduled_at = ? WHERE id = ?").run(when, id);
      else if (targets.length && db.prepare('SELECT COUNT(*) AS n FROM slots WHERE active = 1').get().n) enqueue(id);
      out.created++;
    } catch (e) {
      out.errors.push(`Zeile ${i + 2}: ${e.message}`);
    }
  });
  log('import', `${out.created} Beiträge aus Inhaltsplan importiert`);
  emit('post', {});
  return out;
}

// Mediathek-Inhalte automatisch auf die Warteschlange verteilen
function fillQueue(b) {
  const ids = (b.media || []).map(Number);
  const accounts = (b.accounts || []).map(Number);
  if (!ids.length) bad('Bitte Inhalte auswählen.');
  if (!accounts.length) bad('Bitte Kanäle auswählen.');
  if (!db.prepare('SELECT COUNT(*) AS n FROM slots WHERE active = 1').get().n) bad('Keine Sendezeiten angelegt.');
  let n = 0;
  for (const mid of ids) {
    const m = getMedia(mid);
    if (!m) continue;
    const targets = accounts.map((aid) => {
      const a = db.prepare('SELECT platform FROM accounts WHERE id = ?').get(aid);
      if (!a) return null;
      const p = PLATFORMS[a.platform];
      if (m.type === 'video' && !p.media.video) return null;
      if (m.type === 'image' && !p.media.image) return null;
      const fmt = m.type === 'video' ? (p.formats.find((x) => ['reel', 'short', 'video'].includes(x)) || p.formats[0]) : (p.formats.includes('post') ? 'post' : p.formats[0]);
      return { account_id: aid, format: fmt, options: a.platform === 'pinterest' && b.board_id ? { board_id: b.board_id } : {} };
    }).filter(Boolean);
    if (!targets.length) continue;
    const id = savePost(null, { title: m.title, caption: m.caption || b.caption || '', hashtags: b.hashtags || '', media: [mid], targets, source: 'queue' });
    enqueue(id);
    n++;
  }
  emit('post', {});
  return { created: n };
}

// ------------------------------------------------------------------ Übersicht / Statistiken
function seriesFor(accountIds, days) {
  const from = dayAgo(days - 1);
  const rows = accountIds.length ? db.prepare(`SELECT s.*, a.platform FROM account_stats s JOIN accounts a ON a.id = s.account_id
    WHERE s.day >= ? AND s.account_id IN (${accountIds.map(() => '?').join(',')}) ORDER BY s.day`).all(from, ...accountIds) : [];
  const daysList = [];
  for (let i = days - 1; i >= 0; i--) daysList.push(dayAgo(i));
  return { days: daysList, rows };
}

function overview(days = 30) {
  const s = getSettings();
  const accounts = db.prepare('SELECT * FROM accounts WHERE active = 1 ORDER BY id').all().map(shapeAccount);
  const ids = accounts.map((a) => a.id);
  const { days: dl, rows } = seriesFor(ids, days);
  // je Konto und Tag (fehlende Tage mit letztem Wert füllen, für Follower)
  const byAcc = {};
  for (const a of accounts) byAcc[a.id] = {};
  for (const r of rows) byAcc[r.account_id][r.day] = r;
  const perAccount = accounts.map((a) => {
    let lastF = null;
    const followers = [], reach = [], engagement = [], views = [];
    for (const d of dl) {
      const r = byAcc[a.id][d];
      if (r?.followers != null) lastF = r.followers;
      followers.push(lastF);
      reach.push(r?.reach ?? r?.impressions ?? null);
      views.push(r?.views ?? null);
      engagement.push(r?.engagement ?? null);
    }
    const firstF = followers.find((v) => v != null);
    const cur = [...followers].reverse().find((v) => v != null);
    const posts30 = db.prepare("SELECT COUNT(*) AS n FROM post_targets WHERE account_id = ? AND status = 'published' AND published_at > ?").get(a.id, Date.now() - days * 86400000).n;
    return { ...a, series: { followers, reach, views, engagement }, followers: cur ?? null, followersDelta: cur != null && firstF != null ? cur - firstF : null, posts: posts30 };
  });
  const sum = (arr) => arr.reduce((x, y) => x + (y || 0), 0);
  const totalFollowers = sum(perAccount.map((a) => a.followers));
  const totalDelta = sum(perAccount.map((a) => a.followersDelta));
  const daily = dl.map((d, i) => ({
    day: d,
    followers: sum(perAccount.map((a) => a.series.followers[i])),
    reach: sum(perAccount.map((a) => a.series.reach[i])),
    views: sum(perAccount.map((a) => a.series.views[i])),
    engagement: sum(perAccount.map((a) => a.series.engagement[i])),
  }));
  const byPlatform = {};
  for (const a of perAccount) {
    const p = (byPlatform[a.platform] ||= { platform: a.platform, followers: 0, reach: 0, engagement: 0, series: dl.map(() => 0) });
    p.followers += a.followers || 0;
    p.reach += sum(a.series.reach);
    p.engagement += sum(a.series.engagement);
    a.series.followers.forEach((v, i) => { p.series[i] += v || 0; });
  }
  const since = Date.now() - days * 86400000;
  const tStats = db.prepare(`SELECT COALESCE(SUM(views),0) AS views, COALESCE(SUM(likes),0) AS likes, COALESCE(SUM(comments),0) AS comments,
    COALESCE(SUM(shares),0) AS shares, COALESCE(SUM(saves),0) AS saves, COALESCE(SUM(reach),0) AS reach, COUNT(*) AS n
    FROM post_targets t JOIN accounts a ON a.id = t.account_id WHERE t.status = 'published' AND t.published_at > ? AND a.active = 1`).get(since);
  const reach = sum(daily.map((d) => d.reach)) || tStats.reach || tStats.views;
  const interactions = tStats.likes + tStats.comments + tStats.shares + tStats.saves;
  const engagementRate = reach ? (interactions / reach) * 100 : null;
  const topPosts = db.prepare(`SELECT t.*, a.platform, a.name AS account_name, p.title, p.caption, p.media,
      (t.likes + t.comments * 2 + t.shares * 3 + t.saves * 2) AS score
    FROM post_targets t JOIN accounts a ON a.id = t.account_id JOIN posts p ON p.id = t.post_id
    WHERE t.status = 'published' AND t.published_at > ? ORDER BY score DESC, t.views DESC LIMIT 6`).all(since)
    .map((t) => ({ ...t, thumb: getMedia(J(t.options, {}).media?.[0] ?? J(t.media, [])[0])?.thumbUrl || null }));
  const upcoming = db.prepare("SELECT * FROM posts WHERE status IN ('scheduled','queued') ORDER BY scheduled_at ASC LIMIT 8").all().map((p) => shapePost(p));
  const recentComments = db.prepare(`SELECT c.*, a.platform, a.name AS account_name FROM comments c JOIN accounts a ON a.id = c.account_id
    WHERE c.status IN ('new','read') ORDER BY c.created_at DESC LIMIT 6`).all();
  // beste Zeiten: durchschnittliche Interaktionen je Wochentag × Stunde
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const heatN = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const t of db.prepare("SELECT published_at, likes, comments, shares, saves FROM post_targets WHERE status = 'published' AND published_at > ?").all(Date.now() - 180 * 86400000)) {
    const d = new Date(t.published_at);
    heat[d.getDay()][d.getHours()] += t.likes + t.comments * 2 + t.shares * 3 + t.saves * 2;
    heatN[d.getDay()][d.getHours()]++;
  }
  const heatmap = heat.map((row, i) => row.map((v, h) => (heatN[i][h] ? Math.round(v / heatN[i][h]) : 0)));
  const counts = {
    scheduled: db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status = 'scheduled'").get().n,
    queued: db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status = 'queued'").get().n,
    drafts: db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status = 'draft'").get().n,
    failed: db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status IN ('failed','partial')").get().n,
    published: db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status IN ('published','partial') AND published_at > ?").get(since).n,
    newComments: db.prepare("SELECT COUNT(*) AS n FROM comments WHERE status = 'new'").get().n,
    media: db.prepare('SELECT COUNT(*) AS n FROM media').get().n,
  };
  const activity = db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 12').all();
  return {
    days, demo: !!s.demo, totals: { followers: totalFollowers, followersDelta: totalDelta, reach, views: tStats.views, interactions, likes: tStats.likes, comments: tStats.comments, shares: tStats.shares, saves: tStats.saves, engagementRate },
    daily, accounts: perAccount, byPlatform: Object.values(byPlatform), topPosts, upcoming, recentComments, heatmap, counts, activity,
  };
}

function accountDetail(id, days) {
  const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!a) notFound();
  const { days: dl, rows } = seriesFor([a.id], days);
  const map = Object.fromEntries(rows.map((r) => [r.day, r]));
  const series = dl.map((d) => ({ day: d, ...(map[d] || {}) }));
  const posts = db.prepare(`SELECT t.*, p.title, p.caption, p.media FROM post_targets t JOIN posts p ON p.id = t.post_id
    WHERE t.account_id = ? AND t.status = 'published' ORDER BY t.published_at DESC LIMIT 100`).all(a.id)
    .map((t) => ({ ...t, thumb: getMedia(J(t.options, {}).media?.[0] ?? J(t.media, [])[0])?.thumbUrl || null }));
  return { account: shapeAccount(a), series, posts };
}

// ------------------------------------------------------------------ OAuth
const pendingAuth = new Map(); // state → { platform, verifier, at }

async function startOAuth(platform) {
  const p = PLATFORMS[platform];
  if (!p || p.auth !== 'oauth2') bad('Diese Plattform nutzt keine Anmeldung per Weiterleitung.');
  if (!appConfigured(platform)) bad(`Bitte zuerst die Entwickler-Zugangsdaten für ${p.name} eintragen.`);
  if (p.httpsBridge && !/^https:/.test(localRedirectUri(platform))) {
    if (!mediaHostConfigured()) bad(`${p.name} erlaubt nur https-Rückkehradressen. Bitte zuerst die Medienablage einrichten (Einstellungen → Medienablage).`);
    await ensureBridge(platform, localRedirectUri(platform));
  }
  const ad = await adapter(platform);
  const state = crypto.randomBytes(16).toString('hex');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  pendingAuth.set(state, { platform, verifier, at: Date.now() });
  for (const [k, v] of pendingAuth) if (Date.now() - v.at > 30 * 60000) pendingAuth.delete(k);
  return { url: ad.authUrl({ app: getApp(platform), redirectUri: redirectUri(platform), state, codeChallenge: challenge, codeVerifier: verifier }) };
}

function storeAccounts(platform, list, baseCredentials, expires) {
  const out = [];
  for (const acc of list) {
    const creds = acc.credentials ? { ...baseCredentials, ...acc.credentials } : baseCredentials;
    const exp = acc.expires ?? expires ?? null;
    const old = db.prepare('SELECT id FROM accounts WHERE platform = ? AND remote_id = ?').get(platform, String(acc.remote_id));
    if (old) {
      db.prepare("UPDATE accounts SET name = ?, handle = ?, avatar = ?, kind = ?, meta = ?, credentials = ?, token_expires = ?, status = 'ok', status_text = NULL, demo = 0 WHERE id = ?")
        .run(acc.name || '', acc.handle || '', acc.avatar || '', acc.kind || '', JSON.stringify(acc.meta || {}), encrypt(creds), exp, old.id);
      out.push(old.id);
    } else {
      const r = db.prepare(`INSERT INTO accounts (platform, remote_id, name, handle, avatar, kind, credentials, token_expires, meta, status, active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', 1, ?)`).run(platform, String(acc.remote_id), acc.name || '', acc.handle || '', acc.avatar || '', acc.kind || '', encrypt(creds), exp, JSON.stringify(acc.meta || {}), Date.now());
      out.push(Number(r.lastInsertRowid));
    }
    log('account', `${PLATFORMS[platform].name}: „${acc.name || acc.handle}“ verbunden`, platform);
  }
  // gleich Statistiken holen
  for (const id of out) {
    const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
    syncStats(a).then(() => emit('stats')).catch(() => {});
  }
  emit('accounts', {});
  return out;
}

function oauthPage(ok, title, text) {
  const color = ok ? '#22d3ee' : '#fb7185';
  return `<!doctype html><html lang="de"><meta charset="utf-8"><title>Conpost</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 30% 20%,#2a1b5e,#07061a 60%);color:#f4f2ff;font-family:Inter,system-ui,sans-serif">
<div style="text-align:center;max-width:520px;padding:40px;border-radius:24px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12)">
<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ok ? '<path d="M20 6 9 17l-5-5"/>' : '<path d="M18 6 6 18M6 6l12 12"/>'}</svg><h2 style="margin:8px 0">${title}</h2><p style="opacity:.75;line-height:1.5">${text}</p>
<p style="opacity:.5;font-size:13px">Du kannst dieses Fenster jetzt schließen und zu Conpost zurückkehren.</p></div>
<script>try{window.opener&&window.opener.postMessage({conpost:'oauth',ok:${ok}},'*')}catch(e){};setTimeout(()=>window.close(),${ok ? 2500 : 15000})</script></body></html>`;
}

async function finishOAuth(platform, q) {
  const esc = (s) => String(s || '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  if (q.get('error')) return oauthPage(false, 'Anmeldung abgebrochen', esc(q.get('error_description') || q.get('error')));
  const st = pendingAuth.get(q.get('state'));
  if (!st || st.platform !== platform) return oauthPage(false, 'Anmeldung ungültig', 'Die Anmeldung ist abgelaufen. Bitte in Conpost erneut auf „Verbinden“ klicken.');
  pendingAuth.delete(q.get('state'));
  try {
    const ad = await adapter(platform);
    const app = getApp(platform);
    const { credentials, expires } = await ad.exchange({ app, code: q.get('code'), redirectUri: redirectUri(platform), codeVerifier: st.verifier });
    const list = await ad.accounts({ app, credentials });
    if (!list?.length) return oauthPage(false, 'Keine Kanäle gefunden', 'Die Anmeldung hat geklappt, aber es wurden keine Kanäle gefunden, auf denen Conpost posten darf.');
    storeAccounts(platform, list, credentials, expires);
    return oauthPage(true, `${PLATFORMS[platform].name} verbunden`, `${list.map((a) => esc(a.name || a.handle)).join(', ')}`);
  } catch (e) {
    log('error', `Anmeldung ${PLATFORMS[platform].name}: ${e.message}`, platform);
    return oauthPage(false, 'Anmeldung fehlgeschlagen', esc(e.message));
  }
}

// ------------------------------------------------------------------ Routen
const routes = [];
const route = (method, pattern, fn) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, fn });
};

route('GET', '/api/state', () => {
  const s = getSettings();
  return {
    version: '1.0.0',
    settings: publicSettings(s),
    ai: aiAvailable(),
    counts: {
      accounts: db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE active = 1').get().n,
      newComments: db.prepare("SELECT COUNT(*) AS n FROM comments WHERE status = 'new'").get().n,
      scheduled: db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status IN ('scheduled','queued')").get().n,
      failed: db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status IN ('failed','partial')").get().n,
      drafts: db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status = 'draft'").get().n,
    },
  };
});
route('PUT', '/api/settings', async (req) => {
  const b = await readJson(req);
  const allowed = ['theme', 'palette', 'animations', 'timezone', 'publicBaseUrl', 'oauthBaseUrl', 'aiKey', 'aiModel', 'aiTone', 'aiAutoReply', 'autoReplyEnabled',
    'queueEnabled', 'recycleEvergreen', 'statsIntervalMin', 'commentsIntervalMin', 'defaultHashtags', 'signature', 'setupDone', 'sidebarCollapsed'];
  const patch = {};
  for (const k of allowed) if (b[k] !== undefined) patch[k] = b[k];
  if (patch.aiKey === '') delete patch.aiKey; // leeres Feld = Schlüssel behalten
  if (b.aiKeyClear) patch.aiKey = '';
  Object.assign(patch, mediaHostPatch(b));
  const s = setSettings(patch);
  return { settings: publicSettings(s) };
});
// Medienablage (SFTP) prüfen: Testdatei hochladen, öffentlich abrufen, löschen
route('POST', '/api/settings/mediahost-test', async () => {
  try { await testMediaHost(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
});
// Geheimnisse nie an die Oberfläche geben
function publicSettings(s) {
  return { ...s, aiKey: undefined, aiKeySet: !!s.aiKey, sftpPassEnc: undefined, sftpPending: undefined, sftpPassSet: !!s.sftpPassEnc, mediaHostReady: mediaHostConfigured() };
}

// Plattformen & Konten
route('GET', '/api/platforms', () => ({
  order: PLATFORM_ORDER,
  formats: FORMATS,
  platforms: Object.fromEntries(PLATFORM_ORDER.map((id) => {
    const p = PLATFORMS[id];
    const app = getApp(id);
    return [id, { ...p, id, appConfigured: p.auth === 'oauth2' ? appConfigured(id) : true, appClientId: app?.client_id || '', redirectUri: p.auth === 'oauth2' ? redirectUri(id) : null }];
  })),
}));
route('PUT', '/api/platforms/:id/app', async (req, { id }) => {
  if (!PLATFORMS[id]) notFound();
  const b = await readJson(req);
  setApp(id, b);
  return { ok: true, appConfigured: appConfigured(id) };
});
route('GET', '/api/accounts', () => db.prepare('SELECT * FROM accounts ORDER BY active DESC, platform, name').all().map(shapeAccount));
route('POST', '/api/accounts/connect/:platform', (req, { platform }) => startOAuth(platform));
route('POST', '/api/accounts/login/:platform', async (req, { platform }) => {
  const p = PLATFORMS[platform];
  if (!p || p.auth !== 'credentials') bad('Diese Plattform wird per Anmeldung im Browser verbunden.');
  const b = await readJson(req);
  const ad = await adapter(platform);
  const { credentials, expires } = await ad.login({ fields: b.fields || {} });
  const list = await ad.accounts({ app: {}, credentials });
  return { ids: storeAccounts(platform, list, credentials, expires) };
});
route('PATCH', '/api/accounts/:id', async (req, { id }) => {
  const b = await readJson(req);
  for (const k of ['active', 'color', 'name']) if (b[k] !== undefined) db.prepare(`UPDATE accounts SET ${k} = ? WHERE id = ?`).run(k === 'active' ? (b[k] ? 1 : 0) : b[k], id);
  emit('accounts', {});
  return { ok: true };
});
route('DELETE', '/api/accounts/:id', (req, { id }) => {
  const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!a) notFound();
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  log('account', `${PLATFORMS[a.platform]?.name}: „${a.name}“ getrennt`, a.platform);
  emit('accounts', {});
  return { ok: true };
});
route('POST', '/api/accounts/:id/sync', async (req, { id }) => {
  const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!a) notFound();
  if (a.demo) return { ok: true, demo: true };
  await syncStats(a);
  const added = await syncComments(a).catch(() => 0);
  emit('stats');
  return { ok: true, added };
});
route('GET', '/api/accounts/:id/tiktok-info', async (req, { id }) => {
  const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!a || a.platform !== 'tiktok') notFound();
  if (a.demo) return { nickname: a.name, privacy_level_options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'] };
  return withAccount(a, (ad, ctx) => ad.creatorInfo(ctx));
});
route('GET', '/api/accounts/:id/boards', async (req, { id }) => {
  const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!a) notFound();
  if (a.demo) return [{ id: 'demo-1', name: 'Inspiration' }, { id: 'demo-2', name: 'Rezepte' }, { id: 'demo-3', name: 'Reisen' }];
  return withAccount(a, (ad, ctx) => (ad.boards ? ad.boards(ctx) : []));
});

// Mediathek
route('GET', '/api/media', (req, p, q) => {
  const where = [], args = [];
  if (q.get('type')) { where.push('type = ?'); args.push(q.get('type')); }
  if (q.get('q')) { where.push('(title LIKE ? OR caption LIKE ? OR tags LIKE ? OR original_name LIKE ?)'); const v = `%${q.get('q')}%`; args.push(v, v, v, v); }
  if (q.get('tag')) { where.push('tags LIKE ?'); args.push(`%"${q.get('tag')}"%`); }
  if (q.get('favorite')) where.push('favorite = 1');
  if (q.get('unused')) where.push('used_count = 0');
  const order = { new: 'created_at DESC', old: 'created_at ASC', name: 'title COLLATE NOCASE', used: 'used_count DESC', size: 'size DESC' }[q.get('sort')] || 'created_at DESC';
  return db.prepare(`SELECT * FROM media ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`).all(...args).map((r) => { const { path: _p, ...m } = shapeMedia(r); return m; });
});
route('POST', '/api/media/upload', async (req) => {
  const name = decodeURIComponent(req.headers['x-filename'] || 'datei');
  const tags = J(decodeURIComponent(req.headers['x-tags'] || ''), []);
  const m = await importStream(req, name, { tags });
  log('import', `„${name}“ hochgeladen`);
  const { path: _p, ...out } = m;
  return out;
});
route('POST', '/api/media/import-folder', async (req) => {
  const b = await readJson(req);
  if (!b.path || !fs.existsSync(b.path)) bad('Ordner nicht gefunden');
  return importFolder(b.path, { recursive: b.recursive !== false, tags: b.tags || [] });
});
route('GET', '/api/fs', (req, p, q) => listDir(q.get('path')));
route('PATCH', '/api/media/:id', async (req, { id }) => {
  const b = await readJson(req);
  for (const k of ['title', 'caption', 'favorite', 'evergreen']) if (b[k] !== undefined) db.prepare(`UPDATE media SET ${k} = ? WHERE id = ?`).run(typeof b[k] === 'boolean' ? (b[k] ? 1 : 0) : b[k], id);
  if (b.tags !== undefined) db.prepare('UPDATE media SET tags = ? WHERE id = ?').run(JSON.stringify(b.tags), id);
  const { path: _p, ...m } = getMedia(Number(id));
  return m;
});
route('DELETE', '/api/media/:id', (req, { id }) => { deleteMedia(Number(id)); return { ok: true }; });
route('GET', '/api/media-tags', () => {
  const set = new Map();
  for (const r of db.prepare('SELECT tags FROM media').all()) for (const t of J(r.tags, [])) set.set(t, (set.get(t) || 0) + 1);
  return [...set].sort((a, b) => b[1] - a[1]).map(([tag, n]) => ({ tag, n }));
});

// Beiträge
route('GET', '/api/posts', (req, p, q) => {
  const where = [], args = [];
  const st = q.get('status');
  if (st === 'planned') where.push("status IN ('scheduled','queued')");
  else if (st === 'problems') where.push("status IN ('failed','partial')");
  else if (st) { where.push('status = ?'); args.push(st); }
  if (q.get('from')) { where.push('COALESCE(scheduled_at, published_at, created_at) >= ?'); args.push(Number(q.get('from'))); }
  if (q.get('to')) { where.push('COALESCE(scheduled_at, published_at, created_at) < ?'); args.push(Number(q.get('to'))); }
  if (q.get('q')) { where.push('(title LIKE ? OR caption LIKE ?)'); args.push(`%${q.get('q')}%`, `%${q.get('q')}%`); }
  if (q.get('platform')) { where.push('id IN (SELECT post_id FROM post_targets t JOIN accounts a ON a.id = t.account_id WHERE a.platform = ?)'); args.push(q.get('platform')); }
  const order = st === 'planned' || st === 'queued' || st === 'scheduled' ? 'scheduled_at ASC' : 'COALESCE(published_at, scheduled_at, updated_at) DESC';
  const limit = Math.min(Number(q.get('limit')) || 300, 1000);
  return db.prepare(`SELECT * FROM posts ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ${limit}`).all(...args).map((x) => shapePost(x));
});
route('GET', '/api/posts/:id', (req, { id }) => {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) notFound('Beitrag nicht gefunden');
  return shapePost(p);
});
route('POST', '/api/posts', async (req) => {
  const b = await readJson(req);
  const id = savePost(null, b);
  applyAction(id, b);
  return shapePost(db.prepare('SELECT * FROM posts WHERE id = ?').get(id));
});
route('PUT', '/api/posts/:id', async (req, { id }) => {
  const b = await readJson(req);
  savePost(Number(id), b);
  applyAction(Number(id), b);
  return shapePost(db.prepare('SELECT * FROM posts WHERE id = ?').get(id));
});
route('DELETE', '/api/posts/:id', (req, { id }) => {
  const p = db.prepare('SELECT status FROM posts WHERE id = ?').get(id);
  db.prepare('DELETE FROM posts WHERE id = ?').run(id);
  if (p?.status === 'queued') reflowQueue();
  emit('post', { id: Number(id) });
  return { ok: true };
});
route('POST', '/api/posts/:id/publish', (req, { id }) => { applyAction(Number(id), { action: 'now' }); return { ok: true }; });
route('POST', '/api/posts/:id/retry', (req, { id }) => { publishPost(Number(id), { onlyFailed: true }).catch(() => {}); return { ok: true }; });
route('POST', '/api/posts/:id/duplicate', (req, { id }) => {
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) notFound();
  const targets = db.prepare('SELECT account_id, format, options FROM post_targets WHERE post_id = ?').all(id).map((t) => ({ ...t, options: J(t.options, {}) }));
  const nid = savePost(null, { ...p, media: J(p.media, []), overrides: J(p.overrides, {}), targets, title: p.title ? `${p.title} (Kopie)` : '' });
  return shapePost(db.prepare('SELECT * FROM posts WHERE id = ?').get(nid));
});
route('PATCH', '/api/posts/:id/schedule', async (req, { id }) => {
  const b = await readJson(req);
  const t = Number(b.scheduled_at);
  if (!t) bad('Zeitpunkt fehlt');
  const p = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
  if (!p) notFound();
  if (['published', 'publishing'].includes(p.status)) bad('Bereits veröffentlicht');
  db.prepare("UPDATE posts SET scheduled_at = ?, status = CASE WHEN status IN ('draft','failed') THEN 'scheduled' WHEN status = 'queued' THEN 'scheduled' ELSE status END, updated_at = ? WHERE id = ?").run(t, Date.now(), id);
  emit('post', { id: Number(id) });
  return { ok: true };
});
route('POST', '/api/posts/validate', async (req) => {
  const b = await readJson(req);
  const post = { ...b, overrides: JSON.stringify(b.overrides || {}) };
  const mediaRows = (b.media || []).map(Number).map(getMedia).filter(Boolean);
  const out = {};
  for (const t of b.targets || []) {
    const a = db.prepare('SELECT * FROM accounts WHERE id = ?').get(t.account_id);
    if (!a) continue;
    out[t.account_id] = { problems: validateTarget(post, { ...t, options: JSON.stringify(t.options || {}) }, a, mediaRows), caption: captionFor(post, a.platform, t.options || {}) };
  }
  return out;
});
route('POST', '/api/import/plan', async (req) => importPlan(await readJson(req)));

// Zeitplan & Warteschlange
route('GET', '/api/slots', () => db.prepare('SELECT * FROM slots ORDER BY weekday, time').all().map((s) => ({ ...s, accounts: J(s.accounts, []) })));
route('PUT', '/api/slots', async (req) => {
  const b = await readJson(req);
  tx(() => {
    db.prepare('DELETE FROM slots').run();
    const ins = db.prepare('INSERT INTO slots (weekday, time, accounts, active) VALUES (?, ?, ?, ?)');
    for (const s of b.slots || []) {
      if (!/^\d{1,2}:\d{2}$/.test(s.time) || s.weekday < 0 || s.weekday > 6) continue;
      ins.run(Number(s.weekday), s.time.padStart(5, '0'), JSON.stringify(s.accounts || []), s.active === false ? 0 : 1);
    }
  });
  reflowQueue();
  emit('post', {});
  return { ok: true };
});
route('GET', '/api/queue', () => {
  const posts = db.prepare("SELECT * FROM posts WHERE status = 'queued' ORDER BY scheduled_at ASC").all().map((p) => shapePost(p));
  const next = [];
  let after = Date.now();
  for (let i = 0; i < 10; i++) { const t = nextSlotTime(after); if (!t) break; next.push(t); after = t; }
  return { posts, nextFree: next };
});
route('POST', '/api/queue/reflow', () => { reflowQueue(); emit('post', {}); return { ok: true }; });
route('POST', '/api/queue/move', async (req) => {
  // Reihenfolge ändern: ids in neuer Reihenfolge, Zeiten werden getauscht
  const b = await readJson(req);
  const ids = (b.ids || []).map(Number);
  const times = db.prepare(`SELECT scheduled_at FROM posts WHERE id IN (${ids.map(() => '?').join(',') || 'NULL'}) ORDER BY scheduled_at`).all(...ids).map((r) => r.scheduled_at);
  tx(() => ids.forEach((id, i) => db.prepare('UPDATE posts SET scheduled_at = ? WHERE id = ?').run(times[i], id)));
  emit('post', {});
  return { ok: true };
});
route('POST', '/api/queue/fill', async (req) => fillQueue(await readJson(req)));

// Kommentare
route('GET', '/api/comments', (req, p, q) => {
  const where = [], args = [];
  const st = q.get('status');
  if (st === 'open') where.push("c.status IN ('new','read')");
  else if (st) { where.push('c.status = ?'); args.push(st); }
  if (q.get('platform')) { where.push('a.platform = ?'); args.push(q.get('platform')); }
  if (q.get('account')) { where.push('c.account_id = ?'); args.push(Number(q.get('account'))); }
  if (q.get('sentiment')) { where.push('c.sentiment = ?'); args.push(q.get('sentiment')); }
  if (q.get('q')) { where.push('(c.text LIKE ? OR c.author LIKE ?)'); args.push(`%${q.get('q')}%`, `%${q.get('q')}%`); }
  return db.prepare(`SELECT c.*, a.platform, a.name AS account_name, a.avatar AS account_avatar FROM comments c JOIN accounts a ON a.id = c.account_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.created_at DESC LIMIT 500`).all(...args);
});
route('PATCH', '/api/comments/:id', async (req, { id }) => {
  const b = await readJson(req);
  if (b.status) db.prepare('UPDATE comments SET status = ? WHERE id = ?').run(b.status, id);
  emit('comment', { id: Number(id) });
  return { ok: true };
});
route('POST', '/api/comments/read-all', () => { db.prepare("UPDATE comments SET status = 'read' WHERE status = 'new'").run(); emit('comment', {}); return { ok: true }; });
route('POST', '/api/comments/:id/reply', async (req, { id }) => {
  const b = await readJson(req);
  if (!String(b.text || '').trim()) bad('Bitte eine Antwort schreiben.');
  return replyToComment(Number(id), String(b.text).trim(), b.by || 'manual');
});
route('POST', '/api/comments/:id/suggest', async (req, { id }) => {
  const b = await readJson(req);
  const c = db.prepare('SELECT c.*, a.platform FROM comments c JOIN accounts a ON a.id = c.account_id WHERE c.id = ?').get(id);
  if (!c) notFound();
  return { text: await suggestReply({ comment: c, postTitle: c.post_title, platform: c.platform, extra: b.hint || '' }) };
});
route('POST', '/api/comments/sync', async () => {
  let added = 0;
  for (const a of db.prepare("SELECT * FROM accounts WHERE active = 1 AND demo = 0 AND status != 'expired'").all()) added += await syncComments(a).catch(() => 0);
  return { added };
});

// Regeln
const shapeRule = (r) => ({ ...r, platforms: J(r.platforms, []), keywords: J(r.keywords, []) });
route('GET', '/api/rules', () => db.prepare('SELECT * FROM rules ORDER BY id').all().map(shapeRule));
function saveRule(id, b) {
  const vals = [b.name || 'Neue Regel', b.active === false ? 0 : 1, JSON.stringify(b.platforms || []), b.match_type || 'keywords', JSON.stringify(b.keywords || []), b.action || 'reply', b.reply_text || '', Number(b.delay_min) || 0];
  if (id) db.prepare('UPDATE rules SET name = ?, active = ?, platforms = ?, match_type = ?, keywords = ?, action = ?, reply_text = ?, delay_min = ? WHERE id = ?').run(...vals, id);
  else id = Number(db.prepare('INSERT INTO rules (name, active, platforms, match_type, keywords, action, reply_text, delay_min, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...vals, Date.now()).lastInsertRowid);
  return shapeRule(db.prepare('SELECT * FROM rules WHERE id = ?').get(id));
}
route('POST', '/api/rules', async (req) => saveRule(null, await readJson(req)));
route('PUT', '/api/rules/:id', async (req, { id }) => saveRule(Number(id), await readJson(req)));
route('DELETE', '/api/rules/:id', (req, { id }) => { db.prepare('DELETE FROM rules WHERE id = ?').run(id); return { ok: true }; });
route('POST', '/api/rules/test', async (req) => {
  const b = await readJson(req);
  const r = { ...b.rule, platforms: JSON.stringify(b.rule?.platforms || []), keywords: JSON.stringify(b.rule?.keywords || []) };
  return { match: ruleMatches(r, { text: b.text || '' }, b.platform || '') };
});

// Statistiken
route('GET', '/api/stats/overview', (req, p, q) => overview(Math.min(Math.max(Number(q.get('days')) || 30, 7), 365)));
route('GET', '/api/stats/account/:id', (req, { id }, q) => accountDetail(Number(id), Math.min(Math.max(Number(q.get('days')) || 30, 7), 365)));
route('GET', '/api/activity', (req, p, q) => db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT ?').all(Math.min(Number(q.get('limit')) || 100, 1000)));
route('POST', '/api/sync', async () => { await syncNow(); return { ok: true }; });

// KI
route('POST', '/api/ai/caption', async (req) => {
  const b = await readJson(req);
  return { text: await improveCaption({ text: b.text || '', platforms: b.platforms || [], goal: b.goal || 'verbessern' }) };
});

// Beispieldaten
route('POST', '/api/demo', async (req) => {
  const b = await readJson(req);
  await setDemo(!!b.on);
  emit('accounts', {});
  emit('stats');
  return { ok: true };
});

// ------------------------------------------------------------------ Server
function localHost(req) {
  const h = String(req.headers.host || '');
  return h === `${HOST}:${PORT}` || h === `localhost:${PORT}`;
}

function indexHtml() {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  return html.replace('</head>', `<script>window.CONPOST_TOKEN=${JSON.stringify(ACCESS_TOKEN)}</script>\n</head>`);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE_URL);
  const p = decodeURIComponent(url.pathname);
  try {
    // Öffentlich erreichbar (auch über eine Weiterleitung von außen): signierte Medien und OAuth-Rückkehr
    if (p.startsWith('/pub/')) {
      const [, , sig, file] = p.split('/');
      if (!file || file.includes('..') || signMedia(file) !== sig) return send(res, 403, 'Verboten');
      return serveFile(req, res, path.join(MEDIA_DIR, file), { cache: true });
    }
    if (p.startsWith('/oauth/callback/')) {
      const platform = p.split('/')[3];
      const html = await finishOAuth(platform, url.searchParams);
      return send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8' });
    }
    // Alles andere nur lokal
    if (!localHost(req)) return send(res, 403, 'Conpost ist nur auf diesem Rechner erreichbar.');

    if (p.startsWith('/api/')) {
      if (p === '/api/events') {
        if (url.searchParams.get('t') !== ACCESS_TOKEN) return send(res, 401, { error: 'Nicht berechtigt' });
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write('retry: 3000\n\n');
        const on = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
        events.on('event', on);
        const ping = setInterval(() => res.write(': ping\n\n'), 25000);
        req.on('close', () => { events.off('event', on); clearInterval(ping); });
        return;
      }
      if (req.headers['x-conpost-token'] !== ACCESS_TOKEN) return send(res, 401, { error: 'Nicht berechtigt' });
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(p);
        if (!m) continue;
        const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        const out = await r.fn(req, params, url.searchParams);
        return send(res, 200, out ?? { ok: true });
      }
      return send(res, 404, { error: 'Unbekannte Anfrage' });
    }
    if (p === '/' || p === '/index.html') return send(res, 200, indexHtml(), { 'Content-Type': 'text/html; charset=utf-8' });
    if (p.startsWith('/media/')) return serveFile(req, res, path.join(MEDIA_DIR, path.basename(p)));
    if (p.startsWith('/thumbs/')) return serveFile(req, res, path.join(THUMB_DIR, path.basename(p)), { cache: true });
    if (p.startsWith('/fonts/')) {
      const [, , fam, file] = p.split('/');
      if (FONTS[fam] && file && !file.includes('..')) return serveFile(req, res, path.join(FONTS[fam], file), { cache: true });
      return send(res, 404, 'Nicht gefunden');
    }
    if (p.startsWith('/assets/')) return serveFile(req, res, path.join(APP_DIR, 'assets', path.basename(p)), { cache: true });
    const file = path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUBLIC)) return send(res, 403, 'Verboten');
    return serveFile(req, res, file);
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 600 ? e.status : (e.authExpired ? 401 : 500);
    if (status >= 500) console.error(new Date().toISOString(), req.method, p, e);
    if (!res.headersSent) send(res, status === 401 && e.authExpired ? 409 : status, { error: e.message || 'Unbekannter Fehler' });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`${new Date().toISOString()} Conpost läuft auf ${BASE_URL}`);
  startEngine();
});
process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
