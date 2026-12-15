# Lane 1 — Implementation Plan v1.1

Based on specification **v1.21** (`docs/specification/`) · 2026-12-15 · Status: **Draft (in review)** · Machine-readable: [`plan.json`](plan.json)

The specification is authoritative. This plan adds order, slicing, test-first sequencing and completion rules for the backlog of Ch. 15.4; it does not redefine requirements. If plan and spec disagree, the spec wins and the difference is reported (§7).

```
PLAN STATUS — Lane 1 — plan v1.1 (spec v1.21) — 2026-12-15
Packages: 31 total · Ready 31 · Blocked 0 · Draft 0 · Done 0   (IU-111 Lenex deferred, not planned)
Waves: 8 · Critical path: IU-116 → IU-117 → IU-123 → IU-120 → IU-121 → IU-122 → IU-108 → IU-132
Coverage: Must-FR 9/9 · ACs with tests 123/123
Blocking items: none · Release gate: legal review AS-011 before tagging (IU-132)
Next step: start Wave 0 (IU-101, IU-114, IU-116, IU-119 first)
```

## 1 Purpose and scope

- **In scope:** all Ready backlog units IU-101 … IU-132 of spec Ch. 15.4, including **IU-131** (agent context file and gate script) and **IU-132** (release verification), both added to the spec in v1.21.
- **Out of scope:** IU-111 Lenex import (`[DEFERRED]`, OQ-001); fixing accessibility violations found by IU-126 (recorded as backlog items); performance fixes for targets missed in IU-128/IU-129 (recorded as findings, planned later).
- **Release:** one release **R1** in two phases. **Phase A** covers hardening, privacy, operations and release mechanics; it holds all Must packages. **Phase B** covers the feature packages IU-113, IU-120, IU-121, IU-122 and the closing packages IU-108 and IU-132. R1 exits when IU-132 is Done.

## 2 Input and readiness gate

| Check | Result |
|---|---|
| Spec version and status | v1.21, 2026-12-15; all 20 open questions decided (OQ-001 deferred) |
| Tech stack and test tooling confirmed | Yes: Node ≥ 22.9, TypeScript, Fastify 5, Prisma 5 / PostgreSQL 16, Zod 4, vanilla-JS PWA; Vitest (unit, web DOM via jsdom, integration, load). Playwright is pre-installed and is introduced as the E2E tool by IU-106 (Ch. 14, NFR-COMP-001) |
| Unresolved Critical findings in the spec quality report | None (0 Critical) |
| Every Must-FR in scope has ACs | Yes: FR-009, FR-035, FR-065, FR-085, FR-124, FR-132, FR-133, FR-147, FR-153 |
| Every Must-FR AC has ≥ 1 TC | Yes. Gaps were filled with tests TC-129 … TC-143 (proposed in plan v1.0, adopted in spec v1.21) |
| Permission matrix for role-sensitive operations | Yes (Ch. 12, BR-003/BR-004/BR-017) |
| Data model and API contracts | Logical and physical (Ch. 8, Ch. 9) |
| Blocking OQs | None. Non-blocking: AS-011 legal review (gates tagging, IU-132); operator inputs OPS-1 (SFTP target and key pair) and OPS-2 (uptime service) |

Result: **plan is executable.** No package is Blocked.

## 3 Test strategy for implementation

| Level | Tool (confirmed) | Location | Used for |
|---|---|---|---|
| unit | Vitest | `apps/api/test`, `apps/web/test`, `packages/*/test` | business rules, services with in-memory repositories (NFR-MAINT-002), web modules with jsdom |
| component (web DOM) | Vitest + jsdom | `apps/web/test` | dialogs, notices, forms, i18n parity |
| api | Vitest + Fastify inject | `apps/api/test` | status codes, error bodies, authorization allowed/denied |
| contract | Vitest | `packages/shared-types/test`, `packages/sync-protocol/test` | Zod schemas, payload fixtures (after IU-125), OpenAPI drift (IU-109) |
| integration | Vitest + PostgreSQL 16 | `apps/api/test-integration` | transactions, locks, migrations, purge/retention |
| nfr / load | Vitest load harness | `apps/api/test-load` | concurrency correctness (CI `smoke`), p95 targets (`full`, release only) |
| e2e | Playwright (IU-106) | `e2e/` | journeys, axe accessibility, throttled client performance |
| ops scripts | shell test harness (tool at developer discretion; no new runtime dependency) | `apps/api/test-ops` | backup, alert, certificate and disk scripts |

**Gate commands:** `npm run lint` · `npm test` · `cd apps/api && npm run typecheck` · `cd apps/api && npm run test:integration` (DB work) · after IU-131: `npm run gate` runs all of these.

**Test data:** synthetic only. Use the seed (`SEED_CONFIRM=yes-demo-data npm run prisma:seed -w @lane1/api`), in-memory repositories and the load-profile generator. Never use production data.

**Working order inside every package:** write the listed tests → run them and confirm each fails for the stated *red reason* → implement until green → refactor inside the write set → run the full gate. Domain rules are tested inside-out (unit → API); journeys are tested outside-in (E2E first).

### DoD-default (applies to every package)

1. All tests of the package are implemented and pass; red-phase failure lines are recorded in the package report.
2. The full existing suite passes; no test is skipped, deleted or weakened.
3. Lint, typecheck and build are clean; for DB changes, the integration suite passes.
4. Changes stay within the write set and the shared-file rules R-1 … R-6; deviations are justified in the report.
5. Authorization changes include denied-case tests.
6. Migrations are committed and forward-safe (R-3).
7. Spec status updated: "Decided … not yet implemented" becomes implemented, plus an Appendix C row; `docs/handbuch.md` is updated when behaviour changes (spec Ch. 15.3).
8. Evidence note: tests with red lines, gate result, and files changed versus the write set.

### Shared-file rules

These files are touched by many packages in append-only fashion and are **not** listed in write sets.

