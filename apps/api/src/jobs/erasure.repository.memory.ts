import { ANONYMIZED_INVITATION_EMAIL, type ErasureJobGateway, type DueErasureRequest } from './erasure.repository.js';
import type { TombstoneRecord } from '../modules/sync/sync.gateway.js';
import type { AuditLogEntryRecord } from '../modules/auditLog/auditLog.repository.js';
import { newAuditPseudonym, pseudonymizeAuditEntry } from './auditLogPseudonymization.js';
import { ANONYMIZED_COMMENT_FIELDS, isCommentByAuthor } from './commentAnonymization.js';

export interface InMemoryErasureDatabase {
  users: Array<{ id: string; clubId: string | null; athleteId: string | null; [key: string]: unknown }>;
  athletes: Array<{ id: string; [key: string]: unknown }>;
  results: Array<{ id: string; athleteId: string; clubId?: string; [key: string]: unknown }>;
  entries: Array<{ id: string; athleteId: string; [key: string]: unknown }>;
  actionItems: Array<{ id: string; athleteId: string; [key: string]: unknown }>;
  sessions: Array<{ id: string; clubId: string; attendance: Array<{ athleteId?: string; [key: string]: unknown }>; coachIds?: string[]; updatedAt?: Date }>;
  // Optional — nur Tests der Trainer:innen-Referenzen brauchen sie.
  groups?: Array<{ id: string; clubId: string; trainerIds: string[]; updatedAt: Date; [key: string]: unknown }>;
  // Optional — nur Tests der Kommentar-Anonymisierung brauchen sie, siehe
  // commentAnonymization.ts.
  comments?: Array<{ id: string; clubId: string; targetStore: string; targetId: string; authorId: string | null; authorName: string; [key: string]: unknown }>;
  // Optional (Sicherheitsreview 2026-08-27, Befund M1) — siehe
  // erasure.repository.ts (Prisma-Pendant) für die ausführliche
  // Begründung.
  invitations?: Array<{ email: string; athleteId?: string | null; [key: string]: unknown }>;
  refreshTokens: Array<{ id: string; userId: string }>;
  // Kein `status`/`purgedAt` mehr (Code-Review, Befund R8) — analog zur
  // Prisma-Implementierung ist jede noch VORHANDENE Zeile implizit
  // "pending"; eine abgearbeitete wird unten (wie onDelete: Cascade)
  // schlicht aus dem Array entfernt.
  deletionRequests: Array<{ id: string; userId: string; purgeAfter: Date }>;
  // Dieselbe Array-Referenz kann in Tests auch an InMemorySyncGateway
  // übergeben werden — so lässt sich end-to-end nachstellen, dass eine
  // vom Purge-Job geschriebene Löschmarkierung anschließend über
  // sync.service.ts's pull() sichtbar wird. Optional, da nicht jeder Test
  // diese Verzahnung braucht.
  tombstones?: TombstoneRecord[];
  // Optional (Issue #96) — siehe auditLogPseudonymization.ts.
  auditLogEntries?: AuditLogEntryRecord[];
}

export class InMemoryErasureJobGateway implements ErasureJobGateway {
  constructor(private readonly db: InMemoryErasureDatabase) {}

  async findDuePendingRequests(now: Date): Promise<DueErasureRequest[]> {
    return this.db.deletionRequests
      .filter((r) => r.purgeAfter.getTime() <= now.getTime())
      .map((r) => ({ id: r.id, userId: r.userId }));
  }

  async purgeUserAndDependents(userId: string): Promise<void> {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) return;

    this.db.refreshTokens = this.db.refreshTokens.filter((t) => t.userId !== userId);

