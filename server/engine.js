// Automatik: Veröffentlichen, Warteschlange, Statistiken, Kommentare, Auto-Antworten
import { EventEmitter } from 'node:events';
import { db, J, getSettings, setSettings, log, dayKey } from './db.js';
import { PLATFORMS, FORMATS } from './platforms/catalog.js';
import { withAccount, adapter } from './platforms/index.js';
import { getMedia, publicMediaUrl } from './media.js';
import { mediaHostConfigured, stageMedia, unstage, cleanupStale } from './mediahost.js';
import { suggestReply, quickSentiment, aiAvailable } from './ai.js';

export const events = new EventEmitter();
events.setMaxListeners(50);
export const emit = (type, data = {}) => events.emit('event', { type, ...data, at: Date.now() });

const busy = new Set(); // Beiträge, die gerade veröffentlicht werden

// ------------------------------------------------------------------ Text je Plattform
// opts = Einstellungen des Ziels (eigene Hashtags je Plattform: own_hashtags + hashtags)
export function captionFor(post, platform, opts = {}) {
  const ov = J(post.overrides, {});
  let text = (ov[platform] ?? post.caption ?? '').trim();
  const tags = (opts.own_hashtags ? String(opts.hashtags || '') : (post.hashtags || '')).trim();
  if (tags && !ov[platform]) text = text ? `${text}\n\n${tags}` : tags;
  const sig = (getSettings().signature || '').trim();
  if (sig && !ov[platform] && platform !== 'x' && platform !== 'bluesky') text = text ? `${text}\n\n${sig}` : sig;
  return text;
}

// Prüft einen Beitrag gegen die Grenzen der Plattformen (wird auch von der Oberfläche benutzt)
// Medien eines Ziels: eigene Zuweisung (options.media) oder die gemeinsamen Medien des Beitrags
export function targetMedia(target, postMedia) {
  const o = J(target.options, target.options || {});
  if (Array.isArray(o.media) && o.media.length) return o.media.map(Number).map(getMedia).filter(Boolean);
  return postMedia;
}

// Cover eines Ziels: eigenes Bild (cover_media) oder Zeitpunkt im Video (cover_ms)
export function targetCover(target) {
  const o = J(target.options, target.options || {});
  const media = o.cover_media ? getMedia(Number(o.cover_media)) : null;
  const ms = o.cover_ms != null && o.cover_ms !== '' ? Math.max(0, Math.round(Number(o.cover_ms))) : null;
  return media || ms != null ? { media, ms } : null;
}

const ratioTxt = (r) => (r >= 1 ? `${r.toFixed(2).replace('.', ',')}:1` : `1:${(1 / r).toFixed(2).replace('.', ',')}`);

// Prüft eine Datei gegen die Vorgaben der Beitragsart (SPECS im Katalog)
function specProblems(p, fmt, rows) {
  const out = [];
  const spec = p.specs?.[fmt] || {};
  for (const m of rows) {
    const s = spec[m.type];
    if (!s) continue;
    const what = m.type === 'video' ? 'Video' : 'Bild';
    const label = `${p.name} ${FORMATS[fmt]?.label || fmt}`;
    if (m.width && m.height && (s.min != null || s.max != null)) {
      const r = m.width / m.height;
      if ((s.min != null && r < s.min - 0.01) || (s.max != null && r > s.max + 0.01)) {
        out.push(`${label}: ${what} hat das Seitenverhältnis ${ratioTxt(r)} (${m.width}x${m.height}) – erwartet ${s.ratio || 'anderes Format'}`);
      }
    }
    if (s.minPx && m.width && m.height && (Math.min(m.width, m.height) < Math.min(...s.minPx) || Math.max(m.width, m.height) < Math.max(...s.minPx))) {
      out.push(`${label}: ${what} ist zu klein (${m.width}x${m.height}, mindestens ${s.minPx.join('x')})`);
    }
    if (s.maxPx && m.width && m.height && Math.max(m.width, m.height) > s.maxPx) out.push(`${label}: ${what} ist zu groß (${m.width}x${m.height}, höchstens ${s.maxPx} Pixel)`);
    if (m.type === 'video' && m.duration) {
      if (s.minSec && m.duration < s.minSec - 0.05) out.push(`${label}: Video zu kurz (${m.duration.toFixed(1).replace('.', ',')} s, mindestens ${String(s.minSec).replace('.', ',')} s)`);
      if (s.maxSec && m.duration > s.maxSec + 0.5) out.push(`${label}: Video zu lang (${Math.round(m.duration)} s, höchstens ${s.maxSec} s)`);
    }
    if (s.maxMB && m.size && m.size > s.maxMB * 1024 * 1024) out.push(`${label}: ${what} zu groß (${Math.round(m.size / 1048576)} MB, höchstens ${s.maxMB} MB)`);
  }
  return out;
}

