// Übersicht – alles auf einen Blick
import { api, icon, esc, pf, avatar, compact, num, signed, relTime, timeOnly, toast, toastError, animateCounters, debounce, PF_CHART, PF_NAMES, status, busy } from '../ui.js';
import { lineChart, donut, sparkline, heatmap, animateRings } from '../charts.js';
import { panorama } from '../panorama.js';
import { platformSeries, visibleRange } from '../metrics.js';

let root = null;
let days = 30;
let request = 0;
const hidden = new Set();
let data = null;
let metric = 'followers';
const DAY_KEY = 'conpost-dash-days';
try { const saved = Number(localStorage.getItem(DAY_KEY)); if ([7, 30, 90].includes(saved)) days = saved; } catch {}

const greeting = () => {
  const h = new Date().getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 14) return 'Schönen Mittag';
  if (h < 18) return 'Guten Tag';
  return 'Guten Abend';
};

const ACT_ICON = { publish: 'send', error: 'alert', comment: 'message', reply: 'reply', sync: 'refresh', import: 'import', account: 'plug', rule: 'bot' };
const SENT = { positive: ['smile', 'up'], negative: ['frown', 'down'], question: ['help', ''], neutral: ['meh', ''] };

function kpi(i, { label, ico, value, fmt = 'compact', foot = '', delta = null, spark = null, color }) {
  return `<div class="card kpi reveal" style="--i:${i};--k-color:${color}">
    <div class="k-top"><span class="k-ico">${icon(ico)}</span>${esc(label)}</div>
    <div class="k-val counter" ${value == null ? '' : `data-count="${value}"`} data-fmt="${fmt}">${value == null ? '–' : '0'}</div>
    <div class="k-foot">${delta != null ? `<span class="k-delta ${delta >= 0 ? 'up' : 'down'}">${icon(delta >= 0 ? 'trend' : 'trend-down')}${esc(signed(delta))}</span>` : ''}<span>${foot}</span></div>
    ${spark ? `<div class="k-spark">${sparkline(spark, { color })}</div>` : ''}
  </div>`;
}

function emptyState() {
  return `<div class="card dash-welcome reveal">
    <div class="dw-art">${['instagram', 'tiktok', 'youtube', 'facebook', 'pinterest', 'linkedin'].map((p, i) => `<span class="dw-orb" style="--k:${i}">${pf(p, 'l', false)}</span>`).join('')}<img src="/assets/conpost-icon.svg" alt="" class="dw-logo"></div>
    <div class="dw-text">
      <h2>Willkommen bei <span class="grad-text">Conpost</span></h2>
      <p class="dim">Verbinde deine Social-Media-Kanäle, um hier Follower, Reichweite, geplante Beiträge und Kommentare auf einen Blick zu sehen.</p>
      <div class="row wrap" style="margin-top:18px">
        <button class="btn primary" data-act="accounts">${icon('plug')}<span>Kanäle verbinden</span></button>
        <button class="btn" data-act="demo">${icon('sparkles')}<span>Beispieldaten ansehen</span></button>
        <button class="btn ghost" data-act="compose">${icon('plus')}<span>Beitrag erstellen</span></button>
      </div>
    </div>
  </div>`;
}

function drawTrend() {
  const groups = platformSeries(data.accounts, metric, data.daily.length);
  const series = Array.from(groups, ([id, values]) => ({
    id, values, name: PF_NAMES[id] || id, color: PF_CHART[id] || 'var(--a2)',
  })).filter(s => s.values.some(v => v != null));
  if (series.every(s => hidden.has(s.id))) hidden.clear();
  const range = visibleRange(data.daily.map(d => d.day), series.filter(s => !hidden.has(s.id)));
  const main = root.querySelector('#dashMain');
  lineChart(main, { ...range, height: 224, yZero: true });
  root.querySelector('#dashLegend').innerHTML = series.map(s =>
    `<button data-series="${esc(s.id)}" aria-pressed="${!hidden.has(s.id)}"><i class="lg" style="background:${s.color}"></i>${esc(s.name)}</button>`).join('');
}

