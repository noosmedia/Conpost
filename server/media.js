// Mediathek: Import, Metadaten (ffprobe), Vorschaubilder (ffmpeg), öffentliche Links
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { db, J, getSettings, log } from './db.js';
import { MEDIA_DIR, THUMB_DIR, KEY_FILE } from './paths.js';

const run = promisify(execFile);

export const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.avif'];
export const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'];
const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.heic': 'image/heic', '.avif': 'image/avif',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
};
export const mimeOf = (f) => MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
export const typeOf = (f) => {
  const e = path.extname(f).toLowerCase();
  if (IMAGE_EXT.includes(e)) return 'image';
  if (VIDEO_EXT.includes(e)) return 'video';
  return null;
};

function safeName(name) {
  const ext = path.extname(name).toLowerCase();
  const base = path.basename(name, path.extname(name)).replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/-+/g, '-').slice(0, 60) || 'datei';
  return `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}-${base}${ext}`;
}

async function probe(file) {
  try {
    const { stdout } = await run('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', file], { maxBuffer: 8 * 1024 * 1024 });
    const j = JSON.parse(stdout);
    const v = (j.streams || []).find((s) => s.codec_type === 'video');
    let w = v?.width || null, h = v?.height || null;
    // gedrehte Handy-Videos
    const rot = Number(v?.tags?.rotate || v?.side_data_list?.find((s) => s.rotation != null)?.rotation || 0);
    if (Math.abs(rot) === 90 || Math.abs(rot) === 270) [w, h] = [h, w];
    return { width: w, height: h, duration: j.format?.duration ? Number(j.format.duration) : null };
  } catch {
    return { width: null, height: null, duration: null };
  }
}

async function makeThumb(file, type, duration) {
  const out = path.join(THUMB_DIR, path.basename(file).replace(/\.[^.]+$/, '') + '.jpg');
  try {
    const args = type === 'video'
      ? ['-y', '-ss', String(Math.min(1.5, (duration || 2) / 3)), '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', out]
      : ['-y', '-i', file, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', out];
    await run('ffmpeg', args, { timeout: 60000 });
    return fs.existsSync(out) ? path.basename(out) : null;
  } catch {
    return null;
  }
}

// Registriert eine Datei, die bereits im Medienordner liegt.
export async function registerFile(file, { originalName, title, caption, tags = [], folder = null } = {}) {
  const full = path.join(MEDIA_DIR, file);
  const type = typeOf(file);
  if (!type) throw new Error('Dateityp wird nicht unterstützt (Bilder oder Videos).');
  const st = fs.statSync(full);
  const p = await probe(full);
  const thumb = await makeThumb(full, type, p.duration);
  const r = db.prepare(`INSERT INTO media (file, original_name, type, mime, size, width, height, duration, thumb, title, caption, tags, folder, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    file, originalName || file, type, mimeOf(file), st.size, p.width, p.height, p.duration, thumb,
    title || (originalName ? path.basename(originalName, path.extname(originalName)) : file), caption || '', JSON.stringify(tags), folder, Date.now());
  return getMedia(Number(r.lastInsertRowid));
}

// Hochladen (Datenstrom aus der Anfrage)
export async function importStream(req, originalName, extra = {}) {
  if (!typeOf(originalName)) throw new Error(`„${originalName}“: nur Bilder oder Videos.`);
  const file = safeName(originalName);
  const full = path.join(MEDIA_DIR, file);
  await new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(full);
    req.pipe(ws);
    ws.on('finish', resolve);
    ws.on('error', reject);
    req.on('error', reject);
  });
  return registerFile(file, { originalName, ...extra });
}

// Datei von der Festplatte kopieren
export async function importPath(src, extra = {}) {
  const file = safeName(path.basename(src));
  await fs.promises.copyFile(src, path.join(MEDIA_DIR, file));
  return registerFile(file, { originalName: path.basename(src), ...extra });
}

// Ganzen Ordner einlesen (optional mit Unterordnern). Bereits importierte Dateien werden übersprungen.
export async function importFolder(dir, { recursive = true, tags = [] } = {}) {
  const found = [];
  const walk = (d, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory() && recursive && depth < 6) walk(p, depth + 1);
      else if (e.isFile() && typeOf(e.name)) found.push(p);
    }
  };
  walk(dir, 0);
  const known = new Set(db.prepare('SELECT original_name, size FROM media').all().map((r) => `${r.original_name}|${r.size}`));
  const out = { imported: 0, skipped: 0, failed: 0, items: [] };
  for (const p of found) {
    try {
      const st = fs.statSync(p);
      if (known.has(`${path.basename(p)}|${st.size}`)) { out.skipped++; continue; }
      // Text neben der Datei (gleicher Name, .txt) wird als Beschreibung übernommen
      let caption = '';
      const txt = p.replace(/\.[^.]+$/, '.txt');
      if (fs.existsSync(txt)) caption = fs.readFileSync(txt, 'utf8').trim();
      const m = await importPath(p, { caption, tags, folder: path.basename(path.dirname(p)) });
      out.imported++;
      out.items.push(m.id);
    } catch {
      out.failed++;
    }
  }
  log('import', `${out.imported} Dateien aus „${dir}“ importiert`);
  return out;
}

export function getMedia(id) {
  const r = db.prepare('SELECT * FROM media WHERE id = ?').get(id);
  return r ? shapeMedia(r) : null;
}

export function shapeMedia(r) {
  return {
    ...r,
    tags: J(r.tags, []),
    url: `/media/${encodeURIComponent(r.file)}`,
    thumbUrl: r.thumb ? `/thumbs/${encodeURIComponent(r.thumb)}` : (r.type === 'image' ? `/media/${encodeURIComponent(r.file)}` : null),
    path: path.join(MEDIA_DIR, r.file),
  };
}

export function deleteMedia(id) {
  const r = db.prepare('SELECT * FROM media WHERE id = ?').get(id);
  if (!r) return;
  db.prepare('DELETE FROM media WHERE id = ?').run(id);
  if (!r.demo) {
    for (const f of [path.join(MEDIA_DIR, r.file), r.thumb && path.join(THUMB_DIR, r.thumb)]) {
      if (f) fs.promises.unlink(f).catch(() => {});
    }
  }
}

// ---- Öffentliche Links (für Plattformen, die Medien selbst abholen: Instagram, Threads, TikTok-Fotos)
const SIGN_KEY = (() => { try { return fs.readFileSync(KEY_FILE); } catch { return crypto.randomBytes(32); } })();
export const signMedia = (file) => crypto.createHmac('sha256', SIGN_KEY).update('pub:' + file).digest('hex').slice(0, 32);

export function publicMediaUrl(m) {
  const base = String(getSettings().publicBaseUrl || '').trim().replace(/\/+$/, '');
  if (!base || !m?.file) return null;
  return `${base}/pub/${signMedia(m.file)}/${encodeURIComponent(m.file)}`;
}
