# 15. Implementation Plan

The product is implemented. This chapter therefore (1) maps the as-built
system to epics so that changes can be located, (2) records the delivery
history, (3) defines the remaining work as implementation units (IUs) ready
for developers or AI coding agents, and (4) provides the agent context and
prompt pattern.

## 15.1 Delivery history (as built)

| Phase | Content | Source | Status |
|---|---|---|---|
| 0 | Monorepo, shared packages, Fastify skeleton, CI | backend-plan §11 | done |
| 1 | Auth: invitation-based registration, JWT, refresh rotation, superadmin | backend-plan | done |
| 2 | Full Prisma data model, migrations, seed | backend-plan | done |
| 3 | Generic sync API with conflict rules and tenant scoping | backend-plan | done |
| 4 | Frontend wired to backend (login, sync, user management) | backend-plan | done |
| + | Superadmin console, GDPR export/erasure, security hardening rounds | backend-plan §13–15 | done |
| + | Club modules, comments, legal info, DSV7/8 import, multi-roles & referees, qualifications, push/announcements/parents, plan cycles/load/attendance, group trainers/audit log, TOTP MFA, manual required times, job scheduler | `docs/Plans/*` | done |
| 5 | Load tests of sync API | backend-plan §12 | done (Dec 2026); findings open → IU-101, IU-103 |
| + | CSV export of results and attendance (brainstorm 6.3, phase 4 partially) | PR #178, `docs/future-features-brainstorm.md` | done (Dec 2026) |
| 6 | Optional extensions (real-time sync etc.) | backend-plan | not started `[DEFERRED]` |

## 15.2 Epic map (as built → code)

| Epic | Capability | FRs | Main code paths |
|---|---|---|---|
| EP-01 | Access & account | FR-001..FR-017 | `apps/api/src/modules/auth`, `mfa`, `auth/*`, `mail/*`; `apps/web/js/modules/authScreens.js`, `profile.js`, `mfa.js`, `state.js`, `apiClient.js` |
| EP-02 | Platform operation | FR-020..FR-025 | `modules/invitations`, `modules/jobs`; `apps/web/admin/*` |
| EP-03 | Club administration | FR-030..FR-039 | `modules/invitations`, `auth`, `clubLegalInfo`, `auditLog`, `db/clubAdmins.ts`; `userManagement.js`, `clubForm.js`, `auditLog.js`, `info.js` |
| EP-04 | Athletes & groups | FR-040..FR-043 | `athletes.js`, `athleteRequiredTimes.js`; sync stores |
| EP-05 | Training planning | FR-050..FR-061 | `plans.js`, `setEditor.js`, `templates.js`, `sectionTemplates.js`, `catalog.js`, `planCycles.js`, `planLive.js`, `planPdfExport.js`, `planTransfer.js`, `libraryTransfer.js`, `comments.js`; `sync.comments.ts` |
| EP-06 | Sessions & action items | FR-065..FR-069 | `sessions.js`, `actionItems.js`, `sync.athleteScope.ts` |
| EP-07 | Competitions | FR-070..FR-081 | `competitions.js`, `competition*.js`, `requiredTime*.js`, `stopwatch.js`, `resultsImport/*`, `resultsImportUI.js` |
| EP-08 | Performance & statistics | FR-085..FR-089 | `times.js`, `stats.js`, `attendanceStats.js`, `trainingLoad.js`, `attendanceOverview.js`, `dashboard.js`, `charts.js` |
| EP-09 | Calendar | FR-090..FR-093 | `calendar.js`, `calendarEvents.js`, `calendarEntries.js`, `teamFilter.js` |
| EP-10 | Communication & parents | FR-095..FR-099 | `announcements.js`, `push.js`, `parentView.js`; `modules/push`, `modules/parents`, `sync.announcementNotify.ts`, `push/*` |
| EP-11 | Qualifications | FR-105..FR-109 | `modules/qualifications`, `jobs/notifyExpiringQualifications.ts`, `qualifications.js` |
| EP-12 | Referees | FR-110..FR-113 | `modules/referees`, `kampfrichter.js`, `competitionReferees.js` |
| EP-13 | Offline & sync | FR-120..FR-129 | `db.js`, `syncClient.js`, `syncQueue.js`, `sw.js`, `swUpdate.js`; `modules/sync/*`; `packages/sync-protocol` |
| EP-14 | Privacy | FR-130..FR-135 | `auth.service.ts`, `profile.repository.ts`, `jobs/erasure.*`, `jobs/*Anonymization*`, `profile.js` |
| EP-15 | Cross-cutting UI | FR-140..FR-146 | `i18n*`, `views.js`, `viewPicker.js`, `router.js`, `shell.js`, `demoMode.js`, `help/` |
| EP-16 | Background jobs | FR-150, FR-151 | `jobs/scheduler/*` |

