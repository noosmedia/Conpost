// Mediathek: Bilder & Videos, Import, Automatisch einplanen
import {
  icon, esc, api, toast, toastError, modal, uploadFile, pf, avatar, debounce, busy, empty, confirmDialog,
  bytes, duration, dateOnly, PF_NAMES,
} from '../ui.js';
import { store, loadAccounts, activeAccounts, platform } from '../store.js';

let root = null;
const st = { q: '', type: '', tag: '', sort: 'new', favorite: false, unused: false, items: [], sel: new Set(), tags: [] };

async function load() {
  const p = new URLSearchParams();
  if (st.q) p.set('q', st.q);
  if (st.type) p.set('type', st.type);
  if (st.tag) p.set('tag', st.tag);
  if (st.sort) p.set('sort', st.sort);
  if (st.favorite) p.set('favorite', 1);
  if (st.unused) p.set('unused', 1);
  [st.items, st.tags] = await Promise.all([api('/api/media?' + p), api('/api/media-tags')]);
  for (const id of [...st.sel]) if (!st.items.some((m) => m.id === id)) st.sel.delete(id);
}

function tile(m, i) {
  return `<div class="media-tile reveal ${st.sel.has(m.id) ? 'sel' : ''}" style="--i:${Math.min(i, 24)}" data-id="${m.id}">
    ${m.thumbUrl ? `<img src="${esc(m.thumbUrl)}" alt="" loading="lazy">` : `<div class="thumb" style="width:100%;height:100%">${icon('film')}</div>`}
    <span class="mt-type">${icon(m.type === 'video' ? 'video' : 'image')}${m.type === 'video' ? esc(duration(m.duration)) : ''}</span>
    <span class="mt-check" data-check>${icon('check')}</span>
    <div class="mt-info"><div class="ellipsis"><b>${esc(m.title || m.original_name)}</b></div>
      <div class="row small-t" style="gap:6px;opacity:.85">${m.favorite ? icon('star-fill') : ''}${m.evergreen ? `<span data-tip="Immergrün">${icon('recycle')}</span>` : ''}
      <span>${m.used_count ? `${m.used_count}× genutzt` : 'unbenutzt'}</span>${m.width ? `<span style="margin-left:auto">${m.width}×${m.height}</span>` : ''}</div></div>
  </div>`;
}

function renderGrid() {
  const g = root.querySelector('.lib-grid');
  if (!st.items.length) {
    g.innerHTML = empty('images', st.q || st.type || st.tag || st.favorite || st.unused ? 'Nichts gefunden' : 'Deine Mediathek ist noch leer',
      st.q || st.type || st.tag ? 'Passe die Filter an.' : 'Ziehe Bilder und Videos einfach in dieses Fenster, lade sie hoch oder importiere einen ganzen Ordner.',
      `<div class="row" style="justify-content:center"><button class="btn primary lib-up2">${icon('upload')}<span>Dateien hochladen</span></button><button class="btn lib-folder2">${icon('folder-open')}<span>Ordner importieren</span></button></div>`);
    g.querySelector('.lib-up2')?.addEventListener('click', pickFiles);
    g.querySelector('.lib-folder2')?.addEventListener('click', folderDialog);
    g.classList.remove('media-grid');
  } else {
    g.classList.add('media-grid');
    g.innerHTML = st.items.map(tile).join('');
  }
  renderSelBar();
  root.querySelector('.lib-count').textContent = `${st.items.length} ${st.items.length === 1 ? 'Datei' : 'Dateien'}`;
}

function renderTags() {
  root.querySelector('.lib-tags').innerHTML = st.tags.length
    ? `<button class="chip small ${!st.tag ? 'on' : ''}" data-tag="">Alle Schlagwörter</button>` + st.tags.slice(0, 30).map((t) => `<button class="chip small ${st.tag === t.tag ? 'on' : ''}" data-tag="${esc(t.tag)}">${icon('tag')}${esc(t.tag)} <span class="muted">${t.n}</span></button>`).join('')
    : '';
}

