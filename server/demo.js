// Beispieldaten zum Ausprobieren. Alles ist mit demo = 1 markiert, wird nie veröffentlicht
// und lässt sich mit einem Klick wieder vollständig entfernen.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { db, tx, setSettings, dayAgo } from './db.js';
import { MEDIA_DIR, THUMB_DIR } from './paths.js';

const run = promisify(execFile);

const ACCOUNTS = [
  { platform: 'instagram', name: 'Beispiel Studio', handle: 'beispiel.studio', followers: 18400, growth: 38, reach: 9000 },
  { platform: 'tiktok', name: 'Beispiel Studio', handle: 'beispielstudio', followers: 42100, growth: 160, reach: 30000 },
  { platform: 'youtube', name: 'Beispiel Studio TV', handle: '@beispielstudio', followers: 7300, growth: 14, reach: 5200 },
  { platform: 'facebook', name: 'Beispiel Studio', handle: 'beispielstudio', followers: 5100, growth: 6, reach: 2600 },
  { platform: 'pinterest', name: 'Beispiel Studio', handle: 'beispielstudio', followers: 2900, growth: 9, reach: 11000 },
  { platform: 'linkedin', name: 'Beispiel GmbH', handle: 'beispiel-gmbh', followers: 1650, growth: 4, reach: 900 },
];

const TITLES = [
  'Morgenroutine in 30 Sekunden', 'Hinter den Kulissen', '5 Tipps für bessere Fotos', 'Unser neues Produkt', 'Frage der Woche',
  'Vorher / Nachher', 'Team-Vorstellung', 'Kundenstimme', 'Blick ins Atelier', 'Wochenrückblick', 'Mini-Anleitung', 'Sommer-Aktion',
];

const COMMENTS = [
  ['Lena M.', 'Wie toll ist das denn bitte'], ['Tobias K.', 'Wo kann man das kaufen?'], ['Sarah', 'Mega Video, mehr davon!'],
  ['Jonas B.', 'Was kostet das?'], ['Mia', 'Danke für die Tipps, hat super geklappt!'], ['Ali R.', 'Gibt es das auch in Blau?'],
  ['Clara', 'Wann kommt der nächste Teil?'], ['Felix', 'Richtig stark gemacht'], ['Nina W.', 'Versendet ihr auch nach Österreich?'],
  ['Paul', 'Langweilig, früher war besser.'], ['Emma', 'Ich liebe eure Farben'], ['David S.', 'Welche Kamera nutzt ihr?'],
];

const rnd = (a, b) => a + Math.random() * (b - a);
const ri = (a, b) => Math.round(rnd(a, b));

