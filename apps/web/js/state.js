// Sitzungsverwaltung. Die Nutzer-Identität kommt vom Backend
// (Login/Refresh/`/api/me`); der lokale `users`-Store ist reiner
// Offline-Cache für fachliche Daten (siehe syncClient.js), nicht die Quelle
// für "wer bin ich".
//
// Die DSGVO-Einwilligung wird im Login-/Registrierungsformular abgefragt
// (modules/authScreens.js); login()/acceptInvitation() reichen sie 1:1 an
// das Backend weiter, das sie erzwingt (consent-Pflichtfeld in
// packages/shared-types/src/auth.ts).
import * as api from './apiClient.js';
import { setLocale, detectInitialLocale } from './i18n.js';
import { IS_DEMO } from './demoMode.js';
import { wipeAll, setClubIdProvider, get, put, clearStore, countAll, CLUB_SCOPED_STORES } from './db.js';
import { resetCursor, setResultScopeProvider } from './syncClient.js';

// Muss inhaltlich mit CURRENT_CONSENT_VERSION im Backend
// (packages/shared-types/src/auth.ts) übereinstimmen — nur zur Anzeige
// auf dem Login-/Registrierungsformular (die eigentliche Durchsetzung
// erfolgt serverseitig).
export const CURRENT_CONSENT_VERSION = '2026-07-15';

let current = null;
// Grund, aus dem restoreSession() keine Sitzung wiederherstellen konnte
// (siehe takeSessionEndReason()).
let sessionEndReason = null;
const listeners = [];

export function onUserChange(fn) { listeners.push(fn); }
function emit() { for (const fn of listeners) fn(current); }

// Versucht, eine bestehende Sitzung wiederherzustellen (z. B. nach einem
// Seiten-Reload) — über das in localStorage gespeicherte Refresh Token.
// Liefert den Nutzer zurück, wenn erfolgreich, sonst null (dann zeigt
// app.js den Login-Bildschirm).
export async function restoreSession() {
  if (!api.getStoredRefreshToken()) return null;
  try {
    const result = await api.refreshTokens();
    // Auch hier, nicht nur bei login(): dasselbe Gerät kann ein Refresh Token einer ANDEREN Person
    // tragen als die zuletzt lokal gespeicherten Daten (z. B. wenn zwei
    // Personen sich abwechselnd anmelden und eine davon den Tab nur
    // geschlossen, nicht abgemeldet hat).
    await ensureLocalStoreBelongsTo(result.user.id);
    await applyEnabledModules(result.enabledModules);
    current = { ...result.user, enabledModules: result.enabledModules, clubName: result.clubName, clubNationalID: result.clubNationalID, clubNationalIDType: result.clubNationalIDType };
    setLocale(current?.locale || detectInitialLocale());
    return current;
  } catch (err) {
    // Ein Ratenlimit-Treffer (429) auf /auth/refresh bedeutet nicht, dass
    // die Sitzung ungültig ist — nur, dass DIESER Wiederherstellungsversuch gerade
    // nicht möglich war (z. B. beim gleichzeitigen Neustart mehrerer
    // Geräte hinter derselben NAT nach einem Netzwerkausfall). Die
    // gespeicherten Tokens bleiben in diesem Fall erhalten, damit ein
    // späterer restoreSession()-Aufruf (erneutes Laden der Seite) die
    // Sitzung noch wiederherstellen kann — nur ein echter Auth-Fehler
    // (Refresh Token ungültig/abgelaufen/widerrufen) räumt sie ab.
    if (!(err instanceof api.ApiError && err.status === 429)) {
      api.clearTokens();
    }
    // Die Sitzung endete, weil TOTP inzwischen Pflicht ist (Issue #97) —
    // der Anmeldebildschirm sagt das dazu.
    sessionEndReason = err?.body?.error === 'mfa_setup_required' ? 'mfaSetupRequired' : null;
    current = null;
    return null;
  }
}

export function getCurrentUser() { return current; }

// Einmal abrufbar, für einen Hinweis auf dem Anmeldebildschirm.
export function takeSessionEndReason() {
  const reason = sessionEndReason;
  sessionEndReason = null;
  return reason;
}

