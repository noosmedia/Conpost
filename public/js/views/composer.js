// Beitrag erstellen / bearbeiten – großer Dialog mit Live-Vorschau
import {
  icon, esc, api, toast, toastError, modal, menu, uploadFile, pf, avatar, status, debounce, busy,
  richText, compact, duration, toLocalInput, fromLocalInput, dateTime, PF_NAMES, confirmDialog,
} from '../ui.js';
import { store, loadAccounts, loadPlatforms, platform, activeAccounts } from '../store.js';

const VIDEO_FORMATS = ['reel', 'short', 'video'];
const PRIVACY = {
  youtube: [['public', 'Öffentlich'], ['unlisted', 'Nicht gelistet'], ['private', 'Privat']],
};
// TikTok: Bezeichnungen der Sichtbarkeiten (angeboten werden nur die, die TikTok für das Konto meldet)
const TT_PRIVACY = { PUBLIC_TO_EVERYONE: 'Alle', MUTUAL_FOLLOW_FRIENDS: 'Freunde', FOLLOWER_OF_CREATOR: 'Follower', SELF_ONLY: 'Nur ich' };
const TT_MUSIC = 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en';
const TT_BC = 'https://www.tiktok.com/legal/page/global/bc-policy/en';

function defaultFormat(p, media) {
  const fm = p.formats;
  const hasVideo = media.some((m) => m.type === 'video');
  if (hasVideo) return fm.find((f) => VIDEO_FORMATS.includes(f)) || fm[0];
  if (media.length > 1 && fm.includes('carousel')) return 'carousel';
  if (media.length) return fm.includes('post') ? 'post' : fm.includes('pin') ? 'pin' : fm[0];
  return fm.includes('text') ? 'text' : fm[0];
}

const secTxt = (x) => (x >= 60 ? `${Math.floor(x / 60)} min${x % 60 ? ` ${x % 60} s` : ''}` : `${String(x).replace('.', ',')} s`);
// Erwartetes Format einer Beitragsart als Text (aus den Vorgaben im Katalog)
function specText(p, fmt) {
  const sp = p.specs?.[fmt] || {};
  const part = (s, what) => {
    if (!s) return '';
    const bits = [];
    if (s.ratio) bits.push(s.ratio);
    if (s.minSec && s.maxSec) bits.push(`${secTxt(s.minSec)} bis ${secTxt(s.maxSec)}`);
    else if (s.maxSec) bits.push(`bis ${secTxt(s.maxSec)}`);
    if (s.minPx) bits.push(`mind. ${s.minPx.join('x')} px`);
    if (s.maxMB) bits.push(`höchstens ${s.maxMB >= 1024 ? `${s.maxMB / 1024} GB` : `${s.maxMB} MB`}`);
    if (s.maxCount) bits.push(`bis ${s.maxCount} Stück`);
    return bits.length ? `${what}: ${bits.join(' · ')}` : '';
  };
  const out = [part(sp.video, 'Video'), part(sp.image, 'Bild')].filter(Boolean);
  return { text: out.join('   '), src: sp.src || '' };
}

function nextHour() {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d.getTime();
}

