# 7. System Architecture

## 7.1 Architectural style

A **modular monolith backend** with an **offline-first thick client**, in one
npm-workspaces monorepo (ADR-001). The client owns a full local copy of the
data the user may read and writes locally first; a generic, store-agnostic
sync protocol reconciles with the server (ADR-004). Account, club and
cross-member features that need server authority (invitations, roles, MFA,
qualifications, referee assignments, parent links, audit log) use dedicated
REST endpoints and are online-only (ADR-011).

## 7.2 System context (C4 level 1)

```mermaid
flowchart LR
  subgraph Users
    SA[Superadmin]
    AD[Admin]
    TR[Trainer]
    AT[Athlete]
    RF[Referee]
    PA[Parent]
  end
  L1[(Lane 1 installation)]
  SMTP[SMTP mail server]
  PUSH[Browser push services<br/>FCM / Mozilla / Apple]
  DSV[DSV7/DSV8 files<br/>from federation portals]
  SA & AD & TR & AT & RF & PA -->|HTTPS, browser / installed PWA| L1
  L1 -->|invitations, resets, notices, reminders| SMTP
  L1 -->|Web Push, VAPID| PUSH
  DSV -->|manual upload in browser| L1
```

No other external systems are integrated (no federation API, no payment, no
SSO/IdP, no analytics).

## 7.3 Containers (C4 level 2)

```mermaid
flowchart TB
  subgraph Browser["User device (browser / installed PWA)"]
    APP["Web app — apps/web<br/>vanilla JS ES modules, no build"]
    SW["Service Worker sw.js<br/>precache + offline shell"]
    IDB[("IndexedDB lane1-db<br/>domain stores + syncQueue + meta")]
    LS[("localStorage<br/>refresh token, prefs")]
    ADM["Superadmin console — apps/web/admin<br/>online-only, no SW, no IndexedDB"]
    DEMO["Demo — demo.html<br/>own DB lane1-demo-db, no API"]
  end
  subgraph Server["Server host"]
    NGX["Nginx<br/>TLS, static files, CSP/HSTS,<br/>proxy /api /auth /health"]
    API["API — apps/api<br/>Node 22, Fastify 5, Prisma<br/>+ in-process job scheduler"]
    PG[("PostgreSQL 16")]
  end
  APP <--> SW
  APP <--> IDB
  APP <--> LS
  APP -->|HTTPS JSON, Bearer JWT| NGX
  ADM -->|HTTPS JSON| NGX
  NGX -->|static| APP
  NGX -->|127.0.0.1:3000| API
  API --> PG
  API -->|SMTP| MAIL[(SMTP)]
  API -->|Web Push| PS[(Push services)]
```

| Container | Technology | Responsibility |
|---|---|---|
| Web app | Vanilla JavaScript (ES modules), HTML, CSS; no framework, no bundler; i18n dictionaries; Chart rendering in `charts.js` | All end-user screens, local persistence, outbox, sync client, DSV parsing, required-time evaluation, statistics |
| Service Worker | `sw.js`, versioned cache `CACHE_VERSION` | Precache app shell, offline navigation fallback, update flow; bypasses `/admin`, `/api`, `/auth` |
| Superadmin console | `admin/index.html`, `admin.js` (reuses `apiClient.js`, `utils`, `i18n.js`) | Club creation, modules, invitations/members of all clubs, job status |
| API | Node.js ≥22.9, Fastify 5, `@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`, Prisma Client 5, Zod 4 (via shared-types), `jose` (RS256 JWT), `hash-wasm` (argon2id), nodemailer, web-push | Auth, REST endpoints, sync push/pull, authorization, background jobs, mail, push |
| Database | PostgreSQL 16 via Prisma migrations | System of record for all clubs |
| Shared packages | `@lane1/shared-types` (Zod schemas, roles, module packages), `@lane1/sync-protocol` (conflict strategies), `@lane1/shared-config` (tsconfig/ESLint base) | Single source for contracts |

## 7.4 Backend components (C4 level 3)

```mermaid
flowchart LR
  subgraph Plugins
    SEC[security: helmet, CORS, global rate limit]
    AUTHN[authenticate: verify RS256 access token]
    AUTHZ[authorize: requireAnyRole]
    MODS[clubModules: enabled packages cache 45 s]
    ERR[httpErrorHandler: error class → status/code]
    PARSE[parseInput: Zod → 400 validation_failed]
  end
  subgraph Modules
    AUTH[auth] --- MFA[mfa]
    INV[invitations + clubs]
    SYNC[sync: service, permissions, athleteScope,<br/>comments, foreignKeys, pagination, gateway]
    QUAL[qualifications]
    REF[referees]
    PAR[parents]
    PUSHM[push subscriptions]
    LEGAL[clubLegalInfo]
    AUD[auditLog]
    JOBSM[jobs status]
    HEALTH[health]
  end
  subgraph Infra
    REPO[Repositories: Prisma + in-memory doubles]
    MAILM[mail: Smtp / Console / InMemory sender]
    PUSHI[push: web-push sender]
    SCHED[jobs/scheduler: lease, schedule, runJob]
  end
  Modules --> REPO --> DB[(PostgreSQL)]
  Modules --> MAILM
  Modules --> PUSHI
  SCHED --> REPO
```

