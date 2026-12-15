// Zweite Hälfte des DSGVO-Löschprozesses (Art. 17): während
// modules/profile/profile.repository.ts die SOFORTIGE Reaktion auf eine
// Löschanfrage übernimmt (Soft-Delete + DataDeletionRequest anlegen),
// kümmert sich dieses Gateway um den zeitversetzten, UNWIDERRUFLICHEN
// Hard-Purge, sobald die Aufbewahrungsfrist (purgeAfter) abgelaufen ist —
// ausgeführt vom integrierten Scheduler bzw. scripts/purgeDeletedData.ts und
// orchestriert von jobs/purgeExpiredDeletions.ts.
import { Prisma, type PrismaClient } from '@prisma/client';
import { newAuditPseudonym, pseudonymizeAuditEntry } from './auditLogPseudonymization.js';
import { ANONYMIZED_COMMENT_FIELDS } from './commentAnonymization.js';
import type { EntityStoreName } from '@lane1/shared-types';

// Platzhalter, auf den `Invitation.email` beim Hard-Purge gesetzt wird
// (purgeUserAndDependents() unten); Gegenstück zu ANONYMIZED_COMMENT_AUTHOR
// in commentAnonymization.ts. `.invalid` ist die von RFC 2606 für diesen
// Zweck reservierte TLD — anders als "example.org" (im Projekt bereits als
// Test-Fixture-Domain in Gebrauch) ist damit auf einen Blick klar, dass der
// Wert absichtlich unzustellbar ist. Auch vom InMemory-Testdouble genutzt,
// damit beide Implementierungen denselben Platzhalter schreiben.
export const ANONYMIZED_INVITATION_EMAIL = 'geloeschtes-konto@geloescht.invalid';

export interface DueErasureRequest {
  id: string;
  userId: string;
}

export interface ErasureJobGateway {
  findDuePendingRequests(now: Date): Promise<DueErasureRequest[]>;
  // Löscht UNWIDERRUFLICH: RefreshTokens, (falls verknüpft) Athlet:innen-
  // Profil inkl. Ergebnisse/Startlisteneinträge/Handlungsfelder, entfernt
  // die Anwesenheits-Einträge dieser Person aus allen Trainingseinheiten
  // des Vereins, löscht zuletzt den User-Datensatz selbst (was per
  // onDelete: Cascade auch den DataDeletionRequest-Datensatz entfernt).
  purgeUserAndDependents(userId: string): Promise<void>;
}

export class PrismaErasureJobGateway implements ErasureJobGateway {
  constructor(private readonly prisma: PrismaClient) {}

  // Kein `status`-Filter: jede noch EXISTIERENDE DataDeletionRequest-Zeile
  // ist implizit "pending" — eine abgearbeitete verschwindet mit dem
  // gepurgten User per onDelete: Cascade (schema.prisma).
  async findDuePendingRequests(now: Date): Promise<DueErasureRequest[]> {
    const rows = await this.prisma.dataDeletionRequest.findMany({
      where: { purgeAfter: { lte: now } },
      select: { id: true, userId: true },
    });
    return rows;
  }

