// Kommentare – gemeinsamer Posteingang aller Kanäle
import { api, esc, icon, pf, toast, toastError, relTime, dateTime, richText, empty, busy, debounce, PF_NAMES } from '../ui.js';
import { store, loadPlatforms } from '../store.js';

const SENT = {
  positive: { icon: 'smile', label: 'Positiv', color: 'var(--ok)' },
  negative: { icon: 'frown', label: 'Negativ', color: 'var(--bad)' },
  question: { icon: 'help', label: 'Frage', color: 'var(--info)' },
  neutral: { icon: 'meh', label: 'Neutral', color: 'var(--text-3)' },
};
const BY = { manual: 'manuell', rule: 'per Regel', ai: 'per KI' };
const QUICK = ['Danke dir!', 'Freut mich, dass es dir gefällt!', 'Schau mal in deine Nachrichten', 'Gute Frage – ich melde mich per Direktnachricht!', 'Danke für dein Feedback, wir schauen uns das an.'];

const st = { status: 'open', platform: '', sentiment: '', q: '', list: [], sel: null, root: null, draft: {} };
let keyHandler = null;

function sentIcon(s) {
  const x = SENT[s] || SENT.neutral;
  return `<span class="ib-sent" style="color:${x.color}" data-tip="${x.label}">${icon(x.icon)}</span>`;
}

function initials(c) {
  const n = (c.author || c.author_handle || '?').trim();
  return esc((n[0] || '?').toUpperCase());
}

