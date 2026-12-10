# 16. Risks, Assumptions, and Open Questions

## 16.1 Risks

Probability/impact: L/M/H (author's assessment `[PROPOSED]`).

| ID | Risk | P | I | Mitigation | Owner / ref |
|---|---|---|---|---|---|
| RISK-001 | Lost update: concurrent sync updates of the same record can let an older version win because the conflict check runs without a row lock (measured in load test). | M (multi-coach clubs) | M | IU-101 | dev |
| RISK-002 | Global rate limit (100/min/IP) throttles initial pulls >~20 000 rows and multiple devices behind one club Wi-Fi; sync slows and shows errors. Limits are per instance. | M | M | Client resumes from cursor (implemented); IU-103 after OQ-004 | dev |
| RISK-003 | Last admin deletes own account → club without admin until a superadmin issues a new admin invitation. | L | M | IU-102, OQ-006 | product |
| RISK-004 | No defined monitoring/alerting: failing jobs, backups (cron with local log) or certificate renewals can go unnoticed. | M | H | IU-107, OQ-002, OQ-013 | operator |
| RISK-005 | LWW compares the client's clock (`clientUpdatedAt`) with server time (`updatedAt`); devices with wrong clocks can lose all conflicts (clock behind) or always win (clock ahead). | M | M | Consider server-assigned base version per record `[PROPOSED]`; AS-007 | dev |
| RISK-006 | If `JOB_SCHEDULER_ENABLED=false` without cron, erasure requests are never purged → GDPR non-compliance. | L | H | `/health` job status; IU-107 alert on `stale`/`unknown` | operator |
| RISK-007 | Health-related data of minors (RPE, absence reasons, "health/load" action items) may qualify as special-category data (GDPR Art. 9) requiring explicit consent / extra safeguards. | M | H | OQ-005 legal assessment | club / operator |
| RISK-008 | Documentation drift (German docs vs code) misleads developers and AI agents. | H | L | IU-112; this spec as single source of truth | dev |
| RISK-009 | Backups stored on the same host as the database; host loss = data loss beyond device caches. | M | H | Off-site encrypted backups, restore tests (OQ-002) | operator |
| RISK-010 | No API versioning: strict schemas reject unknown fields, so long-offline old clients may fail to push after schema changes (and vice versa). | L | M | Legacy stripping exists for comments; define compatibility policy (OQ-007) | dev |
| RISK-011 | Club-wide announcements push to every club account including parents and referees; may be perceived as spam/oversharing. | L | L | OQ-012 | product |
| RISK-012 | CSV exports move personal data of (mostly minor) athletes — for trainers including RPE, a possible Art. 9 category (RISK-007) — into files outside the platform: not audit-logged, not covered by erasure/retention, easily forwarded. Athletes can export the whole club's results list (Q-m10). | M | M | Notes excluded, admin export without RPE (BR-036); decide audit/role restrictions (OQ-015, OQ-016) | product / club |

## 16.2 Assumptions

| ID | Assumption | Validation |
|---|---|---|
| AS-001 | The behaviour implemented at baseline 7b257a0 (and the CSV export added at bec4d2f) is the intended behaviour (this spec documents it as `[CONFIRMED]`). | Owner ratifies the spec (next minor version after v1.6) |
| AS-002 | Typical club size is tens to a few hundred athletes; the load profile `full` (~23 000 rows per club, 20 devices per club) is a conservative upper bound. | OQ-003 |
| AS-003 | Only German law applies (imprint § 5 DDG, GDPR as applied in Germany). | Owner |
| AS-004 | Each club is the controller for its members' data; the platform operator acts as processor; data processing agreements and parental consent are handled organisationally outside the software. | Legal review (OQ-005) |
| AS-005 | A single-host deployment per installation is sufficient; horizontal scaling is not a near-term need. | OQ-003 |
| AS-006 | Target devices run current evergreen browsers with IndexedDB and Service Worker support (iOS Safari incl. Web Push for installed PWAs). | OQ-009 |
| AS-007 | Device clocks are approximately correct (minutes, not hours, of skew). | RISK-005 |
| AS-008 | DSV7/DSV8 formats remain stable; files are obtained manually by coaches. | — |

## 16.3 Open questions

| ID | Question | Why it matters | Blocks |
|---|---|---|---|
| OQ-001 | Is a Lenex importer needed (which clubs/federations deliver Lenex only)? | Effort vs. benefit of IU-111 | IU-111 |
| OQ-002 | What availability, RPO and RTO are promised to clubs? Is a staging environment required? Where do off-site backups go? | Operations design, backups, monitoring | IU-107 |
| OQ-003 | What is the reference workload (clubs per installation, devices, data volume) and what p95 targets apply to push/pull and to UI responsiveness on mid-range phones? | NFR-PERF-005/007, NFR-SCAL-003 | NFR targets |
| OQ-004 | How should rate limiting treat sync traffic (per user instead of per IP, separate higher limit, shared store for multiple instances)? | RISK-002 | IU-103 |
| OQ-005 | Legal assessment: are RPE, absence reasons and health-related action items Art. 9 data? Are restriction-of-processing and objection rights needed as features? How is parental consent for minors documented? | RISK-007 | possibly new FRs |
| OQ-006 | Should the last admin be blocked from deleting their account, or allowed with a warning that the superadmin must re-invite an admin? | BR-013 consistency | IU-102 |
| OQ-007 | Versioning policy: release tags, API compatibility window for cached clients, publish an OpenAPI document? | RISK-010 | IU-109 |
| OQ-008 | Should athletes lose store-level read access to `competitions`, `entries` and `requiredTimeSets` (no athlete screen uses them; data minimisation) — or is an athlete view of required times planned (handbook §15)? | NFR-PRIV-001 | — |
| OQ-009 | Supported browser/OS matrix and accessibility target (WCAG 2.1 AA / BITV 2.0)? | NFR-COMP-001, NFR-A11Y-002 | TC-105 |
| OQ-010 | Commercial model: are packages billed, by whom, and does the software need licensing/billing features? | Scope | — |
| OQ-011 | Should PBs be determined per course (25 m vs 50 m) and recomputed when results change? What attendance drop counts as "early warning"? | BR-024, FR-086 correctness | IU-113 |
| OQ-012 | Who should receive club-wide announcement pushes and session reminders (all club accounts / all staff vs. group trainers and parents)? | Notification relevance | — |
| OQ-013 | Logging policy: what may be logged (PII), retention, central log/metrics tooling? | Privacy, operations | IU-107 |
| OQ-014 | Retention for soft-deleted non-personal domain rows, expired/used invitations and expired tokens? | Storage growth, minimisation | — |
| OQ-015 | Should athletes see (and export) only their own results in the times view, as the help text and handbook say, or all club results as implemented? If own only, should the `results` pull be row-scoped? | Data minimisation, Q-m10, RISK-012 | possibly new IU |
| OQ-016 | Should CSV exports be audit-logged (e.g. via a lightweight REST call) or limited by role, and should the privacy notice mention them? | GDPR accountability, RISK-012 | — |
| OQ-017 | Should account deletion require re-authentication? **Decided 2026-12-10 (owner): yes — current password, plus a TOTP or recovery code when MFA is enabled.** | Irreversible action reachable from any open session | IU-114 |
| OQ-018 | Should users be warned before account deletion discards unsynced local changes? **Decided 2026-12-10 (owner): announce the loss and require confirmation.** | Silent data loss | IU-115 |

## 16.4 Deferred decisions

| Item | Source | Note |
|---|---|---|
| Lenex import | handbook §15 | OQ-001 |
| Event-driven push (new comments, new start lists) | phase2-plan §5.1 | — |
| Athlete view of required times | handbook §15 | related OQ-008 |
| Referee scheduling suggestions | handbook §15 | — |
| Excel (.xlsx) export, further CSV exports (best lists, start lists) | brainstorm 6.3, handbook §15 | CSV for results/attendance done |
| Leaderboards/club records, CSV/Excel export | handbook §15 ("next") | candidates for next release |
| Branding, iCal, real-time sync, club backup, more languages, etc. | `docs/future-features-brainstorm.md` | ideas |
| Turborepo | backend-plan | deliberately not introduced |
| Further legal jurisdictions | club-legal-info-plan | deliberately not covered |
