// von app.js UND app-demo.js gemeinsam genutzte Navigations-/
// Render-Bausteine (Code-Review, Befund R1).
//
// Beide Dateien bootstrappen dieselbe App-Shell (Sidebar, mobile
// Bottom-Nav, Routing) über denselben Satz an DOM-ids — #nav-list,
// #bottomnav, #language-select, #view sind in index.html UND demo.html
// identisch benannt — und unterschieden sich vor dieser Extraktion nur in
// ihren TATSÄCHLICHEN Unterschieden (Sitzungswiederherstellung +
// Hintergrund-Sync bei app.js, Demo-Konten-Umschalter bei app-demo.js),
// enthielten aber davor ~130 Zeilen (teils byte-identisches) Duplikat für
// alles andere. Diese Datei bündelt genau den geteilten Teil; app.js und
// app-demo.js rufen sie auf und behalten nur ihre eigene Logik.
import { pendingSyncCount } from './db.js';
import { getRoles, getCurrentUser, getEnabledModules } from './state.js';
import { visibleModules, isModuleVisible, navigate, getModule, currentRoute } from './router.js';
import { el, clear, beginRender, icon } from './dom.js';
import { toast } from './ui.js';
import { openModal } from './modal.js';
import { t, getLocale, getAvailableLocales } from './i18n.js';
import { releaseWakeLock } from './wakeLock.js';
import { exitLiveLayout } from './liveLayout.js';
import {
  availableViews, getCurrentView, setCurrentView, isRouteInView, viewForRoute, defaultRouteOf,
  setViewStorageScope, getStoredViewId, getSkipViewPicker, setSkipViewPicker, resolveStartupView, COMMON_MODULE_IDS,
} from './views.js';
import { showViewPicker, viewCardGrid, alwaysStartCheckbox } from './viewPicker.js';

const GROUP_ICON_TRAINING = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 7c1.4 1.3 2.8 1.3 4.2 0s2.8-1.3 4.2 0 2.8 1.3 4.2 0 2.8-1.3 4.2 0"/><path d="M2 12.5c1.4 1.3 2.8 1.3 4.2 0s2.8-1.3 4.2 0 2.8 1.3 4.2 0 2.8-1.3 4.2 0"/><path d="M2 18c1.4 1.3 2.8 1.3 4.2 0s2.8-1.3 4.2 0 2.8 1.3 4.2 0 2.8-1.3 4.2 0"/></svg>';
const GROUP_ICON_VORLAGEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3h12v18l-6-4-6 4V3z"/></svg>';
const GROUP_ICON_PERFORMANCE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3h10v5a5 5 0 01-10 0V3z"/><path d="M7 5H4a3 3 0 003 5.5"/><path d="M17 5h3a3 3 0 01-3 5.5"/><path d="M12 13v4"/><path d="M8 21h8"/><path d="M9 21l.7-4h4.6l.7 4"/></svg>';
const GROUP_ICON_TEAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="7.5" r="2.3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M15 14.3c2.5.5 4.3 2.7 4.3 5.7"/></svg>';
const GROUP_ICON_ADMIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><line x1="4" y1="6" x2="20" y2="6"/><circle cx="9" cy="6" r="2"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="7" cy="18" r="2"/></svg>';

// Navigation grouping: with 14 modules a flat list got unwieldy, so the
// sidebar/bottom nav are organized into a fixed set of groups instead of
// following raw module-registration order. Groups without a `labelKey`
// (dashboard, profile) render as plain top-level items with no header.
export const NAV_GROUPS = [
  { id: 'dashboard', moduleIds: ['dashboard', 'calendar', 'parent'] },
  { id: 'training', labelKey: 'nav.groups.training', icon: GROUP_ICON_TRAINING, moduleIds: ['plans', 'sessions', 'attendance', 'actionitems'] },
  { id: 'vorlagen', labelKey: 'nav.groups.vorlagen', icon: GROUP_ICON_VORLAGEN, moduleIds: ['templates', 'catalog', 'sectionTemplates'] },
  { id: 'performance', labelKey: 'nav.groups.performance', icon: GROUP_ICON_PERFORMANCE, moduleIds: ['times', 'competitions', 'stats'] },
  { id: 'team', labelKey: 'nav.groups.team', icon: GROUP_ICON_TEAM, moduleIds: ['athletes', 'announcements', 'qualifications', 'kampfrichter'] },
  { id: 'admin', labelKey: 'nav.groups.admin', icon: GROUP_ICON_ADMIN, moduleIds: ['usermgmt', 'auditlog', 'syncqueue', 'info'] },
  { id: 'profile', moduleIds: ['profile'] },
];

