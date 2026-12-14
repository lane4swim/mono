# Appendix B — Architecture Decision Records

All ADRs were reconstructed from code, `docs/Plans/*` and commit history at
baseline commit 7b257a0. Status **Accepted (as-built)** = implemented and in
force; formal owner ratification pending (AS-001). Summary in Ch. 7.6.

---

## ADR-001 — npm workspaces monorepo

- **Status:** Accepted (as-built)
- **Context:** Web client, API and shared contracts (types, sync protocol, config)
  must evolve together; small team, no dedicated build engineer.
- **Decision:** One repository with npm workspaces: `apps/web`, `apps/api`,
  `packages/shared-types`, `packages/sync-protocol`, `packages/shared-config`.
  No Turborepo/Nx.
- **Alternatives:** Separate repositories (contract drift, versioning overhead);
  Turborepo/Nx (caching benefits not needed at this size).
- **Consequences:** + atomic changes across client/server/contracts; + one CI.
  − No task caching; full test run on every change (acceptable at current size).

## ADR-002 — Vanilla JS PWA without build step

- **Status:** Accepted (as-built)
- **Context:** Offline use on phones at the pool; long-lived code base maintained
  by few people; avoid framework churn.
- **Decision:** Frontend as native ES modules, no bundler/transpiler, Service
  Worker (`CACHE_VERSION`) and Web App Manifest; shared code consumed as ESM.
- **Alternatives:** React/Vue/Svelte SPA with Vite (richer ecosystem, but build
  pipeline and dependency churn).
- **Consequences:** + no build, fast startup, simple deployment as static files.
  − Manual DOM handling and state management; no type checking in the web app
  (JSDoc only); cache version must be bumped manually on every release
  (Ch. 7.12).

## ADR-003 — Node.js + Fastify + Prisma + PostgreSQL (TypeScript)

- **Status:** Accepted (as-built)
- **Context:** Shared language with the client and shared Zod schemas; relational
  data with strong consistency requirements (results, roles, audit).
- **Decision:** Node ≥22.9, Fastify 5, Prisma 5 ORM, PostgreSQL 16, Zod 4.
- **Alternatives:** Express (less built-in schema/plugin support); NestJS
  (heavier); SQLite (no concurrent multi-tenant use); document DB (weak
  transactional guarantees for ledger + apply).
- **Consequences:** + type-safe end-to-end contracts; + migrations versioned in
  repo. − Prisma limits on row locking require raw SQL where needed (IU-101).

## ADR-004 — Offline-first with outbox and generic sync API

- **Status:** Accepted (as-built)
- **Context:** Trainers record attendance and times without reliable connectivity
  (BO-01).
- **Decision:** IndexedDB holds a full club-scoped copy; all domain writes go to
  local stores plus an outbox (`syncQueue`); one generic `POST /api/sync/push`
  (event batch, idempotency key) and `GET /api/sync/pull` (cursor = `updatedAt`,
  tombstones) for all domain stores. Normative protocol: Ch. 9.5.
- **Alternatives:** Per-entity REST endpoints (more code, offline replay per
  endpoint); CRDT library (complexity, storage growth); online-only app.
- **Consequences:** + uniform guards (Ch. 11.3), one replay path. − Conflicts must
  be resolved by strategy (ADR-007); full initial pull load (RISK-002);
  concurrency gaps (RISK-001).

## ADR-005 — Invitation-only registration; superadmin outside clubs

- **Status:** Accepted (as-built)
- **Context:** Data of minors; clubs must control membership.
- **Decision:** No open sign-up. Superadmin invites club admins (14 days); admins
  invite members (7 days). Superadmin has no club and no access to club data.
- **Alternatives:** Open registration with approval; club join codes.
- **Consequences:** + controlled membership, consent at registration. − Admin
  dependency for onboarding; last-admin gap (Q-M04).

## ADR-006 — Cookie-free token authentication

- **Status:** Accepted (as-built)
- **Context:** PWA with Service Worker, API on same origin behind Nginx; avoid
  CSRF handling.
- **Decision:** RS256 JWT access token (900 s) held in memory; opaque refresh token
  (30 days) in response body, stored in `localStorage`, rotated on every use;
  reuse of a rotated token revokes all sessions.
- **Alternatives:** HttpOnly cookie session (CSRF protection needed, SW
  complexity); long-lived access tokens.
- **Consequences:** + no CSRF surface; + stolen refresh token detectable on reuse.
  − Refresh token readable by XSS → strict CSP mandatory (Ch. 12.5).

## ADR-007 — Per-store conflict strategies

- **Status:** Accepted (as-built)
- **Context:** Concurrent offline edits of the same record.
- **Decision:** Server-timestamp last-write-wins for most stores; document-level
  LWW for plans/templates; never-overwrite for `results` (existing result wins,
  push returns a conflict).
