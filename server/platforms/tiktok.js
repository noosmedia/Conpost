// TikTok – Login Kit + Content Posting API v2 (Direct Post)
import fs from 'node:fs';
import crypto from 'node:crypto';
import { request, form, poll, PlatformError } from './http.js';

const API = 'https://open.tiktokapis.com/v2';
const SCOPES = ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.publish', 'video.upload', 'video.list'];

// TikTok antwortet auch bei Fehlern oft mit HTTP 200 und { error: { code } }
async function call(url, { method = 'POST', token, body, query } = {}) {
  let res;
  try {
    res = await request(url, { method, query, body, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch (e) {
    const code = e.data?.error?.code;
    if (code === 'access_token_invalid' || code === 'scope_not_authorized' || e.status === 401) throw new PlatformError(e.data?.error?.message || 'TikTok-Anmeldung abgelaufen', { authExpired: code === 'access_token_invalid' || e.status === 401, status: e.status });
    throw e;
  }
  const d = res.data || {};
  if (d.error && d.error.code && d.error.code !== 'ok') {
    const msg = d.error.message || d.error.code;
    throw new PlatformError(`TikTok (${url.replace(API, '')}): ${msg} [${d.error.code}${d.error.log_id ? `, log_id ${d.error.log_id}` : ''}]`, { authExpired: d.error.code === 'access_token_invalid', code: d.error.code });
  }
  return d.data ?? d;
}

// Die Token-Schnittstelle von TikTok lehnt „charset=UTF-8“ im Content-Type ab (invalid_request);
// fetch hängt das bei URLSearchParams automatisch an. Darum als Text mit eigenem Kopf senden.
const tokenBody = (obj) => ({ body: form(obj).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' } });

const tokenOf = (ctx) => ctx.credentials.access_token;

// Sichtbarkeit: muss der Nutzer selbst gewählt haben (TikTok-Vorgabe: keine Vorauswahl)
// und zu den aktuellen Optionen des Kontos passen.
function pickPrivacy(options, wanted) {
  if (!wanted) throw new PlatformError('TikTok: Bitte die Sichtbarkeit selbst auswählen.');
  if (!options.includes(wanted)) throw new PlatformError('TikTok: Diese Sichtbarkeit ist für das Konto gerade nicht erlaubt – bitte neu auswählen.');
  return wanted;
}

// Interaktions- und Werbe-Einstellungen aus den Beitrags-Optionen (TikTok-Vorgaben: alles anfangs aus)
function postSettings(o = {}, info = {}, photo = false) {
  if (o.commercial && !o.brand_organic && !o.brand_content) throw new PlatformError('TikTok: Bitte angeben, ob der Inhalt dich selbst oder eine fremde Marke bewirbt.');
  if (o.commercial && o.brand_content && o.privacy === 'SELF_ONLY') throw new PlatformError('TikTok: Markeninhalte können nicht auf „Nur ich“ gestellt werden.');
  const out = {
    disable_comment: info.comment_disabled ? true : !o.allow_comment,
    brand_content_toggle: !!(o.commercial && o.brand_content),
    brand_organic_toggle: !!(o.commercial && o.brand_organic),
  };
  if (!photo) {
    out.disable_duet = info.duet_disabled ? true : !o.allow_duet;
    out.disable_stitch = info.stitch_disabled ? true : !o.allow_stitch;
  }
  return out;
}

export default {
  // TikTok-Desktop-Anmeldung (Weiterleitung an 127.0.0.1) verlangt PKCE,
  // und zwar abweichend vom Standard mit hex-kodiertem SHA256 als code_challenge.
  authUrl({ app, redirectUri, state, codeVerifier }) {
    const u = new URL('https://www.tiktok.com/v2/auth/authorize/');
    const params = { client_key: app.client_id, scope: SCOPES.join(','), response_type: 'code', redirect_uri: redirectUri, state };
    if (codeVerifier) Object.assign(params, { code_challenge: crypto.createHash('sha256').update(codeVerifier).digest('hex'), code_challenge_method: 'S256' });
    u.search = new URLSearchParams(params).toString();
    return u.toString();
  },

  async exchange({ app, code, redirectUri, codeVerifier }) {
    const body = { client_key: app.client_id, client_secret: app.client_secret, code, grant_type: 'authorization_code', redirect_uri: redirectUri };
    if (codeVerifier) body.code_verifier = codeVerifier;
    const r = (await request(`${API}/oauth/token/`, { method: 'POST', ...tokenBody(body) })).data;
    if (r.error && r.error !== 'ok' && !r.access_token) throw new PlatformError(`TikTok (Token): ${r.error_description || r.error} [${r.error}${r.log_id ? `, log_id ${r.log_id}` : ''}]`);
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token, open_id: r.open_id }, expires: Date.now() + (r.expires_in || 86400) * 1000 };
  },

  async refresh({ app, credentials }) {
    if (!credentials.refresh_token) return null;
    const r = (await request(`${API}/oauth/token/`, { method: 'POST', ...tokenBody({ client_key: app.client_id, client_secret: app.client_secret, grant_type: 'refresh_token', refresh_token: credentials.refresh_token }) })).data;
    if (!r.access_token) throw new PlatformError(`TikTok: ${r.error_description || 'Erneuern fehlgeschlagen'}`, { authExpired: true });
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token || credentials.refresh_token }, expires: Date.now() + (r.expires_in || 86400) * 1000 };
  },

  async accounts({ credentials }) {
    const d = await call(`${API}/user/info/`, { method: 'GET', token: credentials.access_token, query: { fields: 'open_id,avatar_url,display_name,username' } });
    const u = d.user || {};
    return [{ remote_id: u.open_id || credentials.open_id, name: u.display_name || u.username, handle: u.username || '', avatar: u.avatar_url || '', kind: 'profile', meta: { username: u.username || '' } }];
  },

  // Aktuelle Konto-Infos für das Beitragsfenster (TikTok verlangt frische Daten beim Anzeigen)
  async creatorInfo(ctx) {
    try {
      const i = await call(`${API}/post/publish/creator_info/query/`, { token: tokenOf(ctx), body: {} });
      return {
        nickname: i.creator_nickname || '', username: i.creator_username || '', avatar: i.creator_avatar_url || '',
        privacy_level_options: i.privacy_level_options || [], comment_disabled: !!i.comment_disabled, duet_disabled: !!i.duet_disabled,
        stitch_disabled: !!i.stitch_disabled, max_video_post_duration_sec: i.max_video_post_duration_sec || null,
      };
    } catch (e) {
      if (e.authExpired) throw e;
      const why = { spam_risk_too_many_posts: 'Das tägliche Beitragslimit für dieses Konto ist erreicht.', spam_risk_user_banned_from_posting: 'Dieses Konto ist bei TikTok vom Posten gesperrt.', reached_active_user_cap: 'Das Tageskontingent der App ist erreicht.' }[e.code];
      return { blocked: true, error: why ? `${why} Bitte später erneut versuchen.` : e.message };
    }
  },

  async publish(ctx, { target, media, cover, caption }) {
    const token = tokenOf(ctx);
    const info = await call(`${API}/post/publish/creator_info/query/`, { token, body: {} });
    const privacy = pickPrivacy(info.privacy_level_options || [], target.options?.privacy);
    const vids = media.filter((m) => m.type === 'video');
    const imgs = media.filter((m) => m.type === 'image');
    let publishId;

    if (vids.length) {
      const v = vids[0];
      if (info.max_video_post_duration_sec && v.duration && v.duration > info.max_video_post_duration_sec) {
        throw new PlatformError(`Das Video ist zu lang für dieses TikTok-Konto (max. ${info.max_video_post_duration_sec} s).`);
      }
      const size = fs.statSync(v.path).size;
      // Teilgröße 5–64 MB; der letzte Teil nimmt den Rest auf
      const CH = 10 * 1024 * 1024;
      const chunkSize = size <= 64 * 1024 * 1024 ? size : CH;
      const total = size <= 64 * 1024 * 1024 ? 1 : Math.floor(size / CH);
      const init = await call(`${API}/post/publish/video/init/`, {
        token,
        body: {
          post_info: {
            title: caption.slice(0, 2200), privacy_level: privacy,
            ...postSettings(target.options, info, false),
            // Cover: TikTok nimmt nur ein Bild aus dem Video (Zeitpunkt in ms)
            ...(cover?.ms != null ? { video_cover_timestamp_ms: cover.ms } : {}),
          },
          source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunkSize, total_chunk_count: total },
        },
      });
      publishId = init.publish_id;
      const fd = fs.openSync(v.path, 'r');
      try {
        for (let i = 0; i < total; i++) {
          const start = i * chunkSize;
          const end = i === total - 1 ? size - 1 : start + chunkSize - 1;
          const buf = Buffer.alloc(end - start + 1);
          fs.readSync(fd, buf, 0, buf.length, start);
          await request(init.upload_url, { method: 'PUT', body: buf, json: false, timeout: 15 * 60000, headers: { 'Content-Type': v.mime || 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(buf.length) } });
        }
      } finally { fs.closeSync(fd); }
    } else if (imgs.length) {
      const urls = imgs.map((m) => m.url);
      if (urls.some((u) => !u)) throw new PlatformError('TikTok holt Fotos über eine öffentliche, bei TikTok bestätigte Adresse ab. Bitte unter Einstellungen die „Medienablage“ einrichten.');
      const init = await call(`${API}/post/publish/content/init/`, {
        token,
        body: {
          post_info: { title: caption.split('\n')[0].slice(0, 90), description: caption.slice(0, 4000), privacy_level: privacy, ...postSettings(target.options, info, true), auto_add_music: true },
          source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: urls.slice(0, 35) },
          post_mode: 'DIRECT_POST', media_type: 'PHOTO',
        },
      });
      publishId = init.publish_id;
    } else {
      throw new PlatformError('TikTok braucht ein Video oder Fotos.');
    }

    const done = await poll(async () => {
      const s = await call(`${API}/post/publish/status/fetch/`, { token, body: { publish_id: publishId } });
      if (s.status === 'PUBLISH_COMPLETE') return s;
      if (s.status === 'FAILED') throw new PlatformError(`TikTok hat den Beitrag abgelehnt: ${s.fail_reason || 'unbekannter Grund'}`);
      return undefined;
    }, { every: 5000, max: 120 });
    const postId = (done.publicaly_available_post_id || done.publicly_available_post_id || [])[0];
    const handle = ctx.meta.username || ctx.account.handle;
    return {
      remote_id: postId ? String(postId) : String(publishId),
      remote_url: postId && handle ? `https://www.tiktok.com/@${handle}/${imgs.length && !vids.length ? 'photo' : 'video'}/${postId}` : null,
    };
  },

  async accountStats(ctx) {
    const d = await call(`${API}/user/info/`, { method: 'GET', token: tokenOf(ctx), query: { fields: 'follower_count,following_count,likes_count,video_count' } });
    const u = d.user || {};
    return { followers: u.follower_count ?? null, following: u.following_count ?? null, posts: u.video_count ?? null };
  },

  // Gibt es das Video noch? Nur entscheiden, wenn es früher schon gefunden wurde (stats_at gesetzt),
  // weil die Abfrage nicht für jede Sichtbarkeit Videos liefert (nicht geprüft).
  async exists(ctx, target) {
    if (!/^\d+$/.test(String(target.remote_id))) return null;
    const d = await call(`${API}/video/query/`, { token: tokenOf(ctx), query: { fields: 'id' }, body: { filters: { video_ids: [String(target.remote_id)] } } });
    if (d.videos?.length) return true;
    return target.stats_at ? false : null;
  },

  async postStats(ctx, target) {
    if (!/^\d+$/.test(String(target.remote_id))) return null; // noch keine öffentliche ID (z. B. privat gepostet)
    const d = await call(`${API}/video/query/`, { token: tokenOf(ctx), query: { fields: 'id,view_count,like_count,comment_count,share_count' }, body: { filters: { video_ids: [String(target.remote_id)] } } });
    const v = d.videos?.[0];
    if (!v) return null;
    return { views: v.view_count, likes: v.like_count, comments: v.comment_count, shares: v.share_count };
  },
  // Kommentare: von der TikTok-Schnittstelle nicht angeboten
};
