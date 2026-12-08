// Instagram – „Instagram API mit Facebook-Login“ (Business-/Creator-Konto, mit einer Facebook-Seite verknüpft).
// Meta bietet die reine Instagram-Anmeldung für neue Apps nicht mehr an (geprüft am 2026-12-07 im App-Dashboard).
// Veröffentlichen über Container: Instagram holt Bilder und Videos selbst über eine öffentliche Adresse ab
// (Conpost legt sie dafür kurz in die Medienablage, siehe server/mediahost.js).
import { get, post, form, poll, PlatformError } from './http.js';

const V = 'v21.0';
const G = `https://graph.facebook.com/${V}`;
const SCOPES = ['instagram_basic', 'instagram_content_publish', 'instagram_manage_comments', 'instagram_manage_insights', 'pages_show_list', 'pages_read_engagement', 'business_management'];

const tok = (ctx) => ctx.credentials.page_token || ctx.credentials.access_token;
const igId = (ctx) => ctx.meta.ig_id || ctx.account.remote_id;

function needUrl(m) {
  if (!m.url) throw new PlatformError('Instagram holt Bilder und Videos über eine öffentliche Adresse ab. Bitte unter Einstellungen die „Medienablage“ einrichten.');
  return m.url;
}

async function waitContainer(id, token) {
  return poll(async () => {
    const s = await get(`${G}/${id}`, { query: { fields: 'status_code,status', access_token: token } });
    if (s.status_code === 'FINISHED') return true;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new PlatformError(`Instagram konnte das Medium nicht verarbeiten: ${s.status || s.status_code}`);
    return undefined;
  }, { every: 4000, max: 120 });
}

