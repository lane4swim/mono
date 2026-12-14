# 12. Security and Authorization

The project went through several documented security reviews
(`docs/reviews-handled/security-review-2026-08*.md`,
`review-sicherheit-effizienz-usability-2026-08-30.md`); all findings there are
marked handled. This chapter states the resulting controls as requirements.

## 12.1 Threat model (STRIDE summary)

| Threat | Example | Controls |
|---|---|---|
| **S**poofing | Credential stuffing, stolen password | Rate limits per IP+e-mail and per IP; argon2id; breached-password list; TOTP MFA (mandatory for superadmins, optional policy for admins); neutral login/reset errors |
| **S**poofing | Stolen refresh token | Rotation with reuse detection → all sessions revoked; access token only in memory |
| **T**ampering | Manipulated client pushes foreign `clubId`, foreign references, extra fields (`deletedAt`), forged authors, client timestamps | Strict schemas, `validatedPayload` only, club and reference checks, author checks, server timestamps |
| **R**epudiation | Admin denies changing roles | Audit log (BR-030), read-only, retained 365 d |
| **I**nformation disclosure | Cross-tenant reads; athletes reading teammates' RPE/notes/birthdates; parents seeing internal notes; conflict responses leaking foreign rows | Club-scoped queries incl. `findById`; per-role store whitelist; athlete scoping and redaction; parent allowlist; redacted `serverVersion`; invitation token hashes never returned |
| **I**nformation disclosure | Shared device | Local cache wiped on logout / user switch (FR-129) |
| **D**enial of service | Hash flooding, large batches | Rate limits; argon2 worker pool with bounded queue (503); batch ≤500 events; payload size bounds |
| **E**levation of privilege | Admin assigning `superadmin`; admin inviting admins; athlete writing sessions; trainer editing athlete master data | Role rules (BR-002, BR-003, BR-004, BR-014); last-admin invariant |
| Supply chain | Vulnerable dependency | `npm audit` gate in CI, SHA-pinned actions, no runtime deps in web |
| Misconfiguration | `CORS_ORIGIN=*`, missing keys in production | Fail-fast env validation (`config/env.ts`) |

## 12.2 Authentication

| Aspect | Specification |
|---|---|
| Identifier | E-mail, normalised (trim, lower-case), unique |
| Password storage | argon2id (hash-wasm) with per-hash salt, OWASP-aligned parameters, worker threads |
| Password policy | BR-010 |
| Access token | JWT RS256, default TTL 900 s, claims `sub`, `roles`, `clubId`, `athleteId`; key pair from `JWT_PRIVATE_KEY(_FILE)`/`JWT_PUBLIC_KEY(_FILE)` (mandatory in production; ephemeral in dev/test) |
| Purpose tokens | Same key, distinct purpose claim: MFA challenge (5 min), forced MFA setup (15 min) |
| Refresh token | Random opaque token, stored as hash, TTL 30 d, rotated on every use, reuse → revoke all |
| Password reset | Random token, hash stored, 60 min, single use; requires second factor if MFA enabled; revokes all sessions |
| MFA | TOTP SHA-1/6 digits/30 s/±1 step, 160-bit secret encrypted with AES-256-GCM (`TOTP_ENCRYPTION_KEY`), last used step stored (no replay), 10 recovery codes (hashed) |
| Session invalidation | On logout, password/e-mail change, role change, MFA reset/disable, account deletion, refresh token reuse |
| Re-authentication | Current password required for password change (API-012) and e-mail change (API-013); MFA disable and recovery-code regeneration require password and a code. Account deletion (API-015) requires only an authenticated session today — decided to require the current password plus a second factor when MFA is enabled (Q-M06, IU-114) |
| Transport | HTTPS only (Let's Encrypt via Nginx); HSTS 1 year incl. subdomains |
| No cookies | Tokens in JSON bodies; CSRF not applicable to bearer auth |

## 12.3 Authorization

### REST endpoints

Role guards per endpoint are listed in Ch. 9.2. Data-dependent checks:

- Admin operations act only on the admin's own club (`requireClubAdmin`,
  `requireAdminOfSameClub`); a submitted `clubId` is ignored for admins.
- Superadmin operations on a club require an explicit `clubId`.
- Member-targeted operations verify that the target user belongs to the
  requester's club (`ForeignClubUserError` → 403).
- Package-bound routes additionally use `requireClubModule()`.

### Sync store permission matrix (`sync.permissions.ts`)

R = may pull, W = may push. Superadmin, referee and parent have no sync access.

