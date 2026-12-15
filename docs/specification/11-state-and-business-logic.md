# 11. Application State and Business Logic

## 11.1 Client application state

| State | Location | Lifecycle |
|---|---|---|
| Current user (id, roles, clubId, athleteId, locale, clubName) | `state.js` memory; restored from refresh token | Set at login/accept/restore; cleared at logout |
| Access token | `apiClient.js` module variable | ≤15 min; refreshed proactively |
| Refresh token | `localStorage['lane1-refresh-token']` | Rotated at every refresh; removed at logout |
| Enabled modules | IndexedDB `meta.enabledModules` | Updated at login/refresh; disabled packages' local data removed |
| Local store owner | IndexedDB `meta.localStoreOwner` | Compared at login; mismatch → wipe domain stores |
| Domain data | IndexedDB stores | Written by UI (`put`/`remove`, enqueue) and pull (`*WithoutSync`) |
| Outbox | IndexedDB `syncQueue` | pending → synced / failed (after 5 attempts) |
| Sync cursor | IndexedDB `meta.syncCursor` | Advanced after each pulled page |
| Active view, language, UI preferences | `localStorage` | Per device |

## 11.2 State machines

### Invitation

```mermaid
stateDiagram-v2
  [*] --> pending: created (tokenHash, expiresAt)
  pending --> accepted: register (usedAt)
  pending --> revoked: revoke (revokedAt)
  pending --> expired: now > expiresAt (derived)
  accepted --> [*]
  revoked --> [*]
  expired --> [*]
```
"Renew" = revoke + create a new invitation with identical data.

### User account

```mermaid
stateDiagram-v2
  [*] --> active: invitation accepted / CLI
  active --> active: roles/email/password/MFA changed (sessions revoked)
  active --> pendingErasure: DELETE /api/me (deletedAt, DataDeletionRequest)
  pendingErasure --> [*]: purge job after purgeAfter (hard delete)
```
MFA sub-state: `none → setupStarted → enabled → (locked until t) → enabled`;
`enabled → none` via disable or reset.

### Sync event (client outbox)

```mermaid
stateDiagram-v2
  [*] --> pending: local write
  pending --> synced: result applied
  pending --> synced: result conflict (server version adopted)
  pending --> pending: error / network failure (attempts+1, < 5)
  pending --> failed: attempts reach 5
  failed --> pending: manual retry in sync queue
  synced --> [*]: cleaned up
```

### Action item

`offen` (open) → `progress` (in progress) → `done`; any transition allowed by
trainers/admins; athletes read only.

### Plan

`aktiv` ↔ `archiv` (trainer).

### Referee assignment

```mermaid
stateDiagram-v2
  [*] --> confirmed: referee creates own assignment
  [*] --> requested: admin creates for member
  requested --> confirmed: referee confirms
  requested --> declined: referee declines
  confirmed --> requested: admin changes key fields
  declined --> requested: admin changes key fields
  confirmed --> [*]: deleted (soft)
  declined --> [*]: deleted (soft)
```

### Qualification status (derived, client)

| Condition (days = expiresOn − today) | Status |
|---|---|
| no `expiresOn` | unlimited |
| days < 0, renewal course date ≥ today | renewal planned |
| days < 0 | expired |
| days ≤ max(thresholds), renewal course date ≥ today | renewal planned |
| days ≤ max(thresholds) | expiring soon |
| otherwise | valid |

### Background job

`idle → leased (lockedBy, lockedUntil = now + 1 h) → succeeded | failed →
idle`; `consecutiveFailures ≥ 3` or overdue → health `stale`.

## 11.3 Sync push guard chain (binding order)

| # | Guard | Rejects with |
|---|---|---|
| 1 | Parse event structure | `invalid_event` |
| 2 | Store known to sync API (not `users`) | `unknown_store` |
| 3 | Role × store × package write permission | `write_not_permitted` |
| 4 | Idempotency fast path (event ID in ledger for this club) | returns `applied` |
| 5 | Payload schema (strict), strip `createdAt`/`updatedAt`, payload `id` = `entityId` | `invalid_payload` |
| 6 | Payload `clubId` = requester club | `club_mismatch` |
| 7 | Referenced IDs exist in same club | `foreign_entity` |
| 8 | Row rules: results own-only (athlete-scoped), comment rules, announcement author | `results_own_only`, `comment_not_permitted`, … |
| 9 | Conflict decision (`resolveConflict`) | `conflict` (LWW) or insert-as-new (results) |
| 10 | Apply + ledger entry in one transaction | `sync_internal_error` / readable FK message |

