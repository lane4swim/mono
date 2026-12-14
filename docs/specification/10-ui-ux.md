# 10. User Interface and User Experience

## 10.1 Principles

- **Offline-first, pool-proof:** every domain screen reads from the local
  store and writes locally; the header always shows connectivity status.
  Pool-deck modes (training mode, competition live mode) use enlarged controls,
  hide navigation and keep the screen awake.
- **Role-shaped navigation:** a module appears only if one of the user's roles
  is allowed and its package is booked (FR-142). "Views" further bundle
  navigation by task without changing permissions (FR-141).
- **Bilingual:** all texts via `t(key)` from `i18n/de-DE.js` / `en-US.js`.
- **No framework:** server-free rendering with small DOM helpers (`dom.js`,
  `ui.js`, `forms.js`, `modal.js`); render guards prevent rendering of a module
  the user cannot see (`renderGuard.*.test.js`).

## 10.2 Information architecture

```mermaid
flowchart TB
  PUB[Public: login · accept invitation · reset password · legal notice]
  PUB --> SHELL[App shell: header with logo, view switch, language, sync status;<br/>side nav desktop / bottom nav mobile]
  SHELL --> V1[View Administration:<br/>athletes, user management, qualifications,<br/>attendance overview, audit log]
  SHELL --> V2[View Training planning:<br/>plans, sessions, action items, stats, attendance overview,<br/>templates, catalogue, section templates]
  SHELL --> V3[View Competition participation:<br/>competitions, times, stats]
  SHELL --> V4[View Competition organisation:<br/>referees]
  SHELL --> ALL[In every view: dashboard, calendar, my child,<br/>announcements, sync queue, legal & privacy, my profile]
  ADMIN[/admin console — superadmin, online-only/]
```

Routing: hash-based (`#/<moduleId>[/<sub>]`), e.g. `#/dashboard`,
`#/competitions`, `#/accept-invite/<token>`, `#/reset-password/<token>`.
Default start module depends on role (`shell.defaultModuleFor`).

## 10.3 Screen inventory

| ID | Screen | Route / file | Roles | Main actions | FRs |
|---|---|---|---|---|---|
| SCR-001 | Login | `authScreens.js` | public | Log in, "forgot password", open legal notice | FR-003, FR-006 |
| SCR-002 | Accept invitation | `#/accept-invite/<token>` | public | See e-mail/role/club; set name, password, consent | FR-002, FR-130 |
| SCR-003 | Reset password | `#/reset-password/<token>` | public | New password (+ MFA code) | FR-006 |
| SCR-004 | MFA challenge / forced setup | `authScreens.js`, `mfa.js` | all | Enter code or recovery code; scan QR, confirm, store recovery codes | FR-011, FR-013 |
| SCR-005 | My profile | `profile` (`profile.js`, `mfa.js`) | all | Name, language, e-mail, password, push toggle, MFA management, export data, delete account; decided: notification settings per type (FR-101) | FR-007..FR-012, FR-096, FR-131, FR-132 |, FR-101
| SCR-006 | Legal & privacy | `info` (`info.js`) | all (generic before login) | Read club imprint, privacy notice, cookie notice, terms; decided: accessibility statement (FR-152) | FR-035, FR-152 |
| SCR-007 | View picker | `viewPicker.js` | all | Choose view, "always start in this view" | FR-141 |
| SCR-010 | Dashboard | `dashboard` | admin, trainer, athlete | Overview tiles; navigate to details | FR-088 |
| SCR-011 | Calendar | `calendar` | all club roles | Week/month/quarter/year, filters, my/club toggle, team filter, season entries, create plan from day | FR-090..FR-093 |
| SCR-012 | Athletes & team | `athletes` | admin (write), trainer | Athlete list/detail (attendance, PBs, action items, required times), groups with trainers | FR-040..FR-042 |
| SCR-013 | Training plans | `plans` (`plans.js`, `setEditor.js`) | trainer (write), athlete (read) | Create/edit/duplicate/archive/delete, fill from template, comments, print, export/import, training mode | FR-050..FR-052, FR-057..FR-059, FR-061 |
| SCR-013a | Training mode | `planLive.js` | trainer | Step through days, tick sets | FR-057 |
| SCR-013b | Plan cycles | `planCycles.js` | trainer | Edit weeks, apply to group/date | FR-056 |
| SCR-014 | Templates | `templates` | trainer | Cards/list, edit, duplicate, export | FR-053, FR-060 |
| SCR-015 | Section templates | `sectionTemplates` | trainer | Cards/list, edit, insert | FR-054 |
| SCR-016 | Exercise catalogue | `catalog` | trainer | Search, filter, edit, comments, export/import | FR-055, FR-060, FR-061 |
| SCR-017 | Sessions & feedback | `sessions` | trainer (write), athlete (own) | Record attendance, RPE, notes, coaches, distance; "Export CSV" (trainer, selected teams, with RPE) | FR-065..FR-067, FR-069 |
| SCR-018 | Action items | `actionitems` | admin, trainer, athlete (own) | Create/edit status, due date, assignee | FR-068 |
| SCR-020 | Competitions | `competitions` | admin, trainer | List, details, deadlines, disciplines, DSV import, start list with traffic lights, manual required times, suggestions, stopwatch, referees, results import | FR-070..FR-081 |
| SCR-020a | Competition live mode | `competitionLive.js` | trainer | Heat stopwatches, athlete cards, next heats, quick action item | FR-079 |
| SCR-020b | Required-time sets | `requiredTimeSets.js` | admin, trainer | Maintain sets, copy into competition | FR-075 |
| SCR-020c | Results import wizard | `resultsImportUI.js` | admin, trainer | Upload → club → competition mapping → preview → confirm | FR-080 |
| SCR-021 | Times & performance | `times` | admin, trainer, athlete | Record times, filters, progression chart; "Export CSV" of the filtered list | FR-077, FR-085, FR-089 |
| SCR-022 | Statistics | `stats` | admin, trainer | Attendance, load, performance tabs; decided: "Settings" section with early-warning thresholds and reset (FR-102) | FR-086, FR-102 |
| SCR-023 | Attendance overview | `attendance` | admin | Group/period table; "Export CSV" of the same selection without RPE | FR-087 |
| SCR-030 | Qualifications | `qualifications` | admin (manage), trainer/athlete (own) | List members, add/edit qualification, thresholds | FR-105..FR-108 |
| SCR-031 | Referees | `kampfrichter` | admin, referee | Own assignments & responses; admin overview & assignments | FR-110..FR-112 |
| SCR-032 | User management | `usermgmt` | admin, superadmin | Tabs: invitations, members (roles, MFA reset, children), club data (identity, MFA policy, legal info), background jobs (superadmin) | FR-030..FR-038, FR-098, FR-023 |
| SCR-033 | Audit log | `auditlog` | admin, superadmin | Read, load more | FR-036 |
| SCR-034 | Sync queue | `syncqueue` | admin, trainer | Pending/failed events, sync now, clean up | FR-126 |
| SCR-040 | Announcements | `announcements` | admin, trainer (write), athlete | Create/edit/delete, target group | FR-095 |
| SCR-041 | My child | `parent` | parent | Overview per child, child calendar; decided: announcements section (FR-100) | FR-099, FR-100 |
| SCR-042 | Announcements (read-only) — decided, IU-120 | `announcementFeed` | referee (without trainer/admin/athlete role) | Read club-wide announcements, load more; online only | FR-100 |
| SCR-050 | Superadmin console | `/admin/` | superadmin | Create club, club list with counts, modules, invitations and members of any club, job status | FR-020..FR-025 |
| SCR-060 | Demo | `/demo.html`, `/admin/admindemo.html` | anyone | Switch demo account; all modules locally | FR-143 |
| SCR-070 | Help | `/help/*.html` | anyone | Static help: overview, training, competitions, admin, FAQ | FR-144 |

