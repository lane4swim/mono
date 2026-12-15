import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { InMemoryUserRepository, InMemoryRefreshTokenRepository, InMemoryPasswordResetTokenRepository } from '../../src/modules/auth/auth.repository.memory.js';
import { createInvitationsService } from '../../src/modules/invitations/invitations.service.js';
import { InMemoryClubRepository, InMemoryInvitationRepository, InMemoryAthleteRepository } from '../../src/modules/invitations/invitations.repository.memory.js';
import { generateFreshKeyPair } from '../../src/auth/keys.js';
import { generateInvitationToken } from '../../src/auth/tokens.js';
import { signAccessToken } from '../../src/auth/tokens.js';
import { createSyncService } from '../../src/modules/sync/sync.service.js';
import { InMemorySyncGateway } from '../../src/modules/sync/sync.gateway.memory.js';
import { InMemoryMailSender } from '../../src/mail/mailer.memory.js';
import { InMemoryProfileDataGateway } from '../../src/modules/profile/profile.repository.memory.js';
import { createAuditLogService } from '../../src/modules/auditLog/auditLog.service.js';
import { InMemoryAuditLogRepository } from '../../src/modules/auditLog/auditLog.repository.memory.js';
import { InMemoryParentLinkRepository } from '../../src/modules/parents/parents.repository.memory.js';
import { CURRENT_CONSENT_VERSION } from '@lane1/shared-types';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '3000',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
  CORS_ORIGIN: 'http://localhost:5173',
});

const CLUB_ID = '11111111-1111-1111-1111-111111111111';
const INVITER_ID = '99999999-9999-9999-9999-999999999999';

// Baut eine vollständige App mit In-Memory-Repositories für ALLE Module
// (auth + invitations + sync) — buildApp() bräuchte ohne diese Overrides
// einen generierten Prisma Client (siehe app.ts: getPrisma() wird nur
// aufgerufen, wenn kein Override übergeben wird).
async function buildTestApp(authExtras: { operatorContactEmail?: string | null } = {}) {
  const keyPair = generateFreshKeyPair();
  const users = new InMemoryUserRepository();
  const refreshTokens = new InMemoryRefreshTokenRepository();
  const clubs = new InMemoryClubRepository();
  const invitations = new InMemoryInvitationRepository();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const profileDb: any = { users: [], athletes: [], results: [], entries: [], actionItems: [], sessions: [] };

  // invitationsService MUSS vor authService gebaut werden: authService
  // nutzt sie als InvitationValidator (findValidByToken()/markUsed()) für
  // acceptInvitation(), statt selbst eine zweite Gültigkeitsprüfung
  // gegen das Invitation-Repository zu implementieren (siehe
  // AuthServiceDeps.invitations-Kommentar in auth.service.ts).
  const auditLog = createAuditLogService({ entries: new InMemoryAuditLogRepository() });
  const invitationsService = createInvitationsService({
    clubs,
    invitations,
    athletes: new InMemoryAthleteRepository(),
    users,
    mailer: new InMemoryMailSender(),
    auditLog,
    frontendBaseUrl: 'https://app.example.org',
    clubInvitationTtlDays: 14,
    memberInvitationTtlDays: 7,
  });
  // Sicherheitsreview 2026-08, Befund M5 — eigene Variable (statt inline),
  // damit Tests den versendeten Passwort-Reset-Link auslesen können: die
  // Route selbst gibt das Token bewusst NIE preis (siehe auth.route.ts:
  // /auth/forgot-password).
  const passwordResetMailer = new InMemoryMailSender();
  const authService = createAuthService({
    parentLinks: new InMemoryParentLinkRepository(),
    users, refreshTokens, invitations: invitationsService,
    profileGateway: new InMemoryProfileDataGateway(profileDb),
    clubs,
    dataErasureRetentionDays: 30,
    passwordResetTokens: new InMemoryPasswordResetTokenRepository(), mailer: passwordResetMailer,
    frontendBaseUrl: 'https://app.example.org', passwordResetTtlMinutes: 60,
    keyPair, accessTtlSeconds: 900, refreshTtlDays: 30,
    ...authExtras,
    auditLog,
  });
  const syncService = createSyncService({ gateway: new InMemorySyncGateway() });

  // keyPair MUSS mit übergeben werden — sonst würde buildApp() intern sein
  // eigenes (anderes) Entwicklungs-Schlüsselpaar für die Token-Verifikation
  // nutzen, während authService oben mit einem separaten Schlüsselpaar
  // signiert (führt sonst zu 401 auf jeder geschützten Route).
  const app = await buildApp(testEnv, { authService, invitationsService, syncService, clubs, keyPair });
  return { app, invitations, clubs, profileDb, keyPair, passwordResetMailer };
}

async function seedInvitationToken(
  invitations: InMemoryInvitationRepository,
  overrides: Partial<{ email: string; role: string; clubId: string | null }> = {},
) {
  const { plainToken, tokenHash, expiresAt } = generateInvitationToken(7);
  await invitations.create({
    tokenHash,
    email: overrides.email ?? 'sabine.reuter@example.org',
    role: overrides.role ?? 'trainer',
    clubId: 'clubId' in overrides ? overrides.clubId! : CLUB_ID,
    athleteId: null,
    invitedById: INVITER_ID,
    expiresAt,
  });
  return plainToken;
}

describe('POST /auth/register (einladungsbasiert)', () => {
  let app: FastifyInstance;
  let invitations: InMemoryInvitationRepository;
  beforeAll(async () => { ({ app, invitations } = await buildTestApp()); });
  afterAll(async () => { await app.close(); });

  it('registriert erfolgreich mit gültigem Einladungs-Token (201)', async () => {
    const token = await seedInvitationToken(invitations, { email: 'neu@example.org' });
    const response = await app.inject({
      method: 'POST', url: '/auth/register',
      payload: { token, name: 'Neue Person', password: 'ein-sicheres-passwort', consent: true },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().user.email).toBe('neu@example.org');
  });

  // Issue #97: Verstöße gegen die Passwort-Anforderungen als 400 mit
  // stabilem Code, den das Frontend übersetzt.
  it('liefert 400 password_common für ein Leak-Passwort', async () => {
    const token = await seedInvitationToken(invitations, { email: 'leak@example.org' });
    const response = await app.inject({
      method: 'POST', url: '/auth/register',
      payload: { token, name: 'Leak', password: 'Password123', consent: true },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('password_common');
  });

  it('liefert 400 password_too_short_for_role für ein 11-stelliges Admin-Passwort', async () => {
    const token = await seedInvitationToken(invitations, { email: 'admin-kurz@example.org', role: 'admin' });
    const response = await app.inject({
      method: 'POST', url: '/auth/register',
      payload: { token, name: 'Admin', password: 'Kx7!mQ2#vLp', consent: true },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('password_too_short_for_role');
  });

  it('liefert 410 bei unbekanntem/erfundenem Token', async () => {
    const response = await app.inject({
      method: 'POST', url: '/auth/register',
      payload: { token: 'kein-echtes-token', name: 'X', password: 'ein-sicheres-passwort', consent: true },
    });
    expect(response.statusCode).toBe(410);
  });

  it('liefert 410 bei bereits verwendetem Token (kein doppeltes Einlösen)', async () => {
    const token = await seedInvitationToken(invitations, { email: 'einmalig@example.org' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const second = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'Y', password: 'ein-anderes-passwort', consent: true } });
    expect(second.statusCode).toBe(410);
  });

  it('liefert 400 bei fehlenden Pflichtfeldern', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'X' } });
    expect(response.statusCode).toBe(400);
  });

  it('kein offener Registrierungsweg mehr: ohne Token gibt es keine Möglichkeit, ein Konto anzulegen', async () => {
    // Es existiert schlicht kein Feld, mit dem man Rolle/Verein/E-Mail selbst
    // wählen könnte — das Schema (AcceptInvitationRequestSchema) kennt nur
    // token/name/password. Dieser Test dokumentiert das bewusst.
    const response = await app.inject({
      method: 'POST', url: '/auth/register',
      payload: { name: 'X', password: 'ein-sicheres-passwort', email: 'selbstgewaehlt@example.org', role: 'admin' },
    });
    expect(response.statusCode).toBe(400); // fehlendes token-Feld -> Validierungsfehler
  });
});