  async purgeUserAndDependents(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return; // bereits gelöscht (z. B. durch einen vorherigen, abgebrochenen Lauf)

    // `timeout`/`maxWait` über Prismas Standardwerte (5 s bzw. 2 s) hinaus
    // angehoben — Sicherheitsmarge zusätzlich zum einzelnen UPDATE-Statement
    // unten, rein defensiv für einen selten laufenden Hintergrund-Job ohne
    // Nutzer:innen-Wartezeit-Anforderung. `maxWait` deckt die Wartezeit auf
    // einen freien Connection-Pool-Slot ab (relevant, wenn der Cron-Lauf
    // mehrere fällige Löschanfragen nacheinander abarbeitet), `timeout` die
    // eigentliche Transaktionslaufzeit.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await this.prisma.$transaction(async (tx: any) => {
      await tx.refreshToken.deleteMany({ where: { userId } });

      if (user.athleteId) {
        const [results, entries, actionItems] = await Promise.all([
          tx.result.findMany({ where: { athleteId: user.athleteId }, select: { id: true } }),
          tx.startlistEntry.findMany({ where: { athleteId: user.athleteId }, select: { id: true } }),
          tx.actionItem.findMany({ where: { athleteId: user.athleteId }, select: { id: true } }),
        ]);
        // Kommentare an den gelöschten Ergebnissen verlieren ihr Ziel und
        // werden mit gelöscht (Issue #141).
        const resultIds = results.map((r: { id: string }) => r.id);
        const resultComments: Array<{ id: string }> = resultIds.length > 0
          ? await tx.comment.findMany({ where: { targetStore: 'results', targetId: { in: resultIds } }, select: { id: true } })
          : [];

        // Verbesserung "Tombstones": bevor die Zeilen unwiderruflich
        // gelöscht werden, je eine schlanke Löschmarkierung (nur id +
        // Zeitpunkt, keine Personendaten) anlegen. So kann die Sync-API
        // (siehe sync.gateway.ts: listChangedSince()) die Löschung auch
        // Geräten melden, die die gesamte Aufbewahrungsfrist verpasst
        // haben und sonst nie ein "delete"-Signal für diese Zeilen
        // bekommen hätten (die Zeile ist ja physisch weg).
        const now = new Date();
        const tombstones = [
          ...results.map((r: { id: string }) => ({ clubId: user.clubId!, store: 'results', entityId: r.id, deletedAt: now })),
          ...entries.map((e: { id: string }) => ({ clubId: user.clubId!, store: 'entries', entityId: e.id, deletedAt: now })),
          ...actionItems.map((a: { id: string }) => ({ clubId: user.clubId!, store: 'actionItems', entityId: a.id, deletedAt: now })),
          ...resultComments.map((c) => ({ clubId: user.clubId!, store: 'comments', entityId: c.id, deletedAt: now })),
          { clubId: user.clubId!, store: 'athletes', entityId: user.athleteId, deletedAt: now },
        ];
        await tx.syncTombstone.createMany({ data: tombstones, skipDuplicates: true });

        if (resultComments.length > 0) await tx.comment.deleteMany({ where: { id: { in: resultComments.map((c) => c.id) } } });
        await tx.result.deleteMany({ where: { athleteId: user.athleteId } });
        await tx.startlistEntry.deleteMany({ where: { athleteId: user.athleteId } });
        await tx.actionItem.deleteMany({ where: { athleteId: user.athleteId } });

        // Anwesenheits-Einträge sind Teil eines JSON-Arrays je
        // Trainingseinheit (kein eigenes Tabellen-Feld), daher kein
        // schlichtes `deleteMany`/`updateMany` mit einer Feld-Bedingung.
        //
        // EIN einzelnes SQL-UPDATE, das per JSONB-Containment (`@>`) nur die
        // Zeilen trifft, die den Eintrag dieser Person enthalten — alle
        // anderen Einheiten des Vereins werden weder gelesen noch
        // geschrieben. Der naheliegende Weg (alle Einheiten laden, in JS
        // filtern, zurückschreiben) treibt bei einem Verein mit mehrjähriger
        // Historie die Laufzeit dieser interaktiven Transaktion über Prismas
        // 5-Sekunden-Timeout; da eine fehlgeschlagene Transaktion die
        // Löschanfrage "pending" belässt, könnte ein zu großer Verein dann
        // NIE erfolgreich purgen, obwohl ein Löschdatum zugesagt ist.
        //
        // `elem->>'athleteId' IS DISTINCT FROM`
        // statt `!=` behandelt einen (im Schema nicht vorgesehenen, aber
        // defensiv abgedeckten) fehlenden `athleteId`-Schlüssel NULL-sicher.
        // `COALESCE(..., '[]'::jsonb)`: entfernt das Filtern den EINZIGEN
        // Eintrag einer Zeile, liefert `jsonb_agg` über eine leere
        // Ergebnismenge `NULL` statt eines leeren Arrays — ohne COALESCE
        // würde die Spalte fälschlich auf SQL NULL gesetzt, obwohl
        // `attendance` laut Schema stets ein (ggf. leeres) Array ist.
        // `"updatedAt"` von Hand gesetzt, weil ein rohes SQL-UPDATE
        // (anders als Prismas eigene update()-Methoden) das `@updatedAt`-
        // Verhalten aus schema.prisma NICHT automatisch auslöst — ohne
        // diese Zeile bliebe der Sync-Pull-Cursor (sync.gateway.ts:
        // listChangedSince() sortiert/filtert exakt nach diesem Feld) auf
        // dem alten Stand, und Geräte, die die Einheit bereits vor dem
        // Purge gepullt hatten, bekämen die bereinigte Fassung nie
        // zugestellt — die gelöschte Person bliebe für sie sichtbar.
        // clock_timestamp() statt now(): now() ist der Beginn dieser bis zu
        // 30 s langen Transaktion, der Stempel läge so unnötig weit vor
        // dem Commit (siehe PULL_SETTLE_MS in sync.pagination.ts).
        if (user.clubId) {
          await tx.$executeRaw`
            UPDATE "sessions"
            SET
              "attendance" = COALESCE(
                (
                  SELECT jsonb_agg(elem)
                  FROM jsonb_array_elements("attendance") AS elem
                  WHERE elem->>'athleteId' IS DISTINCT FROM ${user.athleteId}
                ),
                '[]'::jsonb
              ),
              "updatedAt" = clock_timestamp()
            WHERE "clubId" = ${user.clubId}
              AND "attendance" @> ${JSON.stringify([{ athleteId: user.athleteId }])}::jsonb
          `;
        }

        await tx.athlete.delete({ where: { id: user.athleteId } });
      }

      // Kommentare der Person (Store "comments", Issue #141): Name und
      // Zuordnung werden entfernt, der Text bleibt als Teil der Diskussion.
      // Bewusst NICHT an `user.athleteId` gekoppelt — Kommentare stammen
      // auch von Trainer:innen/Admins ohne Athletenprofil. Abgleich über
      // `authorId`; Altbestand ohne Zuordnung über den Namen (siehe
      // commentAnonymization.ts: isCommentByAuthor()). updateMany setzt
      // updatedAt, damit jedes Gerät die anonymisierte Fassung pullt.
      if (user.clubId) {
        await tx.comment.updateMany({
          where: {
            clubId: user.clubId,
            OR: [{ authorId: user.id }, ...(user.name ? [{ authorId: null, authorName: user.name }] : [])],
          },
          data: ANONYMIZED_COMMENT_FIELDS,
        });
      }

      // Trainer:innen-Referenzen: Group.trainerIds und
      // TrainingSession.coachIds sind Arrays von users.id ohne
      // Fremdschlüssel — ohne diesen Schritt bliebe die ID der gelöschten
      // Person dort dauerhaft stehen. Nur Zeilen des eigenen Vereins, die
      // die ID tatsächlich enthalten, werden geändert. updatedAt wird von
      // Hand gesetzt (rohes SQL löst @updatedAt nicht aus), damit jedes
      // Gerät die bereinigte Zeile beim nächsten Pull erhält;
      // clock_timestamp() aus demselben Grund wie bei der
      // Anwesenheits-Bereinigung oben.
      if (user.clubId) {
        await tx.$executeRaw`
          UPDATE "groups"
          SET "trainerIds" = array_remove("trainerIds", ${user.id}::text), "updatedAt" = clock_timestamp()
          WHERE "clubId" = ${user.clubId} AND ${user.id}::text = ANY("trainerIds")
        `;
        await tx.$executeRaw`
          UPDATE "sessions"
          SET "coachIds" = array_remove("coachIds", ${user.id}::text), "updatedAt" = clock_timestamp()
          WHERE "clubId" = ${user.clubId} AND ${user.id}::text = ANY("coachIds")
        `;
      }

      // Ohne diesen Schritt überlebte die E-Mail-Adresse der gelöschten
      // Person in JEDER je AN sie ausgestellten Einladung (angenommen,
      // abgelaufen oder widerrufen) dauerhaft in der Datenbank und bliebe
      // über GET /api/invitations für admin/superadmin einsehbar. Anders als
      // bei Comment.authorName gibt es hier keine Unschärfe: `email` ist
      // selbst der Abgleichswert, ein Treffer betrifft garantiert nur
      // Einladungen an genau diese Person.
      //
      // Bewusst NICHT auf `user.clubId` gescoped (anders als die
      // Kommentar-Anonymisierung oben) — dieselbe E-Mail-Adresse kann
      // über mehrere Vereine hinweg eingeladen worden sein (z. B. eine
      // widerrufene Admin-Einladung, bevor die eigentliche
      // Vereinszuordnung feststand); personenbezogene Daten sind nicht
      // auf einen einzelnen Verein beschränkt.
      //
      // `Invitation.invitedById` (Einladungen, die diese Person selbst
      // AUSGESTELLT hat) bleibt bewusst unverändert — das ist eine andere
      // Beziehung ("von", nicht "an" diese Person) und bereits als
      // gewollter historischer Datensatz behandelt (schema.prisma:
      // onDelete: SetNull statt Cascade).
      //
      // `athleteId` wird auf den betroffenen Zeilen zusätzlich auf `null`
      // gesetzt: die konkrete Athletenprofil-Verknüpfung ist nach der
      // Anonymisierung der Zeile keine sinnvoll erhaltenswerte
      // Information mehr — das referenzierte Profil (sofern es
      // `user.athleteId` war) wurde im selben Zug oben bereits hart
      // gelöscht. `Invitation.athleteId` trägt keine Fremdschlüssel-
      // Beziehung im Schema (bewusst, siehe dortiger Kommentar), ein
      // dangling Wert wäre also nicht durch einen DB-Constraint
      // ausgeschlossen — Nullen schließt die Lücke aktiv.
      await tx.invitation.updateMany({
        where: { email: user.email },
        data: { email: ANONYMIZED_INVITATION_EMAIL, athleteId: null },
      });

      // Audit-Log (Issue #96): Einträge über oder von dieser Person bleiben
      // erhalten, Name/E-Mail/Konto-ID werden durch ein Pseudonym ersetzt
      // (siehe auditLogPseudonymization.ts). Vor dem user.delete() unten, da
      // actorId dort per onDelete: SetNull ohnehin genullt würde und der
      // Abgleich darüber dann nicht mehr möglich wäre. Nicht auf clubId
      // gescoped, aus demselben Grund wie die Einladungen darüber.
      const auditRows = await tx.$queryRaw<Array<{ id: string; actorId: string | null; actorLabel: string; targetId: string | null; targetLabel: string; metadata: unknown }>>`
        SELECT id, "actorId", "actorLabel", "targetId", "targetLabel", metadata FROM "audit_log_entries"
        WHERE "actorId" = ${user.id}
           OR "targetId" = ${user.id}
           OR lower("targetLabel") = lower(${user.email})
           OR lower(metadata->>'email') = lower(${user.email})
           OR lower(metadata->>'oldEmail') = lower(${user.email})
           OR lower(metadata->>'newEmail') = lower(${user.email})
      `;
      const pseudonym = newAuditPseudonym();
      for (const row of auditRows) {
        const replaced = pseudonymizeAuditEntry(row, { id: user.id, email: user.email }, pseudonym);
        if (replaced) {
          await tx.auditLogEntry.update({
            where: { id: row.id },
            data: { ...replaced, metadata: replaced.metadata as Prisma.InputJsonValue },
          });
        }
      }

      // Löscht in derselben Transaktion auch den zugehörigen
      // DataDeletionRequest-Datensatz (onDelete: Cascade im Schema).
      await tx.user.delete({ where: { id: userId } });
    }, { timeout: 30_000, maxWait: 10_000 });
  }
}

