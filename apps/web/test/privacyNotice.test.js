// @vitest-environment jsdom
//
// TC-110 (IU-117, FR-035 AC3/AC4): der Datenschutzabschnitt nennt die
// CSV-Exporte und die Sicherungskopien im genehmigten Wortlaut (DE/EN); nach
// einer Änderung von PRIVACY_NOTICE_VERSION erscheint einmal je Person und
// Gerät ein Hinweis mit Link, ohne erneute Einwilligung.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../js/demoMode.js', () => ({ IS_DEMO: true }));
vi.mock('../js/apiClient.js', () => ({ describeError: (e) => String(e) }));

const { buildLegalContent } = await import('../js/modules/info.js');
const { PRIVACY_NOTICE_VERSION, showPrivacyNoticeOnce } = await import('../js/oneTimeNotices.js');
const { t, setLocale } = await import('../js/i18n.js');

const APPROVED = {
  'de-DE': {
    export: 'Befugte Personen des Vereins (Trainer:innen und Admins) können Zeiten und Anwesenheitsstatistiken als CSV-Datei exportieren, um sie z. B. in einer Tabellenkalkulation auszuwerten. Jeder Export wird im Audit-Log des Vereins protokolliert. Für exportierte Dateien ist der Verein verantwortlich; sie unterliegen nicht den Lösch- und Aufbewahrungsfristen der App.',
    exportTitle: 'Datenexporte',
    backup: 'Sicherungskopien werden verschlüsselt außerhalb des Servers gespeichert und nach 30 Tagen gelöscht; gelöschte Daten können bis dahin in Sicherungskopien enthalten sein.',
  },
  'en-US': {
    export: 'Authorised club personnel (trainers and admins) may export times and attendance statistics as CSV files, for example to evaluate them in a spreadsheet. Every export is recorded in the club\'s audit log. The club is responsible for exported files; they are not subject to the app\'s deletion and retention periods.',
    exportTitle: 'Data exports',
    backup: 'Backups are stored encrypted outside the server and deleted after 30 days; deleted data may remain in backups until then.',
  },
};

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  setLocale('de-DE');
});

describe('Datenschutzabschnitt (TC-110, FR-035 AC3)', () => {
  it.each(Object.keys(APPROVED))('enthält in %s den Export-Absatz und den Satz zu Sicherungskopien im genehmigten Wortlaut', (locale) => {
    setLocale(locale);
    const gdpr = buildLegalContent().querySelector('#legal-gdpr');
    const text = gdpr.textContent;
    expect(text).toContain(APPROVED[locale].exportTitle);
    expect(text).toContain(APPROVED[locale].export);
    expect(text).toContain(APPROVED[locale].backup);
  });
});

describe('Einmaliger Hinweis auf geänderte Datenschutzinformationen (TC-110, FR-035 AC4)', () => {
  const user = { id: 'u-1' };

  it('erscheint, solange die gespeicherte Fassung nicht der aktuellen entspricht, mit Link auf „Rechtliches & Datenschutz“', () => {
    const notice = showPrivacyNoticeOnce(user);
    expect(notice).not.toBeNull();
    expect(document.body.contains(notice)).toBe(true);
    expect(notice.textContent).toContain(t('privacyNotice.updated'));
    const link = notice.querySelector('a');
    expect(link.getAttribute('href')).toBe('#/info');
    // Keine erneute Einwilligung: kein Zustimmungs-Knopf.
    expect(notice.textContent).not.toContain(t('consent.acceptButton'));
  });

  it('erscheint nach dem Schließen nicht erneut, für eine andere Person auf demselben Gerät aber schon', () => {
    showPrivacyNoticeOnce(user).querySelector('button').click();
    expect(document.querySelector('[data-notice="privacy"]')).toBeNull();
    expect(showPrivacyNoticeOnce(user)).toBeNull();
    expect(showPrivacyNoticeOnce({ id: 'u-2' })).not.toBeNull();
  });

  it('gilt auch nach dem Öffnen des Links als gesehen', () => {
    showPrivacyNoticeOnce(user).querySelector('a').click();
    expect(document.querySelector('[data-notice="privacy"]')).toBeNull();
    expect(showPrivacyNoticeOnce(user)).toBeNull();
  });

  it('erscheint wieder, wenn sich PRIVACY_NOTICE_VERSION gegenüber der gespeicherten Fassung ändert', () => {
    localStorage.setItem(`lane1.notice.privacy.${user.id}`, String(PRIVACY_NOTICE_VERSION - 1));
    expect(showPrivacyNoticeOnce(user)).not.toBeNull();
  });

  it('zeigt höchstens einen Hinweis gleichzeitig und nichts ohne angemeldete Person', () => {
    showPrivacyNoticeOnce(user);
    expect(showPrivacyNoticeOnce(user)).toBeNull();
    expect(document.querySelectorAll('[data-notice="privacy"]')).toHaveLength(1);
    expect(showPrivacyNoticeOnce(null)).toBeNull();
  });

  it('hat Texte in beiden Sprachen', () => {
    for (const locale of ['de-DE', 'en-US']) {
      setLocale(locale);
      for (const key of ['privacyNotice.updated', 'privacyNotice.open', 'privacyNotice.dismiss']) expect(t(key)).not.toBe(key);
    }
  });
});
