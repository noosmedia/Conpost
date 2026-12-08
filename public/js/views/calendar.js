// Kalender: Monats- und Wochenansicht mit Ziehen & Ablegen
import { icon, esc, api, toast, toastError, pf, MONTHS, WEEKDAYS_SHORT, timeOnly, STATUS_LABEL, $$ } from '../ui.js';

let state = { mode: 'month', anchor: Date.now(), posts: [], root: null };
try { state.mode = localStorage.getItem('conpost-cal-mode') || 'month'; } catch {}

const DAY = 86400000;
const startOfDay = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const addDays = (t, n) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes()).getTime(); };
const startOfWeek = (t) => { const d = new Date(startOfDay(t)); const wd = (d.getDay() + 6) % 7; return addDays(d.getTime(), -wd); };
const sameDay = (a, b) => startOfDay(a) === startOfDay(b);
const when = (p) => p.scheduled_at || p.published_at || null;
const movable = (p) => !['published', 'publishing', 'partial'].includes(p.status);

function range() {
  if (state.mode === 'week') { const s = startOfWeek(state.anchor); return { from: s, to: addDays(s, 7) }; }
  const a = new Date(state.anchor);
  const first = new Date(a.getFullYear(), a.getMonth(), 1).getTime();
  const s = startOfWeek(first);
  return { from: s, to: addDays(s, 42) };
}

function title() {
  const a = new Date(state.anchor);
  if (state.mode === 'month') return `${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  const { from, to } = range();
  const f = new Date(from), t = new Date(to - DAY);
  return `${f.getDate()}. ${MONTHS[f.getMonth()].slice(0, 3)} – ${t.getDate()}. ${MONTHS[t.getMonth()].slice(0, 3)} ${t.getFullYear()}`;
}

function postCard(p, compact = false) {
  const t = when(p);
  const thumb = (p.previewItems || p.mediaItems)?.[0]?.thumbUrl;
  const plats = [...new Set((p.targets || []).map((x) => x.platform))];
  return `<div class="cal-post st-${p.status}" data-id="${p.id}" draggable="${movable(p)}" data-tip="${esc((p.title || p.caption || 'Ohne Titel').slice(0, 80))} – ${STATUS_LABEL[p.status] || p.status}">
    ${thumb && !compact ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : ''}
    <div class="cp-body"><div class="cp-top"><b>${timeOnly(t)}</b><span class="cp-pfs">${plats.slice(0, 4).map((x) => pf(x, 's', false)).join('')}${plats.length > 4 ? `<span class="muted">+${plats.length - 4}</span>` : ''}</span></div>
    <div class="cp-title ellipsis">${esc(p.title || p.caption || 'Ohne Titel')}</div></div></div>`;
}

function renderMonth(body) {
  const { from } = range();
  const month = new Date(state.anchor).getMonth();
  const today = startOfDay(Date.now());
  let h = `<div class="cal-month"><div class="cal-wd">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<span>${WEEKDAYS_SHORT[d]}</span>`).join('')}</div><div class="cal-grid">`;
  for (let i = 0; i < 42; i++) {
    const day = addDays(from, i);
    const d = new Date(day);
    const items = state.posts.filter((p) => when(p) && sameDay(when(p), day)).sort((a, b) => when(a) - when(b));
    const cls = [d.getMonth() !== month ? 'other' : '', day === today ? 'today' : '', day < today ? 'past' : ''].join(' ');
    h += `<div class="cal-day reveal ${cls}" style="--i:${i % 7 + Math.floor(i / 7)}" data-day="${day}">
      <div class="cd-head"><span class="cd-num">${d.getDate()}</span>${items.length ? `<span class="cd-count">${items.length}</span>` : ''}<button class="cd-add" data-add="${day}" data-tip="Neuer Beitrag an diesem Tag">${icon('plus')}</button></div>
      <div class="cd-list">${items.slice(0, 4).map((p) => postCard(p, true)).join('')}${items.length > 4 ? `<button class="cd-more" data-more="${day}">+${items.length - 4} weitere</button>` : ''}</div></div>`;
  }
  body.innerHTML = h + '</div></div>';
}

