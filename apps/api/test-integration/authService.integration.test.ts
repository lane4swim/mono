// Prüft createAuthService() end-to-end mit den ECHTEN Prisma-
// Repositories gegen eine echte Datenbank (siehe vitest.integration.
// config.ts) — insbesondere zwei P2002-Zweige in acceptInvitation(), die
// sich NUR gegen echte Unique-Constraints auslösen lassen (die
// In-Memory-Doubles kennen keine DB-Constraints, siehe auth.repository.
// memory.ts: create() dort validiert nichts):
//   - Befund 6: eine bereits soft-gelöschte Person wird erneut
//     eingeladen -> findByEmail() liefert für sie fälschlich `null`
//     (siehe deren Kommentar), der echte email-Unique-Constraint greift
//     aber trotzdem -> muss als EmailAlreadyRegisteredError (409), nicht
//     als ungefangener 500, ankommen.
//   - zwei offene Einladungen referenzieren dieselbe athleteId (z. B.
//     Altbestand, den createInvitation() heute ablehnen würde) -> der
//     athleteId-Unique-Constraint (schema.prisma) greift beim zweiten
//     Annehmen -> muss als AthleteAlreadyLinkedError (409) ankommen.
import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createAuthService, EmailAlreadyRegisteredError, AthleteAlreadyLinkedError, LastAdminError } from '../src/modules/auth/auth.service.js';
import { PrismaUserRepository, PrismaRefreshTokenRepository, PrismaPasswordResetTokenRepository } from '../src/modules/auth/auth.repository.js';
import { createInvitationsService } from '../src/modules/invitations/invitations.service.js';
import { PrismaClubRepository, PrismaInvitationRepository, PrismaAthleteRepository } from '../src/modules/invitations/invitations.repository.js';
import { PrismaProfileDataGateway } from '../src/modules/profile/profile.repository.js';
import { PrismaParentLinkRepository } from '../src/modules/parents/parents.repository.js';
import { createAuditLogService } from '../src/modules/auditLog/auditLog.service.js';
import { PrismaAuditLogRepository } from '../src/modules/auditLog/auditLog.repository.js';
import { InMemoryMailSender } from '../src/mail/mailer.memory.js';
import { generateFreshKeyPair } from '../src/auth/keys.js';
import { generateInvitationToken } from '../src/auth/tokens.js';
import { hashPassword } from '../src/auth/password.js';
import { getTestPrisma, closeTestPrisma, truncateAll, createTestClub } from './helpers.js';

const prisma = getTestPrisma();

function makeServices() {
  const clubs = new PrismaClubRepository(prisma);
  const auditLog = createAuditLogService({ entries: new PrismaAuditLogRepository(prisma) });
  const invitationsService = createInvitationsService({
    clubs,
    invitations: new PrismaInvitationRepository(prisma),
    athletes: new PrismaAthleteRepository(prisma),
    users: new PrismaUserRepository(prisma),
    mailer: new InMemoryMailSender(),
    auditLog,
    frontendBaseUrl: 'https://app.example.org',
    clubInvitationTtlDays: 14,
    memberInvitationTtlDays: 7,
  });
  const authService = createAuthService({
    users: new PrismaUserRepository(prisma),
    refreshTokens: new PrismaRefreshTokenRepository(prisma),
    invitations: invitationsService,
    profileGateway: new PrismaProfileDataGateway(prisma),
    clubs,
    dataErasureRetentionDays: 30,
    keyPair: generateFreshKeyPair(),
    passwordResetTokens: new PrismaPasswordResetTokenRepository(prisma),
    mailer: new InMemoryMailSender(),
    frontendBaseUrl: 'https://app.example.org',
    passwordResetTtlMinutes: 60,
    accessTtlSeconds: 900,
    refreshTtlDays: 30,
    parentLinks: new PrismaParentLinkRepository(prisma),
    auditLog,
  });
  return { authService, invitationsService };
}

afterEach(async () => {
  await truncateAll();
});
afterAll(async () => {
  await closeTestPrisma();
});

// Invitation.invitedById trägt eine echte Fremdschlüssel-Beziehung zu
// users.id (siehe schema.prisma) — anders als bei einem In-Memory-Double
// braucht der "requester" hier ein tatsächlich existierendes Konto.
async function createTestSuperadmin(): Promise<{ id: string; roles: ['superadmin']; clubId: null }> {
  const user = await prisma.user.create({
    data: { clubId: null, name: 'Super', email: `super-${randomUUID()}@example.org`, passwordHash: 'hash', role: 'superadmin', roles: ['superadmin'] },
  });
  return { id: user.id, roles: ['superadmin'], clubId: null };
}