// The mobile bottom bar only has room for a handful of icons: these groups
// get one direct entry each (their first visible module, but shown under
// the group's own icon/label — see bottomNavItem()); anything beyond that
// first module — and the whole admin group — sits behind "Mehr".
export const MOBILE_DIRECT_GROUPS = ['dashboard', 'training', 'vorlagen', 'performance', 'team', 'profile'];
export const MORE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>';

// Innerhalb einer Ansicht (views.js) passen meist alle Fachmodule direkt
// in die mobile Bottom-Nav; nur was darüber hinausgeht, landet in "Mehr".
const MAX_DIRECT_VIEW_ITEMS = 4;
const SWITCH_VIEW_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/></svg>';
const CARET_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>';

function currentAvailableViews() {
  return availableViews(getRoles(), getEnabledModules());
}

// Hält die aktuelle Ansicht konsistent mit dem, was die Person (noch)
// sehen darf — z. B. nachdem der Verein ein Modul-Paket abbestellt hat
// oder sich die Rollen geändert haben: eine nicht mehr verfügbare Ansicht
// fällt auf die erste verfügbare zurück (bzw. auf "keine", dann ohne Filter).
function ensureValidView(available) {
  const view = getCurrentView();
  if (view && !available.some((v) => v.id === view.id)) setCurrentView(available[0]?.id ?? null);
  return getCurrentView();
}

export function buildNav() {
  const navList = document.getElementById('nav-list');
  const bottomNav = document.getElementById('bottomnav');
  if (!navList || !bottomNav) return;
  const roles = getRoles();
  const available = currentAvailableViews();
  const view = ensureValidView(available);
  const byId = new Map(visibleModules(roles, getEnabledModules())
    .filter(m => isRouteInView(m.id, view))
    .map(m => [m.id, m]));
  clear(navList);
  clear(bottomNav);

  const groups = NAV_GROUPS
    .map(g => ({ ...g, mods: g.moduleIds.map(id => byId.get(id)).filter(Boolean) }))
    .filter(g => g.mods.length > 0);

  // Desktop sidebar: every visible module, grouped under a header.
  groups.forEach(g => {
    if (g.labelKey) navList.appendChild(el('li', { class: 'nav-group-label' }, t(g.labelKey)));
    g.mods.forEach(m => navList.appendChild(sideNavItem(m)));
  });

  const canSwitch = available.length > 1;
  const overflow = view ? buildViewBottomNav(bottomNav, view, byId) : buildGroupedBottomNav(bottomNav, groups);
  const overflowRouteIds = overflow.flatMap(g => g.mods.map(m => m.id));
  if (overflowRouteIds.length > 0 || canSwitch) {
    bottomNav.appendChild(el('button', { 'data-route-group': overflowRouteIds.join(' '), style: 'position:relative', onclick: () => openMoreNav(overflow, canSwitch) }, [
      icon(MORE_ICON, { class: 'ic' }), el('span', {}, t('common.more')),
    ]));
  }

  updateViewSwitchButton(view, canSwitch);
  markActive(currentRoute().routeId);
  updateSyncBadge();
}

// Ohne Ansicht (z. B. Eltern-Konto): one direct entry per primary group,
// everything else (remaining group members + the whole admin group) behind
// "Mehr". Liefert die Überlauf-Gruppen zurück.
function buildGroupedBottomNav(bottomNav, groups) {
  const overflow = [];
  groups.forEach(g => {
    if (MOBILE_DIRECT_GROUPS.includes(g.id)) {
      bottomNav.appendChild(bottomNavItem(g.mods[0], g.labelKey ? t(g.labelKey) : undefined, g.mods.map(m => m.id), g.icon));
      if (g.mods.length > 1) overflow.push({ ...g, mods: g.mods.slice(1) });
    } else {
      overflow.push(g);
    }
  });
  return overflow;
}

