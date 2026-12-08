// Beiträge: alle Beiträge mit Status je Kanal
import {
  icon, esc, api, toast, toastError, menu, modal, pf, status, debounce, empty, confirmDialog, compact,
  dateTime, relTime, PF_NAMES, STATUS_LABEL, richText,
} from '../ui.js';
import { store } from '../store.js';

let root = null;
const st = { tab: '', q: '', platform: '', items: [] };
const TABS = [['', 'Alle', 'layers'], ['planned', 'Geplant', 'calendar'], ['draft', 'Entwürfe', 'edit'], ['published', 'Veröffentlicht', 'check-circle'], ['problems', 'Probleme', 'alert']];

async function load() {
  const p = new URLSearchParams();
  if (st.tab) p.set('status', st.tab);
  if (st.q) p.set('q', st.q);
  if (st.platform) p.set('platform', st.platform);
  st.items = await api('/api/posts?' + p);
}

function when(p) {
  if (p.status === 'published' || p.status === 'partial') return `<span data-tip="${esc(dateTime(p.published_at))}">${icon('check')} ${esc(relTime(p.published_at))}</span>`;
  if (p.scheduled_at && ['scheduled', 'queued', 'publishing'].includes(p.status)) return `<span data-tip="${esc(dateTime(p.scheduled_at))}">${icon('clock')} ${esc(dateTime(p.scheduled_at))}</span>`;
  return `<span class="muted">${icon('edit')} geändert ${esc(relTime(p.updated_at))}</span>`;
}

function targetChip(t) {
  const tip = `${t.account_name} (${PF_NAMES[t.platform] || t.platform}) · ${STATUS_LABEL[t.status] || t.status}${t.error ? ' – ' + t.error : ''}`;
  const inner = `${pf(t.platform, 's', false)}<span class="pt-dot ${t.status}"></span>`;
  return t.remote_url
    ? `<a class="pt-chip" href="${esc(t.remote_url)}" target="_blank" data-tip="${esc(tip)} · öffnen">${inner}</a>`
    : `<span class="pt-chip" data-tip="${esc(tip)}">${inner}</span>`;
}

function row(p, i) {
  const thumb = (p.previewItems || p.mediaItems)?.[0]?.thumbUrl;
  const pub = p.targets.filter((t) => t.status === 'published');
  const sum = (k) => pub.reduce((a, t) => a + (t[k] || 0), 0);
  const failed = p.targets.filter((t) => t.status === 'failed');
  return `<div class="post-row reveal" style="--i:${Math.min(i, 20)}" data-id="${p.id}">
    <div class="thumb post-thumb">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : icon((p.previewItems || p.mediaItems)?.length ? 'film' : 'text')}
      ${(p.previewItems || p.mediaItems)?.length > 1 ? `<span class="post-multi">${(p.previewItems || p.mediaItems).length}</span>` : ''}${(p.previewItems || p.mediaItems)?.[0]?.type === 'video' ? `<span class="post-play">${icon('play')}</span>` : ''}</div>
    <div class="post-main">
      <div class="row" style="gap:8px">${status(p.status)}${p.demo ? '<span class="tag">Beispiel</span>' : ''}${p.source && p.source !== 'manual' ? `<span class="tag">${{ import: 'Import', queue: 'Automatik', auto: 'Wiederholung' }[p.source] || p.source}</span>` : ''}<b class="ellipsis">${esc(p.title || (p.caption || '').split('\n')[0] || 'Ohne Titel')}</b></div>
      <div class="muted small-t clamp2 post-cap">${esc(p.caption || '') || '<i>Kein Text</i>'}</div>
      ${failed.length ? `<div class="post-err small-t">${icon('alert')}<span class="ellipsis">${esc(failed[0].account_name)}: ${esc(failed[0].error || 'Fehler')}</span>${failed.length > 1 ? ` <span class="muted">+${failed.length - 1}</span>` : ''}</div>` : ''}
    </div>
    <div class="post-targets">${p.targets.map(targetChip).join('') || '<span class="muted small-t">Keine Kanäle</span>'}</div>
    <div class="post-when small-t">${when(p)}</div>
    <div class="post-stats small-t">${pub.length ? `<span data-tip="Aufrufe">${icon('eye')}${compact(sum('views'))}</span><span data-tip="Gefällt mir">${icon('heart')}${compact(sum('likes'))}</span><span data-tip="Kommentare">${icon('message')}${compact(sum('comments'))}</span>` : ''}</div>
    <div class="post-act"><button class="icon-btn small plain" data-more="${p.id}" data-tip="Aktionen">${icon('more')}</button></div>
  </div>`;
}

