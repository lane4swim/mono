// Geschäftslogik für das Audit-Log sicherheitsrelevanter Aktionen (docs/
// Plans/vereinsverwaltung-phase3-plan.md, Abschnitt 2):
//   - record(): interner Schreibpfad, von invitationsService/authService
//     nach einer erfolgreichen sicherheitsrelevanten Aktion aufgerufen
//     (NICHT über einen eigenen REST-Endpunkt erreichbar).
//   - list(): admin sieht die Einträge des EIGENEN Vereins, superadmin
//     alle (optional nach clubId gefiltert).
import type { AuditLogRepository, AuditLogEntryRecord } from './auditLog.repository.js';
import type { Requester } from '../../plugins/requester.js';
import type { CsvExportAuditRequest } from '@lane1/shared-types';

// docs/Plans/vereinsverwaltung-phase3-plan.md, Abschnitt 2.2 — die vier
// Aktionstypen dieser Phase. Als Union statt freiem String, damit ein Tippfehler
// an einer Aufrufstelle (invitations.service.ts/auth.service.ts) einen
// Compile-Fehler wirft statt einen stillen, nie gefilterten Log-Eintrag zu
// erzeugen.
export type AuditLogAction =
  | 'invitation.created'
  | 'invitation.revoked'
  | 'user.rolesChanged'
  | 'user.deletionRequested'
  // Anmeldung/Konto (Issue #96). Erfolgreiche Logins werden bewusst NICHT
  // protokolliert (Routine, würde das Log für Admins unlesbar machen) —
  // nur Fehlversuche für bestehende Konten und Auffälligkeiten.
  | 'auth.loginFailed'
  | 'auth.refreshTokenReuse'
  | 'auth.passwordResetRequested'
  | 'auth.passwordReset'
  | 'user.passwordChanged'
  | 'user.emailChanged'
  // Vereinsverwaltung durch superadmin/admin (Issue #96).
  | 'club.created'
  | 'club.modulesChanged'
  | 'club.identityChanged'
  | 'club.legalInfoChanged'
  | 'parentLink.added'
  | 'parentLink.removed'
  | 'qualification.created'
  | 'qualification.updated'
  | 'qualification.deleted'
  | 'refereeAssignment.created'
  | 'refereeAssignment.updated'
  | 'refereeAssignment.deleted'
  // Zwei-Faktor-Anmeldung (Issue #97).
  | 'mfa.enabled'
  | 'mfa.disabled'
  | 'mfa.reset'
  | 'mfa.recoveryCodesRegenerated'
  | 'club.mfaPolicyChanged'
  | 'auth.mfaFailed'
  | 'auth.mfaLocked'
  | 'auth.recoveryCodeUsed'
  | 'export.csv';

// Akteur:innen-Label für Einträge ohne angemeldete Person (Fehlversuch mit
// unbekanntem Absender, vom Server erkannte Auffälligkeit). Sprachneutrale
// Marker wie ANONYMIZED_COMMENT_AUTHOR — apps/web/js/modules/auditLog.js
// übersetzt sie zur Anzeigezeit.
export const UNKNOWN_ACTOR_LABEL = '__unknown__';
export const SYSTEM_ACTOR_LABEL = '__system__';

// Schnappschuss-Label "Name <E-Mail>" (siehe AuditLogEntry.actorLabel in
// schema.prisma). Zentrale Stelle für dieses Format: jeder Audit-Eintrag
// bildet seine Labels über userLabel()/userLabelOr(), keine Stelle baut
// den String selbst zusammen.
export function userLabel(user: { name: string; email: string }): string {
  return `${user.name} <${user.email}>`;
}

// Wie userLabel(), aber für ein Konto, das nicht (mehr) geladen werden
// konnte: dann steht die ID im Label, damit der Eintrag zuordenbar bleibt.
export function userLabelOr(user: { name: string; email: string } | null | undefined, fallbackId: string): string {
  return user ? userLabel(user) : fallbackId;
}

export interface RecordAuditLogEntryInput {
  clubId: string | null;
  actorId: string | null;
  // Ohne Label löst record() actorId/targetId selbst als Konto auf (siehe
  // AuditLogServiceDeps.users) — Aufrufer, die die Person ohnehin schon
  // geladen haben, geben das Label direkt mit.
  actorLabel?: string;
  action: AuditLogAction;
  targetId: string | null;
  targetLabel?: string;
  metadata?: Record<string, unknown>;
}

