// Gemeinsame HTTP-Helfer für die Plattform-Anbindungen
import fs from 'node:fs';

export class PlatformError extends Error {
  constructor(message, { status = 0, code = '', authExpired = false, data = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.authExpired = authExpired;
    this.data = data;
  }
}

function pickMessage(data, fallback) {
  if (!data) return fallback;
  if (typeof data === 'string') return data.slice(0, 300) || fallback;
  return (
    data.error?.message || data.error_description || data.message || data.detail || data.title ||
    (typeof data.error === 'string' ? data.error : '') ||
    data.errors?.[0]?.message || data.errors?.[0]?.detail || data.description || fallback
  );
}

// Allgemeiner Aufruf. body: Objekt → JSON, URLSearchParams → Formular, FormData → multipart, Buffer → roh.
export async function request(url, { method = 'GET', headers = {}, query, body, json = true, timeout = 120000 } = {}) {
  if (query) {
    const u = new URL(url);
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    url = u.toString();
  }
  const h = { 'User-Agent': 'Conpost/1.0', ...headers };
  let b = body;
  if (body && !(body instanceof URLSearchParams) && !(body instanceof FormData) && !Buffer.isBuffer(body) && !(body instanceof Uint8Array) && typeof body === 'object') {
    b = JSON.stringify(body);
    if (!Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) h['Content-Type'] = 'application/json';
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  let res;
  try {
    res = await fetch(url, { method, headers: h, body: b, signal: ctl.signal, redirect: 'follow' });
  } catch (e) {
    throw new PlatformError(e.name === 'AbortError' ? 'Zeitüberschreitung bei der Plattform' : `Keine Verbindung: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data = text;
  if (json) { try { data = text ? JSON.parse(text) : {}; } catch { data = text; } }
  if (!res.ok || (data && typeof data === 'object' && data.error && (data.error.code || data.error.message) && res.status >= 400)) {
    const msg = pickMessage(data, `Fehler ${res.status}`);
    throw new PlatformError(msg, { status: res.status, authExpired: res.status === 401, data });
  }
  return { status: res.status, headers: res.headers, data };
}

export const get = async (url, opts = {}) => (await request(url, { ...opts, method: 'GET' })).data;
export const post = async (url, body, opts = {}) => (await request(url, { ...opts, method: 'POST', body })).data;
export const form = (obj) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null) p.set(k, String(v));
  return p;
};

// Datei als Blob für FormData
export function fileBlob(filePath, mime) {
  return new Blob([fs.readFileSync(filePath)], { type: mime || 'application/octet-stream' });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wiederholt fn, bis sie einen Wert ≠ undefined liefert (z. B. Verarbeitung eines Videos abwarten)
export async function poll(fn, { every = 3000, max = 100 } = {}) {
  for (let i = 0; i < max; i++) {
    const r = await fn(i);
    if (r !== undefined) return r;
    await sleep(every);
  }
  throw new PlatformError('Die Plattform hat die Verarbeitung nicht rechtzeitig abgeschlossen.');
}

export const basicAuth = (id, secret) => 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64');
