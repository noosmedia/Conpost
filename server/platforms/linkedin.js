// LinkedIn – „Sign In with LinkedIn (OpenID Connect)“ + „Share on LinkedIn“ (Posts-API).
// Unternehmensseiten und Statistiken brauchen zusätzlich die Community Management API; Fehler dabei werden ignoriert.
import fs from 'node:fs';
import { request, get, post, form, poll, PlatformError } from './http.js';

const REST = 'https://api.linkedin.com/rest';
const DEFAULT_SCOPES = 'openid profile w_member_social';
const ORG_SCOPES = 'r_organization_social w_organization_social rw_organization_admin';
// LinkedIn verlangt eine Versionsangabe (JJJJMM, etwa ein Jahr gültig). Überschreibbar über app.version.
const version = (ctx) => String(ctx?.app?.version || '202610');

const headers = (ctx, extra = {}) => ({
  Authorization: `Bearer ${ctx.credentials.access_token}`,
  'LinkedIn-Version': version(ctx),
  'X-Restli-Protocol-Version': '2.0.0',
  ...extra,
});

// LinkedIns „little text format“: reservierte Zeichen maskieren (Hashtags bleiben erhalten)
const escapeText = (s) => String(s || '').replace(/[\\|{}@[\]()<>*_~]/g, (c) => '\\' + c);
const urnEnc = (u) => encodeURIComponent(u);

async function uploadImage(ctx, owner, m) {
  const init = await post(`${REST}/images?action=initializeUpload`, { initializeUploadRequest: { owner } }, { headers: headers(ctx) });
  const { uploadUrl, image } = init.value;
  await request(uploadUrl, { method: 'PUT', body: fs.readFileSync(m.path), json: false, headers: { Authorization: `Bearer ${ctx.credentials.access_token}`, 'Content-Type': m.mime || 'application/octet-stream' } });
  return image;
}