- **R-1 Append-only files:** `apps/web/js/i18n/de-DE.js` / `en-US.js` (new keys in the package's own namespace, both languages, parity test green); `apps/api/src/config/env.ts` (new variables only); `apps/api/src/app.ts` (route/plugin registration lines only; the logger options are owned by IU-123); `apps/web/js/apiClient.js` (new exported functions only; the core request function is owned by IU-125); `docs/handbuch.md`; spec files. Conflicts are resolved at rebase without changing others' lines.
- **R-2 Service Worker `CACHE_VERSION`:** until IU-124 is merged, each package that ships web changes bumps `lane1-vNNN` by one at merge time; whoever merges later rebases and bumps again. After IU-124, only `scripts/sync-version.mjs` sets it at release time, and packages no longer touch `sw.js`.
- **R-3 Migrations:** one serial chain, `migration-chain`: IU-104 → IU-121 → IU-122. One migration per package.
- **R-4 Spec updates:** the status changes from DoD-default item 7 are append-only edits; the change-log row is added at merge.
- **R-5 OpenAPI:** after IU-109, every package that adds or changes a route runs `npm run openapi -w @lane1/api` and commits `docs/api/openapi.json`.
- **R-6 Payload fixtures:** after IU-125, every package that changes a sync payload schema adds a fixture of the previous shape under `packages/sync-protocol/test/fixtures/<version>/`.

## 4 Plan overview

### 4.1 Releases and phases

| Phase | Packages | Exit criterion |
|---|---|---|
| R1-A hardening, privacy, operations, release mechanics | IU-131, IU-112, IU-101, IU-110, IU-114, IU-102, IU-115, IU-116, IU-117, IU-130, IU-105, IU-118, IU-104, IU-119, IU-107, IU-123, IU-103, IU-106, IU-124, IU-125, IU-109, IU-126, IU-127, IU-128, IU-129 | All Must packages Done; CI green incl. E2E and accessibility gate |
| R1-B features and closing | IU-113, IU-120, IU-121, IU-122, IU-108, IU-132 | IU-132 Done: release checks recorded, AS-011 passed, tag `v1.0.0` |

### 4.2 Epics → packages


| Epic | Package | Title | Size | Wave | Must-FRs |
|---|---|---|---|---|---|
| EP-QA Quality & developer workflow | IU-106 | Browser E2E harness and smoke suite | L | 0 | — |
| EP-QA Quality & developer workflow | IU-112 | Fix documentation drift D-01..D-05 | S | 0 | — |
| EP-QA Quality & developer workflow | IU-131 | Agent context file and gate script | S | 0 | — |
| EP-QA Quality & developer workflow | IU-127 | Unsupported-browser notice and accessibility statement | S | 3 | — |
| EP-QA Quality & developer workflow | IU-126 | Accessibility gate and manual release checklist | M | 5 | — |
| EP-QA Quality & developer workflow | IU-108 | Remove remaining review markers | S | 6 | — |
| EP-13 Offline operation & sync | IU-101 | Prevent lost updates in concurrent sync writes | M | 0 | FR-124 |
| EP-13 Offline operation & sync | IU-110 | Validate remaining soft references on push | S | 0 | FR-065 |
| EP-13 Offline operation & sync | IU-103 | Per-user rate limits for authenticated traffic | M | 1 | — |
| EP-14 Account, privacy & erasure | IU-105 | Clean user references on purge | S | 0 | FR-133 |
| EP-14 Account, privacy & erasure | IU-114 | Re-authentication for account deletion | M | 0 | FR-132 |
| EP-14 Account, privacy & erasure | IU-102 | Keep at least one admin on self-deletion | M | 1 | FR-132, FR-009 |
| EP-14 Account, privacy & erasure | IU-118 | Enforce 180-day retention | M | 1 | — |
| EP-14 Account, privacy & erasure | IU-104 | Remove legacy User.role column | S | 2 | — |
| EP-14 Account, privacy & erasure | IU-115 | Warn before deletion discards unsynced changes | S | 2 | FR-132 |
| EP-15 Privacy notices & exports | IU-117 | Audit CSV exports and extend the privacy notice | M | 1 | FR-035 |
| EP-15 Privacy notices & exports | IU-130 | Health data minimisation | M | 2 | FR-153, FR-065, FR-035 |
| EP-08 Performance & statistics | IU-116 | Athletes see only their own results | M | 0 | FR-085 |
| EP-08 Performance & statistics | IU-113 | Calculated personal bests per course | L | 5 | FR-085 |
| EP-08 Performance & statistics | IU-122 | Club setting for early-warning thresholds | M | 5 | — |
| EP-10 Communication & parents | IU-120 | Notification recipients and announcement feed for parents/referees | L | 3 | — |
| EP-10 Communication & parents | IU-121 | Push settings per notification type | M | 4 | — |
| EP-OPS Operations | IU-119 | Encrypted off-site backups and restore runbook | M | 0 | — |
| EP-OPS Operations | IU-123 | In-app security alerts and log hygiene | M | 2 | — |
| EP-OPS Operations | IU-107 | Monitoring and alerting baseline (operations) | M | 4 | — |
| EP-REL Release & compatibility | IU-124 | Release versioning, CHANGELOG and What's new | M | 3 | — |
| EP-REL Release & compatibility | IU-109 | Internal OpenAPI document with CI drift check | M | 4 | — |
| EP-REL Release & compatibility | IU-125 | Client version header, minimum version and payload compatibility | L | 4 | FR-147 |
| EP-REL Release & compatibility | IU-132 | Release verification R1/R2 | M | 7 | — |
| EP-NFR Non-functional verification | IU-128 | Normal-peak load scenario, thresholds and reference measurement | M | 4 | — |
| EP-NFR Non-functional verification | IU-129 | Client performance checks (throttled) | M | 4 | — |

### 4.3 Waves (earliest start; packages in one wave are parallel-safe)

A wave may start once all dependencies of its packages are Done. Dependency types used:
- **hard:** needs the other package's code.
- **serial:** both packages write the same file or migration chain, so they are serialised to avoid conflicts.
- **priority:** no shared file; ordered deliberately so the operations and security work lands before the feature work.

The validator confirmed that no two packages in one wave share a write-set entry.

| Wave | Packages (parallel) | Notes |
|---|---|---|
| 0 | IU-101, IU-105, IU-106, IU-110, IU-112, IU-114, IU-116, IU-119, IU-131 | Foundations and independent Must work; start with IU-101, IU-114, IU-116, IU-119 |
| 1 | IU-102, IU-103, IU-117, IU-118 | Deletion chain continues (IU-102); CSV audit after scoping (IU-117) |
| 2 | IU-104, IU-115, IU-123, IU-130 | Privacy text chain (IU-130 after IU-117); migration chain starts (IU-104) |
| 3 | IU-120, IU-124, IU-127 | Release mechanics (IU-124); feature work may start (IU-120) |
| 4 | IU-107, IU-109, IU-121, IU-125, IU-128, IU-129 | Compatibility (IU-125), OpenAPI, ops alerts, perf harnesses, migration step 2 (IU-121) |
| 5 | IU-113, IU-122, IU-126 | PB calculation, early-warning settings, accessibility gate |
| 6 | IU-108 | Comment clean-up after all code packages |
| 7 | IU-132 | Release verification and tagging |

**Critical path** (size-weighted 16): IU-116 → IU-117 → IU-123 → IU-120 → IU-121 → IU-122 → IU-108 → IU-132. Its length comes mostly from the serialised privacy-text and migration chains and from the deliberate priority edge IU-123 → IU-120. Dropping that edge would let IU-120 start in Wave 0 if capacity allows.

**Serialised by choice:** the account-deletion chain IU-114 → IU-102 → IU-115, which shares the endpoint and dialog, as the spec recommends; the migration chain (R-3); `app.js` (IU-117 → IU-130 → IU-124 → IU-129); `profile.js` (IU-114 → IU-102 → IU-115 → IU-124 → IU-121); `test-load` (IU-101 → IU-103 → IU-128); `ci.yml` (IU-106 → IU-124 → IU-109); `docs/deployment` (IU-119 → IU-124 → IU-107).

### 4.4 Dependency graph

```mermaid
flowchart LR
  subgraph W0[Wave 0]
    IU_101["IU-101 Prevent lost updates in concurrent sync writes"]
    IU_105["IU-105 Clean user references on purge"]
    IU_106["IU-106 Browser E2E harness and smoke suite"]
    IU_110["IU-110 Validate remaining soft references on push"]
    IU_112["IU-112 Fix documentation drift D-01..D-05"]
    IU_114["IU-114 Re-authentication for account deletion"]
    IU_116["IU-116 Athletes see only their own results"]
    IU_119["IU-119 Encrypted off-site backups and restore runbook"]
    IU_131["IU-131 Agent context file and gate script"]
  end
  subgraph W1[Wave 1]
    IU_102["IU-102 Keep at least one admin on self-deletion"]
    IU_103["IU-103 Per-user rate limits for authenticated traffic"]
    IU_117["IU-117 Audit CSV exports and extend the privacy notice"]
    IU_118["IU-118 Enforce 180-day retention"]
  end
  subgraph W2[Wave 2]
    IU_104["IU-104 Remove legacy User.role column"]
    IU_115["IU-115 Warn before deletion discards unsynced changes"]
    IU_123["IU-123 In-app security alerts and log hygiene"]
    IU_130["IU-130 Health data minimisation"]
  end
  subgraph W3[Wave 3]
    IU_120["IU-120 Notification recipients and announcement feed for parents/referees"]
    IU_124["IU-124 Release versioning, CHANGELOG and What's new"]
    IU_127["IU-127 Unsupported-browser notice and accessibility statement"]
  end
  subgraph W4[Wave 4]
    IU_107["IU-107 Monitoring and alerting baseline (operations)"]
    IU_109["IU-109 Internal OpenAPI document with CI drift check"]
    IU_121["IU-121 Push settings per notification type"]
    IU_125["IU-125 Client version header, minimum version and payload compatibility"]
    IU_128["IU-128 Normal-peak load scenario, thresholds and reference measurement"]
    IU_129["IU-129 Client performance checks (throttled)"]
  end
  subgraph W5[Wave 5]
    IU_113["IU-113 Calculated personal bests per course"]
    IU_122["IU-122 Club setting for early-warning thresholds"]
    IU_126["IU-126 Accessibility gate and manual release checklist"]
  end
  subgraph W6[Wave 6]
    IU_108["IU-108 Remove remaining review markers"]
  end
  subgraph W7[Wave 7]
    IU_132["IU-132 Release verification R1/R2"]
  end
  IU_114 --> IU_102
  IU_101 --> IU_103
  IU_105 --> IU_104
  IU_102 --> IU_104
  IU_119 --> IU_107
  IU_124 --> IU_107
  IU_113 --> IU_108
  IU_122 ==> IU_108
  IU_127 --> IU_108
  IU_109 --> IU_108
  IU_125 --> IU_108
  IU_110 --> IU_108
  IU_118 --> IU_108
  IU_107 --> IU_108
  IU_126 --> IU_108
  IU_112 --> IU_108
  IU_131 --> IU_108
  IU_124 --> IU_109
  IU_130 --> IU_113
  IU_129 --> IU_113
  IU_102 --> IU_115
  IU_116 ==> IU_117
  IU_105 --> IU_118
  IU_123 ==> IU_120
  IU_120 ==> IU_121
  IU_104 --> IU_121
  IU_124 --> IU_121
  IU_121 ==> IU_122
  IU_117 ==> IU_123
  IU_115 --> IU_124
  IU_130 --> IU_124
  IU_119 --> IU_124
  IU_106 --> IU_124
  IU_124 --> IU_125
  IU_101 --> IU_125
  IU_116 --> IU_125
  IU_106 --> IU_126
  IU_128 --> IU_126
  IU_130 --> IU_127
  IU_103 --> IU_128
  IU_124 --> IU_128
  IU_106 --> IU_129
  IU_124 --> IU_129
  IU_117 --> IU_130
  IU_108 ==> IU_132
  IU_120 --> IU_132
  IU_128 --> IU_132
  IU_129 --> IU_132
  IU_114 --> IU_132
  IU_116 --> IU_132
  IU_119 --> IU_132
  IU_130 --> IU_132
  IU_117 --> IU_132
  IU_123 --> IU_132
  IU_104 --> IU_132
  style IU_116 stroke-width:3px
  style IU_117 stroke-width:3px
  style IU_123 stroke-width:3px
  style IU_120 stroke-width:3px
  style IU_121 stroke-width:3px
  style IU_122 stroke-width:3px
  style IU_108 stroke-width:3px
  style IU_132 stroke-width:3px
```

## 5 Work packages

Each package follows the template: tests first, then the acceptance criteria, which map to those tests. Implementation details beyond the steps listed here are in the spec IU definition (Ch. 15.4), which is authoritative.

### Wave 0

#### IU-101 Prevent lost updates in concurrent sync writes

Status: Done (spec v1.22) · Spec v1.21 · Plan v1.1 · Release R1 · EP-13 · Size M · Wave 0 · Parallel-safe with: IU-105, IU-106, IU-110, IU-112, IU-114, IU-116, IU-119, IU-131

| Field | Content |
|---|---|
| Objective | An update or delete is applied only if the locked server row is not newer than the event; otherwise the sequential conflict rules apply. |
| Traceability | FR-124, NFR-REL-002, BR-005, BR-006, BR-008, ADR-007, API-060, RISK-001, Q-M01 |
| Test-first sequence | 1. TC-101 (integration) — red: two concurrent transactions: older event overwrites newer row (lost update reproduced) · 2. TC-135 (unit) — red: memory gateway does not re-check the row inside apply; stale event applied · 3. TC-018 (nfr) — red: load scenario 'concurrent edits' lacks assertion that stored version = newest applied event · 4. TC-011 (unit) — red: regression only (green before and after) · 5. TC-014 (unit) — red: regression only |
| Acceptance criteria | **AC-IU-101-1** (FR-124, BR-005) → TC-101, TC-135: Given two devices push updates of the same record concurrently (LWW store), when both transactions commit, then the stored row equals the event with the newer clientUpdatedAt and the older one returns `conflict` with serverVersion.<br>**AC-IU-101-2** (BR-006) → TC-101: Given a concurrent stale update of a `results` row, when it commits second, then it is inserted as a new record (never-overwrite) as in the sequential case.<br>**AC-IU-101-3** (BR-008, FR-043) → TC-135: Given an athlete loses the race, when the conflict is returned, then serverVersion is redacted as for sequential conflicts.<br>**AC-IU-101-4** (ADR-007) → TC-101, TC-014: Given an event lost the race, when the push completes, then no ledger entry marks it applied; an idempotent retry returns the same result.<br>**AC-IU-101-5** (NFR-SEC-001) → TC-135: Given the row lookup in the transaction, when executed, then it is scoped by id and clubId (no cross-club lock or read).<br>**AC-IU-101-6** (NFR-REL-002) → TC-018: Given load profile smoke with 'concurrent edits', when the load test runs, then the stored version equals the newest applied event for every record. |
| Implementation steps | See spec Ch. 15.4 IU-101; implement in the order of the test-first sequence |
| Write set | `apps/api/src/modules/sync/sync.gateway.ts`, `apps/api/src/modules/sync/sync.gateway.memory.ts`, `apps/api/src/modules/sync/sync.service.ts`, `apps/api/test/sync/sync.gateway.test.ts`, `apps/api/test-integration/syncGateway.integration.test.ts`, `apps/api/test-load/*` (plus R-1 append-only files) |
| Must not change | wire schemas; guard order (Ch. 11.3); ledger semantics for idempotent retries; ConflictStrategy set |
| Dependencies | — |
| Fixed decisions | Row lock (SELECT … FOR UPDATE) or conditional update on updatedAt; no version column; decision stays in resolveConflict |
| Developer discretion | Lock vs. conditional update; memory gateway emulation |
| Completion criterion | DoD-default; TC-101 fails on baseline and passes after; integration + smoke load green. |
| Open items / risks | none |

#### IU-105 Clean user references on purge

Status: Done (spec v1.22) · Spec v1.21 · Plan v1.1 · Release R1 · EP-14 · Size S · Wave 0 · Parallel-safe with: IU-101, IU-106, IU-110, IU-112, IU-114, IU-116, IU-119, IU-131

| Field | Content |
|---|---|
| Objective | Purging a user removes their ID from group trainers and session coaches, and clients receive the change. |
| Traceability | FR-133, NFR-PRIV-002, ADR-010, ENT-Group, ENT-TrainingSession |
| Test-first sequence | 1. TC-131 (integration) — red: purged user ID still in Group.trainerIds / TrainingSession.coachIds |
| Acceptance criteria | **AC-IU-105-1** (FR-133) → TC-131: Given a user listed as group trainer and session coach, when the purge job deletes the user, then the ID is removed from both arrays of the user's club and updatedAt is bumped.<br>**AC-IU-105-2** (NFR-SEC-001) → TC-131: Given another club's rows containing the same ID string, when the purge runs, then they are untouched.<br>**AC-IU-105-3** (FR-133) → TC-131: Given a device after the purge, when it pulls, then it receives the updated group and session. |
| Implementation steps | See spec Ch. 15.4 IU-105; implement in the order of the test-first sequence |
| Write set | `apps/api/src/jobs/erasure.repository.ts`, `apps/api/src/jobs/erasure.repository.memory.ts`, `apps/api/src/jobs/purgeExpiredDeletions.ts`, `apps/api/test/jobs/purgeExpiredDeletions.test.ts`, `apps/api/test-integration/profileErasure.integration.test.ts` (plus R-1 append-only files) |
| Must not change | tombstone behaviour; purge order of other entities |
| Dependencies | — |
| Fixed decisions | Inside the existing purge job |
| Developer discretion | SQL vs Prisma array ops |
| Completion criterion | DoD-default; TC-131 and integration suite green. |
| Open items / risks | none |

#### IU-106 Browser E2E harness and smoke suite

Status: Done (spec v1.24) · Spec v1.21 · Plan v1.1 · Release R1 · EP-QA · Size L · Wave 0 · Parallel-safe with: IU-101, IU-105, IU-110, IU-112, IU-114, IU-116, IU-119, IU-131

| Field | Content |
|---|---|
| Objective | A Playwright suite runs the offline round trip and role navigation on Chromium, Firefox and WebKit in CI. |
| Traceability | US-039, NFR-COMP-001, Q-I01 |
| Test-first sequence | 1. TC-104 (e2e) — red: e2e workspace and CI job missing · 2. TC-141 (e2e) — red: deliberately failing probe spec proves the CI job turns red |
| Acceptance criteria | **AC-IU-106-1** (US-039) → TC-104: Given the seeded API on CI PostgreSQL and apps/web served same-origin, when the suite runs, then login → offline edit → reconnect → data visible on a second context passes.<br>**AC-IU-106-2** (FR-141, FR-142) → TC-104: Given each role of the seed, when logged in, then navigation shows exactly the role's modules.<br>**AC-IU-106-3** (NFR-COMP-001) → TC-104, TC-141: Given the CI job, when run, then it executes projects chromium, firefox and webkit with --trace off and fails on a failing spec. |
| Implementation steps | See spec Ch. 15.4 IU-106; implement in the order of the test-first sequence |
| Write set | `e2e/*`, `package.json#workspaces`, `.github/workflows/ci.yml` (plus R-1 append-only files) |
| Must not change | application code |
| Dependencies | — |
| Fixed decisions | Playwright pinned; local Chromium pre-installed; CI installs Firefox/WebKit |
| Developer discretion | Fixtures and page objects |
| Completion criterion | DoD-default; CI job green on all three engines; probe spec removed after red proof. |
| Open items / risks | none |

#### IU-110 Validate remaining soft references on push

Status: Done (spec v1.23) · Spec v1.21 · Plan v1.1 · Release R1 · EP-13 · Size S · Wave 0 · Parallel-safe with: IU-101, IU-105, IU-106, IU-112, IU-114, IU-116, IU-119, IU-131

| Field | Content |
|---|---|
| Objective | Sync events referencing athletes, templates or required-time sets outside the requester's club are rejected. |
| Traceability | FR-065, NFR-SEC-001, FR-056, FR-075, Q-m07 |
| Test-first sequence | 1. TC-132 (unit) — red: nested refs not checked: foreign athleteId in attendance accepted |
| Acceptance criteria | **AC-IU-110-1** (NFR-SEC-001) → TC-132: Given a session whose attendance references an athlete of another club, when pushed, then the event returns `foreign_entity`.<br>**AC-IU-110-2** (FR-056, FR-075) → TC-132: Given a plan cycle referencing a foreign template, or a competition with a foreign manualRequirements.sourceSetId, when pushed, then `foreign_entity`; null sourceSetId is accepted.<br>**AC-IU-110-3** (Ch. 15.4 IU-110) → TC-132: Given a historic session whose attendance contains a since-deleted athlete of the own club, when re-pushed, then it is rejected with `foreign_entity_missing` (owner decision 2026-12-15: references to soft-deleted rows are rejected; only active rows count) and this is asserted by a test. |
| Implementation steps | See spec Ch. 15.4 IU-110; implement in the order of the test-first sequence |
| Write set | `apps/api/src/modules/sync/sync.foreignKeys.ts`, `apps/api/test/sync/sync.foreignKeys.nested.test.ts` (plus R-1 append-only files) |
| Must not change | existing FOREIGN_KEY_REFS entries |
| Dependencies | — |
| Fixed decisions | Reuse FOREIGN_KEY_REFS |
| Developer discretion | Extractor helpers |
| Completion criterion | DoD-default; TC-132 green. |
| Open items / risks | none |

#### IU-112 Fix documentation drift D-01..D-05

Status: Done (spec v1.22) · Spec v1.21 · Plan v1.1 · Release R1 · EP-QA · Size S · Wave 0 · Parallel-safe with: IU-101, IU-105, IU-106, IU-110, IU-114, IU-116, IU-119, IU-131

| Field | Content |
|---|---|
| Objective | The German docs and one code comment state the same behaviour as the code. |
| Traceability | Appendix D D.4, ADR-010, ADR-013, ADR-014, API-030 |
| Test-first sequence | 1. TC-134 (unit) — red: docs consistency test asserts the corrected statements; fails on current README/backend-plan · 2. TC-012 (unit) — red: regression only |
| Acceptance criteria | **AC-IU-112-1** (D-01, D-02) → TC-134: Given README.md, when the docs test runs, then it finds `/auth/register` 20/min and `POST /api/invitations/preview` and no longer the old values.<br>**AC-IU-112-2** (D-03, D-05) → TC-134: Given docs/Plans/backend-plan.md, when the docs test runs, then §16 states trainer-only plan writes and author/trainer comment deletion; §12/§17 state the in-process scheduler and § 5 DDG.<br>**AC-IU-112-3** (D-04) → TC-134, TC-012: Given sync.permissions.ts, when the docs test runs, then the `comments` comment says delete by author or trainer; no behaviour change (sync permission tests TC-012 green). |
| Implementation steps | See spec Ch. 15.4 IU-112; implement in the order of the test-first sequence |
| Write set | `README.md`, `docs/Plans/backend-plan.md`, `apps/api/src/modules/sync/sync.permissions.ts#comment`, `apps/api/test/docs/docsConsistency.test.ts` (plus R-1 append-only files) |
| Must not change | any code behaviour |
| Dependencies | — |
| Fixed decisions | Code is authoritative (AS-001) |
| Developer discretion | Exact wording |
| Completion criterion | DoD-default; TC-134 and TC-012 green. |
| Open items / risks | none |

#### IU-114 Re-authentication for account deletion

Status: Done (spec v1.22) · Spec v1.21 · Plan v1.1 · Release R1 · EP-14 · Size M · Wave 0 · Parallel-safe with: IU-101, IU-105, IU-106, IU-110, IU-112, IU-116, IU-119, IU-131

| Field | Content |
|---|---|
| Objective | Account deletion requires the current password and, with MFA enabled, a valid second factor. |
| Traceability | FR-132, FR-132 AC3, Q-M06, OQ-017, API-012, API-015 |
| Test-first sequence | 1. TC-106 (api) — red: DELETE /api/me without password returns 200 (no check) · 2. TC-136 (component) — red: profile dialog has no password/code fields · 3. TC-019 (integration) — red: regression only |
| Acceptance criteria | **AC-IU-114-1** (FR-132 AC3) → TC-106: Given a user without MFA, when DELETE /api/me without or with wrong currentPassword, then 400 resp. 401; nothing deleted.<br>**AC-IU-114-2** (FR-132 AC3) → TC-106: Given a user with MFA and correct password, when missing or wrong code, then 400 `mfa_code_required` resp. 400 `invalid_mfa_code`; nothing deleted.<br>**AC-IU-114-3** (FR-132) → TC-106, TC-019: Given a user with MFA, when correct password and valid TOTP or recovery code, then 200, soft delete as before; a used recovery code is consumed; audit `user.deletionRequested` unchanged.<br>**AC-IU-114-4** (SCR-005) → TC-136: Given the profile deletion dialog, when opened by an MFA user, then it shows password and code fields and inline errors (DE/EN). |
| Implementation steps | See spec Ch. 15.4 IU-114; implement in the order of the test-first sequence |
| Write set | `packages/shared-types/src/auth.ts`, `apps/api/src/modules/auth/auth.route.ts`, `apps/api/src/modules/auth/auth.service.ts`, `apps/web/js/modules/profile.js` (plus R-1 append-only files) |
| Must not change | erasure semantics (FR-132..FR-134); MFA disable flow |
| Dependencies | — |
| Fixed decisions | Second factor checked like MFA disable (requireOwnSecondFactor, atMostOneSecondFactor); password before code |
| Developer discretion | Dialog layout |
| Completion criterion | DoD-default; TC-106, TC-136, TC-019 green. |
| Open items / risks | none |

#### IU-116 Athletes see only their own results

Status: Done (spec v1.22) · Spec v1.21 · Plan v1.1 · Release R1 · EP-08 · Size M · Wave 0 · Parallel-safe with: IU-101, IU-105, IU-106, IU-110, IU-112, IU-114, IU-119, IU-131

| Field | Content |
|---|---|
| Objective | Athlete-scoped accounts receive, show and export only their own results; results of others already on devices are removed. |
| Traceability | FR-085, FR-089, BR-017, NFR-PRIV-001, OQ-015, Q-m10 |
| Test-first sequence | 1. TC-108 (api) — red: athlete pull returns all club results · 2. TC-138 (component) — red: times view shows athlete filter for athlete-scoped users; no local cleanup · 3. TC-011 (unit) — red: regression only · 4. TC-015 (unit) — red: regression only |
| Acceptance criteria | **AC-IU-116-1** (FR-085) → TC-108: Given an athlete-scoped account, when pulls `results`, then only rows with its own athleteId are delivered; tombstones unchanged.<br>**AC-IU-116-2** (BR-017) → TC-108, TC-011: Given a trainer, admin or athlete+trainer account, when pulls `results`, then all club results as before.<br>**AC-IU-116-3** (FR-085, FR-089) → TC-138, TC-108: Given an athlete-scoped user, when opens times and exports CSV, then no athlete filter; only own results in view and file.<br>**AC-IU-116-4** (FR-085) → TC-138: Given an athlete device holding other athletes' results, when the new version starts, then the results store and its cursor are cleared once and re-pulled scoped. |
| Implementation steps | See spec Ch. 15.4 IU-116; implement in the order of the test-first sequence |
| Write set | `apps/api/src/modules/sync/sync.athleteScope.ts`, `apps/web/js/modules/times.js`, `apps/web/js/syncClient.js`, `apps/web/js/db.js` (plus R-1 append-only files) |
| Must not change | write permissions; trainer/admin pulls |
| Dependencies | — |
| Fixed decisions | Scoping only for athlete without staff role; one-time cleanup on client |
| Developer discretion | Cleanup trigger mechanism |
| Completion criterion | DoD-default; TC-108, TC-138, TC-011, TC-015 green. |
| Open items / risks | none |

#### IU-119 Encrypted off-site backups and restore runbook

Status: Done (spec v1.22) · Spec v1.21 · Plan v1.1 · Release R1 · EP-OPS · Size M · Wave 0 · Parallel-safe with: IU-101, IU-105, IU-106, IU-110, IU-112, IU-114, IU-116, IU-131

| Field | Content |
|---|---|
| Objective | Daily backups are encrypted, stored off-site in the EU, pruned after 30 days, and restorable within 24 h. |
| Traceability | NFR-AVAIL-002, NFR-AVAIL-003, AS-009, RISK-009, Q-M03 |
| Test-first sequence | 1. TC-117 (nfr) — red: script missing: ops test (bats/shell harness with fake sftp target) fails · 2. TC-139 (nfr) — red: restore drill log template missing |
| Acceptance criteria | **AC-IU-119-1** (NFR-AVAIL-003) → TC-117: Given a reachable database and target, when the backup script runs, then an age-encrypted dump exists on the target and no plaintext dump remains locally.<br>**AC-IU-119-2** (NFR-AVAIL-003) → TC-117: Given local and remote copies older than 30 days, when the script runs, then they are deleted; younger ones kept.<br>**AC-IU-119-3** (NFR-AVAIL-003) → TC-117: Given pg_dump, encryption or upload fails, when the script runs, then it exits non-zero and writes the error log.<br>**AC-IU-119-4** (NFR-AVAIL-002) → TC-139: Given the restore runbook, when the operator performs a drill on a fresh host, then service is restored within 24 h and the drill log is filled. |
| Implementation steps | See spec Ch. 15.4 IU-119; implement in the order of the test-first sequence |
| Write set | `scripts/backup.sh`, `apps/api/test-ops/backup.test.sh`, `docs/deployment/*.md`, `docs/deployment/restore-runbook.md` (plus R-1 append-only files) |
| Must not change | database roles |
| Dependencies | — |
| Fixed decisions | age with public key; private key never on server; SFTP/rsync to another EU provider; 30-day retention |
| Developer discretion | Shell structure; test harness for the script |
| Completion criterion | DoD-default; TC-117 green; first drill documented (TC-139) within 24 h of deployment. |
| Open items / risks | OPS-1 (non-blocking): Operator provides SFTP target and key pair before the drill |

#### IU-131 Agent context file and gate script

Status: Done (spec v1.22) · Spec v1.21 · Plan v1.1 · Release R1 · EP-QA · Size S · Wave 0 · Parallel-safe with: IU-101, IU-105, IU-106, IU-110, IU-112, IU-114, IU-116, IU-119

| Field | Content |
|---|---|
| Objective | Coding agents and developers find the binding repository rules and one command that runs the full quality gate. |
| Traceability | Ch. 15.6, Ch. 7.12, Q-I02, NFR-MAINT-004 |
| Test-first sequence | 1. TC-129 (unit) — red: scripts/check-agent-context.mjs missing; CLAUDE.md missing |
| Acceptance criteria | **AC-IU-131-1** (Ch. 15.6) → TC-129: Given the repository, when the check script runs, then it passes only if CLAUDE.md exists and every npm command it lists exists in the referenced package.json scripts.<br>**AC-IU-131-2** (Ch. 15.3 Done) → TC-129: Given a clean checkout with PostgreSQL available, when `npm run gate` runs, then lint, unit tests, API typecheck and integration tests run in that order and the command fails if any step fails.<br>**AC-IU-131-3** (Ch. 15.6) → TC-129: Given CLAUDE.md, when a reader opens it, then it names the spec folder and ID scheme, stack, commands, Ch. 7.12 constraints, the plan's DoD-default and the shared-file rules R-1..R-4 of this plan. |
| Implementation steps | See spec Ch. 15.4 IU-131; implement in the order of the test-first sequence |
| Write set | `CLAUDE.md`, `scripts/check-agent-context.mjs`, `package.json#scripts.gate` (plus R-1 append-only files) |
| Must not change | existing CI steps; workspace scripts |
| Dependencies | — |
| Fixed decisions | Content per Ch. 15.6; Gate = lint, test, API typecheck, integration tests |
| Developer discretion | Wording and structure of CLAUDE.md; Check script implementation |
| Completion criterion | DoD-default; TC-129 green in CI; `npm run gate` green on main. |
| Open items / risks | none |

### Wave 1

#### IU-102 Keep at least one admin on self-deletion

Status: Done (spec v1.25) · Spec v1.21 · Plan v1.1 · Release R1 · EP-14 · Size M · Wave 1 · Parallel-safe with: IU-103, IU-117, IU-118

| Field | Content |
|---|---|
| Objective | The last active admin of a club cannot delete their account; the dialog explains this before the password step. |
| Traceability | FR-132, FR-009, BR-013, FR-132 AC5/AC6, Q-M04, OQ-006, API-010, API-041, Ch. 7.12 #13 |
| Test-first sequence | 1. TC-102 (api) — red: last admin deletion succeeds (no invariant) · 2. TC-137 (component) — red: dialog shows no last-admin hint; operatorContactEmail missing in profile response · 3. TC-019 (integration) — red: regression only |
| Acceptance criteria | **AC-IU-102-1** (BR-013, FR-132 AC5) → TC-102: Given the only active admin with correct password/code, when DELETE /api/me, then 409 `last_admin` incl. operatorContactEmail; nothing deleted.<br>**AC-IU-102-2** (FR-132 AC5) → TC-102: Given the only active admin with wrong password, when DELETE /api/me, then 401 (authentication checked before the last-admin rule).<br>**AC-IU-102-3** (BR-013) → TC-102: Given a second active admin, or only a pending admin invitation, when the admin deletes, then succeeds resp. 409 (invitations do not count).<br>**AC-IU-102-4** (BR-013) → TC-102: Given two admins of one club delete concurrently, when both requests run, then exactly one succeeds.<br>**AC-IU-102-5** (FR-009, FR-132 AC6) → TC-137, TC-102: Given OPERATOR_CONTACT_EMAIL set or unset, when GET /api/me and the dialog for the last admin, then operatorContactEmail returned (or null) and the dialog shows the hint with the address or generic text instead of the password step. |
| Implementation steps | See spec Ch. 15.4 IU-102; implement in the order of the test-first sequence |
| Write set | `apps/api/src/modules/auth/auth.service.ts`, `apps/api/src/modules/auth/auth.route.ts`, `apps/api/src/db/clubAdmins.ts`, `packages/shared-types/src/user.ts`, `apps/web/js/modules/profile.js` (plus R-1 append-only files) |
| Must not change | role-change last-admin behaviour |
| Dependencies | IU-114 (serial) |
| Fixed decisions | Reuse role-change lock and LastAdminError; order: auth → last-admin → soft delete; no club-closing function |
| Developer discretion | Hint layout |
| Completion criterion | DoD-default; TC-102, TC-137, TC-019 green. |
| Open items / risks | none |

#### IU-103 Per-user rate limits for authenticated traffic

Status: Done (spec v1.27) · Spec v1.21 · Plan v1.1 · Release R1 · EP-13 · Size M · Wave 1 · Parallel-safe with: IU-102, IU-117, IU-118

| Field | Content |
|---|---|
| Objective | Large clubs behind one IP can complete initial pulls without 429 while per-user and per-IP ceilings remain. |
| Traceability | NFR-SEC-006, Ch. 9.4, RISK-002, Q-M02, OQ-004 |
| Test-first sequence | 1. TC-103 (api) — red: 25 users behind one IP get 429 during initial pull (load) / no per-user key (unit) |
| Acceptance criteria | **AC-IU-103-1** (NFR-SEC-006) → TC-103: Given 25 devices of different users behind one IP, when they do an initial pull of ~23 000 rows, then no 429.<br>**AC-IU-103-2** (NFR-SEC-006) → TC-103: Given one user, when exceeds 600 pulls/min (120 pushes/min, 100/min other), then 429 with Retry-After.<br>**AC-IU-103-3** (NFR-SEC-006) → TC-103: Given an invalid bearer token, when requests are made, then they are counted per IP.<br>**AC-IU-103-4** (Ch. 9.4) → TC-103: Given authenticated traffic from one IP, when exceeds 3 000/min, then 429; unauthenticated limits unchanged. |
| Implementation steps | See spec Ch. 15.4 IU-103; implement in the order of the test-first sequence |
| Write set | `apps/api/src/plugins/security.ts`, `apps/api/src/modules/sync/sync.route.ts`, `apps/api/test-load/*`, `apps/api/test/plugins/rateLimit.test.ts` (plus R-1 append-only files) |
| Must not change | page size 200; unauthenticated limits |
| Dependencies | IU-101 (serial) |
| Fixed decisions | In-memory store, single instance |
| Developer discretion | Token verification helper reuse |
| Completion criterion | DoD-default; TC-103 green (smoke in CI; full manually). |
| Open items / risks | none |

#### IU-117 Audit CSV exports and extend the privacy notice

Status: Done (spec v1.28) · Spec v1.21 · Plan v1.1 · Release R1 · EP-15 · Size M · Wave 1 · Parallel-safe with: IU-102, IU-103, IU-118

| Field | Content |
|---|---|
| Objective | Every CSV export is audited before download, works online only, and the privacy notice announces exports and backups once. |
| Traceability | FR-146, FR-035, FR-146 AC2, FR-035 AC3/AC4, API-113, OQ-016, OQ-019, OQ-020, RISK-012 |
| Test-first sequence | 1. TC-109 (api) — red: API-113 route missing (404); download happens without audit · 2. TC-110 (component) — red: privacy section lacks export/backup paragraphs; no update notice · 3. TC-046 (unit) — red: regression only |
| Acceptance criteria | **AC-IU-117-1** (FR-146 AC2) → TC-109: Given any role exporting CSV online, when the export is triggered, then API-113 records `export.csv` with kind, row count and ID/date filter before the file is offered.<br>**AC-IU-117-2** (FR-146 AC2) → TC-109: Given the audit call fails, when the export is triggered, then no file is downloaded and an error is shown.<br>**AC-IU-117-3** (OQ-019) → TC-109: Given the device is offline, when the export button is shown, then it is disabled with an explanatory tooltip.<br>**AC-IU-117-4** (API-113) → TC-109: Given API-113, when called with unknown fields, rowCount > 100000 or a disabled module, then 400 resp. 403.<br>**AC-IU-117-5** (FR-035 AC3) → TC-110: Given the Legal & privacy page in DE and EN, when rendered, then it contains the approved export paragraph and backup sentence (i18n parity).<br>**AC-IU-117-6** (FR-035 AC4) → TC-110: Given PRIVACY_NOTICE_VERSION changed, when a user opens the app, then a one-time notice with link appears once per user and device, not after dismissal; no consent prompt. |
| Implementation steps | See spec Ch. 15.4 IU-117; implement in the order of the test-first sequence |
| Write set | `apps/api/src/modules/auditLog/auditLog.route.ts`, `apps/api/src/modules/auditLog/auditLog.service.ts`, `packages/shared-types/src/auditLog.ts`, `apps/web/js/csv.js`, `apps/web/js/modules/times.js`, `apps/web/js/modules/sessions.js`, `apps/web/js/modules/attendanceOverview.js`, `apps/web/js/modules/info.js`, `apps/web/js/app.js`, `apps/web/js/oneTimeNotices.js` (plus R-1 append-only files) |
| Must not change | CSV format (FR-146); consent version (FR-130) |
| Dependencies | IU-116 (serial) |
| Fixed decisions | No offline queue; all roles audited; filter as IDs/dates only; notice state in localStorage keyed by user ID |
| Developer discretion | oneTimeNotices.js helper shape (reused by IU-124, IU-130) |
| Completion criterion | DoD-default; TC-109, TC-110, TC-046 green. |
| Open items / risks | none |

#### IU-118 Enforce 180-day retention

Status: Done (spec v1.26) · Spec v1.21 · Plan v1.1 · Release R1 · EP-14 · Size M · Wave 1 · Parallel-safe with: IU-102, IU-103, IU-117

| Field | Content |
|---|---|
| Objective | Soft-deleted rows, stale invitations and tokens are hard-deleted after 180 days with tombstones for synced rows. |
| Traceability | NFR-PRIV-002, BR-037, OQ-014 |
| Test-first sequence | 1. TC-111 (integration) — red: rows soft-deleted 181 days ago still present |
| Acceptance criteria | **AC-IU-118-1** (BR-037) → TC-111: Given synced rows soft-deleted 181 d / 179 d ago, when the daily job runs, then the older are hard-deleted with a tombstone, the younger kept.<br>**AC-IU-118-2** (NFR-PRIV-002) → TC-111: Given invitations and refresh/reset tokens expired, used or revoked 181 d ago, when the job runs, then they are deleted; younger ones kept.<br>**AC-IU-118-3** (BR-037) → TC-111: Given an offline device holding a purged row, when it pulls next, then the row disappears via the tombstone.<br>**AC-IU-118-4** (OQ-014) → TC-111: Given a configured retention above 180 d, when the API starts, then configuration validation rejects it (180 d maximum). |
| Implementation steps | See spec Ch. 15.4 IU-118; implement in the order of the test-first sequence |
| Write set | `apps/api/src/jobs/purgeRetention.ts`, `apps/api/src/jobs/scheduler/schedule.ts`, `apps/api/src/jobs/erasure.repository.ts`, `apps/api/test-integration/retention.integration.test.ts` (plus R-1 append-only files) |
| Must not change | audit log 365 d retention; tombstone 180 d after creation |
| Dependencies | IU-105 (serial) |
| Fixed decisions | 180 d maximum, env-configurable lower |
| Developer discretion | New job vs. extension of purge job internals |
| Completion criterion | DoD-default; TC-111 green; job health `ok`. |
| Open items / risks | none |

### Wave 2

#### IU-104 Remove legacy User.role column

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-14 · Size S · Wave 2 · Parallel-safe with: IU-115, IU-123, IU-130

| Field | Content |
|---|---|
| Objective | Only `roles` is read and written; the legacy column is dropped by migration. |
| Traceability | Ch. 7.11, ENT-User |
| Test-first sequence | 1. TC-130 (integration) — red: grep-based test finds `.role` usages on users; migration absent |
| Acceptance criteria | **AC-IU-104-1** (Ch. 7.11) → TC-130: Given the codebase, when the test runs, then no read or write of User.role remains (repos, scripts, seed).<br>**AC-IU-104-2** (NFR-MAINT-005) → TC-130: Given a fresh database, when migrations deploy, then the column is gone and all integration tests pass. |
| Implementation steps | See spec Ch. 15.4 IU-104; implement in the order of the test-first sequence |
| Write set | `migration-chain`, `apps/api/prisma/schema.prisma`, `apps/api/src/modules/auth/*.repository.ts`, `apps/api/src/modules/invitations/*.repository.ts`, `apps/api/scripts/*`, `apps/api/prisma/seed.ts` (plus R-1 append-only files) |
| Must not change | roles semantics |
| Dependencies | IU-105 (serial), IU-102 (serial) |
| Fixed decisions | Single migration |
| Developer discretion | — |
| Completion criterion | DoD-default incl. integration suite; migration applied in CI. |
| Open items / risks | none |

#### IU-115 Warn before deletion discards unsynced changes

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-14 · Size S · Wave 2 · Parallel-safe with: IU-104, IU-123, IU-130

| Field | Content |
|---|---|
| Objective | Users are told how many local changes would be lost and must confirm before deletion. |
| Traceability | FR-132, FR-132 AC4, Q-m11, OQ-018 |
| Test-first sequence | 1. TC-107 (component) — red: dialog deletes without sync attempt or warning |
| Acceptance criteria | **AC-IU-115-1** (FR-132 AC4) → TC-107: Given pending outbox changes and connectivity, when the user starts deletion, then a sync runs first; if it empties the outbox no warning is shown.<br>**AC-IU-115-2** (FR-132 AC4) → TC-107: Given changes remain after the sync, when the dialog continues, then it shows their number and calls DELETE /api/me only after explicit confirmation.<br>**AC-IU-115-3** (FR-132 AC4) → TC-107: Given the warning is shown, when the user cancels, then no server call; account and local data untouched. |
| Implementation steps | See spec Ch. 15.4 IU-115; implement in the order of the test-first sequence |
| Write set | `apps/web/js/modules/profile.js` (plus R-1 append-only files) |
| Must not change | logout flow in app.js |
| Dependencies | IU-102 (serial) |
| Fixed decisions | Reuse logout pattern and topbar.logoutPendingSync* wording |
| Developer discretion | Dialog step order details |
| Completion criterion | DoD-default; TC-107 green. |
| Open items / risks | none |

#### IU-123 In-app security alerts and log hygiene

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-OPS · Size M · Wave 2 · Parallel-safe with: IU-104, IU-115, IU-130

| Field | Content |
|---|---|
| Objective | Security events trigger throttled operator e-mails, and logs never contain e-mail addresses, tokens or bodies. |
| Traceability | NFR-OPS-001, NFR-OPS-002 (f) |
| Test-first sequence | 1. TC-119 (unit) — red: no alert on refresh-token reuse; logger output contains query tokens and e-mail addresses |
| Acceptance criteria | **AC-IU-123-1** (NFR-OPS-002 (f)) → TC-119: Given audit action auth.refreshTokenReuse or auth.mfaLocked twice within an hour, when recorded, then one e-mail per type per hour with user and club IDs only.<br>**AC-IU-123-2** (NFR-OPS-002 (f)) → TC-119: Given 21 auth.loginFailed within a rolling hour installation-wide, when recorded, then exactly one alert.<br>**AC-IU-123-3** (NFR-OPS-002) → TC-119: Given the mailer fails, when an alert is due, then the triggering request still succeeds.<br>**AC-IU-123-4** (NFR-OPS-001) → TC-119: Given requests with authorization header, body or token query, when logged, then only method, path (no query), status, duration and IP appear.<br>**AC-IU-123-5** (NFR-OPS-001) → TC-119: Given a failing qualification reminder, when logged, then the message names the user ID, not the e-mail; production start without OPERATOR_ALERT_EMAIL logs a warning. |
| Implementation steps | See spec Ch. 15.4 IU-123; implement in the order of the test-first sequence |
| Write set | `apps/api/src/modules/alerts/*`, `apps/api/src/modules/auditLog/auditLog.service.ts`, `apps/api/src/app.ts#logger`, `apps/api/src/jobs/notifyExpiringQualifications.ts` (plus R-1 append-only files) |
| Must not change | audit log content |
| Dependencies | IU-117 (serial) |
| Fixed decisions | In-memory throttle per instance |
| Developer discretion | Hook mechanism |
| Completion criterion | DoD-default; TC-119 green. |
| Open items / risks | none |

#### IU-130 Health data minimisation

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-15 · Size M · Wave 2 · Parallel-safe with: IU-104, IU-115, IU-123

| Field | Content |
|---|---|
| Objective | The app stops inviting medical details: relabelled category, hints, fixed absence reason, admin review notice and privacy sentence. |
| Traceability | FR-153, FR-065, FR-069, FR-035, BR-043, NFR-PRIV-007, FR-065 AC3, FR-035 AC5, RISK-007, AS-011 |
| Test-first sequence | 1. TC-128 (unit) — red: label still 'Gesundheit / Belastung'; schema rejects absenceReason; no hints/notice/sentence · 2. TC-140 (contract) — red: legacy attendance record without absenceReason not covered by a test · 3. TC-046 (unit) — red: regression only |
| Acceptance criteria | **AC-IU-130-1** (FR-153 AC1) → TC-128: Given existing action items with key `verletzung`, when listed in DE/EN, then the label is „Belastung“/'Load' and the stored key is unchanged.<br>**AC-IU-130-2** (FR-153 AC2) → TC-128: Given attendance note, athlete notes, action item description, trainer note, when the forms render, then the approved hint is shown below each field in DE and EN.<br>**AC-IU-130-3** (BR-043, FR-065 AC3) → TC-128: Given an absent athlete saved without a choice / a present athlete with a reason, when the session is saved and pushed, then absenceReason is `unspecified` resp. normalised to null.<br>**AC-IU-130-4** (NFR-MAINT-008) → TC-140: Given a legacy attendance record without absenceReason, when validated by the shared schema, then it is valid and reads as null/unspecified.<br>**AC-IU-130-5** (FR-069) → TC-128, TC-046: Given the attendance CSV, when exported, then it has the translated absence-reason column after 'present', empty for present athletes.<br>**AC-IU-130-6** (FR-153 AC4) → TC-128: Given an admin after the update / a trainer, when the app starts, then the review notice appears once per admin and device; never for other roles.<br>**AC-IU-130-7** (FR-035 AC5) → TC-128: Given Legal & privacy in DE and EN, when rendered, then the approved RPE/no-medical-data sentence is present; PRIVACY_NOTICE_VERSION incremented if IU-117 already released. |
| Implementation steps | See spec Ch. 15.4 IU-130; implement in the order of the test-first sequence |
| Write set | `packages/shared-types/src/entities.ts`, `apps/web/js/refdata.js`, `apps/web/js/modules/sessions.js`, `apps/web/js/modules/athletes.js`, `apps/web/js/modules/actionItems.js`, `apps/web/js/modules/csvExports.js`, `apps/web/js/modules/info.js`, `apps/web/js/app.js` (plus R-1 append-only files) |
| Must not change | statistics and early warning; existing data; category key |
| Dependencies | IU-117 (serial) |
| Fixed decisions | Normalisation in the shared Zod schema (transform), not in sync.service; no consent feature |
| Developer discretion | Hint component shape |
| Completion criterion | DoD-default; TC-128, TC-140, TC-046 green; i18n parity green. |
| Open items / risks | AS-011 (non-blocking): Legal review may change the privacy sentence; release gate in IU-132 |

### Wave 3

#### IU-120 Notification recipients and announcement feed for parents/referees

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-10 · Size L · Wave 3 · Parallel-safe with: IU-124, IU-127

| Field | Content |
|---|---|
| Objective | Announcements and session reminders reach the decided recipients, and parents/referees can read announcements online. |
| Traceability | FR-097, FR-100, BR-038, BR-039, API-114, SCR-042, OQ-012, RISK-011 |
| Test-first sequence | 1. TC-112 (unit) — red: recipient selection follows old rules · 2. TC-113 (api) — red: API-114 missing (404) · 3. TC-024 (unit) — red: regression only |
| Acceptance criteria | **AC-IU-120-1** (BR-038) → TC-112: Given a club-wide announcement, when notified, then all active club accounts incl. parents/referees except the author.<br>**AC-IU-120-2** (BR-038) → TC-112: Given a group announcement, when notified, then group trainers, all admins, group athletes, parents of group athletes under 18 only.<br>**AC-IU-120-3** (BR-039) → TC-112: Given a session reminder, when sent, then coaches, else group trainers, else all trainers; attendance athletes and their parents under 18; no admin-only accounts.<br>**AC-IU-120-4** (FR-100) → TC-113: Given a parent / referee / other role, when GET API-114, then club-wide + children's groups / club-wide only / 403; pages of 20; no comments or e-mails.<br>**AC-IU-120-5** (FR-100, FR-097 AC5) → TC-113: Given parent view and SCR-042, when rendered online, then the feed is shown read-only; push URLs open the right screen per role. |
| Implementation steps | See spec Ch. 15.4 IU-120; implement in the order of the test-first sequence |
| Write set | `apps/api/src/modules/sync/announcementRecipients.repository.ts`, `apps/api/src/jobs/sessionReminder.repository.ts`, `apps/api/src/db/clubStaff.ts`, `apps/api/src/modules/announcements/*`, `apps/api/src/modules/sync/sync.announcementNotify.ts`, `apps/web/js/modules/parentView.js`, `apps/web/js/modules/announcementFeed.js`, `apps/web/js/views.js` (plus R-1 append-only files) |
| Must not change | sync access rules for parents/referees |
| Dependencies | IU-123 (priority) |
| Fixed decisions | Parent links per BR-025; online only, no comments |
| Developer discretion | Feed paging implementation |
| Completion criterion | DoD-default; TC-112, TC-113, TC-024 green; openapi regenerated (R-5). |
| Open items / risks | none |

#### IU-124 Release versioning, CHANGELOG and What's new

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-REL · Size M · Wave 3 · Parallel-safe with: IU-120, IU-127

| Field | Content |
|---|---|
| Objective | One SemVer release version is visible in /health and the profile, kept in sync by a script, with a changelog and an admin What's-new dialog. |
| Traceability | FR-148, NFR-MAINT-007, ADR-015, API-047 |
| Test-first sequence | 1. TC-122 (unit) — red: sync-version script, version.js and /health version missing |
| Acceptance criteria | **AC-IU-124-1** (NFR-MAINT-007) → TC-122: Given root package.json version X.Y.Z, when sync-version runs, then version.js exports X.Y.Z and CACHE_VERSION is lane1-vX.Y.Z; CI fails when they differ.<br>**AC-IU-124-2** (FR-148) → TC-122: Given a running API, when GET /health, then the body contains `version`.<br>**AC-IU-124-3** (FR-148 AC1/AC2) → TC-122: Given an admin after an update with a releaseNotes entry / a trainer / a first install / no entry, when the app starts, then the dialog shows once only for the admin case.<br>**AC-IU-124-4** (FR-148) → TC-122: Given the profile screen, when rendered, then the footer shows 'Version X.Y.Z'. |
| Implementation steps | See spec Ch. 15.4 IU-124; implement in the order of the test-first sequence |
| Write set | `package.json#version`, `scripts/sync-version.mjs`, `apps/web/js/version.js`, `apps/web/js/releaseNotes.js`, `apps/web/js/modules/profile.js`, `apps/web/js/app.js`, `apps/web/sw.js`, `apps/api/src/modules/health/health.route.ts`, `CHANGELOG.md`, `docs/deployment/*.md`, `.github/workflows/ci.yml` (plus R-1 append-only files) |
| Must not change | SW update flow |
| Dependencies | IU-115 (serial), IU-130 (serial), IU-119 (serial), IU-106 (serial) |
| Fixed decisions | Monorepo SemVer; tag vX.Y.Z per deployment; seen version in localStorage |
| Developer discretion | Release-notes data shape |
| Completion criterion | DoD-default; TC-122 green; CHANGELOG.md and release steps in deployment guide. |
| Open items / risks | none |

#### IU-127 Unsupported-browser notice and accessibility statement

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-QA · Size S · Wave 3 · Parallel-safe with: IU-120, IU-124

| Field | Content |
|---|---|
| Objective | Unsupported browsers get a clear notice instead of a broken app, and an accessibility statement is public. |
| Traceability | FR-149, FR-152, NFR-COMP-001, NFR-A11Y-003 |
| Test-first sequence | 1. TC-124 (unit) — red: browserCheck.js missing; app boots without IndexedDB · 2. TC-125 (unit) — red: statement section missing |
| Acceptance criteria | **AC-IU-127-1** (FR-149 AC1) → TC-124: Given a browser without Service Worker, IndexedDB or crypto.randomUUID, when index.html loads, then the DE/EN notice with the supported list is shown and app.js does not start.<br>**AC-IU-127-2** (FR-149 AC2) → TC-124: Given a supported browser, when index.html loads, then the app boots normally.<br>**AC-IU-127-3** (FR-152) → TC-125: Given not logged in, DE and EN, when the statement is opened from login or SCR-006, then target, exceptions, limitations, review date and operatorContactEmail are shown. |
| Implementation steps | See spec Ch. 15.4 IU-127; implement in the order of the test-first sequence |
| Write set | `apps/web/index.html`, `apps/web/js/browserCheck.js`, `apps/web/js/modules/info.js` (plus R-1 append-only files) |
| Must not change | feature detection of optional features |
| Dependencies | IU-130 (serial) |
| Fixed decisions | Classic script + nomodule; no UA sniffing |
| Developer discretion | Notice markup |
| Completion criterion | DoD-default; TC-124, TC-125, i18n parity green. |
| Open items / risks | none |

### Wave 4

#### IU-107 Monitoring and alerting baseline (operations)

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-OPS · Size M · Wave 4 · Parallel-safe with: IU-109, IU-121, IU-125, IU-128, IU-129

| Field | Content |
|---|---|
| Objective | Operators are alerted by e-mail on downtime, stale jobs, backup failure, certificate expiry and full disks; logs rotate after 14 days. |
| Traceability | NFR-OPS-001, NFR-OPS-002, RISK-004, Q-M05 |
| Test-first sequence | 1. TC-118 (nfr) — red: alert CLI and check scripts missing |
| Acceptance criteria | **AC-IU-107-1** (NFR-OPS-002) → TC-118: Given OPERATOR_ALERT_EMAIL set, when npm run alert -- --subject s --body b, then one e-mail is sent via the existing mailer; unset → logged only.<br>**AC-IU-107-2** (NFR-OPS-002 (d)(e)) → TC-118: Given a certificate valid 13 d / 15 d, disk at 81 % / 79 %, when the cron checks run, then alerts only for 13 d and 81 %.<br>**AC-IU-107-3** (NFR-OPS-002 (c)) → TC-118: Given the backup script fails, when it exits, then the alert CLI is called.<br>**AC-IU-107-4** (NFR-OPS-001, NFR-OPS-002 (a)) → TC-118: Given the pm2-logrotate configuration, when applied, then daily rotation, 14 files kept; deployment guides describe the uptime check (5 min, content check) and monthly review. |
| Implementation steps | See spec Ch. 15.4 IU-107; implement in the order of the test-first sequence |
| Write set | `apps/api/scripts/alert.ts`, `scripts/check-cert.sh`, `scripts/check-disk.sh`, `scripts/backup.sh`, `ecosystem.config.cjs`, `docs/deployment/*.md`, `apps/api/test-ops/alerts.test.sh` (plus R-1 append-only files) |
| Must not change | mailer behaviour for app e-mails |
| Dependencies | IU-119 (hard), IU-124 (serial) |
| Fixed decisions | E-mail only; no central logging |
| Developer discretion | Script structure |
| Completion criterion | DoD-default; TC-118 green; runbook section present. |
| Open items / risks | OPS-2 (non-blocking): Operator selects uptime service |

#### IU-109 Internal OpenAPI document with CI drift check

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-REL · Size M · Wave 4 · Parallel-safe with: IU-107, IU-121, IU-125, IU-128, IU-129

| Field | Content |
|---|---|
| Objective | An OpenAPI 3.1 document generated from the Zod schemas and routes is committed and kept in sync by CI. |
| Traceability | NFR-MAINT-009, Ch. 9.6, Q-m05 |
| Test-first sequence | 1. TC-120 (contract) — red: generator script and docs/api/openapi.json missing |
| Acceptance criteria | **AC-IU-109-1** (NFR-MAINT-009) → TC-120: Given the API route table, when npm run openapi runs, then a valid OpenAPI 3.1 document covering every registered route is written.<br>**AC-IU-109-2** (NFR-MAINT-009) → TC-120: Given a route change without regenerated document, when CI runs, then the drift step fails (git diff --exit-code).<br>**AC-IU-109-3** (NFR-MAINT-009) → TC-120: Given the running API, when any path requested, then no OpenAPI/Swagger route is served. |
| Implementation steps | See spec Ch. 15.4 IU-109; implement in the order of the test-first sequence |
| Write set | `apps/api/scripts/openapi.ts`, `docs/api/openapi.json`, `.github/workflows/ci.yml` (plus R-1 append-only files) |
| Must not change | route behaviour |
| Dependencies | IU-124 (serial) |
| Fixed decisions | Internal only |
| Developer discretion | Generator library choice within existing deps or approved dev dep |
| Completion criterion | DoD-default; TC-120 green. From then on rule R-5 applies. |
| Open items / risks | none |

#### IU-121 Push settings per notification type

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-10 · Size M · Wave 4 · Parallel-safe with: IU-107, IU-109, IU-125, IU-128, IU-129

| Field | Content |
|---|---|
| Objective | Users switch each push type on or off for all their devices; e-mails are unaffected. |
| Traceability | FR-101, FR-097, BR-040, API-115, API-116, ENT-User |
| Test-first sequence | 1. TC-114 (api) — red: API-115/116 missing; push sent regardless of preference |
| Acceptance criteria | **AC-IU-121-1** (FR-101) → TC-114: Given a new user, when GET API-115, then all four types on.<br>**AC-IU-121-2** (BR-040) → TC-114: Given announcements switched off, when an announcement is created, then no push to any of the user's devices; e-mails still sent where applicable.<br>**AC-IU-121-3** (API-116) → TC-114: Given an unknown type, when PUT API-116, then 400.<br>**AC-IU-121-4** (FR-101) → TC-114: Given My profile, when rendered, then the four toggles reflect and change the stored preferences. |
| Implementation steps | See spec Ch. 15.4 IU-121; implement in the order of the test-first sequence |
| Write set | `migration-chain`, `apps/api/prisma/schema.prisma`, `packages/shared-types/src/push.ts`, `apps/api/src/push/sendToUsers.ts`, `apps/api/src/modules/sync/sync.announcementNotify.ts`, `apps/web/js/modules/profile.js` (plus R-1 append-only files) |
| Must not change | e-mail sending |
| Dependencies | IU-120 (serial), IU-104 (serial), IU-124 (serial) |
| Fixed decisions | Default on; per user |
| Developer discretion | Settings layout |
| Completion criterion | DoD-default incl. integration; TC-114 green; openapi regenerated (R-5). |
| Open items / risks | none |

#### IU-125 Client version header, minimum version and payload compatibility

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-REL · Size L · Wave 4 · Parallel-safe with: IU-107, IU-109, IU-121, IU-128, IU-129

| Field | Content |
|---|---|
| Objective | Outdated clients are stopped safely with their outbox intact, and older payloads keep syncing within the compatibility window. |
| Traceability | FR-147, NFR-MAINT-008, BR-042, ADR-015, RISK-010 |
| Test-first sequence | 1. TC-121 (integration) — red: no header sent; server never answers 426 · 2. TC-123 (unit) — red: unknown field rejected by strict schema; no fixture folder · 3. TC-011 (unit) — red: regression only |
| Acceptance criteria | **AC-IU-125-1** (FR-147) → TC-121: Given the web app, when sends any API request, then it carries X-Client-Version = APP_VERSION.<br>**AC-IU-125-2** (FR-147 AC1) → TC-121: Given MIN_CLIENT_VERSION=1.4.0 and a 1.3.2 or header-less client, when pull or push, then 426 `client_outdated` with minVersion; nothing written.<br>**AC-IU-125-3** (FR-147 AC2) → TC-121: Given a 426 on the client, when received, then sync pauses, outbox unchanged, SW update check, blocking reload banner (DE/EN); after reload the outbox is pushed.<br>**AC-IU-125-4** (FR-147 AC3/AC4) → TC-121: Given MIN_CLIENT_VERSION unset, or /health and POST /auth/refresh, when requested, then no version check.<br>**AC-IU-125-5** (BR-042) → TC-123: Given a sync payload with an unknown field, when pushed, then the field is stripped, the event applied, and a warning logs store and field names only.<br>**AC-IU-125-6** (NFR-MAINT-008) → TC-123, TC-011: Given committed fixtures of earlier releases, when the fixture test runs, then they validate and apply; missing optional fields get defaults. |
| Implementation steps | See spec Ch. 15.4 IU-125; implement in the order of the test-first sequence |
| Write set | `apps/web/js/apiClient.js#request`, `apps/web/js/syncClient.js`, `apps/web/js/swUpdate.js`, `apps/api/src/plugins/clientVersion.ts`, `apps/api/src/modules/sync/sync.service.ts`, `packages/sync-protocol/test/fixtures/*`, `CONTRIBUTING.md` (plus R-1 append-only files) |
| Must not change | request schemas outside sync push (.strict()); URL structure |
| Dependencies | IU-124 (hard), IU-101 (serial), IU-116 (serial) |
| Fixed decisions | Missing header = outdated when minimum set; exemptions /health and POST /auth/refresh |
| Developer discretion | SemVer comparison helper |
| Completion criterion | DoD-default; TC-121, TC-123 and existing sync tests green. |
| Open items / risks | none |

#### IU-128 Normal-peak load scenario, thresholds and reference measurement

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-NFR · Size M · Wave 4 · Parallel-safe with: IU-107, IU-109, IU-121, IU-125, IU-129

| Field | Content |
|---|---|
| Objective | Release builds are checked against the decided p95 targets on reference hardware, and the first measurement is recorded. |
| Traceability | NFR-PERF-005, NFR-PERF-009, NFR-PERF-010, NFR-SCAL-003, RISK-013 |
| Test-first sequence | 1. TC-126 (nfr) — red: scenario normal-peak and new thresholds missing |
| Acceptance criteria | **AC-IU-128-1** (NFR-PERF-005) → TC-126: Given LOAD_PROFILE=full, when npm run test:load:release runs, then normal-peak measures login, reads, pull pages, push batches and one complete initial sync and checks each p95 threshold.<br>**AC-IU-128-2** (NFR-PERF-010) → TC-126: Given the stress scenarios, when run, then they fail on any non-retried error, lost/duplicate event or request > 30 s.<br>**AC-IU-128-3** (NFR-PERF-009, RISK-013) → TC-126: Given a 2 vCPU / 4 GB host, when the release run is executed once, then results are recorded in NFR-PERF-004 and the release checklist; each missed target becomes a finding with the measured value. |
| Implementation steps | See spec Ch. 15.4 IU-128; implement in the order of the test-first sequence |
| Write set | `apps/api/test-load/*`, `apps/api/package.json#scripts`, `docs/release-checklist.md` (plus R-1 append-only files) |
| Must not change | production code; CI smoke profile |
| Dependencies | IU-103 (serial), IU-124 (hard) |
| Fixed decisions | CI keeps smoke without thresholds |
| Developer discretion | Scenario structure |
| Completion criterion | Scenario + thresholds merged; reference run recorded; TC-126 passes or misses recorded as findings. |
| Open items / risks | none |

#### IU-129 Client performance checks (throttled)

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-NFR · Size M · Wave 4 · Parallel-safe with: IU-107, IU-109, IU-121, IU-125, IU-128

| Field | Content |
|---|---|
| Objective | Client responsiveness targets are measured on throttled Chromium with the full club data set before releases. |
| Traceability | NFR-PERF-007 |
| Test-first sequence | 1. TC-127 (e2e) — red: perf spec and performance marks missing |
| Acceptance criteria | **AC-IU-129-1** (NFR-PERF-007) → TC-127: Given the full data set synced and 4× CPU throttling, when 20 offline starts, then p95 start-to-interactive dashboard is reported against 3 s.<br>**AC-IU-129-2** (NFR-PERF-007) → TC-127: Given the same setup, when 20 view switches/plan opens and live-mode inputs, then p95 reported against 1 s and 100 ms.<br>**AC-IU-129-3** (NFR-PERF-007) → TC-127: Given a missed target, when the run ends, then it is recorded as a finding with the measured value; the script is not part of the CI gate. |
| Implementation steps | See spec Ch. 15.4 IU-129; implement in the order of the test-first sequence |
| Write set | `e2e/perf.spec.ts`, `apps/web/js/app.js`, `apps/web/js/modules/competitionLive.js` (plus R-1 append-only files) |
| Must not change | UI behaviour |
| Dependencies | IU-106 (hard), IU-124 (serial) |
| Fixed decisions | Chromium only via CDP throttling |
| Developer discretion | Mark names |
| Completion criterion | Spec runs and reports; results in release checklist. |
| Open items / risks | none |

### Wave 5

#### IU-113 Calculated personal bests per course

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-08 · Size L · Wave 5 · Parallel-safe with: IU-122, IU-126

| Field | Content |
|---|---|
| Objective | PBs are calculated by one shared function per athlete, event and course everywhere; the stored flag is no longer used. |
| Traceability | FR-085, FR-089, FR-099, BR-024, OQ-011, Q-m03 |
| Test-first sequence | 1. TC-115 (unit) — red: shared PB function missing · 2. TC-142 (component) — red: manual PB checkbox still rendered · 3. TC-045 (unit) — red: regression, adjusted · 4. TC-046 (unit) — red: regression, adjusted · 5. TC-023 (api) — red: regression, adjusted |
| Acceptance criteria | **AC-IU-113-1** (BR-024) → TC-115: Given results of one athlete/event in LCM and SCM incl. training times and DSQ, when the PB is computed, then one PB per course from valid competition results only.<br>**AC-IU-113-2** (BR-024) → TC-115: Given two equal best times, when computed, then the earlier result is the PB.<br>**AC-IU-113-3** (BR-024) → TC-115: Given the PB result deleted or corrected, when views refresh, then the PB changes immediately.<br>**AC-IU-113-4** (FR-099) → TC-115, TC-023: Given the parent overview (server) and the client, when same data, then the same PB.<br>**AC-IU-113-5** (BR-024) → TC-142, TC-045: Given times, competitions, live mode, import, when rendered or saved, then no manual PB checkbox; isPB is neither written nor read.<br>**AC-IU-113-6** (FR-089 AC5) → TC-046: Given the results CSV, when exported, then the PB column uses the calculated PB. |
| Implementation steps | See spec Ch. 15.4 IU-113; implement in the order of the test-first sequence |
| Write set | `packages/shared-types/src/personalBest.ts`, `apps/web/js/swimTime.js`, `apps/web/js/modules/times.js`, `apps/web/js/modules/competitions.js`, `apps/web/js/modules/competitionLive.js`, `apps/web/js/modules/dashboard.js`, `apps/web/js/modules/csvExports.js`, `apps/web/js/resultsImport/importRunner.js`, `apps/api/src/modules/parents/parents.overview.repository.ts` (plus R-1 append-only files) |
| Must not change | isPB in schema and payloads (kept, unused) |
| Dependencies | IU-130 (serial), IU-129 (serial) |
| Fixed decisions | No migration |
| Developer discretion | Location of shared function within shared-types |
| Completion criterion | DoD-default; TC-115, TC-142, TC-045, TC-046, TC-023 green. |
| Open items / risks | none |

#### IU-122 Club setting for early-warning thresholds

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-08 · Size M · Wave 5 · Parallel-safe with: IU-113, IU-126

| Field | Content |
|---|---|
| Objective | Trainers and admins set the club's two early-warning thresholds; the warning list uses them, also offline. |
| Traceability | FR-102, FR-086, BR-041, API-117, API-118, ENT-Club |
| Test-first sequence | 1. TC-116 (api) — red: API-117/118 missing; thresholds fixed |
| Acceptance criteria | **AC-IU-122-1** (BR-041, FR-086 AC2) → TC-116: Given no club setting, when the warning list is computed, then defaults 50 % / 30 points.<br>**AC-IU-122-2** (FR-102) → TC-116: Given threshold 65 / drop 20, when saved by a trainer, then the list uses them and an audit entry records old/new values.<br>**AC-IU-122-3** (API-118) → TC-116: Given 95, 12 or 7 (out of range/step) / an athlete, when PUT API-118, then 400 / 403.<br>**AC-IU-122-4** (FR-102) → TC-116: Given reset / offline, when used, then defaults restored / cached values applied. |
| Implementation steps | See spec Ch. 15.4 IU-122; implement in the order of the test-first sequence |
| Write set | `migration-chain`, `apps/api/prisma/schema.prisma`, `apps/api/src/modules/clubSettings/*`, `packages/shared-types/src/clubSettings.ts`, `apps/web/js/modules/stats.js`, `apps/web/js/modules/attendanceStats.js`, `apps/web/js/db.js` (plus R-1 append-only files) |
| Must not change | window sizes 4/8/12 |
| Dependencies | IU-121 (serial) |
| Fixed decisions | Only the two thresholds; per club |
| Developer discretion | Cache location in IndexedDB |
| Completion criterion | DoD-default incl. integration; TC-116 green; openapi regenerated (R-5). |
| Open items / risks | none |

#### IU-126 Accessibility gate and manual release checklist

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-QA · Size M · Wave 5 · Parallel-safe with: IU-113, IU-122

| Field | Content |
|---|---|
| Objective | CI blocks critical/serious WCAG 2.2 AA violations on the main screens, and a manual checklist covers each MAJOR release. |
| Traceability | NFR-A11Y-002, NFR-A11Y-003 |
| Test-first sequence | 1. TC-105 (e2e) — red: axe scans missing |
| Acceptance criteria | **AC-IU-126-1** (NFR-A11Y-002) → TC-105: Given login, dashboard, plan editor, live mode, profile, user management in DE, when the axe spec runs with wcag2a/2aa/21aa/22aa, then critical/serious fail the job; moderate/minor go to a report artifact.<br>**AC-IU-126-2** (NFR-A11Y-002) → TC-105: Given the first run, when finds violations, then each is recorded as a backlog item in docs/todo.md and the gate is introduced green via an explicit, dated baseline list.<br>**AC-IU-126-3** (NFR-A11Y-002) → TC-105: Given the release checklist, when a MAJOR release is prepared, then it links docs/accessibility-checklist.md (keyboard, NVDA+Firefox, VoiceOver+iOS, real iPhone incl. installed PWA/Web Push). |
| Implementation steps | See spec Ch. 15.4 IU-126; implement in the order of the test-first sequence |
| Write set | `e2e/a11y.spec.ts`, `e2e/package.json`, `docs/accessibility-checklist.md`, `docs/todo.md`, `docs/release-checklist.md` (plus R-1 append-only files) |
| Must not change | UI code |
| Dependencies | IU-106 (hard), IU-128 (serial) |
| Fixed decisions | No UI redesign here; fixes are separate items |
| Developer discretion | Report format |
| Completion criterion | DoD-default; TC-105 automated part green; checklist exists. |
| Open items / risks | none |

### Wave 6

#### IU-108 Remove remaining review markers

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-QA · Size S · Wave 6 · Parallel-safe with: —

| Field | Content |
|---|---|
| Objective | No code comment refers to review history. |
| Traceability | NFR-MAINT-006 |
| Test-first sequence | 1. TC-133 (unit) — red: check-review-markers.sh against repo root reports markers |
| Acceptance criteria | **AC-IU-108-1** (NFR-MAINT-006) → TC-133: Given the repository, when check-review-markers.sh runs against the root, then no markers reported.<br>**AC-IU-108-2** (NFR-MAINT-006) → TC-133: Given the full suite, when run, then green with no behaviour change (comment-only diff). |
| Implementation steps | See spec Ch. 15.4 IU-108; implement in the order of the test-first sequence |
| Write set | `repo-wide comments` (plus R-1 append-only files) |
| Must not change | any code |
| Dependencies | IU-113 (serial), IU-122 (serial), IU-127 (serial), IU-109 (serial), IU-125 (serial), IU-110 (serial), IU-118 (serial), IU-107 (serial), IU-126 (serial), IU-112 (serial), IU-131 (serial) |
| Fixed decisions | Comments only |
| Developer discretion | Wording |
| Completion criterion | DoD-default; marker check clean. |
| Open items / risks | none |

### Wave 7

#### IU-132 Release verification R1/R2

Status: Ready · Spec v1.21 · Plan v1.1 · Release R1 · EP-REL · Size M · Wave 7 · Parallel-safe with: —

| Field | Content |
|---|---|
| Objective | Before tagging the release, all release-time checks are run on reference hardware and recorded, and the legal review gate is passed. |
| Traceability | NFR-PERF-005, NFR-PERF-007, NFR-A11Y-002, NFR-AVAIL-002, AS-011, AS-001 |
| Test-first sequence | 1. TC-126 (nfr) — red: not yet run on release build · 2. TC-127 (nfr) — red: not yet run · 3. TC-105 (e2e) — red: manual part not done · 4. TC-117 (nfr) — red: drill not done · 5. TC-143 (nfr) — red: release checklist incomplete · 6. TC-122 (unit) — red: regression: version consistency |
| Acceptance criteria | **AC-IU-132-1** (NFR-PERF-005, NFR-PERF-007) → TC-126, TC-127: Given the release candidate on 2 vCPU / 4 GB, when test:load:release and the perf spec run, then results recorded; misses have findings.<br>**AC-IU-132-2** (NFR-A11Y-002, NFR-AVAIL-002) → TC-105, TC-117: Given the release candidate, when the manual accessibility checklist and a restore drill are done, then both logged without open AA failures or drill failures.<br>**AC-IU-132-3** (AS-011) → TC-143: Given the legal review of AS-011, when the privacy texts are final, then the review is recorded as passed or change requests are applied before tagging.<br>**AC-IU-132-4** (NFR-MAINT-007) → TC-143, TC-122: Given all checks passed, when the release is tagged, then CHANGELOG, version, tag vX.Y.Z and spec change log are consistent. |
| Implementation steps | See spec Ch. 15.4 IU-132; implement in the order of the test-first sequence |
| Write set | `docs/release-checklist.md`, `CHANGELOG.md#release` (plus R-1 append-only files) |
| Must not change | code |
| Dependencies | IU-108 (hard), IU-120 (hard), IU-128 (hard), IU-129 (hard), IU-114 (hard), IU-116 (hard), IU-119 (hard), IU-130 (hard), IU-117 (hard), IU-123 (hard), IU-104 (hard) |
| Fixed decisions | Release only after AS-011 review passed |
| Developer discretion | — |
| Completion criterion | Release checklist fully ticked with evidence; tag created. |
| Open items / risks | AS-011 (non-blocking): must pass before tagging; package can start earlier |

## 6 Traceability and coverage

### 6.1 Requirements → packages → ACs → tests

| Requirement | Packages | ACs | Tests |
|---|---|---|---|
| API-113 | IU-117 | AC-IU-117-4 | TC-109 |
| API-116 | IU-121 | AC-IU-121-3 | TC-114 |
| API-118 | IU-122 | AC-IU-122-3 | TC-116 |
| BR-005 | IU-101 | AC-IU-101-1 | TC-101, TC-135 |
| BR-006 | IU-101 | AC-IU-101-2 | TC-101 |
| BR-008 | IU-101 | AC-IU-101-3 | TC-135 |
| BR-013 | IU-102 | AC-IU-102-1, AC-IU-102-3, AC-IU-102-4 | TC-102 |
| BR-017 | IU-116 | AC-IU-116-2 | TC-011, TC-108 |
| BR-024 | IU-113 | AC-IU-113-1, AC-IU-113-2, AC-IU-113-3, AC-IU-113-5 | TC-045, TC-115, TC-142 |
| BR-037 | IU-118 | AC-IU-118-1, AC-IU-118-3 | TC-111 |
| BR-038 | IU-120 | AC-IU-120-1, AC-IU-120-2 | TC-112 |
| BR-039 | IU-120 | AC-IU-120-3 | TC-112 |
| BR-040 | IU-121 | AC-IU-121-2 | TC-114 |
| BR-041 | IU-122 | AC-IU-122-1 | TC-116 |
| BR-042 | IU-125 | AC-IU-125-5 | TC-123 |
| BR-043 | IU-130 | AC-IU-130-3 | TC-128 |
| FR-009 (Must) | IU-102 | AC-IU-102-5 | TC-102, TC-137 |
| FR-035 (Must) | IU-117, IU-130 | AC-IU-117-5, AC-IU-117-6, AC-IU-130-7 | TC-110, TC-128 |
| FR-043 | IU-101 | AC-IU-101-3 | TC-135 |
| FR-056 | IU-110 | AC-IU-110-2 | TC-132 |
| FR-065 (Must) | IU-110, IU-130 | AC-IU-130-3 | TC-128 |
| FR-069 | IU-130 | AC-IU-130-5 | TC-046, TC-128 |
| FR-075 | IU-110 | AC-IU-110-2 | TC-132 |
| FR-085 (Must) | IU-113, IU-116 | AC-IU-116-1, AC-IU-116-3, AC-IU-116-4 | TC-108, TC-138 |
| FR-086 | IU-122 | AC-IU-122-1 | TC-116 |
| FR-089 | IU-113, IU-116 | AC-IU-116-3, AC-IU-113-6 | TC-046, TC-108, TC-138 |
| FR-097 | IU-120, IU-121 | AC-IU-120-5 | TC-113 |
| FR-099 | IU-113 | AC-IU-113-4 | TC-023, TC-115 |
| FR-100 | IU-120 | AC-IU-120-4, AC-IU-120-5 | TC-113 |
| FR-101 | IU-121 | AC-IU-121-1, AC-IU-121-4 | TC-114 |
| FR-102 | IU-122 | AC-IU-122-2, AC-IU-122-4 | TC-116 |
| FR-124 (Must) | IU-101 | AC-IU-101-1 | TC-101, TC-135 |
| FR-132 (Must) | IU-102, IU-114, IU-115 | AC-IU-114-1, AC-IU-114-2, AC-IU-114-3, AC-IU-102-1, AC-IU-102-2, AC-IU-102-5, AC-IU-115-1, AC-IU-115-2, AC-IU-115-3 | TC-019, TC-102, TC-106, TC-107, TC-137 |
| FR-133 (Must) | IU-105 | AC-IU-105-1, AC-IU-105-3 | TC-131 |
| FR-141 | IU-106 | AC-IU-106-2 | TC-104 |
| FR-142 | IU-106 | AC-IU-106-2 | TC-104 |
| FR-146 | IU-117 | AC-IU-117-1, AC-IU-117-2 | TC-109 |
| FR-147 (Must) | IU-125 | AC-IU-125-1, AC-IU-125-2, AC-IU-125-3, AC-IU-125-4 | TC-121 |
| FR-148 | IU-124 | AC-IU-124-2, AC-IU-124-3, AC-IU-124-4 | TC-122 |
| FR-149 | IU-127 | AC-IU-127-1, AC-IU-127-2 | TC-124 |
| FR-152 | IU-127 | AC-IU-127-3 | TC-125 |
| FR-153 (Must) | IU-130 | AC-IU-130-1, AC-IU-130-2, AC-IU-130-6 | TC-128 |
| NFR-A11Y-002 | IU-126, IU-132 | AC-IU-126-1, AC-IU-126-2, AC-IU-126-3, AC-IU-132-2 | TC-105, TC-117 |
| NFR-AVAIL-002 | IU-119, IU-132 | AC-IU-119-4, AC-IU-132-2 | TC-105, TC-117, TC-139 |
| NFR-AVAIL-003 | IU-119 | AC-IU-119-1, AC-IU-119-2, AC-IU-119-3 | TC-117 |
| NFR-COMP-001 | IU-106 | AC-IU-106-3 | TC-104, TC-141 |
| NFR-MAINT-005 | IU-104 | AC-IU-104-2 | TC-130 |
| NFR-MAINT-006 | IU-108 | AC-IU-108-1, AC-IU-108-2 | TC-133 |
| NFR-MAINT-007 | IU-124, IU-132 | AC-IU-124-1, AC-IU-132-4 | TC-122, TC-143 |
| NFR-MAINT-008 | IU-125, IU-130 | AC-IU-130-4, AC-IU-125-6 | TC-011, TC-123, TC-140 |
| NFR-MAINT-009 | IU-109 | AC-IU-109-1, AC-IU-109-2, AC-IU-109-3 | TC-120 |
| NFR-OPS-001 | IU-107, IU-123 | AC-IU-107-4, AC-IU-123-4, AC-IU-123-5 | TC-118, TC-119 |
| NFR-OPS-002 | IU-107, IU-123 | AC-IU-107-1, AC-IU-107-2, AC-IU-107-3, AC-IU-107-4, AC-IU-123-1, AC-IU-123-2, AC-IU-123-3 | TC-118, TC-119 |
| NFR-PERF-005 | IU-128, IU-132 | AC-IU-128-1, AC-IU-132-1 | TC-126, TC-127 |
| NFR-PERF-007 | IU-129, IU-132 | AC-IU-129-1, AC-IU-129-2, AC-IU-129-3, AC-IU-132-1 | TC-126, TC-127 |
| NFR-PERF-009 | IU-128 | AC-IU-128-3 | TC-126 |
| NFR-PERF-010 | IU-128 | AC-IU-128-2 | TC-126 |
| NFR-PRIV-002 | IU-118 | AC-IU-118-2 | TC-111 |
| NFR-REL-002 | IU-101 | AC-IU-101-6 | TC-018 |
| NFR-SEC-001 | IU-101, IU-105, IU-110 | AC-IU-101-5, AC-IU-110-1, AC-IU-105-2 | TC-131, TC-132, TC-135 |
| NFR-SEC-006 | IU-103 | AC-IU-103-1, AC-IU-103-2, AC-IU-103-3 | TC-103 |

### 6.2 Spec test cases → packages

| Test | Packages |
|---|---|
| TC-011 | IU-101, IU-116, IU-125 |
| TC-012 | IU-112 |
| TC-014 | IU-101 |
| TC-015 | IU-116 |
| TC-018 | IU-101 |
| TC-019 | IU-102, IU-114 |
| TC-023 | IU-113 |
| TC-024 | IU-120 |
| TC-045 | IU-113 |
| TC-046 | IU-113, IU-117, IU-130 |
| TC-101 | IU-101 |
| TC-102 | IU-102 |
| TC-103 | IU-103 |
| TC-104 | IU-106 |
| TC-105 | IU-126, IU-132 |
| TC-106 | IU-114 |
| TC-107 | IU-115 |
| TC-108 | IU-116 |
| TC-109 | IU-117 |
| TC-110 | IU-117 |
| TC-111 | IU-118 |
| TC-112 | IU-120 |
| TC-113 | IU-120 |
| TC-114 | IU-121 |
| TC-115 | IU-113 |
| TC-116 | IU-122 |
| TC-117 | IU-119, IU-132 |
| TC-118 | IU-107 |
| TC-119 | IU-123 |
| TC-120 | IU-109 |
| TC-121 | IU-125 |
| TC-122 | IU-124, IU-132 |
| TC-123 | IU-125 |
| TC-124 | IU-127 |
| TC-125 | IU-127 |
| TC-126 | IU-128, IU-132 |
| TC-127 | IU-129, IU-132 |
| TC-128 | IU-130 |
| TC-129 | IU-131 |
| TC-130 | IU-104 |
| TC-131 | IU-105 |
| TC-132 | IU-110 |
| TC-133 | IU-108 |
| TC-134 | IU-112 |
| TC-135 | IU-101 |
| TC-136 | IU-114 |
| TC-137 | IU-102 |
| TC-138 | IU-116 |
| TC-139 | IU-119 |
| TC-140 | IU-130 |
| TC-141 | IU-106 |
| TC-142 | IU-113 |
| TC-143 | IU-132 |
## 7 Proposed additions to the specification

**Status:** all items below were adopted into spec v1.21 (2026-12-15). The proposed tests TC-P-001…015 became TC-129…TC-143 (TC-P-n → TC-(128+n)); the table keeps them under their new IDs.

### 7.1 Test cases proposed by the plan (adopted as TC-129…TC-143)

| ID | Package | Level | Purpose (derived from red reason) |
|---|---|---|---|
| TC-129 | IU-131 | unit | scripts/check-agent-context.mjs missing; CLAUDE.md missing |
| TC-130 | IU-104 | integration | grep-based test finds `.role` usages on users; migration absent |
| TC-131 | IU-105 | integration | purged user ID still in Group.trainerIds / TrainingSession.coachIds |
| TC-132 | IU-110 | unit | nested refs not checked: foreign athleteId in attendance accepted |
| TC-133 | IU-108 | unit | check-review-markers.sh against repo root reports markers |
| TC-134 | IU-112 | unit | docs consistency test asserts the corrected statements; fails on current README/backend-plan |
| TC-135 | IU-101 | unit | memory gateway does not re-check the row inside apply; stale event applied |
| TC-136 | IU-114 | component | profile dialog has no password/code fields |
| TC-137 | IU-102 | component | dialog shows no last-admin hint; operatorContactEmail missing in profile response |
| TC-138 | IU-116 | component | times view shows athlete filter for athlete-scoped users; no local cleanup |
| TC-139 | IU-119 | nfr | restore drill log template missing |
| TC-140 | IU-130 | contract | legacy attendance record without absenceReason not covered by a test |
| TC-141 | IU-106 | e2e | deliberately failing probe spec proves the CI job turns red |
| TC-142 | IU-113 | component | manual PB checkbox still rendered |
| TC-143 | IU-132 | nfr | release checklist incomplete |

### 7.2 Inconsistencies and changes found while planning (all adopted in spec v1.21)

| # | Spec location | Finding | Proposal |
|---|---|---|---|
| F-1 | Ch. 15.4 compact IU definitions | File paths differ from the repository: `api.js`/`sync.js` (IU-125) are `apiClient.js`/`syncClient.js`; `csvExports.js`, `info.js`, `attendanceStats.js` live in `apps/web/js/modules/`; `env.ts` is `apps/api/src/config/env.ts`; `jobDefinitions.ts` does not exist (scheduler: `jobs/scheduler/schedule.ts`) | Correct the paths; the plan uses the real paths |
| F-2 | Ch. 15.4 dependency diagram | Still shows edges to OQ-004/OQ-006 (decided) and IU-101 → IU-106, and lacks IU-107…IU-130 | Replace with the plan's graph (§4.4) or reference it |
| F-3 | Ch. 15.3 Done ("bump `CACHE_VERSION`") vs. IU-124 | After IU-124 the cache version is set by `sync-version` at release; a per-package bump would conflict | Adopt rule R-2 |
| F-4 | IU-130 modules ("`apps/api/src/modules/sync` (normalisation)") | Normalising `absenceReason` in the shared Zod schema keeps IU-130 independent of IU-125, which also changes `sync.service.ts` | Adopt as fixed decision of IU-130 |
| F-5 | Ch. 15.6 / Q-I02 | Agent context file only recommended | Adopt IU-131 into Ch. 15.4 |
| F-6 | Ch. 15.4 | No release-verification unit; release-time checks (TC-105 manual, TC-117 drill, TC-126, TC-127) and the AS-011 gate are spread across IUs | Adopt IU-132 |
| F-7 | IU-126 / NFR-A11Y-002 | The first axe run will likely fail on existing violations, which would block CI | Introduce the gate with an explicit, dated baseline list of known violations (AC-IU-126-2); each becomes a backlog item |
| F-8 | IU-104 ("run after IU-105 only") | IU-104 also conflicts with IU-102 (role reads in `clubAdmins.ts`) | Order IU-102 → IU-104 as well |

## 8 Risks, assumptions and open items affecting the plan

| ID | Item | Effect on plan | Handling |
|---|---|---|---|
| AS-011 | Legal review of OQ-005 decisions pending | Privacy sentence (IU-130) may change | Non-blocking for implementation; release gate in IU-132 |
| AS-001 | Baseline ratification pending | Regression tests assume as-built behaviour | Owner ratifies before R1-B |
| RISK-013 | 2 vCPU reference hardware may miss p95 targets | Follow-up performance packages possible | IU-128 measures early (Wave 4); each miss becomes a finding |
| RISK-001 | Lost update | Highest technical risk | IU-101 in Wave 0 |
| OPS-1 | Operator SFTP target and key pair | IU-119 drill cannot run without it | Request from operator at plan start |
| OPS-2 | Operator chooses uptime service | IU-107 runbook needs the choice | Request at plan start; docs can be written generically |
| PL-1 | Many packages touch i18n, env and app.ts | Merge conflicts | Shared-file rules R-1 … R-6 |
| PL-2 | L-sized packages IU-106, IU-113, IU-120, IU-125 | Exceed one session | Split at implementation start if the agent cannot finish: e.g. IU-113 → shared function + server / client views; IU-120 → recipients / feed API / UI |

## 9 Plan review report

```
PLAN REVIEW — plan v1.1 / spec v1.21
Critical: 0
Major: 1 — release depends on external inputs (AS-011 legal review, OPS-1/OPS-2 operator inputs); not blocking implementation but blocking the tag
Minor: 3 — four L-sized packages may need splitting (PL-2); spec path drift F-1; accessibility gate needs a baseline (F-7)
Improvement: 1 — generate agent prompts per package on demand (TC-P/F items adopted in spec v1.21)
Verdict: Ready with conditions (start Wave 0 now; obtain AS-011 and OPS inputs in parallel)
```

Checklist: coverage ✔ (Must-FR 9/9) · TDD ✔ (every package has tests with red reasons) · acceptance ✔ (123 ACs, all mapped, Given/When/Then, denied and boundary cases included where relevant) · completion ✔ · dependencies ✔ (no cycles, no dangling references) · parallelism ✔ (no write-set overlap per wave, validated) · size ⚠ (PL-2) · readiness ✔ (no Ready package with a blocking item) · NFR ✔ (each decided NFR mapped to a package) · release ✔ (IU-132).

## 10 Change log

| Plan version | Date | Change | Affected | Reason |
|---|---|---|---|---|
| 1.0 | 2026-12-14 | Initial plan from spec v1.20 | IU-101…IU-132 (IU-111 deferred) | Owner request |
| 1.1 | 2026-12-15 | Spec v1.21 adopted §7: TC-P-001…015 renamed TC-129…TC-143; references updated; no change to packages, waves or dependencies | all packages using TC-P IDs | Spec update |

## Appendix A — Agent prompt pattern

Use the prompt pattern of spec Ch. 15.5 with these additions:

```markdown
# Task IU-xxx — <title>
Authoritative sources: docs/specification (v1.21) and docs/implementation-plan/README.md (plan v1.1), package IU-xxx. If they conflict, the spec wins; report the conflict.
Read first: CLAUDE.md; plan §3 (DoD-default, rules R-1…R-6); package IU-xxx; the spec IDs in its Traceability row; spec Ch. 15.4 IU-xxx.
Working method: write the tests of the test-first sequence; run them and record each red failure line; implement until green; refactor inside the write set; run `npm run gate`.
Scope: write set plus R-1 append-only files only. Never modify 'Must not change' items. Do not skip, delete or weaken tests.
Stop and report instead of guessing if: an ID is missing or contradictory, the change needs files outside the write set, or an existing test contradicts the spec.
Done when: the package's completion criterion and DoD-default hold.
Report: files changed vs. write set; tests with red lines; gate result; deviations; spec ambiguities; follow-ups (not implemented).
```

Per-package prompts can be generated on request.
