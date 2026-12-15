// CSV-Export für Tabellenkalkulationen (Excel, LibreOffice, Google Sheets).
//
// Format je Sprache, damit die Datei per Doppelklick richtig aufgeht:
// Excel mit deutscher Ländereinstellung erwartet ";" als Trennzeichen und
// "," als Dezimalzeichen, mit englischer "," und ".". Datumsangaben stehen
// als YYYY-MM-DD in der Datei, das erkennen alle Programme unabhängig von
// der Sprache. Eine UTF-8-BOM am Anfang sorgt dafür, dass Excel Umlaute
// richtig liest; Zeilenende ist CRLF (RFC 4180).
//
// Jeder Export wird vor dem Download im Audit-Log des Vereins protokolliert
// (API-113, FR-146 AC2). Ohne Verbindung gibt es daher keinen Export; der
// Knopf ist dann deaktiviert (csvExportButton()).
import { getLocale, t } from './i18n.js';
import { toast } from './ui.js';
import { el } from './dom.js';
import { recordCsvExport } from './apiClient.js';

export function csvFormatForLocale(locale) {
  return String(locale).startsWith('de') ? { separator: ';', decimalComma: true } : { separator: ',', decimalComma: false };
}

// Eine Zelle, die mit = + - @ oder einem Steuerzeichen beginnt, führen
// Tabellenkalkulationen als Formel aus. Namen und Notizen stammen aus
// Nutzereingaben — ein vorangestelltes Apostroph macht sie zu reinem Text.
// Gilt nur für Text: Zahlen (auch negative) bleiben Zahlen.
const FORMULA_START = /^[=+\-@\t\r]/;

function formatCell(value, { separator, decimalComma }) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    const text = String(value);
    return decimalComma ? text.replace('.', ',') : text;
  }
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  if (text.includes(separator) || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(header, rows, format) {
  return [header, ...rows].map((row) => row.map((cell) => formatCell(cell, format)).join(format.separator)).join('\r\n') + '\r\n';
}

// Meldet den Export (Art, Zeilenzahl, Filter aus IDs und Datumswerten) an
// API-113 und lädt die Tabelle erst nach erfolgreicher Meldung als
// <dateiname>-<YYYY-MM-DD>.csv im Format der aktuellen Sprache herunter.
// Liefert true, wenn die Datei angeboten wurde.
export async function downloadCsv(filenamePrefix, { header, rows }, { kind, filter = {} }) {
  if (!navigator.onLine) {
    toast(t('csvExport.offlineHint'), 'error');
    return false;
  }
  try {
    await recordCsvExport({ kind, rowCount: rows.length, filter });
  } catch {
    toast(t('csvExport.auditFailed'), 'error');
    return false;
  }
  const text = toCsv(header, rows, csvFormatForLocale(getLocale()));
  const blob = new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(t('csvExport.started', { count: rows.length }));
  return true;
}

// Export-Knopf, der dem Verbindungsstatus folgt: offline deaktiviert, mit
// erklärendem Tooltip. Die Listener entfernen sich selbst, sobald der Knopf
// nicht mehr im Dokument hängt (Ansichtswechsel).
export function csvExportButton(onExport) {
  const button = el('button', { class: 'btn btn-ghost', onclick: () => onExport() }, t('csvExport.button'));
  const update = () => {
    if (button.dataset.mounted && !button.isConnected) {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      return;
    }
    if (button.isConnected) button.dataset.mounted = '1';
    button.disabled = !navigator.onLine;
    button.title = navigator.onLine ? t('csvExport.buttonTitle') : t('csvExport.offlineHint');
  };
  update();
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  return button;
}