// Mit Ansicht: Einstieg (Dashboard/Eltern-Übersicht), dann die
// Fachmodule der Ansicht in deren Reihenfolge direkt (bis zu
// MAX_DIRECT_VIEW_ITEMS), dann "Mein Profil". Übrige Fachmodule und die
// übrigen gemeinsamen Module (Ankündigungen, Sync, Info) kommen — nach
// den gewohnten Gruppen sortiert — in "Mehr".
function buildViewBottomNav(bottomNav, view, byId) {
  const entry = ['dashboard', 'parent'].map(id => byId.get(id)).filter(Boolean);
  const viewMods = view.moduleIds.map(id => byId.get(id)).filter(Boolean);
  const direct = viewMods.slice(0, MAX_DIRECT_VIEW_ITEMS);
  const profile = byId.get('profile');
  [...entry, ...direct, profile].filter(Boolean).forEach(m => bottomNav.appendChild(bottomNavItem(m)));

  const directIds = new Set([...entry, ...direct, profile].filter(Boolean).map(m => m.id));
  return NAV_GROUPS
    .map(g => ({ ...g, mods: g.moduleIds.filter(id => !directIds.has(id)).map(id => byId.get(id)).filter(Boolean) }))
    .filter(g => g.mods.length > 0);
}

function updateViewSwitchButton(view, canSwitch) {
  const btn = document.getElementById('btn-view-switch');
  if (!btn) return;
  btn.hidden = !canSwitch || !view;
  clear(btn);
  if (btn.hidden) return;
  const name = t(`views.${view.id}.name`);
  btn.title = t('views.switchTitle');
  btn.setAttribute('aria-label', `${t('views.switchTitle')}: ${name}`);
  btn.appendChild(icon(view.icon, { class: 'ic' }));
  btn.appendChild(el('span', { class: 'view-switch-label' }, name));
  btn.appendChild(icon(CARET_ICON, { class: 'ic view-switch-caret' }));
  btn.onclick = openViewSwitcher;
}

// Explizites Umschalten (Topbar-Knopf, "Mehr"-Sheet): neue Ansicht setzen,
// Navigation neu aufbauen und auf deren Startseite springen.
export function switchView(viewId) {
  setCurrentView(viewId);
  buildNav();
  const view = getCurrentView();
  const target = view && defaultRouteOf(view, getRoles(), getEnabledModules());
  if (target) navigate(target);
}

// Modal "Ansicht wechseln": dasselbe Kartenraster wie beim Start, plus das
// Häkchen "Immer in dieser Ansicht starten" — wirkt sofort (kein
// Speichern-Knopf), damit sich die beim Start abbestellte Auswahl auch
// wieder einschalten lässt.
export function openViewSwitcher() {
  const current = getCurrentView();
  const checkbox = alwaysStartCheckbox(getSkipViewPicker(), (checked) => setSkipViewPicker(checked));
  const body = el('div', {}, [
    viewCardGrid(currentAvailableViews(), {
      selectedId: current?.id,
      onSelect: (id) => { close(); if (id !== current?.id) switchView(id); },
    }),
    checkbox.node,
  ]);
  const { close } = openModal({ title: t('views.switchTitle'), bodyNode: body, wide: true });
}