// Schlankes Interface, das invitations.service.ts/auth.service.ts als
// Abhängigkeit bekommen (statt des vollen AuditLogService) — analog dazu,
// wie beide bereits heute nur einen schmalen MailSender-Ausschnitt kennen,
// nicht das ganze Mail-Modul.
export interface AuditLogWriter {
  record(input: RecordAuditLogEntryInput): Promise<void>;
}

export type RequesterContext = Pick<Requester, 'roles' | 'clubId'>;

export class ClubIdRequiredError extends Error {
  constructor() {
    super('Für diese Aktion ist eine Vereins-Zuordnung erforderlich.');
  }
}

export interface AuditLabelLookup {
  findById(id: string): Promise<{ name: string; email: string } | null>;
}

export interface AuditLogServiceDeps {
  entries: AuditLogRepository;
  // Optional: nur für die Label-Auflösung in record(). Fehlt sie, bleibt ein
  // nicht mitgegebenes Label die ID selbst.
  users?: AuditLabelLookup;
}

const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 200;

export function createAuditLogService(deps: AuditLogServiceDeps) {
  async function resolveUserLabel(id: string | null): Promise<string> {
    if (!id) return '';
    const user = deps.users ? await deps.users.findById(id) : null;
    return userLabelOr(user, id);
  }

  return {
    // Wirft nie: record() läuft NACH der eigentlichen Fachaktion (Einladung
    // versendet, Rolle geändert, …). Ein fehlschlagender INSERT darf diese
    // bereits abgeschlossene Aktion nicht als 500 erscheinen lassen — ein
    // automatischer Client-Retry erzeugte sonst z. B. eine zweite Einladung.
    // Stattdessen wird der Fehler geloggt (analog zur Push-Benachrichtigung in
    // sync.route.ts), damit ein ausgefallenes Protokoll im Server-Log auffällt.
    // Ausnahme `throwOnError`: Einträge, die einer Aktion VORAUSGEHEN und
    // ohne die sie nicht stattfinden darf (CSV-Export, FR-146 AC2), melden
    // den Fehler an den Aufrufer weiter.
    async record(input: RecordAuditLogEntryInput, options: { throwOnError?: boolean } = {}): Promise<void> {
      try {
        const [actorLabel, targetLabel] = await Promise.all([
          input.actorLabel ?? resolveUserLabel(input.actorId),
          input.targetLabel ?? resolveUserLabel(input.targetId),
        ]);
        await deps.entries.create({ ...input, actorLabel, targetLabel, metadata: input.metadata ?? {} });
      } catch (err) {
        console.error(`[auditLog] Eintrag "${input.action}" konnte nicht geschrieben werden (clubId=${input.clubId ?? '—'}, targetId=${input.targetId ?? '—'}):`, err);
        if (options.throwOnError) throw err;
      }
    },

    // CSV-Export (API-113): Eintrag im Verein der exportierenden Person, vor
    // dem Download. Wirft, wenn der Eintrag nicht geschrieben werden kann —
    // der Client bietet die Datei dann nicht an.
    async recordCsvExport(requester: Pick<Requester, 'id' | 'clubId'>, request: CsvExportAuditRequest): Promise<void> {
      if (!requester.clubId) throw new ClubIdRequiredError();
      await this.record({
        clubId: requester.clubId,
        actorId: requester.id,
        action: 'export.csv',
        targetId: null,
        metadata: { kind: request.kind, rowCount: request.rowCount, filter: request.filter },
      }, { throwOnError: true });
    },

    async list(requester: RequesterContext, options: { clubId?: string; before?: Date; limit?: number } = {}): Promise<AuditLogEntryRecord[]> {
      const limit = Math.min(options.limit ?? DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT);
      if (requester.roles.includes('superadmin')) {
        return deps.entries.list({ clubId: options.clubId, before: options.before, limit });
      }
      // admin: immer der EIGENE Verein — eine mitgeschickte abweichende
      // clubId wird ignoriert, analog invitations.service.ts: list().
      if (!requester.clubId) throw new ClubIdRequiredError();
      return deps.entries.list({ clubId: requester.clubId, before: options.before, limit });
    },
  };
}

export type AuditLogService = ReturnType<typeof createAuditLogService>;
