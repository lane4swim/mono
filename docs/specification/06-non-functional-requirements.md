# 6. Non-Functional Requirements

Numbers are only stated where the code or a measurement defines them. Where
the project has not set a target, the requirement carries an `[OPEN]`
reference instead of an invented value.

## 6.1 Performance (PERF)

| ID | Requirement | Measurement | Status |
|---|---|---|---|
| NFR-PERF-001 | A push request shall accept up to 500 events; the client sends ≤200 per request. | Schema `SyncPushRequestSchema` (max 500), `PUSH_BATCH_SIZE` 200 | `[CONFIRMED]` |
| NFR-PERF-002 | A pull page shall contain at most 200 changes. | `PULL_PAGE_SIZE` | `[CONFIRMED]` |
| NFR-PERF-003 | Push pre-loads the idempotency ledger and existing records per batch with one query per store instead of per event. | Code review, `sync.service.ts` | `[CONFIRMED]` |
| NFR-PERF-004 | Reference load (profile `full`: 10 clubs, 200 devices, 4 vCPU, PostgreSQL 16 on same host, Prisma pool 9) measured Dec 2026: steady push 200×100 events p95 19.3 s at ~1 100 events/s; max batches 20×500 p95 9.2 s; cold-start pull 200 devices × ~23 000 rows p95 2.5 s per page; pull while pushing p95 185 ms (pull) / 6.8 s (push); API event-loop delay p99 < 20 ms (≈120 ms during mass cold pull); RSS < 550 MB. These are **baseline observations, not targets**. | `apps/api/test-load`, `docs/Plans/backend-plan.md` §12 | `[CONFIRMED]` (measured) |
| NFR-PERF-005 | **Decided 2026-12-13 (owner, not yet implemented):** at the *normal peak* of the reference workload (NFR-SCAL-003: 10 % of devices = 20 devices pushing/pulling concurrently) on the reference hardware (NFR-PERF-009), p95 shall be: ordinary API requests (excluding login) ≤ 500 ms; login incl. password hashing ≤ 1.5 s; pull page (200 changes) ≤ 1 s; push batch (≤ 200 events) ≤ 3 s; complete initial sync of a new device (~23 000 rows) ≤ 60 s. Enforced via `LOAD_MAX_PUSH_P95_MS=3000`, `LOAD_MAX_PULL_P95_MS=1000` and the new normal-peak scenario (IU-128). Whether the current system meets them on the reference hardware is not yet measured (RISK-013). | Load test `full`, scenario `normal-peak` (TC-126) | `[CONFIRMED]` decision |
| NFR-PERF-009 | Reference hardware (decided 2026-12-13): one VPS with 2 vCPU and 4 GB RAM, PostgreSQL 16 on the same host (matches the Hetzner CX22 class of Ch. 13). Raspberry Pi, macOS and Codespaces deployments are best effort without targets. | — | `[CONFIRMED]` decision |
| NFR-PERF-010 | Stress behaviour (decided 2026-12-13): with all 200 devices of the reference workload pushing or doing a cold pull at the same time, there is no latency target, but no request may fail (other than 429/503 with `Retry-After`, which the client retries), no data may be lost or duplicated, and no single request may exceed 30 s. | Load test `full`, existing scenarios (TC-018, TC-126) | `[CONFIRMED]` decision |
| NFR-PERF-006 | No single push request shall exceed the reverse proxy read timeout (Nginx default 60 s). Worst observed: 32 s. | Load test max | `[CONFIRMED]` (observed) |
| NFR-PERF-007 | Client responsiveness (decided 2026-12-13, IU-129): on the reference device — a mid-range Android phone about 3–4 years old, emulated in the E2E suite as Chromium with 4× CPU throttling and the full club data set (~23 000 rows) in IndexedDB — start from cache to an interactive dashboard while offline ≤ 3 s; view switch or opening a plan ≤ 1 s; input feedback in live modes (stopwatch, attendance tap) ≤ 100 ms (p95 of 20 repetitions each). | E2E perf checks (TC-127) | `[CONFIRMED]` decision, not yet implemented |
| NFR-PERF-008 | Password hashing shall not block the event loop: argon2id runs in a worker pool (size min(cores−1, 4), queue 32); overload → 503 `server_busy` with `Retry-After: 5`. | `passwordHasherPool.ts` | `[CONFIRMED]` |