function drawCharts() {
  if (!root || !data?.accounts.length || !root.querySelector('#dashMain')) return;
  drawTrend();
  const items = data.byPlatform.map(p => ({
    label: PF_NAMES[p.platform] || p.platform, value: p.followers, color: PF_CHART[p.platform] || 'var(--a2)',
  })).sort((a, b) => b.value - a.value);
  donut(root.querySelector('#dashDonut'), items, { centerLabel: 'Follower', size: 142, thickness: 15 });
  heatmap(root.querySelector('#dashHeat'), data.heatmap);
}

function upcomingHtml() {
  if (!data.upcoming.length) return `<div class="empty" style="padding:24px">${icon('calendar')}<p style="margin:8px 0 12px">Nichts geplant.</p><button class="btn small" data-act="compose">${icon('plus')}<span>Beitrag planen</span></button></div>`;
  return `<div class="timeline">${data.upcoming.map((p, i) => {
    const th = (p.previewItems || p.mediaItems)?.[0]?.thumbUrl;
    const plats = [...new Set((p.targets || []).map((t) => t.platform))];
    return `<div class="tl-item reveal" style="--i:${i}" data-post="${p.id}">
      <div class="tl-time"><b>${esc(timeOnly(p.scheduled_at))}</b><span>${esc(relTime(p.scheduled_at))}</span></div>
      <div class="tl-dot"></div>
      <div class="tl-body">
        <span class="thumb s">${th ? `<img src="${esc(th)}" alt="" loading="lazy">` : icon('text')}</span>
        <div class="grow" style="min-width:0"><div class="ellipsis"><b>${esc(p.title || (p.caption || '').slice(0, 60) || 'Ohne Titel')}</b></div>
          <div class="row" style="gap:4px;margin-top:3px">${plats.map((x) => pf(x, 's')).join('')}${status(p.status)}</div></div>
      </div></div>`;
  }).join('')}</div>`;
}

function topPostsHtml() {
  if (!data.topPosts.length) return `<p class="muted" style="margin:0">Noch keine veröffentlichten Beiträge in diesem Zeitraum.</p>`;
  const max = Math.max(1, ...data.topPosts.map((t) => t.score || 0));
  return `<div class="list">${data.topPosts.map((t, i) => `<div class="list-item top-post reveal" style="--i:${i}">
    <span class="tp-rank">${i + 1}</span>
    <span class="thumb s">${t.thumb ? `<img src="${esc(t.thumb)}" alt="" loading="lazy">` : icon('image')}</span>
    <div class="grow" style="min-width:0">
      <div class="row" style="gap:6px">${pf(t.platform, 's')}<b class="ellipsis">${esc(t.title || (t.caption || '').slice(0, 50) || 'Beitrag')}</b></div>
      <div class="tp-stats muted small-t">${icon('eye')} ${compact(t.views)} ${icon('heart')} ${compact(t.likes)} ${icon('message')} ${compact(t.comments)} ${icon('share')} ${compact(t.shares)}</div>
      <div class="progress" style="height:5px;margin-top:6px"><span style="width:0" data-w="${Math.round(((t.score || 0) / max) * 100)}%"></span></div>
    </div>
    ${t.remote_url ? `<a class="icon-btn small plain" href="${esc(t.remote_url)}" target="_blank" data-tip="Beitrag öffnen">${icon('external')}</a>` : ''}
  </div>`).join('')}</div>`;
}