// Ansicht beim Start festlegen (app.js nach dem Login, app-demo.js bei
// jedem Kontowechsel) — zeigt bei Bedarf die bildschirmfüllende Auswahl
// und wartet auf sie. `scope` trennt die gespeicherten Gerätevorlieben je
// Konto (siehe views.js: setViewStorageScope()). Liefert die Route, auf
// die danach gesprungen werden soll — oder null, wenn die aktuelle Route
// stehen bleiben soll (Deep Link, nur eine/keine Ansicht).
//   - ignoreRoute: die aktuelle Route NICHT als Deep Link werten (Demo-
//     Kontowechsel: die Route gehört dann noch zum vorherigen Konto).
export async function initViews(scope, { ignoreRoute = false } = {}) {
  setViewStorageScope(scope);
  const roles = getRoles();
  const enabledModules = getEnabledModules();
  const available = availableViews(roles, enabledModules);
  const mod = ignoreRoute ? null : getModule(currentRoute().routeId);
  const linkedRouteId = mod && !COMMON_MODULE_IDS.includes(mod.id) && isModuleVisible(mod, roles, enabledModules) ? mod.id : null;
  const decision = resolveStartupView({
    available, storedViewId: getStoredViewId(), skipPicker: getSkipViewPicker(), routeId: linkedRouteId,
  });
  let viewId = decision.viewId;
  if (decision.showPicker) {
    const result = await showViewPicker({ views: available, selectedId: viewId, skip: getSkipViewPicker() });
    viewId = result.viewId;
    setSkipViewPicker(result.skip);
  }
  setCurrentView(viewId);
  // "In einer Ansicht starten" heißt: auf deren Startseite — außer bei
  // einem Deep Link oder wenn es ohnehin nur eine Ansicht gibt (dann
  // bleibt das bisherige Startverhalten unverändert).
  if (linkedRouteId || available.length <= 1 || !viewId) return null;
  return defaultRouteOf(getCurrentView(), roles, enabledModules);
}

function sideNavItem(m) {
  const navBadge = m.id === 'syncqueue' ? el('span', { class: 'nav-badge', hidden: true }) : null;
  return el('li', {}, el('button', { class: 'nav-link', 'data-route': m.id, onclick: () => navigate(m.id) }, [
    icon(m.icon, { class: 'ic' }), el('span', { style: 'flex:1' }, t(`nav.${m.id}`)), navBadge,
  ].filter(Boolean)));
}

// `groupRouteIds` covers every module the icon represents (its own id plus
// any sibling that collapsed into "Mehr"), so the icon still shows as
// active when the user is on one of those siblings, not just its own id.
// `groupIcon`, when given, shows the group's own category icon (see
// GROUP_ICON_* above) instead of borrowing the representative module's icon
// — the bottom nav icon stands for the whole category, not just its first
// module.
function bottomNavItem(m, groupLabel, groupRouteIds, groupIcon) {
  const bottomBadge = m.id === 'syncqueue' ? el('span', { class: 'nav-badge nav-badge-mobile', hidden: true }) : null;
  const label = groupLabel || t(`nav.${m.id}`);
  return el('button', { 'data-route': m.id, 'data-route-group': (groupRouteIds || [m.id]).join(' '), onclick: () => navigate(m.id), style: 'position:relative' }, [
    icon(groupIcon || m.icon, { class: 'ic' }), el('span', {}, label.split(' ')[0]), bottomBadge,
  ].filter(Boolean));
}

// "Mehr"-Sheet für die mobile Bottom-Nav: alle Module, die dort nicht als
// eigenes Icon Platz finden (siehe MOBILE_DIRECT_GROUPS oben), bleiben so
// über die gleiche gruppierte Ansicht wie im Desktop-Sidenav erreichbar.
function openMoreNav(groups, canSwitchView) {
  const body = el('div', { class: 'more-nav-list' });
  if (canSwitchView) {
    const view = getCurrentView();
    body.appendChild(el('button', { class: 'nav-link more-nav-view-switch', onclick: () => { close(); openViewSwitcher(); } }, [
      icon(SWITCH_VIEW_ICON, { class: 'ic' }),
      el('span', { style: 'flex:1' }, t('views.switchTitle')),
      view ? el('span', { class: 'text-sm text-slate' }, t(`views.${view.id}.name`)) : null,
    ].filter(Boolean)));
  }
  groups.forEach(g => {
    if (g.labelKey) {
      body.appendChild(el('div', { class: 'nav-group-label' }, [
        g.icon ? icon(g.icon, { class: 'ic' }) : null,
        el('span', {}, t(g.labelKey)),
      ].filter(Boolean)));
    }
    g.mods.forEach(m => {
      const badge = m.id === 'syncqueue' ? el('span', { class: 'nav-badge', hidden: true }) : null;
      body.appendChild(el('button', { class: 'nav-link', onclick: () => { close(); navigate(m.id); } }, [
        icon(m.icon, { class: 'ic' }), el('span', { style: 'flex:1' }, t(`nav.${m.id}`)), badge,
      ].filter(Boolean)));
    });
  });
  const { close } = openModal({ title: t('common.more'), bodyNode: body });
  updateSyncBadge();
}

