// Kanäle: Plattformen verbinden, Konten verwalten
import { icon, esc, api, toast, toastError, pf, avatar, modal, confirmDialog, compact, relTime, busy, copyText, $$ } from '../ui.js';
import { store, loadPlatforms, loadAccounts, loadState } from '../store.js';

let root = null;
let params = {};

const FEATURE_LABELS = [['publish', 'send', 'Posten'], ['stats', 'chart', 'Statistik'], ['comments', 'messages', 'Kommentare']];

function gradient(p) {
  const g = p.gradient || [p.color, p.color];
  return `linear-gradient(135deg, ${g.join(', ')})`;
}

function welcomeCard() {
  return `<div class="welcome card glow reveal">
    <div class="wl-orbs"><span></span><span></span><span></span></div>
    <div class="wl-main">
      <img src="/assets/conpost-icon.svg" alt="" class="wl-logo">
      <div class="grow">
        <h2>Willkommen bei <span class="grad-text">Conpost</span></h2>
        <p class="dim">Deine Zentrale für alle Social-Media-Kanäle. In drei Schritten bist du startklar:</p>
        <div class="wl-steps">
          <div class="wl-step reveal" style="--i:1"><span class="wl-n">1</span>${icon('plug')}<div><b>Kanäle verbinden</b><span>Instagram, TikTok, YouTube & Co.</span></div></div>
          <div class="wl-step reveal" style="--i:2"><span class="wl-n">2</span>${icon('import')}<div><b>Inhalte importieren</b><span>Bilder, Videos, ganze Ordner</span></div></div>
          <div class="wl-step reveal" style="--i:3"><span class="wl-n">3</span>${icon('rocket')}<div><b>Planen & automatisch posten</b><span>Conpost erledigt den Rest</span></div></div>
        </div>
        <div class="row wrap mt"><button class="btn primary" id="wlDemo">${icon('sparkles')}Beispieldaten ansehen</button><button class="btn ghost" id="wlLater">Später – ich verbinde erst meine Kanäle</button></div>
      </div>
    </div></div>`;
}

function accountRow(a) {
  const stCls = a.status === 'ok' ? 'ok' : a.status === 'expired' ? 'warn' : 'bad';
  const stText = a.status === 'ok' ? 'Verbunden' : a.status === 'expired' ? 'Anmeldung abgelaufen' : 'Fehler';
  return `<div class="acc-row ${a.active ? '' : 'inactive'}" data-acc="${a.id}">
    ${avatar(a)}
    <div class="grow" style="min-width:0">
      <b class="ellipsis" style="display:block">${esc(a.name || a.handle)}</b>
      <div class="small-t muted ellipsis">${a.handle ? '@' + esc(String(a.handle).replace(/^@/, '')) : ''}${a.followers != null ? ` · ${compact(a.followers)} Follower` : ''}${a.last_sync ? ` · abgeglichen ${esc(relTime(a.last_sync))}` : ''}</div>
      <div class="acc-status ${stCls}" ${a.status_text ? `data-tip="${esc(a.status_text)}"` : ''}><span></span>${stText}${a.status !== 'ok' && a.status_text ? ` – ${esc(a.status_text)}` : ''}${a.demo ? '<em class="tag demo-tag">Beispiel</em>' : ''}</div>
    </div>
    <label class="switch" data-tip="${a.active ? 'Aktiv – Conpost nutzt diesen Kanal' : 'Pausiert'}"><input type="checkbox" data-active="${a.id}" ${a.active ? 'checked' : ''}><span></span></label>
    ${a.status === 'expired' ? `<button class="btn tiny" data-reconnect="${a.platform}">${icon('refresh')}Neu verbinden</button>` : ''}
    <button class="icon-btn small plain" data-sync="${a.id}" data-tip="Jetzt abgleichen">${icon('refresh')}</button>
    <button class="icon-btn small plain" data-remove="${a.id}" data-tip="Trennen">${icon('trash')}</button>
  </div>`;
}

