# 8. Data Architecture and Database Design

Authoritative sources: `apps/api/prisma/schema.prisma` (physical model,
PostgreSQL), `apps/api/prisma/migrations/` (34 committed migrations,
2026-08-24 … 2026-12-03), `packages/shared-types/src/entities.ts` (sync wire
contract, Zod `.strict()`), `apps/web/js/db.js` (client IndexedDB).

## 8.1 Conventions

| Convention | Rule |
|---|---|
| Primary keys | UUID strings. Synced entities keep the **client-generated** UUID; server-only entities use `@default(uuid())`. |
| Tenancy | Every domain entity has a mandatory `clubId` (except `User.clubId` nullable for superadmin, and `AuditLogEntry.clubId` nullable for platform events). |
| Timestamps | `createdAt @default(now())`, `updatedAt @updatedAt`, always set by the server. `updatedAt` is the sync cursor. |
| Soft delete | `deletedAt` (nullable) on synced and personal entities; pulls deliver soft-deleted rows as `delete` changes. |
| Nested structures | Plan days, template sets, section entries, cycle weeks, attendance, disciplines, required-time rules are `Json` columns with the same shape as the client (validated by Zod on push). |
| Enumerations | Stored as `String`/`String[]`; valid values enforced by Zod (shared-types), not by DB enums. |
| Indexes | `(clubId, updatedAt)` on every synced table (pull); FK columns used in filters (`groupId`, `athleteId`, `competitionId`, `planId`, `assignedTrainerId`). |
| Names | Prisma models in PascalCase, tables in snake_case plural via `@@map`. |

## 8.2 Entity catalogue

Legend — **Sync**: synchronised via the generic sync API (store name);
**REST**: managed by dedicated endpoints; **Int**: internal bookkeeping.

### Platform, identity and access

| Entity | Table | Kind | Purpose | Key attributes | Used by |
|---|---|---|---|---|---|
| ENT-Club | `clubs` | REST | Tenant | `name`, `enabledModules String[]`, `nationalID`, `nationalIDType`, `mfaRequiredForAdmins`, legal info fields (`addressLine1`, `postalCode`, `city`, `representativeName`, `contactEmail`, `contactPhone`, `registerNumber`, `registerCourt`, `vatId`, `privacyContactEmail`, `supervisoryAuthority`, `dpoRequired`, `dpoName`, `dpoContact`); decided (IU-122): `attendanceWarningRatePct Int?`, `attendanceWarningDropPts Int?` (null = default 50 / 30) | FR-020..FR-022, FR-034, FR-035, FR-037 |
| ENT-User | `users` | REST | Account | `clubId?`, `name`, `email @unique`, `passwordHash`, `roles String[]`, `role` (legacy, IU-104), `athleteId? @unique`, `locale`, `consentGivenAt`, `consentVersion`, `deletedAt`, MFA: `totpSecretEnc`, `totpEnabledAt`, `totpLastUsedStep`, `mfaFailedCount`, `mfaFailedWindowStart`, `mfaLockedUntil`, `mfaLockoutCount`; decided (IU-121): `pushPreferences Json @default("{}")` — map of type → boolean, missing key = on | M01, M03 |
| ENT-Invitation | `invitations` | REST | Pending account creation | `tokenHash @unique`, `email`, `role`, `clubId?`, `athleteId?`, `invitedById?`, `expiresAt`, `usedAt`, `revokedAt` | FR-001, FR-002, FR-030 |
| ENT-RefreshToken | `refresh_tokens` | Int | Session | `userId`, `tokenHash @unique`, `expiresAt`, `revokedAt` | FR-004 |
| ENT-PasswordResetToken | `password_reset_tokens` | Int | Reset link | `userId`, `tokenHash @unique`, `expiresAt`, `usedAt` | FR-006 |
| ENT-MfaRecoveryCode | `mfa_recovery_codes` | Int | One-time MFA codes | `userId`, `codeHash`, `usedAt`; unique `(userId, codeHash)` | FR-010..FR-012 |
| ENT-DataDeletionRequest | `data_deletion_requests` | Int | Pending erasure | `userId @unique`, `requestedAt`, `purgeAfter` (indexed) | FR-132, FR-133 |
| ENT-AuditLogEntry | `audit_log_entries` | REST (read) | Security audit trail | `clubId?`, `actorId?`, `actorLabel`, `action`, `targetId?`, `targetLabel`, `metadata Json`, `createdAt`; index `(clubId, createdAt)` | FR-036, FR-039 |
| ENT-PushSubscription | `push_subscriptions` | REST | Web Push endpoint per device | `userId`, `endpoint @unique`, `p256dh`, `auth` | FR-096 |
| ENT-ScheduledJobState | `scheduled_job_states` | Int | Job lease and status | PK `name`, `lockedBy`, `lockedUntil`, `runningSince`, `lastStartedAt`, `lastFinishedAt`, `lastStatus`, `lastSummary Json`, `lastError` (≤500 chars), `consecutiveFailures` | FR-150, FR-023 |