function renderSelBar() {
  const bar = root.querySelector('.lib-selbar');
  const n = st.sel.size;
  bar.classList.toggle('on', n > 0);
  bar.innerHTML = n ? `<b>${n} ausgewählt</b>
    <button class="btn small primary" data-sa="compose">${icon('edit')}<span>Beitrag erstellen</span></button>
    <button class="btn small cool" data-sa="queue">${icon('queue')}<span>Automatisch einplanen</span></button>
    <button class="btn small" data-sa="all">${icon('check')}<span>Alle</span></button>
    <button class="btn small ghost" data-sa="none">Auswahl aufheben</button>
    <button class="btn small danger" data-sa="delete" style="margin-left:auto">${icon('trash')}<span>Löschen</span></button>` : '';
}

async function refresh() { await load(); renderTags(); renderGrid(); }

// ---------------------------------------------------------------- Hochladen
function pickFiles() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true; inp.accept = 'image/*,video/*';
  inp.onchange = () => uploadMany([...inp.files]);
  inp.click();
}
async function uploadMany(files) {
  if (!files.length) return;
  const box = root.querySelector('.lib-uploads');
  let ok = 0;
  for (const f of files) {
    const row = document.createElement('div');
    row.className = 'lib-up-row reveal';
    row.innerHTML = `${icon(f.type.startsWith('video') ? 'video' : 'image')}<span class="ellipsis" style="width:220px">${esc(f.name)}</span><div class="progress grow"><span style="width:0"></span></div><span class="muted small-t lib-up-p">0 %</span>`;
    box.append(row);
    try {
      await uploadFile(f, (p) => { row.querySelector('.progress span').style.width = Math.round(p * 100) + '%'; row.querySelector('.lib-up-p').textContent = Math.round(p * 100) + ' %'; });
      ok++;
      row.querySelector('.lib-up-p').textContent = 'fertig';
      setTimeout(() => row.remove(), 900);
    } catch (e) { row.remove(); toastError(e); }
  }
  if (ok) { toast(`${ok} ${ok === 1 ? 'Datei' : 'Dateien'} importiert`, 'ok'); refresh(); }
}

// ---------------------------------------------------------------- Ordner importieren
function folderDialog() {
  let cur = null;
  const m = modal({
    title: 'Ordner importieren', size: 'wide',
    sub: 'Wähle den Ordner, aus dem Conpost Bilder und Videos übernehmen soll. Liegt neben einer Datei eine gleichnamige .txt-Datei, wird ihr Inhalt als Beschreibung übernommen.',
    body: '<div class="fd"></div>',
    foot: `<label class="check left"><input type="checkbox" class="fd-rec" checked> Unterordner einbeziehen</label><button class="btn" data-close>Abbrechen</button><button class="btn primary fd-ok">${icon('import')}<span>Diesen Ordner importieren</span></button>`,
  });
  const box = m.body.querySelector('.fd');
  async function open(path) {
    try { cur = await api('/api/fs' + (path ? '?path=' + encodeURIComponent(path) : '')); } catch (e) { return toastError(e); }
    box.innerHTML = `<div class="pill-tabs mb">${cur.places.map((p) => `<button class="chip" data-p="${esc(p.path)}">${icon(p.net ? 'globe' : 'folder')}${esc(p.name)}</button>`).join('')}</div>
      <div class="code mb">${esc(cur.path)}</div>
      <div class="fd-list">${cur.parent ? `<button class="fd-row" data-p="${esc(cur.parent)}">${icon('arrow-left')}<span>Übergeordneter Ordner</span></button>` : ''}
      ${cur.dirs.map((d) => `<button class="fd-row" data-p="${esc(cur.path.replace(/\/$/, '') + '/' + d)}">${icon('folder')}<span>${esc(d)}</span></button>`).join('') || '<div class="muted small-t" style="padding:12px">Keine Unterordner</div>'}</div>
      <div class="muted small-t mt">${cur.files} Bilder/Videos direkt in diesem Ordner</div>`;
  }
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) open(b.dataset.p); });
  m.el.querySelector('.fd-ok').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true, 'Importiere …');
    try {
      const r = await api('/api/media/import-folder', { method: 'POST', body: { path: cur.path, recursive: m.el.querySelector('.fd-rec').checked } });
      toast(`${r.imported} importiert${r.skipped ? `, ${r.skipped} schon vorhanden` : ''}${r.failed ? `, ${r.failed} fehlgeschlagen` : ''}`, r.imported ? 'ok' : 'info', 6000);
      m.close();
      refresh();
    } catch (err) { toastError(err); busy(btn, false); }
  });
  open('');
}

