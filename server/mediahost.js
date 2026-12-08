// Medienablage per SFTP (z. B. ein Strato-Ordner mit eigener Subdomain).
// Instagram, Threads und TikTok-Fotos holen Bilder/Videos selbst über eine öffentliche Adresse ab.
// Conpost legt die Datei dafür kurz in den Ordner und löscht sie nach dem Veröffentlichen wieder.
// Benutzt das System-Programm `sftp` (OpenSSH); das Passwort wird über SSH_ASKPASS aus einer
// Umgebungsvariable übergeben und liegt nie im Klartext auf der Platte.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { getSettings, setSettings, log } from './db.js';
import { encrypt, decrypt } from './secrets.js';
import { CONFIG_DIR, CACHE_DIR, MEDIA_DIR } from './paths.js';

const ASKPASS = path.join(CONFIG_DIR, 'sftp-askpass.sh');
const KNOWN_HOSTS = path.join(CONFIG_DIR, 'sftp_known_hosts');

function config() {
  const s = getSettings();
  return {
    host: String(s.sftpHost || '').trim(),
    port: Number(s.sftpPort) || 22,
    user: String(s.sftpUser || '').trim(),
    pass: decrypt(s.sftpPassEnc || ''),
    baseUrl: String(s.sftpBaseUrl || '').trim().replace(/\/+$/, ''),
  };
}