    if (user.athleteId) {
      const now = new Date();
      const clubId = (user.clubId ?? '') as string;
      const purgedResults = this.db.results.filter((r) => r.athleteId === user.athleteId);
      const purgedEntries = this.db.entries.filter((e) => e.athleteId === user.athleteId);
      const purgedActionItems = this.db.actionItems.filter((a) => a.athleteId === user.athleteId);
      const purgedResultIds = new Set(purgedResults.map((r) => r.id));
      const purgedComments = (this.db.comments ?? []).filter((c) => c.targetStore === 'results' && purgedResultIds.has(c.targetId));

      if (this.db.tombstones) {
        this.db.tombstones.push(
          ...purgedResults.map((r): TombstoneRecord => ({ clubId, store: 'results', entityId: r.id, deletedAt: now })),
          ...purgedEntries.map((e): TombstoneRecord => ({ clubId, store: 'entries', entityId: e.id, deletedAt: now })),
          ...purgedActionItems.map((a): TombstoneRecord => ({ clubId, store: 'actionItems', entityId: a.id, deletedAt: now })),
          ...purgedComments.map((c): TombstoneRecord => ({ clubId, store: 'comments', entityId: c.id, deletedAt: now })),
          { clubId, store: 'athletes', entityId: user.athleteId, deletedAt: now },
        );
      }

      if (this.db.comments) this.db.comments = this.db.comments.filter((c) => !purgedComments.includes(c));
      this.db.results = this.db.results.filter((r) => r.athleteId !== user.athleteId);
      this.db.entries = this.db.entries.filter((e) => e.athleteId !== user.athleteId);
      this.db.actionItems = this.db.actionItems.filter((a) => a.athleteId !== user.athleteId);
      this.db.sessions
        .filter((s) => s.clubId === user.clubId)
        .forEach((s) => { s.attendance = s.attendance.filter((a) => a.athleteId !== user.athleteId); });
      this.db.athletes = this.db.athletes.filter((a) => a.id !== user.athleteId);
    }

    // Kommentar-Anonymisierung — siehe Prisma-Pendant (erasure.repository.ts).
    if (user.clubId) {
      const author = { id: userId, name: typeof user.name === 'string' ? user.name : null };
      for (const comment of this.db.comments ?? []) {
        if (comment.clubId === user.clubId && isCommentByAuthor(comment, author)) {
          Object.assign(comment, ANONYMIZED_COMMENT_FIELDS, { updatedAt: new Date() });
        }
      }
    }

    // Trainer:innen-Referenzen — siehe Prisma-Pendant (erasure.repository.ts).
    if (user.clubId) {
      for (const group of this.db.groups ?? []) {
        if (group.clubId === user.clubId && group.trainerIds.includes(userId)) {
          group.trainerIds = group.trainerIds.filter((id) => id !== userId);
          group.updatedAt = new Date();
        }
      }
      for (const session of this.db.sessions) {
        if (session.clubId === user.clubId && session.coachIds?.includes(userId)) {
          session.coachIds = session.coachIds.filter((id) => id !== userId);
          session.updatedAt = new Date();
        }
      }
    }

    // Sicherheitsreview 2026-08-27, Befund M1 — siehe ausführliche
    // Begründung im Prisma-Pendant (erasure.repository.ts).
    if (typeof user.email === 'string') {
      for (const invitation of this.db.invitations ?? []) {
        if (invitation.email === user.email) {
          invitation.email = ANONYMIZED_INVITATION_EMAIL;
          invitation.athleteId = null;
        }
      }
    }

    // Issue #96 — siehe Prisma-Pendant und auditLogPseudonymization.ts.
    if (typeof user.email === 'string' && this.db.auditLogEntries) {
      const pseudonym = newAuditPseudonym();
      for (const entry of this.db.auditLogEntries) {
        const replaced = pseudonymizeAuditEntry(entry, { id: user.id, email: user.email }, pseudonym);
        if (replaced) Object.assign(entry, replaced);
      }
    }

    this.db.users = this.db.users.filter((u) => u.id !== userId);
    // onDelete: Cascade-Äquivalent — der Deletion-Request verschwindet mit.
    this.db.deletionRequests = this.db.deletionRequests.filter((r) => r.userId !== userId);
  }
}