function platformCard(id, i) {
  const p = store.platforms.platforms[id];
  const accs = (store.accounts || []).filter((a) => a.platform === id);
  const fmts = store.platforms.formats || {};
  const connected = accs.length > 0;
  return `<div class="pf-card card reveal ${connected ? 'connected' : ''}" style="--i:${i};--pg:${gradient(p)};--pc:${p.color}" data-pf="${id}">
    <div class="pfc-glow"></div>
    <div class="pfc-head">
      ${pf(id, 'xl', false)}
      <div class="grow" style="min-width:0">
        <h3>${esc(p.name)}</h3>
        <div class="small-t muted">${p.auth === 'oauth2' ? 'Anmeldung über die Plattform' : 'Zugangsdaten direkt in Conpost'}</div>
      </div>
      ${connected ? `<span class="pfc-badge">${icon('check')}${accs.length}</span>` : ''}
    </div>
    <div class="pfc-formats">${p.formats.map((f) => `<span class="tag">${esc(fmts[f]?.label || f)}</span>`).join('')}</div>
    <div class="pfc-feats">${FEATURE_LABELS.map(([k, ic, l]) => `<span class="${p.features?.[k] ? 'on' : 'off'}" data-tip="${l}: ${p.features?.[k] ? 'unterstützt' : 'von der Plattform nicht angeboten'}">${icon(ic)}${l}</span>`).join('')}</div>
    ${connected ? `<div class="pfc-accs">${accs.map(accountRow).join('')}</div>` : ''}
    <div class="pfc-foot">
      <button class="btn ${connected ? 'small' : 'primary small'}" data-connect="${id}">${icon(connected ? 'plus' : 'plug')}${connected ? 'Weiteres Konto' : 'Verbinden'}</button>
      ${p.auth === 'oauth2' && p.appConfigured ? `<button class="btn small ghost" data-app="${id}">${icon('key')}Entwickler-Zugang ändern</button>` : ''}
    </div>
  </div>`;
}

function draw() {
  if (!root) return;
  const order = store.platforms.order;
  const accs = store.accounts || [];
  const nConn = new Set(accs.map((a) => a.platform)).size;
  const showWelcome = params.welcome && !store.state?.settings?.setupDone && !accs.length;
  // verbundene Plattformen zuerst
  const sorted = [...order].sort((a, b) => (accs.some((x) => x.platform === b) ? 1 : 0) - (accs.some((x) => x.platform === a) ? 1 : 0));
  root.innerHTML = `${showWelcome ? welcomeCard() : ''}
    <div class="acc-summary reveal">
      <div class="as-item"><b class="grad-text">${accs.filter((a) => a.active).length}</b><span>aktive Kanäle</span></div>
      <div class="as-item"><b>${nConn}<span class="muted"> / ${order.length}</span></b><span>Plattformen verbunden</span></div>
      <div class="as-item"><b>${compact(accs.reduce((s, a) => s + (a.followers || 0), 0))}</b><span>Follower gesamt</span></div>
      <div class="notice grow">${icon('shield')}<div>Conpost speichert keine Passwörter dieser Plattformen, nur verschlüsselte Zugangs-Tokens auf diesem Rechner. Ausnahme: Bluesky-App-Passwörter und Bot-Tokens, die du selbst einträgst – ebenfalls verschlüsselt.</div></div>
    </div>
    <div class="pf-grid">${sorted.map(platformCard).join('')}</div>`;
}

// ---------------------------------------------------------------- Dialoge
function stepsHtml(p) {
  const s = p.setup || {};
  return `<ol class="setup-steps">${(s.steps || []).map((x, i) => `<li class="reveal" style="--i:${i}">${esc(x)}</li>`).join('')}</ol>
    ${s.portal ? `<a class="btn small" href="${esc(s.portal)}" target="_blank" rel="noopener">${icon('external')}${esc(new URL(s.portal).hostname)} öffnen</a>` : ''}`;
}

function fieldsHtml(fields, values = {}) {
  return fields.map((f) => `<div class="field"><label>${esc(f.label)}</label>
    <input class="input" data-f="${esc(f.key)}" type="${f.secret ? 'password' : 'text'}" autocomplete="off" placeholder="${esc(f.secret && values.hasSecret ? '•••••••• (gespeichert – leer lassen zum Behalten)' : f.placeholder || '')}" value="${esc(values[f.key] ?? f.default ?? '')}"></div>`).join('');
}