// db.js kennt state.js bewusst nicht (siehe dortiger Kommentar zum
// Import-Zyklus) — put() dort braucht für neu angelegte, vereins-
// gescopte Datensätze trotzdem die clubId der aktuell eingeloggten
// Person. Diese Registrierung liefert sie ihm, ohne dass db.js selbst
// von state.js abhängen muss.
setClubIdProvider(() => getCurrentUser()?.clubId);
// Einmalige Bereinigung fremder Ergebnisse auf Athlet:innen-Geräten (siehe
// syncClient.js: pruneForeignResultsOnce()).
setResultScopeProvider(() => (getCurrentUser() && isAthleteScoped() ? { athleteId: getCurrentUser().athleteId ?? null } : null));
// Fällt bei fehlender Sitzung auf ein leeres Array zurück, NICHT auf eine
// konkrete Rolle: ein Default-Wert soll im Zweifel zusperren, nicht öffnen.
// `visibleModules([])` zeigt weiterhin alle Kern-Module OHNE
// Rollenbeschränkung (siehe router.js), nur die rollenbeschränkten bleiben
// ausgeblendet.
//
// Ein Konto kann mehrere Rollen gleichzeitig haben
// (docs/Plans/kampfrichter-modul-plan.md, Abschnitt 1).
export function getRoles() { return current?.roles ?? []; }
export function hasRole(role) { return getRoles().includes(role); }
export function isLoggedIn() { return !!current; }
// Fällt ohne Sitzung auf ein leeres Array zurück (zusperren statt öffnen,
// siehe getRoles()-Kommentar oben) — router.js: visibleModules() blendet
// dadurch alle Fach-Module aus, bis eine Sitzung mit enabledModules
// geladen ist.
export function getEnabledModules() { return current?.enabledModules ?? []; }

// Paket-Key -> IndexedDB-Store-Namen, deren lokal bereits synchronisierte Daten beim Abbestellen des
// Pakets entfernt werden müssen (siehe applyEnabledModules() unten). MUSS
// inhaltlich mit packages/shared-types/src/modules.ts:
// MODULE_PACKAGES[*].stores übereinstimmen — wie ROUTE_TO_PACKAGE in
// router.js kann apps/web dieses Backend-Paket nicht importieren (siehe
// dortiger Kommentar: kein Build-Schritt, direktes Laden als
// Browser-ES-Module).
const MODULE_STORES = {
  athletes: ['athletes', 'groups'],
  competitions: ['competitions', 'entries'],
  times: [],
  plans: ['plans'],
  templates: ['templates'],
  catalog: ['exercises'],
  sectionTemplates: ['sectionTemplates'],
  sessions: ['sessions'],
  actionitems: ['actionItems'],
  stats: [],
};

const ENABLED_MODULES_META_KEY = 'enabledModules';

// 'meta'-Schlüssel für die User-ID, zu der der aktuelle Inhalt der lokalen
// IndexedDB gehört: die Ablage ist an GENAU EINE Identität gebunden und wird
// bei einem Wechsel geleert.
//
// logout() räumt zwar per wipeAll() auf, aber eine Sitzung endet auch, ohne
// dass logout() je läuft — ein abgelaufenes/widerrufenes Refresh Token in
// restoreSession(), oder schlicht ein geschlossenes und später von jemand
// anderem geöffnetes Gerät. Der gesynchte Vereinsbestand bliebe dann liegen,
// und da alle Module ihre Daten ungefiltert über getAll(<store>) lesen (siehe
// db.js), bekäme ihn die nächste angemeldete Person vollständig zu sehen.
// Das betrifft nicht nur geteilte Geräte über Vereinsgrenzen hinweg, sondern
// vor allem die Rollengrenze: meldet sich auf dem Tablet einer Trainerin eine
// Athlet:in an, sähe sie genau die Felder, die der Server für ihre Rolle
// redigiert (sync.athleteScope.ts) — die serverseitige Redaktion wäre lokal
// ausgehebelt.
//
// Deshalb an der User-ID festgemacht, nicht an der clubId: der Rollenwechsel
// innerhalb eines Vereins ist der praktisch näherliegende Fall.
const LOCAL_STORE_OWNER_META_KEY = 'localStoreOwner';

