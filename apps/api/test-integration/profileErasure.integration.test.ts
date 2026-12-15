// Prüft PrismaProfileDataGateway und PrismaErasureJobGateway (den
// zweiteiligen DSGVO-Löschprozess, Art. 15/17) gegen eine echte Datenbank
// (siehe vitest.integration.config.ts). Deckt insbesondere zwei zuvor per
// Code-Review behobene Regressionen ab, die sich nur gegen eine echte
// Transaktions-/Abfrage-Semantik verlässlich prüfen lassen:
//   - Befund 5: requestErasure() legt den DataDeletionRequest in
//     DERSELBEN Transaktion wie den Soft-Delete an.
//   - Befund 11: ein `clubId ?? undefined`-Fallback hätte in Prisma "kein
//     Filter" bedeutet — hier absichtlich mit einem invariantenwidrigen
//     Nutzer (athleteId gesetzt, clubId null) geprüft, dass die
//     Trainingseinheiten ANDERER Vereine dadurch weder gelesen noch
//     verändert werden.
import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaProfileDataGateway, ErasureAlreadyRequestedError } from '../src/modules/profile/profile.repository.js';
import { PrismaErasureJobGateway } from '../src/jobs/erasure.repository.js';
import { PrismaSyncGateway } from '../src/modules/sync/sync.gateway.js';
import { ANONYMIZED_COMMENT_AUTHOR } from '../src/jobs/commentAnonymization.js';
import { getTestPrisma, closeTestPrisma, truncateAll, createTestClub } from './helpers.js';

const prisma = getTestPrisma();
const profileGateway = new PrismaProfileDataGateway(prisma);
const erasureGateway = new PrismaErasureJobGateway(prisma);

afterEach(async () => {
  await truncateAll();
});
afterAll(async () => {
  await closeTestPrisma();
});

async function seedAthleteUser(clubId: string | null) {
  const athlete = clubId
    ? await prisma.athlete.create({ data: { clubId, firstName: 'Mara', lastName: 'Vogel' } })
    : null;
  const user = await prisma.user.create({
    data: {
      clubId,
      name: 'Mara Vogel',
      email: `mara-${randomUUID()}@example.org`,
      passwordHash: 'hash',
      role: 'athlete',
      roles: ['athlete'],
      athleteId: athlete?.id ?? null,
    },
  });
  return { user, athlete };
}

describe('PrismaProfileDataGateway.requestErasure()', () => {
  it('legt Soft-Delete UND DataDeletionRequest atomar in einer Transaktion an', async () => {
    const club = await createTestClub();
    const { user, athlete } = await seedAthleteUser(club.id);
    await prisma.result.create({ data: { clubId: club.id, athleteId: athlete!.id, event: '100m Freistil', time: 60, date: new Date() } });

    const result = await profileGateway.requestErasure(user.id, 30);
    expect(result.id).toBeTruthy();

    const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(updatedUser?.deletedAt).not.toBeNull();
    const updatedAthlete = await prisma.athlete.findUnique({ where: { id: athlete!.id } });
    expect(updatedAthlete?.deletedAt).not.toBeNull();
    const deletionRequest = await prisma.dataDeletionRequest.findUnique({ where: { userId: user.id } });
    expect(deletionRequest).not.toBeNull();
  });

  it('lehnt eine zweite Löschanfrage für dasselbe Konto ab', async () => {
    const club = await createTestClub();
    const { user } = await seedAthleteUser(club.id);
    await profileGateway.requestErasure(user.id, 30);

    await expect(profileGateway.requestErasure(user.id, 30)).rejects.toBeInstanceOf(ErasureAlreadyRequestedError);
  });
});

describe('PrismaProfileDataGateway.exportUserData() — Befund-11-Regression', () => {
  it('liefert leere Anwesenheitsdaten, statt Trainingseinheiten fremder Vereine zu lesen, wenn clubId fehlt', async () => {
    const clubA = await createTestClub(prisma, 'Verein A');
    // Invariantenwidriger Zustand (sollte im Betrieb nie vorkommen, siehe
    // Kommentar bei profile.repository.ts: exportUserData()): athleteId
    // gesetzt, aber clubId null.
    const { user } = await seedAthleteUser(null);
    await prisma.trainingSession.create({
      data: { clubId: clubA.id, date: new Date(), attendance: [{ athleteId: 'irgendjemand', present: true }] },
    });

    const exportResult = await profileGateway.exportUserData(user.id);
    // Vor der Korrektur hätte `clubId: undefined` in Prisma "kein Filter"
    // bedeutet — die obige, fremde Trainingseinheit wäre geladen worden.
    expect(exportResult.attendance).toEqual([]);
  });
});