## 15.3 Definition of Ready / Done

**Ready:** objective, boundaries, completion criterion defined; all referenced
IDs exist; no blocking `[OPEN]` item in scope; acceptance tests specified.

**Done:**
- Listed acceptance tests implemented and passing in CI; no regressions.
- `npm run lint`, `npm test`, `cd apps/api && npm run typecheck`, and for DB
  changes `npm run test:integration` pass.
- Changes limited to declared modules (deviations justified in report).
- Authorization changes include tests for denied cases.
- Migrations committed; `CACHE_VERSION` bumped for shipped web changes until
  IU-124 is done; afterwards it is set only by `scripts/sync-version.mjs` at
  release (plan rule R-2).
- This specification updated (affected chapters, Appendix A, Appendix C) and
  German user docs (`docs/handbuch.md`) adjusted when behaviour changes.

## 15.4 Backlog implementation units

Order, waves, write sets, dependencies and test-first sequences are defined in
the implementation plan `docs/implementation-plan/` (plan v1.1, validated
`plan.json`); it is the authoritative execution order. The table below lists
scope and references.

| IU | Title | Prio | Status | Blocking OQ | Refs |
|---|---|---|---|---|---|
| IU-101 | Prevent lost updates in concurrent sync writes | Must | Done (v1.22) | — | NFR-REL-002, RISK-001, TC-101 |
| IU-102 | Keep ≥1 admin on account self-deletion | Must | Ready | — | BR-013, FR-132 AC5/AC6, Q-M04, OQ-006, TC-102 |
| IU-103 | Initial pull not throttled for shared IPs / large clubs | Should | Ready | — | NFR-SEC-006, Ch. 9.4, RISK-002, OQ-004, TC-103 |
| IU-104 | Remove legacy `User.role` column | Should | Ready | — | Ch. 7.11 |
| IU-105 | Clean user references in groups/sessions on purge | Should | Done (v1.22) | — | Ch. 8.6 |
| IU-106 | Browser E2E smoke suite (Chromium, Firefox, WebKit) | Should | In progress (harness and specs local; CI proof TC-141 pending) | — | TC-104, NFR-COMP-001 |
| IU-126 | Accessibility gate (axe) and manual release checklist | Should | Ready | IU-106 | NFR-A11Y-002, NFR-A11Y-003, TC-105 |
| IU-127 | Unsupported-browser notice and accessibility statement | Should | Ready | — | FR-149, FR-152, NFR-COMP-001, TC-124, TC-125 |
| IU-128 | Load test: normal-peak scenario, thresholds and reference measurement | Should | Ready | IU-124 | NFR-PERF-005, NFR-PERF-009, NFR-PERF-010, NFR-SCAL-003, RISK-013, TC-126 |
| IU-129 | Client performance checks (throttled E2E) | Could | Ready | IU-106 | NFR-PERF-007, TC-127 |
| IU-130 | Health data minimisation (labels, hints, absence reason, admin notice, privacy sentence) | Must | Ready | — (coordinate privacy text with IU-117) | FR-153, FR-065 AC3, FR-069, FR-035 AC5, BR-043, NFR-PRIV-007, RISK-007, TC-128 |
| IU-107 | Monitoring and alerting baseline (operations) | Should | Ready | — | NFR-OPS-001, NFR-OPS-002, RISK-004, Q-M05, TC-118 |
| IU-123 | In-app security alerts and log hygiene | Should | Ready | — | NFR-OPS-001, NFR-OPS-002 (f), TC-119 |
| IU-108 | Remove remaining review markers from comments | Could | Ready | — | NFR-MAINT-006 |
| IU-109 | Generate OpenAPI document from Zod schemas | Could | Ready | — | NFR-MAINT-009, Ch. 9.6, Q-m05, TC-120 |
| IU-124 | Release versioning, CHANGELOG and "What's new" | Should | Ready | — | NFR-MAINT-007, FR-148, TC-122 |
| IU-125 | Client version header, minimum version and payload compatibility | Must | Ready | IU-124 | FR-147, NFR-MAINT-008, BR-042, RISK-010, TC-121, TC-123 |
| IU-110 | Validate remaining soft references on push | Should | Done (v1.23) | — | Q-m07 |
| IU-111 | Lenex result import parser | Won't (this release) | Deferred | — (OQ-001 decided: deferred) | FR-080, `[DEFERRED]` |
| IU-112 | Fix documentation drift | Should | Done (v1.22) | — | Appendix D |
| IU-113 | Calculated PB per course (competition results only) | Should | Ready | — | BR-024, FR-085, FR-089, FR-099, OQ-011, Q-m03, TC-115 |
| IU-114 | Require current password (and second factor if MFA is on) for account deletion | Must | Done (v1.22) | — | FR-132 AC3, Q-M06, OQ-017, TC-106 |
| IU-115 | Warn and confirm before deletion discards unsynced changes | Should | Ready | — | FR-132 AC4, Q-m11, OQ-018, TC-107 |
| IU-116 | Athletes see only their own results | Must | Done (v1.22) | — | FR-085, FR-089, BR-017, OQ-015, Q-m10, TC-108 |
| IU-117 | Audit CSV exports and extend the privacy notice | Should | Ready | — | FR-146 AC2, FR-035 AC3/AC4, API-113, OQ-016, OQ-019, OQ-020, RISK-012, TC-109, TC-110 |
| IU-118 | Enforce 6-month retention for soft-deleted rows, invitations and tokens | Should | Ready | — | NFR-PRIV-002, BR-037, OQ-014, TC-111 |
| IU-119 | Off-site encrypted backups and restore test | Must | Done (v1.22) | — | NFR-AVAIL-002, NFR-AVAIL-003, AS-009, RISK-009, Q-M03, TC-117 |
| IU-120 | Notification recipients and announcements for parents/referees | Should | Ready | — | FR-097, FR-100, BR-038, BR-039, OQ-012, RISK-011, TC-112, TC-113 |
| IU-121 | Push settings per notification type | Should | Ready | — | FR-101, BR-040, API-115, API-116, TC-114 |
| IU-122 | Club setting for early-warning thresholds | Could | Ready | — | FR-102, BR-041, API-117, API-118, TC-116 |
| IU-131 | Agent context file and gate script | Should | Done (v1.22) | — | Ch. 15.6, Q-I02, NFR-MAINT-004, TC-129 |
| IU-132 | Release verification (load, client performance, accessibility manual check, restore drill, AS-011 gate, tag) | Must | Ready | — | NFR-PERF-005, NFR-PERF-007, NFR-A11Y-002, NFR-AVAIL-002, AS-011, TC-143 |