export async function updateSyncBadge() {
  const count = await pendingSyncCount();
  document.querySelectorAll('.nav-badge').forEach(b => {
    b.textContent = count > 99 ? '99+' : String(count);
    b.hidden = count === 0;
  });
}

export function markActive(routeId) {
  document.querySelectorAll('.nav-link').forEach(b => b.classList.toggle('active', b.dataset.route === routeId));
  document.querySelectorAll('.bottomnav button').forEach(b => {
    const group = b.dataset.routeGroup;
    b.classList.toggle('active', group ? group.split(' ').includes(routeId) : b.dataset.route === routeId);
  });
}

// Rolle -> bevorzugte Standard-Startseite, falls die angeforderte Route
// für diese Rolle nicht zugänglich ist (z. B. noch kein Hash beim
// allerersten Laden). Ohne Eintrag greift visibleModules(role)[0] — also
// schlicht das erste für die Rolle sichtbare Modul in
// Registrierungsreihenfolge. Für Superadmin wäre das sonst "Mein Profil"
// (vor der Nutzerverwaltung registriert, da rollenoffen), obwohl die
// Nutzerverwaltung ihre eigentliche, einzige relevante Startseite ist
// (siehe dashboard.js: kein Dashboard für Superadmin, da kein
// Verein/keine Athlet:innen vorhanden). Gilt unverändert auch für
// app-demo.js, obwohl die Demo nie einen Superadmin-Account kennt (siehe
// demoMode.js: DEMO_USERS) — der Eintrag greift dort schlicht nie.
const DEFAULT_ROUTE_BY_ROLE = { superadmin: 'usermgmt', referee: 'kampfrichter', parent: 'parent' };

// `roles` statt eines Einzelwerts (docs/Plans/kampfrichter-modul-plan.md,
// Abschnitt 1) — "superadmin" ist die einzige Rolle mit einem eigenen
// Standard-Ziel und bleibt exklusiv (nie mit einer anderen Rolle
// kombiniert, siehe UserRolesSchema), ein einfaches `.includes()` genügt
// daher hier.
//
// "referee" braucht dieselbe Sonderbehandlung, ABER nur, wenn es die
// EINZIGE Rolle des Kontos ist: ein reines Kampfrichter-Konto hat kein
// sichtbares Dashboard (dashboard.js: roles ['trainer','admin','athlete'],
// referee fehlt dort bewusst — ein Kampfrichter-Dashboard mit
// Athleten-/Trainingskennzahlen ergäbe fachlich keinen Sinn) und würde
// ohne diesen Eintrag auf "Mein Profil" landen — das erste in
// moduleRegistry.js registrierte Modul ohne eigenes Rollen-Gate, noch vor
// dem Kampfrichter-Modul. Trägt das Konto zusätzlich eine andere Rolle
// (z. B. ['trainer','referee']), bleibt regulär deren Startseite
// maßgeblich (visibleModules()[0] liefert dann bereits das Dashboard).
//
// "parent" ebenso, auch zusammen mit "referee" (Issue #144: Eltern, die
// Kampfrichter:in sind, bekommen die Rolle zusätzlich) — beide Rollen
// haben kein Dashboard, die Übersicht der Kinder ist dann die Startseite.
export function defaultModuleFor(roles) {
  const enabledModules = getEnabledModules();
  const parentStart = roles.includes('parent') && roles.every((r) => r === 'parent' || r === 'referee');
  const preferredRole = roles.includes('superadmin')
    ? 'superadmin'
    : (roles.length === 1 && roles[0] === 'referee' ? 'referee'
      : (parentStart ? 'parent' : ''));
  const preferred = getModule(DEFAULT_ROUTE_BY_ROLE[preferredRole] || '');
  if (preferred && isModuleVisible(preferred, roles, enabledModules)) return preferred;
  // Mit gewählter Ansicht (views.js) deren Startseite statt des ersten
  // überhaupt sichtbaren Moduls.
  const view = getCurrentView();
  const viewDefault = view && getModule(defaultRouteOf(view, roles, enabledModules) || '');
  if (viewDefault) return viewDefault;
  return visibleModules(roles, enabledModules)[0];
}

