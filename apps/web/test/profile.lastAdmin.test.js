// @vitest-environment jsdom
//
// TC-137 (IU-102): der Dialog zur Kontolöschung prüft für Admins vorab die
// Mitgliederliste. Ist die Person die letzte aktive Admin-Person ihres
// Vereins, erscheint statt des Passwortschritts ein Hinweis — mit der
// Kontaktadresse des Betreibers oder einem allgemeinen Text.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../js/demoMode.js', () => ({ IS_DEMO: false }));

let currentUser = null;
vi.mock('../js/state.js', () => ({
  getCurrentUser: () => currentUser,
  applySessionUser: (u) => u,
  updateProfile: vi.fn(),
  setUserLocale: vi.fn(),
  logout: vi.fn(async () => {}),
  changePassword: vi.fn(),
  changeEmail: vi.fn(),
}));

const deleteMyAccount = vi.fn();
const listClubMembers = vi.fn();
class ApiError extends Error {
  constructor(status, body) { super(body?.message || 'err'); this.status = status; this.body = body; }
}
vi.mock('../js/apiClient.js', () => ({
  deleteMyAccount: (...args) => deleteMyAccount(...args),
  listClubMembers: (...args) => listClubMembers(...args),
  ApiError,
  NetworkError: class extends Error {},
  describeError: (err) => String(err?.message || err),
}));

const { openDeleteAccountModal } = await import('../js/modules/profile.js');
const { t, setLocale } = await import('../js/i18n.js');

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

function dialog() {
  const root = document.getElementById('modal-root');
  return {
    root,
    hint: root.querySelector('[data-role="last-admin-hint"]'),
    password: root.querySelector('input[type="password"]'),
    submit: [...root.querySelectorAll('button')].find((b) => b.textContent === t('profileData.deleteButtonConfirm')),
  };
}

const me = { id: 'me', name: 'Ada', roles: ['admin'], clubId: 'club-a', mfaEnabled: false, operatorContactEmail: 'betrieb@example.org' };

beforeEach(() => {
  document.body.innerHTML = '<div id="app-shell"></div><div id="modal-root" hidden></div>';
  deleteMyAccount.mockReset();
  listClubMembers.mockReset();
  setLocale('de-DE');
  currentUser = { ...me };
});

describe('TC-137 Dialog "Konto löschen" für die letzte Admin-Person', () => {
  it('zeigt statt des Passwortschritts den Hinweis mit der Kontaktadresse', async () => {
    listClubMembers.mockResolvedValue({ users: [{ id: 'me', roles: ['admin'] }, { id: 'u2', roles: ['trainer'] }] });
    openDeleteAccountModal();
    await flush();
    const d = dialog();
    expect(d.hint).not.toBeNull();
    expect(d.hint.textContent).toBe(t('profileData.deleteLastAdminHint', { email: 'betrieb@example.org' }));
    expect(d.hint.textContent).toContain('betrieb@example.org');
    expect(d.password).toBeNull();
    expect(d.submit).toBeUndefined();
  });

  it('zeigt einen allgemeinen Text, wenn keine Kontaktadresse konfiguriert ist (DE und EN)', async () => {
    currentUser = { ...me, operatorContactEmail: null };
    listClubMembers.mockResolvedValue({ users: [{ id: 'me', roles: ['admin'] }] });
    for (const locale of ['de-DE', 'en-US']) {
      document.getElementById('modal-root').innerHTML = '';
      setLocale(locale);
      openDeleteAccountModal();
      await flush();
      const d = dialog();
      expect(d.hint.textContent).toBe(t('profileData.deleteLastAdminHintGeneric'));
      expect(d.password).toBeNull();
    }
    expect(t('profileData.deleteLastAdminHintGeneric')).not.toBe('profileData.deleteLastAdminHintGeneric');
  });

  it('zeigt den Passwortschritt, wenn eine weitere Admin-Person bleibt', async () => {
    listClubMembers.mockResolvedValue({ users: [{ id: 'me', roles: ['admin'] }, { id: 'u2', roles: ['trainer', 'admin'] }] });
    openDeleteAccountModal();
    await flush();
    const d = dialog();
    expect(d.hint).toBeNull();
    expect(d.password).not.toBeNull();
  });

  it('fragt für Nicht-Admins keine Mitgliederliste ab', async () => {
    currentUser = { ...me, roles: ['trainer'] };
    openDeleteAccountModal();
    await flush();
    expect(listClubMembers).not.toHaveBeenCalled();
    expect(dialog().password).not.toBeNull();
  });

  it('zeigt den Passwortschritt, wenn die Mitgliederliste nicht geladen werden kann; der Server entscheidet', async () => {
    listClubMembers.mockRejectedValue(new Error('offline'));
    openDeleteAccountModal();
    await flush();
    expect(dialog().password).not.toBeNull();
  });

  it('zeigt den Hinweis, wenn der Server mit 409 last_admin antwortet', async () => {
    listClubMembers.mockResolvedValue({ users: [{ id: 'me', roles: ['admin'] }, { id: 'u2', roles: ['admin'] }] });
    deleteMyAccount.mockRejectedValue(new ApiError(409, { error: 'last_admin', operatorContactEmail: 'ops@example.org' }));
    openDeleteAccountModal();
    await flush();
    const d = dialog();
    d.root.querySelector('input[data-role="delete-confirm-word"]').value = t('profileData.deleteConfirmWord');
    d.password.value = 'ein-sicheres-passwort';
    d.submit.click();
    await flush();
    const after = dialog();
    expect(after.hint.textContent).toBe(t('profileData.deleteLastAdminHint', { email: 'ops@example.org' }));
    expect(after.password).toBeNull();
  });
});
