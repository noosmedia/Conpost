// Eigene, animierte SVG-Diagramme (ohne Fremdbibliothek)
import { esc, num, compact, WEEKDAYS_SHORT } from './ui.js';

let uid = 0;
const nid = () => `c${++uid}`;

function niceMax(v) {
  if (!v || v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

// weiche Kurve durch Punkte (monotone kubische Interpolation, vereinfacht)
function smoothPath(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    // Waagerechte Tangenten an Extrempunkten verhindern erfundene Ausschläge.
    const slope = j => {
      const prev = pts[j - 1], cur = pts[j], next = pts[j + 1];
      if (!prev || !next) return (y2 - y1) / (x2 - x1);
      const left = (cur[1] - prev[1]) / (cur[0] - prev[0]);
      const right = (next[1] - cur[1]) / (next[0] - cur[0]);
      return left * right <= 0 ? 0 : 2 * left * right / (left + right);
    };
    const dx = (x2 - x1) / 3;
    const c1x = x1 + dx, c1y = y1 + slope(i) * dx;
    const c2x = x2 - dx, c2y = y2 - slope(i + 1) * dx;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  return d;
}

const shortDay = (d) => { const [y, m, dd] = String(d).split('-'); return dd ? `${Number(dd)}.${Number(m)}.` : d; };

/**
 * Linien-/Flächendiagramm mit Hover.
 * opts: { labels: [...], series: [{ name, color, values }], height, area, stacked=false, format, labelFormat, yZero=true }
 */
export function lineChart(container, opts) {
  const { labels = [], series = [], height = 260, area = true, format = compact, labelFormat = shortDay, yZero = true } = opts;
  const W = Math.max(container.clientWidth || 600, 280);
  const H = height;
  const pad = { l: 44, r: 20, t: 12, b: 26 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const all = series.flatMap((s) => s.values.filter((v) => v != null));
  if (!all.length) {
    container.innerHTML = `<div class="empty" style="padding:30px">Noch keine Daten für diesen Zeitraum.</div>`;
    return;
  }
  const low = Math.min(...all), high = Math.max(...all);
  const span = Math.max(high - low, 1);
  const bottom = yZero ? Math.min(0, low) : Math.max(0, low - span * .1);
  const top = yZero ? Math.max(high, 0) : high + span * .1;
  const step = Math.max(1, Math.ceil(niceMax((top - bottom) / 5)));
  const min = Math.floor(bottom / step) * step;
  const max = Math.max(min + step, Math.ceil(top / step) * step);
  const n = labels.length;
  const x = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v) => pad.t + ih - ((v - min) / (max - min || 1)) * ih;
  const id = nid();
  let defs = '', paths = '';
  series.forEach((s, si) => {
    const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
    if (!pts.length) return;
    if (pts.length <= 12) {
      paths += pts.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="3.5" fill="${s.color}" stroke="var(--bg-1)" stroke-width="1.5"/>`).join('');
    }
    const d = smoothPath(pts);
    const len = Math.round(pts.reduce((acc, p, i) => acc + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0) * 1.15 + 50);
    if (area) {
      defs += `<linearGradient id="${id}g${si}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity="${series.length > 1 ? 0.22 : 0.38}"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`;
      paths += `<path class="area" d="${d} L${pts[pts.length - 1][0]},${pad.t + ih} L${pts[0][0]},${pad.t + ih} Z" fill="url(#${id}g${si})"/>`;
    }
    paths += `<path class="line draw" d="${d}" stroke="${s.color}" style="--len:${len};animation-delay:${si * 120}ms;filter:drop-shadow(0 4px 10px color-mix(in srgb, ${s.color} 30%, transparent))"/>`;
  });
  // Raster
  let grid = '';
  const ticks = (max - min) / step;
  for (let i = 0; i <= ticks; i++) {
    const v = min + ((max - min) * i) / ticks;
    const yy = y(v);
    grid += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}"/><text class="axis-t" x="${pad.l - 8}" y="${yy + 4}" text-anchor="end">${esc(format(v))}</text>`;
  }
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))));
  labels.forEach((l, i) => {
    // letzte Beschriftung nur, wenn sie nicht mit der vorherigen überlappt
    const lastOk = i === n - 1 && (n - 1) % every >= Math.max(1, every * 0.6);
    if (i % every === 0 || lastOk) grid += `<text class="axis-t" x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(labelFormat(l))}</text>`;
  });
  container.innerHTML = `<div class="chart-wrap"><svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${defs}</defs>${grid}${paths}
    <line class="chart-hover-line" x1="0" x2="0" y1="${pad.t}" y2="${pad.t + ih}"/>
    ${series.map((s, si) => `<circle class="dot" data-s="${si}" r="5" fill="${s.color}" stroke="var(--bg-1)" stroke-width="2.5"/>`).join('')}
    <rect x="${pad.l}" y="${pad.t}" width="${iw}" height="${ih}" fill="transparent" class="hover-zone"/></svg><div class="chart-tip"></div></div>`;
  const svgEl = container.querySelector('svg');
  const tip = container.querySelector('.chart-tip');
  const hl = container.querySelector('.chart-hover-line');
  const dots = [...container.querySelectorAll('.dot')];
  const zone = container.querySelector('.hover-zone');
  zone.addEventListener('mousemove', (e) => {
    const r = svgEl.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((mx - pad.l) / iw) * (n - 1))));
    const xx = x(i);
    hl.setAttribute('x1', xx); hl.setAttribute('x2', xx); hl.style.opacity = 1;
    let rows = '';
    let topY = pad.t + ih;
    series.forEach((s, si) => {
      const v = s.values[i];
      const d = dots[si];
      if (v == null) { d.style.opacity = 0; return; }
      d.setAttribute('cx', xx); d.setAttribute('cy', y(v)); d.style.opacity = 1;
      topY = Math.min(topY, y(v));
      rows += `<div class="ct-row"><span class="ct-dot" style="background:${s.color}"></span>${esc(s.name)}<b style="margin-left:auto;padding-left:14px">${esc(num(v))}</b></div>`;
    });
    tip.innerHTML = `<div class="muted" style="margin-bottom:4px">${esc(opts.tipLabel ? opts.tipLabel(labels[i]) : labelFormat(labels[i]))}</div>${rows}`;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(xx, W - half)) + 'px';
    tip.style.top = Math.max(topY, tip.offsetHeight * 1.1) + 'px';
    tip.style.opacity = 1;
  });
  zone.addEventListener('mouseleave', () => { tip.style.opacity = 0; hl.style.opacity = 0; dots.forEach((d) => (d.style.opacity = 0)); });
}

