// Warteschlange & feste Sendezeiten
import { icon, esc, api, toast, toastError, pf, avatar, modal, confirmDialog, WEEKDAYS, WEEKDAYS_SHORT, dateTime, relTime, empty, busy, $$ } from '../ui.js';
import { store, loadAccounts, loadState, activeAccounts, accountById } from '../store.js';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
let root = null;
let slots = [];
let queue = { posts: [], nextFree: [] };

const PRESETS = [
  { label: 'Werktags 9, 12, 18 Uhr', make: () => [1, 2, 3, 4, 5].flatMap((d) => ['09:00', '12:00', '18:00'].map((t) => ({ weekday: d, time: t }))) },
  { label: 'Jeden Tag 19 Uhr', make: () => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, time: '19:00' })) },
  { label: '3× pro Woche', make: () => [[1, '18:00'], [3, '18:00'], [5, '17:00']].map(([d, t]) => ({ weekday: d, time: t })) },
  { label: 'Wochenende 11 & 17 Uhr', make: () => [6, 0].flatMap((d) => ['11:00', '17:00'].map((t) => ({ weekday: d, time: t }))) },
];

async function saveSlots(msg = 'Sendezeiten gespeichert') {
  try {
    await api('/api/slots', { method: 'PUT', body: { slots } });
    toast(msg, 'ok', 2200);
    await loadAll();
  } catch (e) { toastError(e); }
}

async function loadAll() {
  [slots, queue] = await Promise.all([api('/api/slots'), api('/api/queue')]);
  draw();
}

function slotChip(s, idx) {
  const accs = (s.accounts || []).map(accountById).filter(Boolean);
  return `<span class="slot-chip reveal ${accs.length ? 'limited' : ''}" style="--i:${idx}" data-idx="${slots.indexOf(s)}">
    ${icon('clock')}<b>${esc(s.time)}</b>
    ${accs.length ? `<span class="sc-pfs">${accs.slice(0, 3).map((a) => pf(a.platform, 's', false)).join('')}</span>` : ''}
    <button class="sc-btn" data-slot-acc="${slots.indexOf(s)}" data-tip="${accs.length ? 'Nur für: ' + esc(accs.map((a) => a.name).join(', ')) : 'Für alle Kanäle – klicken zum Einschränken'}">${icon('users')}</button>
    <button class="sc-btn" data-slot-del="${slots.indexOf(s)}" data-tip="Entfernen">${icon('x')}</button></span>`;
}

function drawWeek() {
  const total = slots.length;
  return `<div class="card week-plan">
    <div class="card-head"><h3>${icon('calendar-check')}Wochenplan</h3><span class="sub">${total} Sendezeiten pro Woche</span>
      <div class="right"><button class="btn small" id="presetBtn">${icon('wand')}Vorlage</button>${total ? `<button class="btn small ghost danger" id="clearSlots">${icon('trash')}Alle löschen</button>` : ''}</div></div>
    <div class="wp-grid">${ORDER.map((d, di) => {
      const list = slots.filter((s) => s.weekday === d).sort((a, b) => a.time.localeCompare(b.time));
      const isToday = new Date().getDay() === d;
      return `<div class="wp-day reveal ${isToday ? 'today' : ''}" style="--i:${di}">
        <div class="wp-head"><b>${WEEKDAYS[d]}</b><span class="muted small-t">${list.length || ''}</span></div>
        <div class="wp-slots">${list.map((s, i) => slotChip(s, i)).join('') || '<span class="muted small-t wp-empty">keine Zeit</span>'}</div>
        <div class="wp-add"><input type="time" class="input" data-day="${d}" value="18:00"><button class="icon-btn small" data-add-day="${d}" data-tip="Zeit hinzufügen">${icon('plus')}</button></div>
      </div>`;
    }).join('')}</div></div>`;
}

function drawSettings() {
  const s = store.state?.settings || {};
  return `<div class="card q-settings">
    <div class="card-head"><h3>${icon('bot')}Automatik</h3></div>
    <label class="q-toggle"><span class="switch"><input type="checkbox" id="qEnabled" ${s.queueEnabled !== false ? 'checked' : ''}><span></span></span>
      <span><b>Warteschlange aktiv</b><span class="muted small-t">Beiträge in der Warteschlange werden zur Sendezeit automatisch gepostet.</span></span></label>
    <label class="q-toggle"><span class="switch"><input type="checkbox" id="qRecycle" ${s.recycleEvergreen ? 'checked' : ''}><span></span></span>
      <span><b>Immergrüne Inhalte automatisch erneut einplanen</b><span class="muted small-t">Läuft die Warteschlange leer, plant Conpost als „immergrün“ markierte Inhalte frühestens nach 14 Tagen erneut ein.</span></span></label>
    <hr class="sep">
    <div class="label" style="margin-bottom:8px">Nächste freie Sendezeiten</div>
    <div class="next-free">${queue.nextFree.length ? queue.nextFree.slice(0, 6).map((t, i) => `<span class="nf-chip reveal" style="--i:${i}">${icon('clock')}${esc(dateTime(t))}</span>`).join('') : '<span class="muted small-t">Lege oben Sendezeiten an.</span>'}</div>
    <button class="btn cool wide mt" id="fillLib">${icon('images')}Aus Mediathek auffüllen</button>
  </div>`;
}

