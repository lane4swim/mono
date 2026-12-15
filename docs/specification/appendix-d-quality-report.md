# Appendix D — Quality Report

Spec version 1.21 · 2026-12-10 · baseline commit bec4d2f (v1.0 review at 7b257a0; v1.1 re-review of the CSV export change) · reviewer: specification
review against code, tests, migrations and `docs/` (checklist: completeness,
consistency, unambiguity, testability, feasibility, security, operations, data,
API, UI, error handling, implementation readiness).

## D.1 Summary

| Severity | Count | IDs |
|---|---|---|
| Critical | 0 | — |
| Major | 6 | Q-M01 … Q-M06 |
| Minor | 11 (10 open) | Q-m01 … Q-m11; Q-m02 closed (accepted) |
| Improvement | 4 | Q-I01 … Q-I04 |

**Verdict:** The as-built system is implementation-complete for its documented
scope and the specification is usable as a baseline for change work by teams and
AI coding agents. No Critical issue blocks use. The Major issues are operational
and concurrency gaps, not missing features; IU-101 should be done before
further sync-heavy features. The specification itself remains **Draft** until
the owner ratifies it (AS-001).

## D.2 Completed sections

All chapters 1–17 and Appendices A–D exist. Every Must FR has acceptance
criteria and at least one automated test (Appendix A); every endpoint maps to an
FR and entities; every role-specific operation has an authorization rule
(Ch. 12.3); every workflow defines failure behaviour (Ch. 5).

## D.3 Findings

### Major

| ID | Finding | Evidence | Impact | Resolution |
|---|---|---|---|---|
| Q-M01 | Lost update: concurrent pushes to the same record are not serialised (no row lock / version check); last committed write may be based on stale state. | Load test, backend-plan §12; NFR-REL-002 | Silent data loss under concurrency (RISK-001) | IU-101 (Ready), TC-101 |
| Q-M02 | Global rate limit 100/min/IP throttles initial pulls of large clubs and several devices behind one club Wi-Fi. | Load test; Ch. 9.4 rate-limit table | Slow/failed initial sync (RISK-002) | Decided (OQ-004): per-user limits → IU-103 (Ready), TC-103; closed v1.27 (IU-103 done) |
| Q-M03 | No availability, RPO or RTO were defined; backups only on local disk, no restore test. Owner set internal targets on 2026-12-10 (RTO ≤ 24 h, availability > 95 %; AS-009, AS-010), but backups on the same host cannot meet the RTO after host loss. | Ch. 13.5; NFR-AVAIL-002 | Data loss and long outage on host failure (RISK-009) | Decided (OQ-002): RPO 24 h, encrypted off-site backups, 30-day retention, restore drills → IU-119 (Ready), TC-117; alerting → IU-107 |
| Q-M04 | Last admin can delete own account; BR-013 / FR-033 invariant not enforced on self-deletion. | `auth.service.ts` `requestAccountDeletion` | Club without admin until superadmin re-invites (RISK-003) | Decided: block (OQ-006) → IU-102 (Ready), TC-102; closed v1.25 (IU-102 done) |
| Q-M05 | No monitoring/alerting specification: job failures, backup failures, certificate expiry, error rates go unnoticed. | Ch. 13.5; no monitoring config in repo | Late detection of outages (RISK-004) | Decided (OQ-013): NFR-OPS-001/002 → IU-107, IU-123 (Ready), TC-118, TC-119 |
| Q-M06 | Account deletion needs no re-authentication: anyone using an open session (unattended or shared device, stolen access token) can trigger erasure; the account is unusable at once and purged after 30 days, with no self-service undo. Password and e-mail changes already require the current password. | `auth.route.ts` `DELETE /api/me`, `profile.js` (only a typed confirmation word) | Irreversible loss of account and athlete data | Decided: require current password, plus second factor if MFA is enabled (OQ-017) → IU-114, TC-106 |

### Minor

| ID | Finding | Evidence | Resolution |
|---|---|---|---|
| Q-m01 | Documentation drift between German docs/code comments and code (D-01 … D-05, below). | D.4 | IU-112 |
| Q-m02 | Athletes have store-level read access to `competitions`, `entries`, `requiredTimeSets` although no athlete screen uses them. | `sync.permissions.ts`; Ch. 12.3 | Accepted by owner (OQ-008, 2026-12-10): an athlete view of required times may follow. Closed — no change. |
| Q-m03 | PB detection ignores course (25 m / 50 m), is never recomputed and can be set manually, so several PBs per event are possible. | BR-024 | Decided (OQ-011): calculated per course → IU-113 (Ready), TC-115 |
| Q-m04 | LWW sensitive to client clock skew where client timestamps influence ordering. | ADR-007; RISK-005 | Monitor; server timestamps preferred |
| Q-m05 | No OpenAPI / machine-readable API contract; Zod schemas are the only contract. | Ch. 9.6 | Decided (OQ-007): internal OpenAPI with CI drift check → IU-109 (Ready) |
| Q-m06 | Remaining review markers in code comments. | NFR-MAINT-006 | IU-108 |
| Q-m07 | Some soft references are not validated on push (e.g. plan cycle, session/plan, required time set references). | Ch. 8.3 | IU-110 (closed v1.23: attendance, plan-cycle templates and source sets validated; existing refs still accept soft-deleted targets) |
| Q-m08 | Legacy `User.role` column still present beside role set. | Ch. 7.11 | IU-104 |
| Q-m09 | `Group.trainerIds` / `TrainingSession.coachIds` not cleaned when an account is purged. | Ch. 8.6 | IU-105 |
| Q-m10 | Athletes see all club results in the times list (help text and handbook say "own times"), and since v1.1 can download them with names as CSV. The `results` store is not row-scoped on pull, so this is a data-minimisation question, not a UI bug only. | `times.js`; `sync.athleteScope.ts` (no `results` case); FR-085 | Decided: own results only (OQ-015) → IU-116, TC-108 |
| Q-m11 | Account deletion discards unsynchronised local changes without warning (the client wipes IndexedDB after logout), unlike the normal logout, which syncs first and asks for confirmation. | `profile.js` vs `app.js` `handleLogoutClick` | Decided: announce and confirm (OQ-018) → IU-115, TC-107 |

