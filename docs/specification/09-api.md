# 9. API and Interface Specifications

## 9.1 Conventions

| Topic | Convention |
|---|---|
| Base URL | Same origin as the web app; Nginx proxies `/api/`, `/auth/`, `/health` to `127.0.0.1:3000`. Dev override: `localStorage['lane1-api-base-url']`. |
| Format | JSON request/response bodies; UTF-8. Dates as ISO-8601 strings (`date-time`), calendar days as `YYYY-MM-DD` where noted. |
| Authentication | `Authorization: Bearer <access token>` (RS256 JWT, claims include `sub`, `roles`, `clubId`, `athleteId`). No cookies. |
| Validation | Request bodies/queries validated with Zod schemas from `@lane1/shared-types`; failures → `400 { error: "validation_failed", issues: [...] }`. |
| Errors | `{ error: <code>, message: <German text> }`; status/code mapping centralised in `plugins/httpErrorHandler.ts` (9.3). |
| Versioning | No URL versioning. Client and server ship from the same repository; the sync wire contract is the shared-types package. Today, compatibility with older cached clients is handled case by case (legacy embedded comments are stripped on push). **Decided 2026-12-13 (IU-125):** release SemVer (NFR-MAINT-007); clients send `X-Client-Version`; optional `MIN_CLIENT_VERSION` → `426 client_outdated {minVersion}` (FR-147; exempt: `/health`, `POST /auth/refresh`); additive-only schema changes with a compatibility window of ≥ 2 MINOR releases / 90 days (NFR-MAINT-008); unknown fields in sync payloads are stripped and logged (BR-042). |
| Idempotency | Sync push is idempotent per event ID. Other POSTs are not idempotent (e.g. invitation creation). |
| Pagination | Sync pull: cursor-based. Audit log: `before` + `limit` (default 50, max 200). Other lists are unpaginated (club-sized). |
| Module gating | Routes of bookable packages return `403 { error: "module_not_enabled" }` when the club has not booked the package. |

## 9.2 Endpoint catalogue

Auth column: P = public, A = authenticated. Roles: any of the listed roles.
"Rate" refers to 9.4. Request/response schema names refer to
`packages/shared-types/src/*.ts`.

### Authentication and account