// ============================================================
// Aufbewahrungsgrenze (BR-037, NFR-PRIV-002), orchestriert von
// jobs/purgeRetention.ts. Anders als der Hard-Purge oben betrifft sie nicht
// eine einzelne Person, sondern alles, was länger als die Frist
// soft-gelöscht, abgelaufen, eingelöst oder widerrufen ist.
// ============================================================

export interface RetentionGateway {
  // Reihenfolge, in der die Sync-Stores abgeräumt werden (Kinder vor Eltern).
  purgeOrder(): readonly EntityStoreName[];
  // Löscht Sync-Zeilen mit deletedAt vor `cutoff` endgültig und legt je Zeile
  // einen Löschvermerk mit dem Zeitpunkt `now` an. Liefert die Zahl der
  // gelöschten Zeilen (einschließlich mitgelöschter Kommentare).
  purgeSoftDeletedRows(cutoff: Date, now: Date): Promise<number>;
  deleteStaleInvitations(cutoff: Date): Promise<number>;
  deleteStaleRefreshTokens(cutoff: Date): Promise<number>;
  deleteStalePasswordResetTokens(cutoff: Date): Promise<number>;
}

// Je Store: Prisma-Delegate und die Bedingung, unter der eine abgelaufene
// Zeile gelöscht werden darf. Eine Zeile, auf die noch irgendeine andere
// Zeile per Fremdschlüssel verweist (auch eine selbst gelöschte, aber noch
// nicht fällige), bleibt stehen: sonst bräche das Löschen ab (Restrict) oder
// setzte den Verweis still auf null (SetNull), ohne dass Geräte davon
// erfahren. Sie wird in einem späteren Lauf gelöscht, sobald die
// verweisenden Zeilen weg sind. Verweise in JSON-Feldern und ID-Arrays
// (Anwesenheit, Plan-Zyklen, Quell-Sets) blockieren nicht: für Geräte ist die
// Zeile seit dem Soft-Delete ohnehin nicht mehr vorhanden.
// Kinder vor Eltern, damit eine ganz gelöschte Teilstruktur (z. B. Gruppe →
// Athlet:in → Ergebnis) in einem einzigen Lauf verschwindet.
const RETENTION_PURGE_ORDER: ReadonlyArray<{ store: EntityStoreName; delegate: string; blockers: Record<string, unknown> }> = [
  { store: 'comments', delegate: 'comment', blockers: {} },
  { store: 'results', delegate: 'result', blockers: {} },
  { store: 'entries', delegate: 'startlistEntry', blockers: {} },
  { store: 'actionItems', delegate: 'actionItem', blockers: {} },
  { store: 'sessions', delegate: 'trainingSession', blockers: {} },
  { store: 'planCycles', delegate: 'planCycle', blockers: {} },
  { store: 'templates', delegate: 'template', blockers: {} },
  { store: 'sectionTemplates', delegate: 'sectionTemplate', blockers: {} },
  { store: 'exercises', delegate: 'exercise', blockers: {} },
  { store: 'announcements', delegate: 'announcement', blockers: {} },
  { store: 'calendarEntries', delegate: 'calendarEntry', blockers: {} },
  { store: 'requiredTimeSets', delegate: 'requiredTimeSet', blockers: {} },
  { store: 'plans', delegate: 'plan', blockers: { sessions: { none: {} } } },
  { store: 'competitions', delegate: 'competition', blockers: { entries: { none: {} }, results: { none: {} }, refereeAssignments: { none: {} } } },
  { store: 'athletes', delegate: 'athlete', blockers: { entries: { none: {} }, results: { none: {} }, actionItems: { none: {} }, user: { is: null } } },
  { store: 'groups', delegate: 'group', blockers: { athletes: { none: {} }, plans: { none: {} }, sessions: { none: {} }, announcements: { none: {} }, calendarEntries: { none: {} } } },
];

