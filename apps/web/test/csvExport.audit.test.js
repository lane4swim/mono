// @vitest-environment jsdom
//
// TC-109 (IU-117, FR-146 AC2): jeder CSV-Export wird vor dem Download über
// API-113 protokolliert; schlägt das fehl, gibt es keine Datei, sondern eine
// Fehlermeldung. Ohne Verbindung ist der Export-Knopf deaktiviert und erklärt
// das im Tooltip.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const calls = [];
const api = {
  recordCsvExport: vi.fn(async (body) => { calls.push(['audit', body]); return null; }),
};
vi.mock('../js/apiClient.js', () => ({
  recordCsvExport: (...args) => api.recordCsvExport(...args),
  describeError: (err) => String(err?.message ?? err),
  ApiError: class ApiError extends Error {},
}));

const { downloadCsv, csvExportButton } = await import('../js/csv.js');
const { t, setLocale } = await import('../js/i18n.js');

let online = true;
const table = { header: ['a'], rows: [['1'], ['2'], ['3']] };

beforeEach(() => {
  document.body.innerHTML = '<div id="toast-region"></div>';
  calls.length = 0;
  api.recordCsvExport.mockClear();
  api.recordCsvExport.mockImplementation(async (body) => { calls.push(['audit', body]); return null; });
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { calls.push(['download', this.download]); });
  setLocale('de-DE');
});
afterEach(() => vi.restoreAllMocks());

describe('downloadCsv() mit Audit (TC-109)', () => {
  it('meldet Art, Zeilenzahl und Filter an API-113 und lädt erst danach herunter', async () => {
    const ok = await downloadCsv('lane1-ergebnisse', table, { kind: 'results', filter: { event: '100 Freistil' } });

    expect(ok).toBe(true);
    expect(calls.map(([kind]) => kind)).toEqual(['audit', 'download']);
    expect(calls[0][1]).toEqual({ kind: 'results', rowCount: 3, filter: { event: '100 Freistil' } });
    expect(calls[1][1]).toMatch(/^lane1-ergebnisse-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  it('bietet keine Datei an und zeigt einen Fehler, wenn das Audit fehlschlägt', async () => {
    api.recordCsvExport.mockImplementation(async () => { throw new Error('offline'); });

    const ok = await downloadCsv('lane1-ergebnisse', table, { kind: 'results', filter: {} });

    expect(ok).toBe(false);
    expect(calls.filter(([kind]) => kind === 'download')).toHaveLength(0);
    const toast = document.querySelector('#toast-region .toast');
    expect(toast?.textContent).toContain(t('csvExport.auditFailed'));
    expect(toast?.classList.contains('err')).toBe(true);
  });

  it('versucht ohne Verbindung gar nicht erst zu exportieren', async () => {
    online = false;
    const ok = await downloadCsv('lane1-ergebnisse', table, { kind: 'results', filter: {} });
    expect(ok).toBe(false);
    expect(api.recordCsvExport).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
});

describe('csvExportButton() (TC-109, OQ-019)', () => {
  it('ist online aktiv und offline deaktiviert, mit erklärendem Tooltip, und folgt dem Verbindungsstatus', () => {
    online = false;
    const button = csvExportButton(() => {});
    document.body.appendChild(button);
    expect(button.textContent).toBe(t('csvExport.button'));
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(t('csvExport.offlineHint'));

    online = true;
    window.dispatchEvent(new Event('online'));
    expect(button.disabled).toBe(false);
    expect(button.title).toBe(t('csvExport.buttonTitle'));

    online = false;
    window.dispatchEvent(new Event('offline'));
    expect(button.disabled).toBe(true);
  });

  it('ruft beim Klick die Export-Funktion auf', () => {
    const onExport = vi.fn();
    const button = csvExportButton(onExport);
    document.body.appendChild(button);
    button.click();
    expect(onExport).toHaveBeenCalledTimes(1);
  });

  it('hat für beide Sprachen einen Offline-Hinweis und eine Fehlermeldung', () => {
    for (const locale of ['de-DE', 'en-US']) {
      setLocale(locale);
      for (const key of ['csvExport.offlineHint', 'csvExport.auditFailed']) expect(t(key)).not.toBe(key);
    }
  });
});