The dependency graph and the eight execution waves are in the implementation
plan (§4.3, §4.4).

### IU-101 Prevent lost updates in concurrent sync writes — Status: Ready · Spec v1.0 · EP-13

| # | Field | Content |
|---|---|---|
| 1 | Objective | An update/delete event shall be applied only if, at commit time, the server row is not newer than the event's `clientUpdatedAt`; otherwise it yields `conflict` (LWW stores) or insert-as-new (`results`) exactly as BR-005/BR-006 define for the sequential case. |
| 2 | Requirements | FR-124, NFR-REL-002, BR-005, BR-006 |
| 3 | Architecture | Sync module; decision stays in `packages/sync-protocol` (`resolveConflict`); atomicity in the gateway transaction (`applyAndMarkProcessed`). ADR-007. |
| 4 | Modules | modify `apps/api/src/modules/sync/sync.gateway.ts`, `sync.service.ts`, `sync.gateway.memory.ts`; tests in `apps/api/test/sync`, `test-integration/syncGateway.integration.test.ts`, `test-load/syncLoad.load.test.ts` |
| 5 | Data | No schema change. Uses `updatedAt`. |
| 6 | API | API-060 response contract unchanged. |
| 7 | Rules | BR-005, BR-006, BR-008 |
| 8 | Validation | Unchanged guard chain (Ch. 11.3). |
| 9 | Errors | Lost race → `conflict` with current `serverVersion` (redacted for athletes), not `error`. |
| 10 | Security | Row lookup inside the transaction must stay `clubId`-scoped. |
| 11 | Behaviour | (1) In the transaction lock the target row (`SELECT … FOR UPDATE` by id + clubId) or use a conditional update on `updatedAt`. (2) Re-run `resolveConflict` against the locked row. (3) Apply or return conflict/insert-as-new. (4) Write ledger entry only when applied. |
| 12 | Tests | TC-135 (in-memory double); TC-101 (new integration test with two concurrent transactions; extend load scenario "concurrent edits" to assert that the stored version equals the newest applied event); existing TC-011, TC-014, TC-018 stay green. |
| 13 | Dependencies | none |
| 14 | Boundaries | In: sync gateway/service. Out: client changes, new strategies. Must not change: wire schemas, guard order, ledger semantics for idempotent retries. |
| | Completion criterion | CI green incl. integration + smoke load; new test fails on baseline and passes after the change; `full` load profile shows `applied` only for non-stale edits. |
| | Fixed decisions | PostgreSQL row lock or conditional update; no optimistic version column; no change to `ConflictStrategy` set. |
| | Developer discretion | Lock vs. conditional update; helper structure; in-memory gateway emulation approach. |
| | Open items | none |

