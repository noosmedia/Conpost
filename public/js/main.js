// Conpost – Start, Navigation, Rahmen
import { icon, esc, api, toast, toastError, initTooltips, debounce, uploadFile } from './ui.js';
import { initAppearance } from './appearance.js';
import { ring, animateRings } from './charts.js';
import { store, loadState, loadPlatforms, loadAccounts, connectEvents, onServerEvent } from './store.js';

// ---------------------------------------------------------------- Bereiche
// Jede Ansicht (views/<id>.js) exportiert default:
//   { title, sub, async render(viewEl, params), actions?(topActionsEl, params), destroy?(), onEvent?(e) }
const NAV = [
  { section: 'Überblick' },
  { id: 'dashboard', label: 'Übersicht', icon: 'dashboard' },
  { id: 'analytics', label: 'Statistiken', icon: 'chart' },
  { section: 'Inhalte' },
  { id: 'calendar', label: 'Kalender', icon: 'calendar' },
  { id: 'posts', label: 'Beiträge', icon: 'layers', badge: 'failed' },
  { id: 'queue', label: 'Warteschlange', icon: 'queue' },
  { id: 'library', label: 'Mediathek', icon: 'images' },
  { section: 'Community' },
  { id: 'inbox', label: 'Kommentare', icon: 'messages', badge: 'newComments' },
  { id: 'automation', label: 'Automatik', icon: 'bot' },
  { section: 'Verwaltung' },
  { id: 'accounts', label: 'Kanäle', icon: 'plug' },
  { id: 'settings', label: 'Einstellungen', icon: 'settings' },
];

const app = document.getElementById('app');
const viewEl = document.getElementById('view');
const navEl = document.getElementById('nav');
let current = null;   // { id, mod, params }

function renderNav() {
  const c = store.state?.counts || {};
  navEl.innerHTML = NAV.map((n) => n.section
    ? `<div class="nav-section">${esc(n.section)}</div>`
    : `<a href="#/${n.id}" data-id="${n.id}" aria-label="${esc(n.label)}" class="${current?.id === n.id ? 'active' : ''}" data-tip-c="${esc(n.label)}">${icon(n.icon)}<span class="nav-label">${esc(n.label)}</span>${n.badge && c[n.badge] ? `<span class="badge ${n.badge === 'failed' ? 'bad' : ''}">${c[n.badge]}</span>` : ''}</a>`).join('');
  // Tooltips nur, wenn eingeklappt
  navEl.querySelectorAll('a').forEach((a) => { if (app.classList.contains('collapsed')) a.dataset.tip = a.dataset.tipC; else delete a.dataset.tip; });
}

function renderSideFoot() {
  const n = store.state?.counts?.accounts || 0;
  const total = store.platforms?.order?.length || 11;
  document.getElementById('sideFoot').innerHTML = `<div class="sf-card" data-tip="${n} von ${total} Plattformen verbunden">
    <span class="sf-ring">${ring(Math.min(1, n / Math.max(1, total)), { size: 40, thickness: 5, label: String(n) })}</span>
    <div class="sf-text"><b>${n} ${n === 1 ? 'Kanal' : 'Kanäle'} verbunden</b><span><span class="dot-live"></span> Automatik läuft</span></div></div>`;
  animateRings(document.getElementById('sideFoot'));
}

function renderDemoBanner() {
  const b = document.getElementById('demoBanner');
  if (store.state?.settings?.demo) {
    b.hidden = false;
    b.innerHTML = `${icon('info')}<span><b>Beispieldaten aktiv.</b> Kanäle, Zahlen und Kommentare sind ausgedacht und werden nie veröffentlicht.</span><button class="btn small" id="demoOff">Beispieldaten entfernen</button>`;
    b.querySelector('#demoOff').onclick = async () => {
      try { await api('/api/demo', { method: 'POST', body: { on: false } }); toast('Beispieldaten entfernt', 'ok'); await refreshAll(); } catch (e) { toastError(e); }
    };
  } else b.hidden = true;
}

export async function refreshAll() {
  await Promise.all([loadState(), loadAccounts(true)]);
  renderNav();
  renderSideFoot();
  renderDemoBanner();
  if (current) await show(current.id, current.params, true);
}
window.conpostRefresh = refreshAll;

let navigation = 0;
async function show(id, params = {}, keepScroll = false) {
  if (!NAV.some((n) => n.id === id)) id = 'dashboard';
  const version = ++navigation;
  const scroll = keepScroll ? viewEl.scrollTop : 0;
  try { current?.mod?.destroy?.(); } catch {}
  let mod;
  try {
    mod = (await import(`./views/${id}.js`)).default;
  } catch (e) {
    if (version !== navigation) return;
    console.error(e);
    viewEl.innerHTML = `<div class="card"><h3>Dieser Bereich konnte nicht geladen werden.</h3><p class="muted">${esc(e.message)}</p></div>`;
    return;
  }
  if (version !== navigation) return;
  current = { id, mod, params };
  viewEl.dataset.view = id;
  renderNav();
  document.getElementById('pageTitle').textContent = mod.title || '';
  document.getElementById('pageSub').textContent = mod.sub || '';
  const ta = document.getElementById('topActions');
  ta.innerHTML = '';
  if (!keepScroll) viewEl.innerHTML = '';
  try {
    await mod.render(viewEl, params);
    if (version !== navigation) return;
    mod.actions && mod.actions(ta, params);
  } catch (e) {
    if (version !== navigation) return;
    console.error(e);
    viewEl.innerHTML = `<div class="card"><h3>Fehler beim Laden</h3><p class="muted">${esc(e.message)}</p></div>`;
  }
  viewEl.scrollTop = scroll;
  document.title = `${mod.title || ''} – Conpost`;
}

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [id, query] = h.split('?');
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  return { id: id || 'dashboard', params };
}
export function go(id, params = {}) {
  const q = new URLSearchParams(params).toString();
  location.hash = `#/${id}${q ? '?' + q : ''}`;
}
window.conpostGo = go;