function commentsHtml() {
  if (!data.recentComments.length) return `<p class="muted" style="margin:0">Keine offenen Kommentare.</p>`;
  return `<div class="list">${data.recentComments.map((c, i) => {
    const [si, sc] = SENT[c.sentiment] || SENT.neutral;
    return `<div class="list-item dash-comment reveal" style="--i:${i}" data-act="inbox">
      ${avatar({ name: c.author, avatar: c.author_avatar, platform: c.platform }, 's')}
      <div class="grow" style="min-width:0"><div class="row" style="gap:6px"><b class="ellipsis">${esc(c.author || 'Unbekannt')}</b><span class="muted small-t">${esc(relTime(c.created_at))}</span>${c.status === 'new' ? '<span class="badge" style="height:16px;min-width:0;font-size:10px">neu</span>' : ''}</div>
        <div class="dim small-t clamp2">${esc(c.text)}</div></div>
      <span class="${sc}" data-tip="${{ positive: 'positiv', negative: 'negativ', question: 'Frage', neutral: 'neutral' }[c.sentiment] || 'neutral'}">${icon(si)}</span>
    </div>`;
  }).join('')}</div>`;
}

function activityHtml() {
  if (!data.activity.length) return `<p class="muted" style="margin:0">Noch keine Aktivität.</p>`;
  return `<div class="activity">${data.activity.map((a, i) => `<div class="act-item reveal ${a.kind}" style="--i:${i}">
    <span class="act-ico">${a.platform ? pf(a.platform, 's', false) : icon(ACT_ICON[a.kind] || 'activity')}</span>
    <div class="grow" style="min-width:0"><div class="small-t clamp2">${esc(a.text)}</div><div class="muted" style="font-size:11.5px">${esc(relTime(a.at))}</div></div>
  </div>`).join('')}</div>`;
}

function accountCards() {
  return data.accounts.map((a, i) => {
    const color = PF_CHART[a.platform] || 'var(--a2)';
    return `<button class="card hover acc-card reveal" style="--i:${i};--pc:${color}" data-account="${a.id}">
      <div class="row">${avatar(a)}<div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(a.name || a.handle)}</b><span class="muted small-t ellipsis" style="display:block">${esc(a.handle ? '@' + String(a.handle).replace(/^@/, '') : PF_NAMES[a.platform])}</span></div>
        ${a.status !== 'ok' ? `<span class="status failed" data-tip="${esc(a.status_text || '')}">Prüfen</span>` : ''}</div>
      <div class="acc-num"><b ${a.followers == null ? '' : `data-count="${a.followers}"`} data-fmt="compact">${a.followers == null ? '–' : '0'}</b><span class="muted small-t">Follower</span>
        ${a.followersDelta != null ? `<span class="k-delta ${a.followersDelta >= 0 ? 'up' : 'down'} small-t">${esc(signed(a.followersDelta))}</span>` : ''}</div>
      <div class="acc-spark">${sparkline(a.series.followers, { color, height: 46 })}</div>
      <div class="row muted small-t"><span>${icon('send')} ${a.posts} ${a.posts === 1 ? 'Beitrag' : 'Beiträge'}</span><span style="margin-left:auto">${icon('chevron-right')}</span></div>
    </button>`;
  }).join('');
}

