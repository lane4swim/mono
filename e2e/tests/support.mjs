// Hilfsfunktionen der E2E-Specs: Anmeldung über die echte Login-Maske und
// Einsammeln der Navigation über alle Ansichten (FR-141) einer Person.
import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { CREDENTIALS_FILE } from '../env.mjs';

export function credentials(role) {
  const all = JSON.parse(readFileSync(CREDENTIALS_FILE, 'utf8'));
  if (!all[role]) throw new Error(`Kein Seed-Login für Rolle ${role}`);
  return all[role];
}

// Beim ersten Besuch übernimmt der Service Worker die Seite und die App
// lädt sich dabei einmal neu (swUpdate.js: controllerchange). Gewartet wird,
// bis der Service Worker die Seite kontrolliert und das Dokument danach
// eine halbe Sekunde lang dasselbe bleibt.
async function waitForStableDocument(page) {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      await page.waitForLoadState('load');
      const controlled = await page.evaluate(() => {
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller === null) return false;
        window.__e2eDocument = true;
        return true;
      });
      if (!controlled) {
        await page.waitForTimeout(250);
        continue;
      }
      await page.waitForTimeout(500);
      await page.waitForLoadState('load');
      if (await page.evaluate(() => window.__e2eDocument === true)) return;
    } catch {
      // Das Dokument wurde während der Prüfung ersetzt; erneut prüfen.
    }
  }
  throw new Error('Die Seite kommt nach der Übernahme durch den Service Worker nicht zur Ruhe.');
}

const navRoutes = (page) => page.locator('#nav-list [data-route]');

// Meldet die Rolle an und wartet, bis entweder die Ansichtsauswahl oder die
// fertige Navigation erscheint. Liefert die IDs der angebotenen Ansichten
// (leer, wenn keine Auswahl erscheint).
export async function login(page, role) {
  const { email, password } = credentials(role);
  await page.goto('/');
  await waitForStableDocument(page);
  const authScreen = page.locator('#auth-screen');
  await expect(authScreen).toBeVisible();
  await authScreen.locator('input[type=email]').fill(email);
  await authScreen.locator('input[type=password]').fill(password);
  await authScreen.locator('#login-consent').check();
  await authScreen.locator('button[type=submit]').click();

  const picker = page.locator('.view-picker-screen');
  await expect(picker.or(navRoutes(page).first())).toBeVisible();
  if (await picker.isVisible()) {
    const views = await picker.locator('.view-card').evaluateAll((cards) => cards.map((c) => c.dataset.view));
    await picker.locator('.view-card').first().click();
    await expect(navRoutes(page).first()).toBeVisible();
    return views;
  }
  return [];
}

async function currentNav(page) {
  return navRoutes(page).evaluateAll((items) => items.map((i) => i.dataset.route));
}

// Vereinigung der Navigation über alle Ansichten: eine Ansicht filtert nur
// die Navigation, die Rechte bestimmt allein die Rolle (FR-141, FR-142).
export async function collectNavigation(page, views) {
  const routes = new Set(await currentNav(page));
  const switchButton = page.locator('#btn-view-switch');
  for (const view of views.slice(1)) {
    await switchButton.click();
    await page.locator(`.modal-box .view-card[data-view="${view}"]`).click();
    await expect(page.locator('.modal-box')).toHaveCount(0);
    for (const route of await currentNav(page)) routes.add(route);
  }
  return [...routes].sort();
}

export async function openRoute(page, routeId) {
  await page.evaluate((id) => { location.hash = `#/${id}`; }, routeId);
}