async function makeDemoImages() {
  const colors = [['0x8b5cf6', '0x22d3ee'], ['0xf472b6', '0xfbbf24'], ['0x10b981', '0x3b82f6'], ['0xef4444', '0xf59e0b'], ['0x6366f1', '0xec4899'], ['0x14b8a6', '0xa3e635']];
  const out = [];
  for (let i = 0; i < 12; i++) {
    const [c1, c2] = colors[i % colors.length];
    const vertical = i % 3 === 0;
    const size = vertical ? '720x1280' : '1080x1080';
    const file = `demo-${i + 1}.jpg`;
    const full = path.join(MEDIA_DIR, file);
    if (!fs.existsSync(full)) {
      try {
        await run('ffmpeg', ['-y', '-f', 'lavfi', '-i', `gradients=s=${size}:c0=${c1}:c1=${c2}:x0=0:y0=0:x1=${vertical ? 720 : 1080}:y1=${vertical ? 1280 : 1080}:d=1`, '-frames:v', '1', '-q:v', '3', full], { timeout: 20000 });
      } catch {
        await run('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=${c1}:s=${size}`, '-frames:v', '1', full], { timeout: 20000 }).catch(() => {});
      }
    }
    if (!fs.existsSync(full)) continue;
    const thumb = `demo-${i + 1}-t.jpg`;
    await run('ffmpeg', ['-y', '-i', full, '-vf', 'scale=480:-2', '-q:v', '4', path.join(THUMB_DIR, thumb)], { timeout: 20000 }).catch(() => {});
    out.push({ file, thumb, vertical, w: vertical ? 720 : 1080, h: vertical ? 1280 : 1080, title: TITLES[i] });
  }
  return out;
}

export async function setDemo(on) {
  if (!on) {
    tx(() => {
      db.prepare('DELETE FROM posts WHERE demo = 1').run();
      db.prepare('DELETE FROM accounts WHERE demo = 1').run(); // Statistiken, Ziele und Kommentare gehen mit
      db.prepare('DELETE FROM media WHERE demo = 1').run();
    });
    for (let i = 1; i <= 12; i++) {
      fs.promises.unlink(path.join(MEDIA_DIR, `demo-${i}.jpg`)).catch(() => {});
      fs.promises.unlink(path.join(THUMB_DIR, `demo-${i}-t.jpg`)).catch(() => {});
    }
    setSettings({ demo: false });
    return;
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE demo = 1').get().n) return;
  const imgs = await makeDemoImages();
  const now = Date.now();
  tx(() => {
    const mediaIds = imgs.map((m, i) => Number(db.prepare(`INSERT INTO media (file, original_name, type, mime, size, width, height, thumb, title, caption, tags, demo, created_at, used_count)
      VALUES (?, ?, 'image', 'image/jpeg', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`).run(m.file, m.file, 120000, m.w, m.h, m.thumb, m.title, 'Beispieltext für diesen Inhalt',
      JSON.stringify([['Tipps', 'Produkt', 'Team', 'Behind the Scenes'][i % 4]]), now - i * 86400000 * 3, i < 8 ? ri(1, 4) : 0).lastInsertRowid));

    const accIds = ACCOUNTS.map((a) => {
      const id = Number(db.prepare(`INSERT INTO accounts (platform, remote_id, name, handle, kind, credentials, meta, status, active, demo, created_at, last_sync)
        VALUES (?, ?, ?, ?, 'profile', '', '{}', 'ok', 1, 1, ?, ?)`).run(a.platform, `demo-${a.platform}`, a.name, a.handle, now - 200 * 86400000, now).lastInsertRowid);
      // 120 Tage Verlauf
      let f = a.followers - a.growth * 120;
      for (let d = 119; d >= 0; d--) {
        f += Math.max(-a.growth, Math.round(a.growth * rnd(0.2, 1.9) + (Math.random() < 0.04 ? a.growth * 8 : 0)));
        const wk = new Date(now - d * 86400000).getDay();
        const boost = wk === 0 || wk === 6 ? 1.25 : 1;
        const reach = Math.round(a.reach * rnd(0.55, 1.45) * boost);
        db.prepare(`INSERT INTO account_stats (account_id, day, followers, impressions, reach, views, engagement, profile_views)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, dayAgo(d), f, Math.round(reach * 1.6), reach, Math.round(reach * rnd(0.8, 2.2)), Math.round(reach * rnd(0.03, 0.09)), Math.round(reach * 0.04));
      }
      return { id, ...a };
    });

    // veröffentlichte Beiträge der letzten 60 Tage
    for (let i = 0; i < 34; i++) {
      const at = now - ri(1, 60) * 86400000 + ri(-4, 4) * 3600000;
      const d = new Date(at);
      d.setHours([8, 12, 17, 18, 19, 20][ri(0, 5)], [0, 15, 30][ri(0, 2)], 0, 0);
      const mid = mediaIds[i % mediaIds.length];
      const title = TITLES[i % TITLES.length];
      const pid = Number(db.prepare(`INSERT INTO posts (title, caption, hashtags, media, status, scheduled_at, published_at, source, demo, created_at, updated_at)
        VALUES (?, ?, '#beispiel #conpost', ?, 'published', ?, ?, 'manual', 1, ?, ?)`).run(title, `${title} – Beispielbeitrag.`, JSON.stringify([mid]), d.getTime(), d.getTime(), d.getTime(), d.getTime()).lastInsertRowid);
      const chosen = accIds.filter(() => Math.random() < 0.55);
      for (const a of chosen.length ? chosen : [accIds[0]]) {
        const fmt = { instagram: 'reel', tiktok: 'video', youtube: 'short', facebook: 'post', pinterest: 'pin', linkedin: 'post' }[a.platform];
        const views = Math.round(a.reach * rnd(0.4, 3.5));
        db.prepare(`INSERT INTO post_targets (post_id, account_id, format, status, remote_id, published_at, views, likes, comments, shares, saves, reach, stats_at)
          VALUES (?, ?, ?, 'published', ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(pid, a.id, fmt, `demo-${pid}-${a.id}`, d.getTime(), views, Math.round(views * rnd(0.03, 0.12)),
          Math.round(views * rnd(0.002, 0.012)), Math.round(views * rnd(0.001, 0.01)), Math.round(views * rnd(0.002, 0.02)), Math.round(views * 0.8), now);
      }
    }
    // geplante Beiträge
    for (let i = 0; i < 9; i++) {
      const d = new Date(now + (i + 1) * 86400000 * rnd(0.6, 1.4));
      d.setHours([9, 12, 18, 19][i % 4], [0, 30][i % 2], 0, 0);
      const pid = Number(db.prepare(`INSERT INTO posts (title, caption, hashtags, media, status, scheduled_at, source, demo, created_at, updated_at)
        VALUES (?, ?, '#beispiel', ?, ?, ?, ?, 1, ?, ?)`).run(TITLES[(i + 3) % TITLES.length], 'Geplanter Beispielbeitrag.', JSON.stringify([mediaIds[(i + 2) % mediaIds.length]]),
        i % 3 === 2 ? 'queued' : 'scheduled', d.getTime(), i % 3 === 2 ? 'queue' : 'manual', now, now).lastInsertRowid);
      for (const a of accIds.filter((_, k) => (k + i) % 2 === 0)) {
        const fmt = { instagram: 'reel', tiktok: 'video', youtube: 'short', facebook: 'post', pinterest: 'pin', linkedin: 'post' }[a.platform];
        db.prepare('INSERT INTO post_targets (post_id, account_id, format) VALUES (?, ?, ?)').run(pid, a.id, fmt);
      }
    }
    // Kommentare
    const withComments = accIds.filter((a) => ['instagram', 'youtube', 'facebook', 'linkedin'].includes(a.platform));
    COMMENTS.forEach(([author, text], i) => {
      const a = withComments[i % withComments.length];
      const t = db.prepare('SELECT id, remote_id FROM post_targets WHERE account_id = ? ORDER BY published_at DESC LIMIT 1 OFFSET ?').get(a.id, i % 5);
      const title = t ? db.prepare('SELECT p.title FROM posts p JOIN post_targets x ON x.post_id = p.id WHERE x.id = ?').get(t.id)?.title : '';
      const s = /\?/.test(text) ? 'question' : /(langweilig)/i.test(text) ? 'negative' : 'positive';
      db.prepare(`INSERT INTO comments (account_id, target_id, remote_id, remote_post_id, post_title, author, author_handle, text, created_at, likes, status, sentiment, demo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`).run(a.id, t?.id || null, `demo-c-${i}`, t?.remote_id || null, title || '', author, author.toLowerCase().replace(/[^a-z]/g, ''), text,
        now - i * 2.7 * 3600000, ri(0, 25), i < 7 ? 'new' : (i % 2 ? 'replied' : 'read'), s);
      if (i >= 7 && i % 2) db.prepare("UPDATE comments SET reply_text = 'Danke dir!', replied_at = ?, replied_by = 'manual' WHERE remote_id = ?").run(now - i * 3600000, `demo-c-${i}`);
    });
    db.prepare("INSERT INTO activity (at, kind, platform, text) VALUES (?, 'account', NULL, 'Beispieldaten eingeschaltet')").run(now);
  });
  setSettings({ demo: true });
}
