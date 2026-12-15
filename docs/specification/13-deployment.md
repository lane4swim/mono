# 13. Deployment and Infrastructure

Detailed step-by-step guides (German): `docs/deployment/deployment.md`
(Hetzner, reference), `deployment-netcup.md`, `deployment-ovhcloud.md`,
`deployment-raspberry-pi.md`, `deployment-macos.md`,
`deployment-github-codespaces.md`.

## 13.1 Reference topology (single host)

```mermaid
flowchart LR
  U[Browsers / PWA] -->|HTTPS 443| N[Nginx<br/>TLS Let's Encrypt, CSP/HSTS]
  N -->|static files apps/web| FS[(Repository checkout)]
  N -->|/api/ /auth/ /health → 127.0.0.1:3000| A[API process<br/>PM2, Node 22<br/>+ job scheduler]
  A -->|lane1_app DML| P[(PostgreSQL 16<br/>localhost)]
  A -->|SMTP 587| M[Mail provider]
  A -->|HTTPS| WP[Push services]
  C[cron: daily pg_dump 03:00] --> P
```

| Element | Specification |
|---|---|
| Host | 1 VPS (reference: Hetzner CX22 class; decided reference hardware 2 vCPU / 4 GB RAM, NFR-PERF-009) or Raspberry Pi / macOS (best effort); OS firewall, SSH key auth, fail2ban-style protection (guides §4) |
| Reverse proxy | Nginx: serves `apps/web` statically with SPA fallback, `sw.js` without caching, proxies API paths without trailing slash, sets security headers |
| App process | `apps/api/dist/index.js` under PM2 (auto-restart); binds `127.0.0.1:3000` |
| Database | PostgreSQL 16 on localhost; roles `lane1_app` (runtime) and `lane1_migrator` (migrations) |
| Alternative | Docker Compose (`docker-compose.yml`): `postgres` → one-shot `migrate` → `api`; intended for local development |
| Operating model | Decided 2026-12-14 (OQ-010): one operator hosts several clubs per installation (≤ reference workload) as processor with a data processing agreement per club, or a club self-hosts; contracts and fees are handled outside the software; no SLA towards clubs (terms text `termsAvailabilityText` already states that uninterrupted operation is not guaranteed) |
| Demo hosting | GitHub Pages workflow `static.yml` publishes `apps/web` on push to `main` (demo usage without backend) |

## 13.2 Environments

| Environment | Purpose | Notes |
|---|---|---|
| Local development | `npm run dev:api` (tsx watch) + `npm run dev:web` (static server :5173) + Compose Postgres | Ephemeral JWT keys; console mail |
| CI | GitHub Actions, Postgres 16 service | Unit, integration and smoke load tests |
| Codespaces | Manual testing with test accounts per role | `scripts/setup-codespace.sh`, `create-test-accounts.sh` (refuses production) |
| Production | Per club federation / operator VPS | Guides above |
| Staging | Not defined | `[OPEN]` OQ-002 |

## 13.3 Configuration (environment variables)

Validated at start by `apps/api/src/config/env.ts`; invalid production
configuration aborts start.

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | development | `production` enables strict checks |
| `HOST`, `PORT` | 127.0.0.1, 3000 | |
| `DATABASE_URL` | — (required) | runtime role |
| `JWT_PRIVATE_KEY[_FILE]`, `JWT_PUBLIC_KEY[_FILE]` | ephemeral in dev/test | required in production |
| `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_DAYS` | 900, 30 | |
| `CORS_ORIGIN` | http://localhost:5173 | comma list; `*` forbidden in production |
| `TRUSTED_PROXY_IPS` | '' | required behind Nginx in production |
| `FRONTEND_BASE_URL` | http://localhost:5173 | base for links in e-mails |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME` | port 587, insecure, noreply@lane1.example.org, "Lane 1" | empty host → console mail sender |
| `DATA_ERASURE_RETENTION_DAYS` | 30 | |
| `SYNC_EVENT_RETENTION_DAYS`, `SYNC_TOMBSTONE_RETENTION_DAYS`, `AUDIT_LOG_RETENTION_DAYS` | 90, 180, 365 | |
| `DATA_RETENTION_DAYS` (IU-118) | 180 | Retention limit for soft-deleted synced rows, expired/used/revoked invitations and refresh/password-reset tokens; at most 180 (a larger value fails at start-up), lower allowed |
| `TOTP_ENCRYPTION_KEY` | — | required when `MFA_ENFORCE=true` |
| `MFA_ENFORCE` | true | superadmin MFA mandatory |
| `OPERATOR_CONTACT_EMAIL` (decided, IU-102) | — (unset) | Platform operator contact shown to a last admin who wants to delete their account; optional, generic text if unset; valid e-mail address if set; implemented v1.25 (empty value = unset) |
| `OPERATOR_ALERT_EMAIL` (decided, IU-107/IU-123) | — (unset) | Receives operational and security alerts; may equal `OPERATOR_CONTACT_EMAIL`; if unset, alerts are only logged and the API warns at start in production |
| `MIN_CLIENT_VERSION` (decided, IU-125) | — (unset = no check) | Minimum web-app release (SemVer) the API accepts; raised only with a MAJOR release (FR-147, NFR-MAINT-008) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | — | empty → push only logged |
| `JOB_SCHEDULER_ENABLED`, `JOB_SCHEDULER_TICK_SECONDS` | true, 300 (min 10) | |

