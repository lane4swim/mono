# 14. Testing and Quality Assurance

## 14.1 Strategy

| Level | Scope | Tooling | Runs |
|---|---|---|---|
| Contract / schema | Zod schemas, roles, module packages, required-time rules | Vitest (`packages/shared-types/test`) | `npm test`, CI |
| Domain unit | Conflict strategies | Vitest (`packages/sync-protocol/test`) | CI |
| API unit + HTTP | Services with in-memory repositories; routes via `app.inject` incl. guards, rate limits, error mapping | Vitest (`apps/api/test`) | CI |
| API integration | Prisma repositories/gateways against PostgreSQL (tenant scoping, erasure, job leases, audit) | Vitest (`apps/api/test-integration`) | CI (Postgres service), opt-in locally |
| Load | Sync push/pull under concurrency, correctness + latency report | Vitest harness spawning real API (`apps/api/test-load`) | CI profile `smoke` (correctness only); `full` with thresholds manually before every MINOR/MAJOR release on reference hardware (decided 2026-12-13, IU-128) |
| Frontend unit/DOM | Modules, state, db/outbox, sync client, parsers, i18n parity, SW precache, render guards | Vitest + jsdom + fake-indexeddb (`apps/web/test`) | CI |
| Mail snapshots | Every e-mail template | Vitest snapshots | CI |
| Static | Typecheck incl. tests/scripts; ESLint all workspaces | tsc, ESLint | CI |
| Manual | Role-based exploratory tests in Codespaces with test accounts | `create-test-accounts.sh` | ad hoc |

Inventory (2026-12-09, commit bec4d2f): 170 test files, **1 973 test cases**
(api unit 927, api integration 92, web 684, shared-types 260,
sync-protocol 10) plus the load scenarios. Counts are `it(`/`test(`
declarations; the web suite executes 760 tests (parameterised cases
included) and passed at bec4d2f.

**Not present:** browser end-to-end tests against a running stack (e.g.
Playwright), visual regression, automated accessibility checks, security
scanning beyond `npm audit` → recommendations in 14.5.

## 14.2 Entry/exit criteria

- Every PR: CI pipeline green (Ch. 13.4); no new review markers; shipped web
  changes bump `CACHE_VERSION`.
- New synced field: entity-vs-Prisma consistency test green; permission tests
  for new stores/rules including **denied** cases.
- New tenant-scoped query: integration test proving foreign-club rows are
  invisible/unmodifiable.

## 14.3 Test case catalogue

TCs are defined at suite level and reference the existing automated tests.
Status: all exist and pass at baseline unless marked `[PROPOSED]`.