describe('POST /auth/login', () => {
  let app: FastifyInstance;
  let invitations: InMemoryInvitationRepository;
  beforeAll(async () => {
    ({ app, invitations } = await buildTestApp());
    const token = await seedInvitationToken(invitations, { email: 'sabine.reuter@example.org' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'Sabine', password: 'ein-sicheres-passwort', consent: true } });
  });
  afterAll(async () => { await app.close(); });

  it('meldet mit korrekten Zugangsdaten an (200)', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'sabine.reuter@example.org', password: 'ein-sicheres-passwort', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
    expect(response.statusCode).toBe(200);
  });

  it('liefert 401 bei falschem Passwort', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'sabine.reuter@example.org', password: 'falsch', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
    expect(response.statusCode).toBe(401);
  });
});

// Regressionstest für "Module pro Verein aktivierbar": login/register/
// refresh/me müssen dem Frontend mitteilen, welche Modul-Pakete der eigene
// Verein gebucht hat (siehe auth.service.ts: resolveClubContext()) —
// ohne dieses Feld könnte apps/web/js/router.js: visibleModules() die
// Navigation nicht korrekt aufbauen.
describe('Session-Antworten enthalten enabledModules', () => {
  it('register/login/refresh/me liefern konsistent die gebuchten Module des eigenen Vereins', async () => {
    const { app, invitations, clubs } = await buildTestApp();
    const club = await clubs.create({ name: 'SV Wasserfreunde', enabledModules: ['athletes', 'times'] });
    const token = await seedInvitationToken(invitations, { email: 'module-test@example.org', clubId: club.id });

    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'Test', password: 'ein-sicheres-passwort', consent: true } });
    expect(registerResponse.json().enabledModules).toEqual(['athletes', 'times']);
    const { accessToken, refreshToken } = registerResponse.json();

    const loginResponse = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'module-test@example.org', password: 'ein-sicheres-passwort', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
    expect(loginResponse.json().enabledModules).toEqual(['athletes', 'times']);

    const refreshResponse = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(refreshResponse.json().enabledModules).toEqual(['athletes', 'times']);

    const meResponse = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` } });
    expect(meResponse.json().enabledModules).toEqual(['athletes', 'times']);

    await app.close();
  });

  // resolveClubContext() (auth.service.ts) fällt defensiv auf [] zurück,
  // wenn clubs.findById() nichts liefert — hier über einen Nutzer geprüft,
  // dessen Einladung eine clubId referenziert, für die (wie in vielen
  // anderen Tests dieser Datei) NIE tatsächlich ein Club-Datensatz angelegt
  // wurde. Dasselbe Verhalten gilt für "superadmin" (clubId: null), das
  // aber mangels API-Registrierungsweg für diese Rolle hier nicht über den
  // echten Login-Flow nachstellbar ist.
  it('liefert [] statt eines Fehlers, wenn der referenzierte Verein nicht existiert', async () => {
    const { app, invitations } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'missing-club-test@example.org' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'Test', password: 'ein-sicheres-passwort', consent: true } });

    const loginResponse = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'missing-club-test@example.org', password: 'ein-sicheres-passwort', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
    expect(loginResponse.json().enabledModules).toEqual([]);

    await app.close();
  });
});

describe('Rate-Limiting auf /auth/login', () => {
  it('blockiert nach 5 fehlgeschlagenen Versuchen innerhalb einer Minute (429)', async () => {
    const { app, invitations } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'ratelimit@example.org' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });

    const attempt = () => app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'ratelimit@example.org', password: 'falsch', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await attempt());
    const statusCodes = results.map((r) => r.statusCode);
    expect(statusCodes.slice(0, 5).every((code) => code === 401)).toBe(true);
    expect(statusCodes[5]).toBe(429);

    await app.close();
  });

  // Regressionstest (Code-Review): der `keyGenerator` kombiniert IP +
  // E-Mail explizit, damit z. B. ein Verein hinter gemeinsamer NAT-IP sich
  // nicht gegenseitig aussperrt. Das setzt voraus, dass der Request-Body
  // (und damit `email`) zum Zeitpunkt der Zählung bereits geparst ist —
  // @fastify/rate-limit zählt standardmäßig bei 'onRequest', VOR dem
  // Body-Parsing, sodass `email` dort immer `undefined` gewesen wäre und
  // der obige Test (bewusst nur eine E-Mail) das nicht aufgedeckt hätte.
  // Dieser Test nutzt zwei verschiedene E-Mail-Adressen von derselben
  // (simulierten) IP: bekommt jede ihr eigenes 5er-Budget, greift das
  // Rate-Limit tatsächlich pro E-Mail statt pauschal pro IP.
  it('limitiert pro E-Mail-Adresse, nicht pauschal pro IP (mehrere Konten hinter derselben IP bleiben unabhängig)', async () => {
    const { app } = await buildTestApp();

    const attempt = (email: string) =>
      app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'falsch', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });

    const firstAccountResults = [];
    for (let i = 0; i < 5; i++) firstAccountResults.push(await attempt('konto-a@example.org'));
    expect(firstAccountResults.every((r) => r.statusCode === 401)).toBe(true);
    expect((await attempt('konto-a@example.org')).statusCode).toBe(429);

    // Ein zweites Konto von derselben IP darf sein eigenes, noch
    // unverbrauchtes Budget nutzen — wäre der Schlüssel tatsächlich nur
    // die IP, wäre dieser erste Versuch bereits 429.
    expect((await attempt('konto-b@example.org')).statusCode).toBe(401);

    await app.close();
  });

  // Issue #89: Groß-/Kleinschreibungs- und Leerzeichen-Varianten derselben
  // Adresse treffen dasselbe Konto und müssen sich daher ein Budget teilen.
  it('zählt Schreibvarianten derselben E-Mail-Adresse gemeinsam (429 beim 6. Versuch)', async () => {
    const { app } = await buildTestApp();
    const variants = ['opfer@example.org', 'Opfer@example.org', 'OPFER@EXAMPLE.ORG', ' opfer@example.org', 'oPfEr@Example.Org ', 'opfer@EXAMPLE.org'];
    const statusCodes = [];
    for (const email of variants) {
      const response = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'falsch', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
      statusCodes.push(response.statusCode);
    }
    expect(statusCodes.slice(0, 5).every((code) => code === 401)).toBe(true);
    expect(statusCodes[5]).toBe(429);
    await app.close();
  });
});

// Issue #90: IP-Obergrenze zusätzlich zum IP+E-Mail-Limit. Ohne sie bekam
// jede neue E-Mail-Adresse ein frisches Budget — beliebig viele (teure)
// argon2id-Prüfungen pro IP.
describe('IP-Obergrenze auf /auth/login und /auth/forgot-password (30/min)', () => {
  const loginFrom = (app: FastifyInstance, remoteAddress: string, email: string) =>
    app.inject({ method: 'POST', url: '/auth/login', remoteAddress, payload: { email, password: 'falsch', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });

  it('blockiert /auth/login nach 30 Versuchen mit jeweils anderer E-Mail-Adresse von derselben IP (429)', async () => {
    const { app } = await buildTestApp();
    const statusCodes = [];
    for (let i = 0; i < 31; i++) statusCodes.push((await loginFrom(app, '203.0.113.7', `zufall-${i}@example.org`)).statusCode);
    expect(statusCodes.slice(0, 30).every((code) => code === 401)).toBe(true);
    expect(statusCodes[30]).toBe(429);

    const blocked = await loginFrom(app, '203.0.113.7', 'noch-eine@example.org');
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Eine andere IP hat ihr eigenes, unverbrauchtes Budget.
    expect((await loginFrom(app, '198.51.100.9', 'andere-ip@example.org')).statusCode).toBe(401);
    await app.close();
  }, 120_000);

  it('blockiert /auth/forgot-password nach 30 Anfragen mit jeweils anderer E-Mail-Adresse von derselben IP (429)', async () => {
    const { app } = await buildTestApp();
    const statusCodes = [];
    for (let i = 0; i < 31; i++) {
      const response = await app.inject({ method: 'POST', url: '/auth/forgot-password', remoteAddress: '203.0.113.8', payload: { email: `reset-${i}@example.org` } });
      statusCodes.push(response.statusCode);
    }
    expect(statusCodes.slice(0, 30).every((code) => code === 200)).toBe(true);
    expect(statusCodes[30]).toBe(429);
    await app.close();
  });

  it('lässt das IP+E-Mail-Limit der Route weiterhin greifen (beide Limits aktiv)', async () => {
    const { app } = await buildTestApp();
    const statusCodes = [];
    for (let i = 0; i < 6; i++) statusCodes.push((await loginFrom(app, '203.0.113.9', 'beide-limits@example.org')).statusCode);
    expect(statusCodes.slice(0, 5).every((code) => code === 401)).toBe(true);
    expect(statusCodes[5]).toBe(429);
    await app.close();
  });
});

// Review 30.08.2026, Befund S2: Grenzwert von 10 auf 60/min angehoben
// (siehe auth.route.ts für die Begründung — apiClient.js erneuert JEDE
// Sitzung automatisch/proaktiv, mehrere Geräte hinter derselben NAT
// erschöpften das alte Budget im Normalbetrieb).
describe('Rate-Limiting auf /auth/refresh (60/min)', () => {
  it('blockiert nach 60 Versuchen innerhalb einer Minute (429)', async () => {
    const { app } = await buildTestApp();
    // Bewusst mit ungültigen (aber strukturell korrekten) Refresh-Tokens —
    // das Rate-Limit muss VOR bzw. unabhängig von der eigentlichen
    // Gültigkeitsprüfung greifen, jeder einzelne Versuch zählt.
    const attempt = () => app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: 'ungueltiges-token-fuer-rate-limit-test' } });
    const results = [];
    for (let i = 0; i < 61; i++) results.push(await attempt());
    const statusCodes = results.map((r) => r.statusCode);
    expect(statusCodes.slice(0, 60).every((code) => code === 401)).toBe(true);
    expect(statusCodes[60]).toBe(429);

    await app.close();
  });
});

describe('Rate-Limiting auf /auth/logout (10/min)', () => {
  it('blockiert nach 10 Versuchen innerhalb einer Minute (429)', async () => {
    const { app } = await buildTestApp();
    const attempt = () => app.inject({ method: 'POST', url: '/auth/logout', payload: { refreshToken: 'irgendein-token' } });
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await attempt());
    const statusCodes = results.map((r) => r.statusCode);
    // Logout ist bewusst idempotent/permissiv (immer 204, siehe auth.service.ts)
    // — hier zählt allein, dass der 11. Versuch vom Rate-Limit (429) statt
    // vom Handler beantwortet wird.
    expect(statusCodes.slice(0, 10).every((code) => code === 204)).toBe(true);
    expect(statusCodes[10]).toBe(429);

    await app.close();
  });
});

// Sicherheitsreview 2026-08, Befund M5 ("Passwort vergessen").
describe('POST /auth/forgot-password', () => {
  it('liefert 200 mit generischer Antwort für eine bekannte E-Mail-Adresse und versendet eine Reset-E-Mail', async () => {
    const { app, invitations, passwordResetMailer } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'vergesslich@example.org' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });

    const response = await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'vergesslich@example.org' } });
    expect(response.statusCode).toBe(200);
    expect(passwordResetMailer.sentPasswordResetEmails).toHaveLength(1);
    await app.close();
  });

  it('liefert DIESELBE 200-Antwort für eine unbekannte E-Mail-Adresse (verhindert User-Enumeration) und versendet keine E-Mail', async () => {
    const { app, passwordResetMailer } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'unbekannt@example.org' } });
    expect(response.statusCode).toBe(200);
    expect(passwordResetMailer.sentPasswordResetEmails).toHaveLength(0);
    await app.close();
  });

  it('liefert 400 bei einer strukturell ungültigen E-Mail-Adresse', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'keine-email' } });
    expect(response.statusCode).toBe(400);
    await app.close();
  });
});

describe('Rate-Limiting auf /auth/forgot-password (3/15min)', () => {
  it('blockiert nach 3 Versuchen für dieselbe E-Mail-Adresse innerhalb des Zeitfensters (429)', async () => {
    const { app } = await buildTestApp();
    const attempt = () => app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'flut@example.org' } });
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await attempt());
    const statusCodes = results.map((r) => r.statusCode);
    expect(statusCodes.slice(0, 3).every((code) => code === 200)).toBe(true);
    expect(statusCodes[3]).toBe(429);
    await app.close();
  });

  // Issue #89: Schreibvarianten dürfen das Limit nicht umgehen (sonst
  // beliebig viele Reset-E-Mails an dieselbe Person).
  it('zählt Schreibvarianten derselben E-Mail-Adresse gemeinsam (429 beim 4. Versuch)', async () => {
    const { app } = await buildTestApp();
    const variants = ['flut2@example.org', 'Flut2@example.org', ' FLUT2@example.org', 'flut2@Example.org '];
    const statusCodes = [];
    for (const email of variants) {
      statusCodes.push((await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email } })).statusCode);
    }
    expect(statusCodes.slice(0, 3).every((code) => code === 200)).toBe(true);
    expect(statusCodes[3]).toBe(429);
    await app.close();
  });
});

describe('POST /auth/reset-password', () => {
  it('setzt bei gültigem Token ein neues Passwort und meldet die Person direkt an (200)', async () => {
    const { app, invitations, passwordResetMailer } = await buildTestApp();
    const inviteToken = await seedInvitationToken(invitations, { email: 'reset-route@example.org' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token: inviteToken, name: 'X', password: 'ein-sicheres-passwort', consent: true } });

    await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'reset-route@example.org' } });
    const resetUrl = passwordResetMailer.sentPasswordResetEmails.at(-1)!.resetUrl;
    const resetToken = resetUrl.split('/reset-password/')[1];

    const response = await app.inject({ method: 'POST', url: '/auth/reset-password', payload: { token: resetToken, newPassword: 'ein-ganz-neues-passwort' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().user.email).toBe('reset-route@example.org');
    expect(response.json().accessToken).toBeTruthy();

    // Login mit dem neuen Passwort funktioniert.
    const loginResponse = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'reset-route@example.org', password: 'ein-ganz-neues-passwort', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
    expect(loginResponse.statusCode).toBe(200);
    await app.close();
  });

  it('liefert 410 für ein unbekanntes/erfundenes Token', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: '/auth/reset-password', payload: { token: 'kein-echtes-token', newPassword: 'ein-sicheres-passwort' } });
    expect(response.statusCode).toBe(410);
    await app.close();
  });

  it('liefert 410 für ein bereits eingelöstes Token (kein zweites Einlösen)', async () => {
    const { app, invitations, passwordResetMailer } = await buildTestApp();
    const inviteToken = await seedInvitationToken(invitations, { email: 'reset-route2@example.org' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token: inviteToken, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    await app.inject({ method: 'POST', url: '/auth/forgot-password', payload: { email: 'reset-route2@example.org' } });
    const resetUrl = passwordResetMailer.sentPasswordResetEmails.at(-1)!.resetUrl;
    const resetToken = resetUrl.split('/reset-password/')[1];

    await app.inject({ method: 'POST', url: '/auth/reset-password', payload: { token: resetToken, newPassword: 'erstes-neues-passwort' } });
    const second = await app.inject({ method: 'POST', url: '/auth/reset-password', payload: { token: resetToken, newPassword: 'zweites-neues-passwort' } });
    expect(second.statusCode).toBe(410);
    await app.close();
  });

  it('liefert 400 bei einem zu kurzen neuen Passwort', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: '/auth/reset-password', payload: { token: 'irgendein-token', newPassword: 'kurz' } });
    expect(response.statusCode).toBe(400);
    await app.close();
  });
});

describe('Rate-Limiting auf /auth/reset-password (10/min)', () => {
  it('blockiert nach 10 Versuchen innerhalb einer Minute (429)', async () => {
    const { app } = await buildTestApp();
    const attempt = () => app.inject({ method: 'POST', url: '/auth/reset-password', payload: { token: 'ungueltiges-token-fuer-rate-limit-test', newPassword: 'ein-sicheres-passwort' } });
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await attempt());
    const statusCodes = results.map((r) => r.statusCode);
    expect(statusCodes.slice(0, 10).every((code) => code === 410)).toBe(true);
    expect(statusCodes[10]).toBe(429);
    await app.close();
  });
});

describe('POST /api/me/password (geschützt)', () => {
  async function registerAndLogin(app: FastifyInstance, invitations: InMemoryInvitationRepository, email: string) {
    const inviteToken = await seedInvitationToken(invitations, { email });
    const response = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: inviteToken, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    return response.json().accessToken as string;
  }

  it('liefert 401 ohne Authorization-Header', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: '/api/me/password', payload: { currentPassword: 'x', newPassword: 'ein-neues-passwort' } });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('ändert bei korrektem aktuellem Passwort das Passwort (200) und liefert ein frisches Token-Paar', async () => {
    const { app, invitations } = await buildTestApp();
    const accessToken = await registerAndLogin(app, invitations, 'change-route@example.org');

    const response = await app.inject({
      method: 'POST', url: '/api/me/password',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'ein-sicheres-passwort', newPassword: 'ein-ganz-neues-passwort' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().accessToken).toBeTruthy();

    const loginResponse = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'change-route@example.org', password: 'ein-ganz-neues-passwort', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
    expect(loginResponse.statusCode).toBe(200);
    await app.close();
  });

  it('liefert 401 bei falschem aktuellem Passwort', async () => {
    const { app, invitations } = await buildTestApp();
    const accessToken = await registerAndLogin(app, invitations, 'change-route2@example.org');

    const response = await app.inject({
      method: 'POST', url: '/api/me/password',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'falsches-passwort', newPassword: 'ein-neues-passwort' },
    });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('liefert 400 bei einem zu kurzen neuen Passwort', async () => {
    const { app, invitations } = await buildTestApp();
    const accessToken = await registerAndLogin(app, invitations, 'change-route3@example.org');

    const response = await app.inject({
      method: 'POST', url: '/api/me/password',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'ein-sicheres-passwort', newPassword: 'kurz' },
    });
    expect(response.statusCode).toBe(400);
    await app.close();
  });
});

describe('Rate-Limiting auf /api/me/password (5/min)', () => {
  it('blockiert nach 5 Versuchen innerhalb einer Minute (429)', async () => {
    const { app, invitations } = await buildTestApp();
    const inviteToken = await seedInvitationToken(invitations, { email: 'change-ratelimit@example.org' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: inviteToken, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const accessToken = registerResponse.json().accessToken;

    const attempt = () => app.inject({
      method: 'POST', url: '/api/me/password',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'falsches-passwort', newPassword: 'ein-neues-passwort' },
    });
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await attempt());
    const statusCodes = results.map((r) => r.statusCode);
    expect(statusCodes.slice(0, 5).every((code) => code === 401)).toBe(true);
    expect(statusCodes[5]).toBe(429);
    await app.close();
  });

  // Regressionstest für Review 30.08.2026, Befund S2: vor dem Fix war der
  // Schlüssel reine IP — zwei Konten HINTER DERSELBEN IP (z. B. ein Verein
  // hinter NAT) teilten sich ein einziges 5/min-Budget. Dieser Test simuliert
  // exakt das (beide Requests ohne abweichende Adresse, also mit derselben
  // von Fastify ermittelten IP) und erwartet, dass Kontos B eigenes Budget
  // UNBERÜHRT bleibt, nachdem Konto A seines ausgeschöpft hat.
  it('zwei Konten hinter derselben IP teilen sich NICHT dasselbe Budget (accessTokenRateLimitKey)', async () => {
    const { app, invitations } = await buildTestApp();
    const tokenA = await seedInvitationToken(invitations, { email: 'geteilte-ip-a@example.org' });
    const tokenB = await seedInvitationToken(invitations, { email: 'geteilte-ip-b@example.org' });
    const accessTokenA = (
      await app.inject({ method: 'POST', url: '/auth/register', payload: { token: tokenA, name: 'A', password: 'ein-sicheres-passwort', consent: true } })
    ).json().accessToken;
    const accessTokenB = (
      await app.inject({ method: 'POST', url: '/auth/register', payload: { token: tokenB, name: 'B', password: 'ein-sicheres-passwort', consent: true } })
    ).json().accessToken;

    const attemptAs = (accessToken: string) => app.inject({
      method: 'POST', url: '/api/me/password',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'falsches-passwort', newPassword: 'ein-neues-passwort' },
    });

    for (let i = 0; i < 5; i++) {
      expect((await attemptAs(accessTokenA)).statusCode).toBe(401);
    }
    expect((await attemptAs(accessTokenA)).statusCode).toBe(429);

    // Konto B hat sein eigenes Budget noch vollständig zur Verfügung, obwohl
    // beide Anfragen von derselben (in app.inject() nicht gesetzten, also
    // identischen) Absenderadresse kommen.
    expect((await attemptAs(accessTokenB)).statusCode).toBe(401);

    await app.close();
  });
});

describe('GET/PATCH /api/me (geschützt)', () => {
  let app: FastifyInstance;
  let accessToken: string;

  beforeAll(async () => {
    const built = await buildTestApp();
    app = built.app;
    const token = await seedInvitationToken(built.invitations, { email: 'sabine.reuter@example.org' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'Sabine', password: 'ein-sicheres-passwort', consent: true } });
    accessToken = registerResponse.json().accessToken;
  });
  afterAll(async () => { await app.close(); });

  it('liefert 401 ohne Authorization-Header', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/me' });
    expect(response.statusCode).toBe(401);
  });

  it('liefert das eigene Profil mit gültigem Access Token', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` } });
    expect(response.statusCode).toBe(200);
    expect(response.json().email).toBe('sabine.reuter@example.org');
  });

  it('aktualisiert den Namen per PATCH', async () => {
    const response = await app.inject({ method: 'PATCH', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { name: 'Geänderter Name' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().name).toBe('Geänderter Name');
  });

  // Regressionstest für Sicherheitsreview 2026-08-27, Befund H2: `email`
  // ist bewusst KEIN Feld von UpdateMeRequestSchema mehr — ein
  // mitgeschicktes "email"-Feld wird von Zod stillschweigend entfernt
  // (siehe parseInput()), bevor authService.updateMe() es überhaupt zu
  // Gesicht bekäme. Prüft den tatsächlich erreichbaren Angriffspfad
  // end-to-end (ein manipulierter Client, der trotz entferntem
  // Formularfeld weiterhin "email" im Request-Body mitschickt).
  it('ignoriert ein mitgeschicktes "email"-Feld in PATCH /api/me (kein Bestandteil dieses Endpunkts mehr, siehe POST /api/me/email)', async () => {
    const response = await app.inject({
      method: 'PATCH', url: '/api/me',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { name: 'Nochmal geändert', email: 'sollte-ignoriert-werden@example.org' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().email).toBe('sabine.reuter@example.org');
  });
});

describe('POST /api/me/email (geschützt, Sicherheitsreview 2026-08-27, Befund H2)', () => {
  async function registerAndLogin(app: FastifyInstance, invitations: InMemoryInvitationRepository, email: string) {
    const inviteToken = await seedInvitationToken(invitations, { email });
    const response = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: inviteToken, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    return response.json().accessToken as string;
  }

  it('liefert 401 ohne Authorization-Header', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'POST', url: '/api/me/email', payload: { currentPassword: 'x', newEmail: 'neu@example.org' } });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('ändert bei korrektem aktuellem Passwort die E-Mail-Adresse (200) und liefert ein frisches Token-Paar', async () => {
    const { app, invitations } = await buildTestApp();
    const accessToken = await registerAndLogin(app, invitations, 'email-route@example.org');

    const response = await app.inject({
      method: 'POST', url: '/api/me/email',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'ein-sicheres-passwort', newEmail: 'email-route-neu@example.org' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().user.email).toBe('email-route-neu@example.org');
    expect(response.json().accessToken).toBeTruthy();

    const loginResponse = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'email-route-neu@example.org', password: 'ein-sicheres-passwort', consent: true, consentVersion: CURRENT_CONSENT_VERSION } });
    expect(loginResponse.statusCode).toBe(200);
    await app.close();
  });

  it('liefert 401 bei falschem aktuellem Passwort, ohne die E-Mail-Adresse zu ändern', async () => {
    const { app, invitations } = await buildTestApp();
    const accessToken = await registerAndLogin(app, invitations, 'email-route2@example.org');

    const response = await app.inject({
      method: 'POST', url: '/api/me/email',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'falsches-passwort', newEmail: 'sollte-nicht-ankommen@example.org' },
    });
    expect(response.statusCode).toBe(401);

    const meResponse = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` } });
    expect(meResponse.json().email).toBe('email-route2@example.org');
    await app.close();
  });

  it('liefert 400 bei einer ungültigen neuen E-Mail-Adresse', async () => {
    const { app, invitations } = await buildTestApp();
    const accessToken = await registerAndLogin(app, invitations, 'email-route3@example.org');

    const response = await app.inject({
      method: 'POST', url: '/api/me/email',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'ein-sicheres-passwort', newEmail: 'keine-email' },
    });
    expect(response.statusCode).toBe(400);
    await app.close();
  });

  it('liefert 409 bei einer bereits vergebenen E-Mail-Adresse', async () => {
    const { app, invitations } = await buildTestApp();
    const accessToken = await registerAndLogin(app, invitations, 'email-route4@example.org');
    await registerAndLogin(app, invitations, 'email-route4-bereits-vergeben@example.org');

    const response = await app.inject({
      method: 'POST', url: '/api/me/email',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'ein-sicheres-passwort', newEmail: 'email-route4-bereits-vergeben@example.org' },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });
});

describe('Rate-Limiting auf /api/me/email (5/min)', () => {
  it('blockiert nach 5 Versuchen innerhalb einer Minute (429)', async () => {
    const { app, invitations } = await buildTestApp();
    const inviteToken = await seedInvitationToken(invitations, { email: 'email-ratelimit@example.org' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: inviteToken, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const accessToken = registerResponse.json().accessToken;

    const attempt = () => app.inject({
      method: 'POST', url: '/api/me/email',
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { currentPassword: 'falsches-passwort', newEmail: 'neu@example.org' },
    });
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await attempt());
    const statusCodes = results.map((r) => r.statusCode);
    expect(statusCodes.slice(0, 5).every((code) => code === 401)).toBe(true);
    expect(statusCodes[5]).toBe(429);
    await app.close();
  });
});

describe('POST /auth/refresh + /auth/logout', () => {
  let app: FastifyInstance;
  let refreshToken: string;

  beforeAll(async () => {
    const built = await buildTestApp();
    app = built.app;
    const token = await seedInvitationToken(built.invitations, { email: 'sabine.reuter@example.org' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'Sabine', password: 'ein-sicheres-passwort', consent: true } });
    refreshToken = registerResponse.json().refreshToken;
  });
  afterAll(async () => { await app.close(); });

  it('stellt mit gültigem Refresh Token neue Tokens aus', async () => {
    const response = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(response.statusCode).toBe(200);
    refreshToken = response.json().refreshToken;
  });

  it('logout invalidiert das Refresh Token', async () => {
    await app.inject({ method: 'POST', url: '/auth/logout', payload: { refreshToken } });
    const response = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(response.statusCode).toBe(401);
  });
});

describe('GET /api/me/export (Art. 15 DSGVO)', () => {
  it('liefert 401 ohne Authentifizierung', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'GET', url: '/api/me/export' });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('liefert das eigene Profil als Export, wenn eingeloggt', async () => {
    const { app, invitations, profileDb } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'export@example.org' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken, user } = registerResponse.json();
    profileDb.users.push({ id: user.id, clubId: user.clubId, athleteId: user.athleteId, deletedAt: null, name: user.name, email: user.email });

    const response = await app.inject({ method: 'GET', url: '/api/me/export', headers: { authorization: `Bearer ${accessToken}` } });
    expect(response.statusCode).toBe(200);
    expect(response.json().format).toBe('lane1-user-data-export-v1');
    expect(response.json().user.email).toBe('export@example.org');
    await app.close();
  });
});

describe('DELETE /api/me (Art. 17 DSGVO)', () => {
  it('liefert 401 ohne Authentifizierung', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'DELETE', url: '/api/me' });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('markiert das Konto zur Löschung vor und liefert das purgeAfter-Datum', async () => {
    const { app, invitations, profileDb } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'delete@example.org' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken, user } = registerResponse.json();
    profileDb.users.push({ id: user.id, clubId: user.clubId, athleteId: user.athleteId, deletedAt: null, name: user.name, email: user.email });

    const response = await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { currentPassword: 'ein-sicheres-passwort' } });
    expect(response.statusCode).toBe(200);
    expect(response.json().purgeAfter).toBeTruthy();
    await app.close();
  });

  it('invalidiert alle Refresh Tokens des Kontos', async () => {
    const { app, invitations, profileDb } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'delete2@example.org' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken, refreshToken: rt, user } = registerResponse.json();
    profileDb.users.push({ id: user.id, clubId: user.clubId, athleteId: user.athleteId, deletedAt: null, name: user.name, email: user.email });

    await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { currentPassword: 'ein-sicheres-passwort' } });
    const refreshResponse = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: rt } });
    expect(refreshResponse.statusCode).toBe(401);
    await app.close();
  });

  it('liefert 409 bei einer zweiten Löschanfrage für dasselbe Konto', async () => {
    const { app, invitations, profileDb } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'delete3@example.org' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken, user } = registerResponse.json();
    profileDb.users.push({ id: user.id, clubId: user.clubId, athleteId: user.athleteId, deletedAt: null, name: user.name, email: user.email });

    await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { currentPassword: 'ein-sicheres-passwort' } });
    const second = await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { currentPassword: 'ein-sicheres-passwort' } });
    expect(second.statusCode).toBe(409);
    await app.close();
  });

  it('liefert 409 last_admin, wenn der einzige Admin des Vereins sein Konto löschen will', async () => {
    const { app, invitations, profileDb } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'sole-admin@example.org', role: 'admin' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken, refreshToken: rt, user } = registerResponse.json();
    profileDb.users.push({ id: user.id, clubId: user.clubId, athleteId: null, deletedAt: null, roles: user.roles, name: user.name, email: user.email });

    const response = await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { currentPassword: 'ein-sicheres-passwort' } });
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toBe('last_admin');
    expect(profileDb.users[0].deletedAt).toBeNull();
    const refreshResponse = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: rt } });
    expect(refreshResponse.statusCode).toBe(200);
    await app.close();
  });
});

// TC-102 / TC-137 (IU-102): letzte:r Admin bei der Selbstlöschung.
describe('DELETE /api/me — letzte:r Admin (TC-102, TC-137)', () => {
  async function registerSoleAdmin(app: FastifyInstance, invitations: InMemoryInvitationRepository, profileDb: { users: unknown[] }) {
    const token = await seedInvitationToken(invitations, { email: `sole-admin-${Math.random()}@example.org`, role: 'admin' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken, user } = registerResponse.json();
    const profileUser = { id: user.id, clubId: user.clubId, athleteId: null, deletedAt: null as Date | null, roles: user.roles, name: user.name, email: user.email };
    profileDb.users.push(profileUser);
    return { accessToken, profileUser };
  }

  it('prüft zuerst das Passwort: falsches Passwort des letzten Admins → 401, nichts gelöscht', async () => {
    const { app, invitations, profileDb } = await buildTestApp();
    const { accessToken, profileUser } = await registerSoleAdmin(app, invitations, profileDb);
    const response = await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { currentPassword: 'falsches-passwort-1234' } });
    expect(response.statusCode).toBe(401);
    expect(response.json().error).toBe('invalid_current_password');
    expect(profileUser.deletedAt).toBeNull();
    await app.close();
  });

  it('nennt im 409 last_admin die Kontaktadresse des Betreibers', async () => {
    const { app, invitations, profileDb } = await buildTestApp({ operatorContactEmail: 'betrieb@example.org' });
    const { accessToken, profileUser } = await registerSoleAdmin(app, invitations, profileDb);
    const response = await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { currentPassword: 'ein-sicheres-passwort' } });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: 'last_admin', operatorContactEmail: 'betrieb@example.org' });
    expect(profileUser.deletedAt).toBeNull();
    await app.close();
  });

  it('liefert operatorContactEmail = null im 409, wenn keine Adresse konfiguriert ist', async () => {
    const { app, invitations, profileDb } = await buildTestApp();
    const { accessToken } = await registerSoleAdmin(app, invitations, profileDb);
    const response = await app.inject({ method: 'DELETE', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { currentPassword: 'ein-sicheres-passwort' } });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: 'last_admin', operatorContactEmail: null });
    await app.close();
  });

  it('GET und PATCH /api/me liefern operatorContactEmail (konfiguriert bzw. null)', async () => {
    for (const configured of ['betrieb@example.org', null]) {
      const { app, invitations, profileDb } = await buildTestApp(configured ? { operatorContactEmail: configured } : {});
      const { accessToken } = await registerSoleAdmin(app, invitations, profileDb);
      const me = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` } });
      expect(me.statusCode).toBe(200);
      expect(me.json().operatorContactEmail).toBe(configured);
      const patched = await app.inject({ method: 'PATCH', url: '/api/me', headers: { authorization: `Bearer ${accessToken}` }, payload: { name: 'Y' } });
      expect(patched.json().operatorContactEmail).toBe(configured);
      await app.close();
    }
  });
});

