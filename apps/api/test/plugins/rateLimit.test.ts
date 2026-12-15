// TC-103 (IU-103, NFR-SEC-006): Rate-Limits für angemeldeten Verkehr je
// Person statt je IP. Viele Konten hinter einer gemeinsamen Adresse
// (Vereinsheim-WLAN) teilen sich kein Budget mehr; eine Obergrenze je IP
// bleibt als Schutz bestehen, ungültige Tokens zählen weiter je IP.
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { InMemoryUserRepository, InMemoryRefreshTokenRepository, InMemoryPasswordResetTokenRepository } from '../../src/modules/auth/auth.repository.memory.js';
import { createInvitationsService } from '../../src/modules/invitations/invitations.service.js';
import { InMemoryClubRepository, InMemoryInvitationRepository, InMemoryAthleteRepository } from '../../src/modules/invitations/invitations.repository.memory.js';
import { generateFreshKeyPair, type KeyPair } from '../../src/auth/keys.js';
import { signAccessToken } from '../../src/auth/tokens.js';
import { createSyncService } from '../../src/modules/sync/sync.service.js';
import { InMemorySyncGateway } from '../../src/modules/sync/sync.gateway.memory.js';
import { InMemoryMailSender } from '../../src/mail/mailer.memory.js';
import { InMemoryProfileDataGateway } from '../../src/modules/profile/profile.repository.memory.js';
import { createAuditLogService } from '../../src/modules/auditLog/auditLog.service.js';
import { InMemoryAuditLogRepository } from '../../src/modules/auditLog/auditLog.repository.memory.js';
import { InMemoryParentLinkRepository } from '../../src/modules/parents/parents.repository.memory.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '3000',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  CORS_ORIGIN: 'http://localhost:5173',
});

async function buildTestApp(): Promise<{ app: FastifyInstance; keyPair: KeyPair }> {
  const keyPair = generateFreshKeyPair();
  const users = new InMemoryUserRepository();
  const auditLog = createAuditLogService({ entries: new InMemoryAuditLogRepository() });
  const invitationsService = createInvitationsService({
    clubs: new InMemoryClubRepository(),
    invitations: new InMemoryInvitationRepository(),
    athletes: new InMemoryAthleteRepository(),
    users,
    mailer: new InMemoryMailSender(),
    auditLog,
    frontendBaseUrl: 'https://app.example.org',
    clubInvitationTtlDays: 14,
    memberInvitationTtlDays: 7,
  });
  const authService = createAuthService({
    parentLinks: new InMemoryParentLinkRepository(),
    users,
    refreshTokens: new InMemoryRefreshTokenRepository(),
    invitations: invitationsService,
    profileGateway: new InMemoryProfileDataGateway({ users: [], athletes: [], results: [], entries: [], actionItems: [], sessions: [] }),
    clubs: { findById: async () => null },
    dataErasureRetentionDays: 30,
    keyPair,
    passwordResetTokens: new InMemoryPasswordResetTokenRepository(),
    mailer: new InMemoryMailSender(),
    frontendBaseUrl: 'https://app.example.org',
    passwordResetTtlMinutes: 60,
    accessTtlSeconds: 900,
    refreshTtlDays: 30,
    auditLog,
  });
  const syncService = createSyncService({ gateway: new InMemorySyncGateway() });
  const app = await buildApp(testEnv, { authService, invitationsService, syncService, clubs: { findById: async () => null }, keyPair });
  return { app, keyPair };
}

function tokenFor(keyPair: KeyPair): Promise<string> {
  return signAccessToken({ sub: randomUUID(), roles: ['trainer'], clubId: randomUUID(), athleteId: null }, keyPair, 900);
}

type Req = { method: 'GET' | 'POST'; url: string; payload?: object };
const PULL: Req = { method: 'GET', url: '/api/sync/pull' };
const PUSH: Req = { method: 'POST', url: '/api/sync/push', payload: { events: [] } };
const ME: Req = { method: 'GET', url: '/api/me' };