// Code-Review, Befund P3: exportUserData() lud vormals ALLE
// Trainingseinheiten des Vereins (findMany({ where: { clubId } })), nur
// um daraus per JS-.find() die Anwesenheitszeile EINER Person
// herauszufiltern — analog zur C4-Korrektur in erasure.repository.ts
// grenzt eine JSONB-Containment-Bedingung (`@>`) die Abfrage direkt in
// Postgres auf die tatsächlich betroffenen Zeilen ein.
describe('PrismaProfileDataGateway.exportUserData() — kein club-weiter Scan (Code-Review, Befund P3)', () => {
  it('liefert weiterhin genau die Anwesenheitszeilen dieser Person, unabhängig von der Zahl unbeteiligter Einheiten im Verein', async () => {
    const club = await createTestClub();
    const { user, athlete } = await seedAthleteUser(club.id);

    for (let i = 0; i < 50; i++) {
      await prisma.trainingSession.create({
        data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: randomUUID(), present: true }] },
      });
    }
    const affectedA = await prisma.trainingSession.create({
      data: { clubId: club.id, date: new Date('2026-06-01'), attendance: [{ athleteId: athlete!.id, present: true, rpe: 7 }] },
    });
    const affectedB = await prisma.trainingSession.create({
      data: { clubId: club.id, date: new Date('2026-06-08'), attendance: [{ athleteId: athlete!.id, present: false, rpe: 3 }] },
    });

    const result = await profileGateway.exportUserData(user.id);

    expect(result.attendance).toHaveLength(2);
    expect(result.attendance.map((a) => a.sessionId).sort()).toEqual([affectedA.id, affectedB.id].sort());
  });

  // Der eigentliche Regressionstest: beweist, dass die Abfrage NICHT mehr
  // club-weit skaliert. Statt einer laufzeitbasierten Prüfung (in CI je
  // nach Auslastung unzuverlässig) wird gezählt, WIE VIELE Zeilen die
  // SQL-Abfrage gegen "sessions" tatsächlich zurückliefert — unabhängig
  // von der Zahl unbeteiligter Einheiten im Verein darf es dafür genau so
  // viele sein, wie diese Person tatsächlich betreffen, nicht die
  // Gesamtzahl der Einheiten des Vereins.
  it('liest von "sessions" nur so viele Zeilen, wie diese Person tatsächlich betreffen, nicht alle Einheiten des Vereins', async () => {
    const club = await createTestClub();
    const { user, athlete } = await seedAthleteUser(club.id);

    for (let i = 0; i < 50; i++) {
      await prisma.trainingSession.create({
        data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: randomUUID(), present: true }] },
      });
    }
    for (let i = 0; i < 3; i++) {
      await prisma.trainingSession.create({
        data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: athlete!.id, present: true }] },
      });
    }

    const instrumented = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
    const queries: string[] = [];
    instrumented.$on('query' as never, (e: { query: string }) => queries.push(e.query));
    let exportResult;
    try {
      const instrumentedGateway = new PrismaProfileDataGateway(instrumented);
      exportResult = await instrumentedGateway.exportUserData(user.id);
    } finally {
      await instrumented.$disconnect();
    }

    const sessionQueries = queries.filter((q) => q.includes('"sessions"'));
    expect(sessionQueries).toHaveLength(1);
    expect(sessionQueries[0]).toMatch(/^\s*SELECT/);
    // Der eigentliche Beweis: die Abfrage filtert per JSONB-Containment
    // (`@>`) direkt in Postgres, statt (wie vor der Korrektur) nur nach
    // "clubId" zu filtern und ALLE 53 Einheiten des Vereins zu laden.
    expect(sessionQueries[0]).toContain('@>');
    // 53 Einheiten insgesamt existieren im Verein, aber nur 3 betreffen
    // diese Person — genau die 3 kommen im Export an.
    expect(exportResult.attendance).toHaveLength(3);
  });
});

