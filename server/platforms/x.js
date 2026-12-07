// X (Twitter) – OAuth 2.0 mit PKCE, API v2 (Beiträge, Medien-Upload in Teilen, Antworten)
import fs from 'node:fs';
import { request, get, post, form, poll, basicAuth, sleep, PlatformError } from './http.js';

const API = 'https://api.x.com/2';
const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'offline.access', 'media.write', 'tweet.moderate.write'];
const auth = (ctx) => ({ Authorization: `Bearer ${ctx.credentials.access_token}` });

async function uploadMedia(ctx, m) {
  const size = fs.statSync(m.path).size;
  const category = m.type === 'video' ? 'tweet_video' : (m.mime === 'image/gif' ? 'tweet_gif' : 'tweet_image');
  const init = await post(`${API}/media/upload/initialize`, { media_type: m.mime, total_bytes: size, media_category: category }, { headers: auth(ctx) });
  const id = init.data?.id || init.data?.media_id_string || init.id;
  if (!id) throw new PlatformError('X hat keine Medien-ID geliefert.');
  const CH = 4 * 1024 * 1024;
  const fd = fs.openSync(m.path, 'r');
  try {
    for (let i = 0, off = 0; off < size; i++, off += CH) {
      const len = Math.min(CH, size - off);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, off);
      const f = new FormData();
      f.set('segment_index', String(i));
      f.set('media', new Blob([buf], { type: 'application/octet-stream' }), 'chunk');
      await request(`${API}/media/upload/${id}/append`, { method: 'POST', body: f, headers: auth(ctx), timeout: 10 * 60000 });
    }
  } finally { fs.closeSync(fd); }
  const fin = await post(`${API}/media/upload/${id}/finalize`, undefined, { headers: auth(ctx) });
  let info = fin.data?.processing_info;
  if (info) {
    await poll(async () => {
      if (!info || info.state === 'succeeded') return true;
      if (info.state === 'failed') throw new PlatformError(`X konnte das Medium nicht verarbeiten: ${info.error?.message || ''}`);
      await sleep((info.check_after_secs || 3) * 1000);
      const s = await get(`${API}/media/upload`, { query: { command: 'STATUS', media_id: id }, headers: auth(ctx) });
      info = s.data?.processing_info;
      return undefined;
    }, { every: 0, max: 120 });
  }
  return String(id);
}

