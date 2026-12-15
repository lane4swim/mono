// Bausteine des Sync-Lasttests: Profile, der API-Kindprozess, virtuelle
// Geräte, die ihn per HTTP ansprechen, Latenzmessung und Bericht. Aufruf
// siehe README, Abschnitt „Lasttests“.
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { generateFreshKeyPair, type KeyPair } from '../src/auth/keys.js';
import { signAccessToken } from '../src/auth/tokens.js';

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export interface LoadProfile {
  name: string;
  clubs: number;
  devicesPerClub: number;
  // Szenario „steady push“: Batches je Gerät und Events je Batch.
  pushBatchesPerDevice: number;
  pushBatchSize: number;
  // Szenario „max batches“: Geräte, die gleichzeitig 500er-Batches senden.
  largeBatchDevices: number;
  largeBatchesPerDevice: number;
  // Szenario „cold start“: Geräte je Verein, die gleichzeitig alles pullen.
  coldPullDevicesPerClub: number;
  // Szenario „shared IP“: Geräte verschiedener Personen hinter einer
  // gemeinsamen Adresse, die gleichzeitig alles pullen (NFR-SEC-006).
  sharedIpDevices: number;
  // Szenario „pull while pushing“: schreibende und lesende Geräte je Verein.
  liveWritersPerClub: number;
  liveReadersPerClub: number;
  liveBatchesPerWriter: number;
  // Szenario „retry storm“: Batches, jeder so oft gleichzeitig gesendet.
  retryBatches: number;
  retryCopies: number;
  // Szenario „concurrent edits“: Geräte, die dieselben Athlet:innen ändern.
  editDevices: number;
  editAthletes: number;
  editRounds: number;
  // Wartezeit der getesteten API (siehe PULL_SETTLE_MS): kurz, damit der
  // Test nicht eine Minute wartet, aber lang genug für deren Zusicherung.
  pullSettleMs: number;
}

const PROFILES: Record<string, LoadProfile> = {
  // Klein genug für die CI (deutlich unter einer Minute), trotzdem auf
  // jedem Pfad nebenläufig.
  smoke: {
    name: 'smoke',
    clubs: 3,
    devicesPerClub: 5,
    pushBatchesPerDevice: 4,
    pushBatchSize: 50,
    largeBatchDevices: 4,
    largeBatchesPerDevice: 1,
    coldPullDevicesPerClub: 5,
    sharedIpDevices: 25,
    liveWritersPerClub: 2,
    liveReadersPerClub: 2,
    liveBatchesPerWriter: 5,
    retryBatches: 10,
    retryCopies: 3,
    editDevices: 8,
    editAthletes: 10,
    editRounds: 3,
    pullSettleMs: 2000,
  },
  // Eine gut ausgelastete Installation: 10 Vereine mit je 20 Geräten.
  full: {
    name: 'full',
    clubs: 10,
    devicesPerClub: 20,
    pushBatchesPerDevice: 10,
    pushBatchSize: 100,
    largeBatchDevices: 20,
    largeBatchesPerDevice: 3,
    coldPullDevicesPerClub: 20,
    sharedIpDevices: 25,
    liveWritersPerClub: 5,
    liveReadersPerClub: 5,
    liveBatchesPerWriter: 20,
    retryBatches: 50,
    retryCopies: 4,
    editDevices: 30,
    editAthletes: 25,
    editRounds: 5,
    pullSettleMs: 3000,
  },
};

export function resolveProfile(): LoadProfile {
  const name = process.env.LOAD_PROFILE ?? 'smoke';
  const profile = PROFILES[name];
  if (!profile) throw new Error(`Unbekanntes LOAD_PROFILE "${name}" (bekannt: ${Object.keys(PROFILES).join(', ')})`);
  return profile;
}

// Optionale Latenz-Obergrenzen. Ohne sie prüft der Test nur die
// Korrektheit und berichtet die Zeiten: absolute Werte hängen vom Rechner
// ab, auf einem geteilten CI-Runner wäre eine feste Grenze unzuverlässig.
export function latencyBudgetMs(kind: 'push' | 'pull'): number | null {
  const raw = process.env[kind === 'push' ? 'LOAD_MAX_PUSH_P95_MS' : 'LOAD_MAX_PULL_P95_MS'];
  return raw ? Number(raw) : null;
}

// ---------------------------------------------------------------------------
// API-Kindprozess
// ---------------------------------------------------------------------------

export interface ServerStats {
  eventLoopDelayP50Ms: number;
  eventLoopDelayP99Ms: number;
  eventLoopDelayMaxMs: number;
  rssMb: number;
  peakRssMb: number;
}

export interface ApiServer {
  baseUrl: string;
  keyPair: KeyPair;
  stats(): Promise<ServerStats>;
  stop(): Promise<void>;
}