describe('authService.acceptInvitation() — P2002-Regressionen (Code-Review)', () => {
  it('lehnt die Annahme einer Einladung für eine bereits soft-gelöschte, gleichnamige E-Mail-Adresse mit EmailAlreadyRegisteredError ab (Befund 6)', async () => {
    const club = await createTestClub();
    const { authService, invitationsService } = makeServices();
    const requester = await createTestSuperadmin();

    const firstInvitation = await invitationsService.createInvitation(
      { email: 'mara.vogel@example.org', role: 'trainer', clubId: club.id },
      requester,
    );
    await authService.acceptInvitation({ token: firstInvitation.token, name: 'Mara Vogel', password: 'ein-sicheres-passwort', consent: true });

    // Konto soft-löschen (Recht auf Löschung, Art. 17 DSGVO) — die E-Mail
    // ist in der Datenbank weiterhin @unique belegt, findByEmail() liefert
    // für ein soft-gelöschtes Konto aber bewusst `null` (siehe
    // auth.repository.ts).
    await prisma.user.updateMany({ where: { email: 'mara.vogel@example.org' }, data: { deletedAt: new Date() } });

    const secondInvitation = await invitationsService.createInvitation(
      { email: 'mara.vogel@example.org', role: 'trainer', clubId: club.id },
      requester,
    );

    await expect(
      authService.acceptInvitation({ token: secondInvitation.token, name: 'Mara Vogel (neu)', password: 'ein-anderes-passwort', consent: true }),
    ).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
  });

  it('lehnt die Annahme einer zweiten Einladung für ein bereits verknüpftes Athletenprofil mit AthleteAlreadyLinkedError ab (Befund 11)', async () => {
    const club = await createTestClub();
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'Mara', lastName: 'Vogel', accountMode: 'invitable' } });
    const { authService, invitationsService } = makeServices();
    const requester = await createTestSuperadmin();

    const firstInvitation = await invitationsService.createInvitation(
      { email: 'erste@example.org', role: 'athlete', clubId: club.id, athleteId: athlete.id },
      requester,
    );
    await authService.acceptInvitation({ token: firstInvitation.token, name: 'Erste Person', password: 'ein-sicheres-passwort', consent: true });

    // createInvitation() lehnt eine zweite Einladung für ein verknüpftes
    // Profil inzwischen ab (AthleteAccountExistsError). Der Unique-
    // Constraint beim Annehmen bleibt das Sicherheitsnetz für Altbestand
    // und Wettläufe — die zweite Einladung wird deshalb direkt angelegt.
    const second = generateInvitationToken(7);
    await prisma.invitation.create({
      data: { tokenHash: second.tokenHash, email: 'zweite@example.org', role: 'athlete', clubId: club.id, athleteId: athlete.id, invitedById: requester.id, expiresAt: second.expiresAt },
    });

    await expect(
      authService.acceptInvitation({ token: second.plainToken, name: 'Zweite Person', password: 'ein-anderes-passwort', consent: true }),
    ).rejects.toBeInstanceOf(AthleteAlreadyLinkedError);
  });
});

// Sicherheitsreview 2026-08-27, Befund N3 (behoben zusammen mit H2):
// derselbe P2002-Mechanismus wie oben bei acceptInvitation() (Befund 6),
// jetzt für authService.changeEmail() — dort neu eingeführt, weil `email`
// aus updateMe()/UpdateMeRequestSchema entfernt wurde (siehe H2). Auch
// hier gilt: findByEmail() liefert für ein bereits soft-gelöschtes Konto
// fälschlich `null`, der echte Unique-Constraint auf "users.email" greift
// aber trotzdem — muss als EmailAlreadyRegisteredError (409) ankommen,
// nicht als ungefangener 500. Lässt sich wie Befund 6 NUR gegen eine
// echte Postgres-Instanz auslösen (InMemoryUserRepository.update() kennt
// keinen echten Unique-Constraint, siehe auth.repository.memory.ts).
describe('authService.changeEmail() — P2002-Regression (Sicherheitsreview 2026-08-27, Befund N3)', () => {
  it('lehnt den Wechsel auf eine bereits soft-gelöschte, gleichnamige E-Mail-Adresse mit EmailAlreadyRegisteredError ab', async () => {
    const club = await createTestClub();
    const { authService, invitationsService } = makeServices();
    const requester = await createTestSuperadmin();

    // Erstes Konto: die E-Mail-Adresse, auf die später gewechselt werden
    // soll — wird danach soft-gelöscht (Art. 17 DSGVO), die Adresse bleibt
    // in der Datenbank aber weiterhin @unique belegt.
    const firstInvitation = await invitationsService.createInvitation(
      { email: 'lena.brandt@example.org', role: 'trainer', clubId: club.id },
      requester,
    );
    await authService.acceptInvitation({ token: firstInvitation.token, name: 'Lena Brandt', password: 'ein-sicheres-passwort', consent: true });
    await prisma.user.updateMany({ where: { email: 'lena.brandt@example.org' }, data: { deletedAt: new Date() } });

    // Zweites, aktives Konto — versucht, auf die soeben freigewordene
    // (aber weiterhin unique-belegte) Adresse zu wechseln.
    const secondInvitation = await invitationsService.createInvitation(
      { email: 'zweite-person@example.org', role: 'trainer', clubId: club.id },
      requester,
    );
    const { user } = await authService.acceptInvitation({
      token: secondInvitation.token, name: 'Zweite Person', password: 'ein-sicheres-passwort', consent: true,
    });

    await expect(
      authService.changeEmail(user.id, 'ein-sicheres-passwort', 'lena.brandt@example.org'),
    ).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
  });
});