// Rendert die angeforderte Route in `viewEl`. Bewusst OHNE die
// Sitzungsgültigkeits-Prüfung, die app.js davor schaltet (`if
// (!isLoggedIn()) return;`) — diese Prüfung ergibt für app-demo.js keinen
// Sinn (keine echte, ablaufende Sitzung) und bleibt daher dort weg.
//
// Issue #82: beginRender(viewEl) entwertet hier jeden noch laufenden
// Modul-Render/-refresh() auf demselben Element. Für die EIGENE Prüfung
// nach `await mod.render()` taugt dieses Token aber nicht — das Modul ruft
// beginRender() auf demselben Container erneut auf und überschreibt es,
// wodurch focus()/updateSyncBadge() unten bisher nie liefen. Daher ein
// eigener, nur von renderRoute() hochgezählter Zähler je Element.
const routeGenerations = new WeakMap();
export async function renderRoute(viewEl, route) {
  beginRender(viewEl);
  const generation = (routeGenerations.get(viewEl) || 0) + 1;
  routeGenerations.set(viewEl, generation);
  const isCurrent = () => routeGenerations.get(viewEl) === generation;
  // Löst einen ggf. vom Wettkampf-/Trainingsmodus gehaltenen Screen Wake
  // Lock (siehe wakeLock.js) bei JEDEM Routenwechsel — der neue Modul-Render
  // unten fordert ihn selbst erneut an, falls er ihn weiterhin braucht
  // (z. B. ein Wechsel zum nächsten Lauf/Tag INNERHALB desselben Modus).
  releaseWakeLock();
  exitLiveLayout();
  const roles = getRoles();
  let mod = getModule(route.routeId);
  // Greift auch, wenn `mod` existiert und die Rolle passt, aber der Verein
  // das zugehörige Modul-Paket nicht gebucht hat (direkter Hash-Aufruf
  // einer gesperrten Route, z. B. "#/competitions" ohne Wettkampfmodul).
  if (!mod || !isModuleVisible(mod, roles, getEnabledModules())) mod = defaultModuleFor(roles);
  // Ansichten sind keine Berechtigungsgrenze: eine sichtbare Route
  // außerhalb der aktuellen Ansicht (Querverweis, Benachrichtigung,
  // Lesezeichen) wird gerendert — die Navigation wechselt dafür in eine
  // Ansicht, die sie enthält, und sagt das kurz an.
  const view = getCurrentView();
  if (view && !isRouteInView(mod.id, view)) {
    const target = viewForRoute(mod.id, currentAvailableViews());
    if (target) {
      setCurrentView(target.id);
      buildNav();
      toast(t('views.switchedTo', { name: t(`views.${target.id}.name`) }));
    }
  }
  markActive(mod.id);
  // Über el()/clear() statt eines Template-Literals auf viewEl.innerHTML
  // — konsistent mit dem sonst in dieser Datei konsequent verwendeten
  // DOM-Baukasten, kein unbenannter HTML-Sink für ein künftiges Audit.
  clear(viewEl);
  viewEl.appendChild(el('div', { class: 'empty-state' }, t('common.loading')));
  try {
    await mod.render(viewEl, route.params || []);
  } catch (err) {
    if (!isCurrent()) return; // a newer render superseded this one; don't show a stale error
    console.error(err);
    clear(viewEl);
    viewEl.appendChild(el('div', { class: 'empty-state' }, [
      el('h3', {}, t('common.somethingWentWrong')),
      el('p', {}, String(err?.message || err)),
    ]));
  }
  if (!isCurrent()) return; // a newer render started while this one was still loading data
  viewEl.focus();
  updateSyncBadge();
}

export function populateLanguageSelect(onLocaleSelected) {
  const languageSelect = document.getElementById('language-select');
  clear(languageSelect);
  getAvailableLocales().forEach(loc => {
    languageSelect.appendChild(el('option', { value: loc.code }, `${loc.flag} ${loc.label}`));
  });
  languageSelect.value = getLocale();
  languageSelect.title = t('topbar.language');
  languageSelect.onchange = async () => { await onLocaleSelected(languageSelect.value); };
}