export function mediaHostConfigured() {
  const c = config();
  return !!(c.host && c.user && c.pass && /^https:\/\//.test(c.baseUrl));
}

// Einstellungen speichern: leeres Passwortfeld = Passwort behalten
export function mediaHostPatch(b) {
  const patch = {};
  for (const k of ['sftpHost', 'sftpPort', 'sftpUser', 'sftpBaseUrl']) if (b[k] !== undefined) patch[k] = String(b[k]).trim();
  if (b.sftpPass) patch.sftpPassEnc = encrypt(String(b.sftpPass));
  if (b.sftpClear) Object.assign(patch, { sftpHost: '', sftpPort: '', sftpUser: '', sftpBaseUrl: '', sftpPassEnc: '' });
  return patch;
}

function ensureAskpass() {
  const body = '#!/bin/sh\nprintf \'%s\\n\' "$CONPOST_SFTP_PW"\n';
  try { if (fs.readFileSync(ASKPASS, 'utf8') === body) return; } catch {}
  fs.writeFileSync(ASKPASS, body, { mode: 0o700 });
  fs.chmodSync(ASKPASS, 0o700);
}

const q = (s) => `"${String(s).replace(/(["\\])/g, '\\$1')}"`;

// Führt SFTP-Befehle aus. `-b` schaltet sonst die Passwort-Anmeldung ab, daher BatchMode=no.
function runSftp(commands, { timeout = 15 * 60000 } = {}) {
  const c = config();
  if (!c.host || !c.user || !c.pass) return Promise.reject(new Error('Medienablage ist nicht eingerichtet (Einstellungen → Medienablage).'));
  ensureAskpass();
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const batch = path.join(CACHE_DIR, `sftp-${crypto.randomBytes(6).toString('hex')}.txt`);
  fs.writeFileSync(batch, commands.join('\n') + '\n', { mode: 0o600 });
  return new Promise((resolve, reject) => {
    const args = ['-o', 'BatchMode=no', '-o', 'PubkeyAuthentication=no', '-o', 'PreferredAuthentications=password,keyboard-interactive',
      '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${KNOWN_HOSTS}`, '-o', 'ConnectTimeout=20',
      '-P', String(c.port), '-b', batch, `${c.user}@${c.host}`];
    const child = spawn('sftp', args, {
      env: { ...process.env, SSH_ASKPASS: ASKPASS, SSH_ASKPASS_REQUIRE: 'force', CONPOST_SFTP_PW: c.pass, DISPLAY: process.env.DISPLAY || ':0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('error', (e) => { clearTimeout(timer); fs.rm(batch, () => {}); reject(new Error(`sftp konnte nicht gestartet werden: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      fs.rm(batch, () => {});
      if (code === 0) return resolve(out);
      const msg = /Permission denied/i.test(out) ? 'Anmeldung abgelehnt – Benutzer oder Passwort prüfen'
        : /Could not resolve|Name or service not known/i.test(out) ? 'Server nicht gefunden – Host prüfen'
          : (out.split('\n').map((l) => l.trim()).filter((l) => l && !/hostkeys_prove|^sftp>/.test(l)).pop() || `Fehlercode ${code}`);
      reject(new Error(`Medienablage: ${msg}`));
    });
  });
}

export const mediaHostBaseUrl = () => config().baseUrl;

// ---- Rückkehr-Seite für Anmeldungen, die nur https-Adressen erlauben (z. B. Threads).
// Die Seite liegt dauerhaft in der Medienablage und leitet den Anmeldecode sofort an Conpost
// auf diesem Rechner weiter. Hochgeladen wird nur, wenn sich der Inhalt geändert hat.
export const bridgeName = (platform) => `oauth-${platform}.html`;

export async function ensureBridge(platform, target) {
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer"><title>Conpost</title></head>
<body style="background:#07061a;color:#f4f2ff;font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0">
<p>Weiter zu Conpost …</p>
<script>location.replace(${JSON.stringify(target)} + location.search);</script>
</body></html>
`;
  const hash = crypto.createHash('sha256').update(html).digest('hex');
  const done = getSettings().sftpBridges || {};
  if (done[platform] === hash) return;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const local = path.join(CACHE_DIR, bridgeName(platform));
  fs.writeFileSync(local, html);
  try {
    await runSftp([`put ${q(local)} ${q(bridgeName(platform))}`, `chmod 644 ${q(bridgeName(platform))}`], { timeout: 120000 });
  } finally {
    fs.rm(local, () => {});
  }
  setSettings({ sftpBridges: { ...(getSettings().sftpBridges || {}), [platform]: hash } });
}

// ---- Liste der hochgeladenen Dateien, die noch gelöscht werden müssen (übersteht Neustarts)
const pending = () => (Array.isArray(getSettings().sftpPending) ? getSettings().sftpPending : []);
const setPending = (list) => setSettings({ sftpPending: list });

// Legt Medien in die Ablage. Gibt Map(media.id → öffentliche Adresse) und die Dateinamen zurück.
export async function stageMedia(mediaRows) {
  const c = config();
  const items = mediaRows.filter((m) => m?.file && !m.demo).map((m) => ({
    m, name: `${crypto.randomBytes(8).toString('hex')}-${m.file}`, local: m.path || path.join(MEDIA_DIR, m.file),
  }));
  if (!items.length) return { urls: new Map(), names: [] };
  setPending([...pending(), ...items.map((i) => ({ name: i.name, at: Date.now() }))]);
  await runSftp(items.flatMap((i) => [`put ${q(i.local)} ${q(i.name)}`, `chmod 644 ${q(i.name)}`]));
  const urls = new Map(items.map((i) => [i.m.id, `${c.baseUrl}/${encodeURIComponent(i.name)}`]));
  return { urls, names: items.map((i) => i.name) };
}

// Löscht Dateien aus der Ablage; was nicht klappt, bleibt vorgemerkt und wird später erneut versucht.
export async function unstage(names) {
  if (!names?.length) return;
  try {
    await runSftp(names.map((n) => `-rm ${q(n)}`), { timeout: 120000 });
    const done = new Set(names);
    setPending(pending().filter((p) => !done.has(p.name)));
  } catch (e) {
    log('error', `Medienablage: Dateien konnten nicht gelöscht werden (${e.message}) – neuer Versuch später`);
  }
}

// Übrig gebliebene Dateien (z. B. nach Absturz) nach 30 Minuten löschen
export async function cleanupStale() {
  if (!mediaHostConfigured()) return;
  const old = pending().filter((p) => Date.now() - p.at > 30 * 60000).map((p) => p.name);
  if (old.length) await unstage(old);
}

// Verbindung prüfen: Testdatei hochladen, über die öffentliche Adresse abrufen, wieder löschen
export async function testMediaHost() {
  const c = config();
  if (!mediaHostConfigured()) throw new Error('Bitte Server, Benutzer, Passwort und eine https-Adresse eintragen.');
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const name = `conpost-test-${crypto.randomBytes(4).toString('hex')}.txt`;
  const local = path.join(CACHE_DIR, name);
  const token = crypto.randomBytes(8).toString('hex');
  fs.writeFileSync(local, token);
  try {
    await runSftp([`put ${q(local)} ${q(name)}`, `chmod 644 ${q(name)}`], { timeout: 60000 });
    let ok = false; let status = 0;
    try {
      const r = await fetch(`${c.baseUrl}/${name}`, { signal: AbortSignal.timeout(15000) });
      status = r.status;
      ok = r.ok && (await r.text()).trim() === token;
    } catch (e) { status = e.message; }
    await runSftp([`-rm ${q(name)}`], { timeout: 60000 }).catch(() => {});
    if (!ok) throw new Error(`Hochladen klappt, aber die Datei ist unter ${c.baseUrl}/ nicht abrufbar (Antwort: ${status}). Zeigt die Adresse auf den Ordner?`);
    return { ok: true };
  } finally {
    fs.rm(local, () => {});
  }
}
