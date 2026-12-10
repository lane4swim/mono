# 3. Functional Requirements

All requirements below are `[CONFIRMED]` (implemented at baseline 7b257a0, CSV export at bec4d2f)
unless tagged otherwise. "The system" means backend and frontend together;
where only one side enforces a rule, it is stated. Server-side enforcement is
authoritative: every rule that restricts data access is enforced by the API,
the UI only mirrors it (BR-001).

Format per requirement: statement · priority (MoSCoW) · actors · acceptance
criteria (AC) · main source. Business rules (BR-…) are defined in Ch. 11.4.

## 3.0 Functional modules

| Module | Section | Package key (FR-142) | Main code |
|---|---|---|---|
| M01 Access and account | 3.1 | core | `apps/api/src/modules/auth`, `mfa`; `apps/web/js/modules/authScreens.js`, `profile.js`, `mfa.js` |
| M02 Platform operation | 3.2 | core | `modules/invitations` (clubs), `modules/jobs`, `apps/web/admin` |
| M03 Club administration | 3.3 | core | `modules/invitations`, `auth`, `clubLegalInfo`, `auditLog`; `userManagement.js`, `clubForm.js`, `auditLog.js` |
| M04 Athletes and groups | 3.4 | `athletes` | `athletes.js`, sync stores `athletes`, `groups` |
| M05 Training planning | 3.5 | `plans`, `templates`, `sectionTemplates`, `catalog` | `plans.js`, `setEditor.js`, `templates.js`, `sectionTemplates.js`, `catalog.js`, `planCycles.js`, `planLive.js`, `planPdfExport.js`, `planTransfer.js`, `libraryTransfer.js`, `comments.js` |
| M06 Sessions and action items | 3.6 | `sessions`, `actionitems` | `sessions.js`, `actionItems.js`, `csvExports.js` |
| M07 Competitions | 3.7 | `competitions`, `times` | `competitions.js`, `competition*.js`, `requiredTime*.js`, `stopwatch.js`, `resultsImport/*` |
| M08 Performance and statistics | 3.8 | `times`, `stats`, `sessions` | `times.js`, `stats.js`, `attendanceStats.js`, `trainingLoad.js`, `attendanceOverview.js`, `dashboard.js`, `csvExports.js` |
| M09 Calendar | 3.9 | core | `calendar.js`, `calendarEvents.js`, `calendarEntries.js` |
| M10 Communication and parents | 3.10 | `announcements`; parents core | `announcements.js`, `push.js`, `parentView.js`, `modules/push`, `modules/parents` |
| M11 Qualifications | 3.11 | `qualifications` | `modules/qualifications`, `qualifications.js` |
| M12 Referees | 3.12 | `kampfrichter` | `modules/referees`, `kampfrichter.js`, `competitionReferees.js` |
| M13 Offline operation and sync | 3.13 | core | `db.js`, `syncClient.js`, `syncQueue.js`, `sw.js`, `modules/sync`, `packages/sync-protocol` |
| M14 Privacy (GDPR) | 3.14 | core | `auth.service.ts` (export/delete), `jobs/*`, `profile.js`, `info.js` |
| M15 Cross-cutting UI | 3.15 | core | `i18n.js`, `views.js`, `viewPicker.js`, `router.js`, `demoMode.js`, `help/`, `csv.js` |
| M16 Background jobs | 3.16 | core | `apps/api/src/jobs` |

---

