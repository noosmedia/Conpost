// Medienablage per SFTP (z. B. ein Strato-Ordner mit eigener Subdomain).
// Instagram, Threads und TikTok-Fotos holen Bilder/Videos selbst über eine öffentliche Adresse ab.
// Conpost legt die Datei dafür kurz in den Ordner und löscht sie nach dem Veröffentlichen wieder.
// SFTP läuft über die JavaScript-Bibliothek ssh2 (gleich unter Linux, Windows und macOS, kein
// externes Programm). Das Passwort liegt nur verschlüsselt in den Einstellungen.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ssh2 from 'ssh2';
import { getSettings, setSettings, log } from './db.js';
import { encrypt, decrypt } from './secrets.js';
import { CONFIG_DIR, CACHE_DIR, MEDIA_DIR } from './paths.js';

// Bekannte Serverschlüssel (wie StrictHostKeyChecking=accept-new: beim ersten Mal merken,
// danach muss der Schlüssel gleich bleiben)
const HOST_KEYS = path.join(CONFIG_DIR, 'sftp_hostkeys.json');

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

function readHostKeys() {
  try { return JSON.parse(fs.readFileSync(HOST_KEYS, 'utf8')); } catch { return {}; }
}

// Prüft den Schlüssel des Servers. Gibt einen Fehlertext zurück, wenn er sich geändert hat.
function checkHostKey(id, key) {
  const fp = 'SHA256:' + crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
  const known = readHostKeys();
  if (!known[id]) {
    known[id] = fp;
    fs.writeFileSync(HOST_KEYS, JSON.stringify(known, null, 2), { mode: 0o600 });
    return null;
  }
  return known[id] === fp ? null : `Der Schlüssel des Servers hat sich geändert (${fp}). Aus Sicherheitsgründen wird nicht verbunden.`;
}

const sftpErr = (op, remote, e) => new Error(`${op} ${remote}: ${e.message || e}`);

// Führt SFTP-Schritte nacheinander aus:
//   { put: lokaler Pfad, to: Name }   Datei hochladen
//   { chmod: Name, mode: 0o644 }       Rechte setzen
//   { rm: Name }                       löschen (Fehler werden ignoriert, wie „-rm“ bei sftp)
function runSftp(steps, { timeout = 15 * 60000 } = {}) {
  const c = config();
  if (!c.host || !c.user || !c.pass) return Promise.reject(new Error('Medienablage ist nicht eingerichtet (Einstellungen → Medienablage).'));
  const id = `${c.host}:${c.port}`;
  return new Promise((resolve, reject) => {
    const conn = new ssh2.Client();
    let hostKeyError = null;
    let finished = false;
    const finish = (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      conn.end();
      if (!err) return resolve();
      const m = String(err.message || err);
      const msg = hostKeyError ? hostKeyError
        : err.level === 'client-authentication' || /authentication/i.test(m) ? 'Anmeldung abgelehnt – Benutzer oder Passwort prüfen'
          : err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN' ? 'Server nicht gefunden – Host prüfen'
            : m;
      reject(new Error(`Medienablage: ${msg}`));
    };
    const timer = setTimeout(() => finish(new Error('Zeitüberschreitung')), timeout);
    conn.on('error', finish);
    conn.on('keyboard-interactive', (name, instr, lang, prompts, answer) => answer(prompts.map(() => c.pass)));
    conn.on('ready', () => {
      conn.sftp(async (err, sftp) => {
        if (err) return finish(err);
        try {
          for (const s of steps) {
            if (s.put) {
              await new Promise((ok, no) => sftp.fastPut(s.put, s.to, (e) => (e ? no(sftpErr('Hochladen', s.to, e)) : ok())));
            } else if (s.chmod) {
              await new Promise((ok, no) => sftp.chmod(s.chmod, s.mode, (e) => (e ? no(sftpErr('Rechte setzen', s.chmod, e)) : ok())));
            } else if (s.rm) {
              await new Promise((ok) => sftp.unlink(s.rm, () => ok()));
            }
          }
          finish();
        } catch (e) { finish(e); }
      });
    });
    conn.connect({
      host: c.host, port: c.port, username: c.user, password: c.pass, tryKeyboard: true, readyTimeout: 20000,
      hostVerifier: (key) => { hostKeyError = checkHostKey(id, key); return !hostKeyError; },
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
    await runSftp([{ put: local, to: bridgeName(platform) }, { chmod: bridgeName(platform), mode: 0o644 }], { timeout: 120000 });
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
  await runSftp(items.flatMap((i) => [{ put: i.local, to: i.name }, { chmod: i.name, mode: 0o644 }]));
  const urls = new Map(items.map((i) => [i.m.id, `${c.baseUrl}/${encodeURIComponent(i.name)}`]));
  return { urls, names: items.map((i) => i.name) };
}

// Löscht Dateien aus der Ablage; was nicht klappt, bleibt vorgemerkt und wird später erneut versucht.
export async function unstage(names) {
  if (!names?.length) return;
  try {
    await runSftp(names.map((n) => ({ rm: n })), { timeout: 120000 });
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
    await runSftp([{ put: local, to: name }, { chmod: name, mode: 0o644 }], { timeout: 60000 });
    let ok = false; let status = 0;
    try {
      const r = await fetch(`${c.baseUrl}/${name}`, { signal: AbortSignal.timeout(15000) });
      status = r.status;
      ok = r.ok && (await r.text()).trim() === token;
    } catch (e) { status = e.message; }
    await runSftp([{ rm: name }], { timeout: 60000 }).catch(() => {});
    if (!ok) throw new Error(`Hochladen klappt, aber die Datei ist unter ${c.baseUrl}/ nicht abrufbar (Antwort: ${status}). Zeigt die Adresse auf den Ordner?`);
    return { ok: true };
  } finally {
    fs.rm(local, () => {});
  }
}