// Liegen überhaupt fachliche (vereinsgebundene) Daten lokal? Wird nur für
// den Sonderfall "kein Eigentümer vermerkt" unten gebraucht.
async function hasLocalClubScopedData() {
  // Ineffizienz-Korrektur: die zehn count()-Abfragen liefen zuvor streng
  // NACHEINANDER, jede mit einer eigenen IndexedDB-Transaktion. Sie sind
  // voneinander unabhängig, laufen also parallel — und im Normalfall
  // (frisches Gerät, alle Stores leer) wurden ohnehin alle zehn gebraucht,
  // der frühe Abbruch sparte dort nichts. countAll() liest keine
  // Datensätze, nur deren Anzahl (siehe db.js), der Aufruf ist also auch
  // bei vollem Bestand billig.
  const counts = await Promise.all([...CLUB_SCOPED_STORES].map(countAll));
  return counts.some((count) => count > 0);
}

// Stellt sicher, dass die lokale Ablage zur übergebenen Person gehört —
// andernfalls wird sie vollständig geleert. Muss VOR
// applyEnabledModules() laufen (das schreibt selbst in 'meta', was
// wipeAll() sonst gleich wieder verwerfen würde) und wird deshalb von
// allen vier Stellen aufgerufen, an denen eine Identität NEU gesetzt
// wird: restoreSession(), login(), acceptInvitation() und
// resetPassword(). changePassword()/changeEmail() unten brauchen es
// bewusst NICHT — dort ist die Person bereits angemeldet, die Identität
// (user.id) ändert sich nicht, nur ihre Zugangsdaten.
//
// Kein vermerkter Eigentümer bedeutet "Herkunft unbekannt" — das trifft
// sowohl ein fabrikneues Gerät (nichts zu verlieren) als auch eine
// Installation aus der Zeit VOR dieser Korrektur (deren Bestand genau der
// oben beschriebene, ungeklärte Altbestand ist). Deshalb wird auch dann
// geleert, aber nur, wenn tatsächlich fachliche Daten vorliegen — der
// Normalfall (frisches Gerät, leere Ablage) verliert dadurch nichts.
//
// Der Preis ist in beiden Fällen derselbe wie bei logout(): noch nicht
// hochgeladene Offline-Änderungen der VORHERIGEN Person gehen verloren.
// Das ist bewusst so gewählt — die Alternative wäre, fremde
// personenbezogene Daten sichtbar zu lassen, und die Sync-Warteschlange
// der vorherigen Person ist ohnehin nur mit deren Zugangsdaten
// hochladbar (der Server weist jedes Event mit fremder clubId zurück,
// siehe sync.service.ts: requireOwnClub).
async function ensureLocalStoreBelongsTo(userId) {
  const stored = await get('meta', LOCAL_STORE_OWNER_META_KEY);
  const owner = stored?.userId ?? null;
  if (owner === userId) return;

  // wipeAll() leert ALLE Stores, 'meta' eingeschlossen (siehe STORES in
  // db.js) — der Sync-Cursor verschwindet damit automatisch mit, ein
  // zusätzlicher resetCursor() wäre wirkungslose Doppelung. Der nächste
  // pull() startet dadurch ohne Cursor, zieht also den vollständigen
  // Bestand des NEUEN Vereins — genau das Gewünschte.
  if (owner !== null || (await hasLocalClubScopedData())) {
    await wipeAll();
  }
  await put('meta', { id: LOCAL_STORE_OWNER_META_KEY, userId });
}