## 3.1 M01 — Access and account

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-001 | The system shall not offer open self-registration; an account shall only be created by redeeming a valid invitation token. | Must | anonymous | AC1 `POST /auth/register` without a valid, unexpired, unused, unrevoked token → 410 `invalid_invitation`. AC2 No other endpoint creates `User` rows (except operator CLI FR-016 and dev seed). | `auth.service.ts` `acceptInvitation` |
| FR-002 | A person opening an invitation link shall see the invited e-mail, role and club before accepting, and accept by entering name, password and GDPR consent. | Must | anonymous | AC1 `POST /api/invitations/preview` returns e-mail/role/club for a valid token, 410 otherwise. AC2 Registration without consent is rejected (schema). AC3 Consent timestamp and version (`2026-07-15`) are stored (FR-130). AC4 An athlete invitation links the new account to the invited athlete profile. AC5 Response contains access and refresh token (user is logged in). | `invitations.route.ts`, `authScreens.js` |
| FR-003 | Users shall log in with e-mail (case-insensitive, trimmed) and password. | Must | all | AC1 Correct credentials → 200 with access + refresh token, or an MFA challenge (FR-011) / forced MFA setup (FR-013). AC2 Wrong credentials, unknown e-mail, deleted account → identical 401 `invalid_credentials`. AC3 Failed attempts are audit-logged (`auth.loginFailed`). AC4 Rate limits per Ch. 9.4. | `auth.route.ts` |
| FR-004 | Sessions shall stay alive via rotating refresh tokens; reuse of an already rotated refresh token shall revoke all sessions of that account. | Must | all | AC1 `POST /auth/refresh` returns a new pair and invalidates the old refresh token. AC2 Presenting a revoked token → 401 and all refresh tokens of the user revoked, audit `auth.refreshTokenReuse`. AC3 Access token lifetime default 900 s, refresh 30 days (configurable). AC4 Client refreshes proactively 10 s before expiry and retries once on 401. | `tokens.ts`, `apiClient.js` |
| FR-005 | Users shall log out, invalidating the refresh token, and the client shall wipe its local cache. | Must | all | AC1 `POST /auth/logout` → 204, token revoked. AC2 Local IndexedDB stores and tokens are cleared even if the request fails (`finally`). AC3 Before logging out, the client tries to sync pending changes; if changes remain, a dialog states their number and that they will be lost, and logout continues only after "Log out anyway". | `state.js`, test `h1.replay.test.js` |
| FR-006 | Users shall reset a forgotten password via an e-mailed single-use link valid 60 minutes; if MFA is enabled, a TOTP or recovery code is also required. | Must | anonymous | AC1 `POST /auth/forgot-password` always returns the same neutral message (no account enumeration). AC2 Token stored only as hash; expires after 60 min; single use. AC3 With MFA enabled, reset without valid code → 400 `mfa_code_required`/`invalid_mfa_code`. AC4 Successful reset revokes all sessions and sends a security notice. | `auth.service.ts` |
| FR-007 | Users shall change their password by confirming the current one. | Must | all | AC1 Wrong current password → 401 `invalid_current_password`. AC2 New password must satisfy BR-010. AC3 Security notice e-mail sent; audit `user.passwordChanged`. AC4 All sessions are revoked; the current device receives a fresh token pair. | `auth.route.ts` |
| FR-008 | Users shall change their e-mail address by confirming the current password. | Should | all | AC1 Duplicate e-mail → 409 `email_taken`. AC2 Security notice to old address; audit `user.emailChanged`. AC3 All sessions are revoked; the current device receives a fresh token pair. | `auth.route.ts` |
| FR-009 | Users shall edit their display name and preferred locale (`de-DE`, `en-US`); the locale shall be stored per account and applied at login. | Must | all | AC1 `PATCH /api/me` updates name/locale. AC2 UI switches language immediately. | `auth.route.ts`, `i18n.js` |
| FR-010 | Users shall enrol TOTP two-factor authentication: start setup (secret + otpauth URI/QR), confirm with a code and current password, and receive 10 one-time recovery codes. | Must | all | AC1 Secret encrypted at rest (AES-256-GCM, `TOTP_ENCRYPTION_KEY`). AC2 Confirm with wrong code → 400 `invalid_mfa_code`. AC3 Recovery codes shown once, stored hashed. AC4 Audit `mfa.enabled`, security notice sent. | `mfa.service.ts`, `mfa.js` |
| FR-011 | When MFA is enabled, login shall require a second step with a TOTP code (±1 time step, no replay of a used step) or an unused recovery code. | Must | all | AC1 Password step returns a short-lived MFA token (5 min). AC2 Max 5 wrong codes per challenge. AC3 Account-wide lockout after 10 failures within 15 min: 423 `mfa_locked`, lock 15 min doubling per repeated lockout up to 24 h (BR-012). AC4 Used recovery code cannot be reused; audit `auth.recoveryCodeUsed`. | `mfaLockout.ts`, `mfaChallenges.ts` |
| FR-012 | Users with MFA shall regenerate recovery codes and disable MFA, each confirmed by current password and a valid code. | Should | all | AC1 Regeneration invalidates all previous codes (audit `mfa.recoveryCodesRegenerated`). AC2 Disabling when MFA is mandatory for the account → 409 `mfa_required`. | `mfa.route.ts` |
| FR-013 | MFA shall be mandatory for superadmins (server setting `MFA_ENFORCE`, default on) and for admins of clubs that enable the policy (FR-037). A user who must use MFA but has none shall be forced into setup after the password step. | Must | superadmin, admin | AC1 Password step returns 401 `mfa_setup_required` with a 15-min setup token. AC2 `/auth/mfa-setup` and `/auth/mfa-setup/confirm` complete enrolment and issue a session. AC3 Server refuses to start with `MFA_ENFORCE=true` and no `TOTP_ENCRYPTION_KEY`. | `mfa.service.ts`, `env.ts` |
| FR-014 | Admins shall reset the MFA of members of their club and superadmins that of any non-superadmin account, confirmed by their own password (and own code if they have MFA). | Must | admin, superadmin | AC1 Target's MFA removed, sessions revoked, security notice sent, audit `mfa.reset`. AC2 Admin targeting another club → 403. AC3 Superadmin MFA can only be reset by the operator CLI `npm run reset-mfa`. | `mfa.service.ts`, `operatorReset.ts` |
| FR-015 | The operator shall bootstrap the first superadmin via CLI, with the password from `SUPERADMIN_PASSWORD` or a no-echo prompt, never from a command-line argument. | Must | operator | AC1 Aborts if a superadmin exists unless `--force`. | `apps/api/scripts` |
| FR-016 | The system shall e-mail security notices for password, e-mail, MFA changes and resets (best effort; failures are logged, never block the action). | Should | all | AC1 Snapshot-tested mail templates; de/en salutation. | `mail/securityNotice.ts` |
| FR-017 | Passwords shall be hashed with argon2id in a bounded worker pool; when the pool queue is full the server shall answer 503 `server_busy` with `Retry-After: 5`. | Must | system | AC1 Pool size min(cores−1, 4), queue 32. | `passwordHasherPool.ts` |

