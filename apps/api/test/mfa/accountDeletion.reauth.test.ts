// TC-106 (IU-114): DELETE /api/me verlangt das aktuelle Passwort und, bei
// aktiver Zwei-Faktor-Anmeldung, zusätzlich einen gültigen zweiten Faktor
// (TOTP-Code oder Wiederherstellungscode). Reihenfolge: Passwort vor Code.
// Ohne bestandene Prüfung wird nichts gelöscht.
import { describe, it, expect, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { totpAt, totpStep } from '../../src/auth/totp.js';
import { makeFixture, PASSWORD } from './fixture.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '3000',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  CORS_ORIGIN: 'http://localhost:5173',
});

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function setup({ mfa }: { mfa: boolean }) {
  const f = await makeFixture({ enforce: false });
  app = await buildApp(testEnv, { authService: f.authService, mfaService: f.mfaService, keyPair: f.keyPair });
  const user = f.trainer;
  f.profileDb.users.push({ id: user.id, clubId: user.clubId, athleteId: null, deletedAt: null, roles: user.roles, name: user.name, email: user.email });
  const totp = mfa ? await f.enableTotp(user.id) : null;
  const session = await f.authService.issueSessionFor(user.id);
  const auth = { authorization: `Bearer ${session.accessToken}` };
  const deleteMe = (payload?: Record<string, unknown>) => app!.inject({ method: 'DELETE', url: '/api/me', headers: auth, ...(payload ? { payload } : {}) });
  const isDeleted = () => f.profileDb.users.find((u: { id: string }) => u.id === user.id).deletedAt !== null;
  return { f, user, totp, deleteMe, isDeleted };
}

describe('TC-106 DELETE /api/me — Bestätigung ohne Zwei-Faktor-Anmeldung', () => {
  it('AC-IU-114-1: ohne Passwort 400, nichts gelöscht', async () => {
    const { deleteMe, isDeleted } = await setup({ mfa: false });
    const res = await deleteMe();
    expect(res.statusCode).toBe(400);
    expect(isDeleted()).toBe(false);
  });

  it('AC-IU-114-1: mit falschem Passwort 401 invalid_current_password, nichts gelöscht', async () => {
    const { deleteMe, isDeleted } = await setup({ mfa: false });
    const res = await deleteMe({ currentPassword: 'falsches-passwort' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('invalid_current_password');
    expect(isDeleted()).toBe(false);
  });

  it('mit korrektem Passwort 200 und Soft-Delete', async () => {
    const { deleteMe, isDeleted } = await setup({ mfa: false });
    const res = await deleteMe({ currentPassword: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json().purgeAfter).toBeTruthy();
    expect(isDeleted()).toBe(true);
  });
});

describe('TC-106 DELETE /api/me — Bestätigung mit Zwei-Faktor-Anmeldung', () => {
  it('AC-IU-114-2: korrektes Passwort ohne Code: 400 mfa_code_required, nichts gelöscht', async () => {
    const { deleteMe, isDeleted } = await setup({ mfa: true });
    const res = await deleteMe({ currentPassword: PASSWORD });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('mfa_code_required');
    expect(isDeleted()).toBe(false);
  });

  it('AC-IU-114-2: korrektes Passwort mit falschem Code: 400 invalid_mfa_code, nichts gelöscht', async () => {
    const { deleteMe, isDeleted } = await setup({ mfa: true });
    const res = await deleteMe({ currentPassword: PASSWORD, code: '000000' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_mfa_code');
    expect(isDeleted()).toBe(false);
  });

  it('prüft das Passwort vor dem Code: falsches Passwort mit gültigem Code ergibt 401', async () => {
    const { deleteMe, isDeleted, totp } = await setup({ mfa: true });
    const res = await deleteMe({ currentPassword: 'falsches-passwort', code: totpAt(totp!.secret, totpStep() + 1) });
    expect(res.statusCode).toBe(401);
    expect(isDeleted()).toBe(false);
  });

  it('AC-IU-114-3: korrektes Passwort mit gültigem TOTP-Code: 200, Soft-Delete und Audit-Eintrag wie bisher', async () => {
    const { f, user, deleteMe, isDeleted, totp } = await setup({ mfa: true });
    const res = await deleteMe({ currentPassword: PASSWORD, code: totpAt(totp!.secret, totpStep() + 1) });
    expect(res.statusCode).toBe(200);
    expect(isDeleted()).toBe(true);
    const entries = await f.auditLogEntries.list({ clubId: user.clubId!, limit: 50 });
    expect(entries.some((e: { action: string; actorId: string | null }) => e.action === 'user.deletionRequested' && e.actorId === user.id)).toBe(true);
  });

  it('AC-IU-114-3: ein Wiederherstellungscode wird angenommen und dabei verbraucht', async () => {
    const { f, user, deleteMe, isDeleted, totp } = await setup({ mfa: true });
    const before = await f.recoveryCodes.countUnused(user.id);
    const res = await deleteMe({ currentPassword: PASSWORD, recoveryCode: totp!.recoveryCodes[0]! });
    expect(res.statusCode).toBe(200);
    expect(isDeleted()).toBe(true);
    expect(await f.recoveryCodes.countUnused(user.id)).toBe(before - 1);
  });

  it('lehnt Code und Wiederherstellungscode gleichzeitig mit 400 ab', async () => {
    const { deleteMe, isDeleted, totp } = await setup({ mfa: true });
    const res = await deleteMe({ currentPassword: PASSWORD, code: '123456', recoveryCode: totp!.recoveryCodes[0]! });
    expect(res.statusCode).toBe(400);
    expect(isDeleted()).toBe(false);
  });
});
