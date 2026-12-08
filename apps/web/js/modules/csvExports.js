// Tabellen für den CSV-Export (docs/future-features-brainstorm.md, 6.3):
// Ergebnisse (times.js) und Anwesenheiten (sessions.js für Trainer:innen,
// attendanceOverview.js für die Vereinsverwaltung). Reine Funktionen ohne
// DOM; Format und Download übernimmt js/csv.js.
//
// Eine Zeile je Ergebnis bzw. je Athlet:in und Einheit, chronologisch
// aufsteigend — so lässt sich die Datei direkt filtern und als
// Pivot-Tabelle auswerten. Datum als YYYY-MM-DD, Zeiten zusätzlich in
// Sekunden als Zahl zum Rechnen.
import { dateOnly } from '../dates.js';
import { secToTime } from '../swimTime.js';
import { t, trCode } from '../i18n.js';

const RESULT_STATUS_KEYS = { DS: 'resultsImport.statusDS', NA: 'resultsImport.statusNA', AB: 'resultsImport.statusAB', AU: 'resultsImport.statusAU', ZU: 'resultsImport.statusZU' };

function nameParts(athlete) {
  if (!athlete) return [t('csvExport.unknownAthlete'), ''];
  return [athlete.lastName || '', athlete.firstName || ''];
}

function byDateThenName(a, b) {
  return a.date.localeCompare(b.date) || a.name[0].localeCompare(b.name[0]) || a.name[1].localeCompare(b.name[1]);
}

export function resultsTable(results, athletes, competitions = []) {
  const athleteById = new Map(athletes.map((a) => [a.id, a]));
  const competitionById = new Map(competitions.map((c) => [c.id, c]));
  const header = [
    t('csvExport.colDate'), t('csvExport.colLastName'), t('csvExport.colFirstName'), t('csvExport.colEvent'),
    t('csvExport.colCourse'), t('csvExport.colTime'), t('csvExport.colTimeSeconds'), t('csvExport.colPersonalBest'),
    t('csvExport.colContext'), t('csvExport.colCompetition'), t('csvExport.colPlace'), t('csvExport.colStatus'),
  ];
  const rows = results
    .map((r) => ({ r, date: dateOnly(r.date), name: nameParts(athleteById.get(r.athleteId)) }))
    .sort(byDateThenName)
    .map(({ r, date, name }) => [
      date,
      ...name,
      trCode(r.event, 'events'),
      r.course || '',
      r.time == null ? '' : secToTime(r.time),
      r.time == null ? null : Math.round(r.time * 100) / 100,
      r.isPB ? t('common.yes') : t('common.no'),
      r.competitionId ? t('times.contextComp') : t('times.contextTraining'),
      r.competitionId ? (competitionById.get(r.competitionId)?.name ?? '') : '',
      r.place ?? null,
      RESULT_STATUS_KEYS[r.status] ? t(RESULT_STATUS_KEYS[r.status]) : '',
    ]);
  return { header, rows };
}

// `includeRpe`: nur für Trainer:innen. Die Vereinsverwaltung sieht
// Anwesenheiten ohne RPE (siehe attendanceOverview.js); Notizen enthält
// keine der beiden Varianten.
export function attendanceTable(sessions, athletes, groups, { includeRpe = false } = {}) {
  const athleteById = new Map(athletes.map((a) => [a.id, a]));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const header = [t('csvExport.colDate'), t('csvExport.colGroup'), t('csvExport.colLastName'), t('csvExport.colFirstName'), t('csvExport.colPresent')];
  if (includeRpe) header.push(t('csvExport.colRpe'));
  const entries = [];
  for (const s of sessions) {
    const group = groupById.get(s.groupId)?.name ?? '';
    for (const record of s.attendance || []) {
      entries.push({ date: dateOnly(s.date), group, record, name: nameParts(athleteById.get(record.athleteId)) });
    }
  }
  const rows = entries.sort(byDateThenName).map(({ date, group, record, name }) => {
    const row = [date, group, ...name, record.present ? t('common.yes') : t('common.no')];
    if (includeRpe) row.push(record.present && record.rpe ? record.rpe : null);
    return row;
  });
  return { header, rows };
}
