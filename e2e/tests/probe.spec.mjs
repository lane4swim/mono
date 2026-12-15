// TC-141: absichtlich fehlschlagende Probe — belegt, dass der E2E-Job bei
// einem roten Spec fehlschlägt. Wird nach dem Nachweis wieder entfernt.
import { test, expect } from '@playwright/test';

test('Probe: dieser Test muss den Lauf rot färben', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#auth-screen')).toHaveText('dieser Text erscheint nie', { timeout: 2_000 });
});
