// Statistiken – Kanäle und Beiträge im Detail
import { api, icon, esc, pf, avatar, compact, num, pct, signed, dateTime, dateOnly, toast, toastError, animateCounters, debounce, PF_CHART, PF_NAMES, busy, empty } from '../ui.js';
import { lineChart, barChart, sparkline } from '../charts.js';
import { store, loadAccounts } from '../store.js';

let root = null;
let days = 30;
let accountId = '';
let data = null;      // Übersicht (alle) oder Kontodetail
let sort = { key: 'published_at', dir: -1 };

const FMT_LABEL = { post: 'Beitrag', carousel: 'Karussell', reel: 'Reel', story: 'Story', short: 'Short', video: 'Video', pin: 'Pin', text: 'Text' };

function kpiTile(i, label, ico, value, fmt = 'compact', foot = '', grad = '') {
  return `<div class="card kpi reveal" style="--i:${i}"><div class="k-top"><span class="k-ico" ${grad ? `style="background:${grad}"` : ''}>${icon(ico)}</span>${esc(label)}</div>
    <div class="k-val" data-count="${value ?? ''}" data-fmt="${fmt}">${value == null ? '–' : '0'}</div><div class="k-foot">${foot}</div></div>`;
}

// ---------------------------------------------------------------- Daten aufbereiten
function normalized() {
  if (!accountId) {
    const d = data;
    const posts = [];
    return {
      labels: d.daily.map((x) => x.day),
      followers: d.byPlatform.map((p) => ({ name: PF_NAMES[p.platform] || p.platform, color: PF_CHART[p.platform], values: p.series.map((v) => v || null) })),
      reach: [{ name: 'Reichweite', color: 'var(--a2)', values: d.daily.map((x) => x.reach || null) }, { name: 'Aufrufe', color: 'var(--a3)', values: d.daily.map((x) => x.views || null) }],
      engagement: d.daily.map((x) => x.engagement || 0),
      totals: { followers: d.totals.followers, delta: d.totals.followersDelta, reach: d.totals.reach, views: d.totals.views, interactions: d.totals.interactions, rate: d.totals.engagementRate },
      posts,
    };
  }
  const s = data.series;
  const color = PF_CHART[data.account.platform] || 'var(--a2)';
  let last = null;
  const fol = s.map((x) => { if (x.followers != null) last = x.followers; return last; });
  const first = fol.find((v) => v != null);
  const cur = [...fol].reverse().find((v) => v != null);
  const since = Date.now() - days * 86400000;
  const recent = data.posts.filter((p) => p.published_at > since);
  const inter = recent.reduce((a, p) => a + p.likes + p.comments + p.shares + p.saves, 0);
  const reach = s.reduce((a, x) => a + (x.reach ?? x.impressions ?? 0), 0);
  const views = s.reduce((a, x) => a + (x.views || 0), 0) || recent.reduce((a, p) => a + p.views, 0);
  return {
    labels: s.map((x) => x.day),
    followers: [{ name: 'Follower', color, values: fol }],
    reach: [{ name: 'Reichweite', color: 'var(--a2)', values: s.map((x) => x.reach ?? x.impressions ?? null) }, { name: 'Aufrufe', color: 'var(--a3)', values: s.map((x) => x.views ?? null) }],
    engagement: s.map((x) => x.engagement || 0),
    totals: { followers: cur ?? null, delta: cur != null && first != null ? cur - first : null, reach, views, interactions: inter, rate: reach ? (inter / reach) * 100 : null },
    posts: data.posts,
  };
}