export async function startApiServer(profile: LoadProfile): Promise<ApiServer> {
  if (!process.env.DATABASE_URL) throw new Error('Der Lasttest braucht DATABASE_URL (siehe README, „Lasttests“).');
  const keyPair = generateFreshKeyPair();
  const serverPath = fileURLToPath(new URL('./server.ts', import.meta.url));
  const child: ChildProcess = fork(serverPath, [], {
    execArgv: ['--import', 'tsx'],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      JWT_PRIVATE_KEY: keyPair.privateKey,
      JWT_PUBLIC_KEY: keyPair.publicKey,
      // Jedes virtuelle Gerät sendet eine eigene X-Forwarded-For-Adresse,
      // wie hinter dem Reverse-Proxy in Produktion. Sonst teilten sich alle
      // Geräte 127.0.0.1 und liefen in die Obergrenze je IP für angemeldeten
      // Verkehr (3 000 Anfragen je Minute, plugins/security.ts).
      TRUSTED_PROXY_IPS: '127.0.0.1',
      JOB_SCHEDULER_ENABLED: 'false',
      LOAD_PULL_SETTLE_MS: String(profile.pullSettleMs),
    },
  });

  const port = await new Promise<number>((resolve, reject) => {
    const onExit = (code: number | null) => reject(new Error(`API-Prozess beim Start beendet (Code ${code})`));
    child.once('exit', onExit);
    child.once('error', reject);
    child.on('message', (msg: { type?: string; port?: number }) => {
      if (msg?.type === 'listening') {
        child.off('exit', onExit);
        resolve(msg.port!);
      }
    });
  });

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    keyPair,
    stats: () =>
      new Promise<ServerStats>((resolve) => {
        const onMessage = (msg: { type?: string } & ServerStats) => {
          if (msg?.type !== 'stats') return;
          child.off('message', onMessage);
          resolve(msg);
        };
        child.on('message', onMessage);
        child.send({ type: 'stats' });
      }),
    stop: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null) return resolve();
        const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.send({ type: 'shutdown' });
      }),
  };
}

// ---------------------------------------------------------------------------
// Latenzmessung
// ---------------------------------------------------------------------------

export interface OpStats {
  count: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)]!;
}

export class Recorder {
  private latencies = new Map<string, number[]>();
  readonly statusCounts = new Map<number, number>();
  events = 0;

  record(op: string, ms: number, status: number) {
    let list = this.latencies.get(op);
    if (!list) {
      list = [];
      this.latencies.set(op, list);
    }
    list.push(ms);
    this.statusCounts.set(status, (this.statusCounts.get(status) ?? 0) + 1);
  }

  stats(op: string): OpStats | null {
    const list = this.latencies.get(op);
    if (!list?.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    const round = (n: number) => Math.round(n * 10) / 10;
    return {
      count: sorted.length,
      p50: round(percentile(sorted, 50)),
      p95: round(percentile(sorted, 95)),
      p99: round(percentile(sorted, 99)),
      max: round(sorted.at(-1)!),
    };
  }

  ops(): string[] {
    return [...this.latencies.keys()];
  }

  // 429 zählt nicht als Fehler: der Client wartet und macht beim
  // gespeicherten Cursor weiter (siehe Device.pullAll()). Er wird
  // getrennt berichtet.
  nonOkResponses(): number {
    let total = 0;
    for (const [status, count] of this.statusCounts) if (status !== 200 && status !== 429) total += count;
    return total;
  }

  rateLimited(): number {
    return this.statusCounts.get(429) ?? 0;
  }
}

// ---------------------------------------------------------------------------
// Virtuelle Geräte
// ---------------------------------------------------------------------------

export interface PushEvent {
  id: string;
  store: string;
  entityId: string;
  action: 'create' | 'update' | 'delete';
  payload: Record<string, unknown> | null;
  clientUpdatedAt: string;
}

export interface PushResult {
  eventId: string;
  status: 'applied' | 'conflict' | 'error';
  message?: string;
  code?: string;
}

export interface PullChange {
  store: string;
  entityId: string;
  action: string;
  payload: Record<string, unknown> | null;
  updatedAt: string;
}

export interface PullPage {
  changes: PullChange[];
  nextCursor: string | null;
  hasMore: boolean;
}

let deviceCounter = 0;

export class Device {
  readonly ip: string;

  constructor(
    private readonly server: ApiServer,
    private readonly token: string,
    private readonly recorder: Recorder,
    readonly clubId: string,
    ip?: string,
  ) {
    deviceCounter += 1;
    // Standard: eine eigene Adresse aus 10.0.0.0/8 je Gerät. Eine
    // vorgegebene Adresse bildet mehrere Geräte hinter einer NAT ab.
    this.ip = ip ?? `10.${Math.floor(deviceCounter / 65536) % 256}.${Math.floor(deviceCounter / 256) % 256}.${deviceCounter % 256}`;
  }