| TC | Title | Level | Test file(s) | Covers |
|---|---|---|---|---|
| TC-001 | Invitation acceptance, register, login, refresh rotation & reuse, logout, profile | unit/HTTP | `apps/api/test/auth/auth.service.test.ts`, `auth.route.test.ts` | FR-001..FR-009 |
| TC-002 | Auth repositories against PostgreSQL | integration | `test-integration/authRepository.integration.test.ts`, `authService.integration.test.ts` | FR-001..FR-006 |
| TC-003 | Token signing/verification, purpose tokens, keys | unit | `test/auth/tokens.test.ts`, `tokenPurposes.test.ts`, `keys.test.ts` | FR-004, NFR-SEC-004 |
| TC-004 | Password hashing, worker pool saturation, password policy | unit | `test/auth/password.test.ts`, `passwordHasherPool.test.ts`, `passwordPolicy.test.ts` | FR-017, BR-010 |
| TC-005 | TOTP, secret box, MFA service, enforcement, lockout, operator reset, routes | unit/HTTP | `test/auth/totp.test.ts`, `secretBox.test.ts`, `test/mfa/*` | FR-010..FR-014, BR-012 |
| TC-006 | MFA persistence | integration | `test-integration/mfa.integration.test.ts` | FR-010..FR-014 |
| TC-007 | Clubs, invitations, authorization matrix, athlete invitation rules | unit/HTTP | `test/invitations/*` | FR-020..FR-025, FR-030, FR-031, BR-011, BR-014, BR-015 |
| TC-008 | Invitation repository scoping | integration | `test-integration/invitationsRepository.integration.test.ts` | FR-030, NFR-SEC-001 |
| TC-009 | Club legal info access and update | unit/HTTP | `test/clubLegalInfo/*` | FR-035 |
| TC-010 | Audit log service, routes, pseudonymisation, purge | unit/HTTP/integration | `test/auditLog/*`, `test/jobs/auditLogPseudonymization.test.ts`, `purgeAuditLog.test.ts`, `test-integration/auditLog.integration.test.ts` | FR-036, FR-039, FR-134 |
| TC-011 | Sync push guard chain, conflict handling, idempotency, athlete scoping, comments, announcements | unit | `test/sync/sync.service.test.ts` | FR-122..FR-125, FR-043, FR-061, FR-067, FR-077, BR-005..BR-009, BR-017..BR-019 |
| TC-012 | Store permission matrix incl. packages | unit | `test/sync/sync.permissions.test.ts` | BR-003, BR-004, BR-016 |
| TC-013 | Sync routes, guards, superadmin rejection | HTTP | `test/sync/sync.route.test.ts` | API-060, API-061 |
| TC-014 | Sync gateway tenant scoping, pagination, tombstones | integration | `test-integration/syncGateway.integration.test.ts`, `syncBookkeeping.integration.test.ts` | NFR-SEC-001, FR-123, FR-125 |
| TC-015 | Conflict strategies per store | unit | `packages/sync-protocol/test/conflictResolution.test.ts` | FR-124 |
| TC-016 | Entity schemas valid/invalid payloads, registry completeness | contract | `packages/shared-types/test/entities.test.ts`, `syncEvent.test.ts` | Ch. 8 |
| TC-017 | Entity schema ↔ Prisma model consistency | unit | `apps/api/test/db/entityRegistry.test.ts` | NFR-MAINT-005 |
| TC-018 | Load: steady push, max batches, cold pull, pull while pushing, retry storm, concurrent edits | load | `apps/api/test-load/syncLoad.load.test.ts` | NFR-PERF-004, NFR-REL-001 |
| TC-019 | Erasure request, export, purge, anonymisation | unit/integration | `test/profile/profile.repository.test.ts`, `test/jobs/purgeExpiredDeletions.test.ts`, `purgeSyncBookkeeping.test.ts`, `test-integration/profileErasure.integration.test.ts` | FR-131..FR-134 |
| TC-020 | Scheduler: schedule, lease, run, CLI; job status route; health | unit/integration | `test/jobs/scheduler/*`, `test/jobs/jobs.route.test.ts`, `test/health.test.ts`, `test-integration/jobState.integration.test.ts` | FR-145, FR-150, FR-151, FR-023 |
| TC-021 | Qualifications service/routes, reminder job | unit/HTTP | `test/qualifications/*`, `test/jobs/notifyExpiringQualifications.test.ts` | FR-105..FR-109 |
| TC-022 | Referee assignments service/routes | unit/HTTP | `test/referees/*` | FR-110..FR-113 |
| TC-023 | Parents service, allowlist, calendar, routes, overview queries | unit/HTTP/integration | `test/parents/*`, `test-integration/parentsOverview.integration.test.ts` | FR-098, FR-099, BR-025 |
| TC-024 | Push routes, sending, announcement notification, session reminders | unit/HTTP | `test/push/*`, `test/sync/sync.announcementNotify.test.ts`, `test/jobs/notifyUpcomingSessions.test.ts` | FR-096, FR-097 |
| TC-025 | Security plugins (headers, CORS), env validation, club module gating | unit | `test/plugins/security.test.ts`, `test/env.test.ts`, `test/plugins/clubModules.test.ts` | NFR-SEC-007, FR-142 |
| TC-026 | Mail templates and security notices | snapshot | `test/mail/*` | FR-016 |
| TC-027 | Seed data referential integrity; operator scripts | unit | `test/prisma/seedData.test.ts`, `test/scripts/*` | FR-015, FR-143 |
| TC-028 | IndexedDB wrapper, outbox, club scoping | web unit | `apps/web/test/db.test.js` | FR-120, FR-121 |
| TC-029 | Sync client push/pull loop, cursor, insert-as-new adoption, 429 handling | web unit | `apps/web/test/syncClient.test.js` | FR-122, FR-123, FR-127 |
| TC-030 | Session state, restore, local store owner, module deprovisioning, shared-device wipe | web unit | `state*.test.js`, `h1.replay.test.js` | FR-005, FR-022, FR-129 |
| TC-031 | API client token handling | web unit | `apiClient.test.js` | FR-004 |
| TC-032 | Auth screens incl. MFA, forced setup, reset; consent version | web DOM | `authScreens.*.test.js`, `mfa.module.test.js`, `consentVersion.test.js` | FR-002..FR-013, FR-130 |
| TC-033 | Router, shell, views, render guards | web DOM | `router.test.js`, `shell.*.test.js`, `views*.test.js`, `renderGuard.*.test.js` | FR-141, FR-142 |
| TC-034 | Plans editor, set editor, cycles, live mode, transfer, library transfer | web DOM | `setEditor*.test.js`, `planCycles.test.js`, `planLive.test.js`, `planTransfer.test.js`, `libraryTransfer.test.js`, `plans.nextSessionDay.test.js`, `templates.module.test.js`, `duplicate.test.js` | FR-050..FR-060 |
| TC-035 | Comments widget | web DOM | `comments.module.test.js` | FR-061 |
| TC-036 | Sessions, attendance stats, training load, stats | web unit | `sessions.planLink.test.js`, `attendanceStats.test.js`, `trainingLoad.test.js`, `charts.test.js` | FR-065, FR-066, FR-086, FR-087 |
| TC-037 | Competitions: deadlines, disciplines, required times, rules, suggestions, live mode, referees | web unit | `competition*.test.js`, `requiredTime*.test.js`, `liveLayout.test.js` | FR-070..FR-079, FR-081, BR-020, BR-021, BR-023 |
| TC-038 | DSV parsers, matching, import runner, import UI, validation | web unit | `dsv7*.test.js`, `resultsImport*.test.js`, `importValidation.test.js`, `refdata.dsv7EventLabel.test.js` | FR-071, FR-080 |
| TC-039 | Calendar and events | web DOM | `calendar.module.test.js`, `calendarEvents.test.js`, `teamFilter.lists.test.js` | FR-090..FR-093 |
| TC-040 | Parent view, qualifications, referees, user management helpers, audit log UI, background jobs UI | web DOM | `parentView.test.js`, `qualifications.module.test.js`, `kampfrichter.module.test.js`, `referee.responses.test.js`, `athleteAccount.test.js`, `auditLog.*.test.js`, `backgroundJobs.module.test.js` | FR-099, FR-105..FR-112, FR-038, FR-036, FR-023 |
| TC-041 | i18n parity and document language | web unit | `i18n*.test.js` | FR-140 |
| TC-042 | Service worker precache and update flow | web unit | `sw.precache.test.js`, `swUpdate.test.js` | FR-128 |
| TC-043 | Admin console login role check | web DOM | `admin.login.test.js`, `admin.roleCheck.test.js` | FR-024 |
| TC-044 | Demo mode guards | web unit | `demoMode.moduleGuards.test.js` | FR-143 |
| TC-045 | Swim time parsing/PB, dates, forms, modal, wake lock | web unit | `swimTime.test.js`, `dates.test.js`, `forms.test.js`, `modal.test.js`, `wakeLock.test.js` | BR-024, FR-057 |
| TC-046 | CSV format, formula-injection guard, results and attendance tables, session selection | web unit | `csvExport.test.js` (12 cases) | FR-069, FR-087, FR-089, FR-146, BR-034..BR-036 |
| TC-101 | Concurrent updates of the same record never let an older version win | integration/load | `[CONFIRMED]` implemented v1.22 (`apps/api/test-integration/syncGateway.integration.test.ts`, `test-load/syncLoad.load.test.ts`); extend `syncLoad` "concurrent edits" to assert newest wins | NFR-REL-002, IU-101 |
| TC-102 | Last-admin rule on deletion: last active admin → 409 `last_admin` after correct password/code, nothing deleted; wrong password with last admin → 401 (password checked first); second active admin present → deletion succeeds; pending admin invitation does not count; two admins deleting concurrently → exactly one succeeds; dialog shows the hint with `operatorContactEmail` before the password step; generic text when unset | unit/HTTP + integration + web DOM | `[CONFIRMED]` implemented v1.25 (`apps/api/test/auth/auth.route.test.ts`, `apps/api/test-integration/authService.integration.test.ts`, `apps/web/test/profile.lastAdmin.test.js`); | FR-132 AC5/AC6, BR-013, IU-102 |
| TC-103 | Rate limits: 25 devices of different users behind one IP complete an initial pull of ~23 000 rows without 429; one user exceeding 600 pulls/min gets 429 with `Retry-After`; invalid token is counted per IP; IP ceiling 3 000/min applies; unauthenticated limits unchanged | load + unit/HTTP | `[CONFIRMED]` implemented v1.27 (`apps/api/test/plugins/rateLimit.test.ts`, scenario "shared IP" in `apps/api/test-load/syncLoad.load.test.ts`); | NFR-SEC-006, IU-103 |
| TC-104 | Browser E2E: login → offline edit → reconnect → data visible on second device; role-based navigation. Decided 2026-12-13: runs on the Chromium, Firefox and WebKit engines | E2E | `[CONFIRMED]` implemented v1.24 (`e2e/tests/smoke.spec.mjs`, CI job `e2e` on chromium, firefox and webkit); (Playwright) | US-039, NFR-COMP-001, IU-106 |
| TC-105 | Accessibility: axe (WCAG 2.2 AA rule set: `wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`) on login, dashboard, plan editor, live mode, profile, user management, in DE; critical/serious → fail, moderate/minor → report artifact. Manual part (keyboard, NVDA, VoiceOver, real iPhone smoke) per MAJOR release via checklist | E2E + manual | `[PROPOSED]` | NFR-A11Y-002/003, IU-126 |
| TC-106 | Account deletion requires the current password (missing → 400, wrong → 401) and, with MFA enabled, a valid TOTP or recovery code (missing → 400 `mfa_code_required`, wrong → 400 `invalid_mfa_code`); nothing is deleted on any failure; correct input → 200; without MFA no code is needed | unit/HTTP | `[CONFIRMED]` implemented v1.22 (`apps/api/test/mfa/accountDeletion.reauth.test.ts`); | FR-132 AC3, IU-114 |
| TC-107 | Account deletion with pending changes: sync attempted first; if changes remain, the dialog shows their number and deletion runs only after confirmation; cancel leaves account and data untouched | web DOM | `[PROPOSED]` | FR-132 AC4, IU-115 |
| TC-108 | Athlete-scoped pull delivers only own results; staff and athlete+trainer accounts receive all; times view and CSV export of an athlete contain only own results; other athletes' results already on a device are removed after the update | unit/HTTP + web DOM | `[CONFIRMED]` implemented v1.22 (`apps/api/test/sync/sync.athleteResults.test.ts`); | FR-085, FR-089 AC4, IU-116 |
| TC-109 | CSV export: audit `export.csv` with kind, row count and filter written before download for every role; failed audit call → no download, error shown; offline → button disabled with tooltip; API-113 rejects unknown fields, rowCount > 100000 and disabled modules | unit/HTTP + web DOM | `[CONFIRMED]` implemented v1.28 (`apps/api/test/auditLog/csvExportAudit.route.test.ts`, `apps/web/test/csvExport.audit.test.js`, `apps/web/test/csvExport.auditFilters.test.js`, `apps/web/test/times.athleteScope.test.js`, `apps/web/test/auditLog.labels.test.js`); | FR-146 AC2, IU-117 |
| TC-110 | Privacy section contains the approved export paragraph in DE and EN (i18n parity); one-time update notice appears once per user and device after `PRIVACY_NOTICE_VERSION` changes and not again after dismissal; no consent prompt | web unit/DOM | `[CONFIRMED]` implemented v1.28 (`apps/web/test/privacyNotice.test.js`); | FR-035 AC3/AC4, IU-117 |
| TC-111 | Retention job: rows soft-deleted > 180 d, invitations and tokens expired/used/revoked > 180 d are deleted; younger ones kept; purged synced rows get tombstones and disappear on an offline device after its next pull | integration | `[CONFIRMED]` implemented v1.26 (`apps/api/test-integration/retention.integration.test.ts`, `apps/api/test/jobs/purgeRetention.test.ts`, `apps/api/test/env.test.ts`); | BR-037, IU-118 |
| TC-112 | Announcement recipients: club-wide → all active club accounts incl. parents/referees except author; group → group trainers, all admins, group athletes, parents of group athletes under 18 (not of adults); session reminders → coaches, else group trainers, else all trainers; no admin-only accounts; attendance athletes and their parents under 18 | unit + integration | `[PROPOSED]` | BR-038, BR-039, IU-120 |
| TC-113 | Announcement feed: parent sees club-wide + children's groups only, referee club-wide only, other roles 403; paging by 20; no comments or e-mails in response; parent view and SCR-042 render it | unit/HTTP + web DOM | `[PROPOSED]` | FR-100, IU-120 |
| TC-114 | Notification settings: defaults on; switching a type off stops that push on all devices while e-mails continue; unknown type → 400 | unit/HTTP + web DOM | `[PROPOSED]` | FR-101, BR-040, IU-121 |
| TC-115 | PB calculation: per athlete, event and course; competition results only; invalid statuses and missing times ignored; equal time → earlier result; deleting or correcting a result changes the PB immediately; same result in client and server (parent view); no manual PB checkbox in the UI | unit (shared package) + web DOM + HTTP | `[PROPOSED]` | BR-024, FR-085, FR-099, IU-113 |
| TC-116 | Early-warning settings: defaults 50/30; valid values saved and used by the warning list; out-of-range or off-step → 400; athlete → 403; reset restores defaults; audit entry with old/new values; offline uses cached values | unit/HTTP + web DOM | `[PROPOSED]` | FR-102, BR-041, IU-122 |
| TC-117 | Backup script: produces an encrypted dump, uploads it off-site, deletes local and remote copies older than 30 days, exits non-zero and writes the error log on any failure; restore drill from the off-site copy on a fresh host completes within 24 h | ops script test + manual drill | `[CONFIRMED]` implemented v1.22 (`apps/api/test-ops/backup.test.sh` (`npm run test:ops`)); | NFR-AVAIL-002/003, IU-119 |
| TC-118 | Ops alerts: `npm run alert` sends to `OPERATOR_ALERT_EMAIL`; certificate check alerts at < 14 days; disk check alerts at > 80 %; backup failure triggers an alert; pm2-logrotate config keeps 14 files | ops script test | `[PROPOSED]` | NFR-OPS-001/002, IU-107 |
| TC-119 | Security alerts: refresh-token reuse and MFA lockout send one e-mail per type per hour with IDs only; 21 failed logins within an hour trigger one alert; log output contains no e-mail addresses, tokens or bodies (incl. qualification-reminder failure messages, which now name the user ID) | unit | `[PROPOSED]` | NFR-OPS-001/002, IU-123 |
| TC-120 | OpenAPI: generation produces a valid OpenAPI 3.1 document covering every registered route; CI fails when `docs/api/openapi.json` differs from the generated output | build check | `[PROPOSED]` | NFR-MAINT-009, IU-109 |
| TC-121 | Client version: header sent on every request; below `MIN_CLIENT_VERSION` or missing header → 426 `client_outdated` with `minVersion`, no write, outbox intact, banner shown; `/health` and token refresh exempt; no check when unset | unit + integration | `[PROPOSED]` | FR-147, BR-042, IU-125 |
| TC-122 | Release version: `sync-version` keeps `package.json`, `version.js` and `CACHE_VERSION` equal (CI fails otherwise); `/health` returns `version`; "What's new" shown once to admins only, not on first install, not without an entry | unit | `[PROPOSED]` | FR-148, NFR-MAINT-007, IU-124 |
| TC-123 | Compatibility: committed outbox fixtures of earlier releases validate and apply; unknown fields are stripped and logged by name only; missing optional fields get defaults | unit | `[PROPOSED]` | NFR-MAINT-008, BR-042, IU-125 |
| TC-124 | Browser check: with `serviceWorker`, `indexedDB` or `crypto.randomUUID` removed (jsdom/Playwright init script), the unsupported notice appears in DE/EN and `app.js` does not start; with all present the app boots | unit + E2E | `[PROPOSED]` | FR-149, IU-127 |
| TC-125 | Accessibility statement reachable before login in DE and EN, shows target, exceptions, review date and `operatorContactEmail` | unit | `[PROPOSED]` | FR-152, IU-127 |
| TC-126 | Load `full` on reference hardware (2 vCPU / 4 GB): new scenario `normal-peak` (20 concurrent devices: login, ordinary reads, pull pages, push batches of 200, one complete initial sync) meets the NFR-PERF-005 p95 targets; stress scenarios (all 200 devices) have no failed or lost events and no request > 30 s | load (manual, release) | `[PROPOSED]` | NFR-PERF-005, NFR-PERF-010, NFR-SCAL-003, IU-128 |
| TC-127 | Client performance: Chromium with 4× CPU throttling and a seeded full club data set; offline start to interactive dashboard ≤ 3 s, view switch/plan open ≤ 1 s, live-mode input feedback ≤ 100 ms (p95 over 20 runs) | E2E perf (manual, release) | `[PROPOSED]` | NFR-PERF-007, IU-129 |
| TC-128 | Health minimisation: category label "Load"/„Belastung" with unchanged key; hint under attendance note, athlete notes, action item description and trainer note (DE/EN); absent record defaults to `unspecified`, present record normalised to `null`, legacy records without the field validate; CSV contains the absence-reason column; admin review notice once per admin and device; privacy sentence present in DE/EN | unit + contract | `[PROPOSED]` | FR-153, FR-065 AC3, FR-035 AC5, BR-043, IU-130 |
| TC-129 | Agent context: `CLAUDE.md` exists, every npm command it lists exists in the referenced `package.json`; `npm run gate` runs lint, unit tests, API typecheck and integration tests and fails if any step fails | unit | `[CONFIRMED]` implemented v1.22 (`scripts/test/check-agent-context.test.mjs`); | IU-131 |
| TC-130 | No read or write of `User.role` remains (repositories, scripts, seed); on a fresh database the migration removes the column and all integration tests pass | integration | `[PROPOSED]` | Ch. 7.11, IU-104 |
| TC-131 | Purge removes the user ID from `Group.trainerIds` and `TrainingSession.coachIds` of the user's club only and bumps `updatedAt`; a following pull delivers the changed rows | integration | `[CONFIRMED]` implemented v1.22 (`apps/api/test/jobs/purgeExpiredDeletions.test.ts`, `test-integration/profileErasure.integration.test.ts`); | FR-133, IU-105 |
| TC-132 | Nested soft references: foreign `attendance[].athleteId`, plan-cycle `templateId` or `manualRequirements.sourceSetId` → `foreign_entity`; `null` source set accepted; a historic session with a since-deleted athlete of the own club behaves like existing references. Owner decision 2026-12-15 (v1.23): references to soft-deleted rows are rejected | unit | `[CONFIRMED]` implemented v1.23 (`apps/api/test/sync/sync.foreignKeys.nested.test.ts`; the event code is `foreign_entity_missing`); | NFR-SEC-001, IU-110 |
| TC-133 | `check-review-markers.sh` run against the repository root reports no markers | unit/CI | `[PROPOSED]` | NFR-MAINT-006, IU-108 |
| TC-134 | Documentation consistency: README and backend plan state the corrected facts of D-01…D-05 and no longer the old ones | unit | `[CONFIRMED]` implemented v1.22 (`apps/api/test/docs/docsConsistency.test.ts`); | Appendix D, IU-112 |
| TC-135 | Sync gateway in-memory double re-checks the target row inside apply: a stale event yields `conflict` (LWW) or insert-as-new (`results`); athlete conflicts redacted; row lookup scoped by `clubId` | unit | `[CONFIRMED]` implemented v1.22 (`apps/api/test/sync/sync.gateway.test.ts`); | FR-124, BR-005, BR-006, BR-008, IU-101 |
| TC-136 | Deletion dialog: password field for all users, code field (TOTP or recovery code) for MFA users, inline errors in DE/EN | web DOM | `[CONFIRMED]` implemented v1.22 (`apps/web/test/profile.deleteAccount.test.js`); | FR-132 AC3, IU-114 |
| TC-137 | `GET /api/me` returns `operatorContactEmail` (or `null`); for the last admin the deletion dialog shows the hint with the address, or a generic text, instead of the password step | unit/HTTP + web DOM | `[CONFIRMED]` implemented v1.25 (`apps/api/test/auth/auth.route.test.ts`, `packages/shared-types/test/auth.test.ts`, `apps/web/test/profile.lastAdmin.test.js`); | FR-009, FR-132 AC6, IU-102 |
| TC-138 | Times view shows no athlete filter for athlete-scoped users; after the update the `results` store and its cursor are cleared exactly once and re-pulled scoped | web DOM | `[CONFIRMED]` implemented v1.22 (`apps/web/test/times.athleteScope.test.js`; deviation: only results of other athletes are removed from the device (once), the store and its cursor are kept); | FR-085, IU-116 |
| TC-139 | Restore drill log template exists in the runbook; the first drill on a fresh host is documented within 24 h of deployment | manual | `[CONFIRMED]` implemented v1.22 (runbook template in `docs/deployment/restore-runbook.md`, checked by `test:ops`; the first drill per host remains an operator task); | NFR-AVAIL-002, IU-119 |
| TC-140 | A legacy attendance record without `absenceReason` validates against the shared schema and reads as `null`/`unspecified` | contract | `[PROPOSED]` | NFR-MAINT-008, BR-043, IU-130 |
| TC-141 | A deliberately failing probe spec turns the CI E2E job red on every engine (removed after the proof) | E2E | `[CONFIRMED]` implemented v1.24 (probe failed on all three engines in CI run 49569011710 of PR #181 while the smoke specs passed; probe removed); | NFR-COMP-001, IU-106 |
| TC-142 | No manual PB checkbox is rendered in times, competitions, live mode or import | web DOM | `[PROPOSED]` | BR-024, IU-113 |
| TC-143 | Release checklist (load, client performance, accessibility manual check, restore drill, legal review AS-011, version/changelog/tag consistency) complete with evidence before tagging | manual | `[PROPOSED]` | IU-132 |

## 14.4 Requirements coverage

Every Must FR is covered by at least one TC (Appendix A). Should/Could UI
features (e.g. FR-058 print view, FR-093 create plan from calendar day,
FR-144 help pages) are covered only indirectly or manually.

## 14.5 Recommendations `[RECOMMENDATION]`

1. Add a small browser E2E suite (TC-104) for the offline round trip and the
   role-based navigation; it is the main uncovered integration seam
   (IndexedDB ↔ SW ↔ API).
2. Enforce the decided NFR-PERF-005/007 targets before each release (TC-126,
   TC-127; IU-128, IU-129).
3. Add the accessibility gate (TC-105, IU-126) for the decided WCAG 2.2 AA target.
4. Add a regression test for each Major finding before fixing it (TC-101..103).