## 6.2 Scalability (SCAL)

| ID | Requirement | Status |
|---|---|---|
| NFR-SCAL-001 | The system shall support multiple clubs on one installation with data partitioned by `clubId`; indices `(clubId, updatedAt)` on every synced table. | `[CONFIRMED]` |
| NFR-SCAL-002 | Multiple API instances may run against one database: background jobs are serialised by a DB lease; module cache is per instance (≤45 s staleness). Rate-limit counters are per instance (in-memory). | `[CONFIRMED]`; multi-instance rate limiting `[OPEN]` OQ-004 |
| NFR-SCAL-003 | Push throughput is bounded by the DB connection pool (one transaction per event). **Reference workload (decided 2026-12-13):** per installation up to 10 clubs, 200 active devices (20 per club) and ~23 000 rows per club (load profile `full`); normal peak = 10 % of devices concurrently, stress = all devices concurrently. Larger installations require a separate installation or a scaling decision recorded as a new ADR. | `[CONFIRMED]` decision |
| NFR-SCAL-004 | Payload size limits per entity (e.g. plan ≤60 days × ≤200 entries; attendance ≤500; required-time rules ≤500; disciplines ≤500) bound document size. | `[CONFIRMED]` (`entities.ts`) |

## 6.3 Availability and reliability (AVAIL / REL)

| ID | Requirement | Status |
|---|---|---|
| NFR-AVAIL-001 | Core training functions shall remain usable during server outages (offline-first). | `[CONFIRMED]` |
| NFR-AVAIL-002 | Service availability > 95 % (measured per calendar month; ≈ 36 h downtime per month allowed), recovery time objective (RTO) ≤ 24 h after an outage or host loss, recovery point objective (RPO) ≤ 24 h (nightly backup; unsynchronised device data excluded). Internal operating targets, not promised to clubs. No permanent staging environment; the quarterly restore host serves as temporary test environment. | `[ASSUMPTION]` AS-009, AS-010; RPO and staging decided 2026-12-12 |
| NFR-AVAIL-003 | Backups (decided 2026-12-12, IU-119): nightly `pg_dump`, encrypted on the server with a public key (`age` or GPG) before upload; private key kept offline by the operator, never on the server; copied to storage of a different provider or data centre in the EU via SFTP/rsync (concrete service chosen per installation); local and off-site copies deleted after 30 days; restore drill on a fresh host quarterly and before every major upgrade, documented (date, duration, result) and finished within the RTO. | `[CONFIRMED]` decision, not yet implemented |
| NFR-OPS-001 | Logging (decided 2026-12-12, IU-123): logs may contain IP address, method, URL path, status code and duration per request, and error messages with internal IDs (user ID, club ID); never e-mail addresses, names, passwords, tokens, request bodies or query strings containing tokens. Rotated daily with `pm2-logrotate`, kept 14 days; no central log or metrics system. | `[CONFIRMED]` decision, not yet implemented |
| NFR-OPS-002 | Monitoring and alerting (decided 2026-12-12, IU-107, IU-123): alerts by e-mail to `OPERATOR_ALERT_EMAIL` for (a) `/health` unreachable or not `status: ok` / `jobs: ok` for 5 min, checked every 5 min by an external uptime service chosen by the operator, (b) background jobs `stale` (via a), (c) backup script failure, (d) TLS certificate valid < 14 days, (e) disk usage > 80 %, (f) security events: `auth.refreshTokenReuse`, `auth.mfaLocked`, more than 20 `auth.loginFailed` per hour installation-wide — at most one e-mail per event type per hour, with user and club IDs only. Uptime (> 95 %) is reviewed monthly from the uptime service's report. | `[CONFIRMED]` decision, not yet implemented |
| NFR-REL-001 | Synchronisation shall be idempotent and loss-free: each event applied at most once (atomic data write + ledger entry), retries return `applied`, no row lost/duplicated/misassigned under the load-test scenarios. | `[CONFIRMED]` (load test "retry storm", "pull while pushing") |
| NFR-REL-002 | Concurrent updates of the same record shall not let an older version overwrite a newer one. **Currently violated under true concurrency** (conflict check without row lock: 3 736 of 3 750 concurrent edits reported `applied`). Resolved in v1.22 by IU-101: update and delete re-check `updatedAt` with a conditional update inside the apply transaction (load test: 30 applied, 210 conflict, newest version stored). | `[CONFIRMED]` gap → RISK-001, IU-101 |
| NFR-REL-003 | Missed background job runs shall be caught up after restarts; a crashed run is released after 1 h. | `[CONFIRMED]` |
| NFR-REL-004 | `/health` shall expose `jobs: ok | stale | unknown`; 3 consecutive failures → `stale`. | `[CONFIRMED]` |
| NFR-REL-005 | E-mail and push are best effort: failures are logged and never fail the triggering operation. | `[CONFIRMED]` |