  private async request(op: string, path: string, init: RequestInit = {}): Promise<{ status: number; body: unknown; retryAfterSec: number }> {
    const started = performance.now();
    const response = await fetch(`${this.server.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.token}`,
        'x-forwarded-for': this.ip,
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
    });
    const text = await response.text();
    this.recorder.record(op, performance.now() - started, response.status);
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Kein JSON: bleibt als Text für die Fehlermeldung erhalten.
    }
    return { status: response.status, body, retryAfterSec: Number(response.headers.get('retry-after') ?? '60') };
  }

  async push(events: PushEvent[], op = 'push'): Promise<PushResult[]> {
    const { status, body } = await this.request(op, '/api/sync/push', { method: 'POST', body: JSON.stringify({ events }) });
    if (status !== 200) throw new Error(`push antwortete mit HTTP ${status}: ${JSON.stringify(body).slice(0, 300)}`);
    this.recorder.events += events.length;
    return (body as { results: PushResult[] }).results;
  }

  // Liefert null bei 429 (Rate-Limit) samt Wartezeit in Sekunden.
  async pullPage(cursor: string | null, op = 'pull'): Promise<{ page: PullPage | null; retryAfterSec: number }> {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const { status, body, retryAfterSec } = await this.request(op, `/api/sync/pull${query}`);
    if (status === 429) return { page: null, retryAfterSec };
    if (status !== 200) throw new Error(`pull antwortete mit HTTP ${status}: ${JSON.stringify(body).slice(0, 300)}`);
    return { page: body as PullPage, retryAfterSec: 0 };
  }

  // Folgt dem Cursor, bis der Server nichts mehr meldet — wie syncClient.js
  // beim Start. Liefert den letzten Cursor, damit der Aufrufer dort
  // weitermachen kann. Bei 429 wartet es die angegebene Zeit und macht beim
  // letzten Cursor weiter; syncClient.js speichert den Cursor ebenfalls je
  // Seite und setzt im nächsten Sync-Zyklus dort fort.
  async pullAll(cursor: string | null, seen: Map<string, PullChange>, op = 'pull'): Promise<string | null> {
    let current = cursor;
    for (;;) {
      const { page, retryAfterSec } = await this.pullPage(current, op);
      if (!page) {
        await sleep(retryAfterSec * 1000);
        continue;
      }
      for (const change of page.changes) seen.set(`${change.store}:${change.entityId}`, change);
      if (page.nextCursor) current = page.nextCursor;
      if (!page.hasMore) return current;
    }
  }
}

export async function deviceToken(keyPair: KeyPair, clubId: string): Promise<string> {
  // Die Sync-Routen vertrauen den Claims des Access-Tokens und lesen das
  // Konto nicht nach (siehe sync.route.ts) — ein signiertes Token genügt.
  // Beide Rollen, weil die Batches Athlet:innen (nur admin) und Übungen
  // (nur trainer) schreiben.
  return signAccessToken({ sub: randomUUID(), roles: ['trainer', 'admin'], clubId, athleteId: null }, keyPair, 3600);
}

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------

function nowIso(): string {
  return new Date().toISOString();
}

function event(store: string, payload: Record<string, unknown>, action: 'create' | 'update' = 'create'): PushEvent {
  return {
    id: randomUUID(),
    store,
    entityId: payload.id as string,
    action,
    payload,
    clientUpdatedAt: payload.updatedAt as string,
  };
}

export function groupEvent(clubId: string): PushEvent {
  const ts = nowIso();
  return event('groups', { id: randomUUID(), clubId, name: 'Lastgruppe', description: '', trainerIds: [], createdAt: ts, updatedAt: ts });
}

export function athletePayload(clubId: string, groupId: string | null, id: string = randomUUID(), firstName = 'Lea'): Record<string, unknown> {
  const ts = nowIso();
  return {
    id,
    clubId,
    firstName,
    lastName: 'Muster',
    birthdate: null,
    gender: 'w',
    groupId,
    joinDate: null,
    active: true,
    notes: '',
    createdAt: ts,
    updatedAt: ts,
  };
}

export function exerciseEvent(clubId: string): PushEvent {
  const ts = nowIso();
  return event('exercises', {
    id: randomUUID(),
    clubId,
    name: 'Kraulbeine',
    category: 'Technik',
    stroke: 'F',
    description: '',
    defaultDistance: 100,
    defaultDurationSec: null,
    tags: ['beine'],
    equipment: ['brett'],
    createdAt: ts,
    updatedAt: ts,
  });
}