describe('Kein Verein ohne Admin (Issue #132)', () => {
  // Echter Passwort-Hash: die Selbstlöschung prüft das aktuelle Passwort.
  // Einmal berechnet und wiederverwendet, da argon2id bewusst langsam ist.
  const ADMIN_PASSWORD = 'ein-sicheres-passwort';
  let adminPasswordHash: Promise<string> | null = null;
  async function mkAdmin(clubId: string, label: string) {
    adminPasswordHash ??= hashPassword(ADMIN_PASSWORD);
    return prisma.user.create({
      data: { clubId, name: label, email: `${label}-${randomUUID()}@example.org`, passwordHash: await adminPasswordHash, role: 'admin', roles: ['admin'] },
    });
  }
  const activeAdmins = (clubId: string) => prisma.user.count({ where: { clubId, deletedAt: null, roles: { has: 'admin' } } });

  it('lehnt die Selbstlöschung des einzigen Admins mit LastAdminError ab und lässt das Konto aktiv', async () => {
    const { authService } = makeServices();
    const club = await createTestClub();
    const a = await mkAdmin(club.id, 'a');

    await expect(authService.requestAccountDeletion(a.id, ADMIN_PASSWORD)).rejects.toThrow(LastAdminError);

    expect(await activeAdmins(club.id)).toBe(1);
    expect(await prisma.dataDeletionRequest.count({ where: { userId: a.id } })).toBe(0);
  });

  it('erlaubt die Selbstlöschung eines Admins, wenn ein weiterer aktiver Admin verbleibt', async () => {
    const { authService } = makeServices();
    const club = await createTestClub();
    const a = await mkAdmin(club.id, 'a');
    await mkAdmin(club.id, 'b');

    await authService.requestAccountDeletion(a.id, ADMIN_PASSWORD);

    expect(await activeAdmins(club.id)).toBe(1);
  });

  it('lässt bei gleichzeitigem gegenseitigem Entzug der admin-Rolle immer mindestens einen Admin übrig', async () => {
    const { authService } = makeServices();
    for (let run = 0; run < 20; run++) {
      const club = await createTestClub();
      const a = await mkAdmin(club.id, 'a');
      const b = await mkAdmin(club.id, 'b');

      const outcomes = await Promise.allSettled([
        authService.updateUserRoles(b.id, ['trainer'], { id: a.id, clubId: club.id }),
        authService.updateUserRoles(a.id, ['trainer'], { id: b.id, clubId: club.id }),
      ]);

      expect(await activeAdmins(club.id)).toBe(1);
      const rejected = outcomes.filter((o): o is PromiseRejectedResult => o.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(rejected[0]!.reason).toBeInstanceOf(LastAdminError);
    }
  });

  // TC-102 (IU-102): eine offene Admin-Einladung zählt nicht als Admin.
  it('lehnt die Selbstlöschung des einzigen Admins auch bei offener Admin-Einladung ab', async () => {
    const { authService, invitationsService } = makeServices();
    const club = await createTestClub();
    const a = await mkAdmin(club.id, 'a');
    const requester = await createTestSuperadmin();
    await invitationsService.createInvitation({ email: `nachfolge-${randomUUID()}@example.org`, role: 'admin', clubId: club.id }, requester);

    await expect(authService.requestAccountDeletion(a.id, ADMIN_PASSWORD)).rejects.toThrow(LastAdminError);
    expect(await activeAdmins(club.id)).toBe(1);
  });

  // TC-102 (IU-102): zwei Admins löschen gleichzeitig ihr Konto — genau
  // eine Löschung gelingt.
  it('lässt bei gleichzeitiger Selbstlöschung zweier Admins genau eine gelingen', async () => {
    const { authService } = makeServices();
    for (let run = 0; run < 20; run++) {
      const club = await createTestClub();
      const a = await mkAdmin(club.id, 'a');
      const b = await mkAdmin(club.id, 'b');

      const outcomes = await Promise.allSettled([
        authService.requestAccountDeletion(a.id, ADMIN_PASSWORD),
        authService.requestAccountDeletion(b.id, ADMIN_PASSWORD),
      ]);

      expect(await activeAdmins(club.id)).toBe(1);
      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
      const rejected = outcomes.filter((o): o is PromiseRejectedResult => o.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(rejected[0]!.reason).toBeInstanceOf(LastAdminError);
    }
  });

  it('lässt bei gleichzeitiger Selbstlöschung und Rollenentzug immer mindestens einen Admin übrig', async () => {
    const { authService } = makeServices();
    for (let run = 0; run < 20; run++) {
      const club = await createTestClub();
      const a = await mkAdmin(club.id, 'a');
      const b = await mkAdmin(club.id, 'b');

      await Promise.allSettled([
        authService.requestAccountDeletion(a.id, ADMIN_PASSWORD),
        authService.updateUserRoles(b.id, ['trainer'], { id: a.id, clubId: club.id }),
      ]);

      expect(await activeAdmins(club.id)).toBe(1);
    }
  });
});
