// Bluesky – AT-Protokoll mit Benutzername + App-Passwort
import fs from 'node:fs';
import { request, get, post, PlatformError } from './http.js';

const svc = (c) => String(c.service || 'https://bsky.social').replace(/\/+$/, '');
const auth = (ctx) => ({ Authorization: `Bearer ${ctx.credentials.accessJwt}` });
const SESSION_MS = 90 * 60000; // Zugangs-Token gilt etwa 2 Stunden → früher erneuern

async function createSession(service, identifier, password) {
  try {
    return await post(`${service}/xrpc/com.atproto.server.createSession`, { identifier: identifier.replace(/^@/, '').trim(), password: password.trim() });
  } catch (e) {
    if (e.status === 401 || e.status === 400) throw new PlatformError('Bluesky: Benutzername oder App-Passwort falsch.', { status: e.status });
    throw e;
  }
}

// Byte-Positionen (UTF-8) für Links und Hashtags
function facets(text) {
  const out = [];
  const enc = new TextEncoder();
  const byteIdx = (i) => enc.encode(text.slice(0, i)).length;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g)) {
    out.push({ index: { byteStart: byteIdx(m.index), byteEnd: byteIdx(m.index + m[0].length) }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }] });
  }
  for (const m of text.matchAll(/(^|\s)(#[\p{L}\p{N}_]+)/gu)) {
    const start = m.index + m[1].length;
    out.push({ index: { byteStart: byteIdx(start), byteEnd: byteIdx(start + m[2].length) }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[2].slice(1) }] });
  }
  return out;
}

async function uploadBlob(ctx, m) {
  const r = await request(`${svc(ctx.credentials)}/xrpc/com.atproto.repo.uploadBlob`, {
    method: 'POST', body: fs.readFileSync(m.path), headers: { ...auth(ctx), 'Content-Type': m.mime || 'application/octet-stream' }, timeout: 15 * 60000,
  });
  return r.data.blob;
}

const rkey = (uri) => String(uri).split('/').pop();

async function getPost(ctx, uri) {
  const r = await get(`${svc(ctx.credentials)}/xrpc/app.bsky.feed.getPosts`, { query: { uris: uri }, headers: auth(ctx) });
  return r.posts?.[0];
}

async function createPost(ctx, record) {
  const r = await post(`${svc(ctx.credentials)}/xrpc/com.atproto.repo.createRecord`, {
    repo: ctx.credentials.did, collection: 'app.bsky.feed.post', record: { $type: 'app.bsky.feed.post', createdAt: new Date().toISOString(), ...record },
  }, { headers: auth(ctx) });
  return r;
}