### IU-105 Clean user references in groups/sessions on purge — Status: Ready · EP-14

| # | Field | Content |
|---|---|---|
| 1 | Objective | When the purge job hard-deletes a user, remove the user ID from `Group.trainerIds` and `TrainingSession.coachIds` in that club and bump `updatedAt` so clients receive the change. |
| 2 | Requirements | FR-133, NFR-PRIV-002 |
| 3 | Architecture | Erasure repository (Prisma + memory), purge job; ADR-010 |
| 4 | Modules | modify `apps/api/src/jobs/erasure.repository.ts`, `erasure.repository.memory.ts`, `purgeExpiredDeletions.ts` |
| 5 | Data | ENT-Group.trainerIds, ENT-TrainingSession.coachIds; no migration |
| 11 | Behaviour | Within the purge transaction for a user: `array_remove` (or equivalent) on both arrays for rows of the user's club; rows changed get new `updatedAt`. |
| 12 | Tests | TC-131: extend `test/jobs/purgeExpiredDeletions.test.ts` and `test-integration/profileErasure.integration.test.ts` |
| 14 | Boundaries | Must not change: tombstone behaviour, order of purge steps for other entities. |
| | Completion criterion | Tests prove IDs removed and pull delivers updated group/session; CI green. |
| | Fixed decisions | Done inside existing purge job; no new job. |
| | Developer discretion | SQL vs. Prisma array operations. |
| | Open items | none |

### IU-110 Validate remaining soft references on push — Status: Ready · EP-13

| # | Field | Content |
|---|---|---|
| 1 | Objective | Reject sync events that reference athletes (session attendance), templates (plan cycles) or required-time sets (`manualRequirements.sourceSetId`) not existing in the requester's club. |
| 2 | Requirements | NFR-SEC-001, FR-056, FR-065, FR-075 |
| 4 | Modules | modify `apps/api/src/modules/sync/sync.foreignKeys.ts`; tests (TC-132) in new `test/sync/sync.foreignKeys.nested.test.ts` |
| 9 | Errors | `foreign_entity` per event |
| 11 | Behaviour | Add `nested` refs: `sessions.attendance[].athleteId → athletes`, `planCycles.weeks[].days[].templateId → templates`, `competitions.manualRequirements.sourceSetId → requiredTimeSets` (nullable). |
| 14 | Boundaries | Consider existing data: soft-deleted referenced rows must not make historic sessions unpushable — **decision:** only active rows count, same as existing refs; behaviour for historic attendance of deleted athletes must be tested. **Owner decision 2026-12-15 (v1.23):** a reference to a soft-deleted row is rejected (`foreign_entity_missing`); this applies to the three nested references added here, so a historic session whose attendance contains a since-deleted athlete can no longer be pushed unchanged. Existing refs keep their behaviour (they still accept soft-deleted targets); aligning them is a separate change. Must not change: existing refs. |
| | Completion criterion | New positive/negative tests pass; CI green. |
| | Fixed decisions | Reuse `FOREIGN_KEY_REFS` mechanism. |
| | Developer discretion | Extractor helpers. |
| | Open items | none |

### Compact IU definitions

