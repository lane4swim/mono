# 16. Risks, Assumptions, and Open Questions

## 16.1 Risks

Probability/impact: L/M/H (author's assessment `[PROPOSED]`).

| ID | Risk | P | I | Mitigation | Owner / ref |
|---|---|---|---|---|---|
| RISK-001 | Lost update: concurrent sync updates of the same record can let an older version win because the conflict check runs without a row lock (measured in load test). | M (multi-coach clubs) | M | IU-101 (done v1.22: conditional update in the apply transaction) | dev |
| RISK-002 | Global rate limit (100/min/IP) throttles initial pulls >~20 000 rows and multiple devices behind one club Wi-Fi; sync slows and shows errors. Limits are per instance. | M | M | Client resumes from cursor (implemented); decided per-user limits (IU-103); per-user limits implemented v1.27, multi-instance store still open (AS-005) | dev |
| RISK-003 | Last admin deletes own account → club without admin until a superadmin issues a new admin invitation. | L | M | Decided: deletion refused for the last admin (IU-102, OQ-006); resolved v1.25 | product |
| RISK-004 | No defined monitoring/alerting: failing jobs, backups (cron with local log) or certificate renewals can go unnoticed. | M | H | Decided: alerting per NFR-OPS-002 (IU-107, IU-123) | operator |
| RISK-005 | LWW compares the client's clock (`clientUpdatedAt`) with server time (`updatedAt`); devices with wrong clocks can lose all conflicts (clock behind) or always win (clock ahead). | M | M | Consider server-assigned base version per record `[PROPOSED]`; AS-007 | dev |
| RISK-006 | If `JOB_SCHEDULER_ENABLED=false` without cron, erasure requests are never purged → GDPR non-compliance. | L | H | `/health` job status; IU-107 alert on `stale`/`unknown` | operator |
| RISK-007 | Health-related data of minors (RPE, absence reasons, "health/load" action items) may qualify as special-category data (GDPR Art. 9) requiring explicit consent / extra safeguards. | M | H | Decided 2026-12-14 (OQ-005): data minimisation instead of Art. 9 consent (NFR-PRIV-007, FR-153 → IU-130); legal review pending (AS-011) | club / operator |
| RISK-008 | Documentation drift (German docs vs code) misleads developers and AI agents. | H | L | IU-112; this spec as single source of truth | dev |
| RISK-009 | Backups stored on the same host as the database; host loss = data loss beyond device caches and the assumed 24 h RTO (AS-009) cannot be met. | M | H | Decided: encrypted off-site backups, 30-day retention, quarterly restore drill (IU-119; script and runbook done v1.22, first drill per host is an operator task) | operator |
| RISK-010 | No API versioning: strict schemas reject unknown fields, so long-offline old clients may fail to push after schema changes (and vice versa). | L | M | Legacy stripping exists for comments. Decided: compatibility policy per ADR-015 (IU-124, IU-125) | dev |
| RISK-011 | Club-wide announcements push to every club account including parents and referees, who today cannot open them. | L | L | Decided: parents/referees get a read-only announcement view (IU-120) and per-type push settings (IU-121) | product |
| RISK-012 | CSV exports move personal data of (mostly minor) athletes — for trainers including RPE, a possible Art. 9 category (RISK-007) — into files outside the platform: not covered by erasure/retention, easily forwarded. | M | M | Notes excluded, admin export without RPE (BR-036); decided: athletes export only own results (IU-116), exports audit-logged and mentioned in the privacy notice (IU-117) | product / club |
| RISK-013 | The decided reference hardware (2 vCPU / 4 GB) is half the measured baseline (4 vCPU); the argon2 pool shrinks to 1 worker and the default Prisma pool to 5, so login and push p95 targets (NFR-PERF-005) and the 30 s stress limit (NFR-PERF-010) may be missed. | M | M | Measure first (IU-128); each missed target becomes a performance IU with the measured value | dev |

## 16.2 Assumptions

| ID | Assumption | Validation |
|---|---|---|
| AS-001 | The behaviour implemented at baseline 7b257a0 (and the CSV export added at bec4d2f) is the intended behaviour (this spec documents it as `[CONFIRMED]`). | Owner ratifies the spec (next minor version after v1.21) |
| AS-002 | Typical club size is tens to a few hundred athletes; the load profile `full` (~23 000 rows per club, 20 devices per club) is a conservative upper bound. | Confirmed by OQ-003 decision (NFR-SCAL-003, 2026-12-13) |
| AS-003 | Only German law applies (imprint § 5 DDG, GDPR as applied in Germany). | Owner |
| AS-004 | Each club is the controller for its members' data; the platform operator acts as processor; data processing agreements and parental consent are handled organisationally outside the software. | Confirmed by owner 2026-12-14 (OQ-005, OQ-010); legal review pending (AS-011) |
| AS-005 | A single-host deployment per installation is sufficient; horizontal scaling is not a near-term need. | Confirmed by OQ-003 decision (NFR-SCAL-003, 2026-12-13) |
| AS-006 | Target devices run current evergreen browsers with IndexedDB and Service Worker support (iOS Safari incl. Web Push for installed PWAs). | Confirmed by OQ-009 decision (NFR-COMP-001, 2026-12-13) |
| AS-007 | Device clocks are approximately correct (minutes, not hours, of skew). | RISK-005 |
| AS-008 | DSV7/DSV8 formats remain stable; files are obtained manually by coaches. | — |
| AS-009 | Recovery time objective: service restored within 24 h after an outage or host loss (internal target, not promised to clubs). | Owner (2026-12-10); OQ-002 for RPO |
| AS-010 | Availability above 95 % (internal target, not promised to clubs). | Owner (2026-12-10) |
| AS-011 | The OQ-005 decisions (no Art. 9 data with the minimisation measures of FR-153, membership as legal basis for minors' data, organisational handling of restriction and objection, JSON export sufficient for portability) are legally adequate. Implementation proceeds; findings of the legal review are handled as change requests. | Legal review by lawyer or club DPO (owner, 2026-12-14) |

## 16.3 Open questions

| ID | Question | Why it matters | Blocks |
|---|---|---|---|
| OQ-001 | Is a Lenex importer needed? **Decided 2026-12-13 (owner):** not now; Lenex import stays `[DEFERRED]` as future development. The import pipeline remains format-independent. Open points for later refinement: real test files, scope (results only or definitions too), `.lxf`/`.lef`, mapping rules. | Effort vs. benefit of IU-111 | IU-111 (Deferred) |
| OQ-002 | Availability, RPO, RTO, staging, off-site backups? **Decided 2026-12-10/12 (owner):** nothing promised to clubs; internal targets RTO ≤ 24 h, availability > 95 % (AS-009, AS-010), RPO ≤ 24 h; no permanent staging; encrypted off-site backups in the EU at another provider, 30-day retention, quarterly restore drills; privacy sentence about backups (NFR-AVAIL-003). | Operations design, backups, monitoring | IU-107, IU-119 |
| OQ-003 | Reference workload and performance targets? **Decided 2026-12-13 (owner):** profile `full` per installation (10 clubs, 200 devices, ~23 000 rows/club), single host; normal peak 10 % concurrent with p95 targets API ≤ 500 ms, login ≤ 1.5 s, pull page ≤ 1 s, push ≤ 3 s, initial sync ≤ 60 s; stress all devices: correctness, ≤ 30 s; reference hardware 2 vCPU / 4 GB; client targets 3 s / 1 s / 100 ms on throttled Chromium; enforced manually before every MINOR/MAJOR release. | NFR-PERF-005/007/009/010, NFR-SCAL-003 | IU-128, IU-129 |
| OQ-004 | How should rate limiting treat sync traffic? **Decided 2026-12-12 (owner):** per user for authenticated requests (pull 600/min, push 120/min, others 100/min), IP ceiling 3 000/min, in-memory per instance, page size 200 (Ch. 9.4). | RISK-002 | IU-103 |
| OQ-005 | Legal assessment (Art. 9 data, restriction/objection, parental consent)? **Decided 2026-12-14 (owner):** data minimisation instead of consent — "Load" label, no-medical-details hints, fixed absence reasons, admin review notice, privacy sentence (FR-153, FR-035 AC5); legal basis for minors' data = club membership; restriction and objection handled organisationally; JSON export suffices for portability (NFR-PRIV-005/007). Pending legal confirmation (AS-011). | RISK-007 | IU-130 |
| OQ-006 | Should the last admin be blocked from deleting their account? **Decided 2026-12-10 (owner): block with 409 `last_admin`; the user promotes another member first or contacts the platform operator (`OPERATOR_CONTACT_EMAIL`); pending invitations do not count; the dialog warns before the password step; the rule applies to all present and future functions, including superadmin ones; closing a club stays a manual operator task.** | BR-013 consistency | IU-102 |
| OQ-007 | Versioning policy? **Decided 2026-12-13 (owner):** monorepo SemVer with git tags and CHANGELOG, admin "What's new" (NFR-MAINT-007, FR-148); `X-Client-Version` + optional `MIN_CLIENT_VERSION` → 426 with reload (FR-147); additive changes, window ≥ 2 MINOR / 90 days, unknown sync fields stripped (NFR-MAINT-008, BR-042); internal OpenAPI with CI drift check (NFR-MAINT-009). ADR-015. | RISK-010 | IU-109, IU-124, IU-125 |
| OQ-008 | Should athletes lose read access to `competitions`, `entries` and `requiredTimeSets`? **Decided 2026-12-10 (owner): no — an athlete view of required times may be implemented in the future; access stays.** | NFR-PRIV-001 | — |
| OQ-009 | Browser matrix and accessibility target? **Decided 2026-12-13 (owner):** last 2 majors of Chrome/Edge/Firefox, Chrome Android, Safari macOS, iOS/iPadOS Safari ≥ 16.4, Samsung Internet best effort; ≥ 360 px; unsupported-browser notice; WCAG 2.2 AA for all screens (exceptions: stopwatch timing, print/PDF); axe CI gate + manual check per MAJOR release; accessibility statement. | NFR-COMP-001/004, NFR-A11Y-002/003, FR-149, FR-152 | IU-106, IU-126, IU-127 |
| OQ-010 | Commercial model? **Decided 2026-12-14 (owner):** no billing, licensing or contract data in the software; operator hosts several clubs per installation as processor with a DPA per club (clubs may self-host); packages enabled by hand by the superadmin; no per-club limits; no SLA — availability/recovery targets stay internal, existing terms text suffices. No implementation work. | Scope | — (Ch. 1.3, 1.4, 13.1) |
| OQ-011 | PBs per course and recomputation; early-warning threshold? **Decided 2026-12-12 (owner):** PB calculated per course from competition results only, earlier result wins on ties, manual checkbox removed (BR-024); early-warning thresholds stay at 50 % / 30 points by default and can be set per club by trainers and admins (FR-102). | BR-024, FR-086 | IU-113, IU-122 |
| OQ-012 | Who should receive club-wide announcement pushes and session reminders (all club accounts / all staff vs. group trainers and parents)? | Notification relevance | — |
| OQ-013 | Logging policy and monitoring? **Decided 2026-12-12 (owner):** log content and 14-day rotation per NFR-OPS-001; no central tooling; alerts by e-mail to `OPERATOR_ALERT_EMAIL` per NFR-OPS-002 (uptime, jobs, backups, certificates, disk, security events throttled hourly); uptime reviewed monthly from the external service. | Privacy, operations | IU-107, IU-123 |
| OQ-014 | Retention for soft-deleted non-personal domain rows, expired/used invitations and expired tokens? **Decided 2026-12-10 (owner): at most 6 months, unless other requirements demand a longer period.** | Storage growth, minimisation | IU-118 |
| OQ-015 | Should athletes see (and export) only their own results? **Decided 2026-12-10 (owner): yes — own results only; the server scopes the `results` pull.** | Data minimisation, Q-m10, RISK-012 | IU-116 |
| OQ-016 | Should CSV exports be audit-logged, and should the privacy notice mention them? **Decided 2026-12-10 (owner): record every export in the audit log; the privacy notice gets a section stating that times and attendance statistics may be exported by authorised club personnel.** | GDPR accountability, RISK-012 | IU-117 (implemented v1.28) |
| OQ-017 | Should account deletion require re-authentication? **Decided 2026-12-10 (owner): yes — current password, plus a TOTP or recovery code when MFA is enabled.** | Irreversible action reachable from any open session | IU-114 |
| OQ-018 | Should users be warned before account deletion discards unsynced local changes? **Decided 2026-12-10 (owner): announce the loss and require confirmation.** | Silent data loss | IU-115 |
| OQ-019 | CSV export offline vs. audit? **Decided 2026-12-10 (owner): export requires a connection; audit entry first, no file if it fails; all roles audited, including the filter used.** | Completeness of the audit trail | IU-117 (implemented v1.28) |
| OQ-020 | Renewed consent after the privacy notice change? **Decided 2026-12-10 (owner): no renewed consent; one-time update notice with link; wording approved (FR-035 AC3).** Legal confirmation advisable. | Legal | IU-117 (implemented v1.28) |

## 16.4 Deferred decisions

| Item | Source | Note |
|---|---|---|
| Lenex import | handbook §15 | OQ-001 — deferred (2026-12-13) |
| Event-driven push (new comments, new start lists) | phase2-plan §5.1 | — |
| Athlete view of required times | handbook §15 | May be implemented later; athletes keep read access to the required data (OQ-008 decided) |
| Referee scheduling suggestions | handbook §15 | — |
| Excel (.xlsx) export, further CSV exports (best lists, start lists) | brainstorm 6.3, handbook §15 | CSV for results/attendance done |
| Closing a club (superadmin function) | OQ-006 decision 2026-12-10 | Out of scope; handled manually by the operator on request |
| Leaderboards/club records, CSV/Excel export | handbook §15 ("next") | candidates for next release |
| Branding, iCal, real-time sync, club backup, more languages, etc. | `docs/future-features-brainstorm.md` | ideas |
| Turborepo | backend-plan | deliberately not introduced |
| Further legal jurisdictions | club-legal-info-plan | deliberately not covered |
