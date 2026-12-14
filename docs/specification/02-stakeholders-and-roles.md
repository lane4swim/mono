# 2. Stakeholders and User Roles

## 2.1 Stakeholders

| Stakeholder | Interest | Represented in the system by |
|---|---|---|
| Platform operator | Runs the installation for one or many clubs; onboarding clubs, enabling packages, operations, backups | ROLE-superadmin, server operator (shell access) |
| Club board / club administration | Membership, roles, legal obligations, oversight of attendance and qualifications | ROLE-admin |
| Coaches | Plan and run training, competitions, timing, athlete development | ROLE-trainer |
| Athletes (often minors) | See own plans, sessions, times, goals; comment on plans | ROLE-athlete |
| Parents / legal guardians | Read-only view of their (minor) children | ROLE-parent |
| Referees / officials | Track own referee assignments and qualification status | ROLE-referee |
| Data subjects (all of the above) | GDPR rights: transparency, access, erasure, minimisation | Self-service in "My profile" |
| Swimming federation (DSV) | Source of competition definitions and result files (DSV7/DSV8) | File import only, no online integration |
| Server operator / developers | Maintainability, deployability, testability | Repository, CI, deployment guides |
| Supervisory authority | GDPR compliance of each club as controller | Per-club legal info (FR-035) |

## 2.2 Roles

Roles are defined in `packages/shared-types/src/user.ts` (`RoleSchema`). An
account holds a **set** of roles (`User.roles`, `UserRolesSchema`): at least one,
no duplicates, and `superadmin` cannot be combined with any other role. A user
sees and may do the **union** of what each of their roles allows
(BR-002).

| Role | ID | Description | Club binding |
|---|---|---|---|
| Superadmin | ROLE-superadmin | Operates the platform: creates clubs, invites their first admin, enables module packages, sees job status, may manage invitations/members/MFA of any club. Uses the separate `/admin` console. Cannot synchronise club data. | None (`clubId = null`) |
| Admin | ROLE-admin | Administers one club: invitations, roles, athlete master data, club identity and legal info, MFA policy, qualifications, referee assignments, parent links, audit log. Reads (but does not write) plans and sessions for dashboards/statistics; no access to the training library. Plans no training (ADR-013). | Exactly one club |
| Trainer (coach) | ROLE-trainer | Training planning and library, sessions and feedback, competitions, times, statistics, groups, announcements, calendar entries. Sees all athletes of the club. | Exactly one club |
| Athlete | ROLE-athlete | Sees own times, plans of own group (read-only, can comment), own sessions and action items, announcements; may record own results. Optionally linked to an athlete profile (`User.athleteId`). | Exactly one club |
| Referee | ROLE-referee | Maintains own referee assignments, responds to requests, sees own referee qualification status. | Exactly one club |
| Parent / guardian | ROLE-parent | Read-only overview and calendar of linked children under 18. | Exactly one club |

Additional actors without an account:

| Actor | Description |
|---|---|
| Anonymous visitor | Can open the login page, accept an invitation via link, request a password reset, read the generic legal notice. |
| Demo visitor | Uses `demo.html` with three fixed local accounts (trainer, athlete, admin); no server. |
| System (scheduler) | Runs background jobs (purge, reminders); appears as `__system__` in the audit log. |
| Server operator | Uses CLI scripts: create superadmin, reset superadmin MFA, run jobs manually, seed (dev only), create test accounts (Codespaces only). |

## 2.3 Navigation visibility per role

Source: `roles` of each module in `apps/web/js/modules/*.js`, `docs/handbuch.md` §2.
● = visible. Items marked \* additionally require the club to have booked the module package (FR-142).