| ID | Method & path | Auth / roles | Request → Response | Main errors | FR |
|---|---|---|---|---|---|
| API-001 | `POST /auth/register` | P (+invitation token) | `AcceptInvitationRequest {token, name (1–200), password (8–200), consent: true}` → 201 `AuthTokensResponse {accessToken, refreshToken, user, enabledModules, clubName}` | 400 validation/password policy, 409 `email_taken`, 410 `invalid_invitation` | FR-001, FR-002 |
| API-002 | `POST /auth/login` | P | `LoginRequest {email, password}` → 200 `AuthTokensResponse` **or** `{mfaRequired: true, mfaToken}`; 401 `mfa_setup_required` + `setupToken` | 401 `invalid_credentials`, 429 | FR-003, FR-013 |
| API-003 | `POST /auth/login/mfa` | P (+mfaToken) | `LoginMfaRequest {mfaToken, code | recoveryCode}` → 200 tokens | 400 `invalid_mfa_code`, 401 `invalid_mfa_token`, 423 `mfa_locked` | FR-011 |
| API-004 | `POST /auth/refresh` | P (+refresh token) | `{refreshToken}` → 200 new token pair | 401 `invalid_refresh_token` | FR-004 |
| API-005 | `POST /auth/logout` | P (+refresh token) | `{refreshToken}` → 204 | — | FR-005 |
| API-006 | `POST /auth/forgot-password` | P | `{email}` → 200 neutral message | 429 | FR-006 |
| API-007 | `POST /auth/reset-password` | P (+reset token) | `{token, newPassword, code?, recoveryCode?}` → 200 | 410 `invalid_reset_token`, 400 `mfa_code_required`/`invalid_mfa_code`/policy | FR-006 |
| API-008 | `POST /auth/mfa-setup` | P (+setupToken) | `{setupToken}` → 200 `{secret, otpauthUri, qrSvg}` | 401 `invalid_mfa_setup_token` | FR-013 |
| API-009 | `POST /auth/mfa-setup/confirm` | P (+setupToken) | `{setupToken, code}` → 200 `{recoveryCodes, …tokens}` | 400 `invalid_mfa_code` | FR-013 |
| API-010 | `GET /api/me` | A | → 200 `User`; decided (IU-102): plus `operatorContactEmail: string \| null`; implemented v1.25 (also in the 409 `last_admin` body of API-015) | 404 | FR-009 |
| API-011 | `PATCH /api/me` | A | `UpdateMeRequest {name?, locale?}` → 200 `User` | 400 | FR-009 |
| API-012 | `POST /api/me/password` | A | `{currentPassword, newPassword}` → 200 new token pair + user (all other sessions revoked) | 401 `invalid_current_password`, 400 policy | FR-007 |
| API-013 | `POST /api/me/email` | A | `{currentPassword, newEmail}` → 200 new token pair + user (all other sessions revoked) | 401, 409 `email_taken` | FR-008 |
| API-014 | `GET /api/me/export` | A | → 200 JSON bundle (profile, athlete, results, entries, action items, attendance, qualifications, referee assignments) | 404 | FR-131 |
| API-015 | `DELETE /api/me` | A | → 200 `{message, purgeAfter}`. **Decided (IU-114):** body `{currentPassword, code?, recoveryCode?}`; password always required, one second factor required if MFA is enabled (at most one of `code`/`recoveryCode`) | 409 `erasure_already_requested`; decided: 401 `invalid_current_password`, 400 `validation_failed`, 400 `mfa_code_required`, 400 `invalid_mfa_code`, 409 `last_admin` with `operatorContactEmail` (IU-102; checked after password and code) | FR-132 |
| API-016 | `GET /api/me/mfa` | A | → 200 MFA status (enabled, remaining recovery codes, required) | — | FR-010 |
| API-017 | `POST /api/me/mfa/totp/setup` | A | → 200 `{secret, otpauthUri}` | 409 `mfa_already_enabled` | FR-010 |
| API-018 | `POST /api/me/mfa/totp/confirm` | A | `{code, currentPassword}` → 200 `{recoveryCodes, …tokens}` | 400, 401, 409 `mfa_setup_not_started` | FR-010 |
| API-019 | `DELETE /api/me/mfa/totp` | A | `{currentPassword, code | recoveryCode}` → 200 tokens | 409 `mfa_required` / `mfa_not_enabled` | FR-012 |
| API-020 | `POST /api/me/mfa/recovery-codes` | A | `{currentPassword, code}` → 200 `{recoveryCodes}` | 400, 401 | FR-012 |

### Platform and club administration

