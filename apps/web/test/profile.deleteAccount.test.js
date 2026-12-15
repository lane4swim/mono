// @vitest-environment jsdom
//
// TC-136 (IU-114): der Dialog zur Kontolöschung verlangt das aktuelle
// Passwort und, bei aktiver Zwei-Faktor-Anmeldung, einen Code. Fehler
// erscheinen im Dialog (DE/EN), nicht als Toast.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../js/demoMode.js', () => ({ IS_DEMO: false }));

let currentUser = null;
const logout = vi.fn(async () => {});
vi.mock('../js/state.js', () => ({
  getCurrentUser: () => currentUser,
  applySessionUser: (u) => u,
  updateProfile: vi.fn(),
  setUserLocale: vi.fn(),
  logout: () => logout(),
  changePassword: vi.fn(),
  changeEmail: vi.fn(),
}));

const deleteMyAccount = vi.fn();
class ApiError extends Error {
  constructor(status, body) { super(body?.message || 'err'); this.status = status; this.body = body; }
}
vi.mock('../js/apiClient.js', () => ({
  deleteMyAccount: (...args) => deleteMyAccount(...args),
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
    password: root.querySelector('input[type="password"]'),
    code: root.querySelector('input.mfa-code-input'),
    confirmWord: root.querySelector('input[data-role="delete-confirm-word"]'),
    submit: [...root.querySelectorAll('button')].find((b) => b.textContent === t('profileData.deleteButtonConfirm')),
    error: root.querySelector('.form-error'),
  };
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app-shell"></div><div id="modal-root" hidden></div>';
  deleteMyAccount.mockReset();
  logout.mockClear();
  setLocale('de-DE');
  currentUser = { id: 'me', name: 'Mara', roles: ['athlete'], clubId: 'club-a', mfaEnabled: false };
});

describe('TC-136 Dialog "Konto löschen"', () => {
  it('ohne Zwei-Faktor-Anmeldung: Passwortfeld, kein Codefeld; sendet das Passwort mit', async () => {
    openDeleteAccountModal();
    const d = dialog();
    expect(d.password).not.toBeNull();
    expect(d.code).toBeNull();

    deleteMyAccount.mockResolvedValue({ purgeAfter: '2027-01-15T00:00:00.000Z' });
    d.confirmWord.value = t('profileData.deleteConfirmWord');
    d.password.value = 'mein-passwort';
    d.submit.click();
    await flush();

    expect(deleteMyAccount).toHaveBeenCalledWith({ currentPassword: 'mein-passwort' });
  });

  it('AC-IU-114-4: mit Zwei-Faktor-Anmeldung: Passwort- und Codefeld; sendet beides', async () => {
    currentUser = { ...currentUser, mfaEnabled: true };
    openDeleteAccountModal();
    const d = dialog();
    expect(d.password).not.toBeNull();
    expect(d.code).not.toBeNull();

    deleteMyAccount.mockResolvedValue({ purgeAfter: '2027-01-15T00:00:00.000Z' });
    d.confirmWord.value = t('profileData.deleteConfirmWord');
    d.password.value = 'mein-passwort';
    d.code.value = '123 456';
    d.submit.click();
    await flush();

    expect(deleteMyAccount).toHaveBeenCalledWith({ currentPassword: 'mein-passwort', code: '123456' });
  });

  it('ohne Passwort wird nichts gesendet', async () => {
    openDeleteAccountModal();
    const d = dialog();
    d.confirmWord.value = t('profileData.deleteConfirmWord');
    d.submit.click();
    await flush();
    expect(deleteMyAccount).not.toHaveBeenCalled();
  });

  it.each([
    ['de-DE', 'invalid_current_password', 401, 'profile.errorInvalidCurrentPassword'],
    ['en-US', 'invalid_current_password', 401, 'profile.errorInvalidCurrentPassword'],
    ['de-DE', 'mfa_code_required', 400, 'mfa.errorCodeRequired'],
    ['en-US', 'invalid_mfa_code', 400, 'mfa.errorInvalidCode'],
  ])('AC-IU-114-4 (%s): zeigt %s im Dialog an', async (locale, error, status, key) => {
    setLocale(locale);
    currentUser = { ...currentUser, mfaEnabled: true };
    openDeleteAccountModal();
    const d = dialog();
    deleteMyAccount.mockRejectedValue(new ApiError(status, { error }));
    d.confirmWord.value = t('profileData.deleteConfirmWord');
    d.password.value = 'mein-passwort';
    d.code.value = '123456';
    d.submit.click();
    await flush();

    expect(d.error.style.display).toBe('block');
    expect(d.error.textContent).toBe(t(key));
    expect(logout).not.toHaveBeenCalled();
  });
});