## 10.4 Screen states

| State | Behaviour |
|---|---|
| Loading | Local data renders immediately; remote-only screens (user management, audit log, qualifications, referees, parent view, admin console) show a loading indicator |
| Empty | Each list shows an explanatory empty text (i18n) with the primary action where permitted |
| Offline | Header status; local screens fully usable; online-only screens show an error/notice and retry when online |
| Error | Server errors displayed with translated message (by `error` code) or server message; validation errors inline in forms |
| Sync failure | Sync queue shows failed events with code/message; header indicates pending/failed |
| Rate limited | Message with wait time; sync resumes automatically |
| Session expired | Silent refresh; on failed refresh, return to login |
| Forbidden module | Not rendered; route falls back to default module |

## 10.5 Interaction rules

- Destructive actions (delete athlete/plan/competition/comment, revoke
  invitation, remove role/link, delete account, disable MFA) require a
  confirmation dialog; account deletion and MFA actions additionally require
  the password.
- One-time secrets (invitation links, recovery codes) are shown once with a
  copy button and a warning.
- Forms validate on submit with the same constraints as the Zod schemas where
  available; time inputs accept `mm:ss,hh` swim notation (`swimTime.js`,
  `setEditor.minSecInput`).
- Comments save immediately, independent of the surrounding form.
- Service Worker updates: a new version is downloaded in the background and
  activated on next start (`swUpdate.js`).
- Decided 2026-12-13: a `426 client_outdated` response shows a blocking
  "Update required — reload" banner and pauses sync without touching the
  outbox (FR-147); admins see a one-time "What's new" dialog after an update,
  and the profile shows the release version (FR-148).

## 10.6 Responsive and accessibility requirements

- Layouts adapt from phone (bottom navigation) to desktop (side navigation);
  live modes optimised for tablets/phones in landscape and portrait
  (`liveLayout.js`).
- Icon-only buttons carry `title` and `aria-label`; toggle buttons
  `aria-pressed`; `document.lang` follows the locale.
- Colour coding (traffic lights, stroke/sex colours, calendar types) is
  complemented by symbols/text where implemented; a formal accessibility
  target is not defined today. Decided 2026-12-13: WCAG 2.2 AA for all
  screens incl. live modes (exceptions: stopwatch timing, print/PDF), axe
  gate in CI, manual check per MAJOR release, accessibility statement
  (NFR-A11Y-002/003, FR-152); minimum width 360 px (NFR-COMP-004);
  unsupported-browser notice (FR-149).
