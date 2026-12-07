// Verwaltung der Plattform-Anbindungen.
//
// SCHNITTSTELLE einer Anbindung (server/platforms/<id>.js, `export default { … }`):
//
//   OAuth2-Plattformen:
//     authUrl({ app, redirectUri, state, codeChallenge })            → String (Anmeldeseite)
//     exchange({ app, code, redirectUri, codeVerifier })             → { credentials, expires }
//     refresh({ app, credentials })                                  → { credentials, expires } | null
//   Zugangsdaten-Plattformen:
//     login({ fields })                                              → { credentials, expires }
//
//   Für alle:
//     accounts({ app, credentials })  → [{ remote_id, name, handle, avatar, kind, meta, credentials? }]
//         (eine Anmeldung kann mehrere Kanäle liefern, z. B. mehrere Facebook-Seiten.
//          `credentials` dort überschreibt die Anmelde-Zugangsdaten für diesen Kanal, z. B. Seiten-Token)
//     publish(ctx, { post, target, media, caption, title })  → { remote_id, remote_url }
//     accountStats(ctx)                → { followers, following, posts, impressions, reach, views, engagement, profile_views }
//     postStats(ctx, target)           → { views, likes, comments, shares, saves, reach }
//     comments(ctx, { targets, since }) → [{ remote_id, remote_post_id, post_title, parent_remote_id,
//                                          author, author_handle, author_avatar, text, created_at, likes }]
//     reply(ctx, { comment, text })    → { remote_id }
//     hide(ctx, { comment })           → true            (optional)
//     boards(ctx)                      → [{ id, name }]  (nur Pinterest)
//
//   ctx = { app, account, credentials, meta, settings, publicUrl(mediaRow) }
//   media = [{ id, path, type: 'image'|'video', mime, width, height, duration, size, url }]
//           url ist die öffentliche Adresse (nur gesetzt, wenn die Medienablage oder eine öffentliche Adresse eingerichtet ist)
//   Fehler: throw new PlatformError(text, { authExpired: true }) wenn die Anmeldung abgelaufen ist.

import { db, J, getSettings } from '../db.js';
import { encrypt, decryptJson } from '../secrets.js';
import { PLATFORMS } from './catalog.js';
import { PlatformError } from './http.js';
import { publicMediaUrl } from '../media.js';

const adapters = {};

export async function adapter(id) {
  if (!PLATFORMS[id]) throw new PlatformError(`Unbekannte Plattform: ${id}`);
  if (!adapters[id]) adapters[id] = (await import(`./${id}.js`)).default;
  return adapters[id];
}

export function getApp(platform) {
  const r = db.prepare('SELECT * FROM platform_apps WHERE platform = ?').get(platform);
  // Instagram läuft über dieselbe Meta-App wie Facebook (Facebook-Login): ohne eigene Daten die Facebook-App nehmen
  if ((!r || !r.client_id) && platform === 'instagram') return getApp('facebook');
  if (!r) return null;
  return { client_id: r.client_id, ...decryptJson(r.secret) };
}

export function setApp(platform, fields) {
  const { client_id = '', ...rest } = fields;
  const old = getApp(platform) || {};
  // leere Geheimfelder nicht überschreiben (Oberfläche zeigt sie nicht an)
  for (const [k, v] of Object.entries(rest)) if (v === '' && old[k]) rest[k] = old[k];
  db.prepare(`INSERT INTO platform_apps (platform, client_id, secret, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(platform) DO UPDATE SET client_id = excluded.client_id, secret = excluded.secret, updated_at = excluded.updated_at`)
    .run(platform, client_id.trim(), encrypt({ ...rest }), Date.now());
}

export function appConfigured(platform) {
  const a = getApp(platform);
  return !!(a && a.client_id && a.client_secret);
}

function saveCredentials(accountId, credentials, expires) {
  db.prepare('UPDATE accounts SET credentials = ?, token_expires = ?, status = ?, status_text = NULL WHERE id = ?')
    .run(encrypt(credentials), expires || null, 'ok', accountId);
}

export function markAccount(accountId, status, text) {
  db.prepare('UPDATE accounts SET status = ?, status_text = ? WHERE id = ?').run(status, text || null, accountId);
}

// Kontext für einen Kanal; erneuert abgelaufene Tokens vorher automatisch.
export async function contextFor(account) {
  const meta = J(account.meta, {});
  const ad = await adapter(account.platform);
  const app = getApp(account.platform) || {};
  let credentials = decryptJson(account.credentials);
  const soon = Date.now() + 5 * 60 * 1000;
  if (account.token_expires && account.token_expires < soon && ad.refresh) {
    try {
      const r = await ad.refresh({ app, credentials, meta });
      if (r && r.credentials) {
        credentials = { ...credentials, ...r.credentials };
        saveCredentials(account.id, credentials, r.expires);
      }
    } catch (e) {
      markAccount(account.id, 'expired', 'Anmeldung abgelaufen – bitte neu verbinden.');
      throw new PlatformError('Anmeldung abgelaufen – bitte das Konto neu verbinden.', { authExpired: true });
    }
  }
  return {
    app,
    account,
    credentials,
    meta,
    settings: getSettings(),
    publicUrl: (m) => publicMediaUrl(m),
    // Anbindungen können neue Tokens (z. B. nach eigener Erneuerung) dauerhaft speichern
    saveCredentials: (c, expires) => saveCredentials(account.id, { ...credentials, ...c }, expires),
    saveMeta: (m) => db.prepare('UPDATE accounts SET meta = ? WHERE id = ?').run(JSON.stringify({ ...meta, ...m }), account.id),
  };
}

// Führt einen Aufruf für einen Kanal aus und markiert ihn bei Anmeldefehlern.
export async function withAccount(account, fn) {
  if (account.demo) throw new PlatformError('Beispiel-Kanal: hier wird nichts wirklich veröffentlicht.');
  const ad = await adapter(account.platform);
  const ctx = await contextFor(account);
  try {
    return await fn(ad, ctx);
  } catch (e) {
    if (e.authExpired) markAccount(account.id, 'expired', 'Anmeldung abgelaufen – bitte neu verbinden.');
    throw e;
  }
}
