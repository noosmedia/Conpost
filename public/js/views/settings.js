// Einstellungen
import { api, esc, icon, pf, toast, toastError, busy, relTime, dateTime, confirmDialog } from '../ui.js';
import { store, loadState } from '../store.js';

const PALETTES = [
  { id: 'aurora', name: 'Aurora', colors: ['#8b5cf6', '#22d3ee', '#f472b6', '#fbbf24'] },
  { id: 'sunset', name: 'Abendrot', colors: ['#f97316', '#f43f5e', '#ec4899', '#fde047'] },
  { id: 'ocean', name: 'Ozean', colors: ['#3b82f6', '#2dd4bf', '#818cf8', '#a5f3fc'] },
  { id: 'forest', name: 'Wald', colors: ['#10b981', '#a3e635', '#2dd4bf', '#fde68a'] },
];
const MODELS = [
  ['claude-opus-5-5', 'Claude Opus 5.5 (Standard, beste Qualität)'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (schnell, günstiger)'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5 (am schnellsten, am günstigsten)'],
];
const KIND = {
  publish: ['send', 'var(--ok)', 'Veröffentlicht'], error: ['alert', 'var(--bad)', 'Fehler'], comment: ['message', 'var(--a2)', 'Kommentare'],
  reply: ['reply', 'var(--a1)', 'Antwort'], sync: ['refresh', 'var(--info)', 'Abgleich'], import: ['import', 'var(--a4)', 'Import'],
  account: ['plug', 'var(--a3)', 'Kanal'], rule: ['bot', 'var(--a2)', 'Automatik'],
};

let root = null;

async function save(patch, msg = 'Gespeichert') {
  const r = await api('/api/settings', { method: 'PUT', body: patch });
  store.state.settings = r.settings;
  toast(msg, 'ok', 1800);
  return r.settings;
}

function section(id, ico, title, sub, body, i) {
  return `<div class="card st-sec reveal" style="--i:${i}" id="sec-${id}">
    <div class="card-head"><h3>${icon(ico)}${esc(title)}</h3>${sub ? `<span class="sub">${sub}</span>` : ''}</div>${body}</div>`;
}

