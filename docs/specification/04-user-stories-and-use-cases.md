# 4. User Stories and Use Cases

## 4.1 User stories

Format: *As a \<role\>, I want \<capability\>, so that \<benefit\>.* All stories
are `[CONFIRMED]` as implemented. Acceptance criteria are those of the linked
FRs; selected stories carry additional Given/When/Then criteria below the table.

| ID | Role | Story | FRs | Prio |
|---|---|---|---|---|
| US-001 | invited person | I want to accept my invitation with a password and consent, so that I get an account without public sign-up. | FR-001, FR-002, FR-130 | Must |
| US-002 | any user | I want to log in and stay logged in across reloads, so that I can work without re-entering credentials. | FR-003, FR-004 | Must |
| US-003 | any user | I want to reset a forgotten password by e-mail, so that I regain access. | FR-006 | Must |
| US-004 | any user | I want to protect my account with an authenticator app, so that a stolen password is not enough. | FR-010, FR-011, FR-012 | Must |
| US-005 | superadmin | I want MFA to be mandatory for my account, so that platform-wide access is strongly protected. | FR-013 | Must |
| US-006 | any user | I want to change my name, language, e-mail and password, so that my profile is current. | FR-007, FR-008, FR-009 | Must |
| US-007 | superadmin | I want to create a club and invite its first admin in one step, so that onboarding is quick. | FR-020 | Must |
| US-008 | superadmin | I want to choose which packages a club has, so that clubs only see what they booked. | FR-022, FR-142 | Must |
| US-009 | superadmin | I want to see whether background jobs run, so that erasure and reminders are reliable. | FR-023, FR-145 | Should |
| US-010 | admin | I want to invite coaches, athletes, referees and parents, so that my club members get accounts. | FR-030, FR-031 | Must |
| US-011 | admin | I want to give a member several roles and keep at least one admin, so that people with multiple duties are covered and the club stays manageable. | FR-033 | Must |
| US-012 | admin | I want to publish our imprint and privacy contact, so that the club meets its legal duties. | FR-035 | Must |
| US-013 | admin | I want to see an audit log of security-relevant actions, so that I can trace who changed what. | FR-036, FR-039 | Must |
| US-014 | admin | I want to require MFA for all admins of my club and reset a member's MFA, so that admin accounts are protected and locked-out members can recover. | FR-014, FR-037 | Should |
| US-015 | admin | I want to maintain athlete master data and decide who may get an own account, so that data stays correct and minors can be club-managed only. | FR-040, FR-038 | Must |
| US-016 | trainer | I want to organise athletes in groups with several responsible coaches, so that substitutes see their groups. | FR-041, FR-092 | Must |
| US-017 | trainer | I want to build weekly plans from sets, repeat blocks and sections with computed totals, so that I can plan volume precisely. | FR-050, FR-051, FR-052 | Must |
| US-018 | trainer | I want reusable templates, section templates and an exercise catalogue, so that planning is fast and consistent. | FR-053, FR-054, FR-055 | Must |
| US-019 | trainer | I want to apply a multi-week cycle to a group, so that a preparation block is generated at once. | FR-056 | Should |
| US-020 | trainer | I want a training mode at the pool that keeps the screen on, so that I can tick off sets while coaching. | FR-057 | Should |
| US-021 | trainer | I want to print a plan or day, so that I can hang it at the pool. | FR-058 | Should |
| US-022 | trainer | I want to exchange plans and library items as JSON with other coaches/clubs, so that good content can be shared without personal data. | FR-059, FR-060, FR-135 | Could |
| US-023 | athlete | I want to read my group's plans and comment on a plan or a set, so that I can give feedback to my coach. | FR-050, FR-061 | Should |
| US-024 | trainer | I want to record attendance, RPE and notes per session, so that I can monitor load and participation. | FR-065, FR-066 | Must |
| US-025 | athlete | I want to see only my own session records, so that my teammates' data stays private. | FR-067 | Must |
| US-026 | trainer | I want to document action items per athlete with status and due date, so that development goals are followed up. | FR-068 | Must |
| US-027 | trainer | I want to manage competitions with deadlines and start lists, so that entries are organised in time. | FR-070, FR-072 | Must |
| US-028 | trainer | I want to load the competition definition and required times from the federation file, so that I don't type them. | FR-071 | Should |
| US-029 | trainer | I want to see whether each entry meets the required time and get entry suggestions, so that I enter the right athletes. | FR-073..FR-076 | Should |
| US-030 | trainer | I want a live mode with stopwatches per heat and athlete at the pool, so that I capture laps and results directly. | FR-078, FR-079 | Should |
| US-031 | trainer | I want to import official result files, so that results, splits and statuses are complete without typing. | FR-080 | Should |
| US-032 | athlete | I want to see my times and personal bests with progression charts, so that I see my development. | FR-077, FR-085 | Must |
| US-033 | trainer / admin | I want attendance, load and performance statistics with early warnings, so that I notice drop-outs and overload. | FR-086, FR-087 | Should |
| US-034 | any club member | I want one calendar with all relevant dates, so that I don't miss training, deadlines or duties. | FR-090..FR-093 | Must |
| US-035 | trainer / admin | I want to send announcements that also arrive as push, so that members are informed quickly. | FR-095..FR-097 | Should |
| US-036 | parent | I want a read-only overview and calendar of my child, so that I know upcoming sessions, competitions and results. | FR-098, FR-099 | Should |
| US-037 | admin | I want to track members' qualifications and get reminded before expiry, so that licences stay valid. | FR-105..FR-109 | Should |
| US-038 | referee | I want to maintain my assignments and answer requests, so that the club can staff competitions. | FR-110..FR-113, FR-081 | Should |
| US-039 | trainer | I want to work offline and have my changes synchronised later without loss, so that poor pool connectivity does not matter. | FR-120..FR-127 | Must |
| US-040 | any user | I want to export or delete my data, so that I can exercise my GDPR rights. | FR-131, FR-132 | Must |
| US-041 | any user on a shared device | I want my data removed when I log out or someone else logs in, so that the next person cannot see it. | FR-005, FR-129 | Must |
| US-042 | any user | I want the app in German or English. | FR-140 | Must |
| US-043 | prospective club | I want to try the app without a server account, so that I can evaluate it. | FR-143 | Could |
| US-044 | trainer / admin / athlete | I want to download the times I am looking at as a CSV file, so that I can analyse them in Excel, LibreOffice or Google Sheets. | FR-089, FR-146 | Should |
| US-045 | trainer / admin | I want to download attendance per athlete and session as a CSV file (trainers with RPE, admins without), so that I can evaluate participation outside the app. | FR-069, FR-087, FR-146 | Should |

