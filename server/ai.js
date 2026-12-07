// KI-Hilfen über die Claude-API: Kommentar-Antworten, Texte, Hashtags, Stimmung
import Anthropic from '@anthropic-ai/sdk';
import { getSettings } from './db.js';
import { PLATFORMS } from './platforms/catalog.js';

let cached = { key: '', client: null };
function client() {
  const s = getSettings();
  const key = String(s.aiKey || process.env.ANTHROPIC_API_KEY || '').trim();
  if (!key) {
    const e = new Error('Für KI-Funktionen bitte in den Einstellungen einen Claude-API-Schlüssel eintragen.');
    e.status = 400;
    throw e;
  }
  if (cached.key !== key) cached = { key, client: new Anthropic({ apiKey: key }) };
  return { c: cached.client, model: s.aiModel || 'claude-opus-5-5', tone: s.aiTone || 'freundlich', signature: s.signature || '' };
}

export const aiAvailable = () => !!String(getSettings().aiKey || process.env.ANTHROPIC_API_KEY || '').trim();

async function ask(system, user, maxTokens = 2000) {
  const { c, model } = client();
  let res;
  try {
    res = await c.beta.messages.create({
      model,
      max_tokens: maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system,
      messages: [{ role: 'user', content: user }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw Object.assign(new Error('Der Claude-API-Schlüssel ist ungültig.'), { status: 400 });
    if (e instanceof Anthropic.RateLimitError) throw Object.assign(new Error('Die Claude-API ist gerade ausgelastet. Bitte gleich nochmal versuchen.'), { status: 429 });
    if (e instanceof Anthropic.APIError) throw Object.assign(new Error(`Claude-API: ${e.message}`), { status: 502 });
    throw e;
  }
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('Die KI hat diese Anfrage abgelehnt.'), { status: 422 });
  return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
}

const stripQuotes = (s) => s.replace(/^["„“']+|["“”']+$/g, '').trim();

export async function suggestReply({ comment, postTitle, platform, extra = '' }) {
  const { tone, signature } = client();
  const p = PLATFORMS[platform]?.name || platform;
  const system = `Du schreibst Antworten auf Kommentare unter Social-Media-Beiträgen im Namen des Kontoinhabers.
Ton: ${tone}. Sprache: die Sprache des Kommentars. Antworte kurz (1–2 Sätze), natürlich und menschlich, ohne Floskeln wie „Vielen Dank für Ihren Kommentar“.
Keine Hashtags. Keine Emojis. Erfinde keine Fakten, Preise oder Zusagen; bei Fragen, die du nicht sicher beantworten kannst, biete an, per Direktnachricht weiterzuhelfen.
Gib nur den Antworttext aus.${signature ? ` Unterschrift am Ende, wenn passend: ${signature}` : ''}`;
  const user = `Plattform: ${p}\nBeitrag: ${postTitle || '(unbekannt)'}\nKommentar von ${comment.author || 'jemandem'}: ${comment.text}${extra ? `\nZusätzlicher Hinweis: ${extra}` : ''}`;
  return stripQuotes(await ask(system, user, 1000));
}

export async function improveCaption({ text, platforms = [], goal = 'verbessern' }) {
  const names = platforms.map((p) => `${PLATFORMS[p]?.name || p} (max. ${PLATFORMS[p]?.captionMax || '?'} Zeichen)`).join(', ');
  const system = `Du bist Social-Media-Texter. Schreibe in der Sprache des Ausgangstextes. Ton: ${getSettings().aiTone || 'freundlich'}.
Gib nur den fertigen Text aus, ohne Erklärungen, ohne Anführungszeichen. Verwende niemals Emojis.`;
  const tasks = {
    verbessern: 'Verbessere den Text: packender Einstieg (Hook), klar, gut lesbar, Aufruf zum Handeln am Ende. Keine Emojis.',
    kuerzen: 'Kürze den Text deutlich, der Kern bleibt erhalten.',
    hashtags: 'Gib nur 8–15 passende Hashtags aus (Mischung aus großen und Nischen-Hashtags), durch Leerzeichen getrennt.',
    ideen: 'Schreibe 3 unterschiedliche Varianten des Textes, getrennt durch eine Zeile mit ---.',
    hook: 'Schreibe 5 kurze, starke Einstiegssätze (Hooks) zum Thema, je eine Zeile.',
  };
  const user = `${tasks[goal] || tasks.verbessern}\nZiel-Plattformen: ${names || 'allgemein'}\n\nText:\n${text || '(leer – schreibe einen passenden Beitragstext zum Thema aus dem Titel)'}`;
  return ask(system, user, 3000);
}

export async function classify(text) {
  try {
    const out = await ask('Ordne den Social-Media-Kommentar genau einer Klasse zu: positive, neutral, negative, question. Gib nur das eine Wort aus.', text, 200);
    const w = out.toLowerCase().match(/positive|neutral|negative|question/);
    return w ? w[0] : 'neutral';
  } catch {
    return null;
  }
}

// Einfache Einordnung ohne KI (für Regeln und als Ersatz)
export function quickSentiment(text = '') {
  const t = text.toLowerCase();
  if (/\?\s*$|\b(wie|wo|wann|was|warum|wieviel|wie viel|kann man|gibt es|how|where|when|what|why|price|preis)\b/.test(t)) return 'question';
  if (/(❤|😍|🔥|👏|😂|🥰|💯|super|toll|geil|klasse|mega|wow|love|great|amazing|danke|schön|stark|perfekt|cool|nice)/.test(t)) return 'positive';
  if (/(schlecht|mies|scheiß|scheiss|hass|fake|betrug|abzocke|enttäusch|langweilig|nervig|hate|bad|worst|spam|👎|😡|🤮)/.test(t)) return 'negative';
  return 'neutral';
}
