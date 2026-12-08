// Übersicht – alles auf einen Blick
import { api, icon, esc, pf, avatar, compact, num, pct, signed, relTime, dateTime, timeOnly, toast, toastError, animateCounters, debounce, PF_CHART, PF_NAMES, status, empty, busy } from '../ui.js';
import { lineChart, donut, sparkline, heatmap, animateRings } from '../charts.js';
import { store } from '../store.js';

let root = null;
let days = 30;
let data = null;
let metric = 'followers';
const DAY_KEY = 'conpost-dash-days';
try { days = Number(localStorage.getItem(DAY_KEY)) || 30; } catch {}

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

function kpi(i, { label, ico, value, fmt = 'compact', foot = '', delta = null, spark = null, color = 'var(--a2)', grad }) {
  return `<div class="card kpi reveal" style="--i:${i}">
    <div class="k-top"><span class="k-ico" ${grad ? `style="background:${grad}"` : ''}>${icon(ico)}</span>${esc(label)}</div>
    <div class="k-val counter" data-count="${value ?? ''}" data-fmt="${fmt}">${value == null ? '–' : '0'}</div>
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

function chartSeries() {
  const labels = data.daily.map((d) => d.day);
  if (metric === 'followers') {
    // Zuwachs seit Beginn des Zeitraums – so sind große und kleine Kanäle vergleichbar
    const series = data.byPlatform.map((p) => {
      const first = p.series.find((v) => v);
      return { name: PF_NAMES[p.platform] || p.platform, color: PF_CHART[p.platform] || 'var(--a2)', values: p.series.map((v) => (v && first ? v - first : null)) };
    });
    return { labels, series, yZero: true };
  }
  const key = metric === 'reach' ? 'reach' : 'engagement';
  const byP = {};
  for (const a of data.accounts) {
    const arr = (byP[a.platform] ||= labels.map(() => null));
    a.series[key].forEach((v, i) => { if (v != null) arr[i] = (arr[i] || 0) + v; });
  }
  const series = Object.entries(byP).map(([p, values]) => ({ name: PF_NAMES[p] || p, color: PF_CHART[p] || 'var(--a2)', values }));
  return { labels, series, yZero: true };
}

function drawCharts() {
  if (!root || !data || !data.accounts.length) return;
  const c = root.querySelector('#dashMain');
  if (c) {
    const { labels, series, yZero } = chartSeries();
    lineChart(c, { labels, series, height: 290, area: true, yZero });
    root.querySelector('#dashLegend').innerHTML = series.map((s) => `<span><i class="lg" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('');
  }
  const d = root.querySelector('#dashDonut');
  if (d) donut(d, data.byPlatform.map((p) => ({ label: PF_NAMES[p.platform] || p.platform, value: p.followers, color: PF_CHART[p.platform] || 'var(--a2)' })), { centerLabel: 'Follower', size: 176 });
  const h = root.querySelector('#dashHeat');
  if (h) heatmap(h, data.heatmap);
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
    return `<div class="card hover acc-card reveal" style="--i:${i};--pc:${color}" data-account="${a.id}">
      <div class="row">${avatar(a)}<div class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(a.name || a.handle)}</b><span class="muted small-t ellipsis" style="display:block">${esc(a.handle ? '@' + String(a.handle).replace(/^@/, '') : PF_NAMES[a.platform])}</span></div>
        ${a.status !== 'ok' ? `<span class="status failed" data-tip="${esc(a.status_text || '')}">Prüfen</span>` : ''}</div>
      <div class="acc-num"><b data-count="${a.followers ?? ''}" data-fmt="compact">0</b><span class="muted small-t">Follower</span>
        ${a.followersDelta != null ? `<span class="k-delta ${a.followersDelta >= 0 ? 'up' : 'down'} small-t">${esc(signed(a.followersDelta))}</span>` : ''}</div>
      <div class="acc-spark">${sparkline(a.series.followers, { color, height: 46 })}</div>
      <div class="row muted small-t"><span>${icon('send')} ${a.posts} Beiträge</span><span style="margin-left:auto">${icon('chevron-right')}</span></div>
    </div>`;
  }).join('');
}

