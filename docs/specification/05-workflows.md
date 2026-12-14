# 5. Business Processes and Workflows

Every workflow lists its failure behaviour. All `[CONFIRMED]`.

## WF-01 Club onboarding

```mermaid
sequenceDiagram
  actor SA as Superadmin
  participant C as /admin console
  participant API
  participant M as Mail (SMTP)
  actor A as First admin
  SA->>C: Create club (name, modules)
  C->>API: POST /api/clubs
  API->>API: create Club + admin Invitation (14 d), audit club.created
  API->>M: send invitation mail
  API-->>C: 201 club + invitation link
  M-->>A: invitation e-mail
  A->>API: POST /api/invitations/preview, POST /auth/register
  API-->>A: tokens (or forced MFA setup if club policy)
  A->>API: PATCH /api/clubs/:id/legal-info, /identity, invitations for members
```

Failure behaviour: SMTP not configured → `ConsoleMailSender` logs the link;
the link is also returned to the console for manual forwarding. Mail delivery
failure does not roll back the club. Expired invitation → superadmin renews it.

## WF-02 Member invitation and account lifecycle

```mermaid
stateDiagram-v2
  [*] --> Invited: admin issues invitation (7 d)
  Invited --> Revoked: admin revokes
  Invited --> Expired: expiresAt passed
  Invited --> Active: person accepts (FR-002)
  Revoked --> [*]
  Expired --> Invited: renew (revoke + reissue)
  Active --> Active: roles changed (sessions revoked)
  Active --> PendingErasure: DELETE /api/me
  PendingErasure --> Purged: daily job after purgeAfter (30 d)
  Purged --> [*]
```

Failure behaviour: invalid token on accept → 410; e-mail in use → 409; role
change that removes the last admin → 409 `last_admin`.

## WF-03 Training cycle (plan → session → analysis)

```mermaid
flowchart LR
  A[Trainer builds plan<br/>from templates / cycle] --> B[Plan visible to group<br/>athletes comment]
  B --> C[Training day:<br/>training mode at pool]
  C --> D[Record session:<br/>attendance, RPE, notes]
  D --> E[Action items for athletes]
  D --> F[Statistics: attendance,<br/>load vs RPE, early warning]
  F --> A
```

Failure behaviour: offline at any step → local writes queued (WF-06); plan
edits by two trainers concurrently → document-level last-write-wins (later
server-side `updatedAt` wins, the other receives `conflict` and the server
version).

## WF-04 Competition preparation and execution

```mermaid
flowchart TD
  A[Create competition<br/>manually or from DSV file] --> B[Load definition:<br/>disciplines + required times]
  B --> C[Optional: manual rules /<br/>copy required-time set]
  C --> D[Entry suggestions<br/>meets or within 3 %]
  D --> E[Start list:<br/>event, heat, lane, seed time]
  E --> F{Selection deadline}
  F --> G[External entry deadline]
  G --> H[Competition day:<br/>live mode, stopwatches]
  H --> I[Results + PB detection]
  I --> J[Import official DSV results<br/>preview → confirm]
  E --> K[Referee staffing:<br/>requests → responses]
```

Failure behaviour: DSV parse error → error list, nothing imported; athlete not
matched → skipped and reported; competing result edits → never-overwrite
(both kept).

## WF-05 Authentication with MFA

```mermaid
sequenceDiagram
  actor U as User
  participant W as Web app
  participant API
  U->>W: e-mail + password
  W->>API: POST /auth/login
  alt no MFA, not required
    API-->>W: access + refresh token
  else MFA enabled
    API-->>W: mfaToken (5 min)
    U->>W: TOTP / recovery code
    W->>API: POST /auth/login/mfa
    API-->>W: tokens  (or 400 / 423 locked)
  else MFA required but missing
    API-->>W: 401 mfa_setup_required + setupToken (15 min)
    W->>API: POST /auth/mfa-setup → secret/QR
    U->>W: code
    W->>API: POST /auth/mfa-setup/confirm
    API-->>W: recovery codes + tokens
  end
  loop every request
    W->>API: Bearer access token (15 min)
    Note over W,API: Refresh 10 s before expiry. Reuse of an old refresh token revokes all sessions.
  end
```

## WF-06 Offline synchronisation cycle

```mermaid
sequenceDiagram
  participant UI
  participant DB as IndexedDB
  participant SC as syncClient
  participant API
  UI->>DB: put(store, record)
  DB->>DB: enqueue SyncEvent (new UUID)
  Note over SC: trigger: 60 s timer, 'online' event, "Sync now"
  SC->>DB: read pending events
  SC->>API: POST /api/sync/push (≤200 events)
  API-->>SC: per-event applied / conflict / error
  SC->>DB: remove applied, adopt server versions, count attempts
  loop until hasMore = false
    SC->>API: GET /api/sync/pull?cursor=…
    API-->>SC: ≤200 changes + nextCursor
    SC->>DB: putWithoutSync / removeWithoutSync, persist cursor
  end
```

Failure behaviour: network error → events stay queued; 401 → refresh + retry;
429 → wait `Retry-After`, resume from persisted cursor; event `error` → retry
up to 5 attempts then shown as failed in the sync queue; push of data for a
person already purged → readable error ("… no longer exists") instead of a DB
error.

