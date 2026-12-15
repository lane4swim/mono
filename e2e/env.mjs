// Gemeinsame Einstellungen für Konfiguration, Setup und Tests.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const API_PORT = Number(process.env.E2E_API_PORT ?? 3100);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5180);
export const BASE_URL = `http://127.0.0.1:${WEB_PORT}`;
export const CREDENTIALS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.cache', 'credentials.json');
