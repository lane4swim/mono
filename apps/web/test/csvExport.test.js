// CSV-Export von Ergebnissen und Anwesenheiten: Format (js/csv.js) und
// Tabellenaufbau (js/modules/csvExports.js).
import { describe, it, expect, afterEach } from 'vitest';
import { toCsv, csvFormatForLocale } from '../js/csv.js';
import { resultsTable, attendanceTable } from '../js/modules/csvExports.js';
import { selectSessions } from '../js/modules/attendanceStats.js';
import { setLocale } from '../js/i18n.js';

const DE = csvFormatForLocale('de-DE');
const EN = csvFormatForLocale('en-US');

afterEach(() => setLocale('de-DE'));

describe('csvFormatForLocale()', () => {
  it('nutzt für Deutsch Semikolon und Dezimalkomma, sonst Komma und Punkt', () => {
    expect(DE).toEqual({ separator: ';', decimalComma: true });
    expect(EN).toEqual({ separator: ',', decimalComma: false });
  });
});

describe('toCsv()', () => {
  it('schreibt Kopf- und Datenzeilen mit CRLF', () => {
    expect(toCsv(['a', 'b'], [['1', '2']], DE)).toBe('a;b\r\n1;2\r\n');
  });

  it('schreibt Zahlen mit dem Dezimalzeichen der Sprache', () => {
    expect(toCsv(['t'], [[65.32]], DE)).toBe('t\r\n65,32\r\n');
    expect(toCsv(['t'], [[65.32]], EN)).toBe('t\r\n65.32\r\n');
  });

  it('setzt Text mit Trennzeichen, Anführungszeichen oder Zeilenumbruch in Anführungszeichen', () => {
    expect(toCsv(['x'], [['Müller; Lea']], DE)).toBe('x\r\n"Müller; Lea"\r\n');
    expect(toCsv(['x'], [['Lea "Blitz"']], DE)).toBe('x\r\n"Lea ""Blitz"""\r\n');
    expect(toCsv(['x'], [['eins\nzwei']], DE)).toBe('x\r\n"eins\nzwei"\r\n');
    expect(toCsv(['x'], [['Müller, Lea']], EN)).toBe('x\r\n"Müller, Lea"\r\n');
    expect(toCsv(['x'], [['Müller, Lea']], DE)).toBe('x\r\nMüller, Lea\r\n');
  });

  it('macht Text, der als Formel gelesen würde, zu reinem Text', () => {
    for (const value of ['=HYPERLINK("x")', '+1', '-1', '@SUM(A1)']) {
      expect(toCsv(['x'], [[value]], EN).split('\r\n')[1]).toMatch(/^"?'/);
    }
    expect(toCsv(['x'], [[-1.5]], EN)).toBe('x\r\n-1.5\r\n');
  });

  it('lässt null, undefined und nicht endliche Zahlen leer', () => {
    expect(toCsv(['a', 'b', 'c'], [[null, undefined, NaN]], DE)).toBe('a;b;c\r\n;;\r\n');
  });
});

const athletes = [
  { id: 'a1', firstName: 'Lea', lastName: 'Zeller' },
  { id: 'a2', firstName: 'Tom', lastName: 'Albers' },
];

describe('resultsTable()', () => {
  const results = [
    { athleteId: 'a1', event: '100F', time: 65.321, date: '2026-03-02T00:00:00.000Z', course: 'SCM', isPB: true, competitionId: 'c1', place: 2, status: 'OK' },
    { athleteId: 'a2', event: '50B', time: 40, date: '2026-01-10T00:00:00.000Z', course: 'LCM', isPB: false, competitionId: null, place: null },
    { athleteId: 'gone', event: '100F', time: null, date: '2026-03-02', course: 'SCM', isPB: false, competitionId: 'c1', place: null, status: 'DS' },
  ];

  it('liefert eine Zeile je Ergebnis, nach Datum und Name sortiert', () => {
    const { header, rows } = resultsTable(results, athletes, [{ id: 'c1', name: 'Bezirksmeisterschaft' }]);
    expect(header).toEqual(['Datum', 'Nachname', 'Vorname', 'Disziplin', 'Bahn', 'Zeit', 'Zeit (Sekunden)', 'Bestzeit', 'Kontext', 'Wettkampf', 'Platz', 'Status']);
    expect(rows.map((r) => [r[0], r[1]])).toEqual([['2026-01-10', 'Albers'], ['2026-03-02', '(gelöscht)'], ['2026-03-02', 'Zeller']]);
    expect(rows[2]).toEqual(['2026-03-02', 'Zeller', 'Lea', rows[2][3], 'SCM', '1:05.32', 65.32, 'Ja', 'Wettkampf', 'Bezirksmeisterschaft', 2, '']);
    expect(rows[0].slice(5, 12)).toEqual(['40.00', 40, 'Nein', 'Training', '', null, '']);
  });

  it('lässt die Zeit eines Ergebnisses ohne Wertung leer und nennt den Status', () => {
    const { rows } = resultsTable(results, athletes, []);
    expect(rows[1].slice(5, 7)).toEqual(['', null]);
    expect(rows[1][11]).toBe('Disqualifiziert');
    expect(rows[1][9]).toBe('');
  });

  it('beschriftet Kopf und Werte in der gewählten Sprache', () => {
    setLocale('en-US');
    const { header, rows } = resultsTable(results.slice(0, 1), athletes, []);
    expect(header[0]).toBe('Date');
    expect(rows[0][7]).toBe('Yes');
  });
});

describe('attendanceTable()', () => {
  const groups = [{ id: 'g1', name: 'Leistung' }];
  const sessions = [
    { date: '2026-02-03T00:00:00.000Z', groupId: 'g1', attendance: [{ athleteId: 'a1', present: true, rpe: 7, note: 'Knie' }, { athleteId: 'a2', present: false, rpe: null, note: '' }] },
    { date: '2026-02-01T00:00:00.000Z', groupId: null, attendance: [{ athleteId: 'a1', present: true, rpe: null, note: '' }] },
  ];

  it('liefert eine Zeile je Athlet:in und Einheit, ohne RPE und Notizen', () => {
    const { header, rows } = attendanceTable(sessions, athletes, groups);
    expect(header).toEqual(['Datum', 'Gruppe', 'Nachname', 'Vorname', 'Anwesend']);
    expect(rows).toEqual([
      ['2026-02-01', '', 'Zeller', 'Lea', 'Ja'],
      ['2026-02-03', 'Leistung', 'Albers', 'Tom', 'Nein'],
      ['2026-02-03', 'Leistung', 'Zeller', 'Lea', 'Ja'],
    ]);
  });

  it('enthält mit includeRpe die RPE anwesender Athlet:innen', () => {
    const { header, rows } = attendanceTable(sessions, athletes, groups, { includeRpe: true });
    expect(header.at(-1)).toBe('RPE');
    expect(rows.map((r) => r.at(-1))).toEqual([null, null, 7]);
    expect(rows.flat()).not.toContain('Knie');
  });
});

describe('selectSessions()', () => {
  it('filtert nach Gruppe und Startdatum', () => {
    const sessions = [
      { date: '2026-02-03T00:00:00.000Z', groupId: 'g1' },
      { date: '2026-01-03T00:00:00.000Z', groupId: 'g1' },
      { date: '2026-02-03T00:00:00.000Z', groupId: 'g2' },
    ];
    expect(selectSessions(sessions, { groupId: 'g1', from: '2026-02-01' })).toEqual([sessions[0]]);
    expect(selectSessions(sessions)).toHaveLength(3);
  });
});
