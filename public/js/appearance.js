import { api, icon, setIcon, toast, toastError, debounce } from './ui.js';
import { store } from './store.js';
import { applyZoom, nextZoom, PRESETS, validZoom } from './zoom.js';

const palettes = {
  aurora: 'Aurora', ocean: 'Ozean', forest: 'Wald', sunset: 'Abendrot',
  fjord: 'Fjord', iris: 'Iris', graphite: 'Graphit', midnight: 'Mitternacht', dune: 'Düne',
};
const modes = [['dark', 'Dunkel', 'moon'], ['light', 'Hell', 'sun'], ['system', 'Wie System', 'monitor']];
const darkMode = matchMedia('(prefers-color-scheme: dark)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let zoom = 100;
let panorama = true;
try {
  zoom = validZoom(localStorage.getItem('conpost-zoom'));
  panorama = localStorage.getItem('conpost-panorama') !== 'off';
} catch {}

function zoomButtons() {
  const values = [...new Set([...PRESETS, zoom])].sort((a, b) => a - b);
  return values.map(n => `<button data-zoom="${n}" aria-pressed="${n === zoom}" class="${n === zoom ? 'on' : ''}">${n} %</button>`).join('');
}

export function appearanceOptions() {
  const s = store.state.settings;
  return `<div class="appearance-options">
    <div class="seg modes" role="group" aria-label="Farbschema">${modes.map(([key, name, symbol]) =>
      `<button data-mode="${key}" aria-pressed="${s.theme === key}" class="${s.theme === key ? 'on' : ''}">${icon(symbol)}${name}</button>`).join('')}</div>
    <div class="st-palettes" role="group" aria-label="Farbwelt">${Object.entries(palettes).map(([key, name]) =>
      `<button class="st-pal" data-palette="${key}" aria-pressed="${s.palette === key}">
       <span class="swatch">${icon('check')}</span>${name}</button>`).join('')}</div>
    <label class="row panorama-option"><input type="checkbox" data-panorama ${panorama ? 'checked' : ''}>Bergpanorama in der Übersicht</label>
    <div class="size-label">Ansichtsgröße</div>
    <div class="seg zoom-options" role="group" aria-label="Ansichtsgröße">${zoomButtons()}</div>
    <span class="muted small-t">Strg + Plus / Minus · Strg + 0 für 100 %</span>
  </div>`;
}

const notifyZoom = debounce(() => toast(`Ansichtsgröße ${zoom} %`, 'info', 1300), 180);

function setZoom(value) {
  if (value === zoom) return;
  zoom = value;
  applyZoom(zoom);
  document.querySelectorAll('.zoom-options').forEach(group => {
    const focused = group.contains(document.activeElement);
    group.innerHTML = zoomButtons();
    if (focused) group.querySelector('.on').focus({ preventScroll: true });
  });
}

function updateAppearance() {
  const { theme, palette, animations } = store.state.settings;
  const dark = theme === 'system' ? darkMode.matches : theme !== 'light';
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.palette = Object.hasOwn(palettes, palette) ? palette : 'aurora';
  root.classList.toggle('no-anim', animations === false || reduceMotion.matches);
  root.classList.toggle('no-panorama', !panorama);
  try {
    localStorage.setItem('conpost-theme', theme);
    localStorage.setItem('conpost-palette', root.dataset.palette);
    localStorage.setItem('conpost-panorama', panorama ? 'on' : 'off');
  } catch {}
  setIcon(document.getElementById('themeBtn'), dark ? 'sun' : 'moon');
  document.querySelectorAll('.appearance-options button[data-mode], .st-pal').forEach(btn => {
    const active = btn.dataset.mode ? btn.dataset.mode === theme : btn.dataset.palette === root.dataset.palette;
    btn.classList.toggle('on', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('[data-panorama]').forEach(el => { el.checked = panorama; });
  const toggle = document.getElementById('stAnim');
  if (toggle) toggle.checked = animations !== false;
}

// Serialisieren, damit bei schneller Auswahl die letzte Änderung gewinnt.
let saving = Promise.resolve();
function save(patch) {
  saving = saving.then(async () => {
    const result = await api('/api/settings', { method: 'PUT', body: patch });
    store.state.settings = result.settings;
  }).catch(toastError).finally(updateAppearance);
}

export function initAppearance() {
  const panel = document.getElementById('appearance');
  panel.innerHTML = `<h3>Farbwelt</h3>${appearanceOptions()}<a href="#/settings">Alle Einstellungen ${icon('chevron-right')}</a>`;
  panel.querySelector('a').onclick = () => panel.hidePopover();
  document.getElementById('appearanceBtn').innerHTML = icon('palette');
  document.getElementById('themeBtn').onclick = () => save({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' });
  document.addEventListener('click', event => {
    const btn = event.target.closest('.appearance-options button');
    if (!btn) return;
    if (btn.dataset.zoom) setZoom(Number(btn.dataset.zoom));
    else if (btn.dataset.mode) save({ theme: btn.dataset.mode });
    else if (btn.dataset.palette) save({ palette: btn.dataset.palette });
  });
  document.addEventListener('change', event => {
    if (event.target.matches('[data-panorama]')) {
      panorama = event.target.checked;
      updateAppearance();
    }
    if (event.target.id === 'stAnim') save({ animations: event.target.checked });
  });
  document.addEventListener('keydown', event => {
    if (!event.ctrlKey || event.altKey || !['+', '=', '-', '0'].includes(event.key)) return;
    event.preventDefault();
    setZoom(nextZoom(zoom, event.key));
    notifyZoom();
  });
  darkMode.addEventListener('change', updateAppearance);
  reduceMotion.addEventListener('change', updateAppearance);
  applyZoom(zoom);
  updateAppearance();
}