// ---------------------------------------------------------------- Tabellen
function compareTable() {
  const rows = data.accounts.map((a) => {
    const reach = a.series.reach.reduce((x, y) => x + (y || 0), 0);
    const eng = a.series.engagement.reduce((x, y) => x + (y || 0), 0);
    return { a, reach, eng, rate: reach ? (eng / reach) * 100 : null };
  });
  const maxF = Math.max(1, ...rows.map((r) => r.a.followers || 0));
  return `<div class="table-wrap"><table class="table"><thead><tr><th>Kanal</th><th class="num">Follower</th><th class="num">Zuwachs</th><th class="num">Reichweite</th><th class="num">Beiträge</th><th class="num">Interaktionsrate</th><th style="width:22%">Anteil</th><th></th></tr></thead><tbody>
    ${rows.map(({ a, reach, rate }, i) => `<tr class="reveal" style="--i:${i}" data-account="${a.id}">
      <td><div class="row">${avatar(a, 's')}<div style="min-width:0"><b class="ellipsis" style="display:block">${esc(a.name || a.handle)}</b><span class="muted small-t">${esc(PF_NAMES[a.platform] || a.platform)}</span></div></div></td>
      <td class="num"><b>${compact(a.followers)}</b></td>
      <td class="num ${a.followersDelta > 0 ? 'up' : a.followersDelta < 0 ? 'down' : ''}">${signed(a.followersDelta)}</td>
      <td class="num">${compact(reach)}</td>
      <td class="num">${num(a.posts)}</td>
      <td class="num">${pct(rate)}</td>
      <td><div class="progress"><span style="width:0;background:${PF_CHART[a.platform] || 'var(--a2)'}" data-w="${Math.round(((a.followers || 0) / maxF) * 100)}%"></span></div></td>
      <td>${icon('chevron-right')}</td></tr>`).join('')}
  </tbody></table></div>`;
}

const COLS = [
  ['title', 'Beitrag'], ['format', 'Format'], ['published_at', 'Datum'], ['views', 'Aufrufe'], ['likes', 'Likes'], ['comments', 'Kommentare'], ['shares', 'Teilungen'], ['saves', 'Speicherungen'],
];
function postsTable(posts) {
  if (!posts.length) return empty('layers', 'Noch keine Beiträge', 'Sobald Beiträge über Conpost veröffentlicht sind, erscheinen hier ihre Zahlen.');
  const sorted = [...posts].sort((a, b) => {
    const x = a[sort.key], y = b[sort.key];
    if (typeof x === 'string' || typeof y === 'string') return String(x || '').localeCompare(String(y || ''), 'de') * sort.dir;
    return ((x || 0) - (y || 0)) * sort.dir;
  });
  const maxV = Math.max(1, ...posts.map((p) => p.views || 0));
  return `<div class="table-wrap"><table class="table posts-table"><thead><tr>${COLS.map(([k, l]) => `<th class="${k === 'title' || k === 'format' ? '' : 'num'} sortable ${sort.key === k ? 'sorted' : ''}" data-sort="${k}">${esc(l)}${sort.key === k ? icon(sort.dir > 0 ? 'chevron-up' : 'chevron-down') : ''}</th>`).join('')}<th></th></tr></thead><tbody>
    ${sorted.slice(0, 150).map((p) => `<tr>
      <td><div class="row" style="min-width:220px"><span class="thumb s">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" loading="lazy">` : icon('image')}</span>${p.platform ? pf(p.platform, 's') : ''}<span class="ellipsis" style="max-width:260px">${esc(p.title || (p.caption || '').slice(0, 60) || 'Beitrag')}</span></div></td>
      <td><span class="tag">${esc(FMT_LABEL[p.format] || p.format || '–')}</span></td>
      <td class="num muted">${esc(dateOnly(p.published_at))}</td>
      <td class="num"><div class="views-cell"><b>${compact(p.views)}</b><span class="vbar" style="width:${Math.round(((p.views || 0) / maxV) * 100)}%"></span></div></td>
      <td class="num">${compact(p.likes)}</td><td class="num">${compact(p.comments)}</td><td class="num">${compact(p.shares)}</td><td class="num">${compact(p.saves)}</td>
      <td>${p.remote_url ? `<a class="icon-btn small plain" href="${esc(p.remote_url)}" target="_blank" rel="noopener" data-tip="Auf der Plattform öffnen">${icon('external')}</a>` : ''}</td></tr>`).join('')}
  </tbody></table></div>${sorted.length > 150 ? `<p class="muted small-t">Die 150 obersten von ${sorted.length} Beiträgen werden angezeigt.</p>` : ''}`;
}

