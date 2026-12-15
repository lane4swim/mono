// Einmalige Hinweise je Person und Gerät (FR-035 AC4). Ein Hinweis gilt als
// gesehen, sobald er geschlossen oder sein Link geöffnet wurde; gespeichert
// wird die gesehene Fassung in localStorage unter einem Schlüssel mit der
// Konto-ID, damit sich mehrere Personen auf einem Gerät nicht gegenseitig
// beeinflussen. Ändert sich die Fassung, erscheint der Hinweis erneut.
import { el } from './dom.js';
import { t } from './i18n.js';

// Fassung der Datenschutzinformationen auf der Seite „Rechtliches &
// Datenschutz“. Bei jeder inhaltlichen Änderung um eins erhöhen; das löst den
// einmaligen Hinweis aus. Unabhängig von der Fassung der Einwilligung
// (consent): eine Änderung hier verlangt keine erneute Zustimmung.
// Fassung 2: Absatz zu Datenexporten und Satz zu Sicherungskopien.
export const PRIVACY_NOTICE_VERSION = 2;

function storageKey(noticeId, userId) {
  return `lane1.notice.${noticeId}.${userId}`;
}

export function hasSeenNotice(noticeId, version, userId) {
  try {
    return globalThis.localStorage?.getItem(storageKey(noticeId, userId)) === String(version);
  } catch {
    // Ohne nutzbaren Speicher (z. B. gesperrt im privaten Modus) lieber
    // nichts zeigen, als den Hinweis bei jedem Start zu wiederholen.
    return true;
  }
}

export function markNoticeSeen(noticeId, version, userId) {
  try {
    globalThis.localStorage?.setItem(storageKey(noticeId, userId), String(version));
  } catch {
    // Siehe hasSeenNotice().
  }
}

// Zeigt den Hinweis `noticeId` als Banner, falls die Person die Fassung
// `version` auf diesem Gerät noch nicht gesehen hat. Liefert das Banner oder
// null. Höchstens ein Banner je Hinweis gleichzeitig.
export function showNoticeOnce({ noticeId, version, userId, message, linkLabel, href }) {
  if (!userId || hasSeenNotice(noticeId, version, userId)) return null;
  if (document.querySelector(`[data-notice="${noticeId}"]`)) return null;
  const done = () => {
    markNoticeSeen(noticeId, version, userId);
    banner.remove();
  };
  const banner = el('div', { class: 'notice-banner', role: 'status', 'data-notice': noticeId }, [
    el('span', {}, [message, ' ', el('a', { href, onclick: done }, linkLabel)]),
    el('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: done }, t('privacyNotice.dismiss')),
  ]);
  document.body.appendChild(banner);
  return banner;
}

// Hinweis „Die Datenschutzinformationen wurden aktualisiert“ mit Link auf
// „Rechtliches & Datenschutz“ (Route #/info).
export function showPrivacyNoticeOnce(user) {
  return showNoticeOnce({
    noticeId: 'privacy',
    version: PRIVACY_NOTICE_VERSION,
    userId: user?.id,
    message: t('privacyNotice.updated'),
    linkLabel: t('privacyNotice.open'),
    href: '#/info',
  });
}
