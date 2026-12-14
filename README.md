<img src="assets/conpost-icon.svg" width="72" height="72" alt="">

# Conpost

Deine Social-Media-Zentrale: Inhalte **importieren, planen und automatisch posten** – auf Instagram, TikTok, YouTube, Facebook,
Pinterest, LinkedIn, X, Threads, Bluesky, Mastodon und Telegram. Mit Übersicht, Statistiken, Kommentar-Posteingang und Auto-Antworten.

## Starten

```bash
npm install                # einmalig
./bin/install-desktop.sh   # einmalig: Server-Dienst, Startmenü-Eintrag und Symbol einrichten
./bin/conpost              # oder „Conpost“ im Startmenü
```

Conpost öffnet ein eigenes Programmfenster (GTK + WebKit, `bin/conpost-app.py`) und merkt sich Größe, Position und „maximiert“
(`~/.config/conpost/window.json`). Der Server mit der Automatik läuft als Benutzerdienst `conpost.service` und startet beim Anmelden –
geplante Beiträge werden also auch gepostet, wenn das Fenster zu ist (der Rechner muss laufen). Zustand: `systemctl --user status conpost`.

## Was Conpost kann

| Bereich | Funktionen |
|---|---|
| **Übersicht** | Follower, Reichweite, Aufrufe, Interaktionsrate, geplante Beiträge, neue Kommentare · animierte Diagramme je Plattform · Kanal-Karten · nächste Beiträge · Top-Beiträge · beste Posting-Zeiten (Heatmap) · Verlauf |
| **Statistiken** | je Kanal oder alle · 7/30/90/365 Tage · Follower, Reichweite, Interaktionen · Plattform-Vergleich · Beitrags-Tabelle mit Aufrufen, Likes, Kommentaren, Teilungen, Speicherungen |
| **Beitrag erstellen** | mehrere Kanäle auf einmal · Format je Kanal (Beitrag, Karussell, Reel, Story, Short, Video, Pin, Text) · Text je Plattform anpassbar · Zeichenzähler und Prüfung der Plattform-Grenzen · Telefon-Vorschau · erster Kommentar · KI-Texthilfe · sofort posten, planen, Warteschlange, Entwurf |
| **Kalender** | Monat und Woche · Beiträge per Ziehen verschieben · Klick auf freien Tag legt Beitrag an |
| **Warteschlange** | feste Sendezeiten je Wochentag · Conpost verteilt Beiträge automatisch auf die nächsten freien Zeiten · Reihenfolge per Ziehen · immergrüne Inhalte automatisch erneut einplanen |
| **Mediathek** | Bilder und Videos hochladen (auch Ziehen & Ablegen überall), ganze Ordner importieren, Inhaltsplan (CSV/JSON) importieren · Schlagwörter, Favoriten · Auswahl automatisch einplanen |
| **Kommentare** | alle Kommentare aller Kanäle an einem Ort · Stimmung (Lob, Frage, Kritik) · antworten · KI-Antwortvorschlag |
| **Automatik** | Regeln für Auto-Antworten (Schlagwörter, Fragen, Lob, Kritik) mit Vorlage oder KI-Antwort, ausblenden, erledigen |
| **Kanäle** | Konten verbinden · Schritt-für-Schritt-Anleitung je Plattform · Status und Abgleich |
| **Allgemein** | Hell, dunkel oder wie das System · 9 Farbwelten · optionales Bergpanorama · Ansichtsgröße 70–150 % · animierter Hintergrund (abschaltbar) · Beispieldaten zum Ausprobieren · `Strg+N` neuer Beitrag · `Strg+B` Seitenleiste |

## Darstellung

Über das Palettensymbol oben rechts oder **Einstellungen → Darstellung** wählst du Farbwelt, Modus, Panorama und Ansichtsgröße. Die fünf Direktstufen reichen von 80 bis 120 %. Mit `Strg` und `+` oder `-` erreichst du weitere Stufen von 70 bis 150 %. `Strg+0` stellt die ursprüngliche Größe wieder her. Zoom und Panorama merkt sich Conpost pro Gerät und Browserprofil.

Auf der Übersicht öffnen die Schaltflächen unter der Begrüßung Kalender, Entwürfe und Kommentare. Ein Klick auf eine Plattform in der Diagrammlegende blendet ihre Kurve aus oder wieder ein. Die Zeitachse reicht innerhalb des gewählten Zeitraums vom ersten bis zum letzten vorhandenen Messwert.

## Kanäle verbinden – wichtig zu wissen

Die großen Plattformen erlauben das Posten **nicht** mit Benutzername und Passwort, sondern nur über ihre offiziellen Schnittstellen:

- **Instagram, Facebook, TikTok, YouTube, Pinterest, LinkedIn, X, Threads:** einmalig eine eigene (kostenlose) Entwickler-App bei der
  Plattform anlegen und deren Client-ID/Secret in Conpost eintragen. Danach meldest du dich mit „Verbinden“ ganz normal auf der Seite der
  Plattform an. Conpost speichert nur das Zugangs-Token, verschlüsselt. Die Anleitung je Plattform steht in Conpost unter „Kanäle“.
- **Bluesky, Mastodon, Telegram:** Zugangsdaten direkt in Conpost eintragen (App-Passwort bzw. Token).
- Einige Plattformen geben neue Apps erst nach einer Prüfung voll frei (z. B. TikTok: bis dahin nur private Beiträge) oder verlangen
  für bestimmte Funktionen einen kostenpflichtigen Zugang (X). Das bestimmt die Plattform, nicht Conpost.
- **Instagram, Threads und TikTok-Fotos** holen Bilder/Videos selbst über eine öffentliche Adresse ab. Dafür in den Einstellungen eine
  „Öffentliche Medien-Adresse“ eintragen (z. B. ein Tunnel auf `127.0.0.1:7810`). Von außen erreichbar sind dann nur signierte
  Medien-Links (`/pub/…`) und die Anmelde-Rückkehr (`/oauth/callback/…`), nie die Oberfläche.
- Verlangt eine Plattform eine `https`-Weiterleitungsadresse, in den Einstellungen die „Öffentliche Rückkehr-Adresse“ eintragen.

Die Anbindungen sind nach den offiziellen Schnittstellen programmiert, aber **noch nicht mit echten Konten getestet**.

## Inhaltsplan importieren (CSV)

Spalten (Kopfzeile, Komma oder Semikolon): `datum;titel;text;hashtags;medien;plattformen;format;link`

- `datum`: `24.12.2026 18:00` oder `2026-12-24 18:00` (leer = nächste freie Sendezeit der Warteschlange)
- `medien`: Dateiname aus der Mediathek (mehrere mit `|`)
- `plattformen`: z. B. `instagram, tiktok, youtube` (leer = alle aktiven Kanäle)

## Daten

- Datenbank (Einstellungen, Kanäle, Beiträge, Statistiken, Kommentare): `~/.config/conpost/conpost.db`
- Schlüssel zum Verschlüsseln der Zugangsdaten: `~/.config/conpost/secret.key` (nur für dich lesbar)
- Medien: `~/.local/share/conpost/media` · Vorschaubilder: `~/.cache/conpost/thumbs`
- Server-Protokoll: `~/.cache/conpost/server.log`

KI-Funktionen (optional) nutzen die Claude-API mit deinem eigenen API-Schlüssel (Einstellungen → KI-Assistent); jeder Aufruf wird über
dein Anthropic-Konto abgerechnet.

Benötigt: Node.js ≥ 22.5, ffmpeg/ffprobe, Python 3 mit GTK3/WebKit2GTK 4.1 (sonst Chrome/Chromium im App-Modus).