// Gemeinsamer Export-Download (JSON-Blob per <a download>) für den
// "Export"-Button in den Einstellungen — app.js und app-demo.js
// unterscheiden sich hier nur im Datenquell-Modul (echte vs. Demo-IndexedDB,
// siehe db.js: DB_NAME) und im Dateinamens-Präfix.
export function downloadExportJSON(dump, filenamePrefix) {
  const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  toast(t('settings.exportStarted'));
}

// Das "Einstellungen"-Modal (Konto-/Speicherhinweis + Export-Button) —
// vormals in app.js/app-demo.js wortgleich bis auf den Hinweistext, den
// Export-Dateinamen und app-demo.js' zusätzlichen "Demo zurücksetzen"-
// Button ausgeschrieben. Bindet den Klick auf #btn-settings gleich mit,
// da beide Aufrufer dafür ohnehin identischen Code hatten.
//   - storageNoteKey: i18n-Schlüssel für den Hinweistext unter den
//     Kontodaten (app.js: 'settings.storageNote'; app-demo.js:
//     'topbar.demoBadge') — bewusst der SCHLÜSSEL, nicht der bereits
//     übersetzte Text: erst bei jedem Öffnen übersetzt (wie zuvor),
//     damit ein zwischenzeitlicher Sprachwechsel sich auch hier
//     niederschlägt, statt beim Registrieren einmalig eingefroren zu
//     werden.
//   - exportPrefix/getExportData: an downloadExportJSON() durchgereicht;
//     getExportData() liefert den zu exportierenden Datensatz (app.js
//     lädt db.js dafür bewusst erst hier per dynamischem Import, siehe
//     dortiger Kommentar — app-demo.js hat exportAll() ohnehin schon
//     statisch importiert).
//   - extraActions: Fabrikfunktion für weitere Buttons nach "Export"
//     (app-demo.js: der "Demo zurücksetzen"-Button; app.js braucht
//     keine) — bewusst eine Funktion, nicht ein fertiges Array: baut die
//     Knoten bei JEDEM Öffnen neu, aus demselben Grund wie
//     storageNoteKey oben (sonst blieben Beschriftung und die darin
//     eingebetteten t()-Aufrufe der confirmAction() nach einem
//     Sprachwechsel auf der beim Registrieren aktiven Sprache hängen).
export function setupSettingsModal({ storageNoteKey, exportPrefix, getExportData, extraActions = () => [] }) {
  const btn = document.getElementById('btn-settings');
  btn.addEventListener('click', openSettings);

  function openSettings() {
    btn.textContent = t('topbar.settings');
    const user = getCurrentUser();
    const body = el('div');
    body.appendChild(el('h3', { class: 'mt-0' }, t('settings.accounts')));
    if (user) body.appendChild(el('p', { class: 'text-sm' }, `${user.name} — ${t('settings.roleLabel')}: ${user.roles.map((r) => t(`settings.role_${r}`)).join(', ')}`));
    body.appendChild(el('p', { class: 'hint' }, t(storageNoteKey)));
    // Gegenstück zum Häkchen in der Ansichtsauswahl — hier positiv
    // formuliert ("beim Start fragen"), damit die einmal abbestellte
    // Auswahl auch ohne Umweg über den Ansichtswechsel wieder auffindbar ist.
    if (currentAvailableViews().length > 1) {
      const askInput = el('input', { type: 'checkbox', onchange: () => setSkipViewPicker(!askInput.checked) });
      askInput.checked = !getSkipViewPicker();
      body.appendChild(el('h3', {}, t('views.settingsTitle')));
      body.appendChild(el('label', { class: 'consent-checkbox' }, [askInput, el('span', {}, t('views.askAtStartup'))]));
      body.appendChild(el('p', { class: 'hint' }, t('views.deviceNote')));
    }
    body.appendChild(el('div', { class: 'form-actions', style: 'justify-content:flex-start;margin-top:20px' }, [
      el('button', { class: 'btn btn-ghost', onclick: exportData }, t('settings.exportButton')),
      ...extraActions(),
    ]));
    openModal({ title: t('settings.title'), bodyNode: body, wide: true });
  }

  async function exportData() {
    downloadExportJSON(await getExportData(), exportPrefix);
  }
}