### Domain (synchronised)

| Entity | Table | Store | Purpose | Key attributes (besides id, clubId, timestamps, deletedAt) | Used by |
|---|---|---|---|---|---|
| ENT-Group | `groups` | `groups` | Training group | `name`, `description`, `trainerIds String[]` (≤50 user IDs) | FR-041 |
| ENT-Athlete | `athletes` | `athletes` | Athlete master data | `firstName`, `lastName`, `birthdate?`, `gender` (w/m/d), `groupId?`, `joinDate?`, `active`, `notes`, `nationalID?`, `nationalIDType?`, `accountMode` (managed/invitable) | FR-040, FR-038 |
| ENT-Competition | `competitions` | `competitions` | Competition | `name`, `date`, `location`, `course` (LCM/SCM), `notes`, `entryDeadline?`, `selectionDeadline?`, `disciplines Json`, `refereesRequired?` (0–99), `manualRequirements Json` | FR-070..FR-076, FR-081 |
| ENT-StartlistEntry | `startlist_entries` | `entries` | Entry in start list | `competitionId`, `athleteId`, `event`, `eventNumber`, `heat?`, `lane?`, `seedTime?` | FR-072 |
| ENT-Result | `results` | `results` | Time / result | `athleteId`, `event`, `time?`, `date`, `course`, `competitionId?`, `place?`, `isPB`, `laps Json?` (≤500), `splits Json?` (≤200), `status` (OK/DS/NA/AB/AU/ZU), `statusNote?` | FR-077, FR-080, FR-085 |
| ENT-Exercise | `exercises` | `exercises` | Exercise catalogue item | `name`, `category`, `stroke?`, `description`, `defaultDistance?`, `defaultDurationSec?`, `tags[]`, `equipment[]` | FR-055 |
| ENT-Template | `templates` | `templates` | Session template | `name`, `description`, `tags[]`, `poolLength?`, `sets Json` (SetEntry[] ≤200) | FR-053 |
| ENT-SectionTemplate | `section_templates` | `sectionTemplates` | Reusable section | `name`, `description`, `tags[]`, `entries Json` (ExerciseEntry[] ≤200) | FR-054 |
| ENT-Plan | `plans` | `plans` | Weekly plan | `name`, `weekStart`, `groupId?`, `status` (aktiv/archiv), `days Json` (PlanDay[] ≤60) | FR-050..FR-052 |
| ENT-PlanCycle | `plan_cycles` | `planCycles` | Multi-week cycle | `name`, `description`, `weeks Json` (CycleWeek[] ≤52) | FR-056 |
| ENT-TrainingSession | `sessions` | `sessions` | Recorded session | `date`, `groupId?`, `planId?`, `trainerNote`, `attendance Json` (≤500; record: `athleteId`, `present`, `rpe`, `note`; decided 2026-12-14: `absenceReason` excused/unexcused/unspecified or null — Zod only, no Prisma migration since JSON), `coachIds String[]`, `actualDistance?` | FR-065..FR-067 |
| ENT-ActionItem | `action_items` | `actionItems` | Development goal | `athleteId`, `title`, `description`, `category`, `status` (offen/progress/done), `assignedTrainerId?`, `createdDate`, `dueDate?` | FR-068 |
| ENT-Announcement | `announcements` | `announcements` | Club/group message | `groupId?`, `authorId?`, `title`, `body` | FR-095 |
| ENT-CalendarEntry | `calendar_entries` | `calendarEntries` | Season planning entry | `kind` (publicHoliday, schoolHoliday, poolClosure, trainingCamp, trainingSlot), `title`, `startDate`, `endDate`, `groupId?`, `weekdays Int[]`, `startTime?`, `endTime?` (HH:MM), `pauseDuring String[]`, `poolLength?`, `location`, `note` | FR-091 |
| ENT-RequiredTimeSet | `required_time_sets` | `requiredTimeSets` | Reusable required-time table | `name`, `description`, `rules Json` (≤500), `qualifyingWindow Json` | FR-075 |
| ENT-Comment | `comments` | `comments` | Comment on a target | `targetStore` (plans, exercises, templates, sectionTemplates, results), `targetId`, `entryId?`, `authorId?`, `authorName`, `text` (1–5000), `editedAt?` | FR-061 |

### Club features (REST)

