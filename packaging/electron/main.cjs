// Conpost als Electron-Programm (Windows-Setup, macOS-.dmg und Linux-AppImage).
// Startet den Conpost-Server mit dem in Electron eingebauten Node (mit node:sqlite) und öffnet
// das Programmfenster. Gegenstück zu bin/conpost-app.py (GTK/WebKit), gleiches Verhalten:
// Größe/Position merken, Ansichtsgröße über window.webkit.messageHandlers.conpostZoom,
// fremde Links im normalen Browser.
//
// Damit geplante Beiträge auch bei geschlossenem Fenster gepostet werden, läuft Conpost nach dem
// Schließen im Infobereich (neben der Uhr) weiter und startet auf Wunsch beim Anmelden mit.
//   Conpost --tray    nur im Infobereich starten (so startet es beim Anmelden)
//   Conpost --smoke   Starttest: Server starten, Startseite abrufen, Ergebnis ausgeben, beenden
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, screen, nativeImage } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const PORT = Number(process.env.CONPOST_PORT || 7810);
const URL = `http://127.0.0.1:${PORT}/`;
const HOME = os.homedir();
const STATE_FILE = path.join(HOME, '.config', 'conpost', 'window.json');
const LOG = path.join(HOME, '.cache', 'conpost', 'server.log');
const MIN_W = 900, MIN_H = 620;
const START_HIDDEN = process.argv.includes('--tray');
const SMOKE = process.argv.includes('--smoke');

// Programmdateien: im fertigen Paket unter resources/, beim Entwickeln direkt aus dem Projekt
const SRC = app.isPackaged ? path.join(process.resourcesPath, 'app-src') : path.resolve(__dirname, '..', '..');
const FFMPEG_DIR = app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg') : path.join(__dirname, 'ffmpeg');
const ICON = app.isPackaged ? path.join(SRC, 'assets', 'conpost-icon.png') : path.join(__dirname, 'build', 'icon.png');
const TRAY_ICON = path.join(__dirname, 'build', 'tray.png');

app.setName('Conpost');
if (process.platform === 'win32') app.setAppUserModelId('de.noosmedia.conpost');

let win = null;
let tray = null;
let serverProc = null;
let quitting = false;
let zoom = 1;

function get(url, timeout = 2000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve(res.statusCode === 200 ? body : null));
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
// Startseite prüfen (die /api/-Adressen verlangen den Zugangsschlüssel)
const serverOk = async () => (await get(URL)) !== null;

async function ensureServer() {
  if (await serverOk()) return true; // läuft schon (z. B. Linux-Dienst conpost.service)
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  const out = fs.openSync(LOG, 'a');
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', CONPOST_PORT: String(PORT) };
  // mitgeliefertes ffmpeg/ffprobe vorne in den Suchpfad (unter Windows heißt der Schlüssel „Path“)
  if (fs.existsSync(FFMPEG_DIR)) {
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    env[key] = FFMPEG_DIR + path.delimiter + (env[key] || '');
  }
  serverProc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(SRC, 'server', 'index.js')], {
    cwd: SRC, env, stdio: ['ignore', out, out], windowsHide: true,
  });
  serverProc.on('exit', () => { serverProc = null; });
  for (let i = 0; i < 100; i++) {
    if (await serverOk()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}
function saveState(patch) {
  try {
    const st = { ...loadState(), ...patch };
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(st));
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch { /* ignorieren */ }
}

// ---- Beim Anmelden starten (Windows/macOS über das System, AppImage über ~/.config/autostart)
const AUTOSTART_FILE = path.join(HOME, '.config', 'autostart', 'conpost.desktop');
function autostartSupported() {
  return process.platform === 'win32' || process.platform === 'darwin' || !!process.env.APPIMAGE;
}
function setAutostart(on) {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin: on, args: ['--tray'] });
  } else if (process.env.APPIMAGE) {
    try {
      if (on) {
        fs.mkdirSync(path.dirname(AUTOSTART_FILE), { recursive: true });
        fs.writeFileSync(AUTOSTART_FILE, `[Desktop Entry]\nType=Application\nName=Conpost\nExec="${process.env.APPIMAGE}" --tray\nIcon=conpost\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`);
      } else fs.rmSync(AUTOSTART_FILE, { force: true });
    } catch { /* ignorieren */ }
  }
  saveState({ autostart: on });
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function buildTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(TRAY_ICON));
  } catch { return; }
  tray.setToolTip('Conpost');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Conpost öffnen', click: showWindow },
    ...(autostartSupported() ? [{
      label: 'Beim Anmelden starten', type: 'checkbox', checked: loadState().autostart !== false,
      click: (item) => { setAutostart(item.checked); tray.setContextMenu(menu()); },
    }] : []),
    { type: 'separator' },
    { label: 'Beenden (geplante Beiträge werden dann nicht gepostet)', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showWindow);
}