### Improvements

| ID | Recommendation |
|---|---|
| Q-I01 | Add a browser E2E smoke suite (IU-106, TC-104). |
| Q-I02 | Add `CLAUDE.md`/`AGENTS.md` with the binding constraints of Ch. 7.12 (Ch. 15.6). Adopted 2026-12-15 → IU-131. |
| Q-I03 | Define performance targets for the reference workload (OQ-003). Decided 2026-12-13 → IU-128, IU-129, IU-130, IU-131, IU-132. Execution order: implementation plan v1.1 (`docs/implementation-plan/`). Deferred: IU-111 (Lenex, OQ-001). |
| Q-I04 | Define accessibility target and browser matrix (OQ-009, TC-105). Decided 2026-12-13 → IU-126, IU-127. |

## D.4 Conflicts (documentation drift)

Code is treated as authoritative (AS-001) unless the owner decides otherwise.

| ID | Document | States | Code / spec |
|---|---|---|---|
| D-01 | `README.md` | Rate limit for `/auth/register` 10/min | 20/min (Ch. 9.4) |
| D-02 | `README.md` | Invitation preview `GET /api/invitations/:token` | `POST /api/invitations/preview` (API-030) |
| D-03 | `docs/Plans/backend-plan.md` §16 | Plans `coachManaged`; admin may moderate comments | Plans trainer-only write; only trainer (and author) delete comments (ADR-013, ADR-014) |
| D-04 | Code comment in `sync.permissions.ts` (`comments`) | Delete by trainer/admin | Delete by author or trainer |
| D-05 | `docs/Plans/backend-plan.md` §12, §17 | Purge requires cron; legal notice per §5 TMG | In-process scheduler (ADR-010); §5 DDG |

## D.5 Missing information

Owner decisions are needed for OQ-001 … OQ-014 (Ch. 16.3). Information that
cannot be derived from the repository: none open. The OQ-005 decisions await
confirmation by a legal review (AS-011). Service levels (OQ-002) and the
reference workload (OQ-003) were decided in v1.13 and v1.17.

## D.6 Unresolved decisions and implementation blockers

| Blocks | Open item |
|---|---|
| — | None: all open questions decided (OQ-001 deferred) |

Ready without decisions: IU-101, IU-102, IU-103, IU-104, IU-105, IU-106, IU-107, IU-108, IU-109, IU-110, IU-112, IU-113, IU-114, IU-115, IU-116, IU-117, IU-118, IU-119, IU-120, IU-121, IU-122, IU-123, IU-124, IU-125, IU-126, IU-127, IU-128, IU-129.

## D.7 Recommendations

1. Owner ratifies the baseline (→ next minor version) and has the OQ-005 decisions confirmed by a legal review (AS-011); all open questions are decided (OQ-001 deferred).
2. Implement IU-101 first (data integrity), then IU-114/IU-115 (account deletion safeguards, decided) and IU-102 after OQ-006 — IU-102 and IU-114 touch the same endpoint and can be done together.
3. Define operations baseline (OQ-002/013) and implement IU-107 with off-site
   backups.
4. Run IU-112 in parallel to remove documentation drift.
5. Decide OQ-015/OQ-016 on athlete result visibility and governance of CSV
   exports (RISK-012).

## D.8 Re-review v1.1 (CSV export, PR #178)

Checked: format and quoting (BR-034), formula-injection guard (BR-035),
exported fields per role (BR-036), no notes in any export, admin export without
RPE, offline/client-only generation, i18n keys in both languages, Service
Worker precache (`csv.js`, `csvExports.js`, `CACHE_VERSION` lane1-v116), tests
(TC-046, web suite green), user docs (`handbuch.md`, help pages) consistent with
code. No new Critical/Major findings; one Minor (Q-m10, pre-existing visibility
made more relevant by the export) and RISK-012 recorded.

## D.9 Review v1.4 (account deletion)

The use-case review (UC-004) found Q-M06 and Q-m11. The owner decided both on
2026-12-10 (OQ-017, OQ-018); the target behaviour is specified in FR-132 AC3/AC4,
UC-004 and API-015 and planned as IU-114 and IU-115. Both findings stay open
until implemented.

## D.10 Owner decisions 2026-12-10 (v1.7)

Decided: OQ-008 (keep athlete access; Q-m02 closed), OQ-014 (6-month retention
→ IU-118), OQ-015 (athletes see own results only → IU-116), OQ-016 (audit CSV
exports, privacy notice section → IU-117). OQ-002 partly decided: internal
targets RTO ≤ 24 h and availability > 95 % recorded as AS-009/AS-010; Q-M03
stays Major until off-site backups exist (IU-119). New questions raised by
the decisions: OQ-019 (CSV export offline vs. audit) and OQ-020 (renewed
consent after the privacy notice change). Finding counts are unchanged except
that Q-m02 is closed; Q-m10 and Q-M03 stay open until implemented.