describe('GET /api/users (Nutzerverwaltung: bestehende Vereinsmitglieder)', () => {
  it('liefert 401 ohne Authentifizierung', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'GET', url: '/api/users' });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('lehnt eine athlete-Rolle ab (403)', async () => {
    const { app, invitations } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'athlet@example.org', role: 'athlete' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken } = registerResponse.json();

    const response = await app.inject({ method: 'GET', url: '/api/users', headers: { authorization: `Bearer ${accessToken}` } });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it('admin erhält die Mitglieder des eigenen Vereins, sortiert nach Rolle und Namen', async () => {
    const { app, invitations } = await buildTestApp();

    const adminToken = await seedInvitationToken(invitations, { email: 'admin@example.org', role: 'admin' });
    const adminReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: adminToken, name: 'Die Admin', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken: adminAccessToken } = adminReg.json();

    const trainerToken = await seedInvitationToken(invitations, { email: 'zora@example.org', role: 'trainer' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token: trainerToken, name: 'Zora Trainer', password: 'ein-sicheres-passwort', consent: true } });

    const athleteToken = await seedInvitationToken(invitations, { email: 'ben@example.org', role: 'athlete' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token: athleteToken, name: 'Ben Athlet', password: 'ein-sicheres-passwort', consent: true } });

    const response = await app.inject({ method: 'GET', url: '/api/users', headers: { authorization: `Bearer ${adminAccessToken}` } });
    expect(response.statusCode).toBe(200);
    const { users } = response.json();
    expect(users.map((u: { roles: string[] }) => u.roles)).toEqual([['admin'], ['trainer'], ['athlete']]);
    expect(users.every((u: Record<string, unknown>) => !('passwordHash' in u))).toBe(true);
    await app.close();
  });

  it('superadmin ohne ?clubId erhält 400', async () => {
    const { app, keyPair } = await buildTestApp();
    const token = await signAccessToken({ sub: '00000000-0000-0000-0000-000000000099', roles: ['superadmin'], clubId: null, athleteId: null }, keyPair, 900);
    const response = await app.inject({ method: 'GET', url: '/api/users', headers: { authorization: `Bearer ${token}` } });
    expect(response.statusCode).toBe(400);
    await app.close();
  });

  it('superadmin mit ?clubId erhält die Mitglieder des angegebenen Vereins', async () => {
    const { app, invitations, keyPair } = await buildTestApp();
    const trainerToken = await seedInvitationToken(invitations, { email: 'trainer-for-superadmin@example.org', role: 'trainer' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token: trainerToken, name: 'X', password: 'ein-sicheres-passwort', consent: true } });

    const superadminToken = await signAccessToken({ sub: '00000000-0000-0000-0000-000000000099', roles: ['superadmin'], clubId: null, athleteId: null }, keyPair, 900);
    const response = await app.inject({ method: 'GET', url: `/api/users?clubId=${CLUB_ID}`, headers: { authorization: `Bearer ${superadminToken}` } });
    expect(response.statusCode).toBe(200);
    expect(response.json().users).toHaveLength(1);
    await app.close();
  });
});