## 3.2 M02 — Platform operation (superadmin)

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-020 | A superadmin shall create a club and, in the same operation, an invitation for its first admin, sent by e-mail (link also returned for copying). | Must | superadmin | AC1 `POST /api/clubs` → 201 with club and invitation link. AC2 Admin invitation valid 14 days. AC3 Audit `club.created`, `invitation.created`. | `invitations.service.ts` |
| FR-021 | A superadmin shall list all clubs with counts of active admins, trainers and athletes. | Must | superadmin | AC1 Deleted accounts not counted. | `GET /api/clubs` |
| FR-022 | A superadmin shall set the enabled module packages of a club (FR-142). | Must | superadmin | AC1 `PATCH /api/clubs/:id` with valid `ModuleKey`s only. AC2 Effective on API within ≤45 s (resolver cache TTL). AC3 Audit `club.modulesChanged`. AC4 Clients drop local data of disabled modules (`state.moduleDeprovisioning`). | `clubModules.ts`, `state.js` |
| FR-023 | A superadmin shall see the status of each background job: last run, outcome counters, error, consecutive failures, next due time. | Should | superadmin | AC1 `GET /api/admin/jobs`. AC2 Shown in `/admin` and in user management tab "Background jobs". | `jobs.service.ts` |
| FR-024 | The superadmin console `/admin` shall be online-only, never served from the Service Worker cache, and shall reject logins of non-superadmin accounts. | Must | superadmin | AC1 SW bypasses `/admin/*` completely. AC2 Non-superadmin login → immediate logout + error message. | `sw.js`, `admin/admin.js` |
| FR-025 | A superadmin shall issue admin invitations for existing clubs and manage invitations and members of any club. | Must | superadmin | AC1 Admin invitation without `clubId` → 403. | `invitations.service.ts` |

## 3.3 M03 — Club administration

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-030 | Admins shall invite trainers, athletes, referees and parents to their own club; a `clubId` in the request is ignored for admins. | Must | admin, superadmin | AC1 Member invitation valid 7 days, single use, token stored hashed. AC2 Athlete invitation must reference an athlete profile of the same club whose `accountMode` is `invitable`, not already linked and without pending invitation (409 `athlete_managed_only` / `athlete_already_linked` / `athlete_invitation_pending`; 400 `athlete_club_mismatch`). AC3 E-mail sent; link also shown for copying. | `invitations.service.ts` |
| FR-031 | Admins shall list invitations with status (pending, accepted, expired, revoked), revoke them and "renew" them (revoke + reissue with identical data). | Must | admin, superadmin | AC1 Token hash never returned. AC2 Audit `invitation.revoked`. | `userManagement.js` |
| FR-032 | Admins shall list active members of their club sorted by role hierarchy then name; superadmins must specify `clubId`. | Must | admin, superadmin | AC1 Superadmin without `clubId` → 400 `club_id_required`. | `GET /api/users` |
| FR-033 | Admins shall add or remove roles of club members (multi-role). A club shall always keep at least one active admin; `superadmin` cannot be assigned. The member is logged out to pick up new roles. | Must | admin | AC1 Removing the last admin → 409 `last_admin` (serialised per club). AC2 Assigning `superadmin` → 400. AC3 All refresh tokens of target revoked. AC4 Audit `user.rolesChanged`. | `auth.service.ts`, `db/clubAdmins.ts` |
| FR-034 | Admins (own club) and superadmins shall maintain the club's external identifier (e.g. DSV club number + type) used for result import matching. | Should | admin, superadmin | AC1 Audit `club.identityChanged`. | `PATCH /api/clubs/:id/identity` |
| FR-035 | Admins (own club) and superadmins shall maintain per-club legal information (address, representatives, contact, register, VAT ID, privacy contact, supervisory authority, DPO). All club members shall read it on the "Legal & privacy" page; missing fields show a visible placeholder; before login a generic notice is shown. | Must | admin, superadmin; all read | AC1 Other club → 403. AC2 Audit `club.legalInfoChanged`. | `clubLegalInfo`, `info.js` |
| FR-036 | Admins shall read the audit log of their club (paged by `before`, default 50, max 200); superadmins of any club. | Must | admin, superadmin | AC1 Read-only, no UI to edit/delete. AC2 Entries show actor label, action, target, metadata, time. | `auditLog.service.ts` |
| FR-037 | Admins (own club) and superadmins shall switch the club's "MFA required for admins" policy, confirmed by own password (and code). | Should | admin, superadmin | AC1 Audit `club.mfaPolicyChanged`. AC2 Admins without MFA are forced into setup at next login (FR-013). | `mfa.service.ts` |
| FR-038 | For each athlete profile, admins shall choose whether the athlete is only managed by the club (`managed`) or may receive an own account (`invitable`); user management shows the account state (managed, not invited, invited with expiry, active). | Should | admin | AC1 Athlete invitation only for `invitable` profiles. | `athleteAccount.js` |
| FR-039 | The system shall write audit log entries for the security-relevant actions listed in BR-030. | Must | system | AC1 Each listed action produces exactly one entry with actor and club. | `auditLog.service.ts` |