export function resultEvent(clubId: string, athleteId: string): PushEvent {
  const ts = nowIso();
  return event('results', {
    id: randomUUID(),
    clubId,
    athleteId,
    event: '100F',
    time: 60 + Math.random() * 20,
    date: ts,
    course: 'SCM',
    competitionId: null,
    place: null,
    isPB: false,
    laps: [15.1, 30.4, 45.9, 61.2],
    status: 'OK',
    createdAt: ts,
    updatedAt: ts,
  });
}

// Ein realistisch gemischter Batch: eine Gruppe, Athlet:innen darin,
// Ergebnisse dieser Athlet:innen und Übungen. Die Reihenfolge zählt: jeder
// Verweis zeigt auf eine Zeile, die weiter vorn im selben Batch angelegt
// wird — so, wie der Client sie senden würde.
export function mixedBatch(clubId: string, size: number): PushEvent[] {
  const group = groupEvent(clubId);
  const events: PushEvent[] = [group];
  const athleteIds: string[] = [];
  while (events.length < size) {
    const slot = events.length % 4;
    if (slot === 1 || athleteIds.length === 0) {
      const athlete = event('athletes', athletePayload(clubId, group.entityId));
      athleteIds.push(athlete.entityId);
      events.push(athlete);
    } else if (slot === 2) {
      events.push(resultEvent(clubId, athleteIds[events.length % athleteIds.length]!));
    } else {
      events.push(exerciseEvent(clubId));
    }
  }
  return events;
}

export function athleteUpdateEvent(clubId: string, athleteId: string, firstName: string): PushEvent {
  return event('athletes', athletePayload(clubId, null, athleteId, firstName), 'update');
}

export function athleteCreateEvent(clubId: string, athleteId: string, firstName: string): PushEvent {
  return event('athletes', athletePayload(clubId, null, athleteId, firstName));
}

// ---------------------------------------------------------------------------
// Nebenläufigkeit und Bericht
// ---------------------------------------------------------------------------

export async function inParallel<T>(tasks: Array<() => Promise<T>>): Promise<T[]> {
  return Promise.all(tasks.map((task) => task()));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ScenarioReport {
  scenario: string;
  devices: number;
  durationMs: number;
  events: number;
  eventsPerSecond: number;
  requests: Record<string, OpStats>;
  nonOkResponses: number;
  rateLimited: number;
  server: ServerStats;
}

export async function measure(
  server: ApiServer,
  scenario: string,
  devices: number,
  run: (recorder: Recorder) => Promise<void>,
): Promise<ScenarioReport> {
  const recorder = new Recorder();
  await server.stats(); // setzt die Messwerte des Servers für dieses Szenario zurück
  const started = performance.now();
  await run(recorder);
  const durationMs = Math.round(performance.now() - started);
  const requests: Record<string, OpStats> = {};
  for (const op of recorder.ops()) requests[op] = recorder.stats(op)!;
  return {
    scenario,
    devices,
    durationMs,
    events: recorder.events,
    eventsPerSecond: durationMs > 0 ? Math.round((recorder.events / durationMs) * 1000) : 0,
    requests,
    nonOkResponses: recorder.nonOkResponses(),
    rateLimited: recorder.rateLimited(),
    server: await server.stats(),
  };
}

export function printReport(profile: LoadProfile, reports: ScenarioReport[]): void {
  const lines: string[] = [];
  lines.push('');
  lines.push(`Sync-Lasttest, Profil "${profile.name}" (${profile.clubs} Vereine, ${profile.clubs * profile.devicesPerClub} Geräte im Push-Szenario)`);
  lines.push('');
  lines.push('Szenario                 Anfrage       Anzahl   p50 ms   p95 ms   p99 ms   max ms   Events/s  Loop p99 ms  max. RSS MB    429');
  for (const report of reports) {
    const ops = Object.entries(report.requests);
    ops.forEach(([op, s], i) => {
      const first = i === 0;
      lines.push(
        [
          (first ? report.scenario : '').padEnd(24),
          op.padEnd(12),
          String(s.count).padStart(7),
          s.p50.toFixed(1).padStart(8),
          s.p95.toFixed(1).padStart(8),
          s.p99.toFixed(1).padStart(8),
          s.max.toFixed(1).padStart(8),
          (first ? String(report.eventsPerSecond) : '').padStart(10),
          (first ? report.server.eventLoopDelayP99Ms.toFixed(1) : '').padStart(12),
          (first ? String(report.server.peakRssMb) : '').padStart(12),
          (first ? String(report.rateLimited) : '').padStart(6),
        ].join(' '),
      );
    });
  }
  lines.push('');
  console.log(lines.join('\n'));

  const file = process.env.LOAD_REPORT_FILE;
  if (file) writeFileSync(file, JSON.stringify({ profile, reports }, null, 2));
}
