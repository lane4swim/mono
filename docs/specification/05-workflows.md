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

Daily 03:00 UTC: for every non-deleted qualification with expiry date, compute
days to expiry; for each club threshold (default 60, 14) and for expiry (0)
not yet logged, send e-mail + push to the member and to the club admins, then
log `(qualificationId, thresholdDays)`. Failure: mail error for one recipient
is logged and does not stop the run; un-logged thresholds are retried the next
day.

## WF-09 Session reminder

Every 6 h: non-deleted `sessions` records of clubs with the `sessions`
package, dated within the next 20 h and without `SessionReminderLog` → push to
**all trainers and admins of the club** plus the **athlete accounts listed in
the session's attendance** → log. Note: planned training days in plans that
have no session record yet do not trigger reminders. Failure: push endpoint
gone (404/410) → subscription removed. Recipient breadth (all club staff rather
than the group's trainers) → OQ-012.

## WF-10 Referee assignment request

Admin creates assignment for a member (`requested`) → push to referee →
referee confirms or declines with note (`respondedAt`) → admin and competition
view show counts. Changing key fields (competition, place, date, function)
of an admin-created assignment resets status to `requested`.