async function uploadVideo(ctx, owner, m, thumb) {
  const size = fs.statSync(m.path).size;
  const init = await post(`${REST}/videos?action=initializeUpload`, { initializeUploadRequest: { owner, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: !!thumb } }, { headers: headers(ctx) });
  const { uploadInstructions = [], video, uploadToken = '' } = init.value;
  const fd = fs.openSync(m.path, 'r');
  const etags = [];
  try {
    for (const ins of uploadInstructions) {
      const len = ins.lastByte - ins.firstByte + 1;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, ins.firstByte);
      const r = await request(ins.uploadUrl, { method: 'PUT', body: buf, json: false, timeout: 15 * 60000, headers: { 'Content-Type': 'application/octet-stream' } });
      etags.push((r.headers.get('etag') || '').replace(/"/g, ''));
    }
  } finally { fs.closeSync(fd); }
  // Cover: eigenes Bild an die von LinkedIn gelieferte Adresse (nur wenn uploadThumbnail gesetzt war)
  if (thumb && init.value.thumbnailUploadUrl) {
    await request(init.value.thumbnailUploadUrl, { method: 'PUT', body: fs.readFileSync(thumb.path), json: false, timeout: 5 * 60000, headers: { 'media-type-family': 'STILLIMAGE', 'Content-Type': 'application/octet-stream' } });
  }
  await post(`${REST}/videos?action=finalizeUpload`, { finalizeUploadRequest: { video, uploadToken, uploadedPartIds: etags } }, { headers: headers(ctx) });
  await poll(async () => {
    const s = await get(`${REST}/videos/${urnEnc(video)}`, { headers: headers(ctx) });
    if (s.status === 'AVAILABLE') return true;
    if (s.status === 'PROCESSING_FAILED') throw new PlatformError('LinkedIn konnte das Video nicht verarbeiten.');
    return undefined;
  }, { every: 5000, max: 120 });
  return video;
}

export default {
  authUrl({ app, redirectUri, state }) {
    const scope = app.scopes || (/^(ja|true|1|yes)$/i.test(String(app.org || '').trim()) ? `${DEFAULT_SCOPES} ${ORG_SCOPES}` : DEFAULT_SCOPES);
    const u = new URL('https://www.linkedin.com/oauth/v2/authorization');
    u.search = new URLSearchParams({ response_type: 'code', client_id: app.client_id, redirect_uri: redirectUri, state, scope }).toString();
    return u.toString();
  },

  async exchange({ app, code, redirectUri }) {
    const r = await post('https://www.linkedin.com/oauth/v2/accessToken', form({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: app.client_id, client_secret: app.client_secret }));
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token || '' }, expires: Date.now() + (r.expires_in || 5184000) * 1000 };
  },

  async refresh({ app, credentials }) {
    if (!credentials.refresh_token) throw new PlatformError('LinkedIn-Anmeldung abgelaufen – bitte neu verbinden.', { authExpired: true });
    const r = await post('https://www.linkedin.com/oauth/v2/accessToken', form({ grant_type: 'refresh_token', refresh_token: credentials.refresh_token, client_id: app.client_id, client_secret: app.client_secret }));
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token || credentials.refresh_token }, expires: Date.now() + (r.expires_in || 5184000) * 1000 };
  },

  async accounts({ app, credentials }) {
    const ctx = { app, credentials };
    const me = await get('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${credentials.access_token}` } });
    const list = [{ remote_id: `person:${me.sub}`, name: me.name, handle: me.email || '', avatar: me.picture || '', kind: 'profile', meta: { author: `urn:li:person:${me.sub}` } }];
    // Unternehmensseiten, die der Nutzer verwaltet (nur mit Community Management API)
    try {
      const acl = await get(`${REST}/organizationAcls`, { query: { q: 'roleAssignee', role: 'ADMINISTRATOR', state: 'APPROVED' }, headers: headers(ctx) });
      for (const e of acl.elements || []) {
        const urn = e.organization || e.organizationTarget;
        const id = String(urn).split(':').pop();
        let name = `Unternehmen ${id}`;
        let vanity = '';
        try { const o = await get(`${REST}/organizations/${id}`, { headers: headers(ctx) }); name = o.localizedName || name; vanity = o.vanityName || ''; } catch {}
        list.push({ remote_id: `organization:${id}`, name, handle: vanity, avatar: '', kind: 'page', meta: { author: `urn:li:organization:${id}` } });
      }
    } catch { /* keine Berechtigung für Unternehmensseiten */ }
    return list;
  },

  async publish(ctx, { post: p, media, cover, caption }) {
    const author = ctx.meta.author;
    const body = {
      author, commentary: escapeText(caption), visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
    };
    const vids = media.filter((m) => m.type === 'video');
    const imgs = media.filter((m) => m.type === 'image');
    if (vids.length) {
      body.content = { media: { id: await uploadVideo(ctx, author, vids[0], cover?.media), title: (p.title || '').slice(0, 200) || undefined } };
    } else if (imgs.length === 1) {
      body.content = { media: { id: await uploadImage(ctx, author, imgs[0]) } };
    } else if (imgs.length > 1) {
      const images = [];
      for (const m of imgs.slice(0, 20)) images.push({ id: await uploadImage(ctx, author, m) });
      body.content = { multiImage: { images } };
    } else if ((p.link || '').trim()) {
      body.content = { article: { source: p.link.trim(), title: (p.title || p.link).slice(0, 200) } };
    }
    const r = await request(`${REST}/posts`, { method: 'POST', body, headers: headers(ctx) });
    const urn = r.headers.get('x-restli-id') || r.headers.get('x-linkedin-id') || '';
    if (!urn) throw new PlatformError('LinkedIn hat keine Beitrags-ID zurückgegeben.');
    return { remote_id: urn, remote_url: `https://www.linkedin.com/feed/update/${urn}/` };
  },

  async accountStats(ctx) {
    const author = ctx.meta.author || '';
    if (!author.includes('organization')) return {}; // persönliche Profile: keine Follower-Zahl über die Schnittstelle
    const out = {};
    try {
      const r = await get(`${REST}/networkSizes/${urnEnc(author)}`, { query: { edgeType: 'COMPANY_FOLLOWED_BY_MEMBER' }, headers: headers(ctx) });
      out.followers = r.firstDegreeSize ?? null;
    } catch (e) { if (e.authExpired) throw e; }
    return out;
  },

  // Gibt es den Beitrag noch? true / false (gelöscht) / null (unklar)
  async exists(ctx, target) {
    try { await get(`${REST}/posts/${urnEnc(target.remote_id)}`, { headers: headers(ctx) }); return true; } catch (e) { if (e.authExpired) throw e; return e.status === 404 ? false : null; }
  },

  async postStats(ctx, target) {
    const r = await get(`${REST}/socialActions/${urnEnc(target.remote_id)}`, { headers: headers(ctx) });
    return { likes: r.likesSummary?.totalLikes ?? null, comments: r.commentsSummary?.aggregatedTotalComments ?? r.commentsSummary?.totalFirstLevelComments ?? null };
  },

  async comments(ctx, { targets }) {
    const out = [];
    for (const t of targets) {
      let r;
      try {
        r = await get(`${REST}/socialActions/${urnEnc(t.remote_id)}/comments`, { query: { count: 50 }, headers: headers(ctx) });
      } catch (e) { if (e.authExpired) throw e; continue; }
      for (const c of r.elements || []) {
        const urn = c.commentUrn || c.$URN || `urn:li:comment:(${t.remote_id},${c.id})`;
        out.push({
          remote_id: urn, remote_post_id: t.remote_id, parent_remote_id: c.parentComment || null,
          author: c.actor || '', author_handle: c.actor || '', text: c.message?.text || '',
          created_at: c.created?.time || Date.now(), likes: c.likesSummary?.totalLikes || 0,
          own: c.actor === ctx.meta.author,
        });
      }
    }
    return out;
  },

  async reply(ctx, { comment, text }) {
    const postUrn = comment.isPost ? comment.remote_id : comment.remote_post_id;
    const body = { actor: ctx.meta.author, object: postUrn, message: { text } };
    if (!comment.isPost) body.parentComment = comment.remote_id;
    const r = await request(`${REST}/socialActions/${urnEnc(postUrn)}/comments`, { method: 'POST', body, headers: headers(ctx) });
    return { remote_id: r.headers.get('x-restli-id') || r.data?.id || null };
  },
};