function render() {
  if (!root) return;
  if (!data.accounts.length) {
    root.innerHTML = emptyState();
    return;
  }
  const t = data.totals, c = data.counts;
  const hasFollowers = data.accounts.some(a => a.followers != null);
  const name = data.accounts[0].name || '';
  const date = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const spark = key => data.daily.map((d, i) => data.accounts.some(a => a.series[key][i] != null) ? d[key] : null);
  const quick = (act, symbol, n, label) => `<button data-act="${act}">${icon(symbol)} <b>${num(n)}</b> ${label}</button>`;
  root.innerHTML = `
  <div class="dash-hero card reveal">
    ${panorama}
    <div class="hero-copy">
      <div class="dash-date">${date}</div>
      <h2>${greeting()}${name ? `, ${esc(name)}` : ''}</h2>
      <div class="quick-actions">
        ${quick('calendar', 'calendar', c.scheduled + c.queued, 'geplant')}
        ${c.queued ? quick('queue', 'queue', c.queued, 'davon in der Warteschlange') : ''}
        ${quick('draft', 'edit', c.drafts, c.drafts === 1 ? 'Entwurf' : 'Entwürfe')}
        ${quick('inbox', 'messages', c.newComments, c.newComments === 1 ? 'neuer Kommentar' : 'neue Kommentare')}
      </div>
    </div>
  </div>
  ${c.failed ? `<div class="notice bad mt reveal" style="--i:1">${icon('alert')}<div class="grow"><b>${c.failed} ${c.failed === 1 ? 'Beitrag ist' : 'Beiträge sind'} fehlgeschlagen oder nur teilweise veröffentlicht.</b><div class="small-t dim">Sieh dir die Fehlermeldungen an und versuche es erneut.</div></div><button class="btn small" data-act="problems">Ansehen</button></div>` : ''}
  <div class="grid dash-kpis mt">
    ${kpi(0, { label: 'Follower gesamt', ico: 'users', value: hasFollowers ? t.followers : null, delta: hasFollowers ? t.followersDelta : null, foot: `in ${days} Tagen`, spark: spark('followers'), color: 'var(--a1)' })}
    ${kpi(1, { label: 'Reichweite', ico: 'globe', value: t.reach, foot: `Letzte ${days} Tage`, spark: spark('reach'), color: 'var(--a2)' })}
    ${kpi(2, { label: 'Aufrufe', ico: 'eye', value: t.views, foot: `${compact(t.interactions)} Interaktionen`, color: 'var(--a4)' })}
    ${kpi(3, { label: 'Interaktionsrate', ico: 'heart', value: t.engagementRate, fmt: 'pct', foot: `${compact(t.likes)} Likes · ${compact(t.comments)} Kommentare`, color: 'var(--a3)' })}
  </div>

  <div class="grid dash-row mt">
    <div class="card trend-card reveal" style="--i:2">
      <div class="card-head"><h3>${icon('trend')}Entwicklung</h3>
        <div class="right"><div class="seg" id="metricSeg">
          <button data-m="followers" aria-pressed="${metric === 'followers'}" class="${metric === 'followers' ? 'on' : ''}">Follower-Zuwachs</button>
          <button data-m="reach" aria-pressed="${metric === 'reach'}" class="${metric === 'reach' ? 'on' : ''}">Reichweite</button>
          <button data-m="engagement" aria-pressed="${metric === 'engagement'}" class="${metric === 'engagement' ? 'on' : ''}">Interaktionen</button></div></div></div>
      <div id="dashMain"></div>
      <div class="legend" id="dashLegend" style="margin-top:12px"></div>
    </div>
    <div class="card reveal" style="--i:3">
      <div class="card-head"><h3>${icon('target')}Follower je Plattform</h3></div>
      <div id="dashDonut"></div>
    </div>
  </div>

  <div class="card-head mt" style="margin-bottom:10px"><h3>${icon('plug')}Deine Kanäle</h3><div class="right"><button class="btn small ghost" data-act="accounts">${icon('plus')}<span>Kanal hinzufügen</span></button></div></div>
  <div class="grid acc-grid">${accountCards()}</div>

  <div class="grid g3 mt">
    <div class="card reveal" style="--i:4"><div class="card-head"><h3>${icon('clock')}Als Nächstes geplant</h3><div class="right"><button class="btn tiny ghost" data-act="calendar">Alle</button></div></div>${upcomingHtml()}</div>
    <div class="card reveal" style="--i:5"><div class="card-head"><h3>${icon('crown')}Top-Beiträge</h3><button class="btn tiny ghost right" data-act="published">${num(c.published)} veröffentlicht · ${days} Tage</button></div>${topPostsHtml()}</div>
    <div class="card reveal" style="--i:6"><div class="card-head"><h3>${icon('messages')}Neueste Kommentare</h3><div class="right"><button class="btn tiny ghost" data-act="inbox">Posteingang</button></div></div>${commentsHtml()}</div>
  </div>

  <div class="grid dash-row2 mt">
    <div class="card reveal" style="--i:7"><div class="card-head"><h3>${icon('flame')}Beste Posting-Zeiten</h3><span class="sub right">Ø Interaktionen je Wochentag und Uhrzeit</span></div><div id="dashHeat"></div></div>
    <div class="card reveal" style="--i:8"><div class="card-head"><h3>${icon('activity')}Aktivität</h3></div>${activityHtml()}</div>
  </div>`;
  animateCounters(root);
  animateRings(root);
  requestAnimationFrame(() => setTimeout(() => root?.querySelectorAll('[data-w]').forEach((s) => (s.style.width = s.dataset.w)), 80));
  drawCharts();
}