function credentialsDialog(id) {
  const p = store.platforms.platforms[id];
  modal({
    title: `${p.name} verbinden`,
    size: 'wide',
    body: `<div class="connect-grid">
      <div class="cg-steps"><div class="row mb">${pf(id, 'l', false)}<div><b>So geht's</b><div class="small-t muted">Dauert etwa eine Minute</div></div></div>${stepsHtml(p)}</div>
      <div class="col cg-form">${fieldsHtml(p.credentialFields || [])}
        <div class="notice small-t">${icon('lock')}<div>Die Angaben werden verschlüsselt auf diesem Rechner gespeichert.</div></div></div></div>`,
    foot: `<button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>${icon('plug')}Verbinden</button>`,
    onOpen: (m) => {
      const ok = m.el.querySelector('[data-ok]');
      ok.addEventListener('click', async () => {
        const fields = Object.fromEntries($$('[data-f]', m.el).map((i) => [i.dataset.f, i.value.trim()]));
        const missing = (p.credentialFields || []).find((f) => !fields[f.key] && !f.default);
        if (missing) return toast(`Bitte „${missing.label}“ ausfüllen.`, 'warn');
        busy(ok, true, 'Verbinde …');
        try {
          await api(`/api/accounts/login/${id}`, { method: 'POST', body: { fields } });
          toast(`${p.name} verbunden`, 'ok');
          m.close();
          await afterChange();
        } catch (e) { toastError(e); busy(ok, false); }
      });
    },
  });
}

function appDialog(id, thenConnect = true) {
  const p = store.platforms.platforms[id];
  modal({
    title: `${p.name} einrichten`,
    sub: 'Einmalig nötig: Die Plattform erlaubt Programmen wie Conpost das Posten nur über eine eigene Entwickler-App. Danach meldest du dich ganz normal bei der Plattform an.',
    size: 'wide',
    body: `<div class="connect-grid">
      <div class="cg-steps"><div class="row mb">${pf(id, 'l', false)}<b>Schritt für Schritt</b></div>${stepsHtml(p)}</div>
      <div class="col cg-form">
        <div class="field"><label>Weiterleitungsadresse (bei der Plattform eintragen)</label>
          <div class="row"><div class="code grow">${esc(p.redirectUri || '')}</div><button class="icon-btn small" data-copy data-tip="Kopieren">${icon('copy')}</button></div>
          <span class="hint">Manche Plattformen verlangen eine https-Adresse. Dann in den Einstellungen eine „Öffentliche Adresse für Anmeldungen“ eintragen.</span></div>
        ${p.setup?.note ? `<div class="notice warn small-t">${icon('info')}<div>${esc(p.setup.note)}</div></div>` : ''}
        ${fieldsHtml(p.appFields || [], { client_id: p.appClientId, hasSecret: p.appConfigured })}
      </div></div>`,
    foot: `<button class="btn" data-close>Abbrechen</button><button class="btn primary" data-ok>${icon(thenConnect ? 'arrow-right' : 'save')}${thenConnect ? 'Speichern & anmelden' : 'Speichern'}</button>`,
    onOpen: (m) => {
      m.el.querySelector('[data-copy]').addEventListener('click', () => copyText(p.redirectUri || ''));
      const ok = m.el.querySelector('[data-ok]');
      ok.addEventListener('click', async () => {
        const fields = Object.fromEntries($$('[data-f]', m.el).map((i) => [i.dataset.f, i.value.trim()]));
        if (!fields.client_id) return toast(`Bitte „${p.appFields[0].label}“ eintragen.`, 'warn');
        if (!p.appConfigured && !fields.client_secret) return toast(`Bitte „${p.appFields[1].label}“ eintragen.`, 'warn');
        busy(ok, true, 'Speichere …');
        try {
          await api(`/api/platforms/${id}/app`, { method: 'PUT', body: fields });
          await loadPlatforms(true);
          m.close();
          toast('Entwickler-Zugang gespeichert', 'ok');
          if (thenConnect) startOAuth(id); else draw();
        } catch (e) { toastError(e); busy(ok, false); }
      });
    },
  });
}

async function startOAuth(id) {
  const p = store.platforms.platforms[id];
  try {
    const { url } = await api(`/api/accounts/connect/${id}`, { method: 'POST' });
    window.open(url, '_blank');
    modal({
      title: `Anmeldung bei ${p.name}`,
      body: `<div class="oauth-wait"><div class="ow-ring">${pf(id, 'xl', false)}</div>
        <p>Die Anmeldeseite von ${esc(p.name)} wurde in deinem Browser geöffnet. Melde dich dort an und erlaube Conpost den Zugriff.</p>
        <p class="muted small-t">Danach erscheint dein Kanal automatisch hier. Falls sich nichts geöffnet hat: <a href="${esc(url)}" target="_blank" rel="noopener">Anmeldeseite öffnen</a></p></div>`,
      foot: `<button class="btn" data-close>Schließen</button><button class="btn primary" data-done>${icon('refresh')}Ich habe mich angemeldet</button>`,
      onOpen: (m) => {
        m.el.querySelector('[data-done]').addEventListener('click', async () => { m.close(); await afterChange(); });
        const off = setInterval(async () => {
          if (!document.body.contains(m.el)) return clearInterval(off);
          const before = (store.accounts || []).filter((a) => a.platform === id).length;
          const accs = await loadAccounts(true).catch(() => null);
          if (accs && accs.filter((a) => a.platform === id).length > before) { clearInterval(off); m.close(); toast(`${p.name} verbunden`, 'ok'); afterChange(); }
        }, 4000);
      },
    });
  } catch (e) { toastError(e); }
}