/** Balkendiagramm. opts: { labels, values, colors|color, height, format, labelFormat } */
export function barChart(container, opts) {
  const { labels = [], values = [], height = 220, format = compact, labelFormat = (l) => l, color = 'url(#barg)' } = opts;
  const W = Math.max(container.clientWidth || 500, 260);
  const H = height;
  const pad = { l: 42, r: 8, t: 10, b: 26 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const max = niceMax(Math.max(1, ...values.map((v) => v || 0)) * 1.08);
  const n = values.length || 1;
  const bw = Math.min(42, (iw / n) * 0.62);
  const id = nid();
  let s = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--a2)"/><stop offset="1" stop-color="var(--a1)"/></linearGradient></defs>`;
  for (let i = 0; i <= 4; i++) {
    const v = (max * i) / 4, yy = pad.t + ih - (v / max) * ih;
    s += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}"/><text class="axis-t" x="${pad.l - 8}" y="${yy + 4}" text-anchor="end">${esc(format(v))}</text>`;
  }
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 46))));
  values.forEach((v, i) => {
    const cx = pad.l + (iw / n) * (i + 0.5);
    const h = ((v || 0) / max) * ih;
    const c = opts.colors?.[i] || (color === 'url(#barg)' ? `url(#${id})` : color);
    s += `<rect class="bar" style="--i:${i}" x="${cx - bw / 2}" y="${pad.t + ih - h}" width="${bw}" height="${Math.max(h, 0)}" rx="${Math.min(8, bw / 3)}" fill="${c}" data-i="${i}"/>`;
    if (i % every === 0) s += `<text class="axis-t" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(labelFormat(labels[i]))}</text>`;
  });
  container.innerHTML = `<div class="chart-wrap"><svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${s}</svg><div class="chart-tip"></div></div>`;
  const tip = container.querySelector('.chart-tip');
  const svgEl = container.querySelector('svg');
  svgEl.addEventListener('mousemove', (e) => {
    const b = e.target.closest('.bar');
    if (!b) { tip.style.opacity = 0; return; }
    const i = Number(b.dataset.i);
    const r = svgEl.getBoundingClientRect();
    const br = b.getBoundingClientRect();
    tip.innerHTML = `<div class="muted">${esc(labelFormat(labels[i]))}</div><b>${esc(num(values[i]))}</b>`;
    tip.style.left = (br.left - r.left + br.width / 2) * W / r.width + 'px';
    tip.style.top = (br.top - r.top) * H / r.height + 'px';
    tip.style.opacity = 1;
  });
  svgEl.addEventListener('mouseleave', () => (tip.style.opacity = 0));
}

