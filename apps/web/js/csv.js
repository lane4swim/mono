// CSV-Export für Tabellenkalkulationen (Excel, LibreOffice, Google Sheets).
//
// Format je Sprache, damit die Datei per Doppelklick richtig aufgeht:
// Excel mit deutscher Ländereinstellung erwartet ";" als Trennzeichen und
// "," als Dezimalzeichen, mit englischer "," und ".". Datumsangaben stehen
// als YYYY-MM-DD in der Datei, das erkennen alle Programme unabhängig von
// der Sprache. Eine UTF-8-BOM am Anfang sorgt dafür, dass Excel Umlaute
// richtig liest; Zeilenende ist CRLF (RFC 4180).
import { getLocale, t } from './i18n.js';
import { toast } from './ui.js';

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

// Lädt die Tabelle als <dateiname>-<YYYY-MM-DD>.csv im Format der aktuellen
// Sprache herunter.
export function downloadCsv(filenamePrefix, { header, rows }) {
  const text = toCsv(header, rows, csvFormatForLocale(getLocale()));
  const blob = new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(t('csvExport.started', { count: rows.length }));
}
