// Katalog aller Plattformen: Darstellung, Formate, Grenzen, Anmeldung, Einrichtung.
// Wird auch an die Oberfläche geliefert (GET /api/platforms).
//
// auth:
//   'oauth2'      → Anmeldung über die Seite der Plattform. Dafür braucht Conpost einmalig
//                   die Client-ID/das Client-Secret einer eigenen Entwickler-App bei der Plattform.
//   'credentials' → Zugangsdaten werden direkt in Conpost eingetragen (App-Passwort, Token).
//
// Hinweis: Die Angaben zu Grenzen und Freigaben entsprechen dem Stand der Programmierung und
// sind nicht mit echten Konten geprüft. Plattformen ändern ihre Bedingungen regelmäßig.

export const FORMATS = {
  post: { label: 'Beitrag', icon: 'image' },
  carousel: { label: 'Karussell', icon: 'layers' },
  reel: { label: 'Reel', icon: 'clapper' },
  story: { label: 'Story', icon: 'circle-dot' },
  short: { label: 'Short', icon: 'zap' },
  video: { label: 'Video', icon: 'film' },
  pin: { label: 'Pin', icon: 'pin' },
  text: { label: 'Textbeitrag', icon: 'text' },
};

export const PLATFORMS = {
  instagram: {
    name: 'Instagram',
    color: '#E1306C',
    gradient: ['#feda75', '#d62976', '#4f5bd5'],
    auth: 'oauth2',
    formats: ['post', 'carousel', 'reel', 'story'],
    captionMax: 2200,
    hashtagMax: 30,
    needsMedia: true,
    needsPublicMedia: true,
    media: { image: true, video: true, maxImages: 10, videoMaxSec: { reel: 900, story: 60 }, aspect: { reel: '9:16', story: '9:16' } },
    features: { publish: true, stats: true, postStats: true, comments: true, reply: true },
    redirectPath: '/oauth/callback/instagram',
    redirectHost: 'localhost', // Meta lässt im Entwicklungsmodus nur http://localhost automatisch zu
    setup: {
      portal: 'https://developers.facebook.com/apps',
      steps: [
        'Instagram läuft über dieselbe Meta-App wie Facebook. Ist Facebook schon eingerichtet, ist hier nichts weiter einzutragen.',
        'In der Meta-App beim Anwendungsfall „Instagram API“ → „API-Einrichtung mit Facebook-Login“ die Inhalts-Berechtigungen hinzufügen.',
        'Dein Instagram-Konto muss ein Business- oder Creator-Konto sein und mit deiner Facebook-Seite verknüpft.',
        'Auf „Verbinden“ klicken, mit Facebook anmelden und Seite samt Instagram-Konto freigeben.',
      ],
      note: 'Instagram holt Bilder und Videos selbst ab. Conpost legt sie dafür kurz in die Medienablage (Einstellungen → „Medienablage“).',
    },
    appFields: [
      { key: 'client_id', label: 'Meta-App-ID (leer = wie Facebook)' },
      { key: 'client_secret', label: 'App-Geheimcode (leer = wie Facebook)', secret: true },
    ],
  },
  facebook: {
    name: 'Facebook',
    color: '#1877F2',
    gradient: ['#1877F2', '#42a5ff'],
    auth: 'oauth2',
    formats: ['post', 'video', 'reel', 'story', 'text'],
    captionMax: 63206,
    needsMedia: false,
    media: { image: true, video: true, maxImages: 10, aspect: { reel: '9:16' } },
    features: { publish: true, stats: true, postStats: true, comments: true, reply: true },
    redirectPath: '/oauth/callback/facebook',
    redirectHost: 'localhost', // Meta lässt im Entwicklungsmodus nur http://localhost automatisch zu
    setup: {
      portal: 'https://developers.facebook.com/apps',
      steps: [
        'Auf developers.facebook.com eine App vom Typ „Business“ anlegen.',
        'Produkt „Facebook Login for Business“ hinzufügen.',
        'Die unten stehende Weiterleitungsadresse bei „Gültige OAuth-Redirect-URIs“ eintragen.',
        'App-ID und App-Geheimcode (Einstellungen → Allgemein) hier eintragen.',
        'Beim Anmelden die Facebook-Seiten auswählen, auf denen Conpost posten darf.',
      ],
    },
    appFields: [
      { key: 'client_id', label: 'App-ID' },
      { key: 'client_secret', label: 'App-Geheimcode', secret: true },
    ],
  },
  tiktok: {
    name: 'TikTok',
    color: '#25F4EE',
    gradient: ['#25F4EE', '#000000', '#FE2C55'],
    auth: 'oauth2',
    formats: ['video', 'post'],
    captionMax: 2200,
    needsMedia: true,
    media: { image: true, video: true, maxImages: 35, videoMaxSec: { video: 600 }, aspect: { video: '9:16' } },
    features: { publish: true, stats: true, postStats: true, comments: false, reply: false },
    redirectPath: '/oauth/callback/tiktok',
    setup: {
      portal: 'https://developers.tiktok.com/apps',
      steps: [
        'Auf developers.tiktok.com eine App anlegen.',
        'Produkte „Login Kit“ und „Content Posting API“ (mit „Direct Post“) hinzufügen.',
        'Die unten stehende Weiterleitungsadresse eintragen.',
        'Client Key und Client Secret hier eintragen.',
        'Bis TikTok die App geprüft hat, sind Beiträge nur als „privat“ (nur ich) möglich.',
      ],
      note: 'Kommentare lassen sich über die TikTok-Schnittstelle nicht abrufen. Foto-Beiträge holt TikTok über eine öffentliche, bei TikTok bestätigte Adresse ab.',
    },
    appFields: [
      { key: 'client_id', label: 'Client Key' },
      { key: 'client_secret', label: 'Client Secret', secret: true },
    ],
  },
  youtube: {
    name: 'YouTube',
    color: '#FF0000',
    gradient: ['#FF0000', '#ff6a3d'],
    auth: 'oauth2',
    formats: ['video', 'short'],
    captionMax: 5000,
    titleMax: 100,
    needsMedia: true,
    media: { image: false, video: true, maxImages: 0, videoMaxSec: { short: 180 }, aspect: { short: '9:16' } },
    features: { publish: true, stats: true, postStats: true, comments: true, reply: true },
    redirectPath: '/oauth/callback/youtube',
    setup: {
      portal: 'https://console.cloud.google.com/apis/credentials',
      steps: [
        'In der Google Cloud Console ein Projekt anlegen.',
        '„YouTube Data API v3“ und „YouTube Analytics API“ aktivieren.',
        'OAuth-Zustimmungsbildschirm einrichten und dich selbst als Testnutzer eintragen.',
        'Anmeldedaten → „OAuth-Client-ID“ → Typ „Webanwendung“, die unten stehende Weiterleitungsadresse eintragen.',
        'Client-ID und Clientschlüssel hier eintragen.',
      ],
      note: 'Shorts sind senkrechte Videos bis 3 Minuten. Conpost hängt dafür automatisch #Shorts an.',
    },
    appFields: [
      { key: 'client_id', label: 'Client-ID' },
      { key: 'client_secret', label: 'Clientschlüssel', secret: true },
    ],
  },
  pinterest: {
    name: 'Pinterest',
    color: '#E60023',
    gradient: ['#E60023', '#ff5a7a'],
    auth: 'oauth2',
    formats: ['pin'],
    captionMax: 500,
    titleMax: 100,
    needsMedia: true,
    media: { image: true, video: true, maxImages: 1, aspect: { pin: '2:3' } },
    features: { publish: true, stats: true, postStats: true, comments: false, reply: false },
    options: [{ key: 'board_id', label: 'Pinnwand', type: 'board', required: true }],
    redirectPath: '/oauth/callback/pinterest',
    redirectHost: 'localhost', // Pinterest erlaubt http nur mit localhost (nicht 127.0.0.1)
    setup: {
      portal: 'https://developers.pinterest.com/apps/',
      steps: [
        'Auf developers.pinterest.com eine App anlegen (Business-Konto nötig).',
        'Die unten stehende Weiterleitungsadresse eintragen.',
        'App-ID und App-Geheimschlüssel hier eintragen.',
      ],
      note: 'Pinterest bietet keine Kommentar-Schnittstelle an.',
    },
    appFields: [
      { key: 'client_id', label: 'App-ID' },
      { key: 'client_secret', label: 'App-Geheimschlüssel', secret: true },
    ],
  },
  linkedin: {
    name: 'LinkedIn',
    color: '#0A66C2',
    gradient: ['#0A66C2', '#38a3ff'],
    auth: 'oauth2',
    formats: ['post', 'video', 'text'],
    captionMax: 3000,
    needsMedia: false,
    media: { image: true, video: true, maxImages: 20 },
    features: { publish: true, stats: true, postStats: true, comments: true, reply: true },
    redirectPath: '/oauth/callback/linkedin',
    setup: {
      portal: 'https://www.linkedin.com/developers/apps',
      steps: [
        'Auf linkedin.com/developers eine App anlegen (eine LinkedIn-Unternehmensseite ist dafür nötig).',
        'Produkte „Sign In with LinkedIn using OpenID Connect“ und „Share on LinkedIn“ anfragen.',
        'Für Unternehmensseiten und Statistiken zusätzlich „Community Management API“ anfragen.',
        'Die unten stehende Weiterleitungsadresse unter „Auth“ eintragen.',
        'Client-ID und Primary Client Secret hier eintragen.',
      ],
    },
    appFields: [
      { key: 'client_id', label: 'Client-ID' },
      { key: 'client_secret', label: 'Client Secret', secret: true },
      { key: 'org', label: 'Unternehmensseiten einbeziehen? (ja/nein – „ja“ nur mit freigeschalteter Community Management API)', placeholder: 'nein' },
    ],
  },
  x: {
    name: 'X (Twitter)',
    color: '#e7e7e7',
    gradient: ['#3a3a3a', '#000000'],
    auth: 'oauth2',
    formats: ['post', 'text', 'video'],
    captionMax: 280,
    needsMedia: false,
    media: { image: true, video: true, maxImages: 4, videoMaxSec: { video: 140 } },
    features: { publish: true, stats: true, postStats: true, comments: true, reply: true },
    redirectPath: '/oauth/callback/x',
    setup: {
      portal: 'https://developer.x.com/en/portal/dashboard',
      steps: [
        'Im X-Entwicklerportal ein Projekt und eine App anlegen.',
        '„User authentication settings“: OAuth 2.0, Typ „Web App“, Rechte „Read and write“.',
        'Die unten stehende Weiterleitungsadresse als „Callback URI“ eintragen.',
        'OAuth-2.0-Client-ID und Client Secret hier eintragen.',
      ],
      note: 'Bei X sind Lesen (Statistiken, Antworten) und häufiges Posten nur mit einem kostenpflichtigen API-Zugang möglich.',
    },
    appFields: [
      { key: 'client_id', label: 'OAuth-2.0-Client-ID' },
      { key: 'client_secret', label: 'Client Secret', secret: true },
    ],
  },
  threads: {
    name: 'Threads',
    color: '#ffffff',
    gradient: ['#5b5b5b', '#101010'],
    auth: 'oauth2',
    formats: ['text', 'post', 'carousel', 'video'],
    captionMax: 500,
    needsMedia: false,
    needsPublicMedia: true,
    media: { image: true, video: true, maxImages: 20 },
    features: { publish: true, stats: true, postStats: true, comments: true, reply: true },
    redirectPath: '/oauth/callback/threads',
    redirectHost: 'localhost',
    // Threads verlangt für „Callback-URLs umleiten“ zwingend https (keine localhost-Ausnahme).
    // Conpost legt dafür eine Weiterleitungsseite in der Medienablage ab.
    httpsBridge: true,
    setup: {
      portal: 'https://developers.facebook.com/apps',
      steps: [
        'Medienablage einrichten (Einstellungen → „Medienablage“) – Threads erlaubt nur https-Rückkehradressen.',
        'Auf developers.facebook.com eine App mit dem Anwendungsfall „Auf Threads API zugreifen“ anlegen.',
        'Die unten stehende Weiterleitungsadresse bei „Callback-URLs umleiten“ eintragen.',
        'Threads-App-ID und Threads-App-Geheimcode hier eintragen.',
      ],
      note: 'Die Rückkehr nach der Anmeldung läuft über eine kleine Seite in der Medienablage, die sofort an Conpost weiterleitet. Für Bilder und Videos wird die Medienablage ebenfalls gebraucht.',
    },
    appFields: [
      { key: 'client_id', label: 'Threads-App-ID' },
      { key: 'client_secret', label: 'Threads-App-Geheimschlüssel', secret: true },
    ],
  },
  bluesky: {
    name: 'Bluesky',
    color: '#1185FE',
    gradient: ['#1185FE', '#5ec2ff'],
    auth: 'credentials',
    formats: ['text', 'post', 'video'],
    captionMax: 300,
    needsMedia: false,
    media: { image: true, video: true, maxImages: 4, videoMaxSec: { video: 180 } },
    features: { publish: true, stats: true, postStats: true, comments: true, reply: true },
    credentialFields: [
      { key: 'service', label: 'Server', placeholder: 'https://bsky.social', default: 'https://bsky.social' },
      { key: 'identifier', label: 'Benutzername', placeholder: 'name.bsky.social' },
      { key: 'password', label: 'App-Passwort', secret: true, placeholder: 'xxxx-xxxx-xxxx-xxxx' },
    ],
    setup: {
      portal: 'https://bsky.app/settings/app-passwords',
      steps: [
        'In Bluesky: Einstellungen → Datenschutz und Sicherheit → App-Passwörter → „App-Passwort hinzufügen“.',
        'Benutzernamen und das neue App-Passwort hier eintragen. Dein normales Passwort bleibt geheim.',
      ],
    },
  },
  mastodon: {
    name: 'Mastodon',
    color: '#6364FF',
    gradient: ['#6364FF', '#563ACC'],
    auth: 'credentials',
    formats: ['text', 'post', 'video'],
    captionMax: 500,
    needsMedia: false,
    media: { image: true, video: true, maxImages: 4 },
    features: { publish: true, stats: true, postStats: true, comments: true, reply: true },
    credentialFields: [
      { key: 'instance', label: 'Server', placeholder: 'https://mastodon.social' },
      { key: 'token', label: 'Zugriffstoken', secret: true },
    ],
    setup: {
      portal: '',
      steps: [
        'Auf deinem Mastodon-Server: Einstellungen → Entwicklung → „Neue Anwendung“.',
        'Rechte „read“ und „write“ auswählen, speichern und „Dein Zugangs-Token“ kopieren.',
        'Server-Adresse und Token hier eintragen.',
      ],
    },
  },
  telegram: {
    name: 'Telegram',
    color: '#26A5E4',
    gradient: ['#26A5E4', '#6fd0ff'],
    auth: 'credentials',
    formats: ['text', 'post', 'video'],
    captionMax: 1024,
    needsMedia: false,
    media: { image: true, video: true, maxImages: 10 },
    features: { publish: true, stats: true, postStats: false, comments: false, reply: false },
    credentialFields: [
      { key: 'bot_token', label: 'Bot-Token', secret: true, placeholder: '123456:ABC…' },
      { key: 'chat_id', label: 'Kanal', placeholder: '@meinkanal oder -100…' },
    ],
    setup: {
      portal: 'https://t.me/BotFather',
      steps: [
        'In Telegram @BotFather öffnen, /newbot senden und den Bot-Token kopieren.',
        'Den Bot in deinem Kanal als Administrator mit dem Recht „Nachrichten senden“ hinzufügen.',
        'Bot-Token und Kanalnamen (z. B. @meinkanal) hier eintragen.',
      ],
    },
  },
};