| Area (screen) | admin | trainer | athlete | referee | parent |
|---|:-:|:-:|:-:|:-:|:-:|
| Dashboard (SCR-010) | ● | ● | ● | | |
| Calendar (SCR-011) | ● | ● | ● | ● | ● |
| Announcements (SCR-040)\* | ● | ● | ● | | |
| Athletes & team (SCR-012)\* | ● | ● | | | |
| Training plans (SCR-013)\* | | ● | ● | | |
| Templates, section templates, exercise catalogue (SCR-014..016)\* | | ● | | | |
| Sessions & feedback (SCR-017)\* | | ● | ● | | |
| Action items (SCR-018)\* | ● | ● | ● | | |
| Competitions (SCR-020)\* | ● | ● | | | |
| Times & performance (SCR-021)\* | ● | ● | ● | | |
| Statistics (SCR-022)\* | ● | ● | | | |
| Attendance overview (SCR-023)\* | ● | | | | |
| Qualifications (SCR-030)\* | ● | ● | ● | | |
| Referees (SCR-031)\* | ● | | | ● | |
| User management (SCR-032) | ● | | | | |
| Audit log (SCR-033) | ● | | | | |
| Sync queue (SCR-034) | ● | ● | | | |
| My child (SCR-041) | | | | | ● |
| My profile (SCR-005), Legal & privacy (SCR-006) | ● | ● | ● | ● | ● |

Superadmin uses the separate console (SCR-050) and, in the main app, user
management and audit log.

Note: the Qualifications module is visible to `admin`, `trainer`, `athlete`;
the API additionally allows `referee` to read own qualifications
(`/api/me/qualifications`), which the Referees screen uses for the referee's own
status (FR-110).

## 2.4 Role–permission matrix (summary)

C = create, R = read, U = update, D = delete; "own" = own record only;
"club" = own club only; "–" = no access. Detailed server rules: Ch. 12.3.

| Capability / resource | superadmin | admin | trainer | athlete | referee | parent |
|---|---|---|---|---|---|---|
| Clubs (create, list, modules) | CRU (all) | – | – | – | – | – |
| Club identity (national club ID) | U (all) | U (club) | – | – | – | – |
| Club legal info | RU (all) | RU (club) | R (club) | R (club) | R (club) | R (club) |
| Club MFA policy for admins | U (all) | U (club) | – | – | – | – |
| Invitations | CRD admin invitations (any club) and member invitations | CRD member invitations (club) | – | – | – | – |
| Members list | R (any club, `clubId` required) | R (club) | R trainers list only | – | – | – |
| Member roles | – | U (club; keeps ≥1 admin) | – | – | – | – |
| Reset member MFA | U (all, except superadmins) | U (club) | – | – | – | – |
| Audit log | R (all, `clubId` filter) | R (club) | – | – | – | – |
| Background job status | R | – | – | – | – | – |
| Athletes (master data) | – | CRUD | R | R (others reduced, own full minus notes) | – | – |
| Groups | – | CRUD | CRUD | R | – | – |
| Plans, sessions | – | R | CRUD | R (plans); R own attendance only (sessions) | – | – |
| Plan cycles, templates, section templates, exercises | – | – | CRUD | R | – | – |
| Competitions, start list entries, required time sets | – | CRUD | CRUD | R (store-level) | – | – |
| Results (times) | – | CRUD | CRUD | CRUD own only, R all | – | – |
| Action items | – | CRUD | CRUD | R own only | – | – |
| Announcements | – | CRUD | CRUD | R | – | – |
| Calendar entries | – | CRUD | CRUD | R | – | – |
| Comments | – | C own, R, U own, D own | C own, R, U own, D any | C own, R, U own, D own | – | – |
| Qualifications | – | CRUD (club members) | R own | R own | R own | – |
| Qualification reminder settings | – | RU | R | R | R | – |
| Referee assignments | – | CRUD for members, R upcoming/per competition | – | – | CRUD own, respond to requests | – |
| Parent links | – | CRD | – | – | – | R own overview/calendar |
| Push subscription (own device) | – | CD | CD | CD | CD | CD |
| Own profile, password, e-mail, MFA, export, deletion | MFA/profile/password (export/delete: own account) | ● | ● | ● | ● | ● |
| Synchronisation API | – (rejected) | ● | ● | ● | – | – |

Store-level read access to competitions/entries for athletes is granted by the
server although no athlete screen uses it (see OQ-008).