async function load() {
  if (!root) return;
  const version = ++request;
  try {
    const result = await api(`/api/stats/overview?days=${days}`);
    if (version !== request || !root) return;
    data = result;
    render();
  } catch (e) {
    if (version === request && root) root.innerHTML = `<div class="card"><h3>Übersicht konnte nicht geladen werden</h3><p class="muted">${esc(e.message)}</p></div>`;
  }
}
const reload = debounce(load, 600);

function onClick(e) {
  const a = e.target.closest('[data-act],[data-account],[data-post],[data-m],[data-series]');
  if (!a || !root.contains(a)) return;
  if (a.dataset.series) {
    const id = a.dataset.series;
    if (hidden.has(id)) hidden.delete(id);
    else if (root.querySelectorAll('[data-series][aria-pressed=true]').length > 1) hidden.add(id);
    else hidden.clear();
    drawTrend();
    root.querySelector(`[data-series="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (a.dataset.m) {
    metric = a.dataset.m;
    hidden.clear();
    root.querySelectorAll('#metricSeg button').forEach(b => {
      b.classList.toggle('on', b === a);
      b.setAttribute('aria-pressed', String(b === a));
    });
    drawTrend();
    return;
  }
  if (a.dataset.account) return window.conpostGo('analytics', { account: a.dataset.account });
  if (a.dataset.post) return window.conpostCompose({ id: Number(a.dataset.post) });
  const act = a.dataset.act;
  if (act === 'accounts') window.conpostGo('accounts');
  else if (act === 'queue') window.conpostGo('queue');
  else if (act === 'published') window.conpostGo('posts', { status: 'published' });
  else if (act === 'draft') window.conpostGo('posts', { status: 'draft' });
  else if (act === 'calendar') window.conpostGo('calendar');
  else if (act === 'inbox') window.conpostGo('inbox');
  else if (act === 'problems') window.conpostGo('posts', { status: 'problems' });
  else if (act === 'compose') window.conpostCompose();
  else if (act === 'demo') {
    busy(a, true, 'Wird vorbereitet …');
    api('/api/demo', { method: 'POST', body: { on: true } })
      .then(() => { toast('Beispieldaten eingeschaltet', 'ok'); return window.conpostRefresh(); })
      .catch((err) => { toastError(err); busy(a, false); });
  }
}

export default {
  title: 'Übersicht',
  sub: '',
  async render(viewEl) {
    root = viewEl;
    root.innerHTML = `<div class="grid dash-kpis">${Array.from({ length: 4 }, () => '<div class="skeleton" style="height:130px"></div>').join('')}</div><div class="skeleton mt" style="height:340px"></div>`;
    root.onclick = onClick;
    await load();
  },
  actions(el) {
    el.innerHTML = `<div class="seg">${[7, 30, 90].map((d) => `<button data-d="${d}" aria-pressed="${d === days}" class="${d === days ? 'on' : ''}">${d} Tage</button>`).join('')}</div>`;
    el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
      days = Number(b.dataset.d);
      try { localStorage.setItem(DAY_KEY, String(days)); } catch {}
      el.querySelectorAll('[data-d]').forEach(x => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      load();
    }));
  },
  destroy() { request++; hidden.clear(); data = null; if (root) root.onclick = null; root = null; },
  onEvent(e) { if (['stats', 'post', 'comments', 'comment', 'accounts', 'target'].includes(e.type)) reload(); },
  onResize() { drawCharts(); },
};
