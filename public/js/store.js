// Gemeinsamer Zustand + Live-Ereignisse vom Server
import { api } from './ui.js';

export const store = {
  state: null,        // GET /api/state
  platforms: null,    // GET /api/platforms → { order, formats, platforms }
  accounts: null,     // GET /api/accounts
};

export async function loadState() { store.state = await api('/api/state'); return store.state; }
export async function loadPlatforms(force = false) {
  if (!store.platforms || force) store.platforms = await api('/api/platforms');
  return store.platforms;
}
export async function loadAccounts(force = false) {
  if (!store.accounts || force) store.accounts = await api('/api/accounts');
  return store.accounts;
}
export const activeAccounts = () => (store.accounts || []).filter((a) => a.active);
export const platform = (id) => store.platforms?.platforms?.[id];
export const accountById = (id) => (store.accounts || []).find((a) => a.id === Number(id));

// Ereignisse: { type: 'post'|'target'|'comments'|'comment'|'stats'|'accounts', ... }
const listeners = new Set();
export const onServerEvent = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function connectEvents() {
  const es = new EventSource(`/api/events?t=${encodeURIComponent(window.CONPOST_TOKEN || '')}`);
  es.onmessage = (m) => {
    let e;
    try { e = JSON.parse(m.data); } catch { return; }
    for (const fn of listeners) { try { fn(e); } catch (err) { console.error(err); } }
  };
  return es;
}
