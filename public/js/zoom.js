// 100 % entspricht der bisherigen Conpost-Fenstergröße.
export const PRESETS = [80, 90, 100, 110, 120];
const steps = [70, 80, 85, 90, 95, 100, 105, 110, 120, 130, 150];

export function validZoom(value) {
  return steps.includes(Number(value)) ? Number(value) : 100;
}

export function nextZoom(current, key) {
  if (key === '0') return 100;
  const i = steps.indexOf(validZoom(current));
  return steps[i + (key === '-' ? -1 : 1)] ?? steps[i];
}

export function applyZoom(percent) {
  const scale = percent / 100;
  const native = window.webkit?.messageHandlers?.conpostZoom;
  if (native) native.postMessage(percent);
  else {
    document.documentElement.style.zoom = scale;
    document.documentElement.style.setProperty('--scale', scale);
    window.dispatchEvent(new Event('resize'));
  }
  try { localStorage.setItem('conpost-zoom', percent); } catch {}
}