### Selected acceptance criteria

**US-011**
- Given club C has exactly one active admin A, when A (or another admin) removes the `admin` role from A, then the request fails with 409 `last_admin` and roles are unchanged.
- Given member M had roles `[trainer]`, when an admin sets `[trainer, referee]`, then M's sessions are revoked and after re-login M sees the Referees module (if booked).

**US-025**
- Given athlete X attended session S together with athlete Y, when X pulls, then S contains only X's attendance record and an empty trainer note.
- Given X did not attend session T, when X pulls, then T is not delivered at all.

**US-039**
- Given a trainer offline records results and a session, when connectivity returns, then within one background cycle (≤60 s) all events are pushed and reported `applied`.
- Given two devices change the same result concurrently, when both sync, then both versions exist as separate results (never-overwrite).
- Given an athlete was hard-deleted while device D was offline for 100 days, when D pulls, then D receives the deletion via tombstone.

**US-044**
- Given the UI language is German and the times list is filtered to athlete A and event 100 m freestyle, when the user clicks "CSV exportieren", then a file `lane1-results-<today>.csv` is downloaded containing exactly A's 100 m freestyle results, separated by `;`, with decimal commas in the seconds column and a UTF-8 BOM.
- Given an athlete's last name is `=HYPERLINK("x")`, when exported, then the cell starts with `'` and is not evaluated as a formula.

**US-045**
- Given an admin selected group G and "last 4 weeks" in the attendance overview, when exporting, then the file contains one row per athlete and session of G in that period and no RPE or note column.
- Given a trainer exports from "Sessions & feedback", then the file has an RPE column filled only for present athletes.

**US-041**
- Given user A logged out on device D, when user B logs in on D, then no record of A's club cache is readable before B's first pull.

## 4.2 Use cases

### UC-001 Accept invitation and create account

| Field | Content |
|---|---|
| Actors | Invited person (primary), admin or superadmin (issuer), mail server |
| Trigger | Person opens `#/accept-invite/<token>` from the invitation e-mail or a forwarded link |
| Preconditions | Invitation exists, not expired (7 or 14 days), not used, not revoked |
| Main flow | 1. Client posts token to `POST /api/invitations/preview`. 2. Screen shows e-mail, role, club. 3. Person enters name, password, ticks consent. 4. Client posts `POST /auth/register`. 5. Server validates token and password policy (BR-010), creates the user (linking athlete profile for athlete invitations), marks invitation used, stores consent version. 6. Server returns tokens; client starts session and initial pull. |
| Alternative flows | 2a. Invalid/expired/used/revoked token → "invitation invalid" message (410). 5a. E-mail already registered → 409 `email_taken`. 5b. Password too short for admin (<12) or common → 400 with explanation. 5c. Admin invitation into a club requiring MFA → forced MFA setup at first login. |
| Postconditions | Account active; invitation `usedAt` set; audit entries written |
| FRs | FR-001, FR-002, FR-030, FR-130, FR-013 |