function renderList() {
  const box = root.querySelector('.posts-list');
  if (!st.items.length) {
    const msg = { planned: ['calendar', 'Nichts geplant', 'Plane Beiträge im Editor oder stelle sie in die Warteschlange.'], draft: ['edit', 'Keine Entwürfe', ''], published: ['check-circle', 'Noch nichts veröffentlicht', ''], problems: ['check-circle', 'Keine Probleme', 'Alle Beiträge sind sauber durchgelaufen.'] }[st.tab]
      || ['layers', st.q ? 'Nichts gefunden' : 'Noch keine Beiträge', 'Erstelle deinen ersten Beitrag – er kann gleichzeitig auf alle Kanäle gehen.'];
    box.innerHTML = empty(msg[0], msg[1], msg[2], st.tab === 'problems' ? '' : `<button class="btn primary" onclick="window.conpostCompose()">${icon('plus')}<span>Beitrag erstellen</span></button>`);
    return;
  }
  box.innerHTML = st.items.map(row).join('');
}

async function refresh() {
  await load();
  renderList();
}

async function act(id, what) {
  const p = st.items.find((x) => x.id === id);
  try {
    if (what === 'edit') return window.conpostCompose({ id });
    if (what === 'dup') { const n = await api(`/api/posts/${id}/duplicate`, { method: 'POST' }); toast('Kopie als Entwurf angelegt', 'ok'); window.conpostCompose({ id: n.id }); }
    if (what === 'now') {
      if (!(await confirmDialog(`„${p.title || 'Beitrag'}“ jetzt auf allen gewählten Kanälen veröffentlichen?`, { ok: 'Jetzt veröffentlichen' }))) return;
      await api(`/api/posts/${id}/publish`, { method: 'POST' }); toast('Wird veröffentlicht …', 'ok');
    }
    if (what === 'retry') { await api(`/api/posts/${id}/retry`, { method: 'POST' }); toast('Neuer Versuch läuft …', 'ok'); }
    if (what === 'del') {
      if (!(await confirmDialog(`„${p.title || 'Beitrag'}“ löschen? Bereits veröffentlichte Beiträge bleiben auf den Plattformen bestehen.`, { ok: 'Löschen', danger: true }))) return;
      await api(`/api/posts/${id}`, { method: 'DELETE' }); toast('Gelöscht', 'ok');
    }
    await refresh();
    window.conpostRefresh?.();
  } catch (e) { toastError(e); }
}

function detail(p) {
  const pub = p.targets;
  {
    modal({
      title: p.title || 'Beitrag', size: 'wide',
      body: `<div class="row mb" style="gap:8px">${status(p.status)}<span class="muted small-t">${when(p)}</span></div>
        ${(p.previewItems || p.mediaItems)?.length ? `<div class="post-detail-media">${(p.previewItems || p.mediaItems).map((m) => `<img src="${esc(m.thumbUrl || m.url)}" alt="">`).join('')}</div>` : ''}
        <div class="card flat pad-s mt">${richText(p.caption || '') || '<i class="muted">Kein Text</i>'}${p.hashtags ? `<div class="mt">${richText(p.hashtags)}</div>` : ''}</div>
        <table class="table mt"><thead><tr><th>Kanal</th><th>Format</th><th>Status</th><th class="num">Aufrufe</th><th class="num">Likes</th><th class="num">Komm.</th><th class="num">Geteilt</th><th></th></tr></thead><tbody>
        ${pub.map((t) => `<tr><td><div class="row">${pf(t.platform, 's')}<span>${esc(t.account_name)}</span></div></td><td>${esc(store.platforms?.formats?.[t.format]?.label || t.format)}</td>
          <td>${status(t.status)}${t.error ? `<div class="small-t down" style="max-width:260px">${esc(t.error)}</div>` : ''}</td>
          <td class="num">${t.status === 'published' ? compact(t.views) : '–'}</td><td class="num">${t.status === 'published' ? compact(t.likes) : '–'}</td><td class="num">${t.status === 'published' ? compact(t.comments) : '–'}</td><td class="num">${t.status === 'published' ? compact(t.shares) : '–'}</td>
          <td>${t.remote_url ? `<a href="${esc(t.remote_url)}" target="_blank">${icon('external')}</a>` : ''}</td></tr>`).join('')}
        </tbody></table>`,
      foot: `<button class="btn" data-close>Schließen</button>${p.status !== 'published' ? `<button class="btn primary" data-edit>${icon('edit')}<span>Bearbeiten</span></button>` : ''}`,
      onOpen: (m) => m.el.querySelector('[data-edit]')?.addEventListener('click', () => { m.close(); window.conpostCompose({ id: p.id }); }),
    });
  }
}

