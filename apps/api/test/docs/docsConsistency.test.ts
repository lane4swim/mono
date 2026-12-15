// TC-134: Dokumentation stimmt mit dem Code überein (Spezifikation
// Appendix D, D-01 … D-05). Der Code ist maßgeblich; dieser Test hält die
// korrigierten Aussagen fest, damit sie nicht wieder auseinanderlaufen.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..', '..', '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('Dokumentation ↔ Code', () => {
  const readme = read('README.md');
  const backendPlan = read('docs/Plans/backend-plan.md');

  it('D-01: README nennt für /auth/register das Limit 20/Min wie auth.route.ts', () => {
    const row = readme.split('\n').find((line) => line.startsWith('| `POST /auth/register`'));
    expect(row).toBeDefined();
    expect(row).toContain('20/Min');
    expect(read('apps/api/src/modules/auth/auth.route.ts')).toMatch(/'\/auth\/register',[\s\S]{0,1000}max: 20,/);
  });

  it('D-02: README beschreibt die Einladungsvorschau als POST /api/invitations/preview', () => {
    expect(readme).not.toContain('GET /api/invitations/preview/:token');
    expect(readme).toContain('POST /api/invitations/preview');
    expect(read('apps/api/src/modules/invitations/invitations.route.ts')).toContain("'/api/invitations/preview'");
  });

  it('D-03: Backend-Plan nennt Pläne als nur-Trainer:innen-Store und Löschen durch Autor:in oder Trainer:in', () => {
    expect(backendPlan).not.toContain('`plans` ist seitdem `coachManaged`');
    expect(backendPlan).not.toMatch(/löschen die Autor:in oder trainer\/admin/);
  });

  it('D-04: Kommentar zu "comments" nennt Löschen durch Autor:in oder Trainer:in', () => {
    const comments = read('apps/api/src/modules/sync/sync.comments.ts');
    expect(comments).toContain('Löschen darf die Autor:in oder eine Trainer:in');
    expect(read('apps/api/src/modules/sync/sync.permissions.ts')).not.toMatch(/comments[^\n]*(trainer\/admin|Trainer:in oder Admin)/);
  });

  it('D-05: Backend-Plan nennt den eingebauten Scheduler und § 5 DDG statt Cron und § 5 TMG', () => {
    expect(backendPlan).not.toMatch(/§ ?5 TMG/);
    expect(backendPlan).not.toMatch(/muss per Cron|Purge-Cron-Job|täglicher Cron-Job/);
    expect(backendPlan).toContain('§ 5 DDG');
  });
});
