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
| Actors | Trainer/admin |
| Preconditions | Packages `competitions` (or `times`) enabled; athletes carry national IDs for automatic matching |
| Main flow | 1. Upload DSV7/DSV8 result list. 2. Parser extracts competition(s), clubs, athletes, results with splits and statuses. 3. Own club detected via club identity or chosen manually. 4. Unknown competitions mapped (assign / create / ignore). 5. Preview lists new, overwritten and skipped results. 6. On confirm, results are written locally (enqueued for sync), comments on overwritten results preserved. |
| Alternative flows | 2a. Malformed file → error list, nothing written. 3a. Club not identifiable → manual selection. 5a. Athlete without matching ID → skipped and listed. |
| FRs | FR-080, FR-034, FR-077 |

### UC-004 Delete own account

| Field | Content |
|---|---|
| Actors | Any user; scheduler |
| Main flow | 1. User confirms deletion in "My profile". 2. `DELETE /api/me` soft-deletes account and linked data, revokes sessions, creates deletion request with `purgeAfter`. 3. Client clears local cache only after success and logs out. 4. After `purgeAfter`, the daily job hard-deletes and anonymises (FR-133). |
| Alternative flows | 2a. Server unreachable → nothing is deleted locally; error shown. 2b. Already requested → 409. |
| FRs | FR-132, FR-133, FR-134 |

### UC-005 Log in with second factor

| Field | Content |
|---|---|
| Actors | User with MFA |
| Main flow | 1. `POST /auth/login` with correct password → MFA token (5 min). 2. User enters TOTP code or recovery code → `POST /auth/login/mfa`. 3. Server verifies (step window ±1, replay protection) and issues tokens. |
| Alternative flows | 2a. Wrong code: retry up to 5 per challenge; 10 failures in 15 min lock MFA for the account (423) with escalating duration. 1a. MFA mandatory but not set up → forced setup flow (UC-006). |
| FRs | FR-011, FR-013 |

### UC-006 Forced MFA setup

Superadmin (or admin of a club with MFA policy) without MFA logs in → server
answers 401 `mfa_setup_required` with a setup token (15 min) → client shows
QR code from `/auth/mfa-setup` → user confirms code via
`/auth/mfa-setup/confirm` → receives recovery codes and a session. FRs: FR-013.

### UC-007 Apply plan cycle

Trainer selects cycle, start date (week start) and group → client generates
one plan per cycle week with the templates' entries copied into the days →
plans saved locally and synced. FRs: FR-056.

### UC-008 Staff a competition with referees

Admin sets "referees required" on the competition → creates assignment
requests for referees → referees receive push and confirm/decline → competition
shows "n of m confirmed". FRs: FR-081, FR-111..FR-113.