/** Ringdiagramm. items: [{ label, value, color }] → HTML (SVG + Legende) */
export function donut(container, items, { size = 190, thickness = 22, centerLabel = 'gesamt', format = compact } = {}) {
  const total = items.reduce((a, b) => a + (b.value || 0), 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let off = 0;
  const segs = items.filter((it) => it.value > 0).map((it, i) => {
    const len = total ? (it.value / total) * c : 0;
    const gap = items.length > 1 ? Math.min(4, len * 0.2) : 0;
    const seg = `<circle class="donut-seg ring-anim" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${it.color}" stroke-width="${thickness}"
      stroke-dasharray="${Math.max(0, len - gap)} ${c}" stroke-dashoffset="${c}" data-off="${-off}" stroke-linecap="round" data-tip="${esc(it.label)}: ${esc(num(it.value))} (${total ? Math.round((it.value / total) * 100) : 0} %)"/>`;
    off += len;
    return seg;
  }).join('');
  container.innerHTML = `<div class="row" style="gap:22px;flex-wrap:wrap;justify-content:center">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex:none">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--glass-2)" stroke-width="${thickness}"/><g transform="rotate(-90 ${size / 2} ${size / 2})">${segs}</g>
      <text x="50%" y="47%" text-anchor="middle" class="donut-center" font-size="26" font-weight="700" fill="var(--text)">${esc(format(total))}</text>
      <text x="50%" y="60%" text-anchor="middle" font-size="12" fill="var(--text-3)">${esc(centerLabel)}</text>
    </svg>
    <div class="col" style="gap:8px;min-width:150px">${items.map((it) => `<div class="row small-t"><i class="lg" style="width:10px;height:10px;border-radius:4px;background:${it.color};display:inline-block"></i><span class="grow dim">${esc(it.label)}</span><b>${esc(format(it.value))}</b><span class="muted" style="width:42px;text-align:right">${total ? Math.round((it.value / total) * 100) : 0} %</span></div>`).join('')}</div>
  </div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    container.querySelectorAll('.donut-seg').forEach((s) => s.setAttribute('stroke-dashoffset', s.dataset.off));
  }));
}

/** Mini-Kurve (für Kennzahl-Kacheln). Gibt SVG-HTML zurück. */
export function sparkline(values, { color = 'var(--a2)', width = 160, height = 54, fill = true } = {}) {
  const start = values.findIndex(x => x != null);
  const end = values.findLastIndex(x => x != null);
  if (end <= start) return '';
  const v = values.slice(start, end + 1);
  const vals = v.filter((x) => x != null);
  if (vals.length < 2) return '';
  const min = Math.min(...vals), max = Math.max(...vals);
  const pts = [];
  v.forEach((val, i) => { if (val != null) pts.push([(i / (v.length - 1)) * width, height - 4 - ((val - min) / (max - min || 1)) * (height - 10)]); });
  const d = smoothPath(pts);
  const id = nid();
  const len = Math.ceil(pts.reduce((d, p, i) => d + (i ? Math.abs(p[1] - pts[i - 1][1]) : 0), width));
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" width="100%" height="100%">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${fill ? `<path class="area" d="${d} L${width},${height} L0,${height} Z" fill="url(#${id})"/>` : ''}
    <path class="line draw" d="${d}" stroke="${color}" stroke-width="2" style="--len:${len}" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Fortschrittsring. Gibt SVG-HTML zurück (Wert 0–1). */
export function ring(value, { size = 40, thickness = 5, color = 'url(#ringg)', label = '' } = {}) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const id = nid();
  const v = Math.max(0, Math.min(1, value || 0));
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs><linearGradient id="${id}"><stop offset="0" stop-color="var(--a1)"/><stop offset="1" stop-color="var(--a2)"/></linearGradient></defs>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--glass-3)" stroke-width="${thickness}"/>
    <circle class="ring-anim" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color === 'url(#ringg)' ? `url(#${id})` : color}" stroke-width="${thickness}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c}" data-target="${c * (1 - v)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    ${label ? `<text x="50%" y="50%" dy=".35em" text-anchor="middle" font-size="${size / 4}" font-weight="700" fill="var(--text)">${esc(label)}</text>` : ''}</svg>`;
}
export function animateRings(root) {
  requestAnimationFrame(() => requestAnimationFrame(() => root.querySelectorAll('circle[data-target]').forEach((c) => c.setAttribute('stroke-dashoffset', c.dataset.target))));
}

/** Heatmap Wochentag × Stunde. data[weekday 0=So][hour] */
export function heatmap(container, data, { format = num } = {}) {
  const max = Math.max(1, ...data.flat());
  const order = [1, 2, 3, 4, 5, 6, 0];
  let h = '<div class="heatmap"><span></span>';
  for (let i = 0; i < 24; i++) h += `<span style="text-align:center">${i % 3 === 0 ? i : ''}</span>`;
  let k = 0;
  for (const d of order) {
    h += `<span class="hl">${WEEKDAYS_SHORT[d]}</span>`;
    for (let i = 0; i < 24; i++) {
      const v = data[d]?.[i] || 0;
      const a = v ? 0.15 + (v / max) * 0.85 : 0;
      h += `<span class="hc" style="--i:${k++};${v ? `background:color-mix(in srgb, var(--a3) ${Math.round(a * 100)}%, var(--a1) ${Math.round((1 - a) * 60)}%)` : ''}" data-tip="${WEEKDAYS_SHORT[d]} ${i}:00 Uhr – ${v ? 'Ø ' + format(v) + ' Interaktionen' : 'keine Daten'}"></span>`;
    }
  }
  container.innerHTML = h + '</div>';
}
