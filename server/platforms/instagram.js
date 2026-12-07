// Instagram – „Instagram API mit Instagram-Login“ (Business- und Creator-Konten)
// Veröffentlichen über Container: Medien werden von Instagram selbst über eine öffentliche Adresse abgeholt.
import { get, post, form, poll, PlatformError } from './http.js';

const G = 'https://graph.instagram.com/v21.0';
const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish', 'instagram_business_manage_comments', 'instagram_business_manage_insights'];

const tok = (ctx) => ctx.credentials.access_token;
const igId = (ctx) => ctx.meta.ig_id || ctx.account.remote_id;

function needUrl(m) {
  if (!m.url) throw new PlatformError('Instagram holt Bilder und Videos über eine öffentliche Adresse ab. Bitte unter Einstellungen eine „Öffentliche Medien-Adresse“ einrichten.');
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
    const u = new URL('https://www.instagram.com/oauth/authorize');
    u.search = new URLSearchParams({ client_id: app.client_id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(','), state, enable_fb_login: '0', force_authentication: '1' }).toString();
    return u.toString();
  },

  async exchange({ app, code, redirectUri }) {
    const short = await post('https://api.instagram.com/oauth/access_token', form({
      client_id: app.client_id, client_secret: app.client_secret, grant_type: 'authorization_code', redirect_uri: redirectUri, code: String(code).replace(/#_$/, ''),
    }));
    // in ein lange gültiges Token (60 Tage) umtauschen
    const long = await get('https://graph.instagram.com/access_token', { query: { grant_type: 'ig_exchange_token', client_secret: app.client_secret, access_token: short.access_token } });
    return { credentials: { access_token: long.access_token, user_id: String(short.user_id || '') }, expires: Date.now() + (long.expires_in || 5184000) * 1000 };
  },

  async refresh({ credentials }) {
    const r = await get('https://graph.instagram.com/refresh_access_token', { query: { grant_type: 'ig_refresh_token', access_token: credentials.access_token } });
    return { credentials: { access_token: r.access_token }, expires: Date.now() + (r.expires_in || 5184000) * 1000 };
  },

  async accounts({ credentials }) {
    const me = await get(`${G}/me`, { query: { fields: 'user_id,username,name,profile_picture_url,account_type,followers_count', access_token: credentials.access_token } });
    return [{
      remote_id: String(me.user_id || me.id), name: me.name || me.username, handle: me.username, avatar: me.profile_picture_url || '', kind: (me.account_type || 'business').toLowerCase(),
      meta: { ig_id: String(me.user_id || me.id), username: me.username },
    }];
  },

  async publish(ctx, { target, media, caption }) {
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
      creationId = await createContainer(ctx, { media_type: 'REELS', video_url: needUrl(v), caption, share_to_feed: target.options?.share_to_feed === false ? 'false' : 'true' });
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
    const me = await get(`${G}/me`, { query: { fields: 'followers_count,follows_count,media_count', access_token: token } });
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