// Räumt die Stores abbestellter Modul-Pakete ab und setzt den Sync-Cursor
// zurück (Begründung in syncClient.js: resetCursor()). Ohne bekannten
// Vorstand (erste Sitzung nach einem wipeAll()) gibt es nichts zu tun.
//
// Der letzte bekannte Stand liegt in IndexedDB, nicht nur im Speicher: ein
// Reload nach einer Abbestellung durchläuft `current = null -> neu gesetzt`
// und ein speicherbasierter Vergleich hielte das immer für die erste Sitzung,
// obwohl der Altbestand des Pakets noch auf dem Gerät liegt.
async function applyEnabledModules(nextModules) {
  const modules = nextModules ?? [];
  const stored = await get('meta', ENABLED_MODULES_META_KEY);
  const previousModules = stored?.modules ?? null;
  await put('meta', { id: ENABLED_MODULES_META_KEY, modules });
  if (!previousModules) return;

  const removed = previousModules.filter((key) => !modules.includes(key));
  if (removed.length === 0) return;

  for (const key of removed) {
    for (const store of MODULE_STORES[key] ?? []) {
      await clearStore(store);
    }
  }
  await resetCursor();
}

// Macht eine frisch angemeldete Person zur aktuellen Sitzung.
async function startSession(user) {
  // Räumt die lokale Ablage auf, falls sie noch einer anderen Person gehört.
  await ensureLocalStoreBelongsTo(user.id);
  await applyEnabledModules(user.enabledModules);
  current = user;
  setLocale(user.locale || detectInitialLocale());
  emit();
  return user;
}

// Liefert die angemeldete Person — oder, bei aktiver Zwei-Faktor-Anmeldung
// (Issue #97), { mfaRequired, mfaToken }; dann schließt completeMfaLogin()
// die Anmeldung ab.
export async function login(email, password, consent) {
  // Zugestimmt wird derselben Konstante, die authScreens.js im
  // Einwilligungstext anzeigt. Der Server lässt nur seine eigene Fassung
  // durch: driften beide auseinander, scheitert der Login sichtbar, statt
  // den Nachweis still falsch zu protokollieren.
  const result = await api.login({ email, password, consent, consentVersion: CURRENT_CONSENT_VERSION });
  if (result.mfaRequired || result.mfaSetupRequired) return result;
  return startSession(result);
}

// Zweiter Anmeldeschritt: `secondFactor` ist { code } oder { recoveryCode }.
export async function completeMfaLogin(mfaToken, secondFactor) {
  return startSession(await api.loginMfa({ mfaToken, ...secondFactor }));
}

// Erzwungene Einrichtung (TOTP Pflicht, aber nicht eingerichtet): nach dem
// ersten gültigen Code liefert der Server Sitzung und
// Wiederherstellungscodes. Die Sitzung beginnt erst mit finish() — so bleibt
// der Bildschirm mit den Codes stehen, bis die Person sie gesichert hat.
export async function confirmForcedMfaSetup(setupToken, code) {
  const { recoveryCodes, user } = await api.confirmForcedMfaSetup(setupToken, code);
  return { recoveryCodes, finish: () => startSession(user) };
}

export async function acceptInvitation(token, name, password, consent) {
  const user = await api.acceptInvitation({ token, name, password, consent });
  // Räumt die lokale Ablage auf, falls sie noch einer anderen Person gehört.
  await ensureLocalStoreBelongsTo(user.id);
  await applyEnabledModules(user.enabledModules);
  current = user;
  setLocale(user.locale || detectInitialLocale());
  emit();
  return user;
}

// "Passwort vergessen" — meldet die Person bei Erfolg direkt an, analog zu login()/acceptInvitation() oben
// (der Server liefert bereits ein volles Token-Paar, siehe
// apiClient.js: resetPassword()).
// Mit aktiver Zwei-Faktor-Anmeldung meldet der Reset nicht direkt an, sondern
// liefert wie login() { mfaRequired, mfaToken }.
export async function resetPassword(token, newPassword, secondFactor = {}) {
  const result = await api.resetPassword({ token, newPassword, ...secondFactor });
  if (result.mfaRequired || result.mfaSetupRequired) return result;
  return startSession(result);
}

// Nach Einrichten oder Abschalten der Zwei-Faktor-Anmeldung: der Server hat
// alle anderen Sitzungen beendet und für diese ein frisches Token-Paar
// geliefert (apiClient.js hat es bereits übernommen); hier nur die Person
// aktualisieren (mfaEnabled), mit emit() für die abhängige Anzeige.
export function applySessionUser(user) {
  if (!current) return null;
  current = user;
  emit();
  return current;
}

