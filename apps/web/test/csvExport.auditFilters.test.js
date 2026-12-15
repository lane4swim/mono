// @vitest-environment jsdom
//
// TC-109 (IU-117): die Einheitenliste und die Anwesenheitsübersicht melden
// beim CSV-Export ihre Art und den Filter (Team-/Gruppen-IDs, Beginn des
// Zeitraums) an das Audit.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const session = vi.hoisted(() => ({ user: { id: 'u-admin', athleteId: null }, roles: ['trainer', 'admin'] }));
vi.mock('../js/state.js', () => ({
  getCurrentUser: () => session.user,
  getRoles: () => session.roles,
  getEnabledModules: () => [],
  hasRole: (r) => session.roles.includes(r),
  isAdmin: () => true,
  isTrainerOrAdmin: () => true,
  isAthleteScoped: () => false,
}));
const stores = vi.hoisted(() => ({}));
vi.mock('../js/db.js', () => ({ getAll: vi.fn(async (name) => stores[name] || []), put: vi.fn(), remove: vi.fn() }));
vi.mock('../js/apiClient.js', () => ({ describeError: (e) => String(e) }));
vi.mock('../js/modules/actionItems.js', () => ({ fetchAssignableTrainers: async () => [], openItemModal: () => {} }));
const audits = vi.hoisted(() => []);
vi.mock('../js/csv.js', async (importOriginal) => ({
  ...(await importOriginal()),
  downloadCsv: async (prefix, table, audit) => { audits.push(audit); return true; },
}));

const { sessionsModule } = await import('../js/modules/sessions.js');
const { attendanceOverviewModule } = await import('../js/modules/attendanceOverview.js');
const { t } = await import('../js/i18n.js');
const { saveTeamSelection } = await import('../js/teamFilter.js');

const groups = [{ id: 'g-a', name: 'Leistungsgruppe' }, { id: 'g-b', name: 'Nachwuchs' }];

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  audits.length = 0;
  for (const k of Object.keys(stores)) delete stores[k];
  Object.assign(stores, {
    groups,
    athletes: [{ id: 'a1', firstName: 'A', lastName: 'B', groupId: 'g-a' }],
    sessions: [{ id: 's1', date: '2026-10-12T00:00:00.000Z', groupId: 'g-a', attendance: [] }],
  });
});

async function render(mod) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  await mod.render(container, []);
  return container;
}
const exportButton = (c) => [...c.querySelectorAll('button')].find((b) => b.textContent === t('csvExport.button'));

describe('Audit-Filter der Anwesenheits-Exporte (TC-109)', () => {
  it('Einheitenliste: meldet die gewählten Team-IDs', async () => {
    saveTeamSelection('sessions', session.user, new Set(['g-a']));
    const container = await render(sessionsModule);
    exportButton(container).click();
    await Promise.resolve();
    expect(audits).toEqual([{ kind: 'attendance', filter: { teamIds: ['g-a'] } }]);
  });

  it('Einheitenliste ohne Teamauswahl: leerer Filter', async () => {
    const container = await render(sessionsModule);
    exportButton(container).click();
    await Promise.resolve();
    expect(audits).toEqual([{ kind: 'attendance', filter: {} }]);
  });

  it('Anwesenheitsübersicht: meldet Gruppe und Beginn des Zeitraums', async () => {
    const container = await render(attendanceOverviewModule);
    const groupSelect = [...container.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'g-b'));
    groupSelect.value = 'g-b';
    groupSelect.dispatchEvent(new Event('change'));
    exportButton(container).click();
    await Promise.resolve();
    expect(audits).toHaveLength(1);
    expect(audits[0].kind).toBe('attendance');
    expect(audits[0].filter.groupId).toBe('g-b');
    expect(audits[0].filter.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