Frontend has no build-time configuration; API base defaults to same origin.

## 13.4 CI/CD

```mermaid
flowchart LR
  A[push / PR] --> B[CACHE_VERSION bump check<br/>for shipped apps/web changes]
  B --> C[review-marker check]
  C --> D[npm ci]
  D --> E[npm audit prod: blocking<br/>dev: informative]
  E --> F[build shared packages,<br/>prisma generate, migrate deploy]
  F --> G[typecheck api incl. tests/scripts]
  G --> H[lint all workspaces]
  H --> I[unit tests all workspaces]
  I --> J[Prisma integration tests]
  J --> K[sync load test 'smoke']
  K --> L[build api]
```

Continuous deployment to production is not automated; operators update via
`git pull`, `npm ci`, `prisma migrate deploy`, build, PM2 restart (guides).
Release versioning/tagging is not practised (`package.json` 0.1.0) → OQ-007.

## 13.5 Operations

| Topic | Current state |
|---|---|
| Health | `GET /health` (status, uptime, job health) |
| Job monitoring | `/api/admin/jobs`, superadmin UI |
| Backups | Today: daily `pg_dump` via cron to local disk (guides §12), never deleted, no off-site copy. Decided (IU-119, NFR-AVAIL-003): encrypted with a public key, copied off-site (other provider/data centre, EU, SFTP/rsync), local and off-site copies deleted after 30 days, quarterly restore drill |
| Logs | PM2 logs, today without rotation. Decided: `pm2-logrotate` daily, 14 days, content per NFR-OPS-001 (IU-107, IU-123) |
| Monitoring & alerting | Today none. Decided (NFR-OPS-002): external uptime check of `/health` every 5 min; cron checks for certificate expiry (< 14 d) and disk usage (> 80 %); backup failures; security-event alerts from the API; all alerts by e-mail to `OPERATOR_ALERT_EMAIL` via `npm run alert` (scripts) or the API mailer (IU-107, IU-123) |
| Scaling | Vertical; multiple instances possible (job lease) but rate limits and module cache per instance |
| Disaster recovery | Restore DB from dump; clients re-sync. Targets: RTO ≤ 24 h, availability ≥ 95 % (AS-009, AS-010, NFR-AVAIL-002); RPO ≤ 24 h. Not achievable after host loss until off-site backups exist (RISK-009, IU-119). No permanent staging; the restore host is used for upgrade tests |
| Updates of clients | Service Worker version bump; clients update on next start |

## 13.6 Operator commands (`apps/api`)

| Command | Purpose |
|---|---|
| `npm run create-superadmin -- --email=… --name=…` | Bootstrap superadmin (password via env or prompt; `--force` for additional) |
| `npm run reset-mfa` | Reset MFA of an account (only path for superadmins) |
| `npm run purge-deleted-data`, `notify-expiring-qualifications`, `notify-upcoming-sessions` | Run job manually under lease |
| `npx prisma migrate deploy` | Apply migrations (migrator role) |
| `SEED_CONFIRM=yes-demo-data npm run prisma:seed` | Demo data, dev only |
| `npm run test:integration`, `npm run test:load` | Against an empty test DB only (load test truncates) |
