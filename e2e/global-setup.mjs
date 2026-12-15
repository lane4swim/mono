// Einmal pro Lauf: E2E-Datenbank leeren und migrieren, Demo-Daten seeden,
// API und Webserver starten. Die Zugangsdaten erzeugt der Seed zufällig;
// sie werden aus seiner Ausgabe gelesen und für die Tests in .cache/
// abgelegt. Rückgabe ist die Teardown-Funktion, die beide Server stoppt.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startWebServer } from './server.mjs';
import { API_PORT, WEB_PORT, CREDENTIALS_FILE } from './env.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_DIR = path.resolve(HERE, '../apps/api');

// Die E2E-Datenbank wird bei jedem Lauf komplett zurückgesetzt. Damit das
// nie die Entwicklungs- oder Integrationsdatenbank trifft, muss ihr Name
// "e2e" enthalten.
export function resolveE2eDatabaseUrl(env = process.env) {
  let url = env.E2E_DATABASE_URL;
  if (!url && env.DATABASE_URL) {
    const derived = new URL(env.DATABASE_URL);
    derived.pathname = '/lane1_e2e';
    url = derived.toString();
  }
  if (!url) throw new Error('E2E_DATABASE_URL (oder DATABASE_URL als Vorlage) fehlt.');
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!dbName.includes('e2e')) {
    throw new Error(`Abgebrochen: die E2E-Datenbank "${dbName}" wird zurückgesetzt und muss "e2e" im Namen tragen.`);
  }
  return url;
}

// Seed-Ausgabe: "     <rolle> <email> / <passwort>" je Demo-Konto.
export function parseSeedLogins(output) {
  const logins = {};
  for (const line of output.split('\n')) {
    const match = line.match(/^\s+(superadmin|admin|trainer|athlete|referee|parent)\s+(\S+@\S+)\s+\/\s+(\S+)\s*$/);
    if (match) logins[match[1]] = { email: match[2], password: match[3] };
  }
  return logins;
}

async function waitForHealth(url, child, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`API beendet mit Code ${child.exitCode}`);
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* API startet noch */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`API unter ${url} nicht bereit nach ${timeoutMs} ms`);
}

export default async function globalSetup() {
  const databaseUrl = resolveE2eDatabaseUrl();
  const apiEnv = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: String(API_PORT),
    CORS_ORIGIN: `http://127.0.0.1:${WEB_PORT}`,
    FRONTEND_BASE_URL: `http://127.0.0.1:${WEB_PORT}`,
    // Die Smoke-Suite prüft Anmeldung und Navigation ohne zweiten Faktor;
    // die MFA-Pflicht ist durch Unit- und Integrationstests abgedeckt.
    MFA_ENFORCE: 'false',
  };

  execFileSync('npx', ['prisma', 'migrate', 'reset', '--force', '--skip-seed', '--skip-generate'], {
    cwd: API_DIR, env: apiEnv, stdio: ['ignore', 'ignore', 'inherit'],
  });
  const seedOutput = execFileSync('npx', ['tsx', 'prisma/seed.ts'], {
    cwd: API_DIR, env: { ...apiEnv, SEED_CONFIRM: 'yes-demo-data' }, encoding: 'utf8',
  });
  const logins = parseSeedLogins(seedOutput);
  for (const role of ['superadmin', 'admin', 'trainer', 'athlete']) {
    if (!logins[role]) throw new Error(`Seed-Ausgabe enthält kein Login für ${role}:\n${seedOutput}`);
  }
  mkdirSync(path.dirname(CREDENTIALS_FILE), { recursive: true });
  writeFileSync(CREDENTIALS_FILE, JSON.stringify(logins, null, 2));

  const api = spawn('npx', ['tsx', 'src/index.ts'], {
    cwd: API_DIR, env: apiEnv, stdio: ['ignore', 'ignore', 'inherit'], detached: true,
  });
  const stopApi = () => { try { process.kill(-api.pid, 'SIGTERM'); } catch { /* bereits beendet */ } };
  try {
    await waitForHealth(`http://127.0.0.1:${API_PORT}/health`, api);
  } catch (err) {
    stopApi();
    throw err;
  }
  const web = await startWebServer({ port: WEB_PORT, apiOrigin: `http://127.0.0.1:${API_PORT}` });

  return async () => {
    await new Promise((resolve) => web.close(resolve));
    stopApi();
  };
}
