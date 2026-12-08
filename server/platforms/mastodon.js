// Mastodon – Server-Adresse + Zugriffstoken (Einstellungen → Entwicklung)
import crypto from 'node:crypto';
import { get, post, fileBlob, poll, PlatformError } from './http.js';

const base = (c) => {
  let u = String(c.instance || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//.test(u)) u = 'https://' + u;
  return u;
};
const auth = (ctx) => ({ Authorization: `Bearer ${ctx.credentials.token}` });

async function verify(credentials) {
  try {
    return await get(`${base(credentials)}/api/v1/accounts/verify_credentials`, { headers: { Authorization: `Bearer ${credentials.token}` } });
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw new PlatformError('Mastodon: Das Zugriffstoken ist ungültig.', { authExpired: true, status: e.status });
    throw e;
  }
}

export default {
  async login({ fields }) {
    const credentials = { instance: base(fields), token: String(fields.token || '').trim() };
    if (!credentials.instance || !credentials.token) throw new PlatformError('Bitte Server-Adresse und Zugriffstoken eintragen.');
    await verify(credentials);
    return { credentials, expires: null };
  },

  async accounts({ credentials }) {
    const a = await verify(credentials);
    const host = new URL(base(credentials)).host;
    return [{ remote_id: `${host}:${a.id}`, name: a.display_name || a.username, handle: `${a.acct}@${host}`, avatar: a.avatar || '', kind: 'profile', meta: { id: a.id, acct: a.acct, host } }];
  },

  async publish(ctx, { media, cover, caption }) {
    const ids = [];
    for (const m of media.slice(0, 4)) {
      const fd = new FormData();
      fd.set('file', fileBlob(m.path, m.mime), m.original_name || 'datei');
      // Cover für Videos (Parameter „thumbnail“, seit Mastodon 3.2)
      if (m.type === 'video' && cover?.media) fd.set('thumbnail', fileBlob(cover.media.path, cover.media.mime), cover.media.original_name || 'cover.jpg');
      const r = await post(`${base(ctx.credentials)}/api/v2/media`, fd, { headers: auth(ctx), timeout: 15 * 60000 });
      // 202 = wird noch verarbeitet → warten, bis eine Adresse da ist
      if (!r.url) {
        await poll(async () => {
          try {
            const s = await get(`${base(ctx.credentials)}/api/v1/media/${r.id}`, { headers: auth(ctx) });
            return s.url ? true : undefined;
          } catch (e) { if (e.status === 206) return undefined; throw e; }
        }, { every: 3000, max: 100 });
      }
      ids.push(r.id);
    }
    if (!caption && !ids.length) throw new PlatformError('Der Beitrag ist leer.');
    const r = await post(`${base(ctx.credentials)}/api/v1/statuses`, { status: caption, media_ids: ids, visibility: 'public' }, { headers: { ...auth(ctx), 'Idempotency-Key': crypto.randomUUID() } });
    return { remote_id: String(r.id), remote_url: r.url || null };
  },

  async accountStats(ctx) {
    const a = await verify(ctx.credentials);
    return { followers: a.followers_count, following: a.following_count, posts: a.statuses_count };
  },

  // Gibt es den Beitrag noch? true / false (gelöscht) / null (unklar)
  async exists(ctx, target) {
    try { await get(`${base(ctx.credentials)}/api/v1/statuses/${target.remote_id}`, { headers: auth(ctx) }); return true; } catch (e) { if (e.authExpired) throw e; return e.status === 404 ? false : null; }
  },

  async postStats(ctx, target) {
    const s = await get(`${base(ctx.credentials)}/api/v1/statuses/${target.remote_id}`, { headers: auth(ctx) });
    return { likes: s.favourites_count, shares: s.reblogs_count, comments: s.replies_count };
  },

  async comments(ctx, { targets }) {
    const out = [];
    const strip = (h) => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p>/gi, '\n\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
    for (const t of targets) {
      let r;
      try { r = await get(`${base(ctx.credentials)}/api/v1/statuses/${t.remote_id}/context`, { headers: auth(ctx) }); } catch (e) { if (e.authExpired) throw e; continue; }
      for (const s of r.descendants || []) {
        out.push({
          remote_id: s.id, remote_post_id: t.remote_id, parent_remote_id: s.in_reply_to_id && s.in_reply_to_id !== t.remote_id ? s.in_reply_to_id : null,
          author: s.account?.display_name || s.account?.username || '', author_handle: s.account?.acct || '', author_avatar: s.account?.avatar || '',
          text: strip(s.content), created_at: Date.parse(s.created_at) || Date.now(), likes: s.favourites_count || 0,
          own: String(s.account?.id) === String(ctx.meta.id),
        });
      }
    }
    return out;
  },

  async reply(ctx, { comment, text }) {
    let status = text;
    if (!comment.isPost && comment.author_handle && !text.includes('@' + comment.author_handle)) status = `@${comment.author_handle} ${text}`;
    const r = await post(`${base(ctx.credentials)}/api/v1/statuses`, { status, in_reply_to_id: comment.remote_id, visibility: 'public' }, { headers: { ...auth(ctx), 'Idempotency-Key': crypto.randomUUID() } });
    return { remote_id: String(r.id) };
  },
};
