// Endpunkte des Audit-Logs (docs/Plans/vereinsverwaltung-phase3-plan.md,
// Abschnitt 2): Einsicht (GET /api/audit-log) und die Meldung eines
// CSV-Exports (POST /api/audit/csv-exports, API-113). Einträge entstehen
// serverintern über auditLogService.record(); der Export-Endpunkt nimmt nur
// Art, Zeilenzahl und Filter entgegen, Aktion und Person bestimmt der Server.
// Einen allgemeinen Schreib-Endpunkt gibt es nicht.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuditLogService } from './auditLog.service.js';
import { requireAnyRole } from '../../plugins/authorize.js';
import { parseInput } from '../../plugins/parseInput.js';
import { requesterFrom } from '../../plugins/requester.js';
import { CsvExportAuditRequestSchema, type CsvExportKind } from '@lane1/shared-types';
import type { ClubModulesResolver } from '../../plugins/clubModules.js';

// Ungeprüft führten `?before=kein-datum` (Invalid Date) und `?limit=abc`
// (NaN) zu einem ungefangenen Prisma-Fehler (500) statt einer 400, und ein
// negatives `limit` hätte Prisma als "von hinten holen" gedeutet. Die
// Obergrenze (200) setzt weiterhin auditLogService.list().
const AuditLogQuerySchema = z.object({
  clubId: z.string().guid().optional(),
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().positive().optional(),
});

export interface AuditLogRoutesOptions {
  auditLogService: AuditLogService;
  clubModules: ClubModulesResolver;
}

// Module, in denen die exportierten Daten liegen: Ergebnisse gehören zu
// Zeiten und Wettkämpfen, Anwesenheiten zu den Trainingseinheiten. Ist
// keines davon gebucht, gibt es auch keinen Export.
const CSV_EXPORT_MODULES: Record<CsvExportKind, readonly string[]> = {
  results: ['times', 'competitions'],
  attendance: ['sessions'],
};

export async function auditLogRoutes(app: FastifyInstance, opts: AuditLogRoutesOptions) {
  const { auditLogService, clubModules } = opts;

  app.post(
    '/api/audit/csv-exports',
    { preHandler: [app.authenticate, requireAnyRole('trainer', 'admin', 'athlete')] },
    async (request, reply) => {
      const body = parseInput(CsvExportAuditRequestSchema, request.body, reply);
      if (!body) return;
      const requester = requesterFrom(request);
      const enabled = requester.clubId ? await clubModules(requester.clubId) : [];
      if (!CSV_EXPORT_MODULES[body.kind].some((module) => enabled.includes(module))) {
        return reply.code(403).send({ error: 'module_not_enabled', message: 'Das Modul dieser Daten ist für den Verein nicht gebucht.' });
      }
      await auditLogService.recordCsvExport(requester, body);
      return reply.code(204).send();
    },
  );

  app.get<{ Querystring: { clubId?: string; before?: string; limit?: string } }>(
    '/api/audit-log',
    { preHandler: [app.authenticate, requireAnyRole('admin', 'superadmin')] },
    async (request, reply) => {
      const query = parseInput(AuditLogQuerySchema, request.query, reply);
      if (!query) return;
      const { clubId, before, limit } = query;
      const entries = await auditLogService.list(requesterFrom(request), {
        clubId,
        before: before ? new Date(before) : undefined,
        limit,
      });
      return reply.code(200).send({ entries });
    },
  );
}