// Zeilen je Transaktion; hält jede Transaktion kurz, auch wenn nach der
// Einführung der Grenze einmalig ein großer Altbestand fällig wird.
const RETENTION_BATCH_SIZE = 500;

export class PrismaRetentionGateway implements RetentionGateway {
  constructor(private readonly prisma: PrismaClient) {}

  purgeOrder(): readonly EntityStoreName[] {
    return RETENTION_PURGE_ORDER.map((entry) => entry.store);
  }

  async purgeSoftDeletedRows(cutoff: Date, now: Date): Promise<number> {
    let purged = 0;
    for (const { store, delegate, blockers } of RETENTION_PURGE_ORDER) {
      const where = { deletedAt: { lt: cutoff }, ...blockers };
      for (;;) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rows: Array<{ id: string; clubId: string }> = await (this.prisma as any)[delegate].findMany({
          where,
          select: { id: true, clubId: true },
          orderBy: { id: 'asc' },
          take: RETENTION_BATCH_SIZE,
        });
        if (rows.length === 0) break;
        purged += await this.purgeBatch(store, delegate, where, rows, now);
        if (rows.length < RETENTION_BATCH_SIZE) break;
      }
    }
    return purged;
  }

  private async purgeBatch(
    store: EntityStoreName,
    delegate: string,
    where: Record<string, unknown>,
    rows: Array<{ id: string; clubId: string }>,
    now: Date,
  ): Promise<number> {
    const ids = rows.map((row) => row.id);
    const clubIds = [...new Set(rows.map((row) => row.clubId))];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.prisma.$transaction(async (tx: any) => {
      // Kommentare an einer gelöschten Zeile verlieren ihr Ziel und gehen mit
      // (wie beim Hard-Purge eines Kontos oben).
      const orphanComments: Array<{ id: string; clubId: string }> = store === 'comments'
        ? []
        : await tx.comment.findMany({
          where: { clubId: { in: clubIds }, targetStore: store, targetId: { in: ids } },
          select: { id: true, clubId: true },
        });
      // Löschvermerk mit dem Purge-Zeitpunkt: Geräte, deren Stand älter ist,
      // erhalten beim nächsten Pull ein delete (sync.gateway.ts:
      // listChangedSince()); die eigene Frist des Vermerks zählt ab hier.
      await tx.syncTombstone.createMany({
        data: [
          ...rows.map((row) => ({ clubId: row.clubId, store, entityId: row.id, deletedAt: now })),
          ...orphanComments.map((c) => ({ clubId: c.clubId, store: 'comments', entityId: c.id, deletedAt: now })),
        ],
        skipDuplicates: true,
      });
      let count = 0;
      if (orphanComments.length > 0) {
        count += (await tx.comment.deleteMany({ where: { clubId: { in: clubIds }, id: { in: orphanComments.map((c) => c.id) } } })).count;
      }
      // Dieselbe Bedingung wie bei der Auswahl: kam inzwischen ein Verweis
      // hinzu, bleibt die Zeile stehen.
      count += (await tx[delegate].deleteMany({ where: { ...where, clubId: { in: clubIds }, id: { in: ids } } })).count;
      return count;
    }, { timeout: 30_000, maxWait: 10_000 });
  }

  // Abgelaufen, eingelöst oder widerrufen vor dem Stichtag. Offene
  // Einladungen und gültige Tokens erfüllen keine der Bedingungen.
  async deleteStaleInvitations(cutoff: Date): Promise<number> {
    const result = await this.prisma.invitation.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    });
    return result.count;
  }

  async deleteStaleRefreshTokens(cutoff: Date): Promise<number> {
    const result = await this.prisma.refreshToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    });
    return result.count;
  }

  async deleteStalePasswordResetTokens(cutoff: Date): Promise<number> {
    const result = await this.prisma.passwordResetToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }] },
    });
    return result.count;
  }
}