## 6.4 Security (SEC) — details in Ch. 12

| ID | Requirement | Status |
|---|---|---|
| NFR-SEC-001 | Tenant isolation: no user shall read or write data of another club through any endpoint; every DB access for club data is scoped by `clubId` (incl. update/delete `where` and foreign-key references). | `[CONFIRMED]` (integration tests) |
| NFR-SEC-002 | Authorization is a server-side whitelist per role and store; unknown roles/stores have no access. | `[CONFIRMED]` |
| NFR-SEC-003 | Passwords: argon2id; privileged roles (admin, superadmin) ≥12 characters; passwords from a known-breach list rejected for all roles. | `[CONFIRMED]` |
| NFR-SEC-004 | Tokens: RS256 JWT access tokens (default 15 min) held in memory only; opaque refresh tokens (30 days) stored hashed server-side, rotated on use with reuse detection. | `[CONFIRMED]` |
| NFR-SEC-005 | MFA via TOTP (RFC 6238, 6 digits, 30 s, ±1 step), secrets AES-256-GCM encrypted, replay protection, lockout with exponential back-off. | `[CONFIRMED]` |
| NFR-SEC-006 | Rate limiting: global 100 req/min/IP; endpoint-specific limits per Ch. 9.4. Decided (IU-103): authenticated requests counted per user (sync pull 600/min, push 120/min, others 100/min) with a 3 000/min ceiling per IP. | `[CONFIRMED]`; per-user limits decided, not yet implemented; implemented v1.27 (IU-103) |
| NFR-SEC-007 | HTTP hardening: restrictive CSP on API responses, `frame-ancestors 'none'`, X-Frame-Options DENY, CORS allowlist (no `*` in production), trusted proxy list for client IPs. | `[CONFIRMED]` |
| NFR-SEC-008 | Supply chain: CI fails on high/critical vulnerabilities in production dependencies; GitHub Actions pinned by SHA. | `[CONFIRMED]` |
| NFR-SEC-009 | Runtime DB role has DML rights only; migrations run with a separate role. | `[CONFIRMED]` (deployment guides, compose) |
| NFR-SEC-010 | Security-relevant actions are audit-logged (BR-030). | `[CONFIRMED]` |
| NFR-SEC-011 | Spreadsheet formula injection: CSV exports prefix text cells starting with `=`, `+`, `-`, `@`, tab or CR with `'`; numbers stay numeric (BR-035). | `[CONFIRMED]` |

## 6.5 Privacy (PRIV) — details in Ch. 12.6

