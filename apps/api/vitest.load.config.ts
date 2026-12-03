// Lasttest der Sync-API (test-load/, siehe README, „Lasttests“). Getrennt
// von der Integrationstestsuite: startet die API als eigenen Prozess,
// braucht eine echte PostgreSQL-Datenbank und leert sie vor und nach dem
// Lauf.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test-load/**/*.load.test.ts'],
    fileParallelism: false,
    // Der Bericht ist der eigentliche Zweck des Laufs: unverändert ausgeben.
    disableConsoleIntercept: true,
    // Das Profil „full“ läuft je Szenario mehrere Minuten.
    testTimeout: 15 * 60_000,
    hookTimeout: 60_000,
  },
});