## WF-07 GDPR erasure

```mermaid
flowchart LR
  A[User: delete account] --> B[DELETE /api/me]
  B --> C[Soft delete user + linked athlete data<br/>revoke tokens, audit]
  C --> D[DataDeletionRequest<br/>purgeAfter = +30 d]
  D --> E[Daily job 02:00 UTC]
  E --> F[Create tombstones]
  F --> G[Hard delete results, entries,<br/>action items, athlete; strip attendance;<br/>anonymise comments + invitations]
  G --> H[Delete user]
  E --> I[Pseudonymise audit log;<br/>purge ledger 90 d, tombstones 180 d,<br/>audit log 365 d]
```

Failure behaviour: job failure → recorded in `scheduled_job_states`, retried
on the next tick; three consecutive failures mark health `stale`; scheduler
disabled without cron → accounts remain soft-deleted indefinitely (operational
risk RISK-006).

## WF-08 Qualification expiry reminder

```mermaid
flowchart TD
  T[Scheduler: daily 03:00 UTC] --> Q[Load active qualifications with expiry date<br/>of clubs with package qualifications]
  Q --> L{Next qualification}
  L -->|none left| Z[Run finished:<br/>job state + result recorded]
  L --> R{Renewal course scheduled<br/>today or later?}
  R -->|yes| L
  R -->|no| M[Due markers = club thresholds for this type<br/>default 60, 14 days, plus 0 = expired<br/>where days to expiry ≤ marker]
  M --> N{Next due marker}
  N -->|none left| L
  N --> S{Already in<br/>QualificationReminderLog?}
  S -->|yes| N
  S -->|no| E1[E-mail to the member]
  E1 -->|fails| F1[Record failure, marker not logged<br/>→ retried next day]
  F1 --> N
  E1 -->|sent| E2[E-mail to every club admin]
  E2 -.->|single admin fails| F2[Record failure, no retry]
  E2 --> P[Push to the member<br/>errors ignored]
  P --> G[Log qualificationId + marker]
  G --> N
```

Every marker that is due and not yet logged is sent, so a qualification found
late (e.g. created 10 days before expiry) receives the 60- and 14-day reminders
in the same run. Thresholds are configured per club and qualification type
(FR-108). E-mails go to the member and all club admins; push only to the member.
Failure behaviour: if the e-mail to the member fails, the marker is not logged
and the reminder is retried the next day. A failed e-mail to a single admin is
recorded in the run result but not retried. Push errors are ignored.

## WF-09 Session reminder

```mermaid
flowchart TD
  T[Scheduler: every 6 h] --> W[Find sessions dated now … now + 20 h<br/>not deleted, club has package sessions,<br/>no SessionReminderLog entry]
  W --> L{Next session}
  L -->|none left| Z[Run finished:<br/>job state + result recorded]
  L --> R[Recipients today: all trainers and admins of the club<br/>+ athlete accounts in the session's attendance<br/>decided: BR-039 coaches → group trainers → all trainers,<br/>+ attendance athletes + their parents under 18]
  R --> F0[Decided: drop recipients who switched off<br/>session reminders, BR-040]
  F0 --> P[Push to all subscriptions of the recipients]
  P -.->|endpoint answers 404/410| D[Delete that subscription]
  P -->|delivered| G[Log session in SessionReminderLog]
  P -->|error| F[Record failure, not logged<br/>→ retried next run while still in window]
  G --> L
  F --> L
```

Planned training days in plans that have no session record yet do not trigger
reminders. With a 6-hour interval and a 20-hour window, every session is
covered by at least three runs. Failure behaviour: a gone push endpoint
(404/410) removes the subscription. Any other error leaves the session
unlogged, so a later run retries it while the session is still in the window.
Decided 2026-12-11 (OQ-012 → IU-120/IU-121): recipients per BR-039, filtered by
the users' push settings (BR-040).

## WF-10 Referee assignment request

```mermaid
sequenceDiagram
  actor A as Admin
  participant API
  participant Push as Push service
  actor R as Referee
  A->>API: POST /api/users/:userId/referee-assignments
  API->>API: check competition belongs to club, audit refereeAssignment.created
  alt admin assigns themself
    API-->>A: 201 status confirmed (no push)
  else other member
    API-->>A: 201 status requested
    API->>Push: request to referee
    Push-->>R: Anfrage: Kampfrichtereinsatz
    R->>API: POST /api/me/referee-assignments/:id/response (confirmed or declined, note)
    API->>API: store status, responseNote, respondedAt
    API->>Push: answer to creating admin
    Push-->>A: Kampfrichtereinsatz zugesagt / abgesagt
  end
  opt admin changes competition, place, date or function
    A->>API: PATCH /api/users/:userId/referee-assignments/:id
    API->>API: status reset to requested, audit
    API->>Push: new request to referee
  end
  Note over A,R: Competition view shows confirmed of required referees
```

Failure behaviour: a competition of another club → 400 `foreign_competition`,
nothing stored. Push errors never fail the request; the referee still sees the
assignment in "Referees", and the admin sees answers in the competition view.
A referee may change the answer later; the admin is notified again if status or
note changed.