| ID | Method & path | Auth / roles | Request → Response | Main errors | FR |
|---|---|---|---|---|---|
| API-030 | `POST /api/invitations/preview` | P (+token) | `{token}` → 200 `InvitationPreview {email, role, clubName, expiresAt}` | 410 `invalid_invitation` | FR-002 |
| API-031 | `POST /api/clubs` | superadmin | `CreateClubRequest {name, adminEmail, adminName, enabledModules (default: all packages)}` → 201 `CreateClubResponse {club, invitation (incl. link)}` | 400 | FR-020 |
| API-032 | `GET /api/clubs` | superadmin | → 200 `{clubs: [{…, memberCounts{admin,trainer,athlete}}]}` | — | FR-021 |
| API-033 | `PATCH /api/clubs/:id` | superadmin | `{enabledModules: ModuleKey[]}` → 200 `{club}` | 404 `club_not_found` | FR-022 |
| API-034 | `PATCH /api/clubs/:id/identity` | admin (own), superadmin | `{nationalID, nationalIDType}` → 200 `{club}` | 403, 404 | FR-034 |
| API-035 | `GET /api/clubs/:id/legal-info` | A (own club), superadmin | → 200 `{legalInfo}` | 403 | FR-035 |
| API-036 | `PATCH /api/clubs/:id/legal-info` | admin (own), superadmin | `UpdateClubLegalInfoRequest` → 200 `{legalInfo}` | 403 | FR-035 |
| API-037 | `PATCH /api/clubs/:id/mfa` | admin (own), superadmin | `{requiredForAdmins, currentPassword, code?}` → 200 | 401, 403 `mfa_required_for_action` | FR-037 |
| API-038 | `POST /api/invitations` | admin, superadmin | `CreateInvitationRequest {email, role, clubId?, athleteId?}` → 201 invitation (+ link) | 403, 404 `athlete_not_found`, 400 `athlete_club_mismatch`, 409 `athlete_*` | FR-030, FR-025 |
| API-039 | `GET /api/invitations` | admin (own club), superadmin (all) | → 200 `{invitations}` (no token hash) | — | FR-031 |
| API-040 | `DELETE /api/invitations/:id` | admin (own club), superadmin | → 204 | 403, 404 | FR-031 |
| API-041 | `GET /api/users?clubId=` | admin (own), superadmin (`clubId` required) | → 200 `{users}` sorted admin→trainer→athlete→…, name | 400 `club_id_required` | FR-032 |
| API-042 | `PATCH /api/users/:userId/roles` | admin | `{roles: Role[]}` → 200 `User` | 403 `forbidden`, 400 `cannot_assign_superadmin`, 409 `last_admin` | FR-033 |
| API-043 | `GET /api/users/trainers` | trainer, admin | → 200 `{users}` (assignable trainers of own club) | — | FR-041, FR-068 |
| API-044 | `POST /api/users/:userId/mfa/reset` | admin (own club), superadmin | `{currentPassword, code?}` → 204 | 401, 403 | FR-014 |
| API-045 | `GET /api/audit-log?clubId&before&limit` | admin (own), superadmin | → 200 `{entries}` | 400 `club_id_required` | FR-036 |
| API-046 | `GET /api/admin/jobs` | superadmin | → 200 per job: last run, status, summary, error, failures, next due | — | FR-023 |
| API-047 | `GET /health` | P | → 200 `{status:"ok", uptimeSeconds, jobs:"ok"|"stale"|"unknown"}`; decided (IU-124): plus `version` (release SemVer) | — | FR-145 |

### Synchronisation

| ID | Method & path | Auth / roles | Request → Response | FR |
|---|---|---|---|---|
| API-060 | `POST /api/sync/push` | trainer, admin, athlete | `SyncPushRequest {events: SyncEvent[1..500]}` → 200 `SyncPushResponse {results: [{eventId, status: applied|conflict|error, serverVersion?, message?, code?}]}` | FR-122, FR-124 |
| API-061 | `GET /api/sync/pull?since|cursor` | trainer, admin, athlete | → 200 `SyncPullResponse {changes: [{store, entityId, action, payload, updatedAt}], nextCursor, hasMore}` | FR-123, FR-125 |

### Qualifications (package `qualifications`)

| ID | Method & path | Roles | Request → Response | FR |
|---|---|---|---|---|
| API-070 | `GET /api/me/qualifications` | admin, trainer, athlete, referee | → `{qualifications}` | FR-106 |
| API-071 | `GET /api/users/:userId/qualifications` | admin | → `{qualifications}` | FR-105 |
| API-072 | `POST /api/users/:userId/qualifications` | admin | `CreateUserQualificationRequest` → 201 | FR-105 |
| API-073 | `PATCH /api/users/:userId/qualifications/:id` | admin | `UpdateUserQualificationRequest` → 200 | FR-105 |
| API-074 | `DELETE /api/users/:userId/qualifications/:id` | admin | → 204 | FR-105 |
| API-075 | `GET /api/qualification-settings` | admin, trainer, athlete, referee | → `{settings, defaultThresholdsDays:[60,14]}` | FR-108 |
| API-076 | `PUT /api/qualification-settings/:type` | admin | `{thresholdsDays: int[]}` → 200 | FR-108 |

### Referees (package `kampfrichter`)