## 3.4 M04 — Athletes and groups (package `athletes`)

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-040 | Admins shall create, edit and delete athlete profiles: first/last name, birthdate, gender (w/m/d), group, join date, active flag, notes, optional national ID and ID type. | Must | admin (write), trainer (read) | AC1 Server rejects athlete writes from non-admins (`write_not_permitted`). AC2 Delete is a soft delete propagated by sync. | `athletes.js`, `sync.permissions.ts` |
| FR-041 | Trainers and admins shall manage training groups with name, description and multiple responsible trainers (`trainerIds`, ≤50, must be club members). | Must | trainer, admin | AC1 Foreign/unknown user IDs in `trainerIds` rejected (`foreign_entity`). AC2 Group assignment drives "my appointments" in calendar (FR-092). | `sync.foreignKeys.ts` |
| FR-042 | The athlete detail page shall show attendance, personal bests, action items and required-time status for upcoming competitions and all required-time sets. | Should | trainer, admin | — | `athletes.js`, `athleteRequiredTimes.js` |
| FR-043 | Athlete-role users shall receive other athletes' records reduced to `id, clubId, firstName, lastName, groupId, active, createdAt, updatedAt`; their own linked record in full except `notes`. | Must | athlete | AC1 `birthdate`, `gender`, `joinDate`, `notes`, `nationalID` of others never delivered by pull. | `sync.athleteScope.ts` |

## 3.5 M05 — Training planning

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-050 | Trainers shall create, edit, duplicate, archive and delete weekly training plans for a group, with any number of training days (≤60), each with optional pool length (25 m `SCM` / 50 m `LCM`). | Must | trainer (write); admin, athlete (read) | AC1 Only `trainer` may push `plans` (BR-003). AC2 Status `aktiv`/`archiv`. AC3 Athletes see plans of their group read-only. | `plans.js` |
| FR-051 | Each training day / template shall contain an ordered list of entries: plain sets (description, distance, optional duration, reps, intensity, rest, optional exercise link, equipment), repeat blocks (label, repeat count, ≤50 sets) and sections (heading, ≤200 entries). | Must | trainer | AC1 Structure validated by `SetEntrySchema` (≤200 entries). AC2 Intensities: regeneration, easy (GA2), base (GA1), threshold, race pace, sprint/max. | `setEditor.js`, `entities.ts` |
| FR-052 | The system shall compute total planned distance and total planned time per day/plan from the entry structure. | Must | trainer, athlete | AC1 Blocks multiply contained sets by repeat count. | `setEntries.ts`, `trainingLoad.js` |
| FR-053 | Trainers shall manage reusable session templates (name, description, tags, optional pool length, entries), view as cards or list, duplicate them, and fill plan days from templates. | Must | trainer; athlete read | — | `templates.js` |
| FR-054 | Trainers shall manage section templates (reusable sections like "warm-up") and insert them into plans and templates. | Should | trainer | — | `sectionTemplates.js` |
| FR-055 | Trainers shall maintain a searchable exercise catalogue: name, category (technique, endurance, sprint, strength, kick, breathing, start & turn, coordination, regeneration), stroke, default distance and duration, tags, equipment; and view/edit exercises from within the plan editor. | Must | trainer; athlete read | — | `catalog.js` |
| FR-056 | Trainers shall define plan cycles (≤52 weeks, each with up to 7 day→template assignments), duplicate/remove weeks, and apply a cycle to a start date and target group, generating weekly plans. | Should | trainer | AC1 One plan per cycle week is created; days map Monday=0…Sunday=6. | `planCycles.js` |
| FR-057 | Trainers shall run a "training mode" that walks through a plan day by day, lets sets be ticked off and keeps the screen awake. Navigation is hidden in this mode. | Should | trainer | AC1 Uses Screen Wake Lock API when available; re-acquired on visibility change. | `planLive.js`, `wakeLock.js` |
| FR-058 | Users shall print or save as PDF a whole plan or a single day via a print-optimised view, also offline. | Should | trainer, athlete | — | `planPdfExport.js` |
| FR-059 | Trainers shall export a single plan as JSON and import it; the export contains no comments and no club data; missing exercises are created in the catalogue on import. | Could | trainer | AC1 Import validation rejects malformed files with a message. | `planTransfer.js`, `importValidation.js` |
| FR-060 | Trainers shall export/import templates, section templates and exercises as one JSON package without personal data. | Could | trainer | — | `libraryTransfer.js` |
| FR-061 | Team members shall comment on a whole plan, a single set/entry of a plan/template/section template, an exercise or a result. Authors may edit (marked "edited") and delete own comments; trainers may delete any comment; admins do not moderate. A comment is only visible to users who may read its target. | Should | trainer, athlete, admin | AC1 Create only in own name (`authorId` = requester). AC2 `authorId`, `targetStore`, `targetId`, `entryId` immutable. AC3 `entryId` only for plans/templates/sectionTemplates. AC4 Deleted comment cannot be edited. AC5 Violations → `comment_not_permitted`. | `sync.comments.ts`, `comments.js` |