| IU | Objective | Modules | Completion criterion | Fixed decisions / notes |
|---|---|---|---|---|
| IU-102 | Apply BR-013 to `DELETE /api/me`: after password/second-factor check (IU-114), take the per-club lock and refuse with 409 `last_admin` if no other active admin remains; new optional env `OPERATOR_CONTACT_EMAIL`, returned as `operatorContactEmail` in `GET /api/me` and in the 409 body; deletion dialog pre-checks via API-041 and shows the hint instead of the password step | `auth.service.ts`, `auth.route.ts`, `db/clubAdmins.ts`, `env.ts`, shared-types (`User`, error body), `profile.js`, i18n | TC-102 passes; TC-019 and existing `last_admin` tests green | Reuse the existing role-change lock and `LastAdminError`; only active accounts count, invitations do not; server order: auth → last-admin → soft delete; implement together with IU-114 (same endpoint and dialog); no club-closing function (deferred, manual by operator) |
| IU-103 | Per-user rate limiting for authenticated requests: key generator verifies the bearer token and uses `sub` (fallback IP); route-specific limits for sync pull (600/min) and push (120/min); 100/min for other authenticated routes; additional per-IP ceiling 3 000/min for authenticated traffic | `plugins/security.ts`, `sync.route.ts`, shared auth helper | TC-103 passes (load profile `smoke` in CI, `full` manually); existing rate-limit tests adjusted | In-memory store (single instance); page size 200 unchanged; unauthenticated limits unchanged |
| IU-104 | Drop `User.role`; read/write only `roles` | `schema.prisma` + migration, auth/invitation repos, scripts, seed | No reference to `.role` on users; migration applied in CI | Run after IU-105 and IU-102 (shared role reads in `clubAdmins.ts`); first step of the migration chain IU-104 → IU-121 → IU-122 |
| IU-106 | Playwright suite for login, offline edit, reconnect, second device, role navigation; projects `chromium`, `firefox`, `webkit`; CI job starts the API against the CI PostgreSQL service with `SEED_CONFIRM=yes-demo-data npm run prisma:seed -w @lane1/api` and serves `apps/web` statically on the same origin as the API (proxy) | new `e2e/` workspace, `.github/workflows/ci.yml` | Runs in CI with `--trace off` on all three engines | Uses pre-installed Chromium locally; CI installs Firefox/WebKit via the pinned Playwright version |
| IU-126 | Add `@axe-core/playwright` scans (TC-105 screen list and rule tags) to the IU-106 suite; fail on critical/serious, upload a report of moderate/minor; record the first run's findings as backlog items in `docs/todo.md`; add `docs/accessibility-checklist.md` (keyboard-only walk-through, NVDA + Firefox, VoiceOver + iOS Safari, real-iPhone smoke incl. installed PWA and Web Push) and reference it from the release steps (IU-124) | `e2e/`, `docs/` | TC-105 automated part green or findings recorded; checklist exists | Fixing existing violations is separate backlog work; the gate starts with an explicit, dated baseline list of known violations so CI stays green; no UI redesign in this IU |
| IU-127 | `js/browserCheck.js` loaded as classic script before `app.js` (plus `nomodule` fallback) testing ES modules, IndexedDB, Service Worker, `fetch`, `crypto.randomUUID`; static DE/EN notice with the supported-browser list; accessibility statement section in `info.js` (DE/EN i18n keys) reachable from login and SCR-006, showing target, exceptions, known limitations, review date and `operatorContactEmail` | `apps/web/index.html`, `js/browserCheck.js`, `js/info.js`, `js/i18n/*` | TC-124, TC-125 pass; i18n key parity test green | No user-agent sniffing; optional features stay feature-detected |
| IU-128 | Add scenario `normal-peak` to `apps/api/test-load` (20 concurrent devices from the `full` data set: login, ordinary reads, pull pages, push batches of 200, one complete initial sync measured end to end) with p95 checks for each NFR-PERF-005 target (new env thresholds `LOAD_MAX_LOGIN_P95_MS`, `LOAD_MAX_READ_P95_MS`, `LOAD_MAX_INITIAL_SYNC_MS` beside the existing push/pull ones); stress scenarios assert NFR-PERF-010 (no failures except retried 429/503, no lost/duplicate events, max ≤ 30 s); `npm run test:load:release` presets `LOAD_PROFILE=full` and all thresholds; run once on a 2 vCPU / 4 GB host and record the result in NFR-PERF-004 and the release checklist (IU-124) | `apps/api/test-load`, `apps/api/package.json`, `docs/` release checklist | Scenario and thresholds implemented; reference measurement recorded; TC-126 passes, or each missed target is recorded as a new performance finding/IU with the measured value | No production code changes in this IU; CI keeps `smoke` without thresholds |
| IU-129 | Playwright perf spec in the IU-106 suite: seed the full club data set (`full` profile generator) via the API and an initial sync, emulate 4× CPU throttling (CDP `Emulation.setCPUThrottlingRate`), measure offline start→interactive dashboard, view switch/plan open and live-mode input latency (`performance.mark` hooks in `app.js`/live modes) over 20 runs; separate npm script, not in the CI gate | `e2e/`, minimal `performance.mark` calls in `apps/web/js` | TC-127 runs and reports; targets met or misses recorded as findings | Chromium only (throttling via CDP); no UI changes |
| IU-130 | Relabel category `verletzung` (refdata.js + i18n DE/EN); add hint component under the four free-text fields; add optional `absenceReason` to `AttendanceRecordSchema` (`z.enum(['excused','unexcused','unspecified']).nullable().default(null)`) with server normalisation for present records; session form select for absent athletes (default `unspecified`); show reason in athlete detail; add CSV column; one-time admin review notice; privacy sentence (FR-035 AC5) in `legal.*`, bumping `PRIVACY_NOTICE_VERSION` if IU-117 already shipped; payload fixture for the old record shape (IU-125) | `packages/shared-types/src/entities.ts` (incl. normalisation), `apps/web/js/refdata.js`, `apps/web/js/modules/{sessions,athletes,actionItems,csvExports,info}.js`, `i18n/*` | TC-128 passes; existing tests and i18n parity green | `absenceReason` normalisation lives in the shared Zod schema (transform), not in `sync.service.ts`; no change to statistics or early warning; no automatic change of existing data; no consent feature |
| IU-107 | `npm run alert -- --subject --body` CLI using the existing mailer and `OPERATOR_ALERT_EMAIL`; cron scripts for certificate expiry (< 14 d) and disk usage (> 80 %); backup script (IU-119) calls the alert CLI on failure; `pm2-logrotate` set to daily/14 files; deployment guides: external uptime check (every 5 min, content check `status`/`jobs` = ok), alert setup, monthly uptime review | `apps/api` (alert CLI), `scripts/`, `docs/deployment/*.md`, `env.ts` | TC-118 passes; runbook documented | E-mail only; no central logging; uptime service chosen per installation |
| IU-123 | API alert service: on audit actions `auth.refreshTokenReuse`, `auth.mfaLocked` and on > 20 `auth.loginFailed` per rolling hour installation-wide, send an e-mail to `OPERATOR_ALERT_EMAIL`, throttled to one per type per hour (in memory), IDs only; pino configuration with redaction (authorization header, bodies, query strings with tokens) and request serializer limited to method/path/status/duration/IP; replace e-mail addresses in job failure messages (`notifyExpiringQualifications`) and other log lines by user IDs; startup warning if `OPERATOR_ALERT_EMAIL` unset in production | `auditLog.service.ts` (hook), new `alerts` module, `app.ts` (logger options), `jobs/notifyExpiringQualifications.ts`, `env.ts` | TC-119 passes; existing tests green | Alert failures never fail the triggering request; throttle per instance |
| IU-108 | Rewrite comments containing review references | repo-wide, no behaviour change | `check-review-markers.sh` against repo root clean | Comments only |
| IU-109 | Produce OpenAPI 3.1 from the Zod schemas and the Fastify route table (e.g. via `zod` JSON-schema export) with script `npm run openapi -w @lane1/api` writing `docs/api/openapi.json`; CI step regenerates and runs `git diff --exit-code` | `apps/api` build script, `.github/workflows/ci.yml`, `docs/api/` | TC-120 passes | Internal only: not served, no Swagger UI; no change to route behaviour |
| IU-124 | Set the root `package.json` version as the single release version; `scripts/sync-version.mjs` writes `apps/web/js/version.js` (`export const APP_VERSION`) and `sw.js` `CACHE_VERSION = 'lane1-vX.Y.Z'`; CI check for equality; `/health` adds `version` (read from root `package.json` at start); profile footer shows version; `releaseNotes.js` (version → DE/EN bullet list) and one-time admin dialog with `localStorage['lane1-seen-version']`; create `CHANGELOG.md`; document the release steps (bump, sync-version, changelog, tag `vX.Y.Z`, deploy) in the deployment guide | root `package.json`, `scripts/`, `apps/web/js/{version,releaseNotes,profile}.js`, `sw.js`, `health.route.ts`, `docs/deployment/*.md` | TC-122 passes | No dialog for non-admins; no server-side storage of seen versions |
| IU-125 | Web: add `X-Client-Version` to every API call; on 426 pause sync, keep outbox, call `registration.update()`, show blocking reload banner (DE/EN). API: `clientVersion` plugin compares SemVer against `MIN_CLIENT_VERSION` (env, optional) before routing, exempts `/health` and `POST /auth/refresh`, answers 426 `client_outdated {minVersion}`; sync push strips unknown fields (Zod `.strip()` for entity payloads only) and logs store/field names; payload fixtures per release under `packages/sync-protocol/test/fixtures/<version>/` with a test that validates and applies them; document the additive-change rule in CONTRIBUTING/README | `apps/web/js/{apiClient,syncClient,swUpdate}.js`, `apps/api/src/plugins/clientVersion.ts`, `config/env.ts`, `sync.service.ts`, `packages/sync-protocol` | TC-121, TC-123 pass; existing sync tests green | Request schemas outside sync push stay `.strict()`; no URL versioning |
| IU-111 | Lenex parser feeding the existing import runner | `apps/web/js/resultsImport/lenexParser.js` | Parser tests with sample files; UI accepts `.lef/.lxf` | `[DEFERRED]` 2026-12-13 (OQ-001): future development; to be refined (test files, scope, formats, mapping rules) when a club needs it |
| IU-112 | Align German docs with code (Appendix D, D-01..D-05) | `README.md`, `docs/Plans/backend-plan.md`, code comment in `sync.permissions.ts` | Each listed discrepancy resolved | Code is authoritative unless owner decides otherwise |
| IU-113 | Move PB logic into a shared function (e.g. `packages/shared-types` or a new small package) implementing BR-024; use it in times view, competitions, live mode, dashboard, CSV export and the server-side parent overview; stop writing and reading `isPB`; remove the manual PB checkboxes | `swimTime.js`, `times.js`, `competitions.js`, `competitionLive.js`, `dashboard.js`, `csvExports.js`, `resultsImport/importRunner.js`, `parents.overview.repository.ts`, shared package, `sw.js` | TC-115 passes; TC-045, TC-046, TC-023 adjusted and green | `isPB` stays in schema and sync payloads (not removed, not written); no migration |
| IU-114 | `DELETE /api/me` verifies `currentPassword`, then the second factor if MFA is enabled, before soft delete; profile dialog adds a password field and, for MFA users, a code field (TOTP or recovery code) and shows errors inline | `packages/shared-types` (request schema), `auth.route.ts`, `auth.service.ts`, `apiClient.js`, `profile.js`, i18n | TC-106 passes; existing erasure tests (TC-019) green; audit `user.deletionRequested` unchanged | Password check as API-012; second factor checked exactly like MFA disable (`requireOwnSecondFactor` in `mfa.service.ts`, request schema with `atMostOneSecondFactor`); password before code; a used recovery code is consumed; combine with IU-102 if done together |
| IU-115 | Before `DELETE /api/me`, run sync if changes are pending; if `pendingSyncCount() > 0` afterwards, show count and require explicit confirmation | `profile.js`, i18n (reuse wording of `topbar.logoutPendingSync*`) | TC-107 passes | Reuse the logout pattern in `app.js` `handleLogoutClick`; confirmation is part of the same dialog flow, before the server call |
| IU-116 | Add a `results` case to `scopeChangeForAthlete` (own `athleteId` only, tombstones unchanged); times view hides the athlete filter for athlete-scoped users; one-time client cleanup removes other athletes' results already stored on athlete devices (e.g. clear the `results` store and its cursor once after the update) | `sync.athleteScope.ts`, `times.js`, `db.js`/`syncClient.js`, `sw.js` (`CACHE_VERSION`) | TC-108 passes; TC-011, TC-015 green | Scoping only for accounts with `athlete` and without staff role (BR-017); writes stay own-only; no change for trainers/admins |
| IU-117 | New endpoint API-113 (audit `export.csv`); `downloadCsv` receives kind and filter, calls API-113 first and downloads only on success; export buttons disabled while offline; approved privacy paragraph and backup sentence (FR-035 AC3) in `legal.*` (DE/EN); `PRIVACY_NOTICE_VERSION` and a one-time update notice with link to "Legal & privacy"; audit log UI label for the new action | `auditLog` module + new route, shared-types schema, `csv.js`, `times.js`, `sessions.js`, `attendanceOverview.js`, `i18n/*`, `info.js`, `app.js` (notice), `sw.js` | TC-109, TC-110 pass; TC-046 green | No offline queue; all roles audited; filter stored as IDs/dates only; consent version unchanged (FR-130) |
| IU-118 | Extend the daily purge job: hard-delete rows with `deletedAt` older than 180 d (creating a tombstone with the purge time), invitations and refresh/password-reset tokens expired, used or revoked more than 180 d ago; configurable via env with 180 d as maximum default | `jobs/*`, `jobs/scheduler/schedule.ts`, `config/env.ts`, repositories | TC-111 passes; job health stays `ok` | Retention limit 180 d (owner decision); audit log keeps 365 d; tombstones keep their own 180 d after creation |
| IU-119 | Backup script (replaces the bare cron line): `pg_dump` → encrypt with the operator's public key (`age` recommended) → upload via SFTP/rsync → delete local and remote copies older than 30 days → non-zero exit and error log on failure; deployment guides updated (all hosters) with an off-site example, key handling and a restore runbook with drill log template | `scripts/` (new backup script), `docs/deployment/*.md` | TC-117 passes; first restore drill documented within 24 h | Private key never on the server; storage in the EU at a different provider/data centre; 30-day retention; privacy sentence is delivered by IU-117; failure alerting comes with IU-107 |
| IU-120 | Rewrite recipient selection for announcements (BR-038) and session reminders (BR-039); new API-114 feed with parent/referee scoping; announcements section in parent view; new referee screen SCR-042; push URLs per role (parent view / SCR-042) | `announcementRecipients.repository.ts`, `sessionReminder.repository.ts`, `db/clubStaff.ts`, new announcements feed route + service, `parentView.js`, new `announcementFeed.js`, `views.js`/navigation, i18n, `sw.js` | TC-112, TC-113 pass; TC-024 green | Parent links follow BR-025 (under 18, missing birthdate = effective); read-only, no comments; online only; no sync access for parents/referees |
| IU-121 | `User.pushPreferences` (migration, default `{}`); API-115/116; filter in `sendPushToUsers` by type (all four push call sites pass their type); settings section in "My profile" | `schema.prisma` + migration, shared-types, `push/sendToUsers.ts` and callers (announcements, session reminders, referees, qualifications), `profile.js`, i18n | TC-114 passes; existing push tests green | Push only; e-mails unaffected; per user, all devices; default on |
| IU-122 | Club columns + migration; API-117/118 with validation and audit; settings section with reset in the Statistics screen; client caches values (e.g. IndexedDB meta) and `flagLowAttendance` takes thresholds as parameters | `schema.prisma`, new club settings route/service, shared-types, `modules/stats.js`, `modules/attendanceStats.js`, `db.js`, i18n | TC-116 passes; existing attendance tests green | Only the two thresholds configurable; per club; trainers and admins |
| IU-131 | `CLAUDE.md` with spec location and ID scheme, stack, commands, Ch. 7.12 constraints, DoD and the plan's shared-file rules; root script `npm run gate` (lint → test → API typecheck → integration tests); `scripts/check-agent-context.mjs` verifies that every listed command exists | `CLAUDE.md`, root `package.json`, `scripts/` | TC-129 passes in CI | Content per Ch. 15.6 |
| IU-132 | Run `test:load:release` and the perf spec on the release candidate (2 vCPU / 4 GB), the manual accessibility checklist and a restore drill; confirm the AS-011 legal review; make version, CHANGELOG, tag and spec change log consistent | `docs/release-checklist.md`, `CHANGELOG.md` | TC-143 complete with evidence; tag created | Tag only after AS-011 passed |