// docs/Plans/kampfrichter-modul-plan.md, Abschnitt 1.4 — bislang ungetestet,
// nachgeholt im Zuge von Phase B (Rolle "referee").
describe('PATCH /api/users/:userId/roles', () => {
  it('liefert 401 ohne Authentifizierung', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'PATCH', url: `/api/users/${INVITER_ID}/roles`, payload: { roles: ['trainer'] } });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('lehnt eine trainer-Rolle ab (403) — nur admin darf Rollen ändern', async () => {
    const { app, invitations } = await buildTestApp();
    const trainerToken = await seedInvitationToken(invitations, { email: 'trainer@example.org', role: 'trainer' });
    const trainerReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: trainerToken, name: 'Trainer', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken, user } = trainerReg.json();

    const response = await app.inject({
      method: 'PATCH', url: `/api/users/${user.id}/roles`,
      headers: { authorization: `Bearer ${accessToken}` }, payload: { roles: ['athlete'] },
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it('admin kann einer Person im eigenen Verein eine zusätzliche Rolle (referee) zuweisen (200)', async () => {
    const { app, invitations } = await buildTestApp();
    const adminToken = await seedInvitationToken(invitations, { email: 'admin@example.org', role: 'admin' });
    const adminReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: adminToken, name: 'Admin', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken: adminAccessToken } = adminReg.json();

    const trainerToken = await seedInvitationToken(invitations, { email: 'trainer@example.org', role: 'trainer' });
    const trainerReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: trainerToken, name: 'Trainer', password: 'ein-sicheres-passwort', consent: true } });
    const { user: trainer } = trainerReg.json();

    const response = await app.inject({
      method: 'PATCH', url: `/api/users/${trainer.id}/roles`,
      headers: { authorization: `Bearer ${adminAccessToken}` }, payload: { roles: ['trainer', 'referee'] },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().roles.sort()).toEqual(['referee', 'trainer']);

    const listResponse = await app.inject({ method: 'GET', url: '/api/users', headers: { authorization: `Bearer ${adminAccessToken}` } });
    const updatedTrainer = listResponse.json().users.find((u: { id: string }) => u.id === trainer.id);
    expect(updatedTrainer.roles.sort()).toEqual(['referee', 'trainer']);
    await app.close();
  });

  it('lehnt die Zuweisung von "superadmin" ab (400)', async () => {
    const { app, invitations } = await buildTestApp();
    const adminToken = await seedInvitationToken(invitations, { email: 'admin@example.org', role: 'admin' });
    const adminReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: adminToken, name: 'Admin', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken: adminAccessToken } = adminReg.json();

    const trainerToken = await seedInvitationToken(invitations, { email: 'trainer@example.org', role: 'trainer' });
    const trainerReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: trainerToken, name: 'Trainer', password: 'ein-sicheres-passwort', consent: true } });
    const { user: trainer } = trainerReg.json();

    const response = await app.inject({
      method: 'PATCH', url: `/api/users/${trainer.id}/roles`,
      headers: { authorization: `Bearer ${adminAccessToken}` }, payload: { roles: ['superadmin'] },
    });
    expect(response.statusCode).toBe(400);
    await app.close();
  });

  it('lehnt es ab, der letzten admin-Rolle im Verein die Rolle zu entziehen (409)', async () => {
    const { app, invitations } = await buildTestApp();
    const adminToken = await seedInvitationToken(invitations, { email: 'admin@example.org', role: 'admin' });
    const adminReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: adminToken, name: 'Admin', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken: adminAccessToken, user: admin } = adminReg.json();

    const response = await app.inject({
      method: 'PATCH', url: `/api/users/${admin.id}/roles`,
      headers: { authorization: `Bearer ${adminAccessToken}` }, payload: { roles: ['trainer'] },
    });
    expect(response.statusCode).toBe(409);
    await app.close();
  });

  it('lehnt eine Zielperson aus einem fremden Verein ab (403)', async () => {
    const { app, invitations, clubs } = await buildTestApp();
    const adminToken = await seedInvitationToken(invitations, { email: 'admin@example.org', role: 'admin' });
    const adminReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: adminToken, name: 'Admin', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken: adminAccessToken } = adminReg.json();

    const otherClub = await clubs.create({ name: 'Anderer Verein' });
    const foreignToken = await seedInvitationToken(invitations, { email: 'fremd@example.org', role: 'trainer', clubId: otherClub.id });
    const foreignReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: foreignToken, name: 'Fremd', password: 'ein-sicheres-passwort', consent: true } });
    const { user: foreignUser } = foreignReg.json();

    const response = await app.inject({
      method: 'PATCH', url: `/api/users/${foreignUser.id}/roles`,
      headers: { authorization: `Bearer ${adminAccessToken}` }, payload: { roles: ['athlete'] },
    });
    expect(response.statusCode).toBe(403);
    await app.close();
  });
});