| Store | Package(s) | admin | trainer | athlete |
|---|---|---|---|---|
| athletes | athletes | R W | R | R (scoped) |
| groups | athletes | R W | R W | R |
| competitions | competitions | R W | R W | R |
| entries | competitions | R W | R W | R |
| requiredTimeSets | competitions | R W | R W | R |
| results | times or competitions | R W | R W | R W (own only; decided: read also own only, IU-116) |
| plans | plans | R | R W | R |
| planCycles | plans | – | R W | R |
| sessions | sessions | R | R W | R (own attendance only) |
| templates | templates | – | R W | R |
| exercises | catalog | – | R W | R |
| sectionTemplates | sectionTemplates | – | R W | R |
| actionItems | actionitems | R W | R W | R (own only) |
| announcements | announcements | R W | R W | R |
| calendarEntries | core | R W | R W | R |
| comments | core (target's package) | R W\* | R W\* | R W\* |

\* row-level rules BR-018.

### Field-level redaction for athlete-scoped users (BR-017)

| Store | Own record | Others' records |
|---|---|---|
| athletes | all fields except `notes` (blanked) | only `id, clubId, firstName, lastName, groupId, active, createdAt, updatedAt` |
| sessions | only own attendance entry, `trainerNote` blanked | not delivered |
| actionItems | full | not delivered |
| delete changes (tombstones) | delivered | delivered (no payload) |

### Parent view allowlist

Only group name, coach names, upcoming sessions (date, group), upcoming
competitions with own entries (event number, heat, lane, seed time), recent
results/PBs, own attendance (present/absent), calendar. Never RPE, notes,
action items, comments, other children. Decided (FR-100, IU-120): plus
announcements (club-wide and of the children's groups) with title, text, group
name, author name and date. Referees without other roles read club-wide
announcements through the same endpoint (API-114).

## 12.4 Tenant isolation requirements

1. Every Prisma read/update/delete of club data includes `clubId` in `where`.
2. Existing-record lookups for sync use the requester's `clubId`; foreign
   rows behave as non-existent.
3. References inside payloads are verified to belong to the same club.
4. Idempotency ledger lookups are club-scoped.
5. Cross-tenant behaviour is covered by Prisma integration tests against
   PostgreSQL (`apps/api/test-integration/syncGateway.integration.test.ts`
   and others), because in-memory doubles cannot prove `where` clauses.

## 12.5 HTTP and platform hardening

| Control | Setting |
|---|---|
| API CSP | `default-src 'none'` and all fetch directives `'none'`, `frame-ancestors 'none'`, `form-action 'none'`, `base-uri 'none'`; `upgrade-insecure-requests` in production |
| Frontend CSP (Nginx) | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; worker-src 'self'; manifest-src 'self'` |
| Other headers | HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` |
| CORS | Explicit origin list (`CORS_ORIGIN`), `*` rejected in production |
| Client IP | Only proxies in `TRUSTED_PROXY_IPS` may set `X-Forwarded-For` (mandatory in production behind Nginx) |
| DB roles | Runtime `lane1_app` (DML), migrations `lane1_migrator` (DDL) |
| Secrets | Env vars or key files: `DATABASE_URL`, JWT keys, `TOTP_ENCRYPTION_KEY`, `SMTP_PASSWORD`, `VAPID_PRIVATE_KEY`; never in the repository; seed/test passwords random per run |
| Operator scripts | Refuse production where dangerous (seed, test accounts); passwords never as CLI args |
| CSV exports | Client-side only (Blob + `download` attribute, no new endpoint, no CSP change); formula-injection guard BR-035; content limited to the user's synced data (BR-036) |

## 12.6 Personal data inventory (GDPR)

| Category | Entities / fields | Data subjects | Purpose | Retention |
|---|---|---|---|---|
| Account data | User: name, e-mail, roles, locale, consent, MFA metadata | All users | Access, communication | Until erasure + 30 d |
| Athlete master data | Athlete: name, birthdate, gender, group, join date, notes, national ID | Athletes (often minors) | Training organisation, result import | Until deleted by admin or erasure of linked account |
| Performance data | Results, start list entries, splits, PBs | Athletes | Performance tracking, competitions | As above |
| Health-related data | RPE, attendance notes/absence reasons, action items category "health/load" | Athletes | Load management | As above. Decided 2026-12-14 (OQ-005): no Art. 9 data is processed — RPE as training feedback, fixed absence reasons, "Load" category, no-medical-details hints (NFR-PRIV-007, FR-153) |
| Qualifications | Type, dates, notes | Members | Licence management | Until deleted / erasure |
| Referee duties | Assignments, responses | Referees | Staffing | Until deleted / erasure |
| Family relations | ParentLink | Parents, children | Parent access | Cascade with either side |
| Communication | Announcements, comments (author name) | Members | Club communication | Comments anonymised on erasure |
| Technical | Refresh tokens, push endpoints, audit log (IP not stored), sync ledger | Users | Security, operation | Tokens 30 d; ledger 90 d; audit 365 d |

Controller: each club for its members (per-club legal info, FR-035); the
platform operator acts as processor with a DPA per club (confirmed 2026-12-14, OQ-005/OQ-010; AS-004). Data subject rights:
access (FR-131), erasure (FR-132), rectification via profile/admin, consent
(FR-130). Not implemented: restriction of processing and objection workflow — decided
2026-12-14 (OQ-005) to handle both organisationally via the club's privacy
contact; the JSON export suffices for portability (NFR-PRIV-007). The legal
basis for athletes' data is club membership (NFR-PRIV-005); a legal review of
these decisions is pending (AS-011). CSV exports of
results and attendance (FR-069, FR-087, FR-089) are staff/analysis tools, not
an Art. 20 portability feature; they are generated in the browser from the
local, already-authorised data set and leave the platform's erasure scope
once downloaded (NFR-PRIV-006). Decided (OQ-016 → IU-117): each export is
recorded in the audit log, and the privacy notice states that authorised club
personnel may export times and attendance statistics.

## 12.7 Logging and audit

- Audit log: BR-030 actions, actor label "Name <e-mail>", no IP addresses.
- Application log: Fastify/pino; errors of mail/push/jobs logged; no defined
  policy for PII in logs or log retention today. Decided: NFR-OPS-001 (log
  content and 14-day retention) and security-event alerts NFR-OPS-002 (f)
  → IU-123.

## 12.8 Mandatory vs. recommended controls

| Control | Status |
|---|---|
| All controls in 12.2–12.5 | Mandatory, implemented |
| Row lock / conditional update for sync conflicts (integrity) | Recommended → IU-101 |
| Shared rate-limit store for multi-instance deployments | Recommended if scaling out → OQ-004 |
| Monitoring/alerting on auth anomalies (`auth.refreshTokenReuse`, `auth.mfaLocked`) | Recommended → IU-107 |
| Off-site encrypted backups | Recommended → OQ-002 |
| Last-admin check on self-deletion | Recommended → IU-102 |