## 15.5 Implementation prompt pattern

```markdown
# Task IU-xxx — <title>

**Authoritative source:** docs/specification (spec version 1.21). If this prompt
conflicts with the specification, the specification wins — report the conflict.

**Read first:** docs/specification/07-architecture.md §7.12; IU-xxx in
15-implementation-plan.md; the FR/BR/API/ENT/TC IDs listed in the IU.

**Scope:** only the modules listed in the IU. Do not modify anything under
"Must not change".

**Working method:** inspect existing code and follow its conventions; write the
listed tests first; implement; run `npm run lint`, `npm test`,
`cd apps/api && npm run typecheck` (and `npm run test:integration` for DB work).

**Stop and ask instead of guessing** if an ID is missing or contradictory, an
[OPEN] item affects the work, or the change needs files outside scope.

**Done when:** the IU completion criterion holds.

**Report:** files changed; tests added/results; deviations with reasons;
spec ambiguities found; follow-up suggestions (not implemented).
```

## 15.6 Agent context (repository rules)

A short context file for coding agents (`CLAUDE.md`) does not exist yet; it is
created by IU-131 with this content:

- Spec location and ID scheme (this folder).
- Stack: Node ≥22.9, TypeScript, Fastify 5, Prisma 5/PostgreSQL 16, Zod 4;
  web = vanilla JS ES modules, no build.
- Commands: `npm install`; `npm test`; `npm run lint`;
  `cd apps/api && npm run typecheck`; integration/load tests need an empty
  PostgreSQL (`docker compose up -d postgres`, `npx prisma migrate deploy`).
- Rules: Ch. 7.12 constraints 1–12; no secrets; no new runtime deps without
  approval; no disabling tests; migrations only via Prisma; bump
  `CACHE_VERSION`; i18n keys in both languages; comments in German, no review
  references (project convention).