// Für „alle Kanäle“: Beiträge aller Konten nachladen
async function allPosts() {
  const accs = data.accounts;
  const lists = await Promise.all(accs.map((a) => api(`/api/stats/account/${a.id}?days=${days}`).then((r) => r.posts.map((p) => ({ ...p, platform: a.platform }))).catch(() => [])));
  return lists.flat();
}

// ---------------------------------------------------------------- Zeichnen
function drawCharts() {
  if (!root || !data) return;
  const n = normalized();
  const f = root.querySelector('#anFollowers');
  if (f) lineChart(f, { labels: n.labels, series: n.followers, height: 260, yZero: false });
  const r = root.querySelector('#anReach');
  if (r) lineChart(r, { labels: n.labels, series: n.reach, height: 240 });
  const e = root.querySelector('#anEng');
  if (e) barChart(e, { labels: n.labels, values: n.engagement, height: 240, labelFormat: (l) => { const [, m, d] = String(l).split('-'); return d ? `${Number(d)}.${Number(m)}.` : l; } });
}

async function render() {
  if (!root) return;
  const accounts = (store.accounts || []).filter((a) => a.active);
  if (!accounts.length) {
    root.innerHTML = empty('chart', 'Noch keine Kanäle verbunden', 'Verbinde zuerst deine Kanäle, dann siehst du hier ausführliche Statistiken.', '<button class="btn primary" onclick="conpostGo(\'accounts\')">Kanäle verbinden</button>');
    return;
  }
  const acc = accountId ? accounts.find((a) => a.id === Number(accountId)) : null;
  if (accountId && !acc) accountId = '';
  const n = normalized();
  const posts = accountId ? n.posts.map((p) => ({ ...p, platform: acc.platform })) : (data._posts || []);
  root.innerHTML = `
  <div class="an-picker reveal">
    <button class="an-chip ${!accountId ? 'on' : ''}" data-acc="">${icon('grid')}<span>Alle Kanäle</span></button>
    ${accounts.map((a) => `<button class="an-chip ${String(a.id) === String(accountId) ? 'on' : ''}" data-acc="${a.id}" style="--pc:${PF_CHART[a.platform] || 'var(--a2)'}">${pf(a.platform, 's', false)}<span>${esc(a.name || a.handle)}</span></button>`).join('')}
  </div>
  ${acc ? `<div class="card an-head reveal mt">${avatar(acc, 'l')}<div class="grow"><h2>${esc(acc.name || acc.handle)}</h2><div class="muted">${esc(PF_NAMES[acc.platform])}${acc.handle ? ' · @' + esc(String(acc.handle).replace(/^@/, '')) : ''}${acc.last_sync ? ' · zuletzt abgeglichen ' + esc(dateTime(acc.last_sync)) : ''}</div></div>
    ${acc.status !== 'ok' ? `<span class="status failed">${esc(acc.status_text || 'Anmeldung prüfen')}</span>` : ''}</div>` : ''}
  <div class="grid g4 mt">
    ${kpiTile(0, 'Follower', 'users', n.totals.followers, 'compact', n.totals.delta != null ? `<span class="k-delta ${n.totals.delta >= 0 ? 'up' : 'down'}">${esc(signed(n.totals.delta))}</span> in ${days} Tagen` : '')}
    ${kpiTile(1, 'Reichweite', 'globe', n.totals.reach, 'compact', `${days} Tage`, 'linear-gradient(135deg,var(--a2),var(--a1))')}
    ${kpiTile(2, 'Aufrufe', 'eye', n.totals.views, 'compact', `${compact(n.totals.interactions)} Interaktionen`, 'linear-gradient(135deg,var(--a3),var(--a4))')}
    ${kpiTile(3, 'Interaktionsrate', 'heart', n.totals.rate, 'pct', 'Interaktionen ÷ Reichweite', 'linear-gradient(135deg,var(--a4),var(--a3))')}
  </div>
  <div class="card mt reveal" style="--i:2"><div class="card-head"><h3>${icon('users')}Follower</h3><div class="right legend">${n.followers.map((s) => `<span><i class="lg" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div></div><div id="anFollowers"></div></div>
  <div class="grid g2 mt">
    <div class="card reveal" style="--i:3"><div class="card-head"><h3>${icon('globe')}Reichweite &amp; Aufrufe</h3><div class="right legend">${n.reach.map((s) => `<span><i class="lg" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div></div><div id="anReach"></div></div>
    <div class="card reveal" style="--i:4"><div class="card-head"><h3>${icon('bars')}Interaktionen je Tag</h3></div><div id="anEng"></div></div>
  </div>
  ${!accountId ? `<div class="card mt reveal" style="--i:5"><div class="card-head"><h3>${icon('table')}Vergleich der Kanäle</h3></div>${compareTable()}</div>` : ''}
  <div class="card mt reveal" style="--i:6"><div class="card-head"><h3>${icon('layers')}Beiträge</h3><span class="sub right">${posts.length} veröffentlicht · Spaltenkopf anklicken zum Sortieren</span></div><div id="anPosts">${postsTable(posts)}</div></div>`;
  animateCounters(root);
  requestAnimationFrame(() => setTimeout(() => root?.querySelectorAll('[data-w]').forEach((s) => (s.style.width = s.dataset.w)), 80));
  drawCharts();
}

async function load() {
  try {
    if (accountId) data = await api(`/api/stats/account/${accountId}?days=${days}`);
    else {
      data = await api(`/api/stats/overview?days=${days}`);
      data._posts = await allPosts();
    }
    await render();
  } catch (e) {
    if (root) root.innerHTML = `<div class="card"><h3>Statistiken konnten nicht geladen werden</h3><p class="muted">${esc(e.message)}</p></div>`;
  }
}
const reload = debounce(load, 800);

function onClick(e) {
  const t = e.target.closest('[data-acc],[data-account],[data-sort]');
  if (!t || !root.contains(t)) return;
  if (t.dataset.sort) {
    const k = t.dataset.sort;
    sort = sort.key === k ? { key: k, dir: -sort.dir } : { key: k, dir: k === 'title' || k === 'format' ? 1 : -1 };
    const posts = accountId ? normalized().posts.map((p) => ({ ...p, platform: data.account.platform })) : data._posts || [];
    root.querySelector('#anPosts').innerHTML = postsTable(posts);
    return;
  }
  const id = t.dataset.acc ?? t.dataset.account;
  window.conpostGo('analytics', id ? { account: id } : {});
}

export default {
  title: 'Statistiken',
  sub: 'Entwicklung deiner Kanäle und Beiträge',
  async render(viewEl, params = {}) {
    root = viewEl;
    accountId = params.account || '';
    if (!store.accounts) await loadAccounts();
    root.innerHTML = `<div class="skeleton" style="height:46px"></div><div class="grid g4 mt">${'<div class="skeleton" style="height:120px"></div>'.repeat(4)}</div><div class="skeleton mt" style="height:320px"></div>`;
    root.onclick = onClick;
    await load();
  },
  actions(el) {
    el.innerHTML = `<div class="seg">${[7, 30, 90, 365].map((d) => `<button data-d="${d}" class="${d === days ? 'on' : ''}">${d === 365 ? '1 Jahr' : d + ' Tage'}</button>`).join('')}</div>
      <button class="btn" id="anSync">${icon('refresh')}<span>Jetzt abgleichen</span></button>`;
    el.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
      days = Number(b.dataset.d);
      el.querySelectorAll('[data-d]').forEach((x) => x.classList.toggle('on', x === b));
      load();
    }));
    el.querySelector('#anSync').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      busy(b, true, 'Gleiche ab …');
      try {
        const r = accountId ? await api(`/api/accounts/${accountId}/sync`, { method: 'POST' }) : await api('/api/sync', { method: 'POST' });
        toast(r?.demo ? 'Beispiel-Kanal: es gibt nichts abzugleichen' : 'Statistiken abgeglichen', 'ok');
        await load();
      } catch (err) { toastError(err); }
      busy(b, false);
    });
  },
  destroy() { if (root) root.onclick = null; root = null; },
  onEvent(e) { if (['stats', 'accounts'].includes(e.type)) reload(); },
  onResize() { drawCharts(); },
};
