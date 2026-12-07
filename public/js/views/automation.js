// Automatik – Auto-Antwort-Regeln und Automatik-Schalter
import { api, esc, icon, pf, toast, toastError, modal, confirmDialog, empty, busy, num, PF_NAMES, animateCounters } from '../ui.js';
import { store, loadPlatforms, loadState } from '../store.js';

const MATCH = {
  keywords: 'enthält Schlagwörter',
  question: 'ist eine Frage',
  positive: 'ist positiv (Lob)',
  negative: 'ist negativ (Kritik)',
  any: 'jeder Kommentar',
};
const ACTION = {
  reply: { label: 'Mit Vorlage antworten', icon: 'reply', color: 'var(--a2)' },
  ai_reply: { label: 'KI-Antwort schreiben', icon: 'sparkles', color: 'var(--a3)' },
  hide: { label: 'Ausblenden', icon: 'eye', color: 'var(--bad)' },
  mark_done: { label: 'Als erledigt markieren', icon: 'check-circle', color: 'var(--ok)' },
};
const PRESETS = [
  { label: 'Danke bei Lob', icon: 'heart', rule: { name: 'Danke bei Lob', match_type: 'positive', action: 'reply', reply_text: 'Danke dir, {name}! Freut mich riesig!', delay_min: 5 } },
  { label: 'Preis-Fragen → DM', icon: 'message', rule: { name: 'Preis-Fragen per DM', match_type: 'keywords', keywords: ['preis', 'kosten', 'kostet', 'price'], action: 'reply', reply_text: 'Hey {name}, ich schicke dir alle Infos per Direktnachricht', delay_min: 2 } },
  { label: 'Spam ausblenden', icon: 'shield', rule: { name: 'Spam ausblenden', match_type: 'keywords', keywords: ['follow me', 'check my profile', 'gratis follower', 'dm for promo', 'crypto'], action: 'hide', delay_min: 0 } },
  { label: 'Alle Fragen mit KI beantworten', icon: 'sparkles', rule: { name: 'Fragen mit KI beantworten', match_type: 'question', action: 'ai_reply', reply_text: '', delay_min: 10 } },
];

let root = null;
let rules = [];

function describe(r) {
  let cond;
  if (r.match_type === 'keywords') {
    const k = (r.keywords || []).map((x) => `„${esc(x)}“`);
    cond = k.length ? `Wenn ein Kommentar ${k.length > 1 ? k.slice(0, -1).join(', ') + ' oder ' + k.slice(-1) : k[0]} enthält` : 'Wenn ein Kommentar (noch keine Schlagwörter) enthält';
  } else if (r.match_type === 'question') cond = 'Wenn ein Kommentar eine Frage ist';
  else if (r.match_type === 'positive') cond = 'Wenn ein Kommentar positiv ist';
  else if (r.match_type === 'negative') cond = 'Wenn ein Kommentar negativ ist';
  else cond = 'Bei jedem neuen Kommentar';
  const plats = r.platforms?.length ? ` auf ${r.platforms.map((p) => PF_NAMES[p] || p).join(', ')}` : '';
  return `${cond}${plats}${r.delay_min ? `, nach ${r.delay_min} Min.` : ''} …`;
}

function ruleCard(r, i) {
  const a = ACTION[r.action] || ACTION.reply;
  return `<div class="card au-rule reveal ${r.active ? '' : 'off'}" style="--i:${i}" data-id="${r.id}">
    <div class="row">
      <span class="au-ico" style="--c:${a.color}">${icon(a.icon)}</span>
      <div class="grow">
        <h3 class="ellipsis">${esc(r.name)}</h3>
        <div class="dim small-t">${describe(r)}</div>
      </div>
      <label class="switch" data-tip="${r.active ? 'Aktiv' : 'Pausiert'}"><input type="checkbox" data-toggle ${r.active ? 'checked' : ''}><span></span></label>
    </div>
    <div class="au-then"><span class="muted small-t">… dann</span> <b style="color:${a.color}">${a.label}</b>${r.reply_text && r.action !== 'hide' && r.action !== 'mark_done' ? `<div class="au-tpl">${r.action === 'ai_reply' ? icon('sparkles') + ' Hinweis: ' : ''}${esc(r.reply_text)}</div>` : ''}</div>
    <div class="row au-foot">
      <div class="row" style="gap:4px">${r.platforms?.length ? r.platforms.map((p) => pf(p, 's')).join('') : '<span class="tag">Alle Kanäle</span>'}</div>
      <span class="grow"></span>
      <span class="tag" data-tip="So oft wurde die Regel angewendet">${icon('zap')}${num(r.hits)} Treffer</span>
      <button class="icon-btn small plain" data-edit data-tip="Bearbeiten">${icon('edit')}</button>
      <button class="icon-btn small plain" data-del data-tip="Löschen">${icon('trash')}</button>
    </div>
  </div>`;
}