| ID | Requirement | Status |
|---|---|---|
| NFR-PRIV-001 | Data minimisation per role (athlete field allowlist, session/action item scoping, parent allowlist). Decided addition: results scoped to the athlete's own (OQ-015 → IU-116). Accepted exception: athletes keep read access to `competitions`, `entries` and `requiredTimeSets` because an athlete view of required times may follow (OQ-008, decided). | `[CONFIRMED]`; results scoping decided, not yet implemented |
| NFR-PRIV-002 | Retention: soft-deleted accounts purged after 30 days (configurable); sync ledger 90 d; tombstones 180 d; audit log 365 d with pseudonymisation of purged actors (kept longer for security accountability). Decided: soft-deleted non-personal domain rows, expired or used invitations and expired or revoked tokens are kept **at most 6 months (180 days)**, unless another requirement demands longer (OQ-014 → IU-118). | `[CONFIRMED]`; 6-month rule decided, not yet implemented; implemented v1.26 (IU-118, `DATA_RETENTION_DAYS`) |
| NFR-PRIV-003 | No cookies, no third-party trackers, no external CDNs; only `localStorage` (refresh token, settings) and IndexedDB. | `[CONFIRMED]` |
| NFR-PRIV-004 | Exports for sharing (plans, library) carry no personal data. | `[CONFIRMED]` |
| NFR-PRIV-005 | Parental consent for minors and data processing agreements are organisational duties outside the software. **Decided 2026-12-14 (OQ-005):** the legal basis for minors' basic, performance and attendance data is club membership (membership application/contract), handled by the club outside the app; no in-app consent record for athletes. The operator signs a DPA with each hosted club (OQ-010). | `[CONFIRMED]` decision, legal review pending (AS-011) |
| NFR-PRIV-006 | CSV exports contain personal data (names, times, attendance, for trainers RPE) but never trainer or athlete notes; the admin attendance export omits RPE (BR-036). Exports are generated client-side; once downloaded, the file is outside the platform's retention and erasure controls (RISK-012). Decided: every export is audit-logged before download (online only), and the privacy notice states that authorised club personnel may export times and attendance statistics; users are informed once, no renewed consent (OQ-016, OQ-019, OQ-020 → IU-117). | `[CONFIRMED]`; audit and notice decided, not yet implemented |
| NFR-PRIV-007 | Health data minimisation (decided 2026-12-14, OQ-005): the app shall not be used to process special-category health data (GDPR Art. 9). RPE is processed as training feedback only; absences carry a fixed reason (excused/unexcused/unspecified); free-text fields carry a "no medical details" hint; there is no health category (FR-153, BR-043). Data subject rights: access and portability via the JSON export (FR-131, sufficient for Art. 20), erasure (FR-132), rectification via profile/admin; restriction (Art. 18) and objection (Art. 21) are handled organisationally by the club via the privacy contact (admin deactivates the account or archives the athlete; upheld objections → admin deletes the data concerned); no in-app features. | `[CONFIRMED]` decision, legal review pending (AS-011) |

## 6.6 Maintainability (MAINT)

| ID | Requirement | Status |
|---|---|---|
| NFR-MAINT-001 | Shared contracts (Zod schemas, roles, module packages, conflict rules) live in `packages/shared-types` and `packages/sync-protocol` and are used by both API and (where applicable) web. | `[CONFIRMED]` |
| NFR-MAINT-002 | Business logic depends on repository interfaces with in-memory doubles; unit tests run without a database. | `[CONFIRMED]` |
| NFR-MAINT-003 | Recurring checks exist in exactly one place (central building blocks table in root README). | `[CONFIRMED]` |
| NFR-MAINT-004 | CI: type check incl. tests/scripts, lint, unit tests, integration tests against PostgreSQL, smoke load test, build — on every push/PR. | `[CONFIRMED]` |
| NFR-MAINT-005 | Schema changes only via committed Prisma migrations (`migrate deploy`); a unit test asserts every entity schema field exists in the Prisma model. | `[CONFIRMED]` |
| NFR-MAINT-006 | Code comments explain current rules, not review history; CI blocks new review markers. | `[CONFIRMED]` (`scripts/check-review-markers.sh`); legacy markers remain (docs/todo.md) |
| NFR-MAINT-007 | Release versioning (decided 2026-12-13, IU-124): one SemVer version for the whole monorepo, held in the root `package.json`; every production deployment is a git tag `vX.Y.Z`; MAJOR = breaking sync/API change that needs a raised `MIN_CLIENT_VERSION`, MINOR = features incl. additive schema changes, PATCH = fixes. `scripts/sync-version.mjs` writes the version into `apps/web/js/version.js` and `sw.js` `CACHE_VERSION` (`lane1-vX.Y.Z`); CI fails if they differ from `package.json`. `CHANGELOG.md` (Keep a Changelog format) is updated with every release. | `[CONFIRMED]` decision, not yet implemented |
| NFR-MAINT-008 | API and sync compatibility (decided 2026-12-13, IU-125, BR-042): schema changes to sync payloads and API requests are additive (new fields optional with defaults); the server accepts payloads of at least the last 2 MINOR releases or 90 days, whichever is longer; a breaking change requires either a server-side upgrade of old payloads or a MAJOR release with raised `MIN_CLIENT_VERSION` (FR-147). Enforced by committed outbox payload fixtures per release that must keep validating. | `[CONFIRMED]` decision, not yet implemented |
| NFR-MAINT-009 | API contract document (decided 2026-12-13, IU-109): an OpenAPI 3.1 document is generated from the Zod schemas and route table, committed as `docs/api/openapi.json`, internal only (not served); CI regenerates it and fails on drift. | `[CONFIRMED]` decision, not yet implemented |