export function validateTarget(post, target, account, postMedia) {
  const p = PLATFORMS[account.platform];
  const problems = [];
  if (!p) return ['Unbekannte Plattform'];
  const opts = J(target.options, target.options || {});
  const mediaRows = targetMedia(target, postMedia);
  const text = captionFor(post, account.platform, opts);
  if (p.captionMax && text.length > p.captionMax) problems.push(`Text zu lang für ${p.name} (${text.length}/${p.captionMax} Zeichen)`);
  if (p.hashtagMax && (text.match(/#[\p{L}\p{N}_]+/gu) || []).length > p.hashtagMax) problems.push(`Höchstens ${p.hashtagMax} Hashtags bei ${p.name}`);
  const fmt = target.format;
  if (!p.formats.includes(fmt)) problems.push(`${p.name} unterstützt das Format „${fmt}“ nicht`);
  const imgs = mediaRows.filter((m) => m.type === 'image');
  const vids = mediaRows.filter((m) => m.type === 'video');
  if (p.needsMedia && !mediaRows.length) problems.push(`${p.name} braucht ein Bild oder Video`);
  if (['reel', 'short', 'video'].includes(fmt) && !vids.length) problems.push(`Für „${fmt}“ wird ein Video gebraucht`);
  if (fmt === 'text' && mediaRows.length) problems.push('Ein Textbeitrag hat keine Medien – wähle „Beitrag“');
  if (!p.media.video && vids.length) problems.push(`${p.name} nimmt hier keine Videos`);
  if (!p.media.image && imgs.length) problems.push(`${p.name} nimmt keine Bilder`);
  if (p.media.maxImages && imgs.length > p.media.maxImages) problems.push(`Höchstens ${p.media.maxImages} Bilder bei ${p.name}`);
  problems.push(...specProblems(p, fmt, mediaRows));
  const cover = targetCover(target);
  if (cover && vids.length) {
    const cv = p.cover || {};
    if (cover.media && !(cv.image || []).includes(fmt)) problems.push(`${p.name} ${FORMATS[fmt]?.label || fmt}: ein eigenes Cover-Bild nimmt die Plattform hier nicht an`);
    if (cover.media && cover.media.type !== 'image') problems.push(`${p.name}: Das Cover muss ein Bild sein`);
    if (cover.media && account.platform === 'instagram' && !/jpe?g/i.test(cover.media.mime || '')) problems.push('Instagram: Das Cover-Bild muss eine JPEG-Datei sein');
    if (cover.media && account.platform === 'instagram' && cover.media.size > 8 * 1048576) problems.push('Instagram: Das Cover-Bild darf höchstens 8 MB groß sein');
    if (!cover.media && cover.ms != null && !(cv.frame || []).includes(fmt)) problems.push(`${p.name} ${FORMATS[fmt]?.label || fmt}: ein Bild aus dem Video als Cover ist hier nicht möglich`);
    if (!cover.media && cover.ms != null && vids[0]?.duration && cover.ms / 1000 > vids[0].duration) problems.push(`${p.name}: Der Cover-Zeitpunkt liegt hinter dem Videoende`);
  }
  if (p.needsPublicMedia && mediaRows.length && !getSettings().publicBaseUrl && !mediaHostConfigured()) problems.push(`${p.name} braucht für Medien eine Medienablage (Einstellungen → Medienablage)`);
  if (account.platform === 'pinterest' && !J(target.options, {}).board_id) problems.push('Bitte eine Pinterest-Pinnwand wählen');
  if (account.platform === 'youtube' && !(post.title || '').trim()) problems.push('YouTube braucht einen Titel');
  if (account.platform === 'tiktok') {
    const o = J(target.options, target.options || {});
    if (!o.privacy) problems.push('TikTok: Bitte die Sichtbarkeit auswählen');
    if (o.commercial && !o.brand_organic && !o.brand_content) problems.push('TikTok: Bitte angeben, wen der Inhalt bewirbt');
    if (o.commercial && o.brand_content && o.privacy === 'SELF_ONLY') problems.push('TikTok: Markeninhalte können nicht auf „Nur ich“ gestellt werden');
  }
  if (account.status === 'expired') problems.push(`${p.name}: Anmeldung abgelaufen – Konto neu verbinden`);
  return problems;
}

function postStatusFromTargets(postId) {
  const t = db.prepare('SELECT status FROM post_targets WHERE post_id = ?').all(postId).map((r) => r.status);
  if (!t.length) return 'draft';
  if (t.every((s) => s === 'deleted')) return 'deleted';
  if (t.every((s) => s === 'published' || s === 'skipped' || s === 'deleted')) return 'published';
  if (t.some((s) => s === 'publishing')) return 'publishing';
  if (t.some((s) => s === 'published')) return t.some((s) => s === 'pending') ? 'publishing' : 'partial';
  if (t.every((s) => s === 'failed')) return 'failed';
  return 'publishing';
}

// ------------------------------------------------------------------ Veröffentlichen
export async function publishPost(postId, { onlyFailed = false } = {}) {
  if (busy.has(postId)) return;
  busy.add(postId);
  try {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!post) return;
    db.prepare("UPDATE posts SET status = 'publishing', updated_at = ? WHERE id = ?").run(Date.now(), postId);
    emit('post', { id: postId, status: 'publishing' });
    const mediaRows = J(post.media, []).map(getMedia).filter(Boolean);
    const targets = db.prepare(`SELECT t.*, a.platform, a.name AS account_name FROM post_targets t JOIN accounts a ON a.id = t.account_id
      WHERE t.post_id = ? AND t.status IN (${onlyFailed ? "'failed'" : "'pending','failed'"})`).all(postId);
    const tMedia = new Map(targets.map((t) => [t.id, targetMedia(t, mediaRows)]));
    const tCover = new Map(targets.map((t) => [t.id, targetCover(t)]));

    // Plattformen, die Medien selbst über eine öffentliche Adresse abholen: Dateien kurz in die Medienablage legen
    const needsUrl = (t) => PLATFORMS[t.platform]?.needsPublicMedia || (t.platform === 'tiktok' && tMedia.get(t.id).some((m) => m.type === 'image'));
    const toStage = new Map();
    for (const t of targets) {
      if (!needsUrl(t)) continue;
      for (const m of tMedia.get(t.id)) toStage.set(m.id, m);
      const c = tCover.get(t.id);
      if (c?.media && t.platform === 'instagram') toStage.set(c.media.id, c.media);
    }
    let staged = { urls: new Map(), names: [] };
    let stageError = null;
    if (toStage.size && mediaHostConfigured()) {
      try { staged = await stageMedia([...toStage.values()]); } catch (e) { stageError = e; }
    }
    const withUrl = (m) => (m ? { ...m, url: staged.urls.get(m.id) || publicMediaUrl(m) } : m);

    await Promise.all(targets.map(async (t) => {
      const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(t.account_id);
      const name = PLATFORMS[account.platform]?.name || account.platform;
      db.prepare("UPDATE post_targets SET status = 'publishing', attempts = attempts + 1, error = NULL WHERE id = ?").run(t.id);
      emit('target', { id: t.id, post: postId, status: 'publishing' });
      try {
        const problems = validateTarget(post, t, account, mediaRows);
        if (problems.length) throw new Error(problems.join(' · '));
        if (stageError && needsUrl(t)) throw stageError;
        const media = tMedia.get(t.id).map(withUrl);
        const c = tCover.get(t.id);
        const cover = c ? { media: withUrl(c.media), ms: c.ms } : null;
        const opts = J(t.options, {});
        const caption = captionFor(post, account.platform, opts);
        const res = await withAccount(account, (ad, ctx) => ad.publish(ctx, { post, target: { ...t, options: opts }, media, cover, caption, title: post.title || '' }));
        for (const w of res?.warnings || []) log('error', `${name} (${account.name}): ${w}`, account.platform, postId);
        db.prepare("UPDATE post_targets SET status = 'published', remote_id = ?, remote_url = ?, published_at = ?, error = NULL WHERE id = ?")
          .run(res?.remote_id || null, res?.remote_url || null, Date.now(), t.id);
        log('publish', `Veröffentlicht auf ${name} (${account.name})`, account.platform, postId);
        emit('target', { id: t.id, post: postId, status: 'published', url: res?.remote_url });
        // erster Kommentar
        if (post.first_comment && res?.remote_id) {
          const ad = await adapter(account.platform);
          if (ad.reply) {
            withAccount(account, (a, ctx) => a.reply(ctx, { comment: { remote_id: res.remote_id, remote_post_id: res.remote_id, isPost: true }, text: post.first_comment })).catch(() => {});
          }
        }
      } catch (e) {
        db.prepare("UPDATE post_targets SET status = 'failed', error = ? WHERE id = ?").run(String(e.message || e).slice(0, 1000), t.id);
        log('error', `${name} (${account.name}): ${e.message}`, account.platform, postId);
        emit('target', { id: t.id, post: postId, status: 'failed', error: e.message });
      }
    }));
    // Plattformen haben die Dateien abgeholt (Adapter warten darauf) → aus der Ablage löschen
    if (staged.names.length) await unstage(staged.names);

    const status = postStatusFromTargets(postId);
    db.prepare('UPDATE posts SET status = ?, published_at = CASE WHEN ? IN (\'published\',\'partial\') THEN ? ELSE published_at END, updated_at = ? WHERE id = ?')
      .run(status, status, Date.now(), Date.now(), postId);
    const used = new Set([...tMedia.values()].flat().map((m) => m.id));
    for (const id of used) db.prepare('UPDATE media SET used_count = used_count + 1 WHERE id = ?').run(id);
    emit('post', { id: postId, status });
    return status;
  } finally {
    busy.delete(postId);
  }
}

// ------------------------------------------------------------------ Warteschlange
// Nächste freie Sendezeit nach `after` (ms). Belegte Zeiten werden übersprungen.
export function nextSlotTime(after = Date.now(), accountIds = null) {
  const slots = db.prepare('SELECT * FROM slots WHERE active = 1').all();
  if (!slots.length) return null;
  const taken = new Set(db.prepare("SELECT scheduled_at FROM posts WHERE status IN ('scheduled','queued') AND scheduled_at IS NOT NULL").all().map((r) => r.scheduled_at));
  const start = new Date(after);
  for (let d = 0; d < 120; d++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d);
    const cands = slots
      .filter((s) => s.weekday === day.getDay())
      .filter((s) => {
        if (!accountIds) return true;
        const acc = J(s.accounts, []);
        return !acc.length || accountIds.some((a) => acc.includes(a));
      })
      .map((s) => { const [h, m] = s.time.split(':').map(Number); return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime(); })
      .sort((a, b) => a - b);
    for (const t of cands) if (t > after + 60000 && !taken.has(t)) return t;
  }
  return null;
}

// Beitrag in die Warteschlange stellen → bekommt die nächste freie Sendezeit
export function enqueue(postId) {
  const accs = db.prepare('SELECT account_id FROM post_targets WHERE post_id = ?').all(postId).map((r) => r.account_id);
  const t = nextSlotTime(Date.now(), accs.length ? accs : null);
  if (!t) throw Object.assign(new Error('Keine Sendezeiten angelegt. Unter „Warteschlange“ feste Sendezeiten festlegen.'), { status: 400 });
  db.prepare("UPDATE posts SET status = 'queued', scheduled_at = ?, updated_at = ? WHERE id = ?").run(t, Date.now(), postId);
  return t;
}

// Warteschlange neu ordnen (nach Löschen/Verschieben): Beiträge rücken auf freie Zeiten nach
export function reflowQueue() {
  const queued = db.prepare("SELECT id FROM posts WHERE status = 'queued' ORDER BY scheduled_at ASC, id ASC").all();
  db.prepare("UPDATE posts SET scheduled_at = NULL WHERE status = 'queued'").run();
  let after = Date.now();
  for (const q of queued) {
    const accs = db.prepare('SELECT account_id FROM post_targets WHERE post_id = ?').all(q.id).map((r) => r.account_id);
    const t = nextSlotTime(after, accs.length ? accs : null);
    if (!t) break;
    db.prepare('UPDATE posts SET scheduled_at = ? WHERE id = ?').run(t, q.id);
  }
}

// Immergrüne Inhalte erneut einplanen, wenn die Warteschlange leer läuft
function recycleEvergreen() {
  const s = getSettings();
  if (!s.recycleEvergreen) return;
  const queued = db.prepare("SELECT COUNT(*) AS n FROM posts WHERE status = 'queued'").get().n;
  if (queued >= 3) return;
  const last = db.prepare(`SELECT p.* FROM posts p WHERE p.status = 'published' AND p.demo = 0 AND EXISTS (
      SELECT 1 FROM media m WHERE m.evergreen = 1 AND p.media LIKE '%' || m.id || '%')
    ORDER BY p.published_at ASC LIMIT 1`).get();
  if (!last || Date.now() - last.published_at < 14 * 86400000) return;
  const r = db.prepare(`INSERT INTO posts (title, caption, hashtags, first_comment, link, media, overrides, status, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', 'auto', ?, ?)`).run(last.title, last.caption, last.hashtags, last.first_comment, last.link, last.media, last.overrides, Date.now(), Date.now());
  const id = Number(r.lastInsertRowid);
  for (const t of db.prepare('SELECT account_id, format, options FROM post_targets WHERE post_id = ?').all(last.id)) {
    db.prepare('INSERT INTO post_targets (post_id, account_id, format, options) VALUES (?, ?, ?, ?)').run(id, t.account_id, t.format, t.options);
  }
  try { enqueue(id); log('rule', `Immergrüner Beitrag „${last.title || 'ohne Titel'}“ neu eingeplant`); } catch { db.prepare('DELETE FROM posts WHERE id = ?').run(id); }
}

// ------------------------------------------------------------------ Statistiken
export async function syncStats(account) {
  const ad = await adapter(account.platform);
  if (account.demo) return;
  const today = dayKey();
  if (ad.accountStats) {
    const s = await withAccount(account, (a, ctx) => a.accountStats(ctx));
    if (s) {
      db.prepare(`INSERT INTO account_stats (account_id, day, followers, following, posts, impressions, reach, views, engagement, profile_views)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(account_id, day) DO UPDATE SET
        followers = COALESCE(excluded.followers, followers), following = COALESCE(excluded.following, following), posts = COALESCE(excluded.posts, posts),
        impressions = COALESCE(excluded.impressions, impressions), reach = COALESCE(excluded.reach, reach), views = COALESCE(excluded.views, views),
        engagement = COALESCE(excluded.engagement, engagement), profile_views = COALESCE(excluded.profile_views, profile_views)`)
        .run(account.id, today, s.followers ?? null, s.following ?? null, s.posts ?? null, s.impressions ?? null, s.reach ?? null, s.views ?? null, s.engagement ?? null, s.profile_views ?? null);
    }
  }
  if (ad.postStats) {
    const targets = db.prepare(`SELECT * FROM post_targets WHERE account_id = ? AND status = 'published' AND remote_id IS NOT NULL
      AND published_at > ? ORDER BY published_at DESC LIMIT 50`).all(account.id, Date.now() - 90 * 86400000);
    for (const t of targets) {
      // Wurde der Beitrag direkt auf der Plattform gelöscht?
      if (ad.exists && await checkDeleted(account, ad, t)) continue;
      try {
        const s = await withAccount(account, (a, ctx) => a.postStats(ctx, { ...t, options: J(t.options, {}) }));
        if (s) db.prepare('UPDATE post_targets SET views = ?, likes = ?, comments = ?, shares = ?, saves = ?, reach = ?, stats_at = ? WHERE id = ?')
          .run(s.views ?? t.views, s.likes ?? t.likes, s.comments ?? t.comments, s.shares ?? t.shares, s.saves ?? t.saves, s.reach ?? t.reach, Date.now(), t.id);
      } catch (e) {
        if (e.authExpired) throw e;
      }
    }
  }
  db.prepare('UPDATE accounts SET last_sync = ? WHERE id = ?').run(Date.now(), account.id);
}

// Gelöscht erst nach zwei Prüfungen im Abstand von mindestens 2 Minuten, die den Beitrag nicht finden
// (schützt vor einer einzelnen Störung). Merkliste in den Einstellungen: { targetId: zuerst vermisst }.
async function checkDeleted(account, ad, t) {
  let ex = null;
  try { ex = await withAccount(account, (a, ctx) => a.exists(ctx, { ...t, options: J(t.options, {}) })); } catch (e) { if (e.authExpired) throw e; return false; }
  const missing = { ...(getSettings().missingTargets || {}) };
  if (ex !== false) {
    if (missing[t.id]) { delete missing[t.id]; setSettings({ missingTargets: missing }); }
    return false;
  }
  if (!missing[t.id]) { missing[t.id] = Date.now(); setSettings({ missingTargets: missing }); return false; }
  if (Date.now() - missing[t.id] < 2 * 60000) return false;
  delete missing[t.id]; setSettings({ missingTargets: missing });
  const name = PLATFORMS[account.platform]?.name || account.platform;
  db.prepare("UPDATE post_targets SET status = 'deleted', error = ? WHERE id = ?").run(`Auf ${name} gelöscht`, t.id);
  const status = postStatusFromTargets(t.post_id);
  db.prepare('UPDATE posts SET status = ?, updated_at = ? WHERE id = ?').run(status, Date.now(), t.post_id);
  log('sync', `Beitrag wurde direkt auf ${name} gelöscht (${account.name})`, account.platform, t.post_id);
  emit('target', { id: t.id, post: t.post_id, status: 'deleted' });
  emit('post', { id: t.post_id, status });
  return true;
}

// ------------------------------------------------------------------ Kommentare
export async function syncComments(account) {
  if (account.demo) return 0;
  const ad = await adapter(account.platform);
  if (!ad.comments || !PLATFORMS[account.platform].features.comments) return 0;
  const targets = db.prepare(`SELECT * FROM post_targets WHERE account_id = ? AND status = 'published' AND remote_id IS NOT NULL
    AND published_at > ? ORDER BY published_at DESC LIMIT 30`).all(account.id, Date.now() - 60 * 86400000);
  const lastC = db.prepare('SELECT MAX(created_at) AS t FROM comments WHERE account_id = ?').get(account.id).t || 0;
  const list = await withAccount(account, (a, ctx) => a.comments(ctx, { targets: targets.map((t) => ({ ...t, options: J(t.options, {}) })), since: lastC }));
  let added = 0;
  const ins = db.prepare(`INSERT OR IGNORE INTO comments (account_id, target_id, remote_id, remote_post_id, post_title, parent_remote_id, author, author_handle, author_avatar, text, created_at, likes, sentiment)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const c of list || []) {
    if (!c.remote_id) continue;
    // eigene Antworten nicht als neue Kommentare zählen
    if (c.own) continue;
    const t = targets.find((x) => x.remote_id === c.remote_post_id);
    const r = ins.run(account.id, t?.id || null, String(c.remote_id), c.remote_post_id || null, c.post_title || null, c.parent_remote_id || null,
      c.author || '', c.author_handle || '', c.author_avatar || '', c.text || '', c.created_at || Date.now(), c.likes || 0, quickSentiment(c.text));
    if (r.changes) added++;
  }
  if (added) {
    log('comment', `${added} neue Kommentare auf ${PLATFORMS[account.platform].name}`, account.platform);
    emit('comments', { account: account.id, added });
  }
  return added;
}

export async function replyToComment(commentId, text, by = 'manual') {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(commentId);
  if (!c) throw Object.assign(new Error('Kommentar nicht gefunden'), { status: 404 });
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(c.account_id);
  if (c.demo || account.demo) {
    db.prepare("UPDATE comments SET status = 'replied', reply_text = ?, replied_at = ?, replied_by = ? WHERE id = ?").run(text, Date.now(), by, commentId);
    return { demo: true };
  }
  const res = await withAccount(account, (ad, ctx) => {
    if (!ad.reply) throw new Error('Diese Plattform erlaubt keine Antworten über die Schnittstelle.');
    return ad.reply(ctx, { comment: c, text });
  });
  db.prepare("UPDATE comments SET status = 'replied', reply_text = ?, replied_at = ?, replied_by = ? WHERE id = ?").run(text, Date.now(), by, commentId);
  log('reply', `Antwort an ${c.author || 'Kommentar'} (${PLATFORMS[account.platform].name})${by !== 'manual' ? ' – automatisch' : ''}`, account.platform, commentId);
  emit('comment', { id: commentId, status: 'replied' });
  return res;
}

// Regeln auf neue Kommentare anwenden
export function ruleMatches(rule, comment, platform) {
  const plats = J(rule.platforms, []);
  if (plats.length && !plats.includes(platform)) return false;
  const text = (comment.text || '').toLowerCase();
  switch (rule.match_type) {
    case 'any': return true;
    case 'question': return (comment.sentiment || quickSentiment(text)) === 'question';
    case 'positive': return (comment.sentiment || quickSentiment(text)) === 'positive';
    case 'negative': return (comment.sentiment || quickSentiment(text)) === 'negative';
    default: {
      const kws = J(rule.keywords, []).map((k) => String(k).toLowerCase().trim()).filter(Boolean);
      return kws.some((k) => text.includes(k));
    }
  }
}

const fillTemplate = (tpl, c) => String(tpl || '')
  .replaceAll('{name}', (c.author || '').split(' ')[0] || '')
  .replaceAll('{handle}', c.author_handle ? '@' + c.author_handle.replace(/^@/, '') : '')
  .replace(/\s+([,.!?])/g, '$1').trim();

async function applyRules() {
  const s = getSettings();
  if (!s.autoReplyEnabled) return;
  const rules = db.prepare('SELECT * FROM rules WHERE active = 1 ORDER BY id').all();
  if (!rules.length) return;
  const fresh = db.prepare(`SELECT c.*, a.platform FROM comments c JOIN accounts a ON a.id = c.account_id
    WHERE c.status = 'new' AND c.demo = 0 AND c.created_at > ? ORDER BY c.created_at ASC LIMIT 50`).all(Date.now() - 3 * 86400000);
  for (const c of fresh) {
    for (const r of rules) {
      if (!ruleMatches(r, c, c.platform)) continue;
      if (r.delay_min && Date.now() - c.created_at < r.delay_min * 60000) break;
      try {
        if (r.action === 'reply' && r.reply_text) await replyToComment(c.id, fillTemplate(r.reply_text, c), 'rule');
        else if (r.action === 'ai_reply' && aiAvailable()) {
          const text = await suggestReply({ comment: c, postTitle: c.post_title, platform: c.platform, extra: r.reply_text || '' });
          await replyToComment(c.id, text, 'ai');
        } else if (r.action === 'hide') {
          const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(c.account_id);
          await withAccount(account, (ad, ctx) => ad.hide ? ad.hide(ctx, { comment: c }) : null);
          db.prepare("UPDATE comments SET status = 'hidden' WHERE id = ?").run(c.id);
        } else if (r.action === 'mark_done') {
          db.prepare("UPDATE comments SET status = 'done' WHERE id = ?").run(c.id);
        } else continue;
        db.prepare('UPDATE rules SET hits = hits + 1 WHERE id = ?').run(r.id);
        log('rule', `Regel „${r.name}“ auf Kommentar von ${c.author || 'jemandem'} angewendet`, c.platform, c.id);
      } catch (e) {
        log('error', `Regel „${r.name}“: ${e.message}`, c.platform, c.id);
      }
      break; // pro Kommentar nur eine Regel
    }
  }
}

// ------------------------------------------------------------------ Taktgeber
let lastStats = 0, lastComments = 0, running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const s = getSettings();
    // fällige Beiträge
    const due = db.prepare("SELECT id FROM posts WHERE status IN ('scheduled','queued') AND scheduled_at IS NOT NULL AND scheduled_at <= ? AND demo = 0").all(Date.now());
    for (const d of due) publishPost(d.id).catch((e) => log('error', `Beitrag ${d.id}: ${e.message}`));
    // abgelaufene Beispiel-Beiträge „veröffentlichen“ (nur Anzeige)
    db.prepare("UPDATE posts SET status = 'published', published_at = scheduled_at WHERE demo = 1 AND status IN ('scheduled','queued') AND scheduled_at <= ?").run(Date.now());

    if (s.queueEnabled) recycleEvergreen();

    const accounts = db.prepare('SELECT * FROM accounts WHERE active = 1 AND demo = 0 AND status != ?').all('expired');
    if (Date.now() - lastComments > (s.commentsIntervalMin || 10) * 60000) {
      lastComments = Date.now();
      for (const a of accounts) await syncComments(a).catch(() => {});
      await applyRules().catch(() => {});
    }
    if (Date.now() - lastStats > (s.statsIntervalMin || 60) * 60000) {
      lastStats = Date.now();
      for (const a of accounts) await syncStats(a).catch((e) => log('sync', `Statistik ${a.name}: ${e.message}`, a.platform));
      emit('stats');
    }
  } finally {
    running = false;
  }
}

export function startEngine() {
  // Beiträge, die beim letzten Beenden mitten im Veröffentlichen waren, wieder freigeben
  db.prepare("UPDATE post_targets SET status = 'failed', error = 'Unterbrochen (Conpost wurde beendet)' WHERE status = 'publishing'").run();
  db.prepare("UPDATE posts SET status = 'partial' WHERE status = 'publishing'").run();
  lastStats = Date.now() - 55 * 60000; // erster Abgleich kurz nach dem Start
  lastComments = Date.now() - 9 * 60000;
  setInterval(() => tick().catch(() => {}), 20000);
  setInterval(() => cleanupStale().catch(() => {}), 10 * 60000);
  setTimeout(() => tick().catch(() => {}), 3000);
}

export async function syncNow() {
  lastStats = 0;
  lastComments = 0;
  await tick();
}