| Entity | Table | Purpose | Key attributes | Used by |
|---|---|---|---|---|
| ENT-ParentLink | `parent_links` | Parent ↔ child | `userId`, `athleteId`; unique pair; cascade on either side | FR-098, FR-099 |
| ENT-UserQualification | `user_qualifications` | Member qualification | `userId`, `type`, `note`, `acquiredOn`, `expiresOn?`, `renewalCourseOrganizedOn?`, `deletedAt` | FR-105..FR-107 |
| ENT-ClubQualificationReminderSetting | `club_qualification_reminder_settings` | Thresholds per type | `clubId`, `type`, `thresholdsDays Int[]`; unique `(clubId, type)` | FR-108 |
| ENT-QualificationReminderLog | `qualification_reminder_logs` | Sent reminders | `qualificationId`, `thresholdDays`; unique pair | FR-109 |
| ENT-RefereeAssignment | `referee_assignments` | Referee duty | `userId`, `clubId`, `competitionName`, `competitionPlace`, `competitionId?` (SetNull), `date`, `function`, `note`, `createdByAdminId?`, `status` (requested/confirmed/declined), `responseNote`, `respondedAt?`, `deletedAt` | FR-110..FR-112 |
| ENT-SessionReminderLog | `session_reminder_logs` | Sent session reminder | `sessionId @unique` (cascade) | FR-097 |

### Sync bookkeeping (internal)

| Entity | Table | Purpose | Key attributes | Retention |
|---|---|---|---|---|
| ENT-SyncedEvent | `synced_events` | Idempotency ledger of applied event IDs | PK = event `id`, `clubId`, `store`, `action`, `appliedAt` | 90 d (`SYNC_EVENT_RETENTION_DAYS`) |
| ENT-SyncTombstone | `sync_tombstones` | Deletion marker for hard-deleted rows (no PII, no FK) | `clubId`, `store`, `entityId`, `deletedAt`; unique `(clubId, store, entityId)` | 180 d (`SYNC_TOMBSTONE_RETENTION_DAYS`) |

## 8.3 Entity relationships

```mermaid
erDiagram
  Club ||--o{ User : has
  Club ||--o{ Invitation : has
  Club ||--o{ Group : has
  Club ||--o{ Athlete : has
  Club ||--o{ Competition : has
  Club ||--o{ Plan : has
  Club ||--o{ TrainingSession : has
  Club ||--o{ AuditLogEntry : logs
  User |o--o| Athlete : "linked profile (athleteId)"
  User ||--o{ RefreshToken : sessions
  User ||--o{ MfaRecoveryCode : has
  User ||--o| DataDeletionRequest : requests
  User ||--o{ UserQualification : holds
  User ||--o{ RefereeAssignment : serves
  User ||--o{ PushSubscription : devices
  User ||--o{ ParentLink : "parent of"
  Athlete ||--o{ ParentLink : "child of"
  Group ||--o{ Athlete : contains
  Group ||--o{ Plan : "planned for"
  Group ||--o{ TrainingSession : "held for"
  Group ||--o{ Announcement : targets
  Group ||--o{ CalendarEntry : scopes
  Plan ||--o{ TrainingSession : "linked to"
  Competition ||--o{ StartlistEntry : lists
  Competition ||--o{ Result : produces
  Competition ||--o{ RefereeAssignment : staffs
  Athlete ||--o{ StartlistEntry : enters
  Athlete ||--o{ Result : swims
  Athlete ||--o{ ActionItem : "has goals"
  User ||--o{ ActionItem : "assigned trainer"
  UserQualification ||--o{ QualificationReminderLog : reminded
  TrainingSession ||--o| SessionReminderLog : reminded
```