// Sendet `count` Anfragen und liefert die Statuscodes (sequenziell, damit
// die Zählung deterministisch bleibt).
async function send(app: FastifyInstance, req: Req, count: number, token: string | null, ip: string): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < count; i++) {
    const res = await app.inject({
      ...req,
      remoteAddress: ip,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    statuses.push(res.statusCode);
  }
  return statuses;
}

describe('Rate-Limits je Person für angemeldeten Verkehr (TC-103)', () => {
  it('sync pull: 600 Anfragen je Minute und Person, die 601. wird mit 429 und Retry-After abgewiesen; eine zweite Person hinter derselben IP ist nicht betroffen', async () => {
    const { app, keyPair } = await buildTestApp();
    const [a, b] = [await tokenFor(keyPair), await tokenFor(keyPair)];

    expect((await send(app, PULL, 600, a, '10.0.0.1')).filter((s) => s === 429)).toHaveLength(0);
    const over = await app.inject({ ...PULL, remoteAddress: '10.0.0.1', headers: { authorization: `Bearer ${a}` } });
    expect(over.statusCode).toBe(429);
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    expect(await send(app, PULL, 1, b, '10.0.0.1')).not.toContain(429);
    await app.close();
  });

  it('sync push: 120 Anfragen je Minute und Person', async () => {
    const { app, keyPair } = await buildTestApp();
    const [a, b] = [await tokenFor(keyPair), await tokenFor(keyPair)];

    expect(await send(app, PUSH, 120, a, '10.0.0.1')).not.toContain(429);
    expect(await send(app, PUSH, 1, a, '10.0.0.1')).toEqual([429]);
    expect(await send(app, PUSH, 1, b, '10.0.0.1')).not.toContain(429);
    await app.close();
  });

  it('übrige angemeldete Routen: 100 Anfragen je Minute und Person, nicht je IP', async () => {
    const { app, keyPair } = await buildTestApp();
    const [a, b] = [await tokenFor(keyPair), await tokenFor(keyPair)];

    expect(await send(app, ME, 100, a, '10.0.0.1')).not.toContain(429);
    expect(await send(app, ME, 1, a, '10.0.0.1')).toEqual([429]);
    expect(await send(app, ME, 1, b, '10.0.0.1')).not.toContain(429);
    await app.close();
  });

  it('ungültige Tokens zählen je IP: wechselnde gefälschte Tokens bekommen kein eigenes Budget', async () => {
    const { app } = await buildTestApp();
    const statuses: number[] = [];
    for (let i = 0; i < 101; i++) statuses.push(...(await send(app, ME, 1, `gefälscht-${i}`, '10.0.0.2')));

    expect(statuses.slice(0, 100)).not.toContain(429);
    expect(statuses[100]).toBe(429);
    expect(await send(app, ME, 1, 'gefälscht-x', '10.0.0.3')).not.toContain(429);
    await app.close();
  });

  it('25 Personen hinter einer IP schließen einen Erstabgleich mit je 115 Seiten ohne 429 ab; darüber greift die IP-Obergrenze von 3 000 je Minute', async () => {
    const { app, keyPair } = await buildTestApp();
    const ip = '10.0.0.4';
    const tokens = await Promise.all(Array.from({ length: 25 }, () => tokenFor(keyPair)));

    // 25 × 115 Seiten à 200 Zeilen ≈ 23 000 Zeilen je Gerät.
    for (const token of tokens) expect(await send(app, PULL, 115, token, ip)).not.toContain(429);
    // Weitere Personen hinter derselben IP füllen die Obergrenze auf 3 000.
    const more = await Promise.all(Array.from({ length: 5 }, () => tokenFor(keyPair)));
    for (const token of more) expect(await send(app, PULL, 25, token, ip)).not.toContain(429);
    const fresh = await tokenFor(keyPair);
    const over = await app.inject({ ...PULL, remoteAddress: ip, headers: { authorization: `Bearer ${fresh}` } });
    expect(over.statusCode).toBe(429);
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
    // Andere Adressen bleiben unberührt.
    expect(await send(app, PULL, 1, fresh, '10.0.0.5')).not.toContain(429);
    await app.close();
  }, 60_000);
});
