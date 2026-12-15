// TC-109 (IU-117, FR-146 AC2, API-113): jeder CSV-Export wird vor dem
// Download im Audit-Log des Vereins protokolliert — mit Art, Zeilenzahl und
// Filter (nur IDs und Datumswerte). Schlägt das Schreiben fehl, antwortet
// der Server mit einem Fehler, damit der Client keine Datei anbietet.
import { describe, it, expect } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { createAuditLogService } from '../../src/modules/auditLog/auditLog.service.js';
import { InMemoryAuditLogRepository } from '../../src/modules/auditLog/auditLog.repository.memory.js';
import { generateFreshKeyPair, type KeyPair } from '../../src/auth/keys.js';
import { signAccessToken } from '../../src/auth/tokens.js';
import { MODULE_KEYS } from '@lane1/shared-types';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '3000',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  CORS_ORIGIN: 'http://localhost:5173',
});

const CLUB_A = '11111111-1111-1111-1111-111111111111';
const USER = '00000000-0000-0000-0000-000000000001';
const GROUP = '22222222-2222-2222-2222-222222222222';
const ATHLETE = '33333333-3333-3333-3333-333333333333';
const URL = '/api/audit/csv-exports';

async function buildTestApp(enabledModules: string[] = [...MODULE_KEYS]) {
  const keyPair = generateFreshKeyPair();
  const entries = new InMemoryAuditLogRepository();
  const auditLogService = createAuditLogService({ entries, users: { findById: async () => ({ name: 'Tina Trainer', email: 'tina@example.org' }) } });
  const app = await buildApp(testEnv, { auditLogService, keyPair, clubs: { findById: async () => ({ enabledModules }) } });
  return { app, keyPair, entries };
}

function tokenFor(keyPair: KeyPair, role: string, clubId: string | null = CLUB_A) {
  return signAccessToken({ sub: USER, roles: [role] as never, clubId, athleteId: role === 'athlete' ? ATHLETE : null }, keyPair, 900);
}

const resultsBody = { kind: 'results', rowCount: 42, filter: { athleteId: ATHLETE, event: '100 Freistil' } };
const attendanceBody = { kind: 'attendance', rowCount: 7, filter: { teamIds: [GROUP], groupId: GROUP, from: '2026-09-01' } };

describe('POST /api/audit/csv-exports (API-113)', () => {
  it.each(['trainer', 'admin', 'athlete'])('protokolliert den Export für die Rolle %s (204) mit Art, Zeilenzahl und Filter', async (role) => {
    const { app, keyPair, entries } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: URL, headers: { authorization: `Bearer ${await tokenFor(keyPair, role)}` }, payload: resultsBody });

    expect(response.statusCode).toBe(204);
    const logged = await entries.list({ clubId: CLUB_A, limit: 10 });
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      clubId: CLUB_A,
      actorId: USER,
      actorLabel: 'Tina Trainer <tina@example.org>',
      action: 'export.csv',
      metadata: { kind: 'results', rowCount: 42, filter: { athleteId: ATHLETE, event: '100 Freistil' } },
    });
    await app.close();
  });

  it('protokolliert einen Anwesenheits-Export mit Team-, Gruppen- und Datumsfilter', async () => {
    const { app, keyPair, entries } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: URL, headers: { authorization: `Bearer ${await tokenFor(keyPair, 'admin')}` }, payload: attendanceBody });

    expect(response.statusCode).toBe(204);
    expect((await entries.list({ clubId: CLUB_A, limit: 10 }))[0]!.metadata).toEqual(attendanceBody);
    await app.close();
  });

  it('verlangt Anmeldung (401) und lehnt Rollen ohne Export ab (403)', async () => {
    const { app, keyPair } = await buildTestApp();
    expect((await app.inject({ method: 'POST', url: URL, payload: resultsBody })).statusCode).toBe(401);
    for (const role of ['parent', 'referee']) {
      const response = await app.inject({ method: 'POST', url: URL, headers: { authorization: `Bearer ${await tokenFor(keyPair, role)}` }, payload: resultsBody });
      expect(response.statusCode).toBe(403);
    }
    await app.close();
  });

  it.each([
    ['unbekanntes Feld', { ...resultsBody, note: 'x' }],
    ['unbekanntes Filterfeld', { ...resultsBody, filter: { name: 'Mara Vogel' } }],
    ['unbekannte Art', { ...resultsBody, kind: 'athletes' }],
    ['rowCount über 100000', { ...resultsBody, rowCount: 100001 }],
    ['negativer rowCount', { ...resultsBody, rowCount: -1 }],
    ['keine ID als athleteId', { ...resultsBody, filter: { athleteId: 'Mara' } }],
    ['kein Datum als from', { ...attendanceBody, filter: { from: 'letzte Woche' } }],
  ])('antwortet bei %s mit 400 und schreibt nichts', async (_label, payload) => {
    const { app, keyPair, entries } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: URL, headers: { authorization: `Bearer ${await tokenFor(keyPair, 'admin')}` }, payload });
    expect(response.statusCode).toBe(400);
    expect(await entries.list({ clubId: CLUB_A, limit: 10 })).toHaveLength(0);
    await app.close();
  });

  it('antwortet mit 403, wenn das Modul der exportierten Daten nicht gebucht ist', async () => {
    const { app, keyPair, entries } = await buildTestApp(MODULE_KEYS.filter((m) => m !== 'sessions'));
    const token = await tokenFor(keyPair, 'admin');
    const attendance = await app.inject({ method: 'POST', url: URL, headers: { authorization: `Bearer ${token}` }, payload: attendanceBody });
    expect(attendance.statusCode).toBe(403);
    expect(attendance.json().error).toBe('module_not_enabled');
    expect(await entries.list({ clubId: CLUB_A, limit: 10 })).toHaveLength(0);
    await app.close();

    const noResults = await buildTestApp(MODULE_KEYS.filter((m) => m !== 'times' && m !== 'competitions'));
    const results = await noResults.app.inject({ method: 'POST', url: URL, headers: { authorization: `Bearer ${await tokenFor(noResults.keyPair, 'admin')}` }, payload: resultsBody });
    expect(results.statusCode).toBe(403);
    await noResults.app.close();
  });

  it('antwortet mit 500, wenn der Audit-Eintrag nicht geschrieben werden kann', async () => {
    const { app, keyPair, entries } = await buildTestApp();
    entries.create = async () => { throw new Error('Datenbank nicht erreichbar'); };
    const response = await app.inject({ method: 'POST', url: URL, headers: { authorization: `Bearer ${await tokenFor(keyPair, 'admin')}` }, payload: resultsBody });
    expect(response.statusCode).toBeGreaterThanOrEqual(500);
    await app.close();
  });
});