function connect(id) {
  const p = store.platforms.platforms[id];
  if (p.auth === 'credentials') return credentialsDialog(id);
  if (!p.appConfigured) return appDialog(id, true);
  return startOAuth(id);
}

async function afterChange() {
  await Promise.all([loadAccounts(true), loadPlatforms(true)]);
  draw();
  window.conpostRefresh?.();
}

function bind() {
  root.addEventListener('click', async (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest('[data-connect]'))) return connect(b.dataset.connect);
    if ((b = t.closest('[data-reconnect]'))) return connect(b.dataset.reconnect);
    if ((b = t.closest('[data-app]'))) return appDialog(b.dataset.app, false);
    if ((b = t.closest('[data-sync]'))) {
      const i = b.querySelector('i');
      i.classList.add('spin');
      try { const r = await api(`/api/accounts/${b.dataset.sync}/sync`, { method: 'POST' }); toast(r.demo ? 'Beispiel-Kanal – nichts abzugleichen' : `Abgeglichen${r.added ? ` · ${r.added} neue Kommentare` : ''}`, 'ok'); await afterChange(); } catch (err) { toastError(err); i.classList.remove('spin'); }
      return;
    }
    if ((b = t.closest('[data-remove]'))) {
      const a = store.accounts.find((x) => x.id === Number(b.dataset.remove));
      if (!(await confirmDialog(`„${a?.name || 'Kanal'}“ trennen? Geplante Beiträge für diesen Kanal werden nicht mehr dorthin gepostet, Statistiken und Kommentare des Kanals werden entfernt.`, { title: 'Kanal trennen', ok: 'Trennen', danger: true }))) return;
      try { await api(`/api/accounts/${b.dataset.remove}`, { method: 'DELETE' }); toast('Kanal getrennt', 'ok'); await afterChange(); } catch (err) { toastError(err); }
      return;
    }
    if (t.closest('#wlDemo')) {
      b = t.closest('#wlDemo');
      busy(b, true, 'Erzeuge Beispieldaten …');
      try { await api('/api/demo', { method: 'POST', body: { on: true } }); await api('/api/settings', { method: 'PUT', body: { setupDone: true } }); await window.conpostRefresh?.(); window.conpostGo('dashboard'); } catch (err) { toastError(err); busy(b, false); }
      return;
    }
    if (t.closest('#wlLater')) {
      try { const r = await api('/api/settings', { method: 'PUT', body: { setupDone: true } }); store.state.settings = r.settings; root.querySelector('.welcome')?.remove(); } catch (err) { toastError(err); }
    }
  });
  root.addEventListener('change', async (e) => {
    const id = e.target.dataset.active;
    if (!id) return;
    try { await api(`/api/accounts/${id}`, { method: 'PATCH', body: { active: e.target.checked } }); toast(e.target.checked ? 'Kanal aktiviert' : 'Kanal pausiert', 'ok', 1800); await afterChange(); } catch (err) { toastError(err); }
  });
}

export default {
  title: 'Kanäle',
  sub: 'Verbinde deine Social-Media-Konten',
  async render(view, p = {}) {
    params = p;
    root = document.createElement('div');
    root.className = 'accounts-view';
    view.innerHTML = '';
    view.append(root);
    await Promise.all([loadPlatforms(true), loadAccounts(true), store.state ? null : loadState()]);
    bind();
    draw();
  },
  actions(ta) {
    ta.innerHTML = `<button class="btn small" id="accRefresh">${icon('refresh')}Aktualisieren</button>`;
    ta.querySelector('#accRefresh').onclick = () => afterChange();
  },
  onEvent(e) { if (e.type === 'accounts' || e.type === 'stats') Promise.all([loadAccounts(true), loadPlatforms(true)]).then(draw).catch(() => {}); },
  destroy() { root = null; },
};