describe('PrismaErasureJobGateway.purgeUserAndDependents()', () => {
  it('löscht unwiderruflich RefreshTokens/Athlet:innen-Profil samt abhängiger Daten und legt Tombstones an', async () => {
    const club = await createTestClub();
    const { user, athlete } = await seedAthleteUser(club.id);
    await prisma.refreshToken.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 1000) } });
    const result = await prisma.result.create({ data: { clubId: club.id, athleteId: athlete!.id, event: '100m Freistil', time: 60, date: new Date() } });
    const session = await prisma.trainingSession.create({
      data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: athlete!.id, present: true }, { athleteId: 'andere-person', present: false }] },
    });

    await erasureGateway.purgeUserAndDependents(user.id);

    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
    expect(await prisma.athlete.findUnique({ where: { id: athlete!.id } })).toBeNull();
    expect(await prisma.result.findUnique({ where: { id: result.id } })).toBeNull();
    expect(await prisma.refreshToken.findMany({ where: { userId: user.id } })).toEqual([]);

    // Die Anwesenheit der gelöschten Person wurde aus der Einheit entfernt,
    // die der anderen Person bleibt erhalten.
    const updatedSession = await prisma.trainingSession.findUnique({ where: { id: session.id } });
    expect(updatedSession?.attendance).toEqual([{ athleteId: 'andere-person', present: false }]);

    // Tombstone für den gelöschten Athleten UND das gelöschte Ergebnis.
    const tombstones = await prisma.syncTombstone.findMany({ where: { clubId: club.id } });
    expect(tombstones.map((t) => `${t.store}:${t.entityId}`).sort()).toEqual(
      [`athletes:${athlete!.id}`, `results:${result.id}`].sort(),
    );
  });

  it('ist idempotent — ein bereits gelöschtes Konto führt zu keinem Fehler', async () => {
    const club = await createTestClub();
    const { user } = await seedAthleteUser(club.id);
    await erasureGateway.purgeUserAndDependents(user.id);
    await expect(erasureGateway.purgeUserAndDependents(user.id)).resolves.toBeUndefined();
  });

  // Sicherheitsreview 2026-08-27, Befund M1: Invitation.email (die
  // E-Mail-Adresse, AN die eine Einladung ausgestellt wurde) blieb bislang
  // dauerhaft in der Datenbank stehen. Anders als die N5-Anonymisierung
  // unten ist hier kein Postgres-spezifischer Operator im Spiel (reines
  // Feld-Update) — trotzdem hier statt nur im InMemory-Double geprüft, um
  // die tatsächliche Prisma-Modell-/Tabellen-Zuordnung ("invitation" ->
  // "invitations", siehe schema.prisma: @@map) end-to-end abzudecken, UND
  // um das Zusammenspiel mit der bereits bestehenden,
  // schema-eigenen `onDelete: SetNull`-Beziehung auf `invitedById` zu
  // zeigen: beide Mechanismen wirken auf DERSELBEN Tabelle, aber auf
  // unterschiedliche Zeilen/Felder, ohne sich zu stören.
  it('anonymisiert Invitation.email für Einladungen AN die gelöschte Person, nullt deren athleteId (Befund M1)', async () => {
    const club = await createTestClub();
    const athleteForInvite = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'Lena', lastName: 'Brandt' } });
    const { user } = await seedAthleteUser(club.id);

    // Zwei Einladungen AN die zu löschende Person (eine davon längst
    // angenommen — invitedById zeigt hier bewusst auf die Person SELBST,
    // um zusätzlich zu demonstrieren, dass die beiden Mechanismen
    // unabhängig voneinander UND auf derselben Zeile korrekt greifen).
    const invitationToDeletedPerson = await prisma.invitation.create({
      data: {
        tokenHash: randomUUID(), email: user.email, role: 'athlete', clubId: club.id,
        athleteId: athleteForInvite.id, invitedById: user.id, expiresAt: new Date(Date.now() + 1000), usedAt: new Date(),
      },
    });
    // Einladung, die die zu löschende Person selbst an eine ANDERE Person
    // ausgestellt hat — invitedById zeigt auf sie, email jedoch nicht.
    const invitationSentByDeletedPerson = await prisma.invitation.create({
      data: {
        tokenHash: randomUUID(), email: 'jemand-anderes@example.org', role: 'trainer', clubId: club.id,
        invitedById: user.id, expiresAt: new Date(Date.now() + 1000),
      },
    });

    await erasureGateway.purgeUserAndDependents(user.id);

    const updatedInvitationToDeletedPerson = await prisma.invitation.findUnique({ where: { id: invitationToDeletedPerson.id } });
    expect(updatedInvitationToDeletedPerson?.email).toBe('geloeschtes-konto@geloescht.invalid');
    expect(updatedInvitationToDeletedPerson?.athleteId).toBeNull();

    // Unverändert in der E-Mail-Adresse (nicht AN die gelöschte Person
    // gerichtet) — invitedById wird aber, unabhängig von meiner Änderung,
    // durch die bereits bestehende onDelete: SetNull-Beziehung auf null
    // gesetzt, sobald der User-Datensatz gelöscht wird.
    const updatedInvitationSentByDeletedPerson = await prisma.invitation.findUnique({ where: { id: invitationSentByDeletedPerson.id } });
    expect(updatedInvitationSentByDeletedPerson?.email).toBe('jemand-anderes@example.org');
    expect(updatedInvitationSentByDeletedPerson?.invitedById).toBeNull();
  });

  // Verifikation (2026-09-05): löscht ein Hard-Purge auch die
  // Kampfrichter-Daten des Kontos — UserQualification.user und
  // RefereeAssignment.user tragen in schema.prisma beide
  // `onDelete: Cascade` (siehe referee_assignments_userId_fkey /
  // user_qualifications_userId_fkey in den jeweiligen migration.sql-
  // Dateien) —, purgeUserAndDependents() muss dafür KEINEN eigenen Code
  // enthalten: `tx.user.delete()` am Ende der Funktion löst die Kaskade
  // direkt in Postgres aus. Läuft bewusst gegen eine ECHTE Datenbank,
  // damit tatsächlich die FK-Constraints geprüft werden, nicht nur die
  // (dafür gar nicht ausgelegte) InMemory-Testdouble.
  describe('PrismaErasureJobGateway.purgeUserAndDependents() — Kampfrichter-Modul (Qualifikationen & Wettkampfeinsätze)', () => {
    it('löscht eigene Qualifikationen UND Wettkampfeinsätze der Kampfrichter:in unwiderruflich', async () => {
      const club = await createTestClub();
      const referee = await prisma.user.create({
        data: { clubId: club.id, name: 'Ronja Kampfrichter', email: `ronja-${randomUUID()}@example.org`, passwordHash: 'hash', role: 'referee', roles: ['referee'] },
      });
      const qualification = await prisma.userQualification.create({
        data: { userId: referee.id, type: 'kampfrichter', acquiredOn: new Date('2024-01-01') },
      });
      const assignment = await prisma.refereeAssignment.create({
        data: { userId: referee.id, clubId: club.id, competitionName: 'Kreismeisterschaft', date: new Date('2026-03-01'), function: 'zeitnehmer' },
      });

      await erasureGateway.purgeUserAndDependents(referee.id);

      expect(await prisma.user.findUnique({ where: { id: referee.id } })).toBeNull();
      expect(await prisma.userQualification.findUnique({ where: { id: qualification.id } })).toBeNull();
      expect(await prisma.refereeAssignment.findUnique({ where: { id: assignment.id } })).toBeNull();
      expect(await prisma.userQualification.findMany({ where: { userId: referee.id } })).toEqual([]);
      expect(await prisma.refereeAssignment.findMany({ where: { userId: referee.id } })).toEqual([]);
    });

    // RefereeAssignment.createdByAdminId trägt `onDelete: SetNull` statt
    // Cascade (anders als .user oben) — ein admin-seitig "im Namen von"
    // angelegter Einsatz gehört fachlich weiter der Kampfrichter:in, nicht
    // dem Admin, der ihn erfasst hat. Wird der ADMIN später selbst
    // gelöscht, darf das NICHT die Einsatzhistorie einer noch aktiven
    // Kampfrichter:in mitreißen — nur die Zuordnung "von wem erfasst"
    // geht verloren.
    it('behält Wettkampfeinsätze einer weiterhin bestehenden Kampfrichter:in, wenn der admin-seitige Ersteller gepurgt wird — nur createdByAdminId wird null', async () => {
      const club = await createTestClub();
      const admin = await prisma.user.create({
        data: { clubId: club.id, name: 'Admina Musterfrau', email: `admin-${randomUUID()}@example.org`, passwordHash: 'hash', role: 'admin', roles: ['admin'] },
      });
      const referee = await prisma.user.create({
        data: { clubId: club.id, name: 'Ronja Kampfrichter', email: `ronja2-${randomUUID()}@example.org`, passwordHash: 'hash', role: 'referee', roles: ['referee'] },
      });
      const assignment = await prisma.refereeAssignment.create({
        data: { userId: referee.id, clubId: club.id, competitionName: 'Bezirksmeisterschaft', date: new Date('2026-04-01'), function: 'bahnrichter', createdByAdminId: admin.id },
      });

      await erasureGateway.purgeUserAndDependents(admin.id);

      expect(await prisma.user.findUnique({ where: { id: admin.id } })).toBeNull();
      expect(await prisma.user.findUnique({ where: { id: referee.id } })).not.toBeNull();
      const updatedAssignment = await prisma.refereeAssignment.findUnique({ where: { id: assignment.id } });
      expect(updatedAssignment).not.toBeNull();
      expect(updatedAssignment?.userId).toBe(referee.id);
      expect(updatedAssignment?.createdByAdminId).toBeNull();
    });
  });

  // Code-Review, Befund C4: die Anwesenheits-Bereinigung lief vormals über
  // eine JS-Schleife, die ALLE Trainingseinheiten des Vereins lud und
  // einzeln per update() zurückschrieb — bei einer mehrjährigen
  // Trainingshistorie konnte allein das Laden aller Zeilen die interaktive
  // Transaktion über Prismas Standard-Timeout (5 s) treiben, und eine
  // fehlgeschlagene Transaktion lässt die Löschanfrage unverändert
  // "pending" (nächster Cron-Lauf scheitert am selben Timeout erneut —
  // niemals erfolgreicher Purge für einen einmal zu großen Verein). Ersetzt
  // durch ein einzelnes, per JSONB-Containment (`@>`) gescoptes SQL-UPDATE.
  // Diese drei Tests prüfen genau diese Korrektur, nicht nur das bereits
  // oben abgedeckte funktionale Verhalten (Anwesenheit wird entfernt,
  // andere Person bleibt erhalten).
  describe('Anwesenheits-Bereinigung ohne club-weiten Scan (Code-Review, Befund C4)', () => {
    it('bumpt "updatedAt" der geänderten Einheit, lässt eine UNBETROFFENE Einheit im selben Verein content- UND zeitstempelgleich unangetastet', async () => {
      const club = await createTestClub();
      const { user, athlete } = await seedAthleteUser(club.id);
      const affected = await prisma.trainingSession.create({
        data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: athlete!.id, present: true }] },
      });
      const unrelated = await prisma.trainingSession.create({
        data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: 'andere-person', present: true }] },
      });
      // Künstlich in die Vergangenheit gesetzt, damit ein späteres "hat sich
      // updatedAt verändert?" nicht durch Zeitablauf allein zufällig
      // zutrifft (beide Zeilen wurden ja gerade erst angelegt).
      await prisma.$executeRaw`UPDATE "sessions" SET "updatedAt" = ${new Date(Date.now() - 60_000)} WHERE id IN (${affected.id}, ${unrelated.id})`;
      const beforeUnrelated = await prisma.trainingSession.findUnique({ where: { id: unrelated.id } });

      await erasureGateway.purgeUserAndDependents(user.id);

      const afterAffected = await prisma.trainingSession.findUnique({ where: { id: affected.id } });
      expect(afterAffected?.attendance).toEqual([]);
      expect(afterAffected!.updatedAt.getTime()).toBeGreaterThan(beforeUnrelated!.updatedAt.getTime());

      const afterUnrelated = await prisma.trainingSession.findUnique({ where: { id: unrelated.id } });
      expect(afterUnrelated?.attendance).toEqual(beforeUnrelated?.attendance);
      expect(afterUnrelated?.updatedAt.getTime()).toBe(beforeUnrelated?.updatedAt.getTime());
    });

    it('setzt "attendance" auf ein leeres Array statt NULL, wenn die gelöschte Person der einzige Eintrag war', async () => {
      const club = await createTestClub();
      const { user, athlete } = await seedAthleteUser(club.id);
      const session = await prisma.trainingSession.create({
        data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: athlete!.id, present: true }] },
      });

      await erasureGateway.purgeUserAndDependents(user.id);

      const updated = await prisma.trainingSession.findUnique({ where: { id: session.id } });
      expect(updated?.attendance).toEqual([]);
      expect(updated?.attendance).not.toBeNull();
    });

    // Der eigentliche Regressionstest: beweist, dass die Bereinigung NICHT
    // mehr club-weit skaliert. Statt einer laufzeitbasierten Prüfung (in
    // CI je nach Auslastung unzuverlässig) wird die Anzahl der
    // tatsächlich gegen "sessions" ausgeführten SQL-Anweisungen geprüft —
    // unabhängig von der Zahl unbeteiligter Einheiten gibt es für die
    // Anwesenheit GENAU EINE (das gescopte UPDATE) und keinerlei Lesen der
    // Einheiten, nicht "eine Abfrage aller Zeilen plus eine Aktualisierung
    // je betroffener Zeile".
    it('löst für die Anwesenheits-Bereinigung GENAU EINE SQL-Anweisung aus, unabhängig von der Zahl unbeteiligter Einheiten im Verein', async () => {
      const club = await createTestClub();
      const { user, athlete } = await seedAthleteUser(club.id);

      // 50 Einheiten, die mit der zu löschenden Person NICHTS zu tun haben.
      for (let i = 0; i < 50; i++) {
        await prisma.trainingSession.create({
          data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: randomUUID(), present: true }] },
        });
      }
      // 3 tatsächlich betroffene Einheiten.
      for (let i = 0; i < 3; i++) {
        await prisma.trainingSession.create({
          data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: athlete!.id, present: true }] },
        });
      }

      const instrumented = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
      const queries: string[] = [];
      instrumented.$on('query' as never, (e: { query: string }) => queries.push(e.query));
      try {
        const instrumentedGateway = new PrismaErasureJobGateway(instrumented);
        await instrumentedGateway.purgeUserAndDependents(user.id);
      } finally {
        await instrumented.$disconnect();
      }

      // Gegen "sessions" laufen ausschließlich gescopte UPDATE-Anweisungen
      // (Anwesenheit und coachIds), nie ein Lesen der Einheiten; die
      // Anwesenheits-Bereinigung selbst ist genau eine davon.
      const sessionQueries = queries.filter((q) => q.includes('"sessions"'));
      expect(sessionQueries.length).toBeGreaterThan(0);
      for (const q of sessionQueries) expect(q).toMatch(/^\s*UPDATE "sessions"/);
      expect(sessionQueries.filter((q) => q.includes('"attendance"'))).toHaveLength(1);

      // Funktional weiterhin korrekt: alle drei betroffenen Einheiten sind
      // tatsächlich bereinigt.
      const remaining = await prisma.trainingSession.findMany({ where: { clubId: club.id } });
      for (const session of remaining) {
        const attendance = session.attendance as Array<{ athleteId?: string }>;
        expect(attendance.some((a) => a.athleteId === athlete!.id)).toBe(false);
      }
    });
  });
});