function drawQueue() {
  const posts = queue.posts;
  if (!posts.length) {
    return `<div class="card">${empty('queue', 'Die Warteschlange ist leer', 'Erstelle einen Beitrag und wähle „In die Warteschlange“ – oder fülle sie mit Inhalten aus der Mediathek. Conpost verteilt sie automatisch auf deine Sendezeiten.',
      `<div class="row" style="justify-content:center"><button class="btn primary" data-new>${icon('plus')}Beitrag erstellen</button><button class="btn" data-lib>${icon('images')}Mediathek öffnen</button></div>`)}</div>`;
  }
  return `<div class="card">
    <div class="card-head"><h3>${icon('queue')}Warteschlange</h3><span class="sub">${posts.length} Beiträge · Reihenfolge per Ziehen ändern</span>
      <div class="right"><button class="btn small" id="reflow" data-tip="Lücken schließen und Beiträge auf die nächsten freien Zeiten verteilen">${icon('refresh')}Neu verteilen</button></div></div>
    <div class="q-list">${posts.map((p, i) => {
      const thumb = (p.previewItems || p.mediaItems)?.[0]?.thumbUrl;
      return `<div class="q-item reveal" style="--i:${i}" draggable="true" data-id="${p.id}">
        <span class="q-grip">${icon('grip')}</span>
        <span class="q-num">${i + 1}</span>
        <div class="thumb">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : icon((p.previewItems || p.mediaItems)?.length ? 'film' : 'text')}</div>
        <div class="grow" style="min-width:0">
          <div class="ellipsis"><b>${esc(p.title || p.caption || 'Ohne Titel')}</b></div>
          <div class="row small-t muted" style="gap:8px;margin-top:3px">${icon('clock')}<span>${esc(dateTime(p.scheduled_at))}</span><span>·</span><span>${esc(relTime(p.scheduled_at))}</span></div>
        </div>
        <div class="q-pfs">${(p.targets || []).map((t) => avatar({ name: t.account_name, avatar: t.avatar, platform: t.platform }, 's')).join('')}</div>
        <div class="row" style="gap:4px">
          <button class="icon-btn small plain" data-edit="${p.id}" data-tip="Bearbeiten">${icon('edit')}</button>
          <button class="icon-btn small plain" data-now="${p.id}" data-tip="Jetzt posten">${icon('send')}</button>
          <button class="icon-btn small plain" data-del="${p.id}" data-tip="Aus der Warteschlange entfernen">${icon('trash')}</button>
        </div></div>`;
    }).join('')}</div></div>`;
}

function draw() {
  if (!root) return;
  root.innerHTML = `<div class="q-top">${drawWeek()}${drawSettings()}</div><div class="mt">${drawQueue()}</div>`;
}

function chooseAccounts(idx) {
  const s = slots[idx];
  const accs = activeAccounts();
  if (!accs.length) return toast('Noch keine Kanäle verbunden.', 'warn');
  const sel = new Set(s.accounts || []);
  modal({
    title: `${WEEKDAYS[s.weekday]}, ${s.time} Uhr`,
    sub: 'Für welche Kanäle gilt diese Sendezeit? Nichts ausgewählt = alle Kanäle.',
    body: `<div class="col">${accs.map((a) => `<label class="check acc-pick">${'<input type="checkbox" value="' + a.id + '"' + (sel.has(a.id) ? ' checked' : '') + '>'}${avatar(a, 's')}<span class="grow">${esc(a.name)} <span class="muted">${esc(a.platformName || '')}</span></span></label>`).join('')}</div>`,
    foot: `<button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>Übernehmen</button>`,
    onOpen: (m) => m.el.querySelector('[data-ok]').addEventListener('click', () => {
      s.accounts = $$('input:checked', m.el).map((i) => Number(i.value));
      m.close();
      saveSlots();
    }),
  });
}

function choosePreset() {
  modal({
    title: 'Vorlage für Sendezeiten',
    sub: 'Die Vorlage ersetzt deine bisherigen Sendezeiten.',
    body: `<div class="col">${PRESETS.map((p, i) => `<button class="preset-btn" data-p="${i}">${icon('clock')}<span class="grow"><b>${esc(p.label)}</b><span class="muted small-t">${p.make().length} Zeiten pro Woche</span></span>${icon('chevron-right')}</button>`).join('')}</div>`,
    onOpen: (m) => m.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-p]');
      if (!b) return;
      slots = PRESETS[Number(b.dataset.p)].make().map((x) => ({ ...x, accounts: [], active: true }));
      m.close();
      saveSlots('Vorlage übernommen');
    }),
  });
}