## 3.6 M06 — Sessions and action items

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-065 | Trainers shall record a training session: date, group, linked plan, trainer note, coaches present, and per athlete attendance (present / absent with reason), RPE 1–10 and note. | Must | trainer (write); admin (read) | AC1 Only `trainer` may push `sessions`. AC2 ≤500 attendance records. | `sessions.js` |
| FR-066 | A session's distance shall be derived from the linked plan day or entered manually (`actualDistance`). | Should | trainer | — | `sessions.planLink` |
| FR-067 | Athletes shall see only sessions in which they appear, reduced to their own attendance record and with the trainer note removed. | Must | athlete | AC1 Enforced in pull (`sync.athleteScope.ts`). | |
| FR-068 | Trainers and admins shall record action items ("Handlungsfelder") per athlete: title, description, category (technique, fitness, mental/competition, behaviour/attitude, health/load, other), status (open, in progress, done), due date, assigned trainer. Athletes see only their own. | Must | trainer, admin; athlete read own | AC1 Athlete pull filtered to `athleteId` = own. AC2 Athletes cannot push action items. | `actionItems.js` |
| FR-069 | Trainers shall export the attendance of the sessions shown for the selected teams as a CSV file: one row per athlete and session with date, group, last name, first name, present (yes/no) and RPE (only for present athletes). Trainer and athlete notes are never exported. Format per FR-146. | Should | trainer | AC1 Button "Export CSV" shown only when sessions exist; export uses the same team filter as the list. AC2 Rows sorted by date, then last and first name. AC3 Athlete-scoped users have no export (they see `renderAthleteView`). | `sessions.js`, `csvExports.js` (`attendanceTable`, `includeRpe: true`) |

## 3.7 M07 — Competitions (packages `competitions`, `times`)

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-070 | Trainers and admins shall manage competitions: name, date, location, course (LCM/SCM), notes, external entry deadline and internal selection deadline; listed as upcoming and past. The selection deadline is suggested as one week before entry deadline, otherwise three weeks before the competition. | Must | trainer, admin | — | `competitions.js`, `competitionDeadlines.js` |
| FR-071 | Trainers shall create a whole competition from a DSV7/DSV8 file, or load the competition definition (disciplines with numbers, rounds, sessions, distance, stroke, gender, required times and qualifying windows) into an existing competition. | Should | trainer, admin | AC1 Parser rejects malformed files with an error list. | `dsv7DefinitionParser.js`, `competitionDisciplines.js` |
| FR-072 | Trainers shall maintain the start list: athlete, event number, discipline (selectable from the definition, filtered by gender), heat, lane, seed time. | Must | trainer, admin | — | `competitions.js` |
| FR-073 | The start list shall show per entry whether the applicable required time was met in competition (green), only in training (yellow) or not yet (red). | Should | trainer, admin | AC1 Evaluation per BR-020. | `requiredTimes.js` |
| FR-074 | Trainers shall enter required times manually per competition: rules per discipline, gender, age (age in competition year or birth year range), qualifying window and course; paste from a copied table; warn about overlapping rules. Manual rules replace imported ones for their discipline. | Should | trainer, admin | AC1 Validation per `RequiredTimeRuleSchema` (≤500 rules). | `requiredTimesEditor.js`, `requiredTimeRules.js` |
| FR-075 | Trainers shall maintain reusable required-time sets ("Normtabellen") and copy one into a competition. | Should | trainer, admin | AC1 Copy records `sourceSetId`/`sourceSetName`. | `requiredTimeSets.js` |
| FR-076 | The system shall suggest entries per discipline: athletes who meet the required time (competition or training) or miss it by at most 3 %; "Enter" adds the athlete with their PB as seed time. | Could | trainer, admin | — | `requiredTimeSuggestions.js` |
| FR-077 | Users shall record results with time, place, status (OK, DS, NA, AB, AU, ZU) with note, laps and splits; the system shall detect personal bests automatically. Results are never silently overwritten on sync conflict (BR-005). | Must | trainer, admin; athlete own | AC1 Athletes may create/update/delete only results with their own `athleteId` (`results_own_only`). | `times.js`, `sync.service.ts` |
| FR-078 | A stopwatch with lap times shall be available directly in the start list. | Should | trainer | — | `stopwatch.js` |
| FR-079 | A competition live mode for the pool deck shall start at the first seeded heat, show the next three heats, provide one shared stopwatch per heat plus per-athlete cards for lap and finish times (colour-coded by stroke and sex), quick creation of an action item, and "next heat". The screen stays awake; navigation is hidden. | Should | trainer | — | `competitionLive.js`, `liveLayout.js` |
| FR-080 | Trainers shall import DSV7/DSV8 result files: detect or select the own club (via club identity FR-034), map unknown competitions (assign, create, ignore), preview new/overwritten/skipped results, confirm. Times, places, splits and statuses are imported; comments on results are preserved; athletes are matched via national ID. | Should | trainer, admin | AC1 Nothing is written before confirmation. | `resultsImport/*`, `resultsImportUI.js` |
| FR-081 | Per competition, trainers/admins shall record how many referees the club must provide; the competition shows the staffing state ("2 of 3 confirmed") when the referee module is enabled. | Could | trainer, admin | — | `competitionReferees.js` |