// ---------------------------------------------------------------- Inhaltsplan importieren
const TEMPLATE = 'datum;titel;text;hashtags;medien;plattformen;format;link\n' +
  '24.12.2026 18:00;Weihnachtsgruß;Frohe Weihnachten an alle!;#weihnachten #danke;weihnachten.jpg;instagram facebook;post;\n' +
  '27.12.2026 12:00;Jahresrückblick;Das war unser Jahr in 30 Sekunden;#rückblick;rueckblick.mp4;instagram tiktok youtube;;https://beispiel.de\n';

function planDialog() {
  const m = modal({
    title: 'Inhaltsplan importieren', size: 'wide',
    sub: 'Füge eine Tabelle (CSV, getrennt mit ; oder ,) oder JSON ein. Jede Zeile wird ein Beitrag – mit Datum geplant, sonst in die Warteschlange.',
    body: `<div class="grid g2" style="align-items:start">
      <div class="col">
        <textarea class="textarea plan-text" rows="12" placeholder="datum;titel;text;hashtags;medien;plattformen;format;link"></textarea>
        <div class="row"><button class="btn small plan-file">${icon('file')}<span>Datei wählen</span></button><button class="btn small ghost plan-tpl">${icon('download')}<span>Vorlage herunterladen</span></button></div>
        <div class="plan-result"></div>
      </div>
      <div class="card flat pad-s small-t">
        <b>Spalten</b>
        <table class="table plan-cols"><tbody>
          <tr><td><code>datum</code></td><td>z. B. <i>24.12.2026 18:00</i> oder <i>2026-12-24 18:00</i>. Leer = Warteschlange</td></tr>
          <tr><td><code>titel</code></td><td>Titel (YouTube, Pinterest, Übersicht)</td></tr>
          <tr><td><code>text</code></td><td>Beitragstext</td></tr>
          <tr><td><code>hashtags</code></td><td>z. B. <i>#reisen #sommer</i></td></tr>
          <tr><td><code>medien</code></td><td>Dateiname aus der Mediathek (mehrere mit |)</td></tr>
          <tr><td><code>plattformen</code></td><td>z. B. <i>instagram tiktok youtube</i>. Leer = alle aktiven Kanäle</td></tr>
          <tr><td><code>format</code></td><td>post, reel, story, short, video, pin, text – leer = automatisch</td></tr>
          <tr><td><code>link</code></td><td>Link zum Beitrag</td></tr>
        </tbody></table>
        <p class="muted" style="margin:8px 0 0">Tipp: Erst die Dateien in die Mediathek importieren, dann den Plan.</p>
      </div></div>`,
    foot: `<button class="btn" data-close>Schließen</button><button class="btn primary plan-ok">${icon('import')}<span>Importieren</span></button>`,
  });
  const ta = m.body.querySelector('.plan-text');
  m.body.querySelector('.plan-file').addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.csv,.json,.txt,text/csv,application/json';
    inp.onchange = async () => { if (inp.files[0]) ta.value = await inp.files[0].text(); };
    inp.click();
  });
  m.body.querySelector('.plan-tpl').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + TEMPLATE], { type: 'text/csv;charset=utf-8' }));
    a.download = 'conpost-inhaltsplan-vorlage.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  m.el.querySelector('.plan-ok').addEventListener('click', async (e) => {
    if (!ta.value.trim()) return toast('Bitte zuerst einen Plan einfügen.', 'warn');
    const btn = e.currentTarget;
    busy(btn, true, 'Importiere …');
    try {
      const r = await api('/api/import/plan', { method: 'POST', body: { text: ta.value } });
      m.body.querySelector('.plan-result').innerHTML = `<div class="notice ${r.errors.length ? 'warn' : 'ok'}">${icon(r.errors.length ? 'alert' : 'check-circle')}<div><b>${r.created} Beiträge angelegt.</b>
        ${r.errors.length ? `<ul style="margin:6px 0 0;padding-left:18px">${r.errors.slice(0, 20).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div></div>`;
      if (r.created) { toast(`${r.created} Beiträge aus dem Plan angelegt`, 'ok'); window.conpostRefresh?.(); }
    } catch (err) { toastError(err); }
    busy(btn, false);
  });
}

// ---------------------------------------------------------------- Automatisch einplanen
async function autoQueueDialog(ids) {
  await loadAccounts();
  const accs = activeAccounts();
  if (!accs.length) return toast('Bitte zuerst unter „Kanäle“ Konten verbinden.', 'warn');
  const items = st.items.filter((x) => ids.includes(x.id));
  const sel = new Set(accs.map((a) => a.id));
  const pin = accs.find((a) => a.platform === 'pinterest');
  const m = modal({
    title: 'Automatisch einplanen', size: 'wide',
    sub: `${items.length} ${items.length === 1 ? 'Inhalt wird' : 'Inhalte werden'} nacheinander auf die freien Sendezeiten der Warteschlange verteilt – je Inhalt ein Beitrag.`,
    body: `<div class="label mb">Kanäle</div><div class="pill-tabs aq-acc">${accs.map((a) => `<button class="chip on" data-acc="${a.id}">${pf(a.platform, 's', false)}${esc(a.name || a.handle)}</button>`).join('')}</div>
      <div class="field mt"><label>Text (wenn ein Inhalt keine eigene Beschreibung hat)</label><textarea class="textarea aq-cap" rows="3" placeholder="Optional"></textarea></div>
      <div class="field mt"><label>Hashtags</label><input class="input aq-tags" value="${esc(store.state?.settings?.defaultHashtags || '')}" placeholder="#thema"></div>
      ${pin ? `<div class="field mt"><label>Pinterest-Pinnwand</label><select class="select aq-board"><option value="">Pinnwände laden …</option></select></div>` : ''}
      <p class="muted small-t mt">Unpassende Kombinationen (z. B. Bilder auf YouTube) werden automatisch ausgelassen. Sendezeiten legst du unter „Warteschlange“ fest.</p>`,
    foot: `<button class="btn" data-close>Abbrechen</button><button class="btn primary aq-ok">${icon('queue')}<span>Einplanen</span></button>`,
  });
  if (pin) {
    api(`/api/accounts/${pin.id}/boards`).then((b) => {
      m.body.querySelector('.aq-board').innerHTML = `<option value="">Pinnwand wählen</option>` + b.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
    }).catch(() => { m.body.querySelector('.aq-board').innerHTML = '<option value="">Keine Pinnwände gefunden</option>'; });
  }
  m.body.querySelector('.aq-acc').addEventListener('click', (e) => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const id = Number(b.dataset.acc);
    sel.has(id) ? sel.delete(id) : sel.add(id);
    b.classList.toggle('on');
  });
  m.el.querySelector('.aq-ok').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    busy(btn, true, 'Plane ein …');
    try {
      const r = await api('/api/queue/fill', { method: 'POST', body: { media: ids, accounts: [...sel], caption: m.body.querySelector('.aq-cap').value, hashtags: m.body.querySelector('.aq-tags').value, board_id: m.body.querySelector('.aq-board')?.value || '' } });
      toast(`${r.created} Beiträge in die Warteschlange gestellt`, 'ok');
      m.close();
      st.sel.clear();
      renderGrid();
      window.conpostRefresh?.();
    } catch (err) { toastError(err); busy(btn, false); }
  });
}

// ---------------------------------------------------------------- Detail
function detail(m) {
  let tags = [...m.tags];
  const d = modal({
    title: m.title || m.original_name, size: 'xwide',
    body: `<div class="lib-detail">
      <div class="lib-prev">${m.type === 'video' ? `<video src="${esc(m.url)}" poster="${esc(m.thumbUrl || '')}" controls playsinline></video>` : `<img src="${esc(m.url)}" alt="">`}</div>
      <div class="col" style="gap:14px">
        <div class="field"><label>Titel</label><input class="input ld-title" value="${esc(m.title || '')}"></div>
        <div class="field"><label>Beschreibung / Beitragstext</label><textarea class="textarea ld-cap" rows="5">${esc(m.caption || '')}</textarea></div>
        <div class="field"><label>Schlagwörter</label><div class="row wrap ld-tags"></div><input class="input ld-tag-in" placeholder="Schlagwort eingeben und Enter drücken"></div>
        <label class="row"><span class="switch"><input type="checkbox" class="ld-fav" ${m.favorite ? 'checked' : ''}><span></span></span>${icon('star')} Favorit</label>
        <label class="row"><span class="switch"><input type="checkbox" class="ld-ever" ${m.evergreen ? 'checked' : ''}><span></span></span>${icon('recycle')} Immergrün – darf automatisch wiederverwendet werden</label>
        <div class="lib-meta">
          <div><span>Typ</span><b>${m.type === 'video' ? 'Video' : 'Bild'}</b></div>
          <div><span>Maße</span><b>${m.width ? `${m.width} × ${m.height}` : '–'}</b></div>
          ${m.type === 'video' ? `<div><span>Dauer</span><b>${duration(m.duration) || '–'}</b></div>` : ''}
          <div><span>Größe</span><b>${bytes(m.size)}</b></div>
          <div><span>Genutzt</span><b>${m.used_count}×</b></div>
          <div><span>Importiert</span><b>${dateOnly(m.created_at)}</b></div>
          <div style="grid-column:1/-1"><span>Datei</span><b class="ellipsis">${esc(m.original_name)}</b></div>
        </div>
      </div></div>`,
    foot: `<button class="btn danger left ld-del">${icon('trash')}<span>Löschen</span></button><button class="btn ld-compose">${icon('edit')}<span>Beitrag erstellen</span></button><button class="btn" data-close>Schließen</button><button class="btn primary ld-save">${icon('save')}<span>Speichern</span></button>`,
  });
  const drawTags = () => {
    d.body.querySelector('.ld-tags').innerHTML = tags.map((t, i) => `<span class="tag">${esc(t)}<button class="icon-btn small plain" style="width:18px;height:18px" data-rt="${i}">${icon('x')}</button></span>`).join('');
  };
  drawTags();
  d.body.querySelector('.ld-tags').addEventListener('click', (e) => { const b = e.target.closest('[data-rt]'); if (b) { tags.splice(Number(b.dataset.rt), 1); drawTags(); } });
  const tin = d.body.querySelector('.ld-tag-in');
  tin.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const v = tin.value.trim().replace(/^#/, '');
      if (v && !tags.includes(v)) tags.push(v);
      tin.value = '';
      drawTags();
    }
  });
  d.el.querySelector('.ld-save').addEventListener('click', async () => {
    const v = tin.value.trim().replace(/^#/, '');
    if (v && !tags.includes(v)) tags.push(v);
    try {
      await api(`/api/media/${m.id}`, { method: 'PATCH', body: { title: d.body.querySelector('.ld-title').value, caption: d.body.querySelector('.ld-cap').value, tags, favorite: d.body.querySelector('.ld-fav').checked, evergreen: d.body.querySelector('.ld-ever').checked } });
      toast('Gespeichert', 'ok');
      d.close();
      refresh();
    } catch (e) { toastError(e); }
  });
  d.el.querySelector('.ld-del').addEventListener('click', async () => {
    if (!(await confirmDialog(`„${m.title || m.original_name}“ endgültig aus der Mediathek löschen?`, { ok: 'Löschen', danger: true }))) return;
    try { await api(`/api/media/${m.id}`, { method: 'DELETE' }); toast('Gelöscht', 'ok'); d.close(); refresh(); } catch (e) { toastError(e); }
  });
  d.el.querySelector('.ld-compose').addEventListener('click', () => { d.close(); window.conpostCompose({ media: [m.id] }); });
}

// ---------------------------------------------------------------- Ansicht
export default {
  title: 'Mediathek',
  sub: 'Deine Bilder und Videos – importieren, ordnen und einplanen',
  async render(v) {
    root = v;
    v.innerHTML = `<div class="lib">
      <div class="card pad-s lib-bar">
        <div class="input-icon grow" style="min-width:200px">${icon('search')}<input class="input lib-q" placeholder="Titel, Text oder Schlagwort suchen …" value="${esc(st.q)}"></div>
        <div class="seg lib-type"><button data-t="" class="${!st.type ? 'on' : ''}">Alle</button><button data-t="image" class="${st.type === 'image' ? 'on' : ''}">${icon('image')}Bilder</button><button data-t="video" class="${st.type === 'video' ? 'on' : ''}">${icon('video')}Videos</button></div>
        <button class="chip lib-fav ${st.favorite ? 'on' : ''}">${icon('star')}Favoriten</button>
        <button class="chip lib-unused ${st.unused ? 'on' : ''}">${icon('sparkles')}Unbenutzt</button>
        <select class="select lib-sort" style="width:auto">
          ${[['new', 'Neueste zuerst'], ['old', 'Älteste zuerst'], ['name', 'Name'], ['used', 'Am meisten genutzt'], ['size', 'Größte zuerst']].map(([k, l]) => `<option value="${k}" ${st.sort === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <span class="muted small-t lib-count"></span>
      </div>
      <div class="pill-tabs lib-tags mt"></div>
      <div class="lib-uploads"></div>
      <div class="lib-selbar"></div>
      <div class="lib-grid mt"></div>
    </div>`;
    await refresh();

    v.querySelector('.lib-q').addEventListener('input', debounce((e) => { st.q = e.target.value.trim(); refresh(); }, 250));
    v.querySelector('.lib-type').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      v.querySelectorAll('.lib-type button').forEach((x) => x.classList.toggle('on', x === b));
      st.type = b.dataset.t; refresh();
    });
    v.querySelector('.lib-fav').addEventListener('click', (e) => { st.favorite = !st.favorite; e.currentTarget.classList.toggle('on', st.favorite); refresh(); });
    v.querySelector('.lib-unused').addEventListener('click', (e) => { st.unused = !st.unused; e.currentTarget.classList.toggle('on', st.unused); refresh(); });
    v.querySelector('.lib-sort').addEventListener('change', (e) => { st.sort = e.target.value; refresh(); });
    v.querySelector('.lib-tags').addEventListener('click', (e) => { const b = e.target.closest('[data-tag]'); if (b) { st.tag = b.dataset.tag; refresh(); } });
    v.querySelector('.lib-grid').addEventListener('click', (e) => {
      const t = e.target.closest('.media-tile'); if (!t) return;
      const id = Number(t.dataset.id);
      if (e.target.closest('[data-check]') || e.ctrlKey || e.metaKey || st.sel.size) {
        st.sel.has(id) ? st.sel.delete(id) : st.sel.add(id);
        t.classList.toggle('sel', st.sel.has(id));
        renderSelBar();
        return;
      }
      const m = st.items.find((x) => x.id === id);
      if (m) detail(m);
    });
    v.querySelector('.lib-selbar').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-sa]'); if (!b) return;
      const ids = [...st.sel];
      const a = b.dataset.sa;
      if (a === 'none') { st.sel.clear(); renderGrid(); }
      else if (a === 'all') { st.items.forEach((x) => st.sel.add(x.id)); renderGrid(); }
      else if (a === 'compose') window.conpostCompose({ media: ids });
      else if (a === 'queue') autoQueueDialog(ids);
      else if (a === 'delete') {
        if (!(await confirmDialog(`${ids.length} ${ids.length === 1 ? 'Datei' : 'Dateien'} endgültig löschen?`, { ok: 'Löschen', danger: true }))) return;
        for (const id of ids) await api(`/api/media/${id}`, { method: 'DELETE' }).catch(toastError);
        st.sel.clear();
        toast('Gelöscht', 'ok');
        refresh();
      }
    });
  },
  actions(ta) {
    ta.innerHTML = `<button class="btn" data-x="plan">${icon('table')}<span>Inhaltsplan importieren</span></button>
      <button class="btn" data-x="folder">${icon('folder-open')}<span>Ordner importieren</span></button>
      <button class="btn primary" data-x="upload">${icon('upload')}<span>Hochladen</span></button>`;
    ta.querySelector('[data-x="plan"]').onclick = planDialog;
    ta.querySelector('[data-x="folder"]').onclick = folderDialog;
    ta.querySelector('[data-x="upload"]').onclick = pickFiles;
  },
  destroy() { root = null; },
};
