// Facebook – Seiten über die Graph-API. Jede Seite wird ein eigener Kanal mit eigenem Seiten-Token.
import fs from 'node:fs';
import { get, post, form, request, fileBlob, PlatformError } from './http.js';

const V = 'v21.0';
const G = `https://graph.facebook.com/${V}`;
const GV = `https://graph-video.facebook.com/${V}`;
const SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'pages_read_user_content', 'pages_manage_engagement', 'read_insights', 'business_management'];

const pageToken = (ctx) => ctx.credentials.page_token || ctx.credentials.access_token;
const pageId = (ctx) => ctx.account.remote_id;

// Öffentlicher Link zum Beitrag. facebook.com/<seite>_<beitrag> ist ohne Anmeldung „nicht verfügbar“.
async function postUrl(postId, pid, token) {
  try {
    const r = await get(`${G}/${postId}`, { query: { fields: 'permalink_url', access_token: token } });
    if (r.permalink_url) return r.permalink_url;
  } catch {}
  const [owner, suffix] = String(postId).split('_');
  return suffix ? `https://www.facebook.com/${owner || pid}/posts/${suffix}` : `https://www.facebook.com/${postId}`;
}

function multipart(fields, file, thumb) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') fd.set(k, String(v));
  if (file) fd.set('source', fileBlob(file.path, file.mime), file.original_name || 'datei');
  if (thumb) fd.set('thumb', fileBlob(thumb.path, thumb.mime), thumb.original_name || 'cover.jpg'); // Cover für Videos
  return fd;
}

// Video zu Meta hochladen (Reels und Stories): Sitzung starten, Datei an rupload senden
async function ruploadVideo(endpoint, token, v) {
  const start = await post(endpoint, form({ upload_phase: 'start', access_token: token }));
  const size = fs.statSync(v.path).size;
  await request(start.upload_url || `https://rupload.facebook.com/video-upload/${V}/${start.video_id}`, {
    method: 'POST', body: fs.readFileSync(v.path), timeout: 30 * 60000,
    headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(size), 'Content-Type': 'application/octet-stream' },
  });
  return start.video_id;
}

