// Speicherorte von Conpost
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG_DIR = path.join(os.homedir(), '.config', 'conpost');
export const DATA_DIR = path.join(os.homedir(), '.local', 'share', 'conpost');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const CACHE_DIR = path.join(os.homedir(), '.cache', 'conpost');
export const THUMB_DIR = path.join(CACHE_DIR, 'thumbs');
export const DB_FILE = path.join(CONFIG_DIR, 'conpost.db');
export const KEY_FILE = path.join(CONFIG_DIR, 'secret.key');
export const TOKEN_FILE = path.join(CONFIG_DIR, 'access.token');
export const PORT = Number(process.env.CONPOST_PORT || 7810);
export const HOST = '127.0.0.1';
export const BASE_URL = `http://${HOST}:${PORT}`;

for (const d of [CONFIG_DIR, DATA_DIR, MEDIA_DIR, CACHE_DIR, THUMB_DIR]) {
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
}