// Kommentare (Store "comments", Issue #141) gegen eine echte Datenbank:
// Anonymisierung beim Purge (updateMany inkl. Altbestand per Namen),
// Löschen der Kommentare an gelöschten Ergebnissen, und der Export.
describe('Kommentare beim Purge und im Export (Issue #141)', () => {
  async function seedComment(clubId: string, overrides: Record<string, unknown> = {}) {
    const plan = await prisma.plan.create({ data: { clubId, name: 'Wochenplan', weekStart: new Date(), days: [] } });
    return prisma.comment.create({
      data: { clubId, targetStore: 'plans', targetId: plan.id, authorName: 'Jemand', text: 'Text', ...overrides },
    });
  }

  it('anonymisiert die Kommentare der Person (auch Altbestand per Namen), lässt Text und fremde Kommentare unverändert', async () => {
    const club = await createTestClub();
    const otherClub = await createTestClub(prisma, 'Anderer Verein');
    const { user } = await seedAthleteUser(club.id);
    const own = await seedComment(club.id, { authorId: user.id, authorName: user.name, text: 'Guter Plan' });
    const legacy = await seedComment(club.id, { authorId: null, authorName: user.name, text: 'Alt' });
    const foreign = await seedComment(club.id, { authorId: randomUUID(), authorName: user.name, text: 'Gleicher Name, andere Person' });
    const otherClubComment = await seedComment(otherClub.id, { authorId: user.id, authorName: user.name });
    const before = own.updatedAt;

    await erasureGateway.purgeUserAndDependents(user.id);

    const rows = await prisma.comment.findMany();
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(own.id)).toMatchObject({ authorId: null, authorName: ANONYMIZED_COMMENT_AUTHOR, text: 'Guter Plan' });
    expect(byId.get(own.id)!.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(byId.get(legacy.id)).toMatchObject({ authorId: null, authorName: ANONYMIZED_COMMENT_AUTHOR });
    expect(byId.get(foreign.id)).toMatchObject({ authorName: user.name });
    expect(byId.get(otherClubComment.id)).toMatchObject({ authorId: user.id, authorName: user.name });
  });

  it('löscht Kommentare an den gelöschten Ergebnissen der Person und legt Löschmarkierungen an', async () => {
    const club = await createTestClub();
    const { user, athlete } = await seedAthleteUser(club.id);
    const result = await prisma.result.create({ data: { clubId: club.id, athleteId: athlete!.id, event: '100F', time: 61.2, date: new Date() } });
    const comment = await prisma.comment.create({
      data: { clubId: club.id, targetStore: 'results', targetId: result.id, authorId: randomUUID(), authorName: 'Coach Nina', text: 'Starke Wende' },
    });

    await erasureGateway.purgeUserAndDependents(user.id);

    expect(await prisma.comment.findUnique({ where: { id: comment.id } })).toBeNull();
    expect(await prisma.syncTombstone.findMany({ where: { store: 'comments' } })).toMatchObject([{ entityId: comment.id }]);
  });

  it('exportUserData() enthält die eigenen Kommentare, auch gelöschte, aber keine fremden', async () => {
    const club = await createTestClub();
    const { user } = await seedAthleteUser(club.id);
    const own = await seedComment(club.id, { authorId: user.id, authorName: user.name });
    const deleted = await seedComment(club.id, { authorId: user.id, authorName: user.name, deletedAt: new Date() });
    await seedComment(club.id, { authorId: randomUUID() });

    const data = await profileGateway.exportUserData(user.id);

    expect(data.comments.map((c) => c.id).sort()).toEqual([own.id, deleted.id].sort());
  });
});