async function createContainer(ctx, params) {
  const r = await post(`${G}/${igId(ctx)}/media`, form({ ...params, access_token: tok(ctx) }));
  return r.id;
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

  // Jede Facebook-Seite mit verknüpftem Instagram-Konto wird ein Kanal (Seiten-Token für die Instagram-Aufrufe)
  async accounts({ credentials }) {
    const r = await get(`${G}/me/accounts`, { query: { fields: 'id,name,access_token,instagram_business_account{id,username,name,profile_picture_url,followers_count}', limit: 100, access_token: credentials.access_token } });
    const out = (r.data || []).filter((p) => p.instagram_business_account?.id).map((p) => {
      const ig = p.instagram_business_account;
      return {
        remote_id: String(ig.id), name: ig.name || ig.username, handle: ig.username || '', avatar: ig.profile_picture_url || '', kind: 'business',
        meta: { ig_id: String(ig.id), username: ig.username || '', page_id: String(p.id), page_name: p.name || '' }, credentials: { page_token: p.access_token }, expires: 0,
      };
    });
    if (!out.length) throw new PlatformError('Kein Instagram-Konto gefunden. Das Instagram-Konto muss ein Business- oder Creator-Konto sein, mit einer Facebook-Seite verknüpft, und bei der Anmeldung freigegeben werden.');
    return out;
  },

  async publish(ctx, { target, media, cover, caption }) {
    const token = tok(ctx);
    const fmt = target.format;
    let creationId;
    if (!media.length) throw new PlatformError('Instagram braucht ein Bild oder Video.');
    if (fmt === 'story') {
      const m = media[0];
      creationId = await createContainer(ctx, { media_type: 'STORIES', [m.type === 'video' ? 'video_url' : 'image_url']: needUrl(m) });
    } else if (fmt === 'reel' || (media.length === 1 && media[0].type === 'video')) {
      const v = media.find((m) => m.type === 'video');
      if (!v) throw new PlatformError('Für ein Reel wird ein Video gebraucht.');
      const p = { media_type: 'REELS', video_url: needUrl(v), caption, share_to_feed: target.options?.share_to_feed === false ? 'false' : 'true' };
      // Cover: eigenes Bild (cover_url, JPEG) hat Vorrang vor dem Zeitpunkt im Video (thumb_offset in ms)
      if (cover?.media) p.cover_url = needUrl(cover.media);
      else if (cover?.ms != null) p.thumb_offset = String(cover.ms);
      creationId = await createContainer(ctx, p);
    } else if (media.length > 1 || fmt === 'carousel') {
      const children = [];
      for (const m of media.slice(0, 10)) {
        const id = await createContainer(ctx, m.type === 'video' ? { media_type: 'VIDEO', video_url: needUrl(m), is_carousel_item: 'true' } : { image_url: needUrl(m), is_carousel_item: 'true' });
        children.push(id);
      }
      for (const c of children) await waitContainer(c, token);
      creationId = await createContainer(ctx, { media_type: 'CAROUSEL', children: children.join(','), caption });
    } else {
      creationId = await createContainer(ctx, { image_url: needUrl(media[0]), caption });
    }
    await waitContainer(creationId, token);
    const pub = await post(`${G}/${igId(ctx)}/media_publish`, form({ creation_id: creationId, access_token: token }));
    let url = null;
    try { url = (await get(`${G}/${pub.id}`, { query: { fields: 'permalink', access_token: token } })).permalink || null; } catch {}
    return { remote_id: String(pub.id), remote_url: url };
  },

  async accountStats(ctx) {
    const token = tok(ctx);
    const me = await get(`${G}/${igId(ctx)}`, { query: { fields: 'followers_count,follows_count,media_count', access_token: token } });
    const out = { followers: me.followers_count ?? null, following: me.follows_count ?? null, posts: me.media_count ?? null };
    try {
      const since = Math.floor(Date.now() / 1000) - 86400;
      const r = await get(`${G}/${igId(ctx)}/insights`, { query: { metric: 'reach,views,accounts_engaged,profile_views,total_interactions', period: 'day', metric_type: 'total_value', since, until: Math.floor(Date.now() / 1000), access_token: token } });
      for (const m of r.data || []) {
        const v = m.total_value?.value ?? m.values?.[0]?.value ?? null;
        if (m.name === 'reach') out.reach = v;
        if (m.name === 'views') out.views = v;
        if (m.name === 'total_interactions') out.engagement = v;
        if (m.name === 'profile_views') out.profile_views = v;
      }
    } catch { /* Statistiken nicht verfügbar (z. B. zu wenige Follower) */ }
    return out;
  },

  // Gibt es den Beitrag noch? true / false (gelöscht) / null (unklar)
  async exists(ctx, target) {
    const token = tok(ctx);
    try { await get(`${G}/${target.remote_id}`, { query: { fields: 'id', access_token: token } }); return true; } catch (e) {
      if (e.authExpired) throw e;
      if (e.data?.error?.code !== 100) return null;
    }
    // Code 100 heißt auch „fehlende Berechtigung“ → in der Beitragsliste des Kontos nachsehen
    let url = `${G}/${igId(ctx)}/media`; let query = { fields: 'id', limit: 100, access_token: token };
    for (let i = 0; i < 10 && url; i++) {
      const r = await get(url, { query });
      if ((r.data || []).some((m) => String(m.id) === String(target.remote_id))) return true;
      url = r.paging?.next || null; query = undefined;
    }
    return url ? null : false;
  },

  async postStats(ctx, target) {
    const token = tok(ctx);
    const out = {};
    try {
      const b = await get(`${G}/${target.remote_id}`, { query: { fields: 'like_count,comments_count', access_token: token } });
      out.likes = b.like_count ?? null;
      out.comments = b.comments_count ?? null;
    } catch {}
    try {
      const r = await get(`${G}/${target.remote_id}/insights`, { query: { metric: 'views,reach,likes,comments,shares,saved', access_token: token } });
      for (const m of r.data || []) {
        const v = m.values?.[0]?.value ?? m.total_value?.value ?? null;
        const key = { views: 'views', reach: 'reach', likes: 'likes', comments: 'comments', shares: 'shares', saved: 'saves' }[m.name];
        if (key && v != null) out[key] = v;
      }
    } catch {}
    return out;
  },

  async comments(ctx, { targets }) {
    const token = tok(ctx);
    const out = [];
    for (const t of targets) {
      let r;
      try {
        r = await get(`${G}/${t.remote_id}/comments`, { query: { fields: 'id,text,username,timestamp,like_count,from{id,username},replies{id,text,username,timestamp,like_count,from{id,username}}', limit: 50, access_token: token } });
      } catch (e) { if (e.authExpired) throw e; continue; }
      const push = (c, parent) => out.push({
        remote_id: c.id, remote_post_id: t.remote_id, parent_remote_id: parent || null, author: c.username || c.from?.username || '', author_handle: c.username || c.from?.username || '',
        text: c.text || '', created_at: c.timestamp ? Date.parse(c.timestamp) : Date.now(), likes: c.like_count || 0,
        own: (c.username || c.from?.username) === ctx.meta.username,
      });
      for (const c of r.data || []) {
        push(c, null);
        for (const rep of c.replies?.data || []) push(rep, c.id);
      }
    }
    return out;
  },

  async reply(ctx, { comment, text }) {
    const token = tok(ctx);
    const url = comment.isPost ? `${G}/${comment.remote_id}/comments` : `${G}/${comment.parent_remote_id || comment.remote_id}/replies`;
    const r = await post(url, form({ message: text, access_token: token }));
    return { remote_id: r.id };
  },

  async hide(ctx, { comment }) {
    await post(`${G}/${comment.remote_id}`, form({ hide: 'true', access_token: tok(ctx) }));
    return true;
  },
};
