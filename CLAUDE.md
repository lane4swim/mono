# Lane 1 — context for coding agents

Lane 1 is an offline-first training management PWA for swimming clubs
(npm-workspaces monorepo). This file holds the binding rules for working in
this repository. It is checked by `node scripts/check-agent-context.mjs`.

## Sources of truth

- **Specification:** `docs/specification/` (SRS, stable IDs: FR, NFR, BR, API,
  ENT, SCR, TC, IU, ADR, OQ, AS, RISK). It is authoritative.
- **Implementation plan:** `docs/implementation-plan/README.md` and
  `plan.json`. They define the work packages (IU-…), their order (waves),
  the test-first sequence, acceptance criteria and write sets.
- If code, plan and spec disagree, stop and report; do not guess.

## Stack

- Node ≥ 22.9, TypeScript, Fastify 5, Prisma 5 / PostgreSQL 16, Zod 4 (`apps/api`).
- Web app: vanilla JavaScript ES modules, no build step, IndexedDB, Service
  Worker, outbox sync (`apps/web`).
- Shared contracts: `packages/shared-types` (Zod), `packages/sync-protocol`.
- Tests: Vitest (unit, web DOM via jsdom, integration, load).

## Commands

| Purpose | Command |
|---|---|
| Install | `npm ci` |
| Full quality gate (needs PostgreSQL) | `npm run gate` |
| Lint (all workspaces) | `npm run lint` |
| Unit tests (all workspaces) | `npm test` |
| API typecheck | `cd apps/api && npm run typecheck` |
| Integration tests (empty PostgreSQL, `DATABASE_URL` set) | `cd apps/api && npm run test:integration` |
| Load test, profile `smoke` | `cd apps/api && npm run test:load` |
| Apply migrations | `cd apps/api && npx prisma migrate deploy` |
| Seed demo data (set `SEED_CONFIRM=yes-demo-data`; dev/test only) | `npm run prisma:seed -w @lane1/api` |
| Repository script tests | `npm run test:scripts` |
| Ops script tests (needs `age`, `rsync`) | `npm run test:ops` |
| Browser E2E tests (PostgreSQL, Playwright browsers) | `npm run test:e2e` |

A local database: `docker compose up -d postgres`, then apply the migrations.

## Binding rules (spec Ch. 7.12)

1. Contracts first: Zod schema in `packages/shared-types` → Prisma model and
   migration → `sync.foreignKeys.ts` → athlete scoping / parent allowlist → UI.
2. Authorization: store rights only in `sync.permissions.ts`; row/field rules
   in `sync.athleteScope.ts`, `sync.comments.ts` or explicit checks in
   `sync.service.ts`; REST guards via `requireAnyRole()`, club checks via
   `modules/shared/clubAccess.ts`, module gating via `requireClubModule()`.
3. Never pass raw client payloads to Prisma; only validated payloads.
4. Every Prisma query on club data has `clubId` in `where`, also for update and delete.
5. 403 errors derive from `ForbiddenError`; register new error classes in
   `plugins/httpErrorHandler.ts`.
6. Audit entries only via `auditLog.record()`, labels via `userLabel()`.
7. Frontend HTTP only via `apiClient.js`; local writes only via `db.js`.
8. Every new UI text in both `de-DE.js` and `en-US.js`.
9. Shipped web changes bump `CACHE_VERSION` in `apps/web/sw.js` (CI checks it);
   new shipped files go into `PRECACHE_URLS`.
10. Business logic testable with in-memory repositories; Prisma integration
    tests for tenant-scoped queries.
11. No new runtime dependency in `apps/web`; new API dependencies need a reason.
12. Code comments are in German and explain the current rule; no references to
    reviews or findings (`scripts/check-review-markers.sh`).
13. Deleting, deactivating or re-roling members enforces the last-admin rule
    BR-013 (409 `last_admin`, per-club lock), also for superadmins.

Also: no secrets in the repository; never skip, delete or weaken tests;
migrations only via committed Prisma migrations.

## Working method per work package

1. Read the package in the plan and the spec IDs it references.
2. Write the package's tests first; run them and record why each fails.
3. Implement until the tests pass; refactor inside the write set.
4. Run `npm run gate`.
5. Update the spec status of the implemented items (decided → implemented)
   and add a row to `docs/specification/appendix-c-change-log.md`; update
   `docs/handbuch.md` when user-visible behaviour changes.

## Shared files (plan rules R-1 … R-6)

- R-1 Append-only: i18n files, `apps/api/src/config/env.ts`, route/plugin
  registration in `apps/api/src/app.ts`, new functions in `apps/web/js/apiClient.js`,
  `docs/handbuch.md`, spec files. Add lines; do not rewrite others' lines.
- R-2 `CACHE_VERSION`: bump by one per merged web change until IU-124; after
  that it is set only by `scripts/sync-version.mjs` at release.
- R-3 Migrations form one serial chain (IU-104 → IU-121 → IU-122).
- R-4 Spec status updates are append-only edits.
- R-5 After IU-109: route changes regenerate `docs/api/openapi.json`.
- R-6 After IU-125: sync payload schema changes add a fixture of the previous shape.