## 3.8 M08 — Performance, statistics, dashboards

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-085 | Users shall record and view times from training and competitions (athlete, event, time, date, course, PB), filter by athlete and event, and see a progression chart per event. Athletes may record only their own results (server-enforced); the times list itself shows **all** club results to athletes as well (the `results` store is not row-scoped on pull; help text says "own times" → Q-m10, OQ-015). | Must | trainer, admin, athlete | — | `times.js`, `charts.js` |
| FR-086 | Trainers and admins shall see statistics: attendance rate per group and trend with an early-warning indicator for athletes whose attendance dropped markedly; load (distance per head per group, volume vs. RPE, RPE trend) for team or individual; performance (times per month, progression per athlete and event). | Should | trainer, admin | AC1 Early-warning threshold defined in `attendanceStats.js` (see OQ-011). | `stats.js` |
| FR-087 | Admins shall see an attendance overview per group and period (4 weeks, 12 weeks, 12 months, all): sessions, average athletes present, attendance per athlete, coaches deployed — without RPE and notes. | Should | admin | AC1 "Export CSV" downloads the sessions of the selected group and period (same selection as the overview, `selectSessions`): one row per athlete and session with date, group, last name, first name, present — **without RPE and notes** (BR-036). Format per FR-146. | `attendanceOverview.js` |
| FR-088 | The dashboard shall show for trainers/admins: active athletes and groups, next competition, open action items, upcoming sessions with planned metres, recent sessions with attendance and average RPE, attendance drop hint, latest announcements; for athletes: personal bests, next training, open goals, upcoming competitions. Admins without trainer role see plans/sessions only as overview, without "create plan". | Must | admin, trainer, athlete | — | `dashboard.js` |
| FR-089 | Users of the times view shall export exactly the currently filtered result list (athlete/event filter) as a CSV file: one row per result with date, last name, first name, event, course, time (m:ss,hh), time in seconds (number, 2 decimals), PB yes/no, context (training/competition), competition name, place and status (DS, NA, AB, AU, ZU translated; time empty for non-valued results). Format per FR-146. | Should | trainer, admin, athlete | AC1 Rows sorted by date, then last and first name. AC2 Results of deleted athletes are labelled "(deleted)". AC3 Competition names are read from the local `competitions` store at export time. | `times.js`, `csvExports.js` (`resultsTable`) |

## 3.9 M09 — Calendar

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-090 | The calendar shall aggregate: planned training days, recorded sessions, competitions with entry and selection deadlines, action item due dates, own qualification expiry and renewal course dates, own referee assignments (with open requests flagged), and calendar entries (FR-091). Views: week, month, quarter, year; types distinguishable by colour and symbol; filterable. | Must | all club roles | AC1 Only data the role may read is shown. | `calendar.js`, `calendarEvents.js` |
| FR-091 | Trainers and admins shall maintain season planning entries: public holidays, school holidays, pool closures (club-wide only), training camps (club or group) and recurring training slots (weekdays, start/end time, validity period, pool length, location, pause during selected holiday/closure kinds). | Should | trainer, admin | AC1 Validation per `CalendarEntrySchema` (end ≥ start, holiday kinds without group, slots need ≥1 weekday). | `calendarEntries.js` |
| FR-092 | Trainers shall switch between "my appointments" (supervised groups, assigned deadlines) and "whole club"; a team filter restricts to groups. | Should | trainer | — | `teamFilter.js` |
| FR-093 | Clicking a training day without a plan shall create a plan for that day (trainers only). | Could | trainer | — | `calendar.js` |

## 3.10 M10 — Communication and parent access

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-095 | Trainers and admins shall publish announcements (title ≤200, body ≤5000) to a group or the whole club; announcements appear in a list and on the dashboard. New announcements are attributed to their author; editing keeps the original author. | Should | trainer, admin; athlete read | AC1 New announcement with foreign `authorId` rejected. | `announcements.js`, `sync.service.ts` |
| FR-096 | Users shall enable/disable Web Push per device in "My profile"; subscriptions are stored per user and endpoint. | Should | all club roles | AC1 Without VAPID keys the server logs instead of sending; no startup failure. AC2 Expired subscriptions (404/410) are deleted. | `push.js`, `modules/push` |
| FR-097 | The system shall send push notifications: (a) new announcement — club-wide: every active club account; group: all club trainers/admins plus athlete accounts of that group — always excluding the author, (b) reminder for recorded sessions dated within the next 20 h, once per session, to all club trainers/admins and the athletes listed in its attendance (WF-09), (c) qualification expiry (with e-mail, FR-109). | Should | system | AC1 Session reminder logged in `SessionReminderLog` to prevent duplicates. | `sync.announcementNotify.ts`, `notifyUpcomingSessions.ts` |
| FR-098 | Admins shall link parent accounts to one or more athlete profiles of the club, list and remove links; links to athletes now adult are flagged "of age", links with missing birthdate flagged "birthdate missing". | Should | admin | AC1 Target must hold role `parent` (400 `user_not_parent`). AC2 Audit `parentLink.added/removed`. | `modules/parents` |
| FR-099 | Parents shall see, per linked child under 18, a read-only overview (group and coach names, upcoming sessions, upcoming competitions with event number/heat/lane/seed time, recent results and PBs, own attendance present/absent) and the child's calendar. RPE, notes, action items and comments are never shown. | Should | parent | AC1 Response built from an allowlist (`parents.allowlist.test.ts`). AC2 Children from their 18th birthday are hidden; children without birthdate stay visible (BR-025). AC3 At most 10 items per list. | `parents.service.ts` |

