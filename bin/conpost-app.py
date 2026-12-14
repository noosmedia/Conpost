#!/usr/bin/env python3
# Conpost – eigenes Programmfenster (GTK + WebKit), aufgebaut wie Medina.
# Startet bei Bedarf den Server-Dienst, merkt sich Größe, Position und „maximiert“.
import json
import os
import subprocess
import sys
import time
import urllib.request

import gi
gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, Gio, GLib, Gtk, WebKit2  # noqa: E402

DIR = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
PORT = int(os.environ.get("CONPOST_PORT", "7810"))
URL = f"http://127.0.0.1:{PORT}/"
ICON = os.path.join(DIR, "assets", "conpost-icon.svg")
STATE_FILE = os.path.expanduser("~/.config/conpost/window.json")
LOG = os.path.expanduser("~/.cache/conpost/server.log")
DEFAULT_W, DEFAULT_H = 1440, 920


def server_ok():
    try:
        with urllib.request.urlopen(URL, timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def ensure_server():
    if server_ok():
        return True
    # bevorzugt als Benutzerdienst (läuft unabhängig vom Fenster, startet bei Absturz neu)
    if subprocess.run(["systemctl", "--user", "cat", "conpost.service"], capture_output=True).returncode == 0:
        subprocess.run(["systemctl", "--user", "start", "conpost.service"], capture_output=True)
    else:
        os.makedirs(os.path.dirname(LOG), exist_ok=True)
        node = subprocess.run(["bash", "-lc", "command -v node"], capture_output=True, text=True).stdout.strip() or os.path.expanduser("~/.local/bin/node")
        subprocess.Popen([node, os.path.join(DIR, "server", "index.js")], cwd=DIR, stdout=open(LOG, "a"), stderr=subprocess.STDOUT, start_new_session=True)
    for _ in range(75):
        if server_ok():
            return True
        time.sleep(0.2)
    return False


def load_state():
    try:
        with open(STATE_FILE) as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(st):
    try:
        os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
        tmp = STATE_FILE + ".tmp"
        with open(tmp, "w") as f:
            json.dump(st, f)
        os.replace(tmp, STATE_FILE)
    except Exception:
        pass


def on_screen(x, y, w, h):
    """Liegt das Fenster (zumindest größtenteils) auf einem vorhandenen Bildschirm?"""
    display = Gdk.Display.get_default()
    for i in range(display.get_n_monitors()):
        g = display.get_monitor(i).get_geometry()
        cx, cy = x + w // 2, y + 40
        if g.x <= cx < g.x + g.width and g.y <= cy < g.y + g.height:
            return True
    return False


def main():
    GLib.set_prgname("conpost")
    GLib.set_application_name("Conpost")
    Gdk.set_program_class("Conpost")  # Fensterklasse „Conpost“ → passt zum Startmenü-Eintrag (Symbol in der Taskleiste)
    app = Gtk.Application(application_id="de.noosmedia.conpost", flags=Gio.ApplicationFlags.FLAGS_NONE)
    app.register(None)
    if app.get_is_remote():
        app.activate()  # Conpost läuft schon → vorhandenes Fenster nach vorne holen
        return 0

    state = {"win": None}

    def build_window():
        st = load_state()
        win = Gtk.ApplicationWindow(application=app, title="Conpost")
        win.set_size_request(900, 620)
        try:
            win.set_icon_from_file(ICON)
        except Exception:
            pass

        # zuletzt verwendete Größe/Position; sonst groß und mittig
        w, h = st.get("width", DEFAULT_W), st.get("height", DEFAULT_H)
        win.set_default_size(max(900, w), max(620, h))
        if "x" in st and "y" in st and on_screen(st["x"], st["y"], w, h):
            win.move(st["x"], st["y"])
        else:
            win.set_position(Gtk.WindowPosition.CENTER)
        if st.get("maximized"):
            win.maximize()

        ws = WebKit2.Settings()
        ws.set_enable_developer_extras("--dev" in sys.argv)
        ws.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.ALWAYS)
        ws.set_enable_smooth_scrolling(True)
        ws.set_enable_fullscreen(True)
        ws.set_enable_mediasource(True)
        ws.set_enable_webaudio(True)
        ws.set_media_playback_requires_user_gesture(False)
        ws.set_javascript_can_access_clipboard(True)
        # erlaubt das Öffnen der Anmeldeseiten der Plattformen (window.open aus Conpost)
        # (wird im normalen Browser geöffnet, nicht in Conpost)
        ws.set_javascript_can_open_windows_automatically(True)
        ws.set_enable_back_forward_navigation_gestures(False)
        view = WebKit2.WebView.new_with_settings(ws)
        view.set_background_color(Gdk.RGBA(0.03, 0.02, 0.1, 1))

        # Echter Seitenzoom hält Schrift, Dialoge und Media Queries im selben Maßstab.
        def on_zoom(manager, result):
            value = result.get_js_value()
            if value.is_number() and 70 <= value.to_double() <= 150:
                view.set_zoom_level(value.to_double() / 100)

        manager = view.get_user_content_manager()
        manager.connect("script-message-received::conpostZoom", on_zoom)
        manager.register_script_message_handler("conpostZoom")

        def open_external(uri):
            try:
                Gtk.show_uri_on_window(win, uri, Gtk.get_current_event_time())
            except Exception:
                subprocess.Popen(["xdg-open", uri])

        def on_policy(v, decision, dtype):
            if dtype == WebKit2.PolicyDecisionType.NEW_WINDOW_ACTION:
                open_external(decision.get_navigation_action().get_request().get_uri())
                decision.ignore()
                return True
            if dtype == WebKit2.PolicyDecisionType.NAVIGATION_ACTION:
                uri = decision.get_navigation_action().get_request().get_uri()
                if not uri.startswith(f"http://127.0.0.1:{PORT}"):
                    open_external(uri)
                    decision.ignore()
                    return True
            return False

        view.connect("decide-policy", on_policy)

        # window.open() aus der Oberfläche (Anmeldung bei einer Plattform) → im normalen Browser öffnen
        def on_create(v, action):
            uri = action.get_request().get_uri()
            if uri and not uri.startswith("about:"):
                open_external(uri)
            return None

        view.connect("create", on_create)
        # Standard-Kontextmenü von WebKit unterdrücken (außer mit --dev)
        view.connect("context-menu", lambda *a: "--dev" not in sys.argv)

        # Größe/Position merken (nur im normalen Zustand, nicht maximiert/Vollbild)
        geo = {"maximized": bool(st.get("maximized")), "fullscreen": False, "width": w, "height": h, "x": st.get("x"), "y": st.get("y")}

        def on_configure(widget, event):
            if not geo["maximized"] and not geo["fullscreen"]:
                ww, hh = widget.get_size()
                xx, yy = widget.get_position()
                geo.update(width=ww, height=hh, x=xx, y=yy)
            return False

        def on_state(widget, event):
            s = event.new_window_state
            geo["maximized"] = bool(s & Gdk.WindowState.MAXIMIZED)
            geo["fullscreen"] = bool(s & Gdk.WindowState.FULLSCREEN)
            return False

        def on_delete(widget, event):
            save_state({k: geo[k] for k in ("width", "height", "x", "y", "maximized") if geo.get(k) is not None})
            return False

        win.connect("configure-event", on_configure)
        win.connect("window-state-event", on_state)
        win.connect("delete-event", on_delete)

        if ensure_server():
            view.load_uri(URL)
        else:
            view.load_html(
                "<body style='background:#07061a;color:#f4f2ff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0'>"
                "<div style='text-align:center'><h2>Der Conpost-Server konnte nicht gestartet werden.</h2>"
                f"<p>Protokoll: {LOG}</p></div></body>", None)
        win.add(view)
        state["win"] = win
        return win

    def on_activate(*_):
        if state["win"] is None:
            build_window()
        state["win"].show_all()
        state["win"].present()

    app.connect("activate", on_activate)
    return app.run(None)


if __name__ == "__main__":
    sys.exit(main())