export default {
  title: 'Beiträge',
  sub: 'Alle Beiträge mit ihrem Status auf jedem Kanal',
  async render(v, params) {
    root = v;
    if (params.status !== undefined) st.tab = params.status;
    const plats = [...new Set((store.accounts || []).map((a) => a.platform))];
    v.innerHTML = `<div class="posts">
      <div class="row wrap mb" style="gap:12px">
        <div class="seg posts-tabs">${TABS.map(([k, l, ic]) => `<button data-tab="${k}" class="${st.tab === k ? 'on' : ''}">${icon(ic)}${l}${k === 'problems' && store.state?.counts?.failed ? ` <span class="badge bad">${store.state.counts.failed}</span>` : ''}</button>`).join('')}</div>
        <div class="input-icon grow" style="min-width:200px;max-width:360px">${icon('search')}<input class="input posts-q" placeholder="Suchen …" value="${esc(st.q)}"></div>
        <select class="select posts-pf" style="width:auto"><option value="">Alle Plattformen</option>${plats.map((p) => `<option value="${p}" ${st.platform === p ? 'selected' : ''}>${esc(PF_NAMES[p] || p)}</option>`).join('')}</select>
      </div>
      <div class="card posts-card"><div class="posts-list"></div></div>
    </div>`;
    await refresh();
    v.querySelector('.posts-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      st.tab = b.dataset.tab;
      v.querySelectorAll('.posts-tabs button').forEach((x) => x.classList.toggle('on', x === b));
      refresh();
    });
    v.querySelector('.posts-q').addEventListener('input', debounce((e) => { st.q = e.target.value.trim(); refresh(); }, 250));
    v.querySelector('.posts-pf').addEventListener('change', (e) => { st.platform = e.target.value; refresh(); });
    v.querySelector('.posts-list').addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const more = e.target.closest('[data-more]');
      const r = e.target.closest('.post-row');
      if (!r) return;
      const id = Number(r.dataset.id);
      const p = st.items.find((x) => x.id === id);
      if (more) {
        e.stopPropagation();
        const canPub = !['published', 'publishing'].includes(p.status);
        menu(e, [
          { label: 'Details & Zahlen', icon: 'chart', action: () => detail(p) },
          p.status !== 'published' && { label: 'Bearbeiten', icon: 'edit', action: () => act(id, 'edit') },
          { label: 'Duplizieren', icon: 'copy', action: () => act(id, 'dup') },
          canPub && { label: 'Jetzt veröffentlichen', icon: 'send', action: () => act(id, 'now') },
          ['failed', 'partial'].includes(p.status) && { label: 'Fehlgeschlagene erneut versuchen', icon: 'refresh', action: () => act(id, 'retry') },
          '-',
          { label: 'Löschen', icon: 'trash', danger: true, action: () => act(id, 'del') },
        ]);
        return;
      }
      if (['published', 'partial', 'publishing'].includes(p.status)) detail(p); else act(id, 'edit');
    });
  },
  actions(ta) {
    ta.innerHTML = `<button class="btn primary">${icon('plus')}<span>Neuer Beitrag</span></button>`;
    ta.querySelector('button').onclick = () => window.conpostCompose();
  },
  onEvent(e) { if (root && ['post', 'target'].includes(e.type)) debounceRefresh(); },
  destroy() { root = null; },
};
const debounceRefresh = debounce(() => root && refresh(), 500);
