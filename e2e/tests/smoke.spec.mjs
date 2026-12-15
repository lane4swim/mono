// TC-104: Rauchtest im echten Browser gegen die geseedete API.
//   - AC-IU-106-1: Anmeldung -> Bearbeitung offline -> Wiederverbindung ->
//     die Änderung ist in einem zweiten Browserkontext sichtbar (US-039).
//   - AC-IU-106-2: jede Rolle des Seeds sieht genau ihre Module
//     (Spezifikation Kap. 2.3, FR-142; der Seed-Verein hat alle Pakete).
// Jede Rolle meldet sich pro Browser genau einmal an (Ratenbegrenzung).
import { test, expect } from '@playwright/test';
import { login, collectNavigation, openRoute } from './support.mjs';

// Der Pull liefert nur Zeilen, die älter als PULL_SETTLE_MS (60 s,
// apps/api/src/modules/sync/sync.pagination.ts) sind. Das zweite Gerät
// meldet sich deshalb erst nach diesem Fenster an.
const PULL_SETTLE_WAIT_MS = 62_000;

const EXPECTED_NAVIGATION = {
  superadmin: ['auditlog', 'info', 'profile', 'usermgmt'],
  admin: [
    'actionitems', 'announcements', 'athletes', 'attendance', 'auditlog', 'calendar', 'competitions',
    'dashboard', 'info', 'kampfrichter', 'profile', 'qualifications', 'stats', 'syncqueue', 'times', 'usermgmt',
  ],
  trainer: [
    'actionitems', 'announcements', 'athletes', 'calendar', 'catalog', 'competitions', 'dashboard', 'info',
    'plans', 'profile', 'qualifications', 'sectionTemplates', 'sessions', 'stats', 'syncqueue', 'templates', 'times',
  ],
  athlete: [
    'actionitems', 'announcements', 'calendar', 'dashboard', 'info', 'plans', 'profile', 'qualifications',
    'sessions', 'times',
  ],
};

test('Offline-Bearbeitung wird nach Wiederverbindung synchronisiert und ist auf einem zweiten Gerät sichtbar', async ({ browser }) => {
  test.setTimeout(180_000);
  const title = `E2E-Ankündigung ${Date.now()}`;

  const trainerContext = await browser.newContext();
  const trainer = await trainerContext.newPage();
  const trainerViews = await login(trainer, 'trainer');
  expect(await collectNavigation(trainer, trainerViews)).toEqual(EXPECTED_NAVIGATION.trainer);

  await openRoute(trainer, 'announcements');
  const addButton = trainer.locator('.page-actions .btn-primary');
  await expect(addButton).toBeVisible();

  await trainerContext.setOffline(true);
  await addButton.click();
  const modal = trainer.locator('.modal-box');
  await modal.locator('input[type=text], input:not([type])').first().fill(title);
  await modal.locator('textarea').fill('Offline erstellt, nach der Wiederverbindung synchronisiert.');
  await modal.locator('button[type=submit]').click();
  await expect(trainer.getByRole('heading', { name: title })).toBeVisible();
  // Die Änderung liegt nur lokal in der Outbox: der Zähler der
  // Sync-Warteschlange (beim Routenwechsel aktualisiert) zeigt sie an.
  const pending = trainer.locator('#nav-list .nav-badge');
  await openRoute(trainer, 'syncqueue');
  await expect(pending).not.toHaveAttribute('hidden');
  await expect(pending).toHaveText('1');

  await trainerContext.setOffline(false);
  await expect(async () => {
    await openRoute(trainer, 'announcements');
    await openRoute(trainer, 'syncqueue');
    await expect(pending).toHaveAttribute('hidden', '', { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });

  await trainer.waitForTimeout(PULL_SETTLE_WAIT_MS);
  const athleteContext = await browser.newContext();
  const athlete = await athleteContext.newPage();
  const athleteViews = await login(athlete, 'athlete');
  expect(await collectNavigation(athlete, athleteViews)).toEqual(EXPECTED_NAVIGATION.athlete);
  // Die Liste zeigt den lokalen Stand; sie wird nach dem ersten Abgleich
  // beim erneuten Öffnen neu gezeichnet.
  await expect(async () => {
    await openRoute(athlete, 'calendar');
    await openRoute(athlete, 'announcements');
    await expect(athlete.getByRole('heading', { name: title })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });

  await trainerContext.close();
  await athleteContext.close();
});

for (const role of ['admin', 'superadmin']) {
  test(`Navigation der Rolle ${role} zeigt genau ihre Module`, async ({ page }) => {
    const views = await login(page, role);
    expect(await collectNavigation(page, views)).toEqual(EXPECTED_NAVIGATION[role]);
  });
}