// demo.html: übernimmt eines der beiden festen Konten aus demoMode.js als
// "aktuellen Nutzer" — ohne Backend-Aufruf, analog zu login()/
// acceptInvitation() oben, nur ohne den Netzwerk-Umweg. Kopiert das
// Fixture-Objekt (statt es direkt zu referenzieren), damit spätere lokale
// Änderungen (z. B. über "Mein Profil", siehe updateProfile() unten) nicht
// die gemeinsam genutzte DEMO_USERS-Konstante selbst verändern — sonst
// würde ein bearbeiteter Name/E-Mail beim nächsten Umschalten auf dasselbe
// Konto "kleben bleiben", obwohl ein Seiten-Reload die Demo eigentlich neu
// starten soll.
export function loginDemo(user) {
  if (!IS_DEMO) throw new Error('loginDemo() ist nur im Demo-Modus verfügbar.');
  current = { ...user };
  setLocale(current.locale || detectInitialLocale());
  emit();
  return current;
}

// Widerruft die Sitzung beim Backend und räumt danach ALLE lokal
// zwischengespeicherten Daten auf (IndexedDB) — nicht nur die Tokens.
// Ohne wipeAll() blieben zuvor synchronisierte fachliche Daten (Athleten,
// Notizen, Sessions ...) nach dem Logout unverändert in der Browser-DB
// liegen und wären auf einem geteilten Gerät ohne erneuten Login über
// DevTools auslesbar.
//
// Die lokale Bereinigung (Tokens, IndexedDB, Sitzung) läuft im finally,
// also AUCH dann, wenn der serverseitige Widerruf (logoutRemote())
// fehlschlägt — z. B. offline oder bei einem Serverfehler. Andernfalls
// hinterließe genau dieser Fall den vollständigen Vereinsbestand auf dem
// Gerät, obwohl die Person sich abmelden wollte. Der Fehler wird danach
// weitergereicht (finally verschluckt ihn nicht), damit die Oberfläche
// einen fehlgeschlagenen Server-Widerruf melden kann.
export async function logout() {
  if (IS_DEMO) { current = null; emit(); return; }
  try {
    await api.logoutRemote();
  } finally {
    api.clearTokens();
    await wipeAll();
    current = null;
    emit();
  }
}

// Ändert und speichert die bevorzugte Anzeigesprache der/des AKTUELL
// eingeloggten Person. Ruft bewusst NICHT emit() (onUserChange) auf,
// sondern nur setLocale() (onLocaleChange) — sonst würde doppelt neu
// gerendert (siehe app.js' onLocaleChange-Handler, der bereits alles
// aktualisiert, was von der aktiven Person abhängt).
export async function setUserLocale(locale) {
  if (!current) { setLocale(locale); return null; }
  if (IS_DEMO) { current = { ...current, locale }; setLocale(locale); return current; }
  const updated = await api.updateMe({ locale });
  await applyEnabledModules(updated.enabledModules);
  current = updated;
  setLocale(locale);
  return current;
}

// Aktualisiert die eigenen persönlichen Daten der/des AKTUELL eingeloggten
// Person (z. B. Name) — genutzt vom "Mein Profil"-Modul. `email` ist
// bewusst NICHT Teil dieses Patches, sondern verlangt das aktuelle Passwort
// (siehe changeEmail() unten). Im Demo-Modus gibt es kein
// Backend, gegen das gespeichert werden könnte — die Änderung wird daher
// nur auf die Im-Speicher-Demo-Person angewendet (siehe loginDemo() oben
// zur Begründung, warum das eine Kopie ist).
export async function updateProfile(patch) {
  if (!current) return null;
  if (IS_DEMO) { current = { ...current, ...patch }; emit(); return current; }
  const updated = await api.updateMe(patch);
  await applyEnabledModules(updated.enabledModules);
  current = updated;
  emit();
  return current;
}