The order is security-relevant: reference checks (7) run before any read or
write that would use referenced IDs; existing records are looked up with
`clubId`, so foreign rows count as non-existent (no information leak via
`conflict`).

## 11.4 Business rules

| ID | Rule | Enforced in |
|---|---|---|
| BR-001 | The server is authoritative for every access rule; UI restrictions are convenience only. | API |
| BR-002 | A user's permissions are the union of their roles' permissions. `superadmin` cannot be combined with other roles; at least one role; no duplicates. | `UserRolesSchema`, `canRead/canWrite` |
| BR-003 | Plans and sessions are written only by `trainer`; plan cycles, templates, section templates and exercises are written only by `trainer` and not readable by `admin` (unless the account also has `trainer`). | `sync.permissions.ts` |
| BR-004 | Athlete master data is written only by `admin`; groups, competitions, start lists, action items, announcements, calendar entries, required-time sets by `trainer` or `admin`. | `sync.permissions.ts` |
| BR-005 | Results are never overwritten on conflict: when the server record is newer than the client's `clientUpdatedAt`, the incoming result is stored as a new record with a new ID. | `sync-protocol` |
| BR-006 | For all other stores: if the server record's `updatedAt` is later than the event's `clientUpdatedAt`, the event is rejected as `conflict` and the server version returned; equal or older server state → apply. | `sync-protocol` |
| BR-007 | Pull withholds changes younger than 60 s and splits pages only on timestamp boundaries (≤5 000 ties). | `sync.pagination.ts` |
| BR-008 | `createdAt`/`updatedAt` are always server time; client values are discarded. | `sync.service.ts` |
| BR-009 | A sync payload's `id` must equal the event's `entityId`. | `sync.service.ts` |
| BR-010 | Password: 8–200 characters for everyone; ≥12 characters if the account has `admin` or `superadmin`; rejected if contained (case-insensitive) in the bundled common-password list. | `passwordPolicy.ts`, schemas |
| BR-011 | Invitations: admin invitations (superadmin only) valid 14 days; member invitations valid 7 days; single use; stored as hash; revocable. Admins always invite into their own club. | `invitations.service.ts` |
| BR-012 | MFA lockout: per challenge max 5 wrong codes; per account 10 failures within 15 min lock MFA for 15 min × 2^(previous lockouts) up to 24 h; applies to login and password reset. | `mfaLockout.ts`, `mfaChallenges.ts` |
| BR-013 | Every club keeps at least one active admin (non-deleted account with role `admin`; pending invitations do not count). Checked inside the writing transaction under a per-club lock for role changes; decided to apply equally to self-deletion (IU-102) and to every future function that deletes, deactivates or changes roles of members, for admins and superadmins alike. | `db/clubAdmins.ts` |
| BR-014 | Only superadmins issue admin invitations; admins issue trainer/athlete/referee/parent invitations. | `invitations.service.ts` |
| BR-015 | An athlete invitation needs an athlete profile of the same club with `accountMode = invitable`, not linked to an account and without pending invitation. | `invitations.service.ts` |
| BR-016 | A store is usable only if the club booked one of its packages; `results` needs `times` or `competitions`; `calendarEntries` and `comments` are core. REST routes of `qualifications` and `kampfrichter` require their package. | `sync.permissions.ts`, `clubModules.ts` |
| BR-017 | Athlete-scoping applies to accounts with `athlete` and without `trainer`/`admin`: action items only own, sessions only own attendance (trainer note blanked), others' athlete records reduced to the team-visible allowlist, own record without `notes`, results writable only for own `athleteId`. Decided addition: results pulled only for the own `athleteId` (IU-116). | `sync.athleteScope.ts`, `sync.service.ts` |
| BR-018 | Comments: create only in own name and only on readable targets; edit only by author; `authorId`, `targetStore`, `targetId`, `entryId` immutable; delete by author or `trainer`; `entryId` only for plans/templates/sectionTemplates; deleted comments cannot be edited; visible only if target readable. | `sync.comments.ts` |
| BR-019 | Announcements: new ones must carry the requester as `authorId`; edits keep the original author. | `sync.service.ts` |
| BR-020 | Required-time check per start list entry: applicable rule = manual rule for the discipline if present, else imported discipline times; matched by gender and age class (`JG` birth-year range or `AL` age in the competition year); result counts only inside the qualifying window and course (or any). Green = met by a competition result; yellow = met only by a training result; red = not met. | `requiredTimes.js`, `requiredTimeRules.js` |
| BR-021 | Entry suggestions include athletes who meet the required time or miss it by ≤3 % (`NEAR_MISS_RATIO`); seed time = personal best. | `requiredTimeSuggestions.js` |
| BR-022 | Qualification "expiring soon" starts at the largest configured threshold for its type (default 60 days). | `qualifications.js` |
| BR-023 | Default selection deadline = entry deadline − 7 days, else competition date − 21 days; deadlines must not be after the competition date. | `competitionDeadlines.js` |
| BR-024 | Today: a result is flagged PB when its time is strictly faster than every other timed result of the same athlete and event at the moment it is recorded (live mode, competition entry, import), or by a manual checkbox (times view, result edit dialog); the flag is stored, never recomputed, and course is ignored. **Decided 2026-12-12 (owner, not yet implemented):** the PB is **calculated, not stored**: for each athlete, event and course (LCM, SCM) the PB is the competition result (`competitionId` set) with the fastest time among valid results (time present and no non-valued status DS/NA/AB/AU/ZU); on equal times the earlier result (date, then `createdAt`) is the PB. Training times never count. The same shared function computes it in the client (all views, CSV) and on the server (parent view). The stored `isPB` field is no longer written or read; it stays in the schema for older clients. (OQ-011 → IU-113) | `swimTime.js` → shared package (planned) |
| BR-025 | Parents see linked children only before their 18th birthday; without birthdate the link stays effective. | `parents.age.ts` |
| BR-026 | Changing competition name/place/link, date or function of an admin-created referee assignment resets its status to `requested`. | `referees.service.ts` |
| BR-027 | Session reminders: one push per session, for sessions dated within the next 20 h, run every 6 h. | `notifyUpcomingSessions.ts` |
| BR-028 | Qualification reminders: each threshold (and expiry = 0) at most once per qualification. | `QualificationReminderLog` |
| BR-029 | Erasure: account usable until request; immediately soft-deleted on request; hard purge after `DATA_ERASURE_RETENTION_DAYS` (default 30). | `auth.service.ts`, jobs |
| BR-030 | Audit-logged actions: `auth.loginFailed`, `auth.mfaFailed`, `auth.mfaLocked`, `auth.passwordReset`, `auth.passwordResetRequested`, `auth.recoveryCodeUsed`, `auth.refreshTokenReuse`, `club.created`, `club.identityChanged`, `club.legalInfoChanged`, `club.mfaPolicyChanged`, `club.modulesChanged`, `invitation.created`, `invitation.revoked`, `mfa.disabled`, `mfa.enabled`, `mfa.recoveryCodesRegenerated`, `mfa.reset`, `parentLink.added`, `parentLink.removed`, `qualification.created/updated/deleted`, `refereeAssignment.created/updated/deleted`, `user.deletionRequested`, `user.emailChanged`, `user.passwordChanged`, `user.rolesChanged`. Decided addition: `export.csv` (IU-117). Decided addition: `club.attendanceWarningChanged` (IU-122). | `auditLog.service.ts` |
| BR-031 | Consent is versioned (`2026-07-15`); the stored version is compared with the current one. | `state.js` |
| BR-032 | On logout or a login by a different user, local domain data is wiped before new data is shown. | `state.js` |
| BR-033 | Comments of purged accounts are kept with author "deleted account"; audit entries pseudonymised. | jobs |
| BR-034 | CSV format follows the UI language: German → `;` and decimal comma; other → `,` and decimal point. Always UTF-8 with BOM, CRLF, dates `YYYY-MM-DD`; cells containing the separator, `"` or line breaks are quoted with doubled `"`; `null`, `undefined` and non-finite numbers are empty. | `csv.js` |
| BR-035 | A text cell starting with `=`, `+`, `-`, `@`, tab or CR is prefixed with `'` so spreadsheets treat it as text; numbers (including negative ones) are not altered. | `csv.js` |
| BR-036 | Attendance exports never contain notes; RPE only in the trainer export (`includeRpe`) and only for present athletes. The admin export omitting RPE is a UI decision: admins can still read RPE through their synced `sessions` store (read access per Ch. 12.3). | `csvExports.js` |
| BR-037 | Retention limit (decided, IU-118): soft-deleted non-personal domain rows, expired/used/revoked invitations and expired/used/revoked refresh and password-reset tokens are hard-deleted 180 days after the relevant date; purging a synced row creates a tombstone so offline devices still learn of the deletion. Longer retention only where another requirement demands it (e.g. audit log 365 d). **Implemented v1.26:** `DATA_RETENTION_DAYS` (default and maximum 180); a row still referenced by another row through a foreign key stays until the referencing rows are gone; comments on a purged row are purged with it. | jobs (planned); `jobs/purgeRetention.ts`, `jobs/erasure.repository.ts` |
| BR-038 | Announcement push recipients (decided, IU-120), always excluding the author and inactive accounts: **club-wide** → every active account of the club (all roles, including parents and referees); **group** → the group's trainers (`Group.trainerIds`), all admins of the club, the athlete accounts of the group, and parent accounts linked to athletes of the group who are under 18 (BR-025). | `sync.announcementNotify.ts` (planned) |
| BR-039 | Session reminder recipients (decided, IU-120): staff = the session's `coachIds`; if empty, the group's trainers; if the session has no group or the group has no trainers, all trainers of the club; admins without trainer role receive none. Plus the athlete accounts listed in the attendance and the parents linked to those athletes while they are under 18 (BR-025). | `notifyUpcomingSessions.ts` (planned) |
| BR-040 | Push preference check (decided, IU-121): before any push, recipients whose `pushPreferences[type]` is `false` are removed; types `announcements`, `sessionReminders`, `refereeAssignments`, `qualificationReminders`; missing = on. E-mails are never filtered. | `push/sendToUsers.ts` (planned) |
| BR-041 | Attendance early warning (FR-086): an athlete is flagged if attendance in the last 4 sessions is below the club's **attendance threshold** (default 50 %), or — with at least 12 sessions since joining — it dropped by at least the club's **drop threshold** (default 30 percentage points) compared with the 8 sessions before. **Decided 2026-12-12 (owner, not yet implemented):** both thresholds are set per club (FR-102): threshold 10–90 % and drop 10–60 points, each in steps of 5; window sizes 4/8/12 stay fixed. | `attendanceStats.js` |
| BR-042 | Sync payload compatibility (decided 2026-12-13, IU-125): (1) the server strips unknown fields from sync push payloads instead of rejecting them, and logs a warning with store and field **names** only (never values); (2) all other validation stays strict; (3) a payload from an older client that lacks a newer optional field is completed with the field's default; (4) a client below `MIN_CLIENT_VERSION` gets 426 `client_outdated` before any processing, the outbox stays intact (FR-147). | `sync.service.ts`, `plugins/clientVersion.ts` (planned) |
| BR-043 | Absence reason and health minimisation (decided 2026-12-14, FR-153): `AttendanceRecord.absenceReason` ∈ {`excused`, `unexcused`, `unspecified`} when `present = false` (default `unspecified`), `null` when `present = true`; a push with a reason on a present record is normalised to `null`. The field is optional with default (additive change, NFR-MAINT-008). Statistics and early warning treat every absence alike. | `entities.ts`, `sessions.js` (planned) |

## 11.5 Calculations

| Calculation | Definition | Source |
|---|---|---|
| Planned distance | Σ over entries: set `distance × reps`; block: `repeatCount × Σ(sets)`; section: Σ(entries) | `setEntries.ts`, `trainingLoad.js` |
| Planned duration | Analogous with `durationSec`/rest where present | `trainingLoad.js` |
| Attendance rate | present / (present + absent) per athlete/group/period | `attendanceStats.js` |
| Early warning | Athletes whose recent attendance rate dropped markedly vs. earlier period (threshold in code) | `attendanceStats.js` → OQ-011 |
| Load | Distance per head per group; volume vs. average RPE; RPE trend | `trainingLoad.js`, `stats.js` |
| Swim time format | `mm:ss,hh` ↔ seconds (float) | `swimTime.js` |