function render() {
  if (!root) return;
  if (!data.accounts.length) {
    root.innerHTML = emptyState();
    return;
  }
  const t = data.totals, c = data.counts;
  const name = (store.accounts || []).find((a) => a.active)?.name || '';
  const summary = [
    t.followersDelta ? `<b class="${t.followersDelta >= 0 ? 'up' : 'down'}">${esc(signed(t.followersDelta))}</b> Follower in ${days} Tagen` : null,
    c.scheduled + c.queued ? `<b>${c.scheduled + c.queued}</b> Beiträge geplant` : 'nichts geplant',
    c.newComments ? `<b>${c.newComments}</b> neue Kommentare` : 'keine neuen Kommentare',
  ].filter(Boolean).join(' · ');
  const spark = (k) => {
    const v = data.daily.map((d) => d[k] || null);
    if (k === 'followers') return v;
    // gleitender 7-Tage-Mittelwert: ruhigere Mini-Kurve
    return v.map((_, i) => { const w = v.slice(Math.max(0, i - 6), i + 1).filter((x) => x != null); return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null; });
  };
  root.innerHTML = `
  <div class="dash-hero card reveal">
    <div class="dh-glow"></div>
    <div class="grow"><h2>${greeting()}${name ? `, <span class="grad-text">${esc(name)}</span>` : ''}</h2><p class="dim">${summary}</p></div>
    <div class="row wrap">
      <button class="btn primary" data-act="compose">${icon('plus')}<span>Beitrag erstellen</span></button>
      <button class="btn" data-act="calendar">${icon('calendar')}<span>Kalender</span></button>
    </div>
  </div>
  ${c.failed ? `<div class="notice bad mt reveal" style="--i:1">${icon('alert')}<div class="grow"><b>${c.failed} ${c.failed === 1 ? 'Beitrag ist' : 'Beiträge sind'} fehlgeschlagen oder nur teilweise veröffentlicht.</b><div class="small-t dim">Sieh dir die Fehlermeldungen an und versuche es erneut.</div></div><button class="btn small" data-act="problems">Ansehen</button></div>` : ''}
  <div class="grid g3 dash-kpis mt">
    ${kpi(0, { label: 'Follower gesamt', ico: 'users', value: t.followers, delta: t.followersDelta, foot: `in ${days} Tagen`, spark: spark('followers'), color: 'var(--a1)' })}
    ${kpi(1, { label: 'Reichweite', ico: 'globe', value: t.reach, foot: `${days} Tage`, spark: spark('reach'), color: 'var(--a2)', grad: 'linear-gradient(135deg,var(--a2),var(--a1))' })}
    ${kpi(2, { label: 'Aufrufe', ico: 'eye', value: t.views, foot: `${compact(t.interactions)} Interaktionen`, spark: spark('views'), color: 'var(--a3)', grad: 'linear-gradient(135deg,var(--a3),var(--a4))' })}
    ${kpi(3, { label: 'Interaktionsrate', ico: 'heart', value: t.engagementRate, fmt: 'pct', foot: `${compact(t.likes)} Likes · ${compact(t.comments)} Kommentare`, spark: spark('engagement'), color: 'var(--a4)', grad: 'linear-gradient(135deg,var(--a4),var(--a3))' })}
    ${kpi(4, { label: 'Geplante Beiträge', ico: 'calendar', value: c.scheduled + c.queued, fmt: 'num', foot: `${c.queued} in der Warteschlange · ${c.drafts} Entwürfe`, grad: 'linear-gradient(135deg,#60a5fa,var(--a2))' })}
    ${kpi(5, { label: 'Neue Kommentare', ico: 'messages', value: c.newComments, fmt: 'num', foot: `${c.published} Beiträge veröffentlicht`, grad: 'linear-gradient(135deg,var(--ok),var(--a2))' })}
  </div>

  <div class="grid dash-row mt">
    <div class="card reveal" style="--i:2">
      <div class="card-head"><h3>${icon('trend')}Entwicklung</h3>
        <div class="right"><div class="seg" id="metricSeg">
          <button data-m="followers" class="${metric === 'followers' ? 'on' : ''}">Follower-Zuwachs</button>
          <button data-m="reach" class="${metric === 'reach' ? 'on' : ''}">Reichweite</button>
          <button data-m="engagement" class="${metric === 'engagement' ? 'on' : ''}">Interaktionen</button></div></div></div>
      <div id="dashMain"></div>
      <div class="legend" id="dashLegend" style="margin-top:10px"></div>
    </div>
    <div class="card reveal" style="--i:3">
      <div class="card-head"><h3>${icon('target')}Verteilung</h3><span class="sub right">Follower je Plattform</span></div>
      <div id="dashDonut"></div>
    </div>
  </div>

  <div class="card-head mt" style="margin-bottom:10px"><h3>${icon('plug')}Deine Kanäle</h3><div class="right"><button class="btn small ghost" data-act="accounts">${icon('plus')}<span>Kanal hinzufügen</span></button></div></div>
  <div class="grid acc-grid">${accountCards()}</div>

  <div class="grid g3 mt">
    <div class="card reveal" style="--i:4"><div class="card-head"><h3>${icon('clock')}Als Nächstes geplant</h3><div class="right"><button class="btn tiny ghost" data-act="calendar">Alle</button></div></div>${upcomingHtml()}</div>
    <div class="card reveal" style="--i:5"><div class="card-head"><h3>${icon('crown')}Top-Beiträge</h3><span class="sub right">${days} Tage</span></div>${topPostsHtml()}</div>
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
  try {
    data = await api(`/api/stats/overview?days=${days}`);
    render();
  } catch (e) {
    if (root) root.innerHTML = `<div class="card"><h3>Übersicht konnte nicht geladen werden</h3><p class="muted">${esc(e.message)}</p></div>`;
  }
}
const reload = debounce(load, 600);

function onClick(e) {
  const a = e.target.closest('[data-act],[data-account],[data-post],[data-m]');
  if (!a || !root.contains(a)) return;
  if (a.dataset.m) { metric = a.dataset.m; root.querySelectorAll('#metricSeg button').forEach((b) => b.classList.toggle('on', b === a)); drawCharts(); return; }
  if (a.dataset.account) return window.conpostGo('analytics', { account: a.dataset.account });
  if (a.dataset.post) return window.conpostCompose({ id: Number(a.dataset.post) });
  const act = a.dataset.act;
  if (act === 'accounts') window.conpostGo('accounts');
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
  sub: 'Alles auf einen Blick',
  async render(viewEl) {
    root = viewEl;
    root.innerHTML = `<div class="grid g3">${Array.from({ length: 6 }, () => '<div class="skeleton" style="height:130px"></div>').join('')}</div><div class="skeleton mt" style="height:340px"></div>`;
    root.onclick = onClick;
    await load();
  },
  actions(el) {
    el.innerHTML = `<div class="seg">${[7, 30, 90].map((d) => `<button data-d="${d}" class="${d === days ? 'on' : ''}">${d} Tage</button>`).join('')}</div>`;
    el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
      days = Number(b.dataset.d);
      try { localStorage.setItem(DAY_KEY, String(days)); } catch {}
      el.querySelectorAll('[data-d]').forEach((x) => x.classList.toggle('on', x === b));
      load();
    }));
  },
  destroy() { if (root) root.onclick = null; root = null; },
  onEvent(e) { if (['stats', 'post', 'comments', 'comment', 'accounts', 'target'].includes(e.type)) reload(); },
  onResize() { drawCharts(); },
};
