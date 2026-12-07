// Threads – Threads-API (Meta). Veröffentlichen über Container, Medien über öffentliche Adresse.
import { get, post, form, poll, PlatformError } from './http.js';

const G = 'https://graph.threads.net/v1.0';
const SCOPES = ['threads_basic', 'threads_content_publish', 'threads_manage_replies', 'threads_read_replies', 'threads_manage_insights'];
const tok = (ctx) => ctx.credentials.access_token;
const uid = (ctx) => ctx.meta.user_id || ctx.account.remote_id;

function needUrl(m) {
  if (!m.url) throw new PlatformError('Threads holt Bilder und Videos über eine öffentliche Adresse ab. Bitte unter Einstellungen die „Medienablage“ einrichten – oder einen reinen Textbeitrag posten.');
  return m.url;
}

async function container(ctx, params) {
  const r = await post(`${G}/${uid(ctx)}/threads`, form({ ...params, access_token: tok(ctx) }));
  return r.id;
}

async function waitReady(ctx, id) {
  return poll(async () => {
    const s = await get(`${G}/${id}`, { query: { fields: 'status,error_message', access_token: tok(ctx) } });
    if (s.status === 'FINISHED' || s.status === 'PUBLISHED') return true;
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new PlatformError(`Threads konnte das Medium nicht verarbeiten: ${s.error_message || s.status}`);
    return undefined;
  }, { every: 3000, max: 100 });
}

async function publishContainer(ctx, id) {
  await waitReady(ctx, id);
  const r = await post(`${G}/${uid(ctx)}/threads_publish`, form({ creation_id: id, access_token: tok(ctx) }));
  return r.id;
}