export default {
  async login({ fields }) {
    const service = String(fields.service || 'https://bsky.social').replace(/\/+$/, '');
    if (!fields.identifier || !fields.password) throw new PlatformError('Bitte Benutzername und App-Passwort eintragen.');
    const s = await createSession(service, fields.identifier, fields.password);
    return { credentials: { service, identifier: fields.identifier, password: fields.password, accessJwt: s.accessJwt, refreshJwt: s.refreshJwt, did: s.did, handle: s.handle }, expires: Date.now() + SESSION_MS };
  },

  async refresh({ credentials }) {
    const service = svc(credentials);
    try {
      const s = await post(`${service}/xrpc/com.atproto.server.refreshSession`, undefined, { headers: { Authorization: `Bearer ${credentials.refreshJwt}` } });
      return { credentials: { accessJwt: s.accessJwt, refreshJwt: s.refreshJwt, did: s.did }, expires: Date.now() + SESSION_MS };
    } catch {
      // Erneuerungs-Token abgelaufen → mit App-Passwort neu anmelden
      const s = await createSession(service, credentials.identifier, credentials.password);
      return { credentials: { accessJwt: s.accessJwt, refreshJwt: s.refreshJwt, did: s.did }, expires: Date.now() + SESSION_MS };
    }
  },

  async accounts({ credentials }) {
    const p = await get(`${svc(credentials)}/xrpc/app.bsky.actor.getProfile`, { query: { actor: credentials.did }, headers: { Authorization: `Bearer ${credentials.accessJwt}` } });
    return [{ remote_id: credentials.did, name: p.displayName || p.handle, handle: p.handle, avatar: p.avatar || '', kind: 'profile', meta: { did: credentials.did, handle: p.handle } }];
  },

  async publish(ctx, { media, caption }) {
    const record = { text: caption, langs: ['de'] };
    const f = facets(caption);
    if (f.length) record.facets = f;
    const vids = media.filter((m) => m.type === 'video');
    const imgs = media.filter((m) => m.type === 'image');
    if (vids.length) {
      const v = vids[0];
      const blob = await uploadBlob(ctx, v);
      record.embed = { $type: 'app.bsky.embed.video', video: blob, ...(v.width && v.height ? { aspectRatio: { width: v.width, height: v.height } } : {}) };
    } else if (imgs.length) {
      const images = [];
      for (const m of imgs.slice(0, 4)) {
        if (m.size && m.size > 1000000) throw new PlatformError(`Bluesky erlaubt Bilder bis 1 MB („${m.original_name || m.title}“ ist größer).`);
        images.push({ alt: '', image: await uploadBlob(ctx, m), ...(m.width && m.height ? { aspectRatio: { width: m.width, height: m.height } } : {}) });
      }
      record.embed = { $type: 'app.bsky.embed.images', images };
    }
    if (!record.text && !record.embed) throw new PlatformError('Der Beitrag ist leer.');
    const r = await createPost(ctx, record);
    const handle = ctx.meta.handle || ctx.account.handle || ctx.credentials.did;
    return { remote_id: r.uri, remote_url: `https://bsky.app/profile/${handle}/post/${rkey(r.uri)}` };
  },

  async accountStats(ctx) {
    const p = await get(`${svc(ctx.credentials)}/xrpc/app.bsky.actor.getProfile`, { query: { actor: ctx.credentials.did }, headers: auth(ctx) });
    return { followers: p.followersCount ?? null, following: p.followsCount ?? null, posts: p.postsCount ?? null };
  },

  // Gibt es den Beitrag noch? getPosts lässt gelöschte Beiträge einfach weg
  async exists(ctx, target) {
    return !!(await getPost(ctx, target.remote_id));
  },

  async postStats(ctx, target) {
    const p = await getPost(ctx, target.remote_id);
    if (!p) return null;
    return { likes: p.likeCount || 0, comments: p.replyCount || 0, shares: (p.repostCount || 0) + (p.quoteCount || 0) };
  },

  async comments(ctx, { targets }) {
    const own = new Set(targets.map((t) => t.remote_id));
    const r = await get(`${svc(ctx.credentials)}/xrpc/app.bsky.notification.listNotifications`, { query: { limit: 100 }, headers: auth(ctx) });
    const out = [];
    for (const n of r.notifications || []) {
      if (n.reason !== 'reply') continue;
      const rec = n.record || {};
      const root = rec.reply?.root?.uri;
      const parent = rec.reply?.parent?.uri;
      out.push({
        remote_id: n.uri, remote_post_id: root || parent || null, parent_remote_id: parent && parent !== root ? parent : null,
        author: n.author?.displayName || n.author?.handle || '', author_handle: n.author?.handle || '', author_avatar: n.author?.avatar || '',
        text: rec.text || '', created_at: Date.parse(rec.createdAt || n.indexedAt) || Date.now(), likes: 0,
        own: n.author?.did === ctx.credentials.did,
      });
    }
    return out;
  },

  async reply(ctx, { comment, text }) {
    const parent = await getPost(ctx, comment.remote_id);
    if (!parent) throw new PlatformError('Der Bluesky-Beitrag wurde nicht gefunden.');
    const parentRef = { uri: parent.uri, cid: parent.cid };
    const root = parent.record?.reply?.root || parentRef;
    const record = { text, langs: ['de'], reply: { root, parent: parentRef } };
    const f = facets(text);
    if (f.length) record.facets = f;
    const r = await createPost(ctx, record);
    return { remote_id: r.uri };
  },
};
