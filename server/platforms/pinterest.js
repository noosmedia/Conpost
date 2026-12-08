// Pinterest – API v5. Pins brauchen eine Pinnwand (target.options.board_id).
import fs from 'node:fs';
import { request, get, post, form, fileBlob, poll, basicAuth, PlatformError } from './http.js';

const API = 'https://api.pinterest.com/v5';
const SCOPES = ['boards:read', 'boards:write', 'pins:read', 'pins:write', 'user_accounts:read'];
const auth = (ctx) => ({ Authorization: `Bearer ${ctx.credentials.access_token}` });
const ymd = (t) => new Date(t).toISOString().slice(0, 10);

function sumMetric(daily, key) {
  return (daily || []).reduce((a, d) => a + (d.metrics?.[key] || 0), 0);
}

export default {
  authUrl({ app, redirectUri, state }) {
    const u = new URL('https://www.pinterest.com/oauth/');
    u.search = new URLSearchParams({ client_id: app.client_id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(','), state }).toString();
    return u.toString();
  },

  async exchange({ app, code, redirectUri }) {
    const r = await post(`${API}/oauth/token`, form({ grant_type: 'authorization_code', code, redirect_uri: redirectUri }), { headers: { Authorization: basicAuth(app.client_id, app.client_secret) } });
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token }, expires: Date.now() + (r.expires_in || 2592000) * 1000 };
  },

  async refresh({ app, credentials }) {
    if (!credentials.refresh_token) return null;
    const r = await post(`${API}/oauth/token`, form({ grant_type: 'refresh_token', refresh_token: credentials.refresh_token }), { headers: { Authorization: basicAuth(app.client_id, app.client_secret) } });
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token || credentials.refresh_token }, expires: Date.now() + (r.expires_in || 2592000) * 1000 };
  },

  async accounts({ credentials }) {
    const u = await get(`${API}/user_account`, { headers: { Authorization: `Bearer ${credentials.access_token}` } });
    return [{ remote_id: String(u.id || u.username), name: u.business_name || u.username, handle: u.username, avatar: u.profile_image || '', kind: (u.account_type || 'profile').toLowerCase(), meta: { username: u.username } }];
  },

  async boards(ctx) {
    const out = [];
    let bookmark;
    for (let i = 0; i < 10; i++) {
      const r = await get(`${API}/boards`, { query: { page_size: 100, bookmark }, headers: auth(ctx) });
      for (const b of r.items || []) out.push({ id: b.id, name: b.name });
      bookmark = r.bookmark;
      if (!bookmark) break;
    }
    return out;
  },

  async publish(ctx, { post: p, target, media, cover, caption, title }) {
    const boardId = target.options?.board_id;
    if (!boardId) throw new PlatformError('Bitte eine Pinterest-Pinnwand wählen.');
    const m = media[0];
    if (!m) throw new PlatformError('Ein Pin braucht ein Bild oder Video.');
    const body = {
      board_id: String(boardId),
      title: (title || caption.split('\n')[0] || '').slice(0, 100),
      description: caption.slice(0, 500),
      link: (p.link || '').trim() || undefined,
      alt_text: (target.options?.alt_text || title || '').slice(0, 500) || undefined,
    };
    if (m.type === 'image') {
      body.media_source = { source_type: 'image_base64', content_type: m.mime === 'image/png' ? 'image/png' : 'image/jpeg', data: fs.readFileSync(m.path).toString('base64') };
    } else {
      // Video: erst registrieren, dann hochladen, dann auf Verarbeitung warten
      const reg = await post(`${API}/media`, { media_type: 'video' }, { headers: auth(ctx) });
      const fd = new FormData();
      for (const [k, v] of Object.entries(reg.upload_parameters || {})) fd.set(k, v);
      fd.set('file', fileBlob(m.path, m.mime), 'video.mp4');
      await request(reg.upload_url, { method: 'POST', body: fd, json: false, timeout: 30 * 60000 });
      await poll(async () => {
        const s = await get(`${API}/media/${reg.media_id}`, { headers: auth(ctx) });
        if (s.status === 'succeeded') return true;
        if (s.status === 'failed') throw new PlatformError('Pinterest konnte das Video nicht verarbeiten.');
        return undefined;
      }, { every: 4000, max: 150 });
      body.media_source = { source_type: 'video_id', media_id: String(reg.media_id) };
      // Cover: eigenes Bild (Base64) oder Zeitpunkt im Video (Sekunden); ohne Angabe Sekunde 1 wie bisher
      if (cover?.media) {
        body.media_source.cover_image_content_type = cover.media.mime === 'image/png' ? 'image/png' : 'image/jpeg';
        body.media_source.cover_image_data = fs.readFileSync(cover.media.path).toString('base64');
      } else body.media_source.cover_image_key_frame_time = cover?.ms != null ? Math.floor(cover.ms / 1000) : 1;
    }
    const r = await post(`${API}/pins`, body, { headers: auth(ctx) });
    return { remote_id: String(r.id), remote_url: `https://www.pinterest.com/pin/${r.id}/` };
  },

  async accountStats(ctx) {
    const u = await get(`${API}/user_account`, { headers: auth(ctx) });
    const out = { followers: u.follower_count ?? null, following: u.following_count ?? null, posts: u.pin_count ?? null };
    try {
      const day = ymd(Date.now() - 86400000);
      const a = await get(`${API}/user_account/analytics`, { query: { start_date: day, end_date: day, metric_types: 'IMPRESSION,ENGAGEMENT,PIN_CLICK,SAVE,OUTBOUND_CLICK' }, headers: auth(ctx) });
      const daily = a.all?.daily_metrics || [];
      out.impressions = sumMetric(daily, 'IMPRESSION');
      out.reach = out.impressions;
      out.engagement = sumMetric(daily, 'ENGAGEMENT');
    } catch {}
    return out;
  },

  // Gibt es den Pin noch? true / false (gelöscht) / null (unklar)
  async exists(ctx, target) {
    try { await get(`${API}/pins/${target.remote_id}`, { headers: auth(ctx) }); return true; } catch (e) { if (e.authExpired) throw e; return e.status === 404 ? false : null; }
  },

  async postStats(ctx, target) {
    const from = Math.max(target.published_at || Date.now(), Date.now() - 89 * 86400000);
    const r = await get(`${API}/pins/${target.remote_id}/analytics`, {
      query: { start_date: ymd(from), end_date: ymd(Date.now()), metric_types: 'IMPRESSION,SAVE,PIN_CLICK,OUTBOUND_CLICK' }, headers: auth(ctx),
    });
    const daily = r.all?.daily_metrics || [];
    const imp = sumMetric(daily, 'IMPRESSION');
    return { views: imp, reach: imp, saves: sumMetric(daily, 'SAVE'), likes: sumMetric(daily, 'PIN_CLICK') };
  },
  // Kommentare: Pinterest bietet keine Kommentar-Schnittstelle an
};