export default {
  authUrl({ app, redirectUri, state }) {
    const u = new URL('https://threads.net/oauth/authorize');
    u.search = new URLSearchParams({ client_id: app.client_id, redirect_uri: redirectUri, scope: SCOPES.join(','), response_type: 'code', state }).toString();
    return u.toString();
  },

  async exchange({ app, code, redirectUri }) {
    const short = await post('https://graph.threads.net/oauth/access_token', form({ client_id: app.client_id, client_secret: app.client_secret, grant_type: 'authorization_code', redirect_uri: redirectUri, code }));
    const long = await get('https://graph.threads.net/access_token', { query: { grant_type: 'th_exchange_token', client_secret: app.client_secret, access_token: short.access_token } });
    return { credentials: { access_token: long.access_token, user_id: String(short.user_id || '') }, expires: Date.now() + (long.expires_in || 5184000) * 1000 };
  },

  async refresh({ credentials }) {
    const r = await get('https://graph.threads.net/refresh_access_token', { query: { grant_type: 'th_refresh_token', access_token: credentials.access_token } });
    return { credentials: { access_token: r.access_token }, expires: Date.now() + (r.expires_in || 5184000) * 1000 };
  },

  async accounts({ credentials }) {
    const me = await get(`${G}/me`, { query: { fields: 'id,username,name,threads_profile_picture_url', access_token: credentials.access_token } });
    return [{ remote_id: String(me.id), name: me.name || me.username, handle: me.username, avatar: me.threads_profile_picture_url || '', kind: 'profile', meta: { user_id: String(me.id), username: me.username } }];
  },

  async publish(ctx, { media, caption }) {
    let id;
    if (!media.length) {
      if (!caption) throw new PlatformError('Der Beitrag ist leer.');
      id = await container(ctx, { media_type: 'TEXT', text: caption });
    } else if (media.length === 1) {
      const m = media[0];
      id = await container(ctx, m.type === 'video' ? { media_type: 'VIDEO', video_url: needUrl(m), text: caption } : { media_type: 'IMAGE', image_url: needUrl(m), text: caption });
    } else {
      const children = [];
      for (const m of media.slice(0, 20)) {
        children.push(await container(ctx, m.type === 'video' ? { media_type: 'VIDEO', video_url: needUrl(m), is_carousel_item: 'true' } : { media_type: 'IMAGE', image_url: needUrl(m), is_carousel_item: 'true' }));
      }
      for (const c of children) await waitReady(ctx, c);
      id = await container(ctx, { media_type: 'CAROUSEL', children: children.join(','), text: caption });
    }
    const postId = await publishContainer(ctx, id);
    let url = null;
    try { url = (await get(`${G}/${postId}`, { query: { fields: 'permalink', access_token: tok(ctx) } })).permalink || null; } catch {}
    return { remote_id: String(postId), remote_url: url };
  },

  async accountStats(ctx) {
    const out = {};
    try {
      const r = await get(`${G}/${uid(ctx)}/threads_insights`, { query: { metric: 'views,likes,replies,reposts,followers_count', access_token: tok(ctx) } });
      for (const m of r.data || []) {
        const v = m.total_value?.value ?? (m.values || []).reduce((a, x) => a + (x.value || 0), 0);
        if (m.name === 'followers_count') out.followers = v;
        if (m.name === 'views') out.views = m.values?.length ? m.values[m.values.length - 1].value : v;
        if (m.name === 'likes' || m.name === 'replies' || m.name === 'reposts') out.engagement = (out.engagement || 0) + (v || 0);
      }
    } catch (e) { if (e.authExpired) throw e; }
    return out;
  },

  // Gibt es den Beitrag noch? true / false (gelöscht) / null (unklar)
  async exists(ctx, target) {
    try { await get(`${G}/${target.remote_id}`, { query: { fields: 'id', access_token: tok(ctx) } }); return true; } catch (e) {
      if (e.authExpired) throw e;
      if (e.status !== 404 && e.data?.error?.code !== 100) return null;
    }
    try { await get(`${G}/me`, { query: { fields: 'id', access_token: tok(ctx) } }); return false; } catch { return null; }
  },

  async postStats(ctx, target) {
    const r = await get(`${G}/${target.remote_id}/insights`, { query: { metric: 'views,likes,replies,reposts,quotes,shares', access_token: tok(ctx) } });
    const out = {};
    for (const m of r.data || []) {
      const v = m.values?.[0]?.value ?? m.total_value?.value ?? 0;
      if (m.name === 'views') out.views = v;
      if (m.name === 'likes') out.likes = v;
      if (m.name === 'replies') out.comments = v;
      if (m.name === 'reposts' || m.name === 'quotes' || m.name === 'shares') out.shares = (out.shares || 0) + v;
    }
    return out;
  },

  async comments(ctx, { targets }) {
    const out = [];
    for (const t of targets) {
      let r;
      try {
        r = await get(`${G}/${t.remote_id}/conversation`, { query: { fields: 'id,text,username,timestamp,replied_to,is_reply_owned_by_me,hide_status', reverse: 'false', access_token: tok(ctx) } });
      } catch (e) { if (e.authExpired) throw e; continue; }
      for (const c of r.data || []) {
        out.push({
          remote_id: c.id, remote_post_id: t.remote_id, parent_remote_id: c.replied_to?.id && c.replied_to.id !== t.remote_id ? c.replied_to.id : null,
          author: c.username || '', author_handle: c.username || '', text: c.text || '',
          created_at: c.timestamp ? Date.parse(c.timestamp) : Date.now(), likes: 0,
          own: c.is_reply_owned_by_me === true || c.username === ctx.meta.username,
        });
      }
    }
    return out;
  },

  async reply(ctx, { comment, text }) {
    const id = await container(ctx, { media_type: 'TEXT', text, reply_to_id: comment.remote_id });
    return { remote_id: await publishContainer(ctx, id) };
  },

  async hide(ctx, { comment }) {
    await post(`${G}/${comment.remote_id}/manage_reply`, form({ hide: 'true', access_token: tok(ctx) }));
    return true;
  },
};