### UC-002 Capture data offline and synchronise

| Field | Content |
|---|---|
| Actors | Trainer (primary), backend |
| Preconditions | User logged in once on the device (shell cached, data pulled) |
| Main flow | 1. Trainer edits data offline (e.g. session attendance). 2. `db.put()` writes IndexedDB and enqueues a sync event. 3. On `online` or the 60 s timer, the client pushes pending events (≤200/request). 4. Server runs the guard chain (Ch. 11.3) per event, applies and records the event ID in the ledger atomically. 5. Client marks events done; then pulls changes since cursor page by page and writes them without enqueuing. |
| Alternative flows | 4a. Conflict (server newer) on LWW store → `conflict` with server version; client adopts server version. 4b. Conflict on `results` → server inserts as new record; client adopts new server ID. 4c. Event invalid / not permitted → `error` with code; after 5 attempts marked failed in sync queue. 4d. HTTP 429 → wait `Retry-After`, resume at last cursor. 4e. Access token expired → refresh and retry. |
| Postconditions | Local and server state converge; cursor advanced |
| FRs | FR-120..FR-127 |

### UC-003 Import DSV result file

| Field | Content |
|---|---|
| Actors | Trainer or admin (primary), backend |
| Trigger | User chooses "import results" in the results section of a competition and selects a DSV7/DSV8 result list |
| Preconditions | Package `competitions` enabled; the competition exists in the club; user is online (the import pulls first and pushes right after writing); athletes exist locally, ideally with national IDs |
| Main flow | 1. Client reads and parses the file (competition data, clubs, athletes, results with splits, place and status). 2. Own club is detected from the club identity (FR-034). 3. If imported races do not match a known event, the user maps each one to an existing event, creates a new event or ignores it. 4. Client pulls the latest server state, then builds the import plan: athletes matched by national ID, otherwise by name (and birth year when names are ambiguous); one row per athlete and event (the best result if several), marked new or update (an update keeps the existing result's ID and creation date). 5. Preview lists new, updated and unmatched rows. 6. On confirm, rows are written one by one through the normal store (each with its own sync event), PB flags recomputed across all of the athlete's results, and the client pushes immediately. 7. Toast reports the numbers of new and updated results. |
| Alternative flows | 1a. File unreadable or malformed → error toast with the parser message, nothing written. 1b. File contains no results → error toast. 2a. Own club not identifiable → user selects the club from the list in the file. 4a. Server state cannot be loaded (e.g. offline) → error toast, import stops. 5a. Athlete without a unique match → row listed as unmatched and skipped (no profile is created). 5b. Race mapped to "ignore" → its results are skipped. 6a. Writing fails → error toast; rows already written stay and sync normally. |
| Postconditions | Results of the club's athletes are stored for the competition and synchronised; existing results for the same athlete, event and competition are updated, not duplicated; PB flags are current |
| FRs | FR-080, FR-034, FR-077, FR-085 |

### UC-004 Delete own account

| Field | Content |
|---|---|
| Actors | Any logged-in user (primary), backend, scheduler |
| Trigger | User chooses "delete account" in "My profile" |
| Preconditions | User is logged in and online; no deletion request exists yet |
| Main flow | 1. Dialog explains the consequences; user types the confirmation word ("LÖSCHEN"/"DELETE"). 2. Client calls `DELETE /api/me`. 3. Server soft-deletes the account and, for an account linked to an athlete profile, that profile (notes cleared), its results, start list entries and action items; creates a deletion request with `purgeAfter` = now + retention (default 30 days); revokes all sessions; writes audit `user.deletionRequested`. 4. Server returns `purgeAfter`; client shows the purge date, logs out and wipes the local database. 5. After `purgeAfter`, the daily purge job hard-deletes the data, anonymises the user's comments and pseudonymises audit entries (FR-133, FR-134). |
| Alternative flows | 1a. Confirmation word wrong → error, nothing sent. 2a. Server unreachable or error → message shown, nothing deleted locally, user stays logged in. 3a. Deletion already requested → 409 `erasure_already_requested`. 3b. The user is the last admin of the club → today deletion proceeds and the club has no admin until a superadmin invites one (Q-M04); decided: refused, see below. 4a. Unsynchronised local changes are discarded with the local wipe, without warning (unlike normal logout, FR-005 AC3). |
| Postconditions | Account can no longer log in; linked personal data is hidden immediately and removed after the retention period; local data on the device is erased |
| Decided changes (not yet implemented) | Step 1 additionally asks for the current password and, if MFA is enabled, a TOTP or recovery code; both are sent with step 2. Wrong password → 401 `invalid_current_password`; missing or wrong code → 400 `mfa_code_required` / `invalid_mfa_code`; nothing deleted (IU-114). Before step 2, pending changes are synced if possible; if any remain, the dialog states how many will be lost and requires explicit confirmation (IU-115). Alternative flow 4a then no longer occurs silently. Last admin (IU-102): the dialog detects this before the password step and shows the hint to promote another member or contact the platform operator (`operatorContactEmail`); the server additionally refuses with 409 `last_admin` after verifying password and code; nothing is deleted. |
| FRs | FR-132, FR-133, FR-134 |

### UC-005 Log in with second factor

| Field | Content |
|---|---|
| Actors | User with MFA enabled (primary), backend, authenticator app |
| Trigger | User submits e-mail and password on the login screen |
| Preconditions | Account active with TOTP enabled; MFA not locked |
| Main flow | 1. `POST /auth/login` with correct credentials → MFA token (5 min) instead of a session. 2. Client shows the code step; user enters the 6-digit TOTP code or a recovery code. 3. Client calls `POST /auth/login/mfa`. 4. Server checks the MFA token, verifies the code (±1 time step, a code is not accepted twice) and resets the failure counter. 5. Server issues an access and refresh token; client starts the session and pulls data. |
| Alternative flows | 1a. MFA mandatory but not set up → UC-006. 1b. Wrong password → 401 `invalid_credentials` (UC ends). 4a. Wrong code → 400 `invalid_mfa_code`, audit `auth.mfaFailed`; retry with the same MFA token, up to 5 attempts per token, then 401 `invalid_mfa_token` and a new login is needed. 4b. 10 failures within 15 min → 423 `mfa_locked` for 15 min, doubling up to 24 h, audit `auth.mfaLocked`; no code is checked during the lock. 4c. MFA token expired or already used → 401 `invalid_mfa_token`. 4d. Recovery code used → code consumed, audit `auth.recoveryCodeUsed` and a security e-mail to the user. |
| Postconditions | User logged in with a fresh token pair, or no session after a failure |
| FRs | FR-011, FR-012, FR-013 |

### UC-006 Forced MFA setup

| Field | Content |
|---|---|
| Actors | Superadmin, or admin of a club whose MFA policy is on (primary); backend; authenticator app |
| Trigger | The user logs in with a correct password but has no MFA set up although it is mandatory for them |
| Preconditions | MFA is mandatory for the user: superadmin with `MFA_ENFORCE` on, or admin of a club with the MFA policy (FR-037); `TOTP_ENCRYPTION_KEY` is configured |
| Main flow | 1. `POST /auth/login` with correct credentials → 401 `mfa_setup_required` with a setup token (15 min). 2. Client calls `POST /auth/mfa-setup` with the setup token; server stores a pending encrypted secret and returns secret, `otpauth` URI and QR code. 3. User scans the QR code (or types the secret) into an authenticator app. 4. User enters the first code; client calls `POST /auth/mfa-setup/confirm`. 5. Server verifies the code, enables TOTP, generates 10 recovery codes, revokes all other sessions, writes audit `mfa.enabled` and sends a security notification e-mail. 6. Server returns the recovery codes and a fresh token pair; client shows the codes once and starts the session. |
| Alternative flows | 2a/4a. Setup token expired or invalid → 401 `invalid_mfa_setup_token`; user logs in again. 2b. Server lacks TOTP configuration → 503 `mfa_not_configured`. 4b. Wrong code → 400 `invalid_mfa_code`; user retries with a new code. 4c. Confirm without a started setup → 409 `mfa_setup_not_started`. 4d. MFA was already enabled meanwhile (e.g. second device) → 409 `mfa_already_enabled`. |
| Postconditions | TOTP enabled for the account; recovery codes stored as hashes; all previous sessions revoked; future logins follow UC-005 |
| FRs | FR-013, FR-010, FR-037 |

### UC-007 Apply plan cycle

| Field | Content |
|---|---|
| Actors | Trainer (primary) |
| Trigger | Trainer chooses "apply" on a plan cycle |
| Preconditions | Package `plans` enabled; the cycle exists with at least one week; the club has at least one group; templates referenced by the cycle are available locally |
| Main flow | 1. Trainer opens the apply dialog of a cycle. 2. Trainer picks a start date (default today) and a target group. 3. Client normalises the start date to the Monday of its week. 4. Client builds one plan per cycle week (`weekStart` = start week + week offset): days Monday=0…Sunday=6, each day gets a copy of the assigned template's sets and pool length; name "<cycle> — <week label>"; status "aktiv". 5. Plans are written to IndexedDB and queued for sync (UC-002). 6. Toast shows the number of plans created; the plans list opens. |
| Alternative flows | 1a. Club has no groups → error toast, dialog not opened. 2a. No group selected → validation message, nothing created. 4a. A template referenced by a day no longer exists → that day is created without sets. 5a. Offline → plans are created locally and synchronised later. |
| Postconditions | New, independent plans exist (snapshots; later changes to cycle or templates do not affect them); existing plans for the same weeks are not changed or replaced |
| FRs | FR-056, FR-050, FR-053 |

### UC-008 Staff a competition with referees

| Field | Content |
|---|---|
| Actors | Admin (primary), trainer (sets the required number), referee, push service |
| Trigger | The club must provide referees for a competition (stated in the invitation to tender) |
| Preconditions | Packages `competitions` and `kampfrichter` enabled; the competition belongs to the club; the members to be assigned are club members; the UI offers only members with the `referee` role (the server checks club membership, not the role) |
| Main flow | 1. Trainer or admin enters "referees required" on the competition (synced field). 2. Admin opens the competition's referee section and creates an assignment for a member (`POST /api/users/:userId/referee-assignments`) with function, date and optional note. 3. Server checks that the competition belongs to the club, stores the assignment as `requested`, writes audit `refereeAssignment.created` and pushes a request to the referee. 4. Referee opens the request and confirms or declines with an optional note (`POST /api/me/referee-assignments/:id/response`). 5. Server stores the answer and pushes it to the admin who created the assignment. 6. The competition shows the staffing state ("2 of 3 confirmed") and how many referees are still missing. |
| Alternative flows | 2a. Admin assigns themself (holding the referee role) → stored directly as `confirmed`, no push. 3a. Competition of another club → 400 `foreign_competition`. 3b. Push fails or the referee has no subscription → assignment is stored anyway; the referee sees it in "Referees". 4a. Referee later changes the answer (e.g. short-notice cancellation) → admin is notified again. 4b. Admin changes competition (name, place or link), date or function of the assignment → status resets to `requested` and a new request is pushed (BR-026). |
| Postconditions | The competition's referee staffing is documented with the status of each assignment; all changes by admins are audit-logged |
| FRs | FR-081, FR-111, FR-112, FR-113 |