// Aktualisiert NUR den lokalen Session-Cache (current) nach einem
// erfolgreichen api.updateClubIdentity()-Aufruf (siehe modules/
// userManagement.js) — die eigentliche Persistierung ist zu diesem
// Zeitpunkt bereits über PATCH /api/clubs/:id/identity erfolgt, hier geht
// es nur darum, dass ein sofort danach gestarteter Ergebnisimport
// (modules/resultsImportUI.js: matchOwnClub()) die neue Vereinskennung
// ohne Neuanmeldung sieht.
export function setClubIdentity(nationalID, nationalIDType) {
  if (!current) return null;
  current = { ...current, clubNationalID: nationalID, clubNationalIDType: nationalIDType };
  emit();
  return current;
}

// Passwortwechsel für die AKTUELL eingeloggte Person — genutzt vom "Mein Profil"-Modul. Anders als
// updateProfile() oben KEIN emit(): kein angezeigtes Feld ändert sich
// (Name/E-Mail/Rolle bleiben gleich, nur der Passwort-Hash), ein erneutes
// Rendern der abhängigen UI wäre unnötig — analog zur Begründung bei
// setUserLocale() oben.
export async function changePassword(currentPassword, newPassword) {
  if (!current) return null;
  const updated = await api.changePassword({ currentPassword, newPassword });
  await applyEnabledModules(updated.enabledModules);
  current = updated;
  return current;
}

// E-Mail-Wechsel für die AKTUELL eingeloggte Person — genutzt vom "Mein Profil"-Modul. Anders als
// changePassword() MIT emit(): die E-Mail-Adresse ist (anders als der
// Passwort-Hash) ein tatsächlich angezeigtes Feld (Kontodaten-Karte in
// profile.js) — emit() löst über onUserChange() (siehe app.js) das
// automatische Neu-Rendern der aktuellen Ansicht aus, das den neuen Wert
// dort zeigt, analog zu updateProfile() oben.
export async function changeEmail(currentPassword, newEmail) {
  if (!current) return null;
  const updated = await api.changeEmail({ currentPassword, newEmail });
  await applyEnabledModules(updated.enabledModules);
  current = updated;
  emit();
  return current;
}

export function isTrainerOrAdmin() {
  return getRoles().some((r) => ['trainer', 'admin', 'superadmin'].includes(r));
}
export function isAdmin() { return hasRole('admin'); }
export function isSuperAdmin() { return hasRole('superadmin'); }
export function isAdminOrSuperAdmin() { return getRoles().some((r) => ['admin', 'superadmin'].includes(r)); }

// Analog zu isAthleteScoped() im Backend (sync.permissions.ts): die
// eigene, schreibgeschützte "nur meine Daten"-Ansicht (sessions.js,
// dashboard.js, actionItems.js) gilt nur, wenn die Person die Rolle
// "athlete" hat UND KEINE Staff-Rolle ("trainer"/"admin") — sonst würde
// z. B. ein Konto mit roles: ['trainer','athlete'] fälschlich auf die
// eingeschränkte Athlet:innen-Ansicht verwiesen, obwohl die Trainer-Rolle
// vollen Zugriff verleiht (docs/Plans/kampfrichter-modul-plan.md, Abschnitt 1.5).
export function isAthleteScoped() {
  return hasRole('athlete') && !isTrainerOrAdmin();
}

// Phase 2, Abschnitt 4.2 (docs/Plans/phase2-plan.md): "parent" hat KEINEN
// generellen Sync-Zugriff (sync.route.ts lehnt die Rolle strukturell ab) —
// ein Konto mit dieser Rolle bekommt daher weder die reguläre Navigation
// noch den Hintergrund-Sync (siehe app.js: startAuthenticatedApp()),
// sondern ausschließlich die eigene, per REST geladene Übersicht
// (modules/parentView.js). Analog zu isAthleteScoped() oben: gilt nur,
// solange keine andere, sync-fähige Rolle vorliegt — wer zusätzlich
// trainer/admin/athlete ist, nutzt die reguläre Ansicht (siehe
// docs/Plans/phase2-plan.md, Abschnitt 3.3).
export function isParentOnly() {
  return hasRole('parent') && !isTrainerOrAdmin() && !hasRole('athlete');
}