## 6.7 Compatibility and portability (COMP / PORT)

| ID | Requirement | Status |
|---|---|---|
| NFR-COMP-001 | Browser support: browsers with ES modules, IndexedDB, Service Worker; Web Push, Wake Lock optional (feature-detected). **Matrix (decided 2026-12-13):** the last 2 major versions of Chrome, Edge and Firefox (desktop), Chrome for Android, Safari on macOS, and Safari on iOS/iPadOS ≥ 16.4 (Web Push only when installed to the home screen); Samsung Internet best effort. Unsupported browsers get a notice (FR-149). | `[CONFIRMED]` |
| NFR-COMP-004 | Screen sizes (decided 2026-12-13): usable from 360 CSS px width upwards in portrait and landscape; live pool-deck modes optimised for tablets. | `[CONFIRMED]` decision |
| NFR-COMP-002 | Server: Node.js ≥22.9, PostgreSQL 16. | `[CONFIRMED]` |
| NFR-COMP-003 | DSV7 and DSV8 file formats for competition definitions and results; Lenex `[DEFERRED]`. | `[CONFIRMED]` |
| NFR-PORT-001 | Deployable on x86/ARM Linux VPS, Raspberry Pi, macOS, Docker Compose, GitHub Codespaces. | `[CONFIRMED]` (guides) |

## 6.8 Usability and accessibility (USE / A11Y)

| ID | Requirement | Status |
|---|---|---|
| NFR-USE-001 | UI in German and English, complete key parity (test-enforced). | `[CONFIRMED]` |
| NFR-USE-002 | Responsive layout with side navigation on desktop and bottom navigation on mobile; pool-deck modes with enlarged buttons and hidden navigation. | `[CONFIRMED]` |
| NFR-USE-003 | Connectivity status always visible; sync errors understandable (translated server messages). | `[CONFIRMED]` |
| NFR-A11Y-001 | Interactive controls carry `aria-label`/`aria-pressed` where icon-only; document `lang` set. | `[CONFIRMED]` (partial, by inspection) |
| NFR-A11Y-002 | Conformance target (decided 2026-12-13): WCAG 2.2 level AA. Verified by automated axe checks in CI (critical/serious violations fail the build; moderate/minor are reported) and a manual check before each MAJOR release (keyboard only, NVDA on Windows/Firefox, VoiceOver on iOS Safari) recorded in the release checklist (TC-105, IU-126). Violations found by the first run become backlog items; the target is reached when the axe gate is green and the manual check finds no AA failure. | `[CONFIRMED]` decision, not yet implemented |
| NFR-A11Y-003 | Scope (decided 2026-12-13): all screens including the live pool-deck modes. Exceptions: time-critical stopwatch timing in live modes (WCAG 2.2.1 "essential" exception), printed/PDF plan output. Exceptions are listed in the accessibility statement (FR-152). | `[CONFIRMED]` decision |