| ID | Method & path | Roles | Request → Response | FR |
|---|---|---|---|---|
| API-080 | `GET /api/me/referee-assignments` | referee | → `{assignments}` | FR-110 |
| API-081 | `POST /api/me/referee-assignments` | referee | `CreateRefereeAssignmentRequest` → 201 | FR-110 |
| API-082 | `PATCH /api/me/referee-assignments/:id` | referee | `UpdateRefereeAssignmentRequest` → 200 | FR-110 |
| API-083 | `POST /api/me/referee-assignments/:id/response` | referee | `{status: confirmed|declined, responseNote}` → 200 | FR-112 |
| API-084 | `DELETE /api/me/referee-assignments/:id` | referee | → 204 | FR-110 |
| API-085 | `GET /api/referee-assignments/upcoming` | admin | → `{assignments}` | FR-111 |
| API-086 | `GET /api/competitions/:competitionId/referee-assignments` | admin | → `{assignments}` | FR-081, FR-111 |
| API-087 | `GET /api/users/:userId/referee-assignments` | admin | → `{assignments}` | FR-111 |
| API-088 | `POST /api/users/:userId/referee-assignments` | admin | create request → 201 | FR-111 |
| API-089 | `PATCH /api/users/:userId/referee-assignments/:id` | admin | → 200 | FR-111 |
| API-090 | `DELETE /api/users/:userId/referee-assignments/:id` | admin | → 204 | FR-111 |

### Parents, push

| ID | Method & path | Roles | Request → Response | FR |
|---|---|---|---|---|
| API-100 | `GET /api/parents/overview` | parent | → `ParentOverviewResponse` (children < 18, allowlisted fields, ≤10 items per list) | FR-099 |
| API-101 | `GET /api/parents/calendar?from&to` | parent | `YYYY-MM-DD` range → `ParentCalendarResponse` | FR-099 |
| API-102 | `GET /api/parents/:userId/links` | admin | → `{links}` incl. age status | FR-098 |
| API-103 | `POST /api/parents/:userId/links` | admin | `{athleteId}` → 204 | FR-098 |
| API-104 | `DELETE /api/parents/:userId/links/:athleteId` | admin | → 204 | FR-098 |
| API-110 | `GET /api/push/public-key` | trainer, admin, athlete, parent, referee | → `{publicKey | null}` | FR-096 |
| API-111 | `POST /api/push/subscriptions` | same | `{endpoint, keys{p256dh, auth}}` → 204 (upsert) | FR-096 |
| API-112 | `DELETE /api/push/subscriptions` | same | `{endpoint}` → 204 | FR-096 |
| API-113 | `POST /api/audit/csv-exports` (decided, IU-117) | trainer, admin, athlete (requires the module of the exported data: `times`/`competitions` for results, `sessions` for attendance) | `{kind: results\|attendance, rowCount: int 0…100000, filter: {teamIds?: uuid[], groupId?: uuid, from?: date, athleteId?: uuid, event?: string}}` (strict) → 204; writes audit `export.csv` with these fields as metadata | 400 `validation_failed`, 401, 403 (module disabled: `module_not_enabled`; role without export), 5xx if the audit entry cannot be written; implemented v1.28 (results need `times` or `competitions`, attendance needs `sessions`; `event` is the discipline name as in `Result.event`) | FR-146 AC2, IU-117 |
| API-114 | `GET /api/announcements/feed?before=&limit=` (decided, IU-120) | parent, referee | → 200 `{announcements: [{id, title, body, groupId, groupName?, authorName, createdAt}], nextBefore}`; `limit` default and max 20; cursor = `createdAt` of the last item | 401, 403 (other roles) | FR-100 |
| API-115 | `GET /api/me/notification-preferences` (decided, IU-121) | all club roles | → 200 `{announcements, sessionReminders, refereeAssignments, qualificationReminders}` (booleans) | 401 | FR-101 |
| API-116 | `PATCH /api/me/notification-preferences` (decided, IU-121) | all club roles | partial object of the four booleans (strict) → 200 full object | 400 `validation_failed`, 401 | FR-101 |
| API-117 | `GET /api/club/attendance-warning-settings` (decided, IU-122) | trainer, admin (package `stats`) | → 200 `{ratePct, dropPts, isDefault}` | 401, 403 | FR-102 |
| API-118 | `PUT /api/club/attendance-warning-settings` (decided, IU-122) | trainer, admin (package `stats`) | `{ratePct: 10…90 step 5, dropPts: 10…60 step 5}` or `{reset: true}` (strict) → 200 as GET; audit `club.attendanceWarningChanged` | 400 `validation_failed`, 401, 403 | FR-102 |