Layering per module: `*.route.ts` (HTTP, validation, guards) → `*.service.ts`
(business rules, authorization by data) → `*.repository.ts` / `*.gateway.ts`
interface → Prisma implementation (`*.repository.ts`) or in-memory
implementation (`*.repository.memory.ts`). Composition root: `src/app.ts`
(`buildApp(env, overrides)`), process entry `src/index.ts`.

## 7.5 Frontend components

| Layer | Files | Responsibility |
|---|---|---|
| Bootstrap | `app.js`, `app-demo.js` | Register modules, restore session, start background sync, register SW |
| Shell & routing | `shell.js`, `router.js`, `moduleRegistry.js`, `views.js`, `viewPicker.js` | Hash routes, role/module-based visibility, views, navigation |
| State | `state.js` | Current user, login/logout/acceptInvitation/restoreSession, enabled modules, local store owner, consent version |
| Data | `db.js`, `seed.js`, `demoSeed.js` | IndexedDB wrapper, outbox enqueue, club scoping, wipe |
| Sync & HTTP | `apiClient.js`, `syncClient.js` | Only place for HTTP; token handling; push/pull loop |
| Domain modules | `js/modules/*.js` (≈50 files) | Screens and domain logic per feature; pure table builders for exports in `csvExports.js` |
| Import | `js/resultsImport/*` | DSV7/DSV8 parsers, matching, import runner |
| Utilities | `dates.js`, `swimTime.js`, `forms.js`, `dom.js`, `modal.js`, `ui.js`, `charts.js`, `refdata.js`, `teamFilter.js`, `wakeLock.js`, `push.js`, `swUpdate.js`, `i18n.js`, `csv.js` (CSV serialisation and download) | Shared helpers |

Every module exports `{ id, roles, render… }`; `roles` controls visibility,
`ROUTE_TO_PACKAGE` (shared-types) controls package gating.

## 7.6 Key architectural decisions (summary)

Full records in Appendix B.

