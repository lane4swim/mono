// Protokollierung von CSV-Exporten (API-113, FR-146 AC2). Der Client meldet
// einen Export vor dem Download; der Filter enthält nur IDs, Datumswerte und
// den Disziplin-Code, keine Namen oder sonstigen Inhalte.
import { z } from 'zod';

export const CSV_EXPORT_KINDS = ['results', 'attendance'] as const;
export const CsvExportKindSchema = z.enum(CSV_EXPORT_KINDS);
export type CsvExportKind = z.infer<typeof CsvExportKindSchema>;

// Obergrenze der gemeldeten Zeilenzahl: deutlich über jedem realistischen
// Vereinsbestand, verhindert aber unsinnige Werte im Audit-Log.
export const CSV_EXPORT_MAX_ROWS = 100_000;

export const CsvExportFilterSchema = z.object({
  teamIds: z.array(z.string().guid()).max(200).optional(),
  groupId: z.string().guid().optional(),
  from: z.string().date().optional(),
  athleteId: z.string().guid().optional(),
  // Disziplin wie in Result.event (z. B. "100 Freistil"), gleiche Grenzen.
  event: z.string().min(1).max(200).optional(),
}).strict();
export type CsvExportFilter = z.infer<typeof CsvExportFilterSchema>;

export const CsvExportAuditRequestSchema = z.object({
  kind: CsvExportKindSchema,
  rowCount: z.number().int().min(0).max(CSV_EXPORT_MAX_ROWS),
  filter: CsvExportFilterSchema,
}).strict();
export type CsvExportAuditRequest = z.infer<typeof CsvExportAuditRequestSchema>;