Not exposed as HTTP: club creation of the first superadmin, MFA reset of
superadmins, job execution, seeding — these are CLI scripts in `apps/api/scripts`
and `npm run` targets (Ch. 13.6).

## 9.3 Error code catalogue

| HTTP | `error` code | Meaning |
|---|---|---|
| 400 | `validation_failed` | Schema validation failed (`issues[]` attached) |
| 400 | `club_id_required` | Superadmin call without `clubId` |
| 400 | `athlete_club_mismatch` | Athlete belongs to a different club |
| 426 | `client_outdated` | Decided (FR-147): client version below `MIN_CLIENT_VERSION`; body includes `minVersion` |
| 400 | `cannot_assign_superadmin` | Role change tried to add superadmin |
| 400 | `qualification_invalid_date_range` | expiry before acquired |
| 400 | `foreign_competition` | Referee assignment links foreign competition |
| 400 | `user_not_parent` | Parent link target lacks role `parent` |
| 400 | `password_too_short_for_role`, `password_common` | Password policy (BR-010) |
| 400 | `invalid_mfa_code`, `mfa_code_required` | MFA code wrong/missing |
| 401 | `invalid_credentials`, `invalid_refresh_token`, `invalid_current_password` | Authentication failures |
| 401 | `invalid_mfa_token`, `invalid_mfa_setup_token`, `mfa_setup_required` | MFA flow |
| 403 | `forbidden` | Role/club check failed (all `ForbiddenError` subclasses) |
| 403 | `module_not_enabled` | Package not booked |
| 403 | `mfa_required_for_action` | Action needs own MFA |
| 404 | `not_found`, `club_not_found`, `athlete_not_found` | Missing (or foreign, hidden as missing) resource |
| 409 | `email_taken`, `athlete_already_linked`, `athlete_managed_only`, `athlete_invitation_pending` | Conflicts on account creation/linking |
| 409 | `last_admin` | Would leave club without admin |
| 409 | `erasure_already_requested` | Deletion already pending |
| 409 | `mfa_already_enabled`, `mfa_setup_not_started`, `mfa_not_enabled`, `mfa_required` | MFA state conflicts |
| 410 | `invalid_invitation`, `invalid_reset_token` | Token expired/used/revoked/unknown |
| 423 | `mfa_locked` | MFA lockout active |
| 429 | (rate limit) | `Retry-After` header set |
| 503 | `server_busy` (Retry-After 5), `mfa_not_configured`, `mfa_secret_unreadable` | Temporary / configuration problem |

**Per-event sync codes** (in `SyncEventResult.code`, HTTP stays 200):
`invalid_event`, `unknown_store`, `write_not_permitted`, `invalid_payload`,
`club_mismatch`, `foreign_entity`, `results_own_only`, `comment_not_permitted`,
announcement author mismatch (see `sync.service.ts`), `sync_internal_error`.

## 9.4 Rate limits

In-memory per API instance (`@fastify/rate-limit`). Global default 100
requests/min per client IP (`TRUSTED_PROXY_IPS` decides which IP counts).

| Endpoint | Limit | Key |
|---|---|---|
| `POST /auth/login` | 5/min + ceiling 30/min | IP+normalised e-mail; ceiling per IP |
| `POST /auth/login/mfa` | 10/min + ceiling 30/min | IP |
| `POST /auth/register` | 20/min | IP |
| `POST /auth/refresh` | 60/min | IP |
| `POST /auth/logout` | 10/min | IP |
| `POST /auth/forgot-password` | 3 per 15 min + ceiling 30/min | IP+e-mail |
| `POST /auth/reset-password` | 10/min | IP |
| `POST /auth/mfa-setup[/confirm]` | 10/min + ceiling 30/min | IP |
| `POST /api/invitations/preview` | 20/min | IP |
| `POST /api/me/password`, `/api/me/email` | 5/min | hash of access token |
| MFA write endpoints (`/api/me/mfa/*`, `/api/users/:id/mfa/reset`, `/api/clubs/:id/mfa`) | 10/min | hash of access token |
| All others | 100/min | IP |

