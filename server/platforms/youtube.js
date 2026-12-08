// YouTube – Google OAuth (mit PKCE, Offline-Zugang) + YouTube Data API v3 + YouTube Analytics
import fs from 'node:fs';
import { request, get, post, form, poll, PlatformError } from './http.js';

const YT = 'https://www.googleapis.com/youtube/v3';
const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];
const auth = (ctx) => ({ Authorization: `Bearer ${ctx.credentials.access_token}` });

function extractTags(text) {
  return [...new Set((text.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(1)))].slice(0, 30);
}

// Eigene Tags (Feld „YouTube-Tags“, durch Komma getrennt). Google: höchstens 500 Zeichen insgesamt,
// Tags mit Leerzeichen zählen mit Anführungszeichen.
function ownTags(str) {
  const out = []; let len = 0;
  for (const t of [...new Set(String(str || '').split(',').map((x) => x.replace(/^#/, '').trim()).filter(Boolean))]) {
    const add = t.length + (/\s/.test(t) ? 2 : 0) + (out.length ? 1 : 0);
    if (len + add > 500) break;
    out.push(t); len += add;
  }
  return out;
}

// Cover hochladen: erst wenn YouTube das Video verarbeitet hat (so verlangt es Google für Shorts)
async function setThumbnail(ctx, videoId, img) {
  await poll(async () => {
    const r = await get(`${YT}/videos`, { query: { part: 'processingDetails', id: videoId }, headers: auth(ctx) });
    const st = r.items?.[0]?.processingDetails?.processingStatus;
    if (st === 'succeeded') return true;
    if (st === 'failed' || st === 'terminated') throw new PlatformError('YouTube konnte das Video nicht verarbeiten.');
    return undefined;
  }, { every: 10000, max: 60 });
  await request('https://www.googleapis.com/upload/youtube/v3/thumbnails/set', {
    method: 'POST', query: { videoId }, body: fs.readFileSync(img.path), json: false, timeout: 5 * 60000,
    headers: { ...auth(ctx), 'Content-Type': img.mime === 'image/png' ? 'image/png' : 'image/jpeg' },
  });
}

export default {
  authUrl({ app, redirectUri, state, codeChallenge }) {
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.search = new URLSearchParams({
      client_id: app.client_id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
      access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state, code_challenge: codeChallenge, code_challenge_method: 'S256',
    }).toString();
    return u.toString();
  },

  async exchange({ app, code, redirectUri, codeVerifier }) {
    const r = await post('https://oauth2.googleapis.com/token', form({ code, client_id: app.client_id, client_secret: app.client_secret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: codeVerifier }));
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token }, expires: Date.now() + (r.expires_in || 3600) * 1000 };
  },

  async refresh({ app, credentials }) {
    if (!credentials.refresh_token) throw new PlatformError('Kein Erneuerungs-Token vorhanden', { authExpired: true });
    const r = await post('https://oauth2.googleapis.com/token', form({ client_id: app.client_id, client_secret: app.client_secret, refresh_token: credentials.refresh_token, grant_type: 'refresh_token' }));
    return { credentials: { access_token: r.access_token, refresh_token: r.refresh_token || credentials.refresh_token }, expires: Date.now() + (r.expires_in || 3600) * 1000 };
  },

  async accounts({ credentials }) {
    const r = await get(`${YT}/channels`, { query: { part: 'snippet,statistics', mine: 'true' }, headers: { Authorization: `Bearer ${credentials.access_token}` } });
    return (r.items || []).map((c) => ({
      remote_id: c.id, name: c.snippet?.title, handle: c.snippet?.customUrl || '', avatar: c.snippet?.thumbnails?.default?.url || '', kind: 'channel', meta: { channel_id: c.id },
    }));
  },

  async publish(ctx, { target, media, cover, caption, title }) {
    const v = media.find((m) => m.type === 'video');
    if (!v) throw new PlatformError('YouTube braucht ein Video.');
    let t = (title || caption.split('\n')[0] || 'Video').trim();
    let desc = caption;
    if (target.format === 'short') {
      if (!/#shorts/i.test(t) && !/#shorts/i.test(desc)) desc = desc ? `${desc}\n\n#Shorts` : '#Shorts';
    }
    t = t.replace(/[<>]/g, '').slice(0, 100);
    desc = desc.replace(/[<>]/g, '').slice(0, 5000);
    const size = fs.statSync(v.path).size;
    const meta = {
      snippet: { title: t, description: desc, tags: target.options?.tags ? ownTags(target.options.tags) : extractTags(caption), categoryId: String(target.options?.category || '22') },
      status: { privacyStatus: target.options?.privacy || 'public', selfDeclaredMadeForKids: !!target.options?.made_for_kids, embeddable: true },
    };
    const init = await request('https://www.googleapis.com/upload/youtube/v3/videos', {
      method: 'POST', query: { uploadType: 'resumable', part: 'snippet,status' }, body: meta,
      headers: { ...auth(ctx), 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': v.mime || 'video/mp4' },
    });
    const location = init.headers.get('location');
    if (!location) throw new PlatformError('YouTube hat keine Upload-Adresse geliefert.');
    // Datei als Datenstrom hochladen (auch große Videos ohne alles in den Speicher zu laden)
    const res = await fetch(location, {
      method: 'PUT', body: fs.createReadStream(v.path), duplex: 'half',
      headers: { ...auth(ctx), 'Content-Type': v.mime || 'video/mp4', 'Content-Length': String(size) },
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch {}
    if (!res.ok) throw new PlatformError(data.error?.message || `YouTube-Upload fehlgeschlagen (${res.status})`, { status: res.status, authExpired: res.status === 401 });
    const warnings = [];
    if (cover?.media) {
      // Das Video ist schon veröffentlicht – ein Fehler beim Cover wird nur gemeldet
      try { await setThumbnail(ctx, data.id, cover.media); } catch (e) { warnings.push(`Cover konnte nicht gesetzt werden: ${e.message}`); }
    }
    return { remote_id: data.id, remote_url: target.format === 'short' ? `https://www.youtube.com/shorts/${data.id}` : `https://www.youtube.com/watch?v=${data.id}`, warnings };
  },

  async accountStats(ctx) {
    const r = await get(`${YT}/channels`, { query: { part: 'statistics', mine: 'true' }, headers: auth(ctx) });
    const s = r.items?.[0]?.statistics || {};
    const out = { followers: s.hiddenSubscriberCount ? null : Number(s.subscriberCount ?? 0), posts: Number(s.videoCount ?? 0) };
    try {
      // Analytics liefert Tageswerte mit 1–2 Tagen Verzögerung
      const d = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
      const a = await get('https://youtubeanalytics.googleapis.com/v2/reports', {
        query: { ids: 'channel==MINE', startDate: d, endDate: d, metrics: 'views,likes,comments,shares,subscribersGained' }, headers: auth(ctx),
      });
      const row = a.rows?.[0];
      if (row) { out.views = row[0]; out.engagement = (row[1] || 0) + (row[2] || 0) + (row[3] || 0); }
    } catch {}
    return out;
  },

  // Gibt es das Video noch? true / false (gelöscht) / null (unklar)
  async exists(ctx, target) {
    const r = await get(`${YT}/videos`, { query: { part: 'id', id: target.remote_id }, headers: auth(ctx) });
    return (r.items || []).length > 0;
  },

  async postStats(ctx, target) {
    const r = await get(`${YT}/videos`, { query: { part: 'statistics', id: target.remote_id }, headers: auth(ctx) });
    const s = r.items?.[0]?.statistics;
    if (!s) return null;
    return { views: Number(s.viewCount || 0), likes: Number(s.likeCount || 0), comments: Number(s.commentCount || 0) };
  },

  async comments(ctx, { targets }) {
    const out = [];
    const own = ctx.meta.channel_id || ctx.account.remote_id;
    for (const t of targets) {
      let r;
      try {
        r = await get(`${YT}/commentThreads`, { query: { part: 'snippet,replies', videoId: t.remote_id, maxResults: 50, order: 'time', textFormat: 'plainText' }, headers: auth(ctx) });
      } catch (e) { if (e.authExpired) throw e; continue; }
      const push = (c, parent) => {
        const s = c.snippet || {};
        out.push({
          remote_id: c.id, remote_post_id: t.remote_id, parent_remote_id: parent || null,
          author: s.authorDisplayName || '', author_handle: s.authorDisplayName || '', author_avatar: s.authorProfileImageUrl || '',
          text: s.textOriginal || s.textDisplay || '', created_at: s.publishedAt ? Date.parse(s.publishedAt) : Date.now(), likes: s.likeCount || 0,
          own: s.authorChannelId?.value === own,
        });
      };
      for (const th of r.items || []) {
        const top = th.snippet?.topLevelComment;
        if (top) push(top, null);
        for (const rep of th.replies?.comments || []) push(rep, top?.id);
      }
    }
    return out;
  },

  async reply(ctx, { comment, text }) {
    if (comment.isPost) {
      const r = await post(`${YT}/commentThreads?part=snippet`, { snippet: { videoId: comment.remote_id, topLevelComment: { snippet: { textOriginal: text } } } }, { headers: auth(ctx) });
      return { remote_id: r.id };
    }
    const r = await post(`${YT}/comments?part=snippet`, { snippet: { parentId: comment.parent_remote_id || comment.remote_id, textOriginal: text } }, { headers: auth(ctx) });
    return { remote_id: r.id };
  },

  async hide(ctx, { comment }) {
    await request(`${YT}/comments/setModerationStatus`, { method: 'POST', query: { id: comment.remote_id, moderationStatus: 'heldForReview' }, headers: auth(ctx) });
    return true;
  },
};