export const PLATFORM_ORDER = ['instagram', 'tiktok', 'youtube', 'facebook', 'pinterest', 'linkedin', 'x', 'threads', 'bluesky', 'mastodon', 'telegram'];

// ------------------------------------------------------------------ Medienvorgaben je Beitragsart
// Aus den offiziellen Unterlagen der Plattformen, geprüft am 2026-12-08
// (Übersicht: Obsidian Projekt-Gehirn 10-Projekte/Conpost/Plattform-Formate.md).
// ratio  = empfohlenes Seitenverhältnis (Anzeige)
// min/max = erlaubtes Seitenverhältnis Breite/Höhe
// minSec/maxSec = Videolänge, maxMB = Dateigröße, src = woher die Angabe stammt
const R = (w, h) => w / h;
export const SPECS = {
  instagram: {
    post: { image: { ratio: '4:5 bis 1,91:1', min: R(4, 5), max: 1.91, maxMB: 8 }, video: { ratio: '9:16', min: 0.01, max: 10, minSec: 3, maxSec: 900, maxMB: 300 } },
    carousel: { image: { ratio: '4:5 bis 1,91:1', min: R(4, 5), max: 1.91, maxMB: 8 }, video: { min: 0.01, max: 10, minSec: 3, maxSec: 900, maxMB: 300 } },
    reel: { video: { ratio: '9:16', min: 0.01, max: 10, minSec: 3, maxSec: 900, maxMB: 300 } },
    story: { image: { ratio: '9:16', maxMB: 8 }, video: { ratio: '9:16', min: 0.1, max: 10, minSec: 3, maxSec: 60 } },
  },
  facebook: {
    post: { image: { maxMB: 4 } },
    video: { video: {} },
    reel: { video: { ratio: '9:16', min: R(9, 16), max: R(16, 9), minSec: 3, maxSec: 90, minPx: [540, 960] } },
    story: { image: { ratio: '9:16', maxMB: 10 }, video: { ratio: '9:16', minSec: 3, maxSec: 60 } },
  },
  tiktok: {
    video: { video: { maxSec: 600, maxMB: 4096, minPx: [360, 360], maxPx: 4096 } },
    post: { image: { maxMB: 20, maxCount: 35 } },
  },
  youtube: {
    video: { video: { ratio: '16:9' } },
    short: { video: { ratio: '9:16 oder 1:1', min: 0, max: 1, maxSec: 180 } },
  },
  pinterest: {
    pin: { image: { ratio: '2:3', maxMB: 20 }, video: { ratio: '1:1, 2:3, 4:5 oder 9:16', min: R(1, 2), max: 1.91, minSec: 4, maxSec: 900, maxMB: 2048 }, src: 'Pinterest-Vorgaben für Anzeigen' },
  },
  linkedin: {
    post: { video: { ratio: '16:9, 1:1, 4:5 oder 9:16', minSec: 3, maxSec: 1800, maxMB: 500 } },
    video: { video: { ratio: '16:9, 1:1, 4:5 oder 9:16', minSec: 3, maxSec: 1800, maxMB: 500 }, src: 'Seitenverhältnisse aus der LinkedIn-Hilfe für Videoanzeigen' },
  },
  x: {
    post: { image: { maxMB: 5, maxCount: 20 } },
    video: { video: { ratio: '16:9 oder 1:1', min: R(1, 3), max: 3, minSec: 0.5, maxSec: 1200, maxMB: 512 } },
  },
  threads: {
    post: { image: { max: 10, maxMB: 8 } },
    carousel: { image: { max: 10, maxMB: 8 }, video: { min: 0.01, max: 10, maxSec: 300, maxMB: 1024 } },
    video: { video: { ratio: '9:16', min: 0.01, max: 10, maxSec: 300, maxMB: 1024 } },
  },
  bluesky: {},
  mastodon: {
    post: { image: { maxMB: 16, maxCount: 4 } },
    video: { video: { maxMB: 99 } },
  },
  telegram: {
    post: { image: { maxMB: 10 } },
    video: { video: { maxMB: 50 } },
  },
};

// Cover (Titelbild) für Videos: image = eigenes Bild möglich, frame = Bild aus dem Video wählbar
export const COVERS = {
  instagram: { image: ['reel'], frame: ['reel'] },
  facebook: { image: ['video'] },
  youtube: { image: ['video', 'short'] },
  tiktok: { frame: ['video'] },
  pinterest: { image: ['pin'], frame: ['pin'] },
  linkedin: { image: ['post', 'video'] },
  mastodon: { image: ['post', 'video'] },
  telegram: { image: ['post', 'video'] },
};

for (const [k, p] of Object.entries(PLATFORMS)) {
  p.specs = SPECS[k] || {};
  p.cover = COVERS[k] || {};
}