function renderWeek(body) {
  const { from } = range();
  const today = startOfDay(Date.now());
  const H0 = 6, H1 = 23;
  let h = `<div class="cal-week"><div class="cw-head"><span></span>`;
  for (let i = 0; i < 7; i++) {
    const day = addDays(from, i);
    const d = new Date(day);
    h += `<div class="cw-dh ${day === today ? 'today' : ''}"><span>${WEEKDAYS_SHORT[d.getDay()]}</span><b>${d.getDate()}</b></div>`;
  }
  h += `</div><div class="cw-body"><div class="cw-hours">${Array.from({ length: H1 - H0 + 1 }, (_, k) => `<span>${String(H0 + k).padStart(2, '0')}:00</span>`).join('')}</div>`;
  for (let i = 0; i < 7; i++) {
    const day = addDays(from, i);
    h += `<div class="cw-col ${day === today ? 'today' : ''} ${day < today ? 'past' : ''}" data-day="${day}">`;
    for (let hr = H0; hr <= H1; hr++) {
      const slot = new Date(new Date(day).setHours(hr, 0, 0, 0)).getTime();
      const items = state.posts.filter((p) => { const t = when(p); if (!t || !sameDay(t, day)) return false; const ph = new Date(t).getHours(); return hr === H0 ? ph <= H0 : hr === H1 ? ph >= H1 : ph === hr; });
      h += `<div class="cw-slot ${slot + 3600000 < Date.now() ? 'past' : ''}" data-slot="${slot}">${items.map((p) => postCard(p)).join('')}</div>`;
    }
    if (day === today) {
      const n = new Date();
      const pos = (n.getHours() + n.getMinutes() / 60 - H0) / (H1 - H0 + 1);
      if (pos >= 0 && pos <= 1) h += `<div class="cw-now" style="top:${(pos * 100).toFixed(2)}%"></div>`;
    }
    h += `</div>`;
  }
  body.innerHTML = h + '</div></div>';
  const now = body.querySelector('.cw-now');
  if (now) setTimeout(() => now.scrollIntoView({ block: 'center', behavior: 'smooth' }), 200);
}

async function load() {
  const { from, to } = range();
  state.posts = await api(`/api/posts?from=${from}&to=${to}&limit=1000`);
}

function draw() {
  const r = state.root;
  if (!r) return;
  r.querySelector('.cal-title').textContent = title();
  const body = r.querySelector('.cal-body');
  if (state.mode === 'week') renderWeek(body); else renderMonth(body);
  const n = state.posts.length;
  const planned = state.posts.filter((p) => ['scheduled', 'queued'].includes(p.status)).length;
  r.querySelector('.cal-sum').innerHTML = `<b>${n}</b> Beiträge · <b>${planned}</b> geplant`;
}

async function refresh() {
  try { await load(); draw(); } catch (e) { toastError(e); }
}

