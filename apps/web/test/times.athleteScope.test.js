// @vitest-environment jsdom
//
// TC-138 (IU-116): Athlet:innen (ohne Staff-Rolle) sehen in der Zeitenliste
// und im CSV-Export nur ihre eigenen Ergebnisse, ohne Athlet:innen-Filter.
// Ergebnisse anderer, die vor dem Update auf dem Gerät lagen, werden einmalig
// lokal entfernt.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../js/demoMode.js', () => ({ IS_DEMO: false }));

const scope = { athleteScoped: false, user: null };
vi.mock('../js/state.js', () => ({
  isAthleteScoped: () => scope.athleteScoped,
  getCurrentUser: () => scope.user,
}));

const downloads = [];
const audits = [];
vi.mock('../js/csv.js', async (importOriginal) => ({
  ...(await importOriginal()),
  downloadCsv: (prefix, table, audit) => { downloads.push(table); audits.push(audit); },
}));

const db = await import('../js/db.js');
const { timesModule } = await import('../js/modules/times.js');
const { pruneForeignResultsOnce, setResultScopeProvider } = await import('../js/syncClient.js');
const { t, setLocale } = await import('../js/i18n.js');

const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

const OWN = 'a-own';
const OTHER = 'a-other';

async function seed() {
  await db.putWithoutSync('athletes', { id: OWN, firstName: 'Mara', lastName: 'Vogel' });
  await db.putWithoutSync('athletes', { id: OTHER, firstName: 'Jan', lastName: 'Kurz' });
  await db.putWithoutSync('results', { id: 'r-own', athleteId: OWN, event: '100F', time: 61.2, date: '2026-06-01', course: 'LCM' });
  await db.putWithoutSync('results', { id: 'r-other', athleteId: OTHER, event: '100F', time: 59.9, date: '2026-06-02', course: 'LCM' });
}

async function render() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  await timesModule.render(container);
  await flush();
  return container;
}

beforeEach(async () => {
  document.body.innerHTML = '<div id="modal-root" hidden></div>';
  downloads.length = 0;
  audits.length = 0;
  setLocale('de-DE');
  await db.wipeAll();
  await seed();
  scope.athleteScoped = false;
  scope.user = { id: 'u1', roles: ['trainer'], athleteId: null };
  setResultScopeProvider(() => (scope.athleteScoped ? { athleteId: scope.user.athleteId } : null));
});

describe('TC-138 Zeitenliste', () => {
  it('AC-IU-116-3: Athlet:in sieht keinen Athlet:innen-Filter und nur eigene Ergebnisse; der Export enthält nur diese', async () => {
    scope.athleteScoped = true;
    scope.user = { id: 'u1', roles: ['athlete'], athleteId: OWN };
    const container = await render();

    const labels = [...container.querySelectorAll('label')].map((l) => l.textContent);
    expect(labels).not.toContain(t('times.filterAthlete'));
    const rows = container.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('Vogel');

    [...container.querySelectorAll('button')].find((b) => b.textContent === t('csvExport.button')).click();
    await flush();
    expect(downloads).toHaveLength(1);
    expect(downloads[0].rows).toHaveLength(1);
    expect(downloads[0].rows[0]).toContain('Vogel');
  });

  // TC-109 (IU-117): das Audit des Exports nennt die eigene Athlet:innen-ID
  // als Filter.
  it('AC-IU-117-1: der Export einer Athlet:in meldet Art und eigenen Filter an das Audit', async () => {
    scope.athleteScoped = true;
    scope.user = { id: 'u1', roles: ['athlete'], athleteId: OWN };
    const container = await render();

    [...container.querySelectorAll('button')].find((b) => b.textContent === t('csvExport.button')).click();
    await flush();
    expect(audits).toEqual([{ kind: 'results', filter: { athleteId: OWN } }]);
  });

  it('AC-IU-116-2: Trainer:in sieht weiterhin Filter und alle Ergebnisse', async () => {
    const container = await render();
    const labels = [...container.querySelectorAll('label')].map((l) => l.textContent);
    expect(labels).toContain(t('times.filterAthlete'));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
  });
});

describe('TC-138 einmalige Bereinigung auf Athlet:innen-Geräten', () => {
  it('AC-IU-116-4: entfernt fremde Ergebnisse einmalig, ohne Sync-Events, und lässt eigene stehen', async () => {
    scope.athleteScoped = true;
    scope.user = { id: 'u1', roles: ['athlete'], athleteId: OWN };

    expect(await pruneForeignResultsOnce()).toBe(true);
    expect((await db.getAll('results')).map((r) => r.id)).toEqual(['r-own']);
    expect(await db.getSyncQueue()).toHaveLength(0);

    // Zweiter Aufruf: nichts mehr zu tun.
    await db.putWithoutSync('results', { id: 'r-late', athleteId: OTHER, event: '50F', time: 28, date: '2026-06-03', course: 'LCM' });
    expect(await pruneForeignResultsOnce()).toBe(false);
    expect((await db.getAll('results')).map((r) => r.id).sort()).toEqual(['r-late', 'r-own']);
  });

  it('greift nicht für Staff-Konten', async () => {
    expect(await pruneForeignResultsOnce()).toBe(false);
    expect(await db.getAll('results')).toHaveLength(2);
  });
});
