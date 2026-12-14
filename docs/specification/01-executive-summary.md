# 1. Executive Summary

## 1.1 Product

**Lane 1** is a training management application for swimming clubs
("Trainingsmanagement für Schwimmteams"). Coaches plan training, record
sessions, attendance and perceived exertion (RPE), manage competitions with
start lists, required qualifying times and results, and track performance.
Athletes, parents, referees and club administrators each get a role-specific
view. Several clubs share one server; each club only ever sees its own data.

It is delivered as:

- an **offline-first Progressive Web App** (`apps/web`, vanilla JavaScript ES
  modules, no build step) that works at the pool without connectivity and
  synchronises later,
- a **Node.js backend** (`apps/api`, Fastify + Prisma + PostgreSQL) providing
  invitation-based authentication, a generic push/pull synchronisation API and
  REST endpoints for account, club, qualification, referee and parent features,
- a separate, **online-only superadmin console** (`apps/web/admin`) for
  platform operation,
- a **backend-free demo** (`apps/web/demo.html`) with fixed demo accounts.

## 1.2 Problem statement

Swimming clubs typically plan training on paper or spreadsheets, track times
in separate tools, and coordinate competitions, referees and qualifications by
e-mail. Data lives with individual coaches, the pool deck often has no
reliable connectivity, and personal data of (mostly minor) athletes must be
handled in a GDPR-compliant way. Lane 1 consolidates these tasks in one
multi-club application that works offline and enforces role- and club-based
data access on the server.

## 1.3 Business objectives

| ID | Objective | Measure of success | Status |
|---|---|---|---|
| BO-01 | Give coaches one tool for planning training, running sessions and capturing attendance/RPE, usable at the pool without connectivity. | All training data entry works offline and is synchronised without loss (Ch. 6, NFR-REL-001). | `[CONFIRMED]` |
| BO-02 | Support competition preparation: start lists, qualifying-time checks, entry suggestions, live timing and result import from federation files (DSV7/DSV8). | Feature set of Ch. 3.7 available. | `[CONFIRMED]` |
| BO-03 | Make performance and attendance visible to coaches, athletes and club management. | Times, PBs, statistics, dashboards (Ch. 3.8). | `[CONFIRMED]` |
| BO-04 | Operate many clubs on one installation with strict tenant isolation and configurable feature packages per club. | No cross-club data access (NFR-SEC-001); module gating per club (FR-022, FR-142). | `[CONFIRMED]` |
| BO-05 | Comply with GDPR for (often minor) athletes and members: consent, access, erasure, data minimisation, per-club legal notices. | Ch. 3.14, Ch. 12.6. | `[CONFIRMED]` |
| BO-06 | Support club administration around the sport: invitations and roles, qualifications with expiry reminders, referee duties, parent access, announcements, push notifications, audit log. | Ch. 3.3, 3.10–3.12. | `[CONFIRMED]` |
| BO-07 | Be cheap and simple to self-host on a small VPS or Raspberry Pi. | Single Node process + PostgreSQL + Nginx; deployment guides for six targets (Ch. 13). | `[CONFIRMED]` |

Commercial model (decided 2026-12-14, OQ-010) `[CONFIRMED]`: the software has
no billing, licensing or contract features. An operator hosts several clubs
on one installation (up to the reference workload, NFR-SCAL-003) as
processor under a data processing agreement with each club, or a club
self-hosts. Packages and any fees are agreed outside the app; the superadmin
enables packages by hand (FR-022). There are no per-club limits and no SLA
towards clubs; availability and recovery targets stay internal (NFR-AVAIL-002).

## 1.4 Scope

**In scope (implemented, baseline 7b257a0; CSV export added at bec4d2f):**

| Area | Content |
|---|---|
| Access | Invitation-only registration, login, rotating refresh tokens, password reset, TOTP two-factor authentication with recovery codes and enforcement policies |
| Platform | Clubs, module packages per club, superadmin console, background job scheduler, health endpoint |
| Club administration | Invitations, members and multi-role management, club identity, legal info (imprint/privacy), MFA policy, audit log |
| Athletes and groups | Athlete master data, groups with multiple coaches, account mode per athlete |
| Training planning | Weekly plans with sets/repeat blocks/sections, templates, section templates, exercise catalogue, plan cycles, training mode, print/PDF, JSON exchange, comments |
| Sessions | Attendance, RPE, notes, coaches present, distance, action items ("Handlungsfelder") |
| Competitions | Competitions, deadlines, disciplines, start lists, required times (imported, manual, reusable sets), entry suggestions, stopwatch, competition live mode, DSV7/DSV8 import, referee staffing |
| Performance | Times, PB detection, charts, statistics (attendance, load, performance), admin attendance overview, dashboards, CSV export of results and attendance |
| Calendar | Aggregated calendar, season planning entries (holidays, closures, camps, recurring training slots) |
| Communication | Announcements, Web Push, parent access |
| Qualifications | Member qualifications with expiry status and reminders (module) |
| Referees | Referee assignments, requests and responses (module) |
| Offline/sync | IndexedDB store, outbox, push/pull sync, conflict strategies, tombstones, sync queue UI, PWA install/update |
| Privacy | Versioned consent, data export (Art. 15), two-stage erasure (Art. 17), anonymisation and pseudonymisation, retention jobs |
| Cross-cutting | German/English UI, task-oriented "views", demo mode, in-app help |

**Explicitly out of scope / not implemented** (`[DEFERRED]` unless noted, source
`docs/handbuch.md` §15, `docs/future-features-brainstorm.md`):

- Lenex result import (parser missing; import pipeline is format-agnostic).
- Event-driven push for new comments and new start lists.
- Athlete-facing view of required times.
- Referee scheduling with automatic suggestions.
- Leaderboards / club records, CSV/Excel export.
- Club branding, start list export, World Aquatics points, pacing analysis,
  relay line-up, performance tests, personal goals, advance absence notice,
  iCal subscription, real-time sync, club backup, further languages.
- Open self-registration (deliberately excluded, ADR-005).
- Payment, billing, licensing and contract data for module packages; per-club
  usage limits (decided 2026-12-14, OQ-010).
- Native mobile apps (PWA only, ADR-002).

## 1.5 Key constraints

- Runtime: Node.js ≥ 22.9, PostgreSQL 16, modern evergreen browsers with
  IndexedDB, Service Worker and (optionally) Web Push.
- Frontend must run without a build step (ADR-002).
- Legal: German law (imprint § 5 DDG, GDPR Art. 13/15/17); other jurisdictions
  deliberately not covered (`docs/Plans/club-legal-info-plan.md`).
- Hosting: self-hosted single-region VPS class (Hetzner, netcup, OVHcloud,
  Raspberry Pi, macOS, Codespaces for testing).

## 1.6 Specification status summary

The system is functionally complete for its documented scope; 1 973 automated
test cases exist across workspaces (Ch. 14). The quality review (Appendix D)
found **no Critical** issues, **6 Major** issues (mainly: lost-update risk in
concurrent sync writes, rate limiting during initial pull from shared IPs,
undefined availability/recovery targets, missing monitoring/alerting
specification, a missing last-admin check on account self-deletion, and account
deletion without password re-entry — the latter now decided for change), and
eleven Minor ones (including documentation drift between older docs and code and
club-wide result visibility for athletes, now also exportable as CSV). The recommended next step is owner ratification of the
baseline and decisions on the open questions in Ch. 16.3.