async function load() {
  rules = await api('/api/rules');
  const replied = await api('/api/comments?status=replied').catch(() => []);
  const byRule = replied.filter((c) => c.replied_by === 'rule').length;
  const byAi = replied.filter((c) => c.replied_by === 'ai').length;
  const s = store.state.settings;
  root.innerHTML = `
    <div class="card au-hero glow reveal">
      <div class="au-hero-bg"></div>
      <div class="row wrap" style="gap:20px;position:relative">
        <div class="au-bot">${icon('bot')}</div>
        <div class="grow" style="min-width:240px">
          <h2 style="font-size:22px">Dein Autopilot</h2>
          <p class="dim" style="margin:4px 0 0">Conpost holt alle ${s.commentsIntervalMin || 10} Minuten neue Kommentare und wendet deine Regeln an. Geplante Beiträge gehen pünktlich raus.</p>
        </div>
        <div class="col au-switches">
          ${[['autoReplyEnabled', 'Auto-Antworten aktiv', 'reply'], ['queueEnabled', 'Warteschlange automatisch posten', 'queue'], ['recycleEvergreen', 'Immergrüne Inhalte wiederverwenden', 'recycle']].map(([k, l, ic]) => `
            <label class="row au-sw">${icon(ic)}<span class="grow">${l}</span><span class="switch"><input type="checkbox" data-set="${k}" ${s[k] ? 'checked' : ''}><span></span></span></label>`).join('')}
        </div>
      </div>
    </div>
    <div class="grid g4 mt">
      ${[['Regeln aktiv', rules.filter((r) => r.active).length, 'sliders', 'var(--a1)'], ['Treffer gesamt', rules.reduce((a, r) => a + (r.hits || 0), 0), 'zap', 'var(--a4)'], ['Per Regel beantwortet', byRule, 'reply', 'var(--a2)'], ['Per KI beantwortet', byAi, 'sparkles', 'var(--a3)']]
        .map(([l, v, ic, c], i) => `<div class="card kpi reveal" style="--i:${i + 1}"><div class="k-top"><span class="k-ico" style="background:${c}">${icon(ic)}</span>${l}</div><div class="k-val" data-count="${v}">0</div></div>`).join('')}
    </div>
    <div class="card mt reveal" style="--i:5">
      <div class="card-head"><h3>${icon('wand')}Schnell anlegen</h3><span class="sub">Vorlagen – danach anpassbar</span></div>
      <div class="row wrap">${PRESETS.map((p, i) => `<button class="chip" data-preset="${i}">${icon(p.icon)}${esc(p.label)}</button>`).join('')}</div>
    </div>
    <div class="row mt mb"><h3 style="font-size:18px">Regeln</h3><span class="badge soft">${rules.length}</span><span class="grow"></span><button class="btn primary small" data-new>${icon('plus')}<span>Neue Regel</span></button></div>
    ${rules.length ? `<div class="grid g2">${rules.map(ruleCard).join('')}</div>` : `<div class="card">${empty('bot', 'Noch keine Regeln', 'Lege eine Regel an, damit Conpost Kommentare automatisch beantwortet, ausblendet oder erledigt.', `<button class="btn primary" data-new>${icon('plus')}<span>Erste Regel anlegen</span></button>`)}</div>`}
    <div class="card mt au-how reveal">
      <div class="card-head"><h3>${icon('info')}So arbeitet die Automatik</h3></div>
      <div class="grid g3">
        <div class="au-step"><span>1</span><div><b>Abholen</b><p>Alle ${s.commentsIntervalMin || 10} Minuten holt Conpost neue Kommentare von allen verbundenen Kanälen, die das anbieten.</p></div></div>
        <div class="au-step"><span>2</span><div><b>Prüfen</b><p>Regeln werden von oben nach unten geprüft. Je Kommentar greift höchstens eine Regel. Berücksichtigt werden nur Kommentare der letzten 3 Tage.</p></div></div>
        <div class="au-step"><span>3</span><div><b>Handeln</b><p>Antwort mit Vorlage oder KI, ausblenden oder erledigen. Alles steht im Verlauf (Einstellungen) und im Posteingang.</p></div></div>
      </div>
      ${!store.state.ai ? `<div class="notice warn mt">${icon('sparkles')}<div>KI-Antworten brauchen einen Claude-API-Schlüssel in den <a href="#/settings">Einstellungen</a>. Ohne Schlüssel werden KI-Regeln übersprungen.</div></div>` : ''}
    </div>`;
  animateCounters(root);
}