describe('GET /api/users/trainers (mögliche Zuständige für ein Handlungsfeld)', () => {
  it('liefert 401 ohne Authentifizierung', async () => {
    const { app } = await buildTestApp();
    const response = await app.inject({ method: 'GET', url: '/api/users/trainers' });
    expect(response.statusCode).toBe(401);
    await app.close();
  });

  it('lehnt eine athlete-Rolle ab (403)', async () => {
    const { app, invitations } = await buildTestApp();
    const token = await seedInvitationToken(invitations, { email: 'athlet@example.org', role: 'athlete' });
    const registerResponse = await app.inject({ method: 'POST', url: '/auth/register', payload: { token, name: 'X', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken } = registerResponse.json();

    const response = await app.inject({ method: 'GET', url: '/api/users/trainers', headers: { authorization: `Bearer ${accessToken}` } });
    expect(response.statusCode).toBe(403);
    await app.close();
  });

  it('trainer-Rolle erhält (anders als bei GET /api/users) Zugriff und sieht Trainer:innen + Admins, aber keine Athlet:innen', async () => {
    const { app, invitations } = await buildTestApp();

    const trainerToken = await seedInvitationToken(invitations, { email: 'zora@example.org', role: 'trainer' });
    const trainerReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: trainerToken, name: 'Zora Trainer', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken: trainerAccessToken } = trainerReg.json();

    const adminToken = await seedInvitationToken(invitations, { email: 'admin@example.org', role: 'admin' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token: adminToken, name: 'Die Admin', password: 'ein-sicheres-passwort', consent: true } });

    const athleteToken = await seedInvitationToken(invitations, { email: 'ben@example.org', role: 'athlete' });
    await app.inject({ method: 'POST', url: '/auth/register', payload: { token: athleteToken, name: 'Ben Athlet', password: 'ein-sicheres-passwort', consent: true } });

    const response = await app.inject({ method: 'GET', url: '/api/users/trainers', headers: { authorization: `Bearer ${trainerAccessToken}` } });
    expect(response.statusCode).toBe(200);
    const { users } = response.json();
    expect(users.map((u: { name: string }) => u.name)).toEqual(['Die Admin', 'Zora Trainer']);
    expect(users.every((u: Record<string, unknown>) => !('passwordHash' in u))).toBe(true);
    await app.close();
  });

  // Regressionstest für Sicherheitsreview 2026-08-27, Befund N6: dieser
  // Endpunkt bedient ausschließlich ein Dropdown (id + Anzeigename) —
  // toPublicUser() lieferte bislang zusätzlich E-Mail-Adresse und DSGVO-
  // Einwilligungs-Nachweisdaten, die hier nichts verloren haben.
  it('liefert NUR id/name/roles, insbesondere KEINE E-Mail-Adresse und keine DSGVO-Einwilligungs-Nachweisdaten', async () => {
    const { app, invitations } = await buildTestApp();
    const trainerToken = await seedInvitationToken(invitations, { email: 'schmal@example.org', role: 'trainer' });
    const trainerReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: trainerToken, name: 'Schmale Sicht', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken } = trainerReg.json();

    const response = await app.inject({ method: 'GET', url: '/api/users/trainers', headers: { authorization: `Bearer ${accessToken}` } });
    expect(response.statusCode).toBe(200);
    const { users } = response.json();
    expect(users).toHaveLength(1);
    expect(Object.keys(users[0]).sort()).toEqual(['id', 'name', 'roles']);
    expect(users[0].roles).toEqual(['trainer']);
    await app.close();
  });

  it('admin erhält ebenfalls Zugriff', async () => {
    const { app, invitations } = await buildTestApp();
    const adminToken = await seedInvitationToken(invitations, { email: 'admin@example.org', role: 'admin' });
    const adminReg = await app.inject({ method: 'POST', url: '/auth/register', payload: { token: adminToken, name: 'Die Admin', password: 'ein-sicheres-passwort', consent: true } });
    const { accessToken: adminAccessToken } = adminReg.json();

    const response = await app.inject({ method: 'GET', url: '/api/users/trainers', headers: { authorization: `Bearer ${adminAccessToken}` } });
    expect(response.statusCode).toBe(200);
    expect(response.json().users.map((u: { name: string }) => u.name)).toEqual(['Die Admin']);
    await app.close();
  });
});
