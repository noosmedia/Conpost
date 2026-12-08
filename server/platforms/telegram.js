// Telegram – Bot-API: Bot postet als Administrator in einen Kanal
import { get, post, fileBlob, PlatformError } from './http.js';

const api = (c, method) => `https://api.telegram.org/bot${String(c.bot_token || '').trim()}/${method}`;

function unwrap(r) {
  if (r && r.ok === false) throw new PlatformError(`Telegram: ${r.description || 'Fehler'}`);
  return r?.result ?? r;
}

async function call(credentials, method, body) {
  try {
    return unwrap(body === undefined ? await get(api(credentials, method)) : await post(api(credentials, method), body, { timeout: 15 * 60000 }));
  } catch (e) {
    if (e.status === 401 || e.status === 404) throw new PlatformError('Telegram: Der Bot-Token ist ungültig.', { authExpired: true, status: e.status });
    if (e.status === 400 && /chat not found/i.test(e.message)) throw new PlatformError('Telegram: Kanal nicht gefunden. Ist der Bot dort Administrator?');
    throw e;
  }
}

const chatId = (c) => String(c.chat_id || '').trim();

export default {
  async login({ fields }) {
    const credentials = { bot_token: String(fields.bot_token || '').trim(), chat_id: chatId(fields) };
    if (!credentials.bot_token || !credentials.chat_id) throw new PlatformError('Bitte Bot-Token und Kanal eintragen.');
    await call(credentials, 'getMe');
    const chat = await call(credentials, 'getChat', { chat_id: credentials.chat_id });
    credentials.chat_id = String(chat.id);
    return { credentials, expires: null };
  },

  async accounts({ credentials }) {
    const chat = await call(credentials, 'getChat', { chat_id: credentials.chat_id });
    return [{ remote_id: String(chat.id), name: chat.title || chat.username || 'Telegram-Kanal', handle: chat.username ? '@' + chat.username : '', avatar: '', kind: chat.type || 'channel', meta: { username: chat.username || '' } }];
  },

  async publish(ctx, { media, cover, caption }) {
    const c = ctx.credentials;
    const chat = chatId(c);
    let msg;
    if (!media.length) {
      if (!caption) throw new PlatformError('Der Beitrag ist leer.');
      msg = await call(c, 'sendMessage', { chat_id: chat, text: caption.slice(0, 4096) });
    } else if (media.length === 1) {
      const m = media[0];
      const fd = new FormData();
      fd.set('chat_id', chat);
      if (caption) fd.set('caption', caption.slice(0, 1024));
      if (m.type === 'video') {
        fd.set('video', fileBlob(m.path, m.mime), m.original_name || 'video.mp4'); fd.set('supports_streaming', 'true');
        // Cover für das Video (sendVideo „cover“, Upload per attach://)
        if (cover?.media) { fd.set('coverfile', fileBlob(cover.media.path, cover.media.mime), cover.media.original_name || 'cover.jpg'); fd.set('cover', 'attach://coverfile'); }
      }
      else fd.set('photo', fileBlob(m.path, m.mime), m.original_name || 'bild.jpg');
      msg = await call(c, m.type === 'video' ? 'sendVideo' : 'sendPhoto', fd);
    } else {
      const fd = new FormData();
      fd.set('chat_id', chat);
      const items = media.slice(0, 10).map((m, i) => {
        fd.set(`f${i}`, fileBlob(m.path, m.mime), m.original_name || `datei${i}`);
        return { type: m.type === 'video' ? 'video' : 'photo', media: `attach://f${i}`, ...(i === 0 && caption ? { caption: caption.slice(0, 1024) } : {}) };
      });
      fd.set('media', JSON.stringify(items));
      const list = await call(c, 'sendMediaGroup', fd);
      msg = Array.isArray(list) ? list[0] : list;
    }
    const user = ctx.meta.username;
    return { remote_id: String(msg.message_id), remote_url: user ? `https://t.me/${user}/${msg.message_id}` : null };
  },

  async accountStats(ctx) {
    const n = await call(ctx.credentials, 'getChatMemberCount', { chat_id: chatId(ctx.credentials) });
    return { followers: typeof n === 'number' ? n : null };
  },
  // Beitrags-Statistiken und Kommentare: über die Bot-API nicht abrufbar
};