function ruleDialog(rule = {}) {
  const r = { name: '', platforms: [], match_type: 'keywords', keywords: [], action: 'reply', reply_text: '', delay_min: 0, active: true, ...rule };
  const plats = store.platforms.order.filter((p) => store.platforms.platforms[p].features?.comments);
  const m = modal({
    title: r.id ? 'Regel bearbeiten' : 'Neue Regel',
    size: 'wide',
    body: `<div class="col" style="gap:16px">
      <div class="field"><label>Name</label><input class="input" id="rName" value="${esc(r.name)}" placeholder="z. B. Danke bei Lob"></div>
      <div class="field"><label>Kanäle <span class="muted">(keiner ausgewählt = alle)</span></label>
        <div class="row wrap" id="rPlats">${plats.map((p) => `<button class="chip ${r.platforms.includes(p) ? 'on' : ''}" data-p="${p}">${pf(p, 's', false)}${esc(PF_NAMES[p] || p)}</button>`).join('')}</div></div>
      <div class="grid g2">
        <div class="field"><label>Wenn ein Kommentar …</label><select class="select" id="rMatch">${Object.entries(MATCH).map(([k, l]) => `<option value="${k}" ${r.match_type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>… dann</label><select class="select" id="rAction">${Object.entries(ACTION).map(([k, a]) => `<option value="${k}" ${r.action === k ? 'selected' : ''}>${a.label}</option>`).join('')}</select></div>
      </div>
      <div class="field" id="rKwBox"><label>Schlagwörter <span class="muted">(Enter zum Hinzufügen, Groß-/Kleinschreibung egal)</span></label>
        <div class="au-kw" id="rKw"><input id="rKwIn" placeholder="Schlagwort eingeben …"></div></div>
      <div class="field" id="rTplBox"><label id="rTplLabel">Antwortvorlage</label>
        <textarea class="textarea" id="rTpl" style="min-height:80px">${esc(r.reply_text)}</textarea>
        <span class="hint" id="rTplHint">Platzhalter: <span class="kbd">{name}</span> Vorname, <span class="kbd">{handle}</span> @Benutzername</span></div>
      <div class="grid g2">
        <div class="field"><label>Verzögerung (Minuten)</label><input class="input" type="number" min="0" max="1440" id="rDelay" value="${Number(r.delay_min) || 0}"><span class="hint">Wirkt natürlicher, wenn nicht sofort geantwortet wird.</span></div>
        <div class="field"><label>Aktiv</label><label class="row" style="height:40px"><span class="switch"><input type="checkbox" id="rActive" ${r.active ? 'checked' : ''}><span></span></span><span class="dim">Regel sofort anwenden</span></label></div>
      </div>
      <div class="au-test">
        <div class="label">Beispielkommentar testen</div>
        <div class="row"><input class="input grow" id="rTest" placeholder="z. B. Was kostet das?"><button class="btn" id="rTestBtn">${icon('target')}<span>Testen</span></button></div>
        <div id="rTestOut" class="small-t" style="min-height:20px;margin-top:6px"></div>
      </div>
    </div>`,
    foot: `<button class="btn" data-close>Abbrechen</button><button class="btn primary" id="rSave">${icon('save')}<span>Speichern</span></button>`,
  });
  const q = (s) => m.el.querySelector(s);
  const kws = [...(r.keywords || [])];
  const drawKw = () => {
    q('#rKw').querySelectorAll('.tag').forEach((t) => t.remove());
    kws.forEach((k, i) => q('#rKwIn').insertAdjacentHTML('beforebegin', `<span class="tag">${esc(k)}<button data-kdel="${i}" aria-label="entfernen">${icon('x')}</button></span>`));
  };
  drawKw();
  const addKw = () => { const v = q('#rKwIn').value.trim().replace(/,$/, ''); if (v && !kws.includes(v)) kws.push(v); q('#rKwIn').value = ''; drawKw(); };
  q('#rKwIn').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addKw(); }
    if (e.key === 'Backspace' && !e.target.value && kws.length) { kws.pop(); drawKw(); }
  });
  q('#rKwIn').addEventListener('blur', addKw);
  q('#rKw').addEventListener('click', (e) => { const b = e.target.closest('[data-kdel]'); if (b) { kws.splice(Number(b.dataset.kdel), 1); drawKw(); } else q('#rKwIn').focus(); });
  q('#rPlats').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) b.classList.toggle('on'); });
  const sync = () => {
    q('#rKwBox').hidden = q('#rMatch').value !== 'keywords';
    const a = q('#rAction').value;
    q('#rTplBox').hidden = a === 'hide' || a === 'mark_done';
    q('#rTplLabel').textContent = a === 'ai_reply' ? 'Zusatzhinweis für die KI (optional)' : 'Antwortvorlage';
    q('#rTplHint').innerHTML = a === 'ai_reply' ? 'Z. B. „Verweise bei Bestellungen auf den Link in der Bio“. Ton und Sprache kommen aus den Einstellungen.' : 'Platzhalter: <span class="kbd">{name}</span> Vorname, <span class="kbd">{handle}</span> @Benutzername';
    q('#rTpl').placeholder = a === 'ai_reply' ? 'Hinweis für die KI …' : 'Danke dir, {name}!';
  };
  q('#rMatch').addEventListener('change', sync);
  q('#rAction').addEventListener('change', sync);
  sync();
  const collect = () => ({
    name: q('#rName').value.trim() || 'Neue Regel',
    platforms: [...q('#rPlats').querySelectorAll('.chip.on')].map((b) => b.dataset.p),
    match_type: q('#rMatch').value,
    keywords: (addKw(), kws),
    action: q('#rAction').value,
    reply_text: q('#rTpl').value.trim(),
    delay_min: Number(q('#rDelay').value) || 0,
    active: q('#rActive').checked,
  });
  q('#rTestBtn').addEventListener('click', async () => {
    const text = q('#rTest').value.trim();
    if (!text) return;
    try {
      const res = await api('/api/rules/test', { method: 'POST', body: { rule: collect(), text } });
      q('#rTestOut').innerHTML = res.match ? `<span class="up">${icon('check-circle')} Passt – die Regel würde hier greifen.</span>` : `<span class="muted">${icon('x-circle')} Passt nicht.</span>`;
    } catch (e) { toastError(e); }
  });
  q('#rTest').addEventListener('keydown', (e) => e.key === 'Enter' && q('#rTestBtn').click());
  q('#rSave').addEventListener('click', async () => {
    const body = collect();
    if (body.action === 'reply' && !body.reply_text) { toast('Bitte eine Antwortvorlage eingeben.', 'warn'); return; }
    if (body.match_type === 'keywords' && !body.keywords.length) { toast('Bitte mindestens ein Schlagwort eingeben.', 'warn'); return; }
    busy(q('#rSave'), true, 'Speichern …');
    try {
      await api(r.id ? `/api/rules/${r.id}` : '/api/rules', { method: r.id ? 'PUT' : 'POST', body });
      toast('Regel gespeichert', 'ok');
      m.close();
      load().catch(toastError);
    } catch (e) { toastError(e); busy(q('#rSave'), false); }
  });
}

export default {
  title: 'Automatik',
  sub: 'Automatisch antworten und posten',

  async render(view) {
    await loadPlatforms();
    root = el('div');
    view.innerHTML = '';
    view.append(root);
    root.addEventListener('change', async (e) => {
      const s = e.target.closest('[data-set]');
      if (s) {
        try {
          const r = await api('/api/settings', { method: 'PUT', body: { [s.dataset.set]: s.checked } });
          store.state.settings = r.settings;
          toast(s.checked ? 'Eingeschaltet' : 'Ausgeschaltet', 'ok', 1800);
        } catch (err) { toastError(err); s.checked = !s.checked; }
      }
      const t = e.target.closest('[data-toggle]');
      if (t) {
        const r = rules.find((x) => x.id === Number(t.closest('[data-id]').dataset.id));
        try {
          await api(`/api/rules/${r.id}`, { method: 'PUT', body: { ...r, active: t.checked } });
          r.active = t.checked;
          t.closest('.au-rule').classList.toggle('off', !t.checked);
          toast(t.checked ? 'Regel aktiv' : 'Regel pausiert', 'ok', 1800);
        } catch (err) { toastError(err); t.checked = !t.checked; }
      }
    });
    root.addEventListener('click', async (e) => {
      if (e.target.closest('[data-new]')) ruleDialog();
      const p = e.target.closest('[data-preset]');
      if (p) ruleDialog({ ...PRESETS[Number(p.dataset.preset)].rule });
      const card = e.target.closest('.au-rule');
      if (!card) return;
      const r = rules.find((x) => x.id === Number(card.dataset.id));
      if (e.target.closest('[data-edit]')) ruleDialog(r);
      if (e.target.closest('[data-del]')) {
        if (await confirmDialog(`Regel „${r.name}“ wirklich löschen?`, { ok: 'Löschen', danger: true })) {
          try { await api(`/api/rules/${r.id}`, { method: 'DELETE' }); toast('Regel gelöscht', 'ok'); load().catch(toastError); } catch (err) { toastError(err); }
        }
      }
    });
    await loadState();
    await load();
  },

  actions(ta) {
    ta.innerHTML = `<button class="btn primary small" id="auNew">${icon('plus')}<span>Neue Regel</span></button>`;
    ta.querySelector('#auNew').onclick = () => ruleDialog();
  },
};

function el(tag) { return document.createElement(tag); }