function render() {
  const s = store.state.settings;
  root.innerHTML = `<div class="st-grid">
  ${section('look', 'palette', 'Darstellung', 'Wird sofort übernommen', `
    <div class="field"><label>Thema</label>
      <div class="seg" id="stTheme">${[['dark', 'Dunkel', 'moon'], ['light', 'Hell', 'sun'], ['system', 'Wie System', 'monitor']].map(([k, l, ic]) => `<button data-th="${k}" class="${s.theme === k ? 'on' : ''}">${icon(ic)}${l}</button>`).join('')}</div></div>
    <div class="field mt"><label>Farbwelt</label>
      <div class="st-palettes">${PALETTES.map((p) => `<button class="st-pal ${s.palette === p.id ? 'on' : ''}" data-pal="${p.id}">
        <span class="st-pal-prev" style="background:linear-gradient(135deg, ${p.colors[0]}, ${p.colors[2]} 55%, ${p.colors[3]})">${p.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
        <span class="row"><b class="grow">${p.name}</b>${s.palette === p.id ? icon('check-circle') : ''}</span></button>`).join('')}</div></div>
    <label class="row st-line mt"><span class="grow"><b>Animationen</b><span class="muted small-t block">Bewegter Hintergrund, Einblendungen, hochzählende Zahlen</span></span><span class="switch"><input type="checkbox" id="stAnim" ${s.animations !== false ? 'checked' : ''}><span></span></span></label>
  `, 0)}

  ${section('ai', 'sparkles', 'KI-Assistent', store.state.ai ? '<span class="up">● bereit</span>' : '<span class="muted">nicht eingerichtet</span>', `
    <p class="dim small-t" style="margin-top:0">Für Antwortvorschläge, automatische KI-Antworten und bessere Beitragstexte nutzt Conpost Claude von Anthropic.</p>
    <div class="field"><label>Claude-API-Schlüssel</label>
      <div class="row"><div class="input-icon grow">${icon('key')}<input class="input" type="password" id="stKey" autocomplete="off" placeholder="${s.aiKeySet ? '•••••••••••• (gespeichert – leer lassen zum Behalten)' : 'sk-ant-…'}"></div>
      ${s.aiKeySet ? `<button class="btn danger small" id="stKeyDel">${icon('trash')}<span>Entfernen</span></button>` : ''}</div>
      <span class="hint">Den Schlüssel bekommst du unter <a href="https://console.anthropic.com/settings/keys" target="_blank">console.anthropic.com</a>. Er wird verschlüsselt auf diesem Rechner gespeichert.</span></div>
    <div class="grid g2 mt">
      <div class="field"><label>Modell</label><select class="select" id="stModel">${MODELS.map(([k, l]) => `<option value="${k}" ${s.aiModel === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Tonalität</label><input class="input" id="stTone" value="${esc(s.aiTone || '')}" placeholder="freundlich, locker, per du, kurz"></div>
    </div>
    <div class="notice warn mt">${icon('info')}<div>Jeder KI-Aufruf läuft über dein eigenes Anthropic-Konto und kostet laut der Preisliste von Anthropic Geld (abhängig vom gewählten Modell und der Textmenge).</div></div>
    <div class="row mt"><span class="grow"></span><button class="btn primary" id="stAiSave">${icon('save')}<span>KI-Einstellungen speichern</span></button></div>
  `, 1)}

  ${section('pub', 'send', 'Veröffentlichen', '', `
    <div class="grid g2">
      <div class="field"><label>Standard-Hashtags</label><input class="input" id="stTags" value="${esc(s.defaultHashtags || '')}" placeholder="#meinemarke #inspiration"><span class="hint">Werden beim Erstellen neuer Beiträge vorgeschlagen.</span></div>
      <div class="field"><label>Signatur</label><input class="input" id="stSig" value="${esc(s.signature || '')}" placeholder="z. B. meineseite.de"><span class="hint">Wird unter jeden Text gesetzt (nicht bei X und Bluesky).</span></div>
    </div>
    <div class="field mt"><label>Öffentliche Medien-Adresse</label><input class="input" id="stPub" value="${esc(s.publicBaseUrl || '')}" placeholder="https://mein-tunnel.example.com">
      <span class="hint">Instagram, Threads und TikTok-Fotos holen Bilder und Videos selbst bei Conpost ab. Dafür muss Conpost von außen erreichbar sein, z. B. über einen Tunnel auf <span class="kbd">127.0.0.1:7810</span>. Von außen erreichbar sind dann nur signierte Medien-Links (<span class="kbd">/pub/…</span>) und die Anmelde-Rückkehr – die Oberfläche selbst bleibt nur auf diesem Rechner erreichbar.</span></div>
    <div class="field mt"><label>Öffentliche Rückkehr-Adresse für Anmeldungen</label><input class="input" id="stOauth" value="${esc(s.oauthBaseUrl || '')}" placeholder="leer = http://127.0.0.1:7810">
      <span class="hint">Manche Plattformen verlangen eine https-Weiterleitungsadresse. Trägst du hier eine öffentliche https-Adresse (z. B. denselben Tunnel) ein, zeigt die Kanäle-Seite die passende Weiterleitungsadresse zum Eintragen bei der Plattform.</span></div>
    <div class="row mt"><span class="grow"></span><button class="btn primary" id="stPubSave">${icon('save')}<span>Speichern</span></button></div>
  `, 2)}

  ${section('mh', 'folder', 'Medienablage', s.mediaHostReady ? '<span class="up">● bereit</span>' : '<span class="muted">nicht eingerichtet</span>', `
    <p class="dim small-t" style="margin-top:0">Instagram, Threads und TikTok-Fotos holen Bilder und Videos selbst über eine Internetadresse ab. Conpost legt die Datei dafür beim Veröffentlichen kurz per SFTP in diesen Ordner und löscht sie danach wieder.</p>
    <div class="grid g2">
      <div class="field"><label>SFTP-Server</label><div class="input-icon">${icon('globe')}<input class="input" id="stMhHost" value="${esc(s.sftpHost || '')}" placeholder="12345678.ssh.w1.strato.hosting"></div></div>
      <div class="field"><label>Port</label><input class="input" id="stMhPort" value="${esc(s.sftpPort || '22')}" placeholder="22"></div>
      <div class="field"><label>Benutzer</label><div class="input-icon">${icon('user')}<input class="input" id="stMhUser" value="${esc(s.sftpUser || '')}" autocomplete="off"></div></div>
      <div class="field"><label>Passwort</label><div class="input-icon">${icon('lock')}<input class="input" type="password" id="stMhPass" autocomplete="new-password" placeholder="${s.sftpPassSet ? '•••••••••••• (gespeichert – leer lassen zum Behalten)' : ''}"></div></div>
    </div>
    <div class="field mt"><label>Öffentliche Adresse des Ordners</label><div class="input-icon">${icon('link')}<input class="input" id="stMhUrl" value="${esc(s.sftpBaseUrl || '')}" placeholder="https://medien.meinedomain.de"></div>
      <span class="hint">Unter dieser https-Adresse muss der Ordner im Internet erreichbar sein. Das Passwort wird verschlüsselt auf diesem Rechner gespeichert.</span></div>
    <div class="row mt">${s.sftpPassSet ? `<button class="btn danger small" id="stMhDel">${icon('trash')}<span>Entfernen</span></button>` : ''}<span class="grow"></span>
      <button class="btn" id="stMhTest">${icon('check')}<span>Verbindung prüfen</span></button>
      <button class="btn primary" id="stMhSave">${icon('save')}<span>Speichern</span></button></div>
  `, 3)}

  ${section('sync', 'refresh', 'Abgleich', '', `
    <div class="grid g2">
      <div class="field"><label>Statistiken abholen alle</label><select class="select" id="stStats">${[15, 30, 60, 120, 240, 720].map((m) => `<option value="${m}" ${Number(s.statsIntervalMin) === m ? 'selected' : ''}>${m < 60 ? m + ' Minuten' : m / 60 + (m === 60 ? ' Stunde' : ' Stunden')}</option>`).join('')}</select></div>
      <div class="field"><label>Kommentare abholen alle</label><select class="select" id="stComments">${[2, 5, 10, 15, 30, 60].map((m) => `<option value="${m}" ${Number(s.commentsIntervalMin) === m ? 'selected' : ''}>${m === 60 ? '1 Stunde' : m + ' Minuten'}</option>`).join('')}</select></div>
    </div>
    <p class="muted small-t">Plattformen begrenzen die Zahl der Abfragen. Zu kurze Abstände können zu vorübergehenden Sperren führen.</p>
  `, 3)}

  ${section('demo', 'sparkles', 'Beispieldaten', '', `
    <label class="row st-line"><span class="grow"><b>Beispieldaten anzeigen</b><span class="muted small-t block">Ausgedachte Kanäle, Zahlen, Beiträge und Kommentare zum Ausprobieren. Es wird nie etwas davon veröffentlicht. Ausschalten entfernt alles wieder.</span></span><span class="switch"><input type="checkbox" id="stDemo" ${s.demo ? 'checked' : ''}><span></span></span></label>
  `, 4)}

  ${section('data', 'folder', 'Datenablage', '', `
    <div class="col" style="gap:8px">
      <div class="row st-path">${icon('table')}<span class="grow">Datenbank, Einstellungen und verschlüsselte Zugangsdaten</span><code class="code">~/.config/conpost/conpost.db</code></div>
      <div class="row st-path">${icon('images')}<span class="grow">Mediathek (Bilder und Videos)</span><code class="code">~/.local/share/conpost/media</code></div>
      <div class="row st-path">${icon('file')}<span class="grow">Vorschaubilder und Server-Protokoll</span><code class="code">~/.cache/conpost</code></div>
    </div>
  `, 5)}

  <div class="card st-sec st-log reveal" style="--i:6">
    <div class="card-head"><h3>${icon('activity')}Verlauf</h3><span class="sub">Was Conpost zuletzt gemacht hat</span><div class="right"><button class="icon-btn small" id="stLogReload" data-tip="Neu laden">${icon('refresh')}</button></div></div>
    <div class="list st-loglist" id="stLog"><div class="skeleton" style="height:120px"></div></div>
  </div>
  </div>`;
  loadLog();
}

async function loadLog() {
  const box = root.querySelector('#stLog');
  try {
    const list = await api('/api/activity?limit=200');
    if (!list.length) { box.innerHTML = '<div class="muted" style="padding:20px;text-align:center">Noch keine Einträge.</div>'; return; }
    box.innerHTML = list.map((a) => {
      const [ic, c, l] = KIND[a.kind] || ['info', 'var(--text-3)', a.kind];
      return `<div class="list-item"><span class="st-kind" style="--c:${c}" data-tip="${esc(l)}">${icon(ic)}</span>
        ${a.platform ? pf(a.platform, 's') : ''}<span class="grow">${esc(a.text)}</span><span class="muted small-t" data-tip="${esc(dateTime(a.at))}" style="flex:none">${esc(relTime(a.at))}</span></div>`;
    }).join('');
  } catch (e) { box.innerHTML = `<div class="muted">${esc(e.message)}</div>`; }
}

function bind() {
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-th]');
    if (t) {
      try { await save({ theme: t.dataset.th }, 'Thema übernommen'); window.conpostApplyTheme?.(); render(); } catch (err) { toastError(err); }
      return;
    }
    const p = e.target.closest('[data-pal]');
    if (p) {
      try { await save({ palette: p.dataset.pal }, 'Farbwelt übernommen'); window.conpostApplyTheme?.(); render(); } catch (err) { toastError(err); }
      return;
    }
    if (e.target.closest('#stKeyDel')) {
      if (!(await confirmDialog('Den gespeicherten Claude-API-Schlüssel entfernen? KI-Funktionen sind danach aus.', { ok: 'Entfernen', danger: true }))) return;
      try { await save({ aiKeyClear: true }, 'Schlüssel entfernt'); await loadState(); render(); } catch (err) { toastError(err); }
    }
    if (e.target.closest('#stAiSave')) {
      const b = e.target.closest('#stAiSave');
      busy(b, true, 'Speichern …');
      try {
        const key = root.querySelector('#stKey').value.trim();
        await save({ aiKey: key, aiModel: root.querySelector('#stModel').value, aiTone: root.querySelector('#stTone').value.trim() }, 'KI-Einstellungen gespeichert');
        await loadState();
        render();
      } catch (err) { toastError(err); busy(b, false); }
    }
    if (e.target.closest('#stPubSave')) {
      const pub = root.querySelector('#stPub').value.trim().replace(/\/+$/, '');
      const oa = root.querySelector('#stOauth').value.trim().replace(/\/+$/, '');
      for (const [v, n] of [[pub, 'Öffentliche Medien-Adresse'], [oa, 'Rückkehr-Adresse']]) {
        if (v && !/^https?:\/\/[^\s]+$/i.test(v)) { toast(`${n}: bitte eine vollständige Adresse mit http(s):// eingeben.`, 'warn'); return; }
      }
      try {
        await save({ defaultHashtags: root.querySelector('#stTags').value.trim(), signature: root.querySelector('#stSig').value.trim(), publicBaseUrl: pub, oauthBaseUrl: oa });
        const { loadPlatforms } = await import('../store.js');
        await loadPlatforms(true);
      } catch (err) { toastError(err); }
    }
    if (e.target.closest('#stMhSave')) {
      const url = root.querySelector('#stMhUrl').value.trim().replace(/\/+$/, '');
      if (url && !/^https:\/\/[^\s]+$/i.test(url)) { toast('Öffentliche Adresse: bitte eine vollständige Adresse mit https:// eingeben.', 'warn'); return; }
      const b = e.target.closest('#stMhSave');
      busy(b, true, 'Speichern …');
      try {
        await save({ sftpHost: root.querySelector('#stMhHost').value.trim(), sftpPort: root.querySelector('#stMhPort').value.trim() || '22', sftpUser: root.querySelector('#stMhUser').value.trim(), sftpPass: root.querySelector('#stMhPass').value, sftpBaseUrl: url }, 'Medienablage gespeichert');
        render();
      } catch (err) { toastError(err); busy(b, false); }
    }
    if (e.target.closest('#stMhTest')) {
      const b = e.target.closest('#stMhTest');
      busy(b, true, 'Prüfe …');
      try {
        const r = await api('/api/settings/mediahost-test', { method: 'POST' });
        if (r.ok) toast('Medienablage funktioniert: hochladen, abrufen und löschen geklappt', 'ok', 4000);
        else toast(r.error, 'bad', 8000);
      } catch (err) { toastError(err); }
      busy(b, false);
    }
    if (e.target.closest('#stMhDel')) {
      if (!(await confirmDialog('Die gespeicherten Zugangsdaten der Medienablage entfernen? Instagram und Threads können danach keine Bilder und Videos mehr veröffentlichen.', { ok: 'Entfernen', danger: true }))) return;
      try { await save({ sftpClear: true }, 'Medienablage entfernt'); render(); } catch (err) { toastError(err); }
    }
    if (e.target.closest('#stLogReload')) loadLog();
  });
  root.addEventListener('change', async (e) => {
    const id = e.target.id;
    try {
      if (id === 'stAnim') { await save({ animations: e.target.checked }, e.target.checked ? 'Animationen an' : 'Animationen aus'); window.conpostApplyTheme?.(); }
      if (id === 'stStats') await save({ statsIntervalMin: Number(e.target.value) });
      if (id === 'stComments') await save({ commentsIntervalMin: Number(e.target.value) });
      if (id === 'stDemo') {
        const on = e.target.checked;
        e.target.disabled = true;
        toast(on ? 'Beispieldaten werden angelegt …' : 'Beispieldaten werden entfernt …', 'info', 2000);
        await api('/api/demo', { method: 'POST', body: { on } });
        toast(on ? 'Beispieldaten eingeschaltet' : 'Beispieldaten entfernt', 'ok');
        await window.conpostRefresh?.();
      }
    } catch (err) { toastError(err); }
  });
}

export default {
  title: 'Einstellungen',
  sub: 'Darstellung, KI, Veröffentlichen und Abgleich',

  async render(view) {
    await loadState();
    root = document.createElement('div');
    view.innerHTML = '';
    view.append(root);
    render();
    bind();
  },
};