| ADR | Decision |
|---|---|
| ADR-001 | npm workspaces monorepo (apps/web, apps/api, packages/*); no Turborepo |
| ADR-002 | Frontend in vanilla JS ES modules without build step, delivered as PWA |
| ADR-003 | Backend: Node.js + Fastify + Prisma + PostgreSQL, TypeScript |
| ADR-004 | Offline-first with outbox and one generic push/pull sync API for all domain stores |
| ADR-005 | Invitation-only registration; superadmin outside clubs |
| ADR-006 | Cookie-free auth: RS256 JWT access token in memory, rotating refresh token in body/localStorage |
| ADR-007 | Per-store conflict strategies (LWW, document LWW, never-overwrite for results) |
| ADR-008 | Multi-tenancy by `clubId` column + application-level scoping (no DB row-level security) |
| ADR-009 | Repository pattern with in-memory doubles; separate Prisma integration suite |
| ADR-010 | In-process job scheduler with DB lease instead of cron |
| ADR-011 | Separate online-only superadmin console; online-only REST for account/club features |
| ADR-012 | Module packages per club enforced in UI and API |
| ADR-013 | Admin role = club administration only; training data written only by trainers |
| ADR-014 | Comments as own sync store referencing their target |
| ADR-015 | Release SemVer, client version header with minimum version (426), additive schema changes (decided 2026-12-13, not yet implemented) |

## 7.7 Cross-cutting concepts

| Concept | Implementation |
|---|---|
| Identity of records | Client-generated UUIDs kept as primary keys across devices |
| Time | Server sets `createdAt`/`updatedAt` (client values stripped on push); calendar days handled in UTC (`startOfUtcDay`, `formatPushDate`) |
| Soft delete | `deletedAt` on all synced and personal entities; hard delete only by purge job |
| Validation | Zod schemas in shared-types, `.strict()` entity schemas; `parseInput` returns 400 `validation_failed` with issues |
| Errors | Error classes mapped centrally to `{ error: <code>, message }` (Ch. 9.3) |
| i18n | Frontend dictionaries; server messages in German, client translates by `error` code where available |
| Logging | Fastify/pino logger. Decided log policy NFR-OPS-001 (no e-mails, names, tokens or bodies; 14-day rotation) → IU-123 |
| Configuration | Environment variables validated at start (`config/env.ts`); fail fast on invalid production config |

## 7.8 Technology stack and versions

| Concern | Choice | Version (baseline) |
|---|---|---|
| Runtime | Node.js | ≥22.9 (engines) |
| Language (API, packages) | TypeScript | ^5.6 |
| HTTP framework | Fastify (+ helmet, cors, rate-limit) | ^5.12 |
| ORM | Prisma (PostgreSQL provider) | ^5.20 |
| DB | PostgreSQL | 16 |
| Validation | Zod | ^4.6 |
| JWT | jose (RS256) | ^5.9 |
| Password hashing | hash-wasm argon2id in worker threads | ^4.11 |
| Mail | nodemailer | ^10.0 |
| Web Push | web-push (VAPID) | ^3.6 |
| Tests | Vitest; jsdom + fake-indexeddb (web) | Vitest ^4 (web) |
| Lint | ESLint 10 + typescript-eslint | — |
| Reverse proxy | Nginx + Let's Encrypt | — |
| Process manager | PM2 (VPS guides) or Docker Compose | — |

## 7.9 Quality attribute scenarios

| Attribute | Scenario | Response |
|---|---|---|
| Offline | Trainer records a session without network | Saved locally, queued, synced later (WF-06) |
| Tenant isolation | Manipulated client pushes event with foreign `clubId` or foreign `athleteId` | `club_mismatch` / `foreign_entity` error, nothing written |
| Privilege | Athlete pushes a session record | `write_not_permitted` |
| Retry | Same batch sent 5 times concurrently | Each event applied once, all report `applied` |
| Long offline | Device offline 120 days, record purged meanwhile | Tombstone delivers deletion |
| Package removed | Club loses `competitions` | API rejects related stores/routes; client deletes local data of the package |

## 7.10 Constraints

- No build step for `apps/web`; dependencies there are dev-only (tests/lint).
- The API must never trust client-provided `clubId`, `createdAt`, `updatedAt`,
  `authorId` (comments/announcements) or roles.
- Changes to shipped files in `apps/web` require a `CACHE_VERSION` bump (CI).
- Prisma schema changes require a committed migration.

## 7.11 Known architectural debt

| Item | Impact | Ref |
|---|---|---|
| Conflict check without row lock in `applyAndMarkProcessed()` | Lost update under true concurrency | RISK-001, IU-101 |
| Legacy column `User.role` kept next to `User.roles` | Confusion, double maintenance | IU-104 |
| `Group.trainerIds` not cleaned when an account is purged | Dangling IDs (no visible effect) | IU-105 |
| In-memory rate-limit store per instance | Limits multiply with instances; shared-IP clients throttled | RISK-002, OQ-004 |
| Legacy review markers in code comments | Readability | `docs/todo.md`, IU-108 |

## 7.12 Implementation constraints (binding for developers and AI agents)

1. **Contracts first:** a new or changed synced field is added in this order:
   Zod schema in `packages/shared-types/src/entities.ts` → Prisma model +
   migration → `sync.foreignKeys.ts` (if it references another entity) →
   athlete scoping / parent allowlist review → UI. The entity-vs-Prisma unit
   test must pass.
2. **Authorization:** store-level rights only in `sync.permissions.ts`
   (whitelist); row/field-level rules only in `sync.athleteScope.ts`,
   `sync.comments.ts` or explicit checks in `sync.service.ts`; REST role guards
   via `requireAnyRole()`, club checks via `modules/shared/clubAccess.ts`;
   module gating via `requireClubModule()`.
3. **Never** pass raw client payloads to Prisma; only `validatedPayload`.
4. **Every** Prisma query on club data includes `clubId` in `where`
   (also for update/delete).
5. 403 errors derive from `ForbiddenError`; new error classes are registered
   in `plugins/httpErrorHandler.ts`.
6. New audit actions use the existing `auditLog.record()`; labels via
   `userLabel()`.
7. Frontend HTTP only via `apiClient.js`; local writes only via `db.js`
   (`put`/`remove`); server-originated writes only via
   `putWithoutSync`/`removeWithoutSync`.
8. New UI texts in both `de-DE.js` and `en-US.js`.
9. Bump `CACHE_VERSION` in `sw.js` for any shipped web change; add new shipped
   files to `PRECACHE_URLS` (test `sw.precache.test.js`).
10. Business logic must be testable with in-memory repositories; add Prisma
    integration tests when a query carries tenant scoping.
11. No new runtime dependency in `apps/web`; new API dependencies require
    justification (supply-chain audit in CI).
12. Comments describe the current rule, no review references
    (`check-review-markers.sh`).
13. Every function that deletes or deactivates members or changes their roles
    enforces the last-admin rule BR-013 (409 `last_admin`, per-club lock),
    also when called by a superadmin.