function bind() {
  root.addEventListener('click', async (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest('[data-add-day]'))) {
      const d = Number(b.dataset.addDay);
      const v = root.querySelector(`input[data-day="${d}"]`).value;
      if (!v) return;
      if (slots.some((s) => s.weekday === d && s.time === v)) return toast('Diese Zeit gibt es schon.', 'warn');
      slots.push({ weekday: d, time: v, accounts: [], active: true });
      return saveSlots();
    }
    if ((b = t.closest('[data-slot-del]'))) { slots.splice(Number(b.dataset.slotDel), 1); return saveSlots('Sendezeit entfernt'); }
    if ((b = t.closest('[data-slot-acc]'))) return chooseAccounts(Number(b.dataset.slotAcc));
    if (t.closest('#presetBtn')) return choosePreset();
    if (t.closest('#clearSlots')) { if (await confirmDialog('Alle Sendezeiten löschen? Beiträge in der Warteschlange behalten ihre Zeit nicht mehr.', { danger: true, ok: 'Löschen' })) { slots = []; saveSlots('Sendezeiten gelöscht'); } return; }
    if (t.closest('#fillLib') || t.closest('[data-lib]')) return window.conpostGo('library');
    if (t.closest('[data-new]')) return window.conpostCompose({});
    if ((b = t.closest('#reflow'))) { busy(b); try { await api('/api/queue/reflow', { method: 'POST' }); toast('Neu verteilt', 'ok'); await loadAll(); } catch (err) { toastError(err); busy(b, false); } return; }
    if ((b = t.closest('[data-edit]'))) return window.conpostCompose({ id: Number(b.dataset.edit) });
    if ((b = t.closest('[data-now]'))) {
      if (!(await confirmDialog('Diesen Beitrag jetzt sofort veröffentlichen?', { ok: 'Jetzt posten' }))) return;
      try { await api(`/api/posts/${b.dataset.now}/publish`, { method: 'POST' }); toast('Wird veröffentlicht …', 'info'); await loadAll(); } catch (err) { toastError(err); }
      return;
    }
    if ((b = t.closest('[data-del]'))) {
      if (!(await confirmDialog('Beitrag aus der Warteschlange entfernen und löschen?', { danger: true, ok: 'Löschen' }))) return;
      try { await api(`/api/posts/${b.dataset.del}`, { method: 'DELETE' }); toast('Entfernt', 'ok'); await loadAll(); } catch (err) { toastError(err); }
    }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input[data-day]')) root.querySelector(`[data-add-day="${e.target.dataset.day}"]`)?.click();
  });
  root.addEventListener('change', async (e) => {
    if (e.target.id === 'qEnabled' || e.target.id === 'qRecycle') {
      const key = e.target.id === 'qEnabled' ? 'queueEnabled' : 'recycleEvergreen';
      try {
        const r = await api('/api/settings', { method: 'PUT', body: { [key]: e.target.checked } });
        store.state.settings = r.settings;
        toast('Gespeichert', 'ok', 1800);
      } catch (err) { toastError(err); }
    }
  });
  // Reihenfolge ziehen
  let drag = null;
  root.addEventListener('dragstart', (e) => {
    const it = e.target.closest('.q-item');
    if (!it) return;
    drag = it;
    it.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', it.dataset.id);
  });
  root.addEventListener('dragover', (e) => {
    if (!drag) return;
    const over = e.target.closest('.q-item');
    if (!over || over === drag) return;
    e.preventDefault();
    const r = over.getBoundingClientRect();
    over.parentNode.insertBefore(drag, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
  });
  root.addEventListener('dragend', async () => {
    if (!drag) return;
    drag.classList.remove('dragging');
    drag = null;
    const ids = $$('.q-item', root).map((x) => Number(x.dataset.id));
    if (ids.join() === queue.posts.map((p) => p.id).join()) return;
    try { await api('/api/queue/move', { method: 'POST', body: { ids } }); toast('Reihenfolge geändert', 'ok', 1800); await loadAll(); } catch (err) { toastError(err); }
  });
}

export default {
  title: 'Warteschlange',
  sub: 'Feste Sendezeiten – Conpost postet automatisch',
  async render(view) {
    root = el();
    view.innerHTML = '';
    view.append(root);
    await Promise.all([loadAccounts(), store.state ? null : loadState()]);
    bind();
    await loadAll();
  },
  actions(ta) {
    ta.innerHTML = `<button class="btn small" id="qLib">${icon('images')}Aus Mediathek auffüllen</button><button class="btn primary small" id="qNew">${icon('plus')}Beitrag</button>`;
    ta.querySelector('#qLib').onclick = () => window.conpostGo('library');
    ta.querySelector('#qNew').onclick = () => window.conpostCompose({});
  },
  onEvent(e) { if (e.type === 'post' || e.type === 'target') api('/api/queue').then((q) => { queue = q; draw(); }).catch(() => {}); },
  destroy() { root = null; },
};

function el() { const d = document.createElement('div'); d.className = 'queue-view'; return d; }