**Decided 2026-12-12 (owner, not yet implemented — IU-103):** authenticated
requests are counted per user instead of per IP. The key is the `sub` of a
**verified** access token; requests without or with an invalid token are
counted per IP as above. Limits per user: `GET /api/sync/pull` 600/min,
`POST /api/sync/push` 120/min, other authenticated endpoints 100/min; the
stricter token-keyed limits above stay. Additional ceiling: 3 000/min per IP
across all authenticated requests. Unauthenticated endpoints keep their IP
limits. Counting stays in memory per instance; a shared store (e.g. Redis) is
required before running more than one instance (AS-005). Pull page size stays
200. 429 responses keep `Retry-After`.

**Implemented v1.27 (IU-103):** the per-user key is the `sub` set by the
route's authentication (`plugins/security.ts: userOrIpRateLimitKey`), so
unauthenticated endpoints keep their IP key even if a client sends a token.
Requests carrying a Bearer token are counted per IP before body parsing:
valid tokens against the 3 000/min ceiling, invalid or expired tokens against
their own budget of 100/min per IP (before IU-103 such requests ended with 401
before the limiter ran and were not counted at all).

## 9.5 Sync protocol (normative)

**Event** (`SyncEventSchema`):
`{ id: string (client UUID, idempotency key), store: SyncStore, entityId: uuid,
action: "create"|"update"|"delete", payload: object|null (null for delete),
clientUpdatedAt: date-time }`.

**Push processing per event** (order is binding, see Ch. 11.3): parse →
known store → write permission (role × store × package) → idempotency fast path
→ payload validation (`ENTITY_SCHEMAS[store]`, strict; `createdAt/updatedAt`
stripped; payload `id` must equal `entityId`) → own club → reference checks →
row-level rules (results own-only for athlete-scoped users, comment rules,
announcement author) → conflict decision → atomic apply + ledger.

**Result statuses:** `applied` (incl. idempotent repeats and insert-as-new),
`conflict` (server newer, LWW stores; `serverVersion` returned, redacted for
athletes), `error` (with `code`, `message`).

**Pull:** `cursor` (or legacy `since`) is an `updatedAt` timestamp. The server
returns ≤200 changes ordered by `updatedAt`, only from stores the requester can
read with booked packages, scoped to the club, filtered/redacted for athletes
(Ch. 12.3) and including tombstones as `delete` changes. Changes with
`updatedAt` younger than 60 s are withheld so in-flight transactions cannot be
skipped; pages end on a safe timestamp boundary (ties up to 5 000 rows kept
together). `hasMore` signals further pages; the client persists `nextCursor`
after each page.

## 9.6 Other interfaces

| Interface | Direction | Format / protocol | Notes |
|---|---|---|---|
| SMTP | out | nodemailer, `SMTP_*` env | Templates: invitation, password reset, security notice, qualification reminder (de/en). Fallback: console logging when `SMTP_HOST` empty. |
| Web Push | out | VAPID (`VAPID_*` env), `web-push` | Payload minimal (title, body, URL); 404/410 → subscription deleted |
| DSV7/DSV8 files | in (browser) | Federation text formats | Parsed client-side (`dsv7Parser.js`, `dsv7DefinitionParser.js`); no server endpoint |
| JSON plan/library exchange | in/out (browser) | App-specific JSON | Validated on import (`importValidation.js`) |
| Personal data export | out | JSON download | From API-014 or local cache |
| Print/PDF | out | Browser print | `planPdfExport.js` |

OpenAPI: no OpenAPI document exists today; the Zod schemas are the contract.
**Decided 2026-12-13 (IU-109, NFR-MAINT-009):** OpenAPI 3.1 is generated from
the Zod schemas and route table into `docs/api/openapi.json`, committed,
internal only (not served), with a CI drift check.
