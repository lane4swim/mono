// Aufbewahrungsgrenze (BR-037, NFR-PRIV-002): löscht endgültig, was länger als
// DATA_RETENTION_DAYS (höchstens 180 Tage) soft-gelöscht, abgelaufen,
// eingelöst oder widerrufen ist. Läuft im täglichen Job "purge-deleted-data"
// (scheduler/jobDefinitions.ts). Reine Orchestrierung ohne eigenen
// DB-Zugriff, analog jobs/purgeAuditLog.ts; die Datenbankseite steht in
// erasure.repository.ts (PrismaRetentionGateway).
import type { RetentionGateway } from './erasure.repository.js';

export const MAX_RETENTION_DAYS = 180;

export interface RetentionPurgeResult {
  purgedRows: number;
  deletedInvitations: number;
  deletedRefreshTokens: number;
  deletedPasswordResetTokens: number;
}

export async function purgeRetention(
  gateway: RetentionGateway,
  retentionDays: number,
  now: Date = new Date(),
): Promise<RetentionPurgeResult> {
  // Doppelte Absicherung zur Konfigurationsprüfung in config/env.ts: auch ein
  // direkter Aufruf (Skript, Test) darf die Grenze nicht überschreiten.
  if (retentionDays > MAX_RETENTION_DAYS) {
    throw new Error(`Aufbewahrungsfrist ${retentionDays} Tage überschreitet die Grenze von ${MAX_RETENTION_DAYS} Tagen.`);
  }
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  // Nacheinander statt parallel: die Zeilen-Purges laufen in eigenen
  // Transaktionen und sollen den Verbindungspool nicht mit den
  // Token-Löschungen teilen müssen.
  const purgedRows = await gateway.purgeSoftDeletedRows(cutoff, now);
  const deletedInvitations = await gateway.deleteStaleInvitations(cutoff);
  const deletedRefreshTokens = await gateway.deleteStaleRefreshTokens(cutoff);
  const deletedPasswordResetTokens = await gateway.deleteStalePasswordResetTokens(cutoff);
  return { purgedRows, deletedInvitations, deletedRefreshTokens, deletedPasswordResetTokens };
}