**Reference checks on push** (`sync.foreignKeys.ts`; referenced row/user must
exist, be active and belong to the requester's club, else `foreign_entity`):

| Store | Checked references |
|---|---|
| athletes | `groupId → groups` |
| groups | `trainerIds[] → users` |
| results, entries | `athleteId → athletes`, `competitionId → competitions` |
| actionItems | `athleteId → athletes`, `assignedTrainerId → users` |
| templates, sectionTemplates | nested `exerciseId → exercises` |
| plans | `groupId → groups`, nested `exerciseId → exercises` |
| sessions | `groupId → groups`, `planId → plans`, `coachIds[] → users` |
| announcements, calendarEntries | `groupId → groups` |
| comments | polymorphic `targetStore/targetId` |

**Not checked** (soft references without validation): `TrainingSession.attendance[].athleteId`,
`PlanCycle.weeks[].days[].templateId`, `Competition.manualRequirements.sourceSetId`
(finding Q-m07). `Announcement.authorId` / `Comment.authorId` are checked
against the requester's identity instead (Ch. 11.4).

## 8.4 JSON sub-structures (wire = storage)

```text
SetEntry      = PlainSet | RepeatBlock | Section
PlainSet      { kind:"set", id, description, distance|null, durationSec|null, reps≥1,
                intensity, restSec≥0, exerciseId?|null, equipment?[] }
RepeatBlock   { kind:"block", id, label, repeatCount≥1, sets: PlainSet[≤50] }
Section       { kind:"section", id, heading, entries: (PlainSet|RepeatBlock)[≤200] }
PlanDay       { date, poolLength: "LCM"|"SCM"|null, sets: SetEntry[≤200] }
CycleWeek     { weekOffset 0..51, label, days: [{ dayOfWeek 0(Mon)..6, templateId }] ≤7 }
Attendance    { athleteId, present, rpe 1..10|null, note ≤2000 }
Discipline    { number, round, session?, distanceM, stroke, style, relaySize, gender,
                event|null, requiredTimes?: [{classType, min, max, gender, time}],
                qualifyingWindow?: { from, to, course } }
ManualReqs    { rules: RequiredTimeRule[≤500], qualifyingWindow { from, to, course LCM|SCM|any },
                sourceSetId|null, sourceSetName }
RequiredTimeRule { event, gender ""|"M"|"W", classType ""|"JG"|"AL", min, max (≤4 digits), time 0<t≤36000 s }
ResultSplit   { distanceM, time, legIndex? }
```

Times are stored in **seconds as float**. Course `LCM` = 50 m, `SCM` = 25 m.

## 8.5 Client-side storage

| Store (IndexedDB `lane1-db`, version 9) | Content |
|---|---|
| 16 domain stores (as above) | Club-scoped cache; `clubId` added on `put()` |
| `syncQueue` | Outbox events `{id, store, entityId, action, payload, createdAt, status (pending/…), attempts, lastError, lastErrorCode, syncedAt}`; `clientUpdatedAt` on the wire is taken from the event |
| `meta` | `syncCursor`, `enabledModules`, `localStoreOwner`, settings |
| `users`, `clubs`, `invitations` | Legacy local stores (no longer seeded; real data comes from REST) |

`localStorage`: `lane1-refresh-token`, `lane1-api-base-url` (dev override),
UI preferences. Access token is in memory only.

## 8.6 Deletion behaviour and retention per entity

| Entity | User-initiated delete | Erasure purge (account) | Automatic retention |
|---|---|---|---|
| Domain synced entities | Soft delete via sync (`delete` event) | Results, entries, action items and the athlete of the purged user hard-deleted (tombstones created); attendance entries removed from sessions | Today kept indefinitely. Decided: hard-deleted 180 days after `deletedAt`, with a tombstone created at purge time (OQ-014 → IU-118) |
| Comment | Soft delete | Anonymised (`authorId=null`, `authorName="__deleted_account__"`) | — |
| User | `DELETE /api/me` → soft delete | Hard delete after `purgeAfter` (cascade: tokens, recovery codes, qualifications, assignments, push subscriptions, parent links, deletion request) | 30 d grace |
| Invitation | Revoke (`revokedAt`) | E-mail anonymised (`geloeschtes-konto@geloescht.invalid`) | Today kept. Decided: deleted 180 days after expiry, use or revocation (IU-118) |
| AuditLogEntry | — | Actor/target labels and e-mail metadata pseudonymised (`__deleted_account__#…`) | Deleted after 365 d |
| SyncedEvent | — | — | 90 d |
| SyncTombstone | — | Created | 180 d |
| RefreshToken, PasswordResetToken | Revoked/used | Deleted (cascade) | Today kept. Decided: deleted 180 days after expiry, use or revocation (IU-118) |
| ActionItem.assignedTrainer, Invitation.invitedBy, RefereeAssignment.createdByAdmin, Announcement.author | — | `SetNull` | — |
| Group.trainerIds, Session.coachIds | — | **Not cleaned** (dangling IDs) | IU-105 |

## 8.7 Migration strategy

- Schema evolves only through committed Prisma migrations
  (`npm run prisma:migrate -- --name <desc>` locally; `npx prisma migrate deploy`
  in CI and every deployment).
- A one-shot `migrate` container (Compose) or explicit step (VPS guides) runs
  migrations with a DDL-capable role (`lane1_migrator`); the API runs as
  `lane1_app` (DML only).
- Data migrations that enable packages for existing clubs are part of the
  migration history (e.g. `enable_kampfrichter_for_existing_clubs`,
  `enable_qualifications_for_existing_clubs`).
- IndexedDB schema version is bumped in `db.js` (`DB_VERSION`); new stores are
  created in `onupgradeneeded`.
- Rollback: no down-migrations; recovery via backup restore
  (`[OPEN]` OQ-002 for RPO/RTO).

## 8.8 Sample data

`apps/api/prisma/seed.ts` and `apps/web/js/seed.js` / `demoSeed.js` create
*illustrative* demo data (one club, six athletes, users of every role, catalogue,
templates, plan, sessions, action items, competitions). The API seed refuses to
run in production and requires `SEED_CONFIRM=yes-demo-data`.