function bind(root) {
  root.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) { const d = new Date(Number(add.dataset.add)); d.setHours(12, 0, 0, 0); const t = Math.max(d.getTime(), Date.now() + 3600000); return window.conpostCompose({ date: t }); }
    const more = e.target.closest('[data-more]');
    if (more) { state.mode = 'week'; state.anchor = Number(more.dataset.more); return rerender(); }
    const post = e.target.closest('.cal-post');
    if (post) return window.conpostCompose({ id: Number(post.dataset.id) });
    const slot = e.target.closest('.cw-slot');
    if (slot) { const t = Number(slot.dataset.slot); if (t + 3600000 < Date.now()) return toast('Dieser Zeitpunkt liegt in der Vergangenheit.', 'warn'); return window.conpostCompose({ date: Math.max(t, Date.now() + 600000) }); }
    const day = e.target.closest('.cal-day');
    if (day && !e.target.closest('button')) {
      const d = new Date(Number(day.dataset.day)); d.setHours(12, 0, 0, 0);
      if (d.getTime() < startOfDay(Date.now())) return;
      return window.conpostCompose({ date: Math.max(d.getTime(), Date.now() + 3600000) });
    }
  });
  // Ziehen & Ablegen
  let dragId = null;
  root.addEventListener('dragstart', (e) => {
    const p = e.target.closest('.cal-post');
    if (!p || p.getAttribute('draggable') !== 'true') return;
    dragId = Number(p.dataset.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragId));
    p.classList.add('dragging');
  });
  root.addEventListener('dragend', () => { dragId = null; $$('.dragging, .drop-over', root).forEach((x) => x.classList.remove('dragging', 'drop-over')); });
  root.addEventListener('dragover', (e) => {
    if (!dragId) return;
    const t = e.target.closest('.cal-day, .cw-slot');
    if (!t) return;
    e.preventDefault();
    $$('.drop-over', root).forEach((x) => x !== t && x.classList.remove('drop-over'));
    t.classList.add('drop-over');
  });
  root.addEventListener('drop', async (e) => {
    const t = e.target.closest('.cal-day, .cw-slot');
    if (!t || !dragId) return;
    e.preventDefault();
    e.stopPropagation();
    const p = state.posts.find((x) => x.id === dragId);
    if (!p) return;
    const old = new Date(when(p) || Date.now());
    let target;
    if (t.dataset.slot) { const d = new Date(Number(t.dataset.slot)); d.setMinutes(old.getMinutes()); target = d.getTime(); }
    else { const d = new Date(Number(t.dataset.day)); d.setHours(old.getHours(), old.getMinutes(), 0, 0); target = d.getTime(); }
    if (target < Date.now()) { toast('Beiträge lassen sich nicht in die Vergangenheit verschieben.', 'warn'); return; }
    try {
      await api(`/api/posts/${dragId}/schedule`, { method: 'PATCH', body: { scheduled_at: target } });
      toast(`Verschoben auf ${new Date(target).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`, 'ok');
      await refresh();
    } catch (err) { toastError(err); }
  });
}

let rerender = () => {};

export default {
  title: 'Kalender',
  sub: 'Alle geplanten und veröffentlichten Beiträge im Blick',
  async render(view) {
    view.innerHTML = `<div class="cal card">
      <div class="cal-bar"><h2 class="cal-title"></h2><span class="cal-sum muted small-t"></span>
        <div class="cal-legend">${['draft', 'scheduled', 'queued', 'published', 'failed'].map((s) => `<span><i class="lg st-${s}"></i>${STATUS_LABEL[s]}</span>`).join('')}</div></div>
      <div class="cal-body"></div></div>`;
    state.root = view.querySelector('.cal');
    bind(state.root);
    rerender = async () => { try { localStorage.setItem('conpost-cal-mode', state.mode); } catch {} updateActions(); await refresh(); };
    await load();
    draw();
  },
  actions(ta) {
    ta.innerHTML = `<div class="seg" id="calMode"><button data-m="month">${icon('grid')}Monat</button><button data-m="week">${icon('list')}Woche</button></div>
      <button class="icon-btn" id="calPrev" data-tip="Zurück">${icon('chevron-left')}</button>
      <button class="btn small" id="calToday">Heute</button>
      <button class="icon-btn" id="calNext" data-tip="Weiter">${icon('chevron-right')}</button>
      <button class="btn primary small" id="calNew">${icon('plus')}Beitrag</button>`;
    updateActions();
    ta.querySelector('#calMode').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; state.mode = b.dataset.m; rerender(); };
    const step = (dir) => {
      if (state.mode === 'week') state.anchor = addDays(state.anchor, 7 * dir);
      else { const a = new Date(state.anchor); state.anchor = new Date(a.getFullYear(), a.getMonth() + dir, 1).getTime(); }
      rerender();
    };
    ta.querySelector('#calPrev').onclick = () => step(-1);
    ta.querySelector('#calNext').onclick = () => step(1);
    ta.querySelector('#calToday').onclick = () => { state.anchor = Date.now(); rerender(); };
    ta.querySelector('#calNew').onclick = () => window.conpostCompose({});
  },
  onEvent(e) { if (e.type === 'post' || e.type === 'target') refresh(); },
  destroy() { state.root = null; },
};

function updateActions() {
  document.querySelectorAll('#calMode button').forEach((b) => b.classList.toggle('on', b.dataset.m === state.mode));
}