export async function openComposer(opts = {}) {
  await Promise.all([loadPlatforms(), loadAccounts()]);
  const formats = store.platforms.formats;
  const st = {
    id: null, title: '', caption: '', hashtags: store.state?.settings?.defaultHashtags || '', first_comment: '', link: '',
    media: [], overrides: {}, targets: new Map(), published: new Map(), status: 'draft', scheduled_at: null,
    preview: null, showOverrides: false, overrideTab: null, problems: {}, prevCaption: null, boards: {}, tt: {},
  };

  // vorhandenen Beitrag laden
  const srcId = opts.id || opts.duplicateOf;
  if (srcId) {
    try {
      const p = await api(`/api/posts/${srcId}`);
      Object.assign(st, {
        title: p.title || '', caption: p.caption || '', hashtags: p.hashtags || '', first_comment: p.first_comment || '', link: p.link || '',
        media: p.mediaItems || [], overrides: p.overrides || {}, status: p.status, scheduled_at: p.scheduled_at,
      });
      for (const t of p.targets || []) {
        if (opts.id && t.status === 'published') st.published.set(t.account_id, t);
        else st.targets.set(t.account_id, { format: t.format, options: t.options || {}, ownMedia: t.mediaItems || [], own: !!(t.mediaItems || []).length, coverObj: t.coverItem || null });
      }
      if (opts.id) st.id = p.id;
      else st.title = st.title ? `${st.title} (Kopie)` : '';
      st.showOverrides = Object.values(st.overrides).some((v) => v);
    } catch (e) { toastError(e); return; }
  }
  if (opts.media?.length) {
    try {
      const all = await api('/api/media');
      st.media = opts.media.map((id) => all.find((m) => m.id === Number(id))).filter(Boolean);
      const first = st.media[0];
      if (first && !st.caption) st.caption = first.caption || '';
      if (first && !st.title) st.title = first.title || '';
    } catch {}
  }
  const accounts = activeAccounts();
  if (!srcId && accounts.length && !st.targets.size) {
    // Vorauswahl: alle aktiven Kanäle, die zu den Medien passen
    for (const a of accounts) {
      const p = platform(a.platform);
      if (!p) continue;
      if (st.media.some((m) => m.type === 'video') && !p.media.video) continue;
      if (st.media.some((m) => m.type === 'image') && !p.media.image) continue;
      if (!st.media.length && p.needsMedia) continue;
      st.targets.set(a.id, { format: defaultFormat(p, st.media), options: {} });
    }
  }
  st.scheduleAt = opts.date || st.scheduled_at || nextHour();

  const isEdit = !!st.id;
  const m = modal({
    title: isEdit ? 'Beitrag bearbeiten' : 'Beitrag erstellen',
    size: 'xwide',
    body: '<div class="cmp"></div>',
    foot: `<div class="left row small-t muted cmp-foot-info"></div><div class="small-t muted cmp-foot-tt"></div>
      <button class="btn" data-a="draft">${icon('save')}<span>Als Entwurf</span></button>
      <button class="btn" data-a="queue">${icon('queue')}<span>In Warteschlange</span></button>
      <button class="btn cool" data-a="schedule">${icon('calendar')}<span>Planen</span></button>
      <button class="btn primary" data-a="now">${icon('send')}<span>Jetzt veröffentlichen</span></button>`,
  });
  m.el.classList.add('cmp-modal');
  const root = m.body.querySelector('.cmp');

  // ------------------------------------------------------------ Aufbau
  root.innerHTML = `
    <div class="cmp-edit">
      <section class="cmp-sec">
        <div class="cmp-sec-h"><span class="cmp-num">1</span><h3>Kanäle</h3><span class="muted small-t cmp-ch-count"></span>
          <button class="btn tiny ghost cmp-all" style="margin-left:auto">Alle</button><button class="btn tiny ghost cmp-none">Keine</button></div>
        <div class="cmp-channels"></div>
        <div class="cmp-targets"></div>
      </section>
      <section class="cmp-sec">
        <div class="cmp-sec-h"><span class="cmp-num">2</span><h3>Medien</h3><span class="muted small-t">Bilder oder Videos · Reihenfolge per Ziehen</span></div>
        <div class="cmp-media"></div>
      </section>
      <section class="cmp-sec">
        <div class="cmp-sec-h"><span class="cmp-num">3</span><h3>Text</h3>
          <button class="btn tiny cmp-ai" style="margin-left:auto">${icon('sparkles')}<span>KI-Hilfe</span></button>
          <button class="btn tiny ghost cmp-undo" hidden>${icon('undo')}<span>Rückgängig</span></button></div>
        <div class="field"><label>Titel <span class="muted">(für YouTube, Pinterest und die Übersicht)</span></label><input class="input" data-f="title" maxlength="200" placeholder="Worum geht es?"></div>
        <div class="field mt"><label>Beitragstext</label><textarea class="textarea cmp-caption" data-f="caption" rows="6" placeholder="Schreib etwas Packendes …"></textarea>
          <div class="cmp-counters"></div></div>
        <div class="grid g2 mt">
          <div class="field"><label>${icon('hash')} Hashtags</label><input class="input" data-f="hashtags" placeholder="#thema #nische"></div>
          <div class="field"><label>${icon('link')} Link</label><input class="input" data-f="link" placeholder="https://…"></div>
        </div>
        <div class="field mt"><label>${icon('message')} Erster Kommentar <span class="muted">(wird direkt nach dem Posten geschrieben, wo möglich)</span></label><input class="input" data-f="first_comment" placeholder="z. B. weitere Hashtags oder ein Link"></div>
        <label class="check mt"><input type="checkbox" class="cmp-ov-toggle"> Text je Plattform anpassen</label>
        <div class="cmp-overrides" hidden></div>
      </section>
    </div>
    <div class="cmp-side">
      <div class="cmp-prev-tabs"></div>
      <div class="cmp-phone-wrap"></div>
      <div class="cmp-warnings"></div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  for (const f of ['title', 'caption', 'hashtags', 'link', 'first_comment']) {
    const inp = root.querySelector(`[data-f="${f}"]`);
    inp.value = st[f] || '';
    inp.addEventListener('input', () => { st[f] = inp.value; onChange(); });
  }

  // ------------------------------------------------------------ Kanäle
  function renderChannels() {
    const box = $('.cmp-channels');
    if (!accounts.length) {
      box.innerHTML = `<div class="notice warn">${icon('plug')}<div>Noch keine Kanäle verbunden. <a href="#/accounts" class="cmp-goacc">Jetzt Kanäle verbinden</a> – bis dahin kannst du den Beitrag als Entwurf speichern.</div></div>`;
      box.querySelector('.cmp-goacc').onclick = () => m.close();
      return;
    }
    box.innerHTML = accounts.map((a) => {
      const on = st.targets.has(a.id);
      const pub = st.published.has(a.id);
      return `<button class="cmp-ch ${on ? 'on' : ''} ${pub ? 'pub' : ''} ${a.status === 'expired' ? 'exp' : ''}" data-acc="${a.id}" data-tip="${esc(a.name)} · ${esc(PF_NAMES[a.platform] || a.platform)}${pub ? ' · bereits veröffentlicht' : ''}${a.status === 'expired' ? ' · Anmeldung abgelaufen' : ''}">
        ${avatar(a, 's')}<span class="ellipsis">${esc(a.name || a.handle)}</span>${pub ? icon('check-circle') : ''}</button>`;
    }).join('');
    $('.cmp-ch-count').textContent = `${st.targets.size} ausgewählt`;
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.cmp-ch');
    if (!b) return;
    const id = Number(b.dataset.acc);
    if (st.published.has(id)) { toast('Auf diesem Kanal ist der Beitrag schon veröffentlicht.', 'info'); return; }
    const a = accounts.find((x) => x.id === id);
    if (st.targets.has(id)) st.targets.delete(id);
    else st.targets.set(id, { format: defaultFormat(platform(a.platform), st.media), options: {} });
    renderAll();
  });
  $('.cmp-all').onclick = () => { for (const a of accounts) if (!st.published.has(a.id) && !st.targets.has(a.id)) st.targets.set(a.id, { format: defaultFormat(platform(a.platform), st.media), options: {} }); renderAll(); };
  $('.cmp-none').onclick = () => { st.targets.clear(); renderAll(); };

  async function loadBoards(acc) {
    if (st.boards[acc.id]) return st.boards[acc.id];
    st.boards[acc.id] = 'loading';
    try { st.boards[acc.id] = await api(`/api/accounts/${acc.id}/boards`); }
    catch (e) { st.boards[acc.id] = []; toastError(e); }
    renderTargets();
    return st.boards[acc.id];
  }

  // TikTok: Konto-Infos frisch beim Öffnen holen (Name, erlaubte Sichtbarkeiten, gesperrte Interaktionen)
  async function loadTikTok(acc) {
    if (st.tt[acc.id]) return;
    st.tt[acc.id] = 'loading';
    try { st.tt[acc.id] = await api(`/api/accounts/${acc.id}/tiktok-info`); }
    catch (e) { st.tt[acc.id] = { blocked: true, error: e.message }; }
    renderTargets(); renderFootNote(); validate();
  }

  function tiktokPanel(id, t) {
    const info = st.tt[id];
    if (!info || info === 'loading') return `<div class="cmp-tt muted small-t">TikTok-Konto wird abgefragt …</div>`;
    if (info.blocked) return `<div class="cmp-tt"><div class="notice warn">${icon('alert')}<div>${esc(info.error || 'TikTok erlaubt gerade keinen Beitrag.')}</div></div></div>`;
    const o = t.options;
    const photo = !effMedia(id).some((x) => x.type === 'video') && effMedia(id).some((x) => x.type === 'image');
    const bc = o.commercial && o.brand_content;
    const opts = (info.privacy_level_options || []).map((v) => {
      const off = bc && v === 'SELF_ONLY';
      return `<option value="${v}" ${o.privacy === v ? 'selected' : ''} ${off ? 'disabled' : ''}>${esc(TT_PRIVACY[v] || v)}${off ? ' (bei Markeninhalt nicht möglich)' : ''}</option>`;
    }).join('');
    const box = (key, label, disabled, why) => `<label class="check ${disabled ? 'is-off' : ''}" ${disabled ? `data-tip="${esc(why)}"` : ''}><input type="checkbox" class="cmp-tt-opt" data-acc="${id}" data-opt="${key}" ${o[key] && !disabled ? 'checked' : ''} ${disabled ? 'disabled' : ''}> ${label}</label>`;
    const label = o.commercial ? (o.brand_content ? 'Dein Beitrag wird als „Bezahlte Partnerschaft“ gekennzeichnet.' : o.brand_organic ? 'Dein Beitrag wird als „Werbeinhalt“ gekennzeichnet.' : '') : '';
    return `<div class="cmp-tt">
      <div class="cmp-tt-row"><span class="muted small-t">Wird gepostet auf TikTok-Konto</span> <b>${esc(info.nickname || info.username || '')}</b></div>
      <div class="cmp-tt-row"><label class="small-t">Wer darf das sehen?</label>
        <select class="select cmp-tt-sel" data-acc="${id}" data-opt="privacy" style="height:32px;max-width:220px">
          <option value="" ${o.privacy ? '' : 'selected'} disabled>Sichtbarkeit wählen …</option>${opts}</select></div>
      <div class="cmp-tt-row">
        ${box('allow_comment', 'Kommentare erlauben', info.comment_disabled, 'In deinen TikTok-Einstellungen sind Kommentare ausgeschaltet')}
        ${photo ? '' : box('allow_duet', 'Duett erlauben', info.duet_disabled, 'In deinen TikTok-Einstellungen ist Duett ausgeschaltet')}
        ${photo ? '' : box('allow_stitch', 'Stitch erlauben', info.stitch_disabled, 'In deinen TikTok-Einstellungen ist Stitch ausgeschaltet')}
      </div>
      <label class="row cmp-tt-row"><span class="grow small-t"><b>Inhalt kennzeichnen</b><span class="muted block">Gib an, ob dieser Inhalt dich selbst, eine Marke, ein Produkt oder eine Dienstleistung bewirbt.</span></span>
        <span class="switch"><input type="checkbox" class="cmp-tt-opt" data-acc="${id}" data-opt="commercial" ${o.commercial ? 'checked' : ''}><span></span></span></label>
      ${o.commercial ? `<div class="cmp-tt-row cmp-tt-sub">
        ${box('brand_organic', 'Eigene Marke – du bewirbst dich selbst oder dein eigenes Unternehmen', false)}
        ${box('brand_content', 'Markeninhalt – du bewirbst eine fremde Marke oder einen Dritten', o.privacy === 'SELF_ONLY', 'Markeninhalte können nicht auf „Nur ich“ gestellt werden')}
        ${label ? `<span class="small-t muted block">${label}</span>` : `<span class="small-t warn-t block">Bitte mindestens eine Option wählen.</span>`}
      </div>` : ''}
      <div class="small-t muted cmp-tt-note">${icon('info')}<span>Nach dem Veröffentlichen kann es einige Minuten dauern, bis der Beitrag in deinem TikTok-Profil zu sehen ist.</span></div>
    </div>`;
  }

  // Hinweis vor dem Veröffentlichen-Knopf (TikTok-Pflicht)
  function renderFootNote() {
    const el = m.el.querySelector('.cmp-foot-tt');
    const ids = [...st.targets.keys()].filter((id) => accounts.find((x) => x.id === id)?.platform === 'tiktok');
    if (!ids.length) { el.innerHTML = ''; return; }
    const bc = ids.some((id) => { const o = st.targets.get(id).options; return o.commercial && o.brand_content; });
    el.innerHTML = bc
      ? `Mit dem Veröffentlichen auf TikTok stimmst du der <a href="${TT_BC}" target="_blank">Richtlinie für Markeninhalte</a> und der <a href="${TT_MUSIC}" target="_blank">Musiknutzungsbestätigung</a> von TikTok zu.`
      : `Mit dem Veröffentlichen auf TikTok stimmst du der <a href="${TT_MUSIC}" target="_blank">Musiknutzungsbestätigung</a> von TikTok zu.`;
  }

  // Medien, die ein Kanal bekommt: eigene Datei(en) oder die gemeinsamen Medien
  const effMedia = (id) => { const t = st.targets.get(id); return t?.own && t.ownMedia?.length ? t.ownMedia : st.media; };
  const coverMode = (t) => t.coverMode || (t.options.cover_media ? 'image' : t.options.cover_ms != null && t.options.cover_ms !== '' ? 'frame' : 'auto');
  const isCustom = (t) => (t.own && t.ownMedia?.length) || coverMode(t) !== 'auto' || t.options.own_hashtags || (t.options.tags || '').trim();

  function custPanel(id, t, a, p) {
    const sp = specText(p, t.format);
    const list = effMedia(id);
    const vid = list.find((x) => x.type === 'video');
    const cv = p.cover || {};
    const canImg = (cv.image || []).includes(t.format);
    const canFrame = (cv.frame || []).includes(t.format);
    const mode = coverMode(t);
    const own = !!t.own;
    const thumbs = (arr, kind) => arr.map((mm, i) => `<div class="cmp-cust-mi">${mm.thumbUrl ? `<img src="${esc(mm.thumbUrl)}" alt="">` : `<div class="thumb">${icon('film')}</div>`}
      ${mm.type === 'video' ? `<span class="cmp-mi-badge">${icon('play')}${duration(mm.duration)}</span>` : ''}
      <button class="cmp-mi-x" data-acc="${id}" data-rm-${kind}="${i}" data-tip="Entfernen">${icon('x')}</button></div>`).join('');
    let cover = '';
    if (vid && (canImg || canFrame)) {
      const ms = Number(t.options.cover_ms) || 0;
      cover = `<div class="cmp-cust-sec"><div class="cmp-tt-row"><b class="small-t">Cover</b>
        <div class="seg cmp-cv-mode">
          <button class="${mode === 'auto' ? 'on' : ''}" data-acc="${id}" data-cv="auto">Automatisch</button>
          ${canFrame ? `<button class="${mode === 'frame' ? 'on' : ''}" data-acc="${id}" data-cv="frame">Bild aus dem Video</button>` : ''}
          ${canImg ? `<button class="${mode === 'image' ? 'on' : ''}" data-acc="${id}" data-cv="image">Eigenes Bild</button>` : ''}
        </div>
        ${!canImg ? `<span class="muted small-t">${esc(p.name)} nimmt hier kein eigenes Cover-Bild an.</span>` : ''}</div>
        ${mode === 'frame' ? `<div class="cmp-cv-frame"><video src="${esc(vid.url)}" muted playsinline preload="auto" data-acc="${id}" data-ms="${ms}"></video>
          <div class="grow"><input type="range" class="cmp-cv-range" data-acc="${id}" min="0" max="${Math.max(0, Math.floor((vid.duration || 0) * 1000) - 100)}" step="100" value="${ms}">
          <span class="small-t muted">Bild bei <b class="cmp-cv-t">${(ms / 1000).toFixed(1).replace('.', ',')} s</b></span></div></div>` : ''}
        ${mode === 'image' ? `<div class="cmp-cust-strip">${t.coverObj ? thumbs([t.coverObj], 'cover') : ''}
          <button class="btn tiny cmp-cv-up" data-acc="${id}">${icon('upload')}<span>Bild hochladen</span></button>
          <button class="btn tiny ghost cmp-cv-lib" data-acc="${id}">${icon('images')}<span>Aus Mediathek</span></button>
          ${a.platform === 'instagram' ? '<span class="muted small-t">JPEG, höchstens 8 MB, am besten 9:16</span>' : ''}</div>` : ''}
      </div>`;
    } else if (vid && a.platform !== 'tiktok' && !canImg && !canFrame) {
      cover = `<div class="cmp-cust-sec small-t muted">Für ${esc(p.name)} ${esc(formats[t.format]?.label || t.format)} lässt sich kein Cover festlegen.</div>`;
    }
    const ov = (st.overrides[a.platform] || '').trim();
    return `<div class="cmp-tt cmp-cust">
      <div class="cmp-tt-row small-t"><b>Erwartetes Format</b><span class="muted">${esc(sp.text || 'Die Plattform nennt hier keine festen Vorgaben.')}${sp.src ? ` (${esc(sp.src)})` : ''}</span></div>
      <div class="cmp-cust-sec"><div class="cmp-tt-row"><b class="small-t">Medien für diesen Kanal</b>
        <div class="seg cmp-own-mode"><button class="${own ? '' : 'on'}" data-acc="${id}" data-own="0">Gemeinsame Medien</button><button class="${own ? 'on' : ''}" data-acc="${id}" data-own="1">Eigene Datei</button></div></div>
        ${own ? `<div class="cmp-cust-strip">${thumbs(t.ownMedia || [], 'own')}
          <button class="btn tiny cmp-own-up" data-acc="${id}">${icon('upload')}<span>Hochladen</span></button>
          <button class="btn tiny ghost cmp-own-lib" data-acc="${id}">${icon('images')}<span>Aus Mediathek</span></button></div>
          ${!(t.ownMedia || []).length ? '<span class="muted small-t">Noch keine Datei – bis dahin bekommt dieser Kanal die gemeinsamen Medien.</span>' : ''}` : ''}
      </div>
      ${cover}
      <div class="cmp-cust-sec"><label class="check"><input type="checkbox" class="cmp-c-opt" data-acc="${id}" data-opt="own_hashtags" ${t.options.own_hashtags ? 'checked' : ''}> Eigene Hashtags für diesen Kanal</label>
        ${t.options.own_hashtags ? `<input class="input mt-s cmp-c-txt" data-acc="${id}" data-opt="hashtags" value="${esc(t.options.hashtags || '')}" placeholder="#thema #nische (leer = keine Hashtags)">` : ''}
        ${ov ? `<span class="muted small-t block">Für ${esc(PF_NAMES[a.platform])} ist ein eigener Text eingetragen – dort werden keine Hashtags angehängt.</span>` : ''}</div>
      ${a.platform === 'youtube' ? `<div class="cmp-cust-sec"><label class="small-t"><b>YouTube-Tags</b> <span class="muted">(Suchbegriffe, für Zuschauer unsichtbar, durch Komma getrennt, zusammen höchstens 500 Zeichen)</span></label>
        <input class="input mt-s cmp-c-txt" data-acc="${id}" data-opt="tags" value="${esc(t.options.tags || '')}" placeholder="Leer = Conpost nimmt die Hashtags ohne #"></div>` : ''}
    </div>`;
  }

  function renderTargets() {
    const box = $('.cmp-targets');
    // Fokus in Textfeldern über das Neuzeichnen retten
    const ae = document.activeElement;
    const keep = ae && box.contains(ae) && ae.matches('input.cmp-c-txt') ? { acc: ae.dataset.acc, opt: ae.dataset.opt, a: ae.selectionStart, b: ae.selectionEnd } : null;
    // Während in einem Feld getippt wird, nur die Prüfzeichen auffrischen (sonst gehen Tastendrücke verloren)
    if (keep) {
      for (const row of box.querySelectorAll('.cmp-target[data-row]')) {
        const probs = st.problems[row.dataset.row] || [];
        row.classList.toggle('warn', probs.length > 0);
        const dot = row.querySelector('.cmp-warn-dot, .cmp-ok-dot');
        if (dot) dot.outerHTML = probs.length ? `<span class="cmp-warn-dot" data-tip="${esc(probs.join(' · '))}">${icon('alert')}</span>` : `<span class="cmp-ok-dot" data-tip="Passt">${icon('check')}</span>`;
      }
      return;
    }
    const rows = [...st.targets.entries()].map(([id, t]) => {
      const a = accounts.find((x) => x.id === id);
      if (!a) return '';
      const p = platform(a.platform);
      const probs = st.problems[id] || [];
      let extra = '';
      if (a.platform === 'pinterest') {
        const b = st.boards[id];
        if (!b) loadBoards(a);
        extra = `<select class="select cmp-opt" data-acc="${id}" data-opt="board_id" style="height:32px;max-width:200px">
          <option value="">${b === 'loading' || !b ? 'Pinnwände laden …' : 'Pinnwand wählen'}</option>
          ${Array.isArray(b) ? b.map((x) => `<option value="${esc(x.id)}" ${t.options.board_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') : ''}</select>`;
      }
      if (a.platform === 'tiktok' && !st.tt[id]) loadTikTok(a);
      if (PRIVACY[a.platform]) {
        const def = a.platform === 'youtube' ? 'public' : 'PUBLIC_TO_EVERYONE';
        extra += `<select class="select cmp-opt" data-acc="${id}" data-opt="privacy" style="height:32px;max-width:160px">
          ${PRIVACY[a.platform].map(([v, l]) => `<option value="${v}" ${(t.options.privacy || def) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      }
      return `<div class="cmp-target ${probs.length ? 'warn' : ''}" data-row="${id}">
        ${pf(a.platform, 's')}<b class="ellipsis" style="max-width:140px">${esc(a.name || a.handle)}</b>
        <div class="seg cmp-fmt">${p.formats.map((f) => `<button class="${t.format === f ? 'on' : ''}" data-acc="${id}" data-fmt="${f}">${icon(formats[f]?.icon || 'image')}${esc(formats[f]?.label || f)}</button>`).join('')}</div>
        ${extra}
        <button class="btn tiny ghost cmp-cust-btn ${t.open ? 'on' : ''}" data-acc="${id}">${icon('sliders')}<span>Anpassen</span>${isCustom(t) ? '<i class="cmp-cust-dot"></i>' : ''}</button>
        ${probs.length ? `<span class="cmp-warn-dot" data-tip="${esc(probs.join(' · '))}">${icon('alert')}</span>` : `<span class="cmp-ok-dot" data-tip="Passt">${icon('check')}</span>`}
      </div>${t.open ? custPanel(id, t, a, p) : ''}${a.platform === 'tiktok' ? tiktokPanel(id, t) : ''}`;
    }).join('');
    const pubRows = [...st.published.values()].map((t) => `<div class="cmp-target pub">${pf(t.platform, 's')}<b>${esc(t.account_name)}</b>${status('published')}
      ${t.remote_url ? `<a href="${esc(t.remote_url)}" target="_blank" class="small-t">${icon('external')} ansehen</a>` : ''}</div>`).join('');
    box.innerHTML = rows + pubRows;
    box.querySelectorAll('.cmp-cv-frame video').forEach((v) => v.addEventListener('loadedmetadata', () => { v.currentTime = Number(v.dataset.ms || 0) / 1000; }, { once: true }));
    if (keep) {
      const el = box.querySelector(`input.cmp-c-txt[data-acc="${keep.acc}"][data-opt="${keep.opt}"]`);
      if (el) { el.focus(); try { el.setSelectionRange(keep.a, keep.b); } catch {} }
    }
  }

  // Format eines Kanals an seine Medien anpassen, wenn das bisherige nicht mehr passt
  function fixFormat(id, t) {
    const a = accounts.find((x) => x.id === id);
    const p = platform(a.platform);
    const list = effMedia(id);
    const hasVideo = list.some((x) => x.type === 'video');
    if ((VIDEO_FORMATS.includes(t.format) && !hasVideo) || (t.format === 'text' && list.length) || (!VIDEO_FORMATS.includes(t.format) && hasVideo && t.format !== 'story' && t.format !== 'pin') || (t.format === 'carousel' && list.length < 2)) {
      t.format = defaultFormat(p, list);
    }
  }
  const targetChanged = () => { renderTargets(); renderPreview(); validate(); };

  root.addEventListener('click', (e) => {
    const b = e.target.closest('.cmp-fmt button');
    if (!b) return;
    const t = st.targets.get(Number(b.dataset.acc));
    if (t) { t.format = b.dataset.fmt; renderTargets(); renderPreview(); validate(); }
  });
  root.addEventListener('change', (e) => {
    const s = e.target.closest('.cmp-opt');
    if (!s) return;
    const t = st.targets.get(Number(s.dataset.acc));
    if (t) { t.options[s.dataset.opt] = s.value; validate(); }
  });
  root.addEventListener('change', (e) => {
    const s = e.target.closest('.cmp-tt-sel, .cmp-tt-opt');
    if (!s) return;
    const t = st.targets.get(Number(s.dataset.acc));
    if (!t) return;
    t.options[s.dataset.opt] = s.type === 'checkbox' ? s.checked : s.value;
    if (s.dataset.opt === 'commercial' && !s.checked) { t.options.brand_organic = false; t.options.brand_content = false; }
    renderTargets(); renderFootNote(); validate();
  });

  root.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-acc]');
    if (!el || !root.querySelector('.cmp-targets').contains(el)) return;
    const id = Number(el.dataset.acc);
    const t = st.targets.get(id);
    if (!t) return;
    if (el.matches('.cmp-cust-btn')) { t.open = !t.open; renderTargets(); return; }
    if (el.matches('[data-own]')) { t.own = el.dataset.own === '1'; if (!t.own) t.ownMedia = []; fixFormat(id, t); targetChanged(); return; }
    if (el.matches('[data-rm-own]')) { t.ownMedia.splice(Number(el.dataset.rmOwn), 1); fixFormat(id, t); targetChanged(); return; }
    if (el.matches('[data-rm-cover]')) { t.coverObj = null; targetChanged(); return; }
    if (el.matches('[data-cv]')) { t.coverMode = el.dataset.cv; if (t.coverMode === 'frame' && (t.options.cover_ms == null || t.options.cover_ms === '')) t.options.cover_ms = 0; targetChanged(); return; }
    if (el.matches('.cmp-own-up, .cmp-cv-up')) {
      const cov = el.matches('.cmp-cv-up');
      const files = await chooseFiles(cov ? 'image/*' : 'image/*,video/*', !cov);
      for (const f of files) {
        try {
          const mm = await uploadFile(f, () => {});
          if (cov) t.coverObj = mm; else (t.ownMedia ||= []).push(mm);
        } catch (err) { toastError(err); }
      }
      if (!cov) fixFormat(id, t);
      targetChanged();
      return;
    }
    if (el.matches('.cmp-own-lib, .cmp-cv-lib')) {
      const cov = el.matches('.cmp-cv-lib');
      const sel = await libraryPicker({ selected: cov ? (t.coverObj ? [t.coverObj] : []) : (t.ownMedia || []), type: cov ? 'image' : '', single: cov });
      if (!sel) return;
      if (cov) t.coverObj = sel[0] || null; else { t.ownMedia = sel; fixFormat(id, t); }
      targetChanged();
    }
  });
  root.addEventListener('input', (e) => {
    const r = e.target.closest('.cmp-cv-range');
    if (r) {
      const t = st.targets.get(Number(r.dataset.acc));
      if (!t) return;
      t.options.cover_ms = Number(r.value);
      const wrap = r.closest('.cmp-cv-frame');
      const v = wrap.querySelector('video'); v.dataset.ms = r.value; v.currentTime = Number(r.value) / 1000;
      wrap.querySelector('.cmp-cv-t').textContent = `${(Number(r.value) / 1000).toFixed(1).replace('.', ',')} s`;
      validate();
      return;
    }
    const x = e.target.closest('.cmp-c-txt');
    if (x) { const t = st.targets.get(Number(x.dataset.acc)); if (t) { t.options[x.dataset.opt] = x.value; renderCounters(); renderPreview(); validate(); } }
  });
  root.addEventListener('focusout', (e) => { if (e.target.closest?.('.cmp-c-txt')) setTimeout(() => { if (!document.activeElement?.closest?.('.cmp-c-txt')) renderTargets(); }, 0); });
  root.addEventListener('change', (e) => {
    const c = e.target.closest('.cmp-c-opt');
    if (!c) return;
    const t = st.targets.get(Number(c.dataset.acc));
    if (t) { t.options[c.dataset.opt] = c.checked; renderTargets(); renderCounters(); renderPreview(); validate(); }
  });

  // Datei-Auswahl vom PC
  function chooseFiles(accept, multiple) {
    return new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = accept; inp.multiple = !!multiple; inp.hidden = true;
      inp.addEventListener('change', () => { resolve([...inp.files]); inp.remove(); });
      document.body.append(inp);
      inp.click();
    });
  }

  // ------------------------------------------------------------ Medien
  function renderMedia() {
    const box = $('.cmp-media');
    box.innerHTML = `<div class="cmp-media-strip">
      ${st.media.map((mm, i) => `<div class="cmp-mi" draggable="true" data-i="${i}">
        ${mm.thumbUrl ? `<img src="${esc(mm.thumbUrl)}" alt="">` : `<div class="thumb">${icon('film')}</div>`}
        ${mm.type === 'video' ? `<span class="cmp-mi-badge">${icon('play')}${duration(mm.duration)}</span>` : ''}
        <span class="cmp-mi-n">${i + 1}</span>
        <button class="cmp-mi-x" data-rm="${i}" data-tip="Entfernen">${icon('x')}</button></div>`).join('')}
      <div class="cmp-drop" tabindex="0">
        <div class="cmp-drop-in">${icon('upload')}<b>Ablegen oder hochladen</b><span>oder</span>
        <button class="btn tiny cmp-pick">${icon('images')}<span>Aus Mediathek</span></button></div>
        <input type="file" multiple accept="image/*,video/*" hidden>
      </div>
    </div><div class="cmp-up"></div>`;
    const drop = box.querySelector('.cmp-drop');
    const input = drop.querySelector('input');
    drop.addEventListener('click', (e) => { if (!e.target.closest('.cmp-pick')) input.click(); });
    input.addEventListener('change', () => upload([...input.files]));
    box.querySelector('.cmp-pick').addEventListener('click', (e) => { e.stopPropagation(); pickFromLibrary(); });
    drop.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); } });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => {
      if (![...e.dataTransfer.types].includes('Files')) return;
      e.preventDefault(); e.stopPropagation();
      drop.classList.remove('over');
      document.body.classList.remove('dragging');
      upload([...e.dataTransfer.files]);
    });
    // Reihenfolge
    let dragI = null;
    box.querySelectorAll('.cmp-mi').forEach((it) => {
      it.addEventListener('dragstart', (e) => { dragI = Number(it.dataset.i); it.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'x'); });
      it.addEventListener('dragend', () => it.classList.remove('dragging'));
      it.addEventListener('dragover', (e) => { if (dragI != null) { e.preventDefault(); it.classList.add('over'); } });
      it.addEventListener('dragleave', () => it.classList.remove('over'));
      it.addEventListener('drop', (e) => {
        e.preventDefault(); e.stopPropagation();
        const to = Number(it.dataset.i);
        if (dragI != null && dragI !== to) { const [x] = st.media.splice(dragI, 1); st.media.splice(to, 0, x); }
        dragI = null;
        renderMedia(); renderPreview(); validate();
      });
    });
    box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); st.media.splice(Number(b.dataset.rm), 1); mediaChanged(); }));
  }

  async function upload(files) {
    const up = $('.cmp-up');
    for (const f of files) {
      const row = document.createElement('div');
      row.className = 'cmp-up-row';
      row.innerHTML = `<span class="ellipsis small-t">${esc(f.name)}</span><div class="progress grow"><span style="width:0"></span></div>`;
      up.append(row);
      try {
        const mm = await uploadFile(f, (p) => (row.querySelector('.progress span').style.width = Math.round(p * 100) + '%'));
        st.media.push(mm);
        row.remove();
        mediaChanged();
      } catch (e) { row.remove(); toastError(e); }
    }
  }

  function mediaChanged() {
    // Formate an die Medien anpassen, wenn das bisherige nicht mehr passt
    for (const [id, t] of st.targets) fixFormat(id, t);
    renderMedia(); renderTargets(); renderFootNote(); renderPreview(); validate();
  }

  // Auswahl aus der Mediathek. Liefert die gewählten Medien oder null (abgebrochen).
  async function libraryPicker({ selected = [], type: fixedType = '', single = false } = {}) {
    let all = [];
    try { all = await api('/api/media'); } catch (e) { toastError(e); return null; }
    const sel = new Set(selected.map((x) => x.id));
    return new Promise((resolve) => {
      let done = false;
      const pm = modal({
        title: 'Aus der Mediathek wählen', size: 'wide',
        body: `<div class="row mb"><div class="input-icon grow">${icon('search')}<input class="input pk-q" placeholder="Suchen …"></div>
          ${fixedType ? '' : '<div class="seg pk-type"><button class="on" data-t="">Alle</button><button data-t="image">Bilder</button><button data-t="video">Videos</button></div>'}</div>
          <div class="media-grid pk-grid" style="max-height:52vh;overflow:auto;padding:4px"></div>`,
        foot: `<span class="left muted small-t pk-n"></span><button class="btn" data-close>Abbrechen</button><button class="btn primary pk-ok">Übernehmen</button>`,
        onClose: () => { if (!done) resolve(null); },
      });
      let q = '', type = fixedType;
      const draw = () => {
        const list = all.filter((x) => (!type || x.type === type) && (!q || `${x.title} ${x.caption} ${x.tags.join(' ')}`.toLowerCase().includes(q)));
        pm.body.querySelector('.pk-grid').innerHTML = list.length ? list.map((x, i) => `<div class="media-tile reveal ${sel.has(x.id) ? 'sel' : ''}" style="--i:${Math.min(i, 20)}" data-id="${x.id}">
          ${x.thumbUrl ? `<img src="${esc(x.thumbUrl)}" loading="lazy" alt="">` : ''}
          <span class="mt-type">${icon(x.type === 'video' ? 'video' : 'image')}${x.type === 'video' ? duration(x.duration) : ''}</span>
          <span class="mt-check">${icon('check')}</span><div class="mt-info ellipsis">${esc(x.title)}</div></div>`).join('')
          : `<div class="empty" style="grid-column:1/-1">Keine Medien gefunden. Lade Dateien hoch oder importiere sie in der Mediathek.</div>`;
        pm.el.querySelector('.pk-n').textContent = `${sel.size} ausgewählt`;
      };
      draw();
      pm.body.querySelector('.pk-q').addEventListener('input', debounce((e) => { q = e.target.value.toLowerCase(); draw(); }, 150));
      pm.body.querySelector('.pk-type')?.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        pm.body.querySelectorAll('.pk-type button').forEach((x) => x.classList.toggle('on', x === b));
        type = b.dataset.t; draw();
      });
      pm.body.querySelector('.pk-grid').addEventListener('click', (e) => {
        const t = e.target.closest('.media-tile'); if (!t) return;
        const id = Number(t.dataset.id);
        if (single) { const had = sel.has(id); sel.clear(); if (!had) sel.add(id); draw(); return; }
        sel.has(id) ? sel.delete(id) : sel.add(id);
        t.classList.toggle('sel');
        pm.el.querySelector('.pk-n').textContent = `${sel.size} ausgewählt`;
      });
      pm.el.querySelector('.pk-ok').addEventListener('click', () => {
        const keep = selected.filter((x) => sel.has(x.id));
        const added = all.filter((x) => sel.has(x.id) && !keep.some((k) => k.id === x.id));
        done = true;
        pm.close();
        resolve([...keep, ...added]);
      });
    });
  }

  async function pickFromLibrary() {
    const before = new Set(st.media.map((x) => x.id));
    const res = await libraryPicker({ selected: st.media });
    if (!res) return;
    st.media = res;
    const added = res.filter((x) => !before.has(x.id));
    if (!st.caption && added[0]?.caption) { st.caption = added[0].caption; root.querySelector('[data-f="caption"]').value = st.caption; }
    if (!st.title && added[0]?.title) { st.title = added[0].title; root.querySelector('[data-f="title"]').value = st.title; }
    mediaChanged();
  }

  // ------------------------------------------------------------ Text je Plattform
  const selPlatforms = () => [...new Set([...st.targets.keys()].map((id) => accounts.find((a) => a.id === id)?.platform).filter(Boolean))];
  function fullText(plat) {
    const ov = st.overrides[plat];
    if (ov) return ov;
    let t = (st.caption || '').trim();
    const tg = [...st.targets.entries()].find(([id]) => accounts.find((a) => a.id === id)?.platform === plat)?.[1];
    const tags = (tg?.options.own_hashtags ? String(tg.options.hashtags || '') : st.hashtags).trim();
    if (tags) t = t ? `${t}\n\n${tags}` : tags;
    const sig = (store.state?.settings?.signature || '').trim();
    if (sig && plat !== 'x' && plat !== 'bluesky') t = t ? `${t}\n\n${sig}` : sig;
    return t;
  }
  function renderCounters() {
    const plats = selPlatforms();
    $('.cmp-counters').innerHTML = plats.map((pl) => {
      const max = platform(pl)?.captionMax || 0;
      const len = [...fullText(pl)].length;
      const r = max ? len / max : 0;
      return `<span class="cmp-count ${r > 1 ? 'over' : r > 0.9 ? 'near' : ''}" data-tip="${esc(PF_NAMES[pl])}: ${len} von ${max} Zeichen${st.overrides[pl] ? ' (eigener Text)' : ''}">${pf(pl, 's', false)}<span>${len}/${compact(max)}</span><i class="cmp-count-bar"><b style="width:${Math.min(100, r * 100)}%"></b></i></span>`;
    }).join('');
  }
  function renderOverrides() {
    const box = $('.cmp-overrides');
    $('.cmp-ov-toggle').checked = st.showOverrides;
    box.hidden = !st.showOverrides;
    if (!st.showOverrides) return;
    const plats = selPlatforms();
    if (!plats.length) { box.innerHTML = '<p class="muted small-t">Wähle zuerst Kanäle aus.</p>'; return; }
    if (!plats.includes(st.overrideTab)) st.overrideTab = plats[0];
    box.innerHTML = `<div class="pill-tabs mt">${plats.map((pl) => `<button class="chip small ${pl === st.overrideTab ? 'on' : ''}" data-ovt="${pl}">${pf(pl, 's', false)}${esc(PF_NAMES[pl])}${st.overrides[pl] ? ' ●' : ''}</button>`).join('')}</div>
      <textarea class="textarea mt cmp-ov-text" rows="4" placeholder="Leer lassen = Haupttext + Hashtags verwenden">${esc(st.overrides[st.overrideTab] || '')}</textarea>
      <div class="row mt"><button class="btn tiny ghost cmp-ov-copy">${icon('copy')}<span>Haupttext übernehmen</span></button><span class="muted small-t">Max. ${compact(platform(st.overrideTab)?.captionMax)} Zeichen bei ${esc(PF_NAMES[st.overrideTab])}</span></div>`;
    box.querySelectorAll('[data-ovt]').forEach((b) => b.addEventListener('click', () => { st.overrideTab = b.dataset.ovt; renderOverrides(); }));
    const ta = box.querySelector('.cmp-ov-text');
    ta.addEventListener('input', () => { st.overrides[st.overrideTab] = ta.value; renderCounters(); renderPreview(); validate(); });
    box.querySelector('.cmp-ov-copy').addEventListener('click', () => {
      let t = (st.caption || '').trim();
      if (st.hashtags.trim()) t += `\n\n${st.hashtags.trim()}`;
      st.overrides[st.overrideTab] = t; renderOverrides(); renderCounters(); renderPreview(); validate();
    });
  }
  $('.cmp-ov-toggle').addEventListener('change', (e) => { st.showOverrides = e.target.checked; renderOverrides(); });

  // ------------------------------------------------------------ KI
  $('.cmp-ai').addEventListener('click', (e) => {
    if (!store.state?.ai) {
      modal({
        title: 'KI-Hilfe einrichten',
        body: `<p class="dim" style="margin:0">Für Textvorschläge, Hashtags und Ideen braucht Conpost einen Claude-API-Schlüssel. Trage ihn unter <b>Einstellungen → KI</b> ein.</p>`,
        foot: `<button class="btn" data-close>Später</button><a class="btn primary" href="#/settings" data-close>Zu den Einstellungen</a>`,
        onOpen: (mm) => mm.el.querySelector('a').addEventListener('click', () => { mm.close(); m.close(); }),
      });
      return;
    }
    menu(e, [
      { label: 'Text verbessern', icon: 'wand', action: () => runAi('verbessern') },
      { label: 'Kürzen', icon: 'text', action: () => runAi('kuerzen') },
      { label: 'Hashtags vorschlagen', icon: 'hash', action: () => runAi('hashtags') },
      { label: '3 Varianten schreiben', icon: 'layers', action: () => runAi('ideen') },
      { label: 'Starke Einstiege (Hooks)', icon: 'zap', action: () => runAi('hook') },
    ]);
  });
  async function runAi(goal) {
    const btn = $('.cmp-ai');
    busy(btn, true, 'KI schreibt …');
    try {
      const base = st.caption || st.title;
      const { text } = await api('/api/ai/caption', { method: 'POST', body: { text: base, platforms: selPlatforms(), goal } });
      if (goal === 'hashtags') {
        st.hashtags = text.replace(/\s+/g, ' ').trim();
        root.querySelector('[data-f="hashtags"]').value = st.hashtags;
      } else if (goal === 'ideen' || goal === 'hook') {
        const parts = goal === 'ideen' ? text.split(/\n-{3,}\n/).map((x) => x.trim()).filter(Boolean) : text.split('\n').map((x) => x.replace(/^\s*[\d.)\-•]+\s*/, '').trim()).filter(Boolean);
        const pm = modal({
          title: goal === 'ideen' ? 'Varianten' : 'Einstiege', size: 'wide',
          body: `<div class="col">${parts.map((p, i) => `<button class="card pad-s hover cmp-variant" data-i="${i}" style="text-align:left">${richText(p)}</button>`).join('')}</div>`,
          foot: '<button class="btn" data-close>Schließen</button>',
        });
        pm.body.querySelectorAll('.cmp-variant').forEach((b) => b.addEventListener('click', () => {
          const v = parts[Number(b.dataset.i)];
          st.prevCaption = st.caption;
          st.caption = goal === 'hook' ? `${v}\n\n${st.caption}`.trim() : v;
          root.querySelector('[data-f="caption"]').value = st.caption;
          $('.cmp-undo').hidden = false;
          pm.close(); onChange();
        }));
      } else {
        st.prevCaption = st.caption;
        st.caption = text;
        root.querySelector('[data-f="caption"]').value = text;
        $('.cmp-undo').hidden = false;
      }
      onChange();
    } catch (e) { toastError(e); }
    busy(btn, false);
  }
  $('.cmp-undo').addEventListener('click', () => {
    if (st.prevCaption == null) return;
    st.caption = st.prevCaption; st.prevCaption = null;
    root.querySelector('[data-f="caption"]').value = st.caption;
    $('.cmp-undo').hidden = true;
    onChange();
  });

  // ------------------------------------------------------------ Vorschau
  function renderPreview() {
    const plats = selPlatforms();
    if (!plats.includes(st.preview)) st.preview = plats[0] || null;
    $('.cmp-prev-tabs').innerHTML = plats.length ? plats.map((pl) => `<button class="cmp-pt ${pl === st.preview ? 'on' : ''}" data-pv="${pl}">${pf(pl, 's', false)}<span>${esc(PF_NAMES[pl])}</span></button>`).join('') : '';
    $('.cmp-prev-tabs').querySelectorAll('[data-pv]').forEach((b) => b.addEventListener('click', () => { st.preview = b.dataset.pv; renderPreview(); }));
    const wrap = $('.cmp-phone-wrap');
    if (!st.preview) {
      wrap.innerHTML = `<div class="phone"><div class="phone-screen cmp-ph-empty"><div>${icon('phone')}<p>Wähle Kanäle aus,<br>um die Vorschau zu sehen.</p></div></div></div>`;
      return;
    }
    const accId = [...st.targets.keys()].find((id) => accounts.find((a) => a.id === id)?.platform === st.preview);
    const acc = accounts.find((a) => a.id === accId) || {};
    const fmt = st.targets.get(accId)?.format || 'post';
    const tg = st.targets.get(accId);
    const cov = tg && coverMode(tg) === 'image' ? tg.coverObj : null;
    wrap.innerHTML = `<div class="phone cmp-phone"><div class="phone-screen">${previewHtml(st.preview, fmt, acc, accId ? effMedia(accId) : st.media, cov)}</div></div>
      <div class="muted small-t" style="text-align:center;margin-top:8px">${esc(PF_NAMES[st.preview])} · ${esc(formats[fmt]?.label || fmt)} · ungefähre Darstellung</div>`;
    wrap.querySelectorAll('video').forEach((v) => { v.muted = true; v.loop = true; v.play().catch(() => {}); });
  }

  function mediaEl(mm, cls = '', poster = null) {
    if (!mm) return `<div class="pv-noimg ${cls}">${icon('image')}<span>Kein Bild</span></div>`;
    if (mm.type === 'video') return `<video class="${cls}" src="${esc(mm.url)}" poster="${esc(poster?.url || mm.thumbUrl || '')}" playsinline muted></video>`;
    return `<img class="${cls}" src="${esc(mm.url)}" alt="">`;
  }

  function previewHtml(pl, fmt, acc, list = list, cov = null) {
    const name = esc(acc.name || 'Dein Kanal');
    const handle = esc((acc.handle || 'deinkanal').replace(/^@/, ''));
    const text = fullText(pl);
    const rt = richText(text);
    const first = list[0];
    const title = esc(st.title || '');
    const av = `<span class="pv-av">${acc.avatar ? `<img src="${esc(acc.avatar)}" alt="">` : name[0] || 'D'}</span>`;
    const vertical = ['reel', 'story', 'short'].includes(fmt) || (pl === 'tiktok' && fmt === 'video');
    if (vertical) {
      return `<div class="pv-vert pv-${pl}">${mediaEl(first, 'pv-bgm', cov)}
        <div class="pv-vert-shade"></div>
        ${fmt === 'story' ? `<div class="pv-story-top"><i class="pv-story-bar"><b></b></i><div class="row">${av}<b>${handle}</b><span class="muted">jetzt</span></div></div>` : ''}
        ${fmt !== 'story' ? `<div class="pv-side">
          <span>${icon('heart')}<small>1.234</small></span><span>${icon('message')}<small>56</small></span><span>${icon('share')}<small>Teilen</small></span>${pl !== 'youtube' ? `<span>${icon('bookmark')}</span>` : ''}</div>
        <div class="pv-vert-text"><div class="row">${av}<b>${pl === 'youtube' ? '@' : ''}${handle}</b><span class="pv-follow">${pl === 'youtube' ? 'Abonnieren' : 'Folgen'}</span></div>
          ${pl === 'youtube' && title ? `<div class="pv-yt-title">${title}</div>` : ''}<div class="pv-cap clamp3">${rt}</div></div>` : ''}
      </div>`;
    }
    switch (pl) {
      case 'instagram':
        return `<div class="pv-light pv-ig"><div class="pv-top">${av}<b>${handle}</b><span style="margin-left:auto">${icon('more-h')}</span></div>
          <div class="pv-square">${mediaEl(first, '', cov)}${list.length > 1 ? `<span class="pv-multi">1/${list.length}</span>` : ''}</div>
          <div class="pv-actions">${icon('heart')}${icon('message')}${icon('send')}<span style="margin-left:auto">${icon('bookmark')}</span></div>
          ${list.length > 1 ? `<div class="pv-dots">${list.slice(0, 10).map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}
          <div class="pv-body"><b>1.234 „Gefällt mir“-Angaben</b><div><b>${handle}</b> ${rt}</div></div></div>`;
      case 'youtube':
        return `<div class="pv-dark pv-yt"><div class="pv-wide">${mediaEl(first, '', cov)}<span class="pv-dur">${duration(first?.duration) || '0:00'}</span></div>
          <div class="pv-body row" style="align-items:flex-start">${av}<div><div class="pv-yt-title">${title || '<span class="muted">Titel fehlt</span>'}</div><div class="muted small-t">${name} · 0 Aufrufe · gerade eben</div></div></div>
          <div class="pv-body pv-yt-desc clamp3 muted">${rt}</div></div>`;
      case 'pinterest':
        return `<div class="pv-light pv-pin"><div class="pv-pinimg">${mediaEl(first, '', cov)}<span class="pv-pinsave">Merken</span></div>
          <div class="pv-body"><b class="pv-pintitle">${title || 'Titel'}</b><div class="clamp3 muted">${rt}</div><div class="row mt">${av}<span>${name}</span></div></div></div>`;
      case 'x': case 'threads': case 'bluesky': case 'mastodon':
        return `<div class="pv-dark pv-tw"><div class="row" style="align-items:flex-start">${av}<div class="grow"><div><b>${name}</b> <span class="muted">@${handle} · jetzt</span></div>
          <div class="pv-cap">${rt}</div>${first ? `<div class="pv-tw-media ${list.length > 1 ? 'grid2' : ''}">${list.slice(0, 4).map((x) => mediaEl(x)).join('')}</div>` : ''}
          <div class="pv-actions muted">${icon('message')}${icon('recycle')}${icon('heart')}${icon('share')}</div></div></div></div>`;
      case 'telegram':
        return `<div class="pv-tg"><div class="pv-tg-bubble">${first ? mediaEl(first) : ''}<div class="pv-cap">${rt}</div><div class="pv-tg-meta">${icon('eye')} 1 · jetzt</div></div></div>`;
      default: // facebook, linkedin
        return `<div class="pv-light pv-fb"><div class="pv-top">${av}<div><b>${name}</b><div class="muted small-t">Gerade eben · ${icon('globe')}</div></div><span style="margin-left:auto">${icon('more-h')}</span></div>
          <div class="pv-body pv-cap ${first ? 'clamp3' : ''}">${rt}</div>
          ${first ? `<div class="pv-wide">${mediaEl(first, '', cov)}</div>` : ''}
          ${st.link ? `<div class="pv-link"><span class="muted small-t">${esc(st.link.replace(/^https?:\/\//, '').split('/')[0])}</span></div>` : ''}
          <div class="pv-fb-bar">${icon(pl === 'linkedin' ? 'heart' : 'heart')}<span>Gefällt mir</span>${icon('message')}<span>Kommentieren</span>${icon('share')}<span>Teilen</span></div></div>`;
    }
  }

  // ------------------------------------------------------------ Prüfung
  // Einstellungen eines Kanals zum Speichern: eigene Medien und Cover als IDs
  function targetOptions(id, t) {
    const o = { ...t.options };
    delete o.media; delete o.cover_media; delete o.cover_ms;
    if (t.own && t.ownMedia?.length) o.media = t.ownMedia.map((x) => x.id);
    const mode = coverMode(t);
    if (mode === 'image' && t.coverObj) o.cover_media = t.coverObj.id;
    if (mode === 'frame') o.cover_ms = Number(t.options.cover_ms) || 0;
    if (!o.own_hashtags) delete o.hashtags;
    if (!(o.tags || '').trim()) delete o.tags;
    return o;
  }
  const payload = () => ({
    title: st.title, caption: st.caption, hashtags: st.hashtags, first_comment: st.first_comment, link: st.link,
    media: st.media.map((x) => x.id), overrides: Object.fromEntries(Object.entries(st.overrides).filter(([, v]) => v && v.trim())),
    targets: [...st.targets.entries()].map(([account_id, t]) => ({ account_id, format: t.format, options: targetOptions(account_id, t) })),
  });
  const validate = debounce(async () => {
    if (!st.targets.size) { st.problems = {}; renderWarnings(); renderTargets(); return; }
    try {
      const r = await api('/api/posts/validate', { method: 'POST', body: payload() });
      st.problems = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.problems]));
    } catch { st.problems = {}; }
    renderWarnings();
    renderTargets();
  }, 450);
  function renderWarnings() {
    const list = Object.entries(st.problems).filter(([, p]) => p.length);
    const box = $('.cmp-warnings');
    if (!st.targets.size) { box.innerHTML = ''; return; }
    box.innerHTML = list.length
      ? `<div class="notice warn">${icon('alert')}<div><b>Bitte prüfen</b><ul class="cmp-wl">${list.map(([id, p]) => { const a = accounts.find((x) => x.id === Number(id)); return p.map((t) => `<li>${a ? pf(a.platform, 's', false) : ''}<span>${esc(t)}</span></li>`).join(''); }).join('')}</ul></div></div>`
      : `<div class="notice ok">${icon('check-circle')}<div>Alles passt – bereit zum Veröffentlichen.</div></div>`;
  }

  // ------------------------------------------------------------ Speichern
  function footInfo() {
    const info = m.el.querySelector('.cmp-foot-info');
    info.innerHTML = isEdit ? `${status(st.status)}${st.scheduled_at ? `<span>${icon('clock')} ${esc(dateTime(st.scheduled_at))}</span>` : ''}` : `<span>${icon('info')} Strg+Enter = Jetzt veröffentlichen</span>`;
  }
  async function save(action, scheduled_at) {
    const body = { ...payload(), action, scheduled_at };
    if (action !== 'draft' && !st.targets.size) { toast('Bitte mindestens einen Kanal auswählen.', 'warn'); return; }
    if (action !== 'draft') {
      for (const [id, t] of st.targets) {
        if (accounts.find((x) => x.id === id)?.platform !== 'tiktok') continue;
        const info = st.tt[id]; const o = t.options;
        if (info?.blocked) { toast(`TikTok: ${info.error}`, 'warn', 7000); return; }
        if (!o.privacy) { toast('TikTok: Bitte die Sichtbarkeit auswählen.', 'warn'); return; }
        if (o.commercial && !o.brand_organic && !o.brand_content) { toast('TikTok: Bitte angeben, wen der Inhalt bewirbt.', 'warn'); return; }
      }
    }
    if (action === 'now' && Object.values(st.problems).some((p) => p.some((x) => !/besser ein senkrechtes/.test(x)))) {
      if (!(await confirmDialog('Es gibt noch Hinweise zu einzelnen Kanälen. Diese Kanäle schlagen dann vermutlich fehl. Trotzdem veröffentlichen?', { ok: 'Trotzdem veröffentlichen' }))) return;
    }
    const btn = m.el.querySelector(`[data-a="${action}"]`);
    busy(btn, true, 'Speichern …');
    try {
      await api(st.id ? `/api/posts/${st.id}` : '/api/posts', { method: st.id ? 'PUT' : 'POST', body });
      const hasTT = [...st.targets.keys()].some((id) => accounts.find((x) => x.id === id)?.platform === 'tiktok');
      const msg = { draft: 'Entwurf gespeichert', queue: 'In die Warteschlange gestellt', schedule: `Geplant für ${dateTime(scheduled_at)}`, now: 'Wird jetzt veröffentlicht …' }[action]
        + (hasTT && action === 'now' ? ' Bei TikTok kann es einige Minuten dauern, bis der Beitrag im Profil erscheint.' : '');
      toast(msg, 'ok');
      m.close();
      window.conpostRefresh?.();
    } catch (e) { toastError(e); busy(btn, false); }
  }
  m.el.querySelector('[data-a="draft"]').addEventListener('click', () => save('draft'));
  m.el.querySelector('[data-a="queue"]').addEventListener('click', () => save('queue'));
  m.el.querySelector('[data-a="now"]').addEventListener('click', () => save('now'));
  m.el.querySelector('[data-a="schedule"]').addEventListener('click', () => {
    if (!st.targets.size) { toast('Bitte mindestens einen Kanal auswählen.', 'warn'); return; }
    const sm = modal({
      title: 'Beitrag planen',
      body: `<div class="field"><label>Datum und Uhrzeit</label><input type="datetime-local" class="input sc-dt" value="${toLocalInput(st.scheduleAt)}"></div>
        <div class="pill-tabs mt">${[['Heute 18:00', 0, 18], ['Morgen 9:00', 1, 9], ['Morgen 18:00', 1, 18], ['In 3 Tagen 12:00', 3, 12]].map(([l, d, h]) => `<button class="chip small sc-q" data-d="${d}" data-h="${h}">${l}</button>`).join('')}</div>
        <p class="muted small-t mt">Conpost veröffentlicht automatisch zu diesem Zeitpunkt – solange der Rechner läuft.</p>`,
      foot: `<button class="btn" data-close>Abbrechen</button><button class="btn primary sc-ok">${icon('calendar-check')}<span>Planen</span></button>`,
    });
    sm.body.querySelectorAll('.sc-q').forEach((b) => b.addEventListener('click', () => {
      const d = new Date(); d.setDate(d.getDate() + Number(b.dataset.d)); d.setHours(Number(b.dataset.h), 0, 0, 0);
      sm.body.querySelector('.sc-dt').value = toLocalInput(d.getTime());
    }));
    sm.el.querySelector('.sc-ok').addEventListener('click', () => {
      const t = fromLocalInput(sm.body.querySelector('.sc-dt').value);
      if (!t || t < Date.now()) { toast('Bitte einen Zeitpunkt in der Zukunft wählen.', 'warn'); return; }
      st.scheduleAt = t;
      sm.close();
      save('schedule', t);
    });
  });
  m.el.addEventListener('keydown', (e) => { if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); save('now'); } });

  // ------------------------------------------------------------ Start
  const onChange = debounce(() => { renderCounters(); renderPreview(); validate(); }, 120);
  function renderAll() { renderChannels(); renderTargets(); renderFootNote(); renderCounters(); renderOverrides(); renderPreview(); validate(); }
  renderMedia();
  renderAll();
  footInfo();
  return m;
}

export default { title: 'Beitrag erstellen', async render(v) { v.innerHTML = ''; openComposer(); } };