- **Alternatives:** Field-level merge; CRDTs; manual conflict resolution UI.
- **Consequences:** + simple, predictable. − Lost edits possible on concurrent
  document edits; clock-skew sensitivity where client timestamps matter
  (RISK-005); lost update without row lock (RISK-001, IU-101).

## ADR-008 — Multi-tenancy via `clubId` and application scoping

- **Status:** Accepted (as-built)
- **Context:** Several clubs per installation; strict data separation.
- **Decision:** Every tenant table has `clubId`; repositories always filter by the
  authenticated user's club; push guard rejects foreign `clubId` and foreign
  references.
- **Alternatives:** PostgreSQL row-level security; database/schema per club.
- **Consequences:** + simple operations, one schema. − Isolation depends on code
  discipline; covered by tenant-isolation tests (TC-012) and constraint 7.12.

## ADR-009 — Repository pattern with in-memory doubles

- **Status:** Accepted (as-built)
- **Context:** Fast unit tests of services without a database.
- **Decision:** Services depend on repository interfaces; in-memory
  implementations for unit tests; Prisma implementations tested in a separate
  integration suite against PostgreSQL.
- **Consequences:** + fast feedback (most of 1 961 tests DB-free). − Two
  implementations per repository must stay behaviourally equal (integration
  suite is the guard).

## ADR-010 — In-process job scheduler with DB lease

- **Status:** Accepted (as-built)
- **Context:** Purge, reminders and retention need scheduling; avoid external cron
  dependency.
- **Decision:** Scheduler inside the API process; `ScheduledJobState` row lease
  prevents double execution across instances; manual run via CLI.
- **Alternatives:** System cron + scripts; external queue (BullMQ/Redis).
- **Consequences:** + no extra infrastructure. − Jobs run only while the API
  runs; failures visible only in logs/state table (RISK-004, IU-107).

## ADR-011 — Online-only superadmin console and account REST

- **Status:** Accepted (as-built)
- **Context:** Platform and account operations must not be replayed offline
  (security, consistency).
- **Decision:** Superadmin console and account/club administration (auth, MFA,
  invitations, roles, GDPR, qualifications, referees, push) are online-only REST.
- **Consequences:** + clear security boundary. − These features need connectivity.

## ADR-012 — Module packages per club

- **Status:** Accepted (as-built)
- **Context:** Clubs use different subsets of functionality.
- **Decision:** `Club.enabledModules` controls navigation (UI), package routes
  (REST) and sync stores (push/pull) consistently via shared `ROUTE_TO_PACKAGE`
  and store-to-package maps.
- **Consequences:** + reduced UI and data surface. − Disabling a module hides but
  keeps data; mapping tables must be maintained for new features.

## ADR-013 — Admin = club administration only

- **Status:** Accepted (as-built)
- **Context:** Separation of duties; admins are often board members, not coaches.
- **Decision:** `admin` manages members, roles, invitations, settings and audit;
  training data (plans, sessions, results …) is written only by `trainer`.
  Users needing both hold both roles.
- **Consequences:** + least privilege. − Older documents describe admin
  moderation rights (doc drift D-03/D-04).

## ADR-014 — Comments as own sync store

- **Status:** Accepted (as-built)
- **Context:** Comments were originally embedded in documents, causing conflicts
  with document LWW.
- **Decision:** `comments` store referencing target type/ID; author-only edit;
  delete by author or trainer; legacy embedded comments stripped on push.
- **Consequences:** + no document conflicts from commenting. − Extra reference
  checks; author anonymisation on erasure required (FR-134).

## ADR-015 — Release versioning and client compatibility

- **Status:** Accepted 2026-12-13 (owner decision, OQ-007; not yet implemented)
- **Context:** Offline-first clients can hold an outbox for days; strict
  schemas reject payloads from older or newer clients; releases had no
  version identity (RISK-010).
- **Decision:** One SemVer version per monorepo, git-tagged per deployment
  (NFR-MAINT-007). Clients send `X-Client-Version`; an optional
  `MIN_CLIENT_VERSION` makes the server answer 426 `client_outdated`, and the
  client pauses sync, keeps its outbox and asks for a reload (FR-147). Schema
  changes are additive with a window of ≥ 2 MINOR releases / 90 days;
  unknown sync fields are stripped (NFR-MAINT-008, BR-042). OpenAPI is
  generated internally with a CI drift check (NFR-MAINT-009). Alternatives
  rejected: URL versioning (single deployable unit, no third-party clients),
  accepting old payloads indefinitely (unbounded legacy code).
- **Consequences:** + defined upgrade path for long-offline devices; release
  identity in `/health` and UI. − release discipline (version sync script,
  CHANGELOG, payload fixtures per release).