## 3.11 M11 — Qualifications (package `qualifications`)

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-105 | Admins shall record qualifications per club member: type (trainer C/B/A licence, lifeguard silver/gold, first aid, child protection, referee grades, other), acquired date, optional expiry date, planned renewal course date, note. | Should | admin | AC1 expiry ≥ acquired, else 400 `qualification_invalid_date_range`. AC2 Audit `qualification.created/updated/deleted`. | `qualifications.service.ts` |
| FR-106 | Every member with admin, trainer, athlete or referee role shall see their own qualifications. | Should | own | — | `GET /api/me/qualifications` |
| FR-107 | The system shall derive a status per qualification: valid, expiring soon, expired, unlimited, renewal planned. | Should | system | AC1 "Expiring soon" uses the club's largest reminder threshold for that type (BR-022). | `qualifications.js` |
| FR-108 | Admins shall set reminder thresholds (days before expiry) per qualification type; default 60 and 14 days. | Could | admin | — | `PUT /api/qualification-settings/:type` |
| FR-109 | A daily job shall e-mail the member and the club admins, and push to the member, when a qualification reaches a threshold or expires, each threshold at most once per qualification. No reminders while a renewal course is scheduled for today or later. | Should | system | AC1 Logged in `QualificationReminderLog (qualificationId, thresholdDays)` unique; expiry uses threshold 0. AC2 All due, unlogged thresholds are sent in one run. AC3 A failed e-mail to the member leaves the threshold unlogged (retried next day); a failed admin e-mail is not retried. See WF-08. | `notifyExpiringQualifications.ts` |

## 3.12 M12 — Referees (package `kampfrichter`)

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-110 | Referees shall maintain their own assignments (competition name/place or linked competition, date, function, note) and see their own referee qualification status. Functions: referee ("Kampfrichter"), chief referee, starter, timekeeper, lane judge, competition secretary, other. | Should | referee | — | `kampfrichter.js` |
| FR-111 | Admins shall see all referees with qualification status and assignments, list upcoming assignments of the club and per competition, and create/update/delete assignments on behalf of a member. Admin-created assignments start as requests (`requested`). | Should | admin | AC1 Linked competition must belong to the club (400 `foreign_competition`). AC2 Audit `refereeAssignment.*`. | `referees.service.ts` |
| FR-112 | Referees shall confirm or decline a request with an optional note. Changing key fields of an admin-created assignment resets it to `requested`. | Should | referee | — | `referees.service.ts` (`KEY_FIELDS`) |
| FR-113 | Referees are notified about new requests (push). | Could | system | — | `referees.notify.ts` |

## 3.13 M13 — Offline operation and synchronisation

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-120 | All domain data the user may read shall be cached in IndexedDB (`lane1-db`, demo `lane1-demo-db`), and all domain writes shall work offline. | Must | trainer, admin, athlete | AC1 App shell precached by the Service Worker; app opens offline after first login. | `db.js`, `sw.js` |
| FR-121 | Every local write shall enqueue a sync event (outbox) with a new client UUID, store, entity ID, action, payload and client timestamp; writes received from the server shall not enqueue events. | Must | system | AC1 `putWithoutSync`/`removeWithoutSync` used by pull. | `db.js` |
| FR-122 | The client shall push queued events in batches (≤200 per request; server accepts ≤500) and process per-event results `applied` / `conflict` / `error`; failed events are retried up to 5 times and then shown as failed. | Must | system | AC1 One invalid event never rejects the whole batch. AC2 Idempotent: resending an applied event returns `applied` without writing again. | `syncClient.js`, `sync.service.ts` |
| FR-123 | The client shall pull changes since its persisted cursor in pages of 200, persisting the cursor after each page, and resume after HTTP 429 using `Retry-After`. Records newer than 60 s are held back until settled (BR-007). | Must | system | AC1 No lost or duplicated rows under concurrent writes (load test "pull while pushing"). | `sync.pagination.ts` |
| FR-124 | Conflicts shall be resolved per store: last-write-wins for most stores, document-level last-write-wins for plans/templates/section templates/plan cycles, and never-overwrite for results (a conflicting result is inserted as a new record with a new server ID). | Must | system | AC1 Per `packages/sync-protocol` (BR-005, BR-006). | `conflictResolution.ts` |
| FR-125 | Deletions shall reach devices that were offline longer than the retention period via tombstones (kept 180 days). | Must | system | — | `SyncTombstone` |
| FR-126 | Trainers and admins shall see the sync queue (pending, failed entries, error messages), trigger "sync now" and clean up. | Should | trainer, admin | AC1 In demo mode sync is disabled with a notice. | `syncQueue.js` |
| FR-127 | The app shall sync automatically in the background every 60 s and when the browser goes online, and show connectivity status in the header. | Must | system | — | `app.js` |
| FR-128 | The app shall be installable as a PWA; new versions are fetched in the background and activated on next start; each change to shipped frontend files bumps `CACHE_VERSION` (CI-enforced). | Must | all | — | `sw.js`, `swUpdate.js`, `ci.yml` |
| FR-129 | On logout or when a different user logs in on the same device, the local domain cache shall be wiped so no data of the previous user remains (shared device protection). | Must | system | AC1 `localStoreOwner` meta key compared at login. | `state.js`, `h1.replay.test.js` |