// Beitrag erstellen/bearbeiten (Dialog, von überall erreichbar)
export async function openComposer(opts = {}) {
  const { openComposer: oc } = await import('./views/composer.js');
  return oc(opts);
}
window.conpostCompose = openComposer;

// ---------------------------------------------------------------- Thema
function initGlobalDrop() {
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { depth++; document.body.classList.add('dragging'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging'); });
  window.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async (e) => {
    depth = 0;
    document.body.classList.remove('dragging');
    if (e.defaultPrevented) return;
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    let ok = 0;
    toast(`${files.length} ${files.length === 1 ? 'Datei wird' : 'Dateien werden'} importiert …`, 'info', 2500);
    for (const f of files) { try { await uploadFile(f); ok++; } catch (err) { toastError(err); } }
    if (ok) { toast(`${ok} ${ok === 1 ? 'Datei' : 'Dateien'} in der Mediathek`, 'ok'); if (current?.id === 'library') show('library', current.params, true); else go('library'); }
  });
}

// ---------------------------------------------------------------- Start
async function boot() {
  initTooltips();
  document.getElementById('themeBtn').innerHTML = icon('sun');
  document.getElementById('collapseBtn').innerHTML = icon('chevron-right');
  document.getElementById('syncBtn').innerHTML = icon('refresh');
  document.getElementById('createBtn').innerHTML = `${icon('plus')}<span>Beitrag erstellen</span>`;
  try {
    await Promise.all([loadState(), loadPlatforms(), loadAccounts()]);
  } catch (e) {
    viewEl.innerHTML = `<div class="card"><h3>Keine Verbindung zum Server</h3><p class="muted">${esc(e.message)}</p></div>`;
    return;
  }
  initAppearance();
  app.classList.toggle('collapsed', !!store.state.settings.sidebarCollapsed);
  app.addEventListener('click', event => {
    if (app.classList.contains('compact-nav') && !app.classList.contains('collapsed')
        && event.target.closest('.nav a, #createBtn, .main')) toggleSidebar();
  });
  const onWidth = () => {
    const narrow = app.clientWidth <= 980;
    if (narrow === app.classList.contains('compact-nav')) return;
    app.classList.toggle('compact-nav', narrow);
    app.classList.toggle('collapsed', narrow || !!store.state.settings.sidebarCollapsed);
    renderNav();
  };
  new ResizeObserver(onWidth).observe(app);
  onWidth();
  renderSideFoot();
  renderDemoBanner();

  document.getElementById('createBtn').onclick = () => openComposer();
  document.getElementById('collapseBtn').onclick = toggleSidebar;
  document.getElementById('syncBtn').onclick = async (e) => {
    const b = e.currentTarget;
    b.querySelector('i').classList.add('spin');
    try { await api('/api/sync', { method: 'POST' }); toast('Abgleich abgeschlossen', 'ok'); await refreshAll(); } catch (err) { toastError(err); }
    b.querySelector('i')?.classList.remove('spin');
  };
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleSidebar(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); openComposer(); }
    // WebKitGTK lädt mit F5/Strg+R nicht von selbst neu
    if (e.key === 'F5' || (e.ctrlKey && e.key.toLowerCase() === 'r')) { e.preventDefault(); location.reload(); }
  });
  initGlobalDrop();

  // Live-Ereignisse
  connectEvents();
  const softRefresh = debounce(async (e) => {
    await loadState().catch(() => {});
    if (e?.type === 'accounts') await loadAccounts(true).catch(() => {});
    renderNav();
    renderSideFoot();
    renderDemoBanner();
  }, 400);
  onServerEvent((e) => {
    softRefresh(e);
    if (e.type === 'target' && e.status === 'published') toast('Beitrag veröffentlicht', 'ok');
    if (e.type === 'target' && e.status === 'failed') toast(`Veröffentlichen fehlgeschlagen: ${e.error || ''}`, 'bad', 8000);
    if (e.type === 'comments' && e.added) toast(`${e.added} neue Kommentare`, 'info');
    current?.mod?.onEvent?.(e);
  });
  window.addEventListener('message', (e) => { if (e.data?.conpost === 'oauth') refreshAll(); });

  window.addEventListener('hashchange', () => {
    // offene Dialoge und Menüs schließen
    document.querySelectorAll('.modal-back [data-close]').forEach((b) => b.click());
    document.querySelectorAll('.menu').forEach((m) => m.remove());
    const { id, params } = parseHash();
    show(id, params);
  });
  const { id, params } = parseHash();
  // Erster Start ohne Kanäle → Kanäle-Seite
  if (!location.hash && !store.state.counts.accounts && !store.state.settings.setupDone) go('accounts', { welcome: 1 });
  else show(id, params);
}

async function toggleSidebar() {
  app.classList.toggle('collapsed');
  renderNav();
  if (!app.classList.contains('compact-nav')) {
    store.state.settings.sidebarCollapsed = app.classList.contains('collapsed');
    api('/api/settings', { method: 'PUT', body: { sidebarCollapsed: store.state.settings.sidebarCollapsed } }).catch(toastError);
  }
  setTimeout(() => window.dispatchEvent(new Event('resize')), 380);
}

// Diagramme bei Größenänderung neu zeichnen
window.addEventListener('resize', debounce(() => current?.mod?.onResize?.(), 250));

boot();