function onScreen(x, y, w) {
  const cx = x + Math.round(w / 2), cy = y + 40;
  return screen.getAllDisplays().some(({ bounds: b }) => cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height);
}
function minSize(z) {
  let w = Math.round(MIN_W * z), h = Math.round(MIN_H * z);
  for (const d of screen.getAllDisplays()) { w = Math.min(w, d.workArea.width - 40); h = Math.min(h, d.workArea.height - 40); }
  return [Math.max(w, 640), Math.max(h, 440)];
}
const isOwn = (u) => u.startsWith(`http://127.0.0.1:${PORT}`) || u.startsWith(`http://localhost:${PORT}`);

async function createWindow(hidden = false) {
  const st = loadState();
  const w = Math.max(MIN_W, st.width || 1440), h = Math.max(MIN_H, st.height || 920);
  const pos = Number.isFinite(st.x) && Number.isFinite(st.y) && onScreen(st.x, st.y, w) ? { x: st.x, y: st.y } : {};
  win = new BrowserWindow({
    width: w, height: h, ...pos, minWidth: MIN_W, minHeight: MIN_H,
    title: 'Conpost', backgroundColor: '#07061a', show: false, autoHideMenuBar: true,
    icon: fs.existsSync(ICON) ? ICON : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  win.on('page-title-updated', (e) => e.preventDefault());
  if (st.maximized) win.maximize();
  if (!hidden) win.once('ready-to-show', () => win.show());

  // Größe/Position merken (nur im normalen Zustand)
  let geo = { width: w, height: h, x: st.x, y: st.y, maximized: !!st.maximized };
  const track = () => {
    if (!win || win.isMaximized() || win.isFullScreen() || win.isMinimized()) return;
    const b = win.getBounds();
    geo = { ...geo, width: b.width, height: b.height, x: b.x, y: b.y };
  };
  win.on('resize', track);
  win.on('move', track);
  win.on('maximize', () => { geo.maximized = true; });
  win.on('unmaximize', () => { geo.maximized = false; track(); });
  // Schließen = in den Infobereich, damit geplante Beiträge weiter gepostet werden
  win.on('close', (e) => {
    saveState(geo);
    if (quitting || !tray) return;
    e.preventDefault();
    win.hide();
    if (!loadState().trayHint && Notification.isSupported()) {
      saveState({ trayHint: true });
      new Notification({ title: 'Conpost läuft weiter', body: 'Geplante Beiträge werden weiter gepostet. Öffnen und Beenden über das Conpost-Symbol neben der Uhr.' }).show();
    }
  });
  win.on('closed', () => { win = null; });

  // fremde Seiten und window.open() (z. B. Anmeldung bei einer Plattform) im normalen Browser öffnen
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url && !url.startsWith('about:')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isOwn(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  // F5 lädt neu, F12 öffnet die Entwicklerwerkzeuge (nur mit --dev)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F5') { win.webContents.reloadIgnoringCache(); e.preventDefault(); }
    if (input.key === 'F12' && process.argv.includes('--dev')) win.webContents.toggleDevTools();
  });
  win.webContents.on('did-finish-load', () => win && win.webContents.setZoomFactor(zoom));

  if (await ensureServer()) {
    win.loadURL(URL);
  } else {
    const html = `<body style="background:#07061a;color:#f4f2ff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0">
      <div style="text-align:center"><h2>Der Conpost-Server konnte nicht gestartet werden.</h2><p>Protokoll: ${LOG}</p></div></body>`;
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    if (hidden) win.show();
  }
}

// Ansichtsgröße aus der Oberfläche (Palettensymbol oder Einstellungen → Darstellung, Strg+/-)
ipcMain.on('conpost:zoom', (_e, percent) => {
  const z = Number(percent) / 100;
  if (!(z >= 0.5 && z <= 2) || !win) return;
  zoom = z;
  win.webContents.setZoomFactor(z);
  win.setMinimumSize(...minSize(z));
});

async function smokeTest() {
  const ok = await ensureServer();
  const html = ok ? await get(URL, 5000) : null;
  const result = { server: ok, page: !!html && html.includes('Conpost'), node: process.versions.node, electron: process.versions.electron };
  const text = JSON.stringify(result);
  if (process.env.CONPOST_SMOKE_OUT) fs.writeFileSync(process.env.CONPOST_SMOKE_OUT, text);
  console.log(text);
  if (serverProc) serverProc.kill();
  app.exit(result.server && result.page ? 0 : 1);
}

if (SMOKE) {
  app.whenReady().then(smokeTest);
} else if (!app.requestSingleInstanceLock()) {
  app.quit(); // Conpost läuft schon → das vorhandene Fenster kommt nach vorne
} else {
  app.on('second-instance', (_e, argv) => { if (!argv.includes('--tray')) showWindow(); });
  app.whenReady().then(() => {
    // Beim allerersten Start: beim Anmelden mitstarten (wie conpost.service unter Linux)
    if (loadState().autostart === undefined && autostartSupported()) setAutostart(true);
    buildTray();
    createWindow(START_HIDDEN && !!tray);
  });
  app.on('activate', showWindow); // macOS: Klick auf das Dock-Symbol
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!tray) app.quit(); });
  // Server beenden, den dieses Programm selbst gestartet hat
  app.on('quit', () => { if (serverProc) serverProc.kill(); });
}