## 3.14 M14 — Privacy (GDPR)

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-130 | Consent to data processing shall be collected at invitation acceptance and stored with time and version; a new consent version requires renewed consent. | Must | all | AC1 Version constant `CURRENT_CONSENT_VERSION`. | `state.js`, `consentVersion.test.js` |
| FR-131 | Users shall export all their data as JSON (Art. 15): profile, linked athlete profile, results, start list entries, action items, attendance records, qualifications, referee assignments. Offline, the locally cached data is exported with a notice. | Must | all | — | `GET /api/me/export`, `profile.js` |
| FR-132 | Users shall delete their account (Art. 17): immediate soft delete of account and linked data, revocation of all sessions, deletion request with `purgeAfter` = now + retention (default 30 days). The local cache is only cleared after a successful server response. | Must | all | AC1 Repeated request → 409 `erasure_already_requested`. AC2 Audit `user.deletionRequested`. Note: the "at least one admin" invariant of FR-033 is **not** checked here — the last admin of a club can delete their account and leave the club without admin (finding Q-M04, OQ-006). **Decided changes (owner, 2026-12-10; not yet implemented):** AC3 The request requires the current password (`{currentPassword}`) and, if the user has MFA enabled, a second factor (`code` or `recoveryCode`, exactly as for disabling MFA, FR-012). Wrong password → 401 `invalid_current_password`; MFA enabled but no code → 400 `mfa_code_required`; wrong code → 400 `invalid_mfa_code`; in every failure case nothing is deleted (Q-M06, OQ-017 → IU-114). AC4 Before sending, the client tries to sync pending changes; if changes remain, the dialog states their number and that they will be lost, and deletion continues only after explicit confirmation — same pattern as FR-005 AC3 (Q-m11, OQ-018 → IU-115). | `auth.service.ts` |
| FR-133 | The daily purge job shall irreversibly delete due accounts: refresh tokens, linked athlete with results/entries/action items, own attendance entries in all sessions of the club, invitations anonymised, comments anonymised to "deleted account", tombstones created, finally the user. | Must | system | AC1 Tombstones created before hard delete. | `purgeExpiredDeletions.ts`, `erasure.repository.ts` |
| FR-134 | Audit log entries shall be pseudonymised for purged accounts and deleted after the retention period (default 365 days); sync ledger rows after 90 days, tombstones after 180 days. | Must | system | — | `auditLogPseudonymization.ts`, `purgeSyncBookkeeping.ts` |
| FR-135 | Plan and library exports shall contain no personal data. | Should | system | — | `planTransfer.js`, `libraryTransfer.js` |

## 3.15 M15 — Cross-cutting UI

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-140 | The UI shall be available in German and English; every text key shall exist in both languages; the document `lang` attribute follows the locale. | Must | all | AC1 `i18n.keysExist.test.js`. | `i18n/*.js` |
| FR-141 | Users shall bundle navigation into task-oriented views (Administration, Training planning, Competition participation, Competition organisation); only views with visible content are offered; the app asks on start (can be disabled with "always start in this view"). Views filter navigation only and never change permissions. | Could | all | — | `views.js`, `viewPicker.js` |
| FR-142 | Modules of packages not booked by the club shall be hidden in navigation and unusable via the API (sync stores and REST routes → 403 `module_not_enabled` / `write_not_permitted`). Core modules (dashboard, calendar, profile, info, user management, audit log, sync queue, parent view) are always available. | Must | system | AC1 Package→store mapping per `MODULE_PACKAGES`; `results` enabled by `times` or `competitions`. | `modules.ts`, `router.js` |
| FR-143 | A demo (`demo.html`) shall run all domain modules without backend, with three switchable fixed accounts (trainer, athlete, admin), isolated IndexedDB and fixed club ID `'0'`; the admin console demo is `admin/admindemo.html`. | Could | demo visitor | AC1 Demo data never mixes with real data (separate DB). | `demoMode.js`, `demoSeed.js` |
| FR-144 | Static in-app help pages shall exist for general use, training, competitions, administration and FAQ. | Could | all | — | `apps/web/help/` |
| FR-145 | `GET /health` shall report `status`, uptime and aggregated job health `ok`/`stale`/`unknown` without authentication and without details. | Must | operator | — | `health.route.ts` |
| FR-146 | CSV exports shall be generated entirely in the client (no server endpoint, works offline) and downloaded as `<prefix>-<YYYY-MM-DD>.csv` (`lane1-results`, `lane1-attendance`), in the UI language: German → `;` separator and decimal comma, otherwise `,` and decimal point; UTF-8 with BOM, CRLF line ends (RFC 4180 quoting), dates as `YYYY-MM-DD`, headers and yes/no values translated. Text cells starting with `=`, `+`, `-`, `@`, tab or CR are prefixed with `'` (BR-035). A toast reports the number of rows. | Should | trainer, admin, athlete | AC1 See TC-046. | `csv.js` |

## 3.16 M16 — Background jobs

| ID | Requirement | Prio | Actors | Acceptance criteria | Source |
|---|---|---|---|---|---|
| FR-150 | The API process shall run background jobs itself: `purge-deleted-data` daily from 02:00 UTC, `notify-expiring-qualifications` daily from 03:00 UTC, `notify-upcoming-sessions` every 6 h. The scheduler checks due jobs every `JOB_SCHEDULER_TICK_SECONDS` (default 300) and catches up missed runs. | Must | system | AC1 A DB lease in `scheduled_job_states` prevents parallel runs across instances; crashed runs release after 1 h. AC2 3 consecutive failures → health "stale". | `jobs/scheduler/*` |
| FR-151 | Operators shall run each job manually via npm scripts under the same lease, and disable the scheduler (`JOB_SCHEDULER_ENABLED=false`) when using cron instead. | Should | operator | — | `jobs/scheduler/cli.ts` |