export default {
  authUrl({ app, redirectUri, state }) {
    const u = new URL(`https://www.facebook.com/${V}/dialog/oauth`);
    u.search = new URLSearchParams({ client_id: app.client_id, redirect_uri: redirectUri, state, response_type: 'code', scope: SCOPES.join(',') }).toString();
    return u.toString();
  },

  async exchange({ app, code, redirectUri }) {
    const short = await get(`${G}/oauth/access_token`, { query: { client_id: app.client_id, client_secret: app.client_secret, redirect_uri: redirectUri, code } });
    // lange gültiges Nutzer-Token → daraus abgeleitete Seiten-Tokens laufen nicht ab
    const long = await get(`${G}/oauth/access_token`, { query: { grant_type: 'fb_exchange_token', client_id: app.client_id, client_secret: app.client_secret, fb_exchange_token: short.access_token } });
    return { credentials: { access_token: long.access_token }, expires: long.expires_in ? Date.now() + long.expires_in * 1000 : null };
  },

  async refresh() { return null; },

  async accounts({ credentials }) {
    const r = await get(`${G}/me/accounts`, { query: { fields: 'id,name,username,access_token,picture{url},category', limit: 100, access_token: credentials.access_token } });
    return (r.data || []).map((p) => ({
      remote_id: String(p.id), name: p.name, handle: p.username || '', avatar: p.picture?.data?.url || '', kind: 'page',
      meta: { category: p.category || '' }, credentials: { page_token: p.access_token }, expires: 0,
    }));
  },

  async publish(ctx, { post: p, target, media, cover, caption, title }) {
    const token = pageToken(ctx);
    const id = pageId(ctx);
    const vids = media.filter((m) => m.type === 'video');
    const imgs = media.filter((m) => m.type === 'image');
    const link = (p.link || '').trim() || undefined;
    let remote;

    if (target.format === 'story') {
      // Seiten-Story (Page Stories API): Video über video_stories, Foto erst unveröffentlicht hochladen, dann photo_stories
      if (vids.length) {
        const videoId = await ruploadVideo(`${G}/${id}/video_stories`, token, vids[0]);
        const r = await post(`${G}/${id}/video_stories`, form({ upload_phase: 'finish', video_id: videoId, access_token: token }));
        remote = { remote_id: String(r.post_id || videoId), remote_url: null };
      } else if (imgs.length) {
        const ph = await post(`${G}/${id}/photos`, multipart({ published: 'false', access_token: token }, imgs[0]));
        const r = await post(`${G}/${id}/photo_stories`, form({ photo_id: ph.id, access_token: token }));
        remote = { remote_id: String(r.post_id || ph.id), remote_url: null };
      } else throw new PlatformError('Eine Facebook-Story braucht ein Bild oder Video.');
    } else if (target.format === 'reel') {
      const v = vids[0];
      if (!v) throw new PlatformError('Für ein Facebook-Reel wird ein Video gebraucht.');
      const videoId = await ruploadVideo(`${G}/${id}/video_reels`, token, v);
      await post(`${G}/${id}/video_reels`, form({ upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description: caption, access_token: token }));
      remote = { remote_id: String(videoId), remote_url: `https://www.facebook.com/reel/${videoId}` };
    } else if (vids.length) {
      const r = await post(`${GV}/${id}/videos`, multipart({ description: caption, title: title || undefined, access_token: token }, vids[0], cover?.media), { timeout: 30 * 60000 });
      remote = { remote_id: String(r.id), remote_url: `https://www.facebook.com/${id}/videos/${r.id}` };
    } else if (imgs.length === 1) {
      const r = await post(`${G}/${id}/photos`, multipart({ message: caption, published: 'true', access_token: token }, imgs[0]));
      const pid = r.post_id || r.id;
      remote = { remote_id: String(pid), remote_url: await postUrl(pid, id, token) };
    } else if (imgs.length > 1) {
      const attached = [];
      for (const m of imgs.slice(0, 10)) {
        const r = await post(`${G}/${id}/photos`, multipart({ published: 'false', access_token: token }, m));
        attached.push({ media_fbid: r.id });
      }
      const f = { message: caption, access_token: token };
      attached.forEach((a, i) => { f[`attached_media[${i}]`] = JSON.stringify(a); });
      const r = await post(`${G}/${id}/feed`, form(f));
      remote = { remote_id: String(r.id), remote_url: await postUrl(r.id, id, token) };
    } else {
      if (!caption && !link) throw new PlatformError('Der Beitrag ist leer.');
      const r = await post(`${G}/${id}/feed`, form({ message: caption, link, access_token: token }));
      remote = { remote_id: String(r.id), remote_url: await postUrl(r.id, id, token) };
    }
    return remote;
  },

  async accountStats(ctx) {
    const token = pageToken(ctx);
    const id = pageId(ctx);
    const out = {};
    try {
      const p = await get(`${G}/${id}`, { query: { fields: 'followers_count,fan_count', access_token: token } });
      out.followers = p.followers_count ?? p.fan_count ?? null;
    } catch (e) { if (e.authExpired) throw e; }
    // Kennzahlen einzeln abfragen – Meta stellt einzelne Werte immer wieder ein
    const metrics = { page_impressions: 'impressions', page_impressions_unique: 'reach', page_post_engagements: 'engagement', page_views_total: 'profile_views', page_video_views: 'views' };
    for (const [m, key] of Object.entries(metrics)) {
      try {
        const r = await get(`${G}/${id}/insights`, { query: { metric: m, period: 'day', access_token: token } });
        const vals = r.data?.[0]?.values || [];
        const v = vals[vals.length - 1]?.value;
        if (typeof v === 'number') out[key] = v;
      } catch {}
    }
    return out;
  },

  // Gibt es den Beitrag noch? true / false (gelöscht) / null (unklar)
  async exists(ctx, target) {
    const token = pageToken(ctx);
    try { await get(`${G}/${target.remote_id}`, { query: { fields: 'id', access_token: token } }); return true; } catch (e) {
      if (e.authExpired) throw e;
      if (e.data?.error?.code !== 100) return null;
    }
    // Seite selbst noch erreichbar? Dann ist der Beitrag weg (sonst eher ein Rechteproblem)
    try { await get(`${G}/${pageId(ctx)}`, { query: { fields: 'id', access_token: token } }); return false; } catch { return null; }
  },

  async postStats(ctx, target) {
    const token = pageToken(ctx);
    const out = {};
    try {
      const r = await get(`${G}/${target.remote_id}`, { query: { fields: 'reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares', access_token: token } });
      out.likes = r.reactions?.summary?.total_count ?? null;
      out.comments = r.comments?.summary?.total_count ?? null;
      out.shares = r.shares?.count ?? 0;
    } catch (e) { if (e.authExpired) throw e; }
    try {
      const r = await get(`${G}/${target.remote_id}/insights`, { query: { metric: 'post_impressions_unique,post_impressions', access_token: token } });
      for (const m of r.data || []) {
        const v = m.values?.[0]?.value;
        if (m.name === 'post_impressions_unique') out.reach = v;
        if (m.name === 'post_impressions') out.views = v;
      }
    } catch {}
    return out;
  },

  async comments(ctx, { targets }) {
    const token = pageToken(ctx);
    const out = [];
    for (const t of targets) {
      let r;
      try {
        r = await get(`${G}/${t.remote_id}/comments`, { query: { fields: 'id,message,from{id,name,picture},created_time,like_count,parent{id}', filter: 'stream', order: 'reverse_chronological', limit: 100, access_token: token } });
      } catch (e) { if (e.authExpired) throw e; continue; }
      for (const c of r.data || []) {
        out.push({
          remote_id: c.id, remote_post_id: t.remote_id, parent_remote_id: c.parent?.id || null,
          author: c.from?.name || 'Facebook-Nutzer', author_handle: c.from?.id || '', author_avatar: c.from?.picture?.data?.url || '',
          text: c.message || '', created_at: c.created_time ? Date.parse(c.created_time) : Date.now(), likes: c.like_count || 0,
          own: c.from?.id === pageId(ctx),
        });
      }
    }
    return out;
  },

  async reply(ctx, { comment, text }) {
    const r = await post(`${G}/${comment.remote_id}/comments`, form({ message: text, access_token: pageToken(ctx) }));
    return { remote_id: r.id };
  },

  async hide(ctx, { comment }) {
    await post(`${G}/${comment.remote_id}`, form({ is_hidden: 'true', access_token: pageToken(ctx) }));
    return true;
  },
};