describe('PrismaErasureJobGateway.findDuePendingRequests()', () => {
  it('liefert nur Anfragen, deren purgeAfter bereits erreicht ist', async () => {
    const club = await createTestClub();
    const { user: dueUser } = await seedAthleteUser(club.id);
    const { user: notYetDueUser } = await seedAthleteUser(club.id);

    const now = new Date();
    await prisma.dataDeletionRequest.create({ data: { userId: dueUser.id, purgeAfter: new Date(now.getTime() - 1000) } });
    await prisma.dataDeletionRequest.create({ data: { userId: notYetDueUser.id, purgeAfter: new Date(now.getTime() + 100_000) } });
    // Ein bereits abgearbeitetes Konto hinterlässt gar KEINE Zeile mehr
    // (weder User noch DataDeletionRequest, siehe onDelete: Cascade) —
    // anders als vor Befund R8 gibt es dafür kein separates
    // status: 'purged' mehr zu simulieren.

    const due = await erasureGateway.findDuePendingRequests(now);
    expect(due.map((d) => d.userId)).toEqual([dueUser.id]);
  });
});

// Issue #94: interne Trainer:innen-Notizen (Athlete.notes) gegen den echten
// Prisma-Pfad — nicht im Export, sofort geleert beim Löschen des Profils.
describe('Athlete.notes (Issue #94)', () => {
  it('exportUserData() liefert das Athletenprofil ohne notes', async () => {
    const club = await createTestClub();
    const { user, athlete } = await seedAthleteUser(club.id);
    await prisma.athlete.update({ where: { id: athlete!.id }, data: { notes: 'Intern: Wende üben' } });

    const exported = await profileGateway.exportUserData(user.id);

    expect(exported.athlete).toMatchObject({ id: athlete!.id, firstName: 'Mara' });
    expect(exported.athlete).not.toHaveProperty('notes');
  });

  it('requestErasure() leert die notes sofort', async () => {
    const club = await createTestClub();
    const { user, athlete } = await seedAthleteUser(club.id);
    await prisma.athlete.update({ where: { id: athlete!.id }, data: { notes: 'Intern: Wende üben' } });

    await profileGateway.requestErasure(user.id, 30);

    const stored = await prisma.athlete.findUnique({ where: { id: athlete!.id } });
    expect(stored?.notes).toBe('');
    expect(stored?.deletedAt).not.toBeNull();
  });

  it('ein Sync-delete auf "athletes" leert die notes', async () => {
    const club = await createTestClub();
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'Mara', lastName: 'Vogel', notes: 'Intern: Wende üben' } });
    const syncGateway = new PrismaSyncGateway(prisma);

    await syncGateway.applyAndMarkProcessed(
      { kind: 'softDelete', store: 'athletes', id: athlete.id, clubId: club.id },
      { id: randomUUID(), clubId: club.id, store: 'athletes', action: 'delete' },
    );

    const stored = await prisma.athlete.findUnique({ where: { id: athlete.id } });
    expect(stored?.notes).toBe('');
    expect(stored?.deletedAt).not.toBeNull();
  });
});