export default {
  authUrl({ app, redirectUri, state, codeChallenge }) {
    const u = new URL('https://x.com/i/oauth2/authorize');
    u.search = new URLSearchParams({ response_type: 'code', client_id: app.client_id, redirect_uri: redirectUri, scope: SCOPES.join(' '), state, code_challenge: codeChallenge, code_challenge_method: 'S256' }).toString();
    return u.toString();
  },

  async exchange({ app, code, redirectUri, codeVerifier }) {
    const r = await post(`${API}/oauth2/token`, form({ code, grant_type: 'authorization_code', redirect_uri: redirectUri, code_verifier: codeVerifier, client_id: app.client_id }), { headers: { Authorization: basicAuth(app.client_id, app.client_secret) } });
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token }, expires: Date.now() + (r.expires_in || 7200) * 1000 };
  },

  async refresh({ app, credentials }) {
    if (!credentials.refresh_token) throw new PlatformError('X-Anmeldung abgelaufen', { authExpired: true });
    const r = await post(`${API}/oauth2/token`, form({ refresh_token: credentials.refresh_token, grant_type: 'refresh_token', client_id: app.client_id }), { headers: { Authorization: basicAuth(app.client_id, app.client_secret) } });
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token || credentials.refresh_token }, expires: Date.now() + (r.expires_in || 7200) * 1000 };
  },

  async accounts({ credentials }) {
    const r = await get(`${API}/users/me`, { query: { 'user.fields': 'profile_image_url,public_metrics,username,name' }, headers: { Authorization: `Bearer ${credentials.access_token}` } });
    const u = r.data || {};
    return [{ remote_id: String(u.id), name: u.name, handle: u.username, avatar: u.profile_image_url || '', kind: 'profile', meta: { id: String(u.id), username: u.username } }];
  },

  async publish(ctx, { media, caption }) {
    const body = { text: caption };
    if (media.length) {
      const vids = media.filter((m) => m.type === 'video');
      const list = vids.length ? [vids[0]] : media.slice(0, 4);
      const ids = [];
      for (const m of list) ids.push(await uploadMedia(ctx, m));
      body.media = { media_ids: ids };
    }
    if (!body.text && !body.media) throw new PlatformError('Der Beitrag ist leer.');
    const r = await post(`${API}/tweets`, body, { headers: auth(ctx) });
    const id = r.data?.id;
    return { remote_id: String(id), remote_url: `https://x.com/${ctx.meta.username || 'i'}/status/${id}` };
  },

  async accountStats(ctx) {
    const r = await get(`${API}/users/me`, { query: { 'user.fields': 'public_metrics' }, headers: auth(ctx) });
    const m = r.data?.public_metrics || {};
    return { followers: m.followers_count ?? null, following: m.following_count ?? null, posts: m.tweet_count ?? null };
  },

  // Gibt es den Post noch? true / false (gelöscht) / null (unklar)
  async exists(ctx, target) {
    try {
      const r = await get(`${API}/tweets/${target.remote_id}`, { headers: auth(ctx) });
      if (r.data?.id) return true;
      return (r.errors || []).some((er) => /not-found|Not Found/i.test(`${er.type} ${er.title}`)) ? false : null;
    } catch (e) { if (e.authExpired) throw e; return e.status === 404 ? false : null; }
  },

  async postStats(ctx, target) {
    const r = await get(`${API}/tweets/${target.remote_id}`, { query: { 'tweet.fields': 'public_metrics' }, headers: auth(ctx) });
    const m = r.data?.public_metrics;
    if (!m) return null;
    return { views: m.impression_count ?? null, likes: m.like_count, comments: m.reply_count, shares: (m.retweet_count || 0) + (m.quote_count || 0), saves: m.bookmark_count ?? null };
  },

  async comments(ctx, { targets }) {
    const out = [];
    // Suche deckt nur die letzten 7 Tage ab
    for (const t of targets.filter((x) => !x.published_at || Date.now() - x.published_at < 7 * 86400000)) {
      let r;
      try {
        r = await get(`${API}/tweets/search/recent`, {
          query: { query: `conversation_id:${t.remote_id}`, max_results: 100, 'tweet.fields': 'author_id,created_at,conversation_id,in_reply_to_user_id,public_metrics,referenced_tweets', expansions: 'author_id', 'user.fields': 'username,name,profile_image_url' },
          headers: auth(ctx),
        });
      } catch (e) { if (e.authExpired) throw e; continue; }
      const users = Object.fromEntries((r.includes?.users || []).map((u) => [u.id, u]));
      for (const tw of r.data || []) {
        const u = users[tw.author_id] || {};
        const parent = tw.referenced_tweets?.find((x) => x.type === 'replied_to')?.id;
        out.push({
          remote_id: tw.id, remote_post_id: t.remote_id, parent_remote_id: parent && parent !== t.remote_id ? parent : null,
          author: u.name || '', author_handle: u.username || '', author_avatar: u.profile_image_url || '',
          text: tw.text || '', created_at: tw.created_at ? Date.parse(tw.created_at) : Date.now(), likes: tw.public_metrics?.like_count || 0,
          own: tw.author_id === (ctx.meta.id || ctx.account.remote_id),
        });
      }
    }
    return out;
  },

  async reply(ctx, { comment, text }) {
    const r = await post(`${API}/tweets`, { text, reply: { in_reply_to_tweet_id: String(comment.remote_id) } }, { headers: auth(ctx) });
    return { remote_id: r.data?.id };
  },

  async hide(ctx, { comment }) {
    await request(`${API}/tweets/${comment.remote_id}/hidden`, { method: 'PUT', body: { hidden: true }, headers: auth(ctx) });
    return true;
  },
};