function avatarOf(c, size = '') {
  const img = c.author_avatar ? `<img src="${esc(c.author_avatar)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  return `<span class="avatar ${size}">${img || initials(c)}${pf(c.platform, 's', false)}</span>`;
}

async function load() {
  const p = new URLSearchParams();
  if (st.status !== 'all') p.set('status', st.status);
  if (st.platform) p.set('platform', st.platform);
  if (st.sentiment) p.set('sentiment', st.sentiment);
  if (st.q) p.set('q', st.q);
  st.list = await api('/api/comments?' + p.toString());
  if (st.sel && !st.list.some((c) => c.id === st.sel)) st.sel = null;
  renderList();
  renderDetail();
}

function renderList() {
  const box = st.root.querySelector('.ib-list');
  if (!st.list.length) {
    box.innerHTML = empty('inbox', st.status === 'open' ? 'Alles beantwortet' : 'Keine Kommentare', st.status === 'open' ? 'Keine offenen Kommentare – Zeit für einen Kaffee' : 'Für diese Auswahl gibt es keine Kommentare.');
    return;
  }
  box.innerHTML = st.list.map((c, i) => `<button class="ib-item reveal ${c.status === 'new' ? 'unread' : ''} ${st.sel === c.id ? 'on' : ''}" data-id="${c.id}" style="--i:${Math.min(i, 14)}">
    ${avatarOf(c)}
    <div class="grow">
      <div class="row ib-top"><b class="ellipsis grow">${esc(c.author || c.author_handle || 'Unbekannt')}</b><span class="muted small-t" style="flex:none">${esc(relTime(c.created_at))}</span></div>
      <div class="ib-text clamp2">${esc(c.text)}</div>
      <div class="row ib-meta">${sentIcon(c.sentiment)}<span class="muted small-t ellipsis grow">${esc(c.post_title || c.account_name || '')}</span>${c.status === 'replied' ? `<span class="tag" style="color:var(--ok)">${icon('reply')}Beantwortet</span>` : ''}${c.status === 'done' ? `<span class="tag">${icon('check')}Erledigt</span>` : ''}${c.status === 'hidden' ? `<span class="tag">Ausgeblendet</span>` : ''}</div>
    </div></button>`).join('');
}

function renderDetail() {
  const box = st.root.querySelector('.ib-detail');
  const c = st.list.find((x) => x.id === st.sel);
  if (!c) {
    box.innerHTML = empty('messages', 'Kommentar auswählen', 'Links einen Kommentar anklicken, um ihn zu lesen und zu beantworten. Mit <span class="kbd">↑</span> <span class="kbd">↓</span> wechselst du schnell.');
    return;
  }
  const canReply = store.platforms?.platforms?.[c.platform]?.features?.reply !== false;
  box.innerHTML = `<div class="ib-d-inner">
    <div class="row ib-d-head">
      ${avatarOf(c, 'l')}
      <div class="grow">
        <h3 class="ellipsis">${esc(c.author || 'Unbekannt')}</h3>
        <div class="muted small-t">${c.author_handle ? '@' + esc(c.author_handle.replace(/^@/, '')) + ' · ' : ''}${esc(dateTime(c.created_at))}</div>
      </div>
      <button class="icon-btn small" data-act="done" data-tip="Als erledigt markieren">${icon('check')}</button>
      <button class="icon-btn small" data-act="hide" data-tip="Ausblenden">${icon('eye')}</button>
      <button class="icon-btn small" data-act="reopen" data-tip="Wieder öffnen">${icon('undo')}</button>
    </div>
    <div class="ib-post row">${pf(c.platform, 's')}<span class="dim small-t ellipsis grow">${esc(c.account_name || PF_NAMES[c.platform] || '')}${c.post_title ? ' · zu „' + esc(c.post_title) + '“' : ''}</span>${sentIcon(c.sentiment)}${c.likes ? `<span class="muted small-t row" style="gap:4px">${icon('heart')}${c.likes}</span>` : ''}</div>
    <div class="ib-bubble">${richText(c.text)}</div>
    ${c.reply_text ? `<div class="ib-bubble own"><div class="muted small-t" style="margin-bottom:4px">${icon('reply')} Deine Antwort ${BY[c.replied_by] || ''} · ${esc(relTime(c.replied_at))}</div>${richText(c.reply_text)}</div>` : ''}
    ${canReply ? `<div class="ib-compose">
      <div class="row wrap ib-quick">${QUICK.map((q, i) => `<button class="chip small" data-quick="${i}">${esc(q)}</button>`).join('')}</div>
      <textarea class="textarea" id="ibReply" placeholder="Antwort schreiben … (Strg+Enter zum Senden)">${esc(st.draft[c.id] || '')}</textarea>
      <div class="row">
        ${store.state?.ai
          ? `<input class="input" id="ibHint" placeholder="Optionaler Hinweis für die KI, z. B. „Versand dauert 2 Tage“" style="flex:1">
             <button class="btn" id="ibSuggest">${icon('sparkles')}<span>KI-Vorschlag</span></button>`
          : `<span class="muted small-t grow">${icon('sparkles')} KI-Vorschläge: in den <a href="#/settings">Einstellungen</a> einen Claude-API-Schlüssel eintragen.</span>`}
        <button class="btn primary" id="ibSend">${icon('send')}<span>Antworten</span></button>
      </div>
    </div>` : `<div class="notice warn mt">${icon('alert')}<div>${esc(PF_NAMES[c.platform] || c.platform)} erlaubt keine Antworten über die Schnittstelle. Bitte direkt in der App antworten.</div></div>`}
  </div>`;
  const ta = box.querySelector('#ibReply');
  if (ta) ta.addEventListener('input', () => { st.draft[c.id] = ta.value; });
}

async function select(id) {
  st.sel = id;
  const c = st.list.find((x) => x.id === id);
  st.root.querySelectorAll('.ib-item').forEach((b) => b.classList.toggle('on', Number(b.dataset.id) === id));
  renderDetail();
  st.root.querySelector(`.ib-item[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  if (c && c.status === 'new') {
    c.status = 'read';
    st.root.querySelector(`.ib-item[data-id="${id}"]`)?.classList.remove('unread');
    api(`/api/comments/${id}`, { method: 'PATCH', body: { status: 'read' } }).catch(() => {});
  }
}

async function setStatus(id, status, msg) {
  try {
    await api(`/api/comments/${id}`, { method: 'PATCH', body: { status } });
    toast(msg, 'ok', 2000);
    const idx = st.list.findIndex((x) => x.id === id);
    await load();
    if (!st.list.some((x) => x.id === id) && st.list.length) select(st.list[Math.min(idx, st.list.length - 1)].id);
  } catch (e) { toastError(e); }
}

async function send() {
  const c = st.list.find((x) => x.id === st.sel);
  const ta = st.root.querySelector('#ibReply');
  if (!c || !ta) return;
  const text = ta.value.trim();
  if (!text) { toast('Bitte eine Antwort schreiben.', 'warn'); return; }
  const btn = st.root.querySelector('#ibSend');
  busy(btn, true, 'Wird gesendet …');
  try {
    const r = await api(`/api/comments/${c.id}/reply`, { method: 'POST', body: { text } });
    delete st.draft[c.id];
    toast(r?.demo ? 'Beispiel: Antwort gespeichert (nicht wirklich gesendet)' : 'Antwort gesendet', 'ok');
    const idx = st.list.findIndex((x) => x.id === c.id);
    await load();
    if (st.list.length && !st.list.some((x) => x.id === c.id)) select(st.list[Math.min(idx, st.list.length - 1)].id);
  } catch (e) { toastError(e); busy(btn, false); }
}

async function suggest() {
  const c = st.list.find((x) => x.id === st.sel);
  const btn = st.root.querySelector('#ibSuggest');
  if (!c || !btn) return;
  busy(btn, true, 'KI denkt nach …');
  try {
    const r = await api(`/api/comments/${c.id}/suggest`, { method: 'POST', body: { hint: st.root.querySelector('#ibHint')?.value || '' } });
    const ta = st.root.querySelector('#ibReply');
    if (ta) { ta.value = r.text; st.draft[c.id] = r.text; ta.focus(); }
  } catch (e) { toastError(e); }
  busy(btn, false);
}

export default {
  title: 'Kommentare',
  sub: 'Alle Kommentare aller Kanäle an einem Ort',

  async render(view) {
    await loadPlatforms();
    st.root = view;
    const plats = store.platforms.order.filter((id) => (store.accounts || []).some((a) => a.platform === id && a.active));
    const noComments = store.platforms.order.filter((id) => store.platforms.platforms[id].features?.comments === false).map((id) => store.platforms.platforms[id].name);
    view.innerHTML = `<div class="ib">
      <div class="card ib-filters">
        <div class="row wrap">
          <div class="seg" id="ibStatus">
            ${[['open', 'Offen'], ['replied', 'Beantwortet'], ['done', 'Erledigt'], ['hidden', 'Ausgeblendet'], ['all', 'Alle']].map(([k, l]) => `<button data-st="${k}" class="${st.status === k ? 'on' : ''}">${l}</button>`).join('')}
          </div>
          <div class="input-icon grow" style="min-width:200px">${icon('search')}<input class="input" id="ibQ" placeholder="Kommentare oder Namen suchen …" value="${esc(st.q)}"></div>
        </div>
        <div class="row wrap" style="margin-top:12px">
          <button class="chip ${!st.platform ? 'on' : ''}" data-pf="">Alle Kanäle</button>
          ${plats.map((p) => `<button class="chip ${st.platform === p ? 'on' : ''}" data-pf="${p}">${pf(p, 's', false)}${esc(PF_NAMES[p] || p)}</button>`).join('')}
          <span class="ib-sepv"></span>
          ${Object.entries(SENT).map(([k, s]) => `<button class="chip small ${st.sentiment === k ? 'on' : ''}" data-sent="${k}"><span style="color:${s.color};display:inline-flex">${icon(s.icon)}</span>${s.label}</button>`).join('')}
        </div>
      </div>
      <div class="ib-split">
        <div class="card ib-list-card"><div class="ib-list"></div></div>
        <div class="card ib-detail"></div>
      </div>
      ${noComments.length ? `<div class="notice mt">${icon('info')}<div>${esc(noComments.join(', '))} ${noComments.length === 1 ? 'bietet' : 'bieten'} über die offizielle Schnittstelle keine Kommentare an – diese erscheinen hier nicht.</div></div>` : ''}
    </div>`;

    view.querySelector('#ibStatus').addEventListener('click', (e) => {
      const b = e.target.closest('[data-st]'); if (!b) return;
      st.status = b.dataset.st; st.sel = null;
      view.querySelectorAll('#ibStatus button').forEach((x) => x.classList.toggle('on', x === b));
      load().catch(toastError);
    });
    view.querySelector('.ib-filters').addEventListener('click', (e) => {
      const p = e.target.closest('[data-pf]');
      if (p) { st.platform = p.dataset.pf; view.querySelectorAll('[data-pf]').forEach((x) => x.classList.toggle('on', x === p)); load().catch(toastError); }
      const s = e.target.closest('[data-sent]');
      if (s) { st.sentiment = st.sentiment === s.dataset.sent ? '' : s.dataset.sent; view.querySelectorAll('[data-sent]').forEach((x) => x.classList.toggle('on', x.dataset.sent === st.sentiment)); load().catch(toastError); }
    });
    view.querySelector('#ibQ').addEventListener('input', debounce((e) => { st.q = e.target.value.trim(); load().catch(toastError); }, 300));
    view.querySelector('.ib-list').addEventListener('click', (e) => { const b = e.target.closest('.ib-item'); if (b) select(Number(b.dataset.id)); });
    view.querySelector('.ib-detail').addEventListener('click', (e) => {
      const q = e.target.closest('[data-quick]');
      if (q) { const ta = view.querySelector('#ibReply'); ta.value = (ta.value.trim() ? ta.value.trim() + ' ' : '') + QUICK[Number(q.dataset.quick)]; st.draft[st.sel] = ta.value; ta.focus(); }
      const a = e.target.closest('[data-act]');
      if (a) {
        const id = st.sel;
        if (a.dataset.act === 'done') setStatus(id, 'done', 'Als erledigt markiert');
        if (a.dataset.act === 'hide') setStatus(id, 'hidden', 'Ausgeblendet (nur in Conpost)');
        if (a.dataset.act === 'reopen') setStatus(id, 'read', 'Wieder geöffnet');
      }
      if (e.target.closest('#ibSend')) send();
      if (e.target.closest('#ibSuggest')) suggest();
    });
    keyHandler = (e) => {
      if (!document.body.contains(view) || document.querySelector('.modal-back')) return;
      if (e.ctrlKey && e.key === 'Enter' && document.activeElement?.id === 'ibReply') { e.preventDefault(); send(); return; }
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const i = st.list.findIndex((x) => x.id === st.sel);
        const n = e.key === 'ArrowDown' ? Math.min(st.list.length - 1, i + 1) : Math.max(0, i - 1);
        if (st.list[n]) select(st.list[n].id);
      }
    };
    document.addEventListener('keydown', keyHandler);
    await load();
    if (!st.sel && st.list.length) select(st.list[0].id);
  },

  actions(ta) {
    ta.innerHTML = `<button class="btn small" id="ibReadAll">${icon('check-circle')}<span>Alle als gelesen</span></button>
      <button class="btn small cool" id="ibSync">${icon('refresh')}<span>Neue abrufen</span></button>`;
    ta.querySelector('#ibReadAll').onclick = async () => {
      try { await api('/api/comments/read-all', { method: 'POST' }); toast('Alle als gelesen markiert', 'ok', 2000); await load(); } catch (e) { toastError(e); }
    };
    ta.querySelector('#ibSync').onclick = async (e) => {
      const b = e.currentTarget;
      busy(b, true, 'Wird abgerufen …');
      try { const r = await api('/api/comments/sync', { method: 'POST' }); toast(r.added ? `${r.added} neue Kommentare` : 'Keine neuen Kommentare', r.added ? 'ok' : 'info'); await load(); } catch (err) { toastError(err); }
      busy(b, false);
    };
  },

  onEvent(e) {
    if ((e.type === 'comments' || e.type === 'comment') && st.root && document.body.contains(st.root)) load().catch(() => {});
  },

  destroy() {
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
  },
};