// Issue #96: der Hard-Purge pseudonymisiert Audit-Log-Einträge über echte
// SQL-Abfragen (inkl. case-insensitivem E-Mail-Abgleich in JSON-Metadaten).
describe('PrismaErasureJobGateway.purgeUserAndDependents() — Audit-Log (Issue #96)', () => {
  it('pseudonymisiert Einträge von/über die Person und lässt fremde unverändert', async () => {
    const club = await createTestClub();
    const { user } = await seedAthleteUser(club.id);
    const admin = await prisma.user.create({
      data: { clubId: club.id, name: 'Admina', email: `admin-${randomUUID()}@example.org`, passwordHash: 'h', role: 'admin', roles: ['admin'] },
    });
    const own = await prisma.auditLogEntry.create({
      data: { clubId: club.id, actorId: user.id, actorLabel: `Mara Vogel <${user.email}>`, action: 'user.emailChanged', targetId: user.id, targetLabel: `Mara Vogel <${user.email}>`, metadata: { oldEmail: 'alt@example.org', newEmail: user.email } },
    });
    const invitation = await prisma.auditLogEntry.create({
      data: { clubId: club.id, actorId: admin.id, actorLabel: 'Admina', action: 'invitation.created', targetId: randomUUID(), targetLabel: user.email.toUpperCase(), metadata: { role: 'athlete', email: user.email.toUpperCase() } },
    });
    const other = await prisma.auditLogEntry.create({
      data: { clubId: club.id, actorId: admin.id, actorLabel: 'Admina', action: 'invitation.created', targetId: randomUUID(), targetLabel: 'jonas@example.org', metadata: { role: 'athlete', email: 'jonas@example.org' } },
    });

    await profileGateway.requestErasure(user.id, 0);
    await erasureGateway.purgeUserAndDependents(user.id);

    const ownAfter = await prisma.auditLogEntry.findUnique({ where: { id: own.id } });
    const invitationAfter = await prisma.auditLogEntry.findUnique({ where: { id: invitation.id } });
    const otherAfter = await prisma.auditLogEntry.findUnique({ where: { id: other.id } });

    expect(ownAfter).toMatchObject({ actorId: null, targetId: null, metadata: {} });
    expect(ownAfter!.actorLabel).toMatch(/^__deleted_account__#[0-9a-f]{8}$/);
    expect(invitationAfter).toMatchObject({ actorId: admin.id, targetLabel: ownAfter!.actorLabel, metadata: { role: 'athlete' } });
    expect(otherAfter).toMatchObject({ targetLabel: 'jonas@example.org', metadata: { role: 'athlete', email: 'jonas@example.org' } });
  });
});

// TC-131 (IU-105): die ID einer gelöschten Person verschwindet aus
// Group.trainerIds und TrainingSession.coachIds ihres Vereins; Geräte
// erhalten die bereinigten Zeilen beim nächsten Pull.
describe('PrismaErasureJobGateway.purgeUserAndDependents() — Trainer:innen-Referenzen (TC-131)', () => {
  const OLD = new Date('2026-01-01T00:00:00.000Z');

  async function seedTrainer(clubId: string) {
    return prisma.user.create({
      data: { clubId, name: 'Jens Bauer', email: `jens-${randomUUID()}@example.org`, passwordHash: 'hash', role: 'trainer', roles: ['trainer'] },
    });
  }

  it('AC-IU-105-1/3: entfernt die ID aus beiden Arrays, setzt updatedAt neu, und ein Pull liefert die bereinigten Zeilen', async () => {
    const club = await createTestClub();
    const trainer = await seedTrainer(club.id);
    const other = await seedTrainer(club.id);
    const group = await prisma.group.create({ data: { clubId: club.id, name: 'Leistungsgruppe', description: '', trainerIds: [trainer.id, other.id], updatedAt: OLD } });
    const session = await prisma.trainingSession.create({ data: { clubId: club.id, date: OLD, attendance: [], coachIds: [trainer.id], updatedAt: OLD } });
    const untouched = await prisma.group.create({ data: { clubId: club.id, name: 'Andere', description: '', trainerIds: [other.id], updatedAt: OLD } });

    await erasureGateway.purgeUserAndDependents(trainer.id);

    const g = await prisma.group.findUniqueOrThrow({ where: { id: group.id } });
    const s = await prisma.trainingSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(g.trainerIds).toEqual([other.id]);
    expect(s.coachIds).toEqual([]);
    expect(g.updatedAt.getTime()).toBeGreaterThan(OLD.getTime());
    expect(s.updatedAt.getTime()).toBeGreaterThan(OLD.getTime());
    expect((await prisma.group.findUniqueOrThrow({ where: { id: untouched.id } })).updatedAt).toEqual(OLD);

    // Ein Gerät mit Sync-Stand nach OLD erhält beide bereinigten Zeilen.
    const changes = await new PrismaSyncGateway(prisma).listChangedSince(club.id, OLD, new Date('9999-12-31T00:00:00.000Z'), 100, ['groups', 'sessions']);
    const byId = new Map(changes.map((c) => [c.entityId, c]));
    expect((byId.get(group.id)?.payload as { trainerIds: string[] } | null)?.trainerIds).toEqual([other.id]);
    expect((byId.get(session.id)?.payload as { coachIds: string[] } | null)?.coachIds).toEqual([]);
    expect(byId.has(untouched.id)).toBe(false);
  });

  it('AC-IU-105-2: lässt Zeilen eines anderen Vereins mit derselben ID unangetastet', async () => {
    const club = await createTestClub(prisma, 'Verein A');
    const otherClub = await createTestClub(prisma, 'Verein B');
    const trainer = await seedTrainer(club.id);
    const foreignGroup = await prisma.group.create({ data: { clubId: otherClub.id, name: 'Fremd', description: '', trainerIds: [trainer.id], updatedAt: OLD } });
    const foreignSession = await prisma.trainingSession.create({ data: { clubId: otherClub.id, date: OLD, attendance: [], coachIds: [trainer.id], updatedAt: OLD } });

    await erasureGateway.purgeUserAndDependents(trainer.id);

    expect(await prisma.group.findUniqueOrThrow({ where: { id: foreignGroup.id } })).toMatchObject({ trainerIds: [trainer.id], updatedAt: OLD });
    expect(await prisma.trainingSession.findUniqueOrThrow({ where: { id: foreignSession.id } })).toMatchObject({ coachIds: [trainer.id], updatedAt: OLD });
  });
});
