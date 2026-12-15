# Lane 1 — Monorepo

Trainingsmanagement für Schwimmteams. Dieses Repository enthält das
Frontend (offline-first PWA) und das Node.js-Backend als gemeinsames
Monorepo (npm Workspaces), gemäß `docs/Plans/backend-plan.md`.

**Aktueller Umsetzungsstand:** Alle vier Phasen des Backend-Entwicklungsplans
sind umgesetzt. `apps/api` bietet **einladungsbasierte** Registrierung
(keine offene Selbstregistrierung mehr) mit Login/Refresh/Logout via JWT
(RS256, argon2id-Passwort-Hashing, rotierende Refresh Tokens) sowie ein
geschütztes `/api/me`. Neue Rolle **Superadministrator** legt Vereine an
und lädt deren ersten Admin ein; Admins laden Trainer:innen/Athlet:innen
ihres Vereins ein — beides über zeitlich befristete Einladungslinks. Das
vollständige fachliche Datenmodell (athletes, groups, competitions,
Startlisten-Einträge, results, exercises, templates, plans, sessions,
action items) liegt als Prisma-Schema vor, inkl. Mandantenfähigkeit
(`clubId`), Soft-Deletes und einem Seed-Skript analog zu
`apps/web/js/seed.js`. Die generische Sync-API (`POST /api/sync/push`,
`GET /api/sync/pull`) ist implementiert (Idempotenz, Konfliktlogik je
Store-Kategorie, Vereins-Scoping). **`apps/web` ist jetzt vollständig mit
`apps/api` verbunden** (Phase 4): echter Login-/Einladungsannahme-Bildschirm
statt des früheren lokalen Profil-Umschalters, die Sync-Warteschlange
synchronisiert wirklich mit dem Backend, und die Nutzerverwaltung
(Vereine/Einladungen) ruft die echten Endpunkte auf.

## Bekannte offene Punkte

Derzeit keine. (Bis Oktober 2026 lief `purgeExpiredDeletions` nur mit
manuell eingerichtetem Cron; seitdem übernimmt das der integrierte
Job-Scheduler, siehe „Hintergrundjobs" unten.)

## Struktur

```
apps/
  web/     PWA-Frontend (fertig, offline-first, kein Build-Schritt)
  api/     Node.js-Backend (Fastify) — Phase-0-Skelett
packages/
  shared-types/    gemeinsame Zod-Schemas/DTOs (User, SyncEvent, …)
  sync-protocol/   Konfliktregeln für die künftige Sync-API
  shared-config/   gemeinsame ESLint-/Prettier-/tsconfig-Basis
e2e/               Browser-Ende-zu-Ende-Tests (Playwright)
docs/
  Plans/
    backend-plan.md  vollständiger Backend-Entwicklungs- und Integrationsplan
```

### Zentrale Backend-Bausteine (`apps/api/src`)

Wiederkehrende Prüfungen und Hilfsfunktionen liegen an genau einer Stelle;
Routen und Services verwenden sie, statt sie selbst nachzubauen. Eine
Änderung an einer dieser Regeln wirkt dadurch überall gleichzeitig.

| Baustein | Ort | Zweck |
|---|---|---|
| `Requester`, `requesterFrom()` | `plugins/requester.ts` | Anfrage-Kontext (`id`, `roles`, `clubId`) aus dem Access Token — der einzige Weg, auf dem Routen die anfragende Person an Services übergeben |
| `requireClub()`, `requireClubAdmin()`, `requireAdminOfSameClub()` | `modules/shared/clubAccess.ts` | Zugriffsprüfungen „gehört zu einem Verein", „ist dort admin", „Zielperson ist im selben Verein" |
| `requireOwnClubOrSuperadmin()`, `requireClubAdminOrSuperadmin()` | `modules/shared/clubAccess.ts` | Zugriff auf einen per `clubId` angegebenen Verein (Mitglied bzw. admin des Vereins, superadmin für jeden Verein) |
| `withoutDeletedAt()`, `findActiveOwnedOrThrow()` | `modules/shared/clubAccess.ts` | Umgang mit personenbezogenen, per Soft-Delete entfernbaren Datensätzen |
| `createClubModulesResolver()`, `requireClubModule()` | `plugins/clubModules.ts` | Gebuchte Module eines Vereins (ein gemeinsamer, kurzlebiger Cache je App-Instanz) und Sperre für Routen eines nicht gebuchten Moduls (403 `module_not_enabled`) |
| `sendPushToUsers()`, `formatPushDate()` | `push/sendToUsers.ts` | Push-Versand an Konten (Abos laden, senden, abgelaufene Abos löschen) und Datumsangaben in Push-Texten (Kalendertage in UTC) |
| `render*Mail()`, `RenderedMail` | `mail/mailer.ts` | Vorlagen je Mailtyp (Einladung, Passwort-Reset, Sicherheitshinweis, Qualifikations-Erinnerung) mit gemeinsamer Anrede, Grußformel und Datumsformatierung; `SmtpMailSender` versendet nur über `deliver()`. Ein Schnappschuss-Test hält jede versendete Mail fest |
| `notifySecurityChange()` | `mail/securityNotice.ts` | Sicherheitshinweis-Mail an ein Konto (best effort: Fehler werden protokolliert, nie weitergeworfen) |
| `userLabel()`, `userLabelOr()` | `modules/auditLog/auditLog.service.ts` | Audit-Log-Label „Name <E-Mail>", mit Rückfall auf die ID für ein nicht geladenes Konto |
| `forEachPlainSet()`, `mapPlainSets()`, `isRecord()` | `modules/shared/setEntries.ts` | Durchlaufen der SetEntry-Struktur (Sätze, Blöcke, Abschnitte) in Vorlagen und Plan-Tagen |
| `COMMENT_LOCATIONS`, `collectCommentArrays()`, `mapCommentArrays()` | `modules/shared/commentLocations.ts` | Welche Stores wo Kommentare tragen — eine Quelle für Autor:innen-Prüfung beim Sync und Anonymisierung beim DSGVO-Purge |
| `ForbiddenError` | `modules/shared/errors.ts` | Basisklasse für jede 403-Antwort; modulspezifische Klassen leiten davon ab und erben die HTTP-Abbildung |
| `lockClubForAdminChange()`, `assertAnotherAdminRemains()` | `db/clubAdmins.ts` | „Kein Verein ohne Admin": Sperre je Verein und Prüfung innerhalb der schreibenden Transaktion (409 `last_admin`) |
| `nextMfaFailureState()`, `isMfaLocked()` | `modules/mfa/mfaLockout.ts` | Kontoweite Sperre des zweiten Faktors nach zu vielen falschen Codes (Anmeldung und Passwort-Reset) |
| `requireAnyRole()` | `plugins/authorize.ts` | Rollen-Guard als Fastify-preHandler |
| `parseInput()`, `toDateOrNull()`, `toDatePatch()` | `plugins/parseInput.ts` | Zod-Validierung mit einheitlicher 400-Antwort; Umwandlung validierter ISO-Datumsstrings (beim PATCH bleibt „weggelassen“ von `null` unterscheidbar) |
| `startOfUtcDay()` | `modules/shared/dates.ts` | Mitternacht (UTC) eines Kalendertags |
| `applyDefinedPatch()`, `softDeleteRow()` | `db/inMemoryRows.ts` | Prisma-gleiches Update-/Soft-Delete-Verhalten der In-Memory-Testdoubles |
| Fehler-Registry | `plugins/httpErrorHandler.ts` | Abbildung von Fehlerklassen auf HTTP-Status/-Code |

## Voraussetzungen

- Node.js ≥ 22
- Docker + Docker Compose (für lokale PostgreSQL-Instanz)

## Erste Schritte

```bash
npm install                 # installiert alle Workspaces auf einmal
cp apps/api/.env.example apps/api/.env
# In apps/api/.env: JWT_SIGNING_KEY mit `openssl rand -base64 48` erzeugen
```

### Backend lokal starten (mit Datenbank via Docker)

```bash
docker compose up -d postgres     # nur die Datenbank starten
npm run dev:api                   # Backend mit Hot-Reload (tsx watch)
curl http://localhost:3000/health # sollte {"status":"ok",...} liefern
```

### Frontend lokal starten

```bash
npm run dev:web
# öffnet einen einfachen statischen Server auf http://localhost:5173
```

### Alles zusammen über Docker Compose

```bash
npm run docker:up
```

Der einmalige `migrate`-Service wendet dabei zuerst die Prisma-Migrationen
an; der `api`-Service startet erst, wenn er erfolgreich beendet ist. Das
API-Image selbst migriert nicht — die Laufzeit-Rolle braucht so keine
DDL-Rechte. Migrationen einzeln anstoßen: `docker compose run --rm migrate`.

## Tests

```bash
npm test          # führt die Tests aller Workspaces aus (Vitest)
```

Enthaltene automatisierte Tests:

| Workspace | Tests |
|---|---|
| `packages/shared-types` | Validierung der User-, SyncEvent-, Auth- und **Entities-Schemas** (gültige/ungültige Payloads je fachlichem Modell, inkl. Sets/Wiederholungsblöcke, Registry-Vollständigkeit) |
| `packages/sync-protocol` | Konfliktregeln je Store-Kategorie (last-write-wins, never-overwrite) |
| `apps/api` | Health-Check, Env-Validierung, Passwort-Hashing (argon2id), JWT-Signierung/-Verifikation (RS256), komplette Auth-Business-Logik (einladungsbasierte Registrierung/Login/Refresh-Rotation/Logout/Profil), die generische Sync-API (Push/Pull, Pagination, Konfliktlogik, Rollen-Scopierung) sowie die komplette Autorisierungsmatrix für Vereine/Einladungen — alles mit In-Memory-Repositories, HTTP-Ebene inkl. Rate-Limiting auf `/auth/login`, geschütztes `/api/me`, Entity-Registry-Vollständigkeit (SyncStore → Prisma-Delegate) sowie referenzielle Integrität der Seed-Demodaten |
| `apps/web` | `db.js` (IndexedDB-Wrapper, Sync-Warteschlange/Outbox-Pattern) und `syncClient.js` (Push/Pull-Zyklus, Cursor-Persistenz, "insert-as-new"-Übernahme neuer Server-ids) gegen eine In-Memory-IndexedDB (`fake-indexeddb`) und eine gemockte `apiClient.js` |

**Hinweis zur Testarchitektur:** `apps/api` nutzt ein Repository-Pattern
(`modules/auth/auth.repository.ts`, `modules/invitations/invitations.repository.ts`,
`modules/sync/sync.gateway.ts`, …) — die Business-Logik hängt von
Interfaces ab, nicht direkt von Prisma. Die Suite oben (`npm test`) läuft
daher komplett ohne Datenbank gegen die `*.repository.memory.ts`- bzw.
`sync.gateway.memory.ts`-Implementierungen; Prisma wird produktiv
verwendet, sobald kein Test-Override übergeben wird.

Zusätzlich gibt es eine **separate, opt-in Integrationstestsuite** für
`apps/api`, die genau diese Prisma-Implementierungen (`PrismaSyncGateway`,
`PrismaUserRepository`, `PrismaProfileDataGateway`,
`PrismaErasureJobGateway`) gegen eine echte PostgreSQL-Datenbank prüft —
dort sitzt das sicherheitskritische Vereins-Scoping (`where: { id, clubId }`),
das ein In-Memory-Double nicht verlässlich abbilden kann. Läuft NICHT als
Teil von `npm test` (kein Test-Override nötig, aber eine echte, leere
Datenbank), sondern eigenständig:

```bash
cd apps/api
npx prisma migrate deploy         # Migrationshistorie in die Zieldatenbank anwenden (siehe DATABASE_URL in .env)
npm run test:integration
```

CI führt diese Suite bei jedem Push/PR gegen den ohnehin laufenden
Postgres-Service-Container aus (siehe `.github/workflows/ci.yml`).

### Lasttests (Sync-API)

`apps/api/test-load/` prüft `POST /api/sync/push` und `GET /api/sync/pull`
unter Last: die echte API läuft als eigener Prozess gegen eine echte
PostgreSQL-Datenbank, viele virtuelle Geräte sprechen sie gleichzeitig per
HTTP an. Jedes Gerät sendet eine eigene `X-Forwarded-For`-Adresse (wie
hinter dem Reverse-Proxy), damit das IP-Rate-Limit nicht alle Geräte
gemeinsam trifft.

| Szenario | Was passiert | Geprüft wird |
|---|---|---|
| steady push | alle Geräte aller Vereine pushen gleichzeitig gemischte Batches (Gruppen, Athlet:innen, Ergebnisse, Übungen) | jedes Event `applied`, Datenbankbestand je Verein exakt wie gesendet |
| max batches | Geräte senden gleichzeitig Batches mit 500 Events (Limit je Anfrage) | jedes Event `applied` |
| cold start pull | viele neue Geräte je Verein pullen gleichzeitig den gesamten Bestand | jedes Gerät hat genau die Zeilen des eigenen Vereins |
| pull while pushing | Geräte pullen laufend, während andere schreiben | nach Ablauf der Wartezeit fehlt keine Zeile |
| retry storm | derselbe Batch wird mehrfach gleichzeitig gesendet | jede Kopie meldet `applied`, jede Zeile und jeder Ledger-Eintrag genau einmal |
| concurrent edits | viele Geräte ändern gleichzeitig dieselben Athlet:innen | keine Fehler, jeder Datensatz entspricht einer als `applied` gemeldeten Fassung |

Die Datenbank wird vorher und nachher **geleert** — nur gegen eine
Testdatenbank ausführen:

```bash
cd apps/api
npx prisma migrate deploy
npm run test:load                            # Profil "smoke" (3 Vereine, 15 Geräte, unter 30 s)
LOAD_PROFILE=full npm run test:load          # 10 Vereine, 200 Geräte, mehrere Minuten
```

Optionale Umgebungsvariablen:

| Variable | Wirkung |
|---|---|
| `LOAD_PROFILE` | `smoke` (Standard) oder `full`, siehe `test-load/harness.ts` |
| `LOAD_MAX_PUSH_P95_MS`, `LOAD_MAX_PULL_P95_MS` | lässt den Lauf fehlschlagen, wenn das 95. Perzentil einer Push- bzw. Pull-Anfrage darüber liegt. Ohne sie wird nur berichtet, weil absolute Zeiten vom Rechner abhängen |
| `LOAD_REPORT_FILE` | schreibt den Bericht zusätzlich als JSON in diese Datei |

Der Bericht nennt je Szenario und Anfrageart Anzahl, p50/p95/p99/Maximum,
Events je Sekunde sowie die Event-Loop-Verzögerung (p99) und den höchsten
Speicherverbrauch des API-Prozesses und die Zahl der 429-Antworten:
wie `syncClient.js` wartet ein Gerät dann die angegebene Zeit und setzt beim
letzten Cursor fort. Messergebnisse und Funde stehen in
`docs/Plans/backend-plan.md`, Abschnitt 12. Die Wartezeit des Pulls
(`PULL_SETTLE_MS`, in Produktion 60 s) ist im Test auf 2–3 s verkürzt. CI
führt das Profil `smoke` nach den Integrationstests aus.

### Browser-Ende-zu-Ende-Tests (`e2e/`)

Playwright prüft im echten Browser die Anmeldung, eine Bearbeitung ohne
Netz mit anschließendem Abgleich auf einem zweiten Gerät und die
Navigation jeder Rolle des Seeds. Der Lauf setzt eine eigene Datenbank
zurück (ihr Name muss `e2e` enthalten), seedet sie, startet die API auf
Port 3100 und liefert `apps/web` auf Port 5180 aus (gleicher Ursprung,
`/api` und `/auth` werden weitergeleitet):

```bash
E2E_DATABASE_URL=postgresql://lane1_app:…@localhost:5432/lane1_e2e npm run test:e2e
```

Ohne `E2E_DATABASE_URL` wird die Datenbank `lane1_e2e` neben der in
`DATABASE_URL` genannten benutzt. Lokal genügt `--project=chromium`
(`npm run test:e2e -w @lane1/e2e -- --project=chromium`); CI führt
Chromium, Firefox und WebKit als getrennte Jobs aus. Weil der Pull nur
Änderungen liefert, die älter als 60 s sind, dauert der Offline-Test gut
eine Minute.

## Einladungsbasierte Registrierung (Phase 1, überarbeitet)

Es gibt **keine offene Selbstregistrierung** mehr. Ein neues Konto entsteht
ausschließlich durch Einlösen eines gültigen, zeitlich befristeten
Einladungs-Tokens:

- **Superadministrator:in** — legt Vereine an (`POST /api/clubs`) und erhält
  dabei automatisch eine Admin-Einladung für den neuen Verein. Gehört selbst
  zu keinem Verein (`clubId: null`).
- **Admin** — lädt Trainer:innen/Athlet:innen des **eigenen** Vereins ein
  (`POST /api/invitations`); eine abweichende `clubId` im Request wird
  serverseitig ignoriert.
- Einladungen sind **einmalig verwendbar** und **zeitlich befristet**
  (Admin-Einladungen 14 Tage, Trainer:in-/Athlet:in-Einladungen 7 Tage,
  siehe `apps/api/src/app.ts`) und können jederzeit widerrufen werden.

### Den allerersten Superadmin anlegen (Bootstrapping)

Da es keine offene Registrierung gibt, muss das erste Superadmin-Konto
direkt angelegt werden. Das Passwort wird bewusst NICHT als Argument
angegeben (Sicherheitsreview 2026-08-28, Befund M1 —
Kommandozeilenargumente sind auf Linux über `/proc/<pid>/cmdline` für
jeden lokalen Benutzer lesbar), sondern per Umgebungsvariable
`SUPERADMIN_PASSWORD` oder — wenn diese leer ist — interaktiv ohne
Terminal-Echo abgefragt:

```bash
cd apps/api
npm run create-superadmin -- --email=admin@dachverband.de --name="Max Mustermann"
```

Existiert bereits ein Superadmin-Konto, bricht das Skript ab (verhindert
eine unbeabsichtigte Mehrfachanlage) — für den bewussten Ausnahmefall
`--force` anhängen.

### Testkonten für alle Rollen (Codespace)

Für manuelle Tests legt `scripts/create-test-accounts.sh` — im
Codespace-Terminal, nachdem `scripts/setup-codespace.sh` durchgelaufen ist
— einen Testverein samt Konten für jede Rolle an
(`test-<rolle>-<n>@example.org`, gemeinsames, nur einmal ausgegebenes
Zufallspasswort; Optionen `--count=N`, `--club="…"`,
`--reset-passwords`, `--disable-superadmin-mfa` schaltet zusätzlich die
Zwei-Faktor-Pflicht für Superadmins per `MFA_ENFORCE=false` ab). Details siehe
`docs/deployment/deployment-github-codespaces.md`, Abschnitt 12, und
`apps/api/scripts/createTestAccounts.ts`. Bricht bei
`NODE_ENV=production` außerhalb eines Codespace ab.

### Auth-/Einladungs-Endpunkte

| Methode & Pfad | Zweck | Berechtigung | Rate-Limit |
|---|---|---|---|
| `POST /auth/register` | Einladung einlösen (Token + Name + Passwort) | öffentlich, Token erforderlich | 20/Min |
| `POST /auth/login` | Login, liefert Access-/Refresh-Token | öffentlich | 5/Min je IP+E-Mail |
| `POST /auth/refresh` | Refresh Token einlösen (rotierend) | — | — |
| `POST /auth/logout` | Refresh Token invalidieren | — | — |
| `GET`/`PATCH /api/me` | Eigenes Profil lesen/ändern | eingeloggt | — |
| `POST /api/clubs` | Verein anlegen + erste Admin-Einladung | superadmin | — |
| `GET /api/clubs` | Alle Vereine auflisten | superadmin | — |
| `POST /api/invitations` | Trainer:in/Athlet:in einladen (admin), Admin einladen (superadmin) | admin, superadmin | — |
| `GET /api/invitations` | Eigene (admin) bzw. alle (superadmin) Einladungen auflisten | admin, superadmin | — |
| `DELETE /api/invitations/:id` | Einladung widerrufen | admin (eigener Verein), superadmin | — |
| `POST /api/invitations/preview` | Einladung vor Annahme einsehen (E-Mail/Rolle/Verein; Token im Request-Body) | öffentlich | 20/Min |

RS256-Schlüsselpaar: in `development`/`test` wird automatisch ein
Wegwerf-Schlüsselpaar pro Prozessstart erzeugt; in `production` **Pflicht**
über `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEY` (Erzeugung siehe `apps/api/.env.example`).

## Fachliches Datenmodell (Phase 2)

Vollständiges Prisma-Schema für alle in `apps/web/js/db.js` bereits
verwendeten Stores — Mapping siehe `docs/Plans/backend-plan.md`, Abschnitt 4:

| IndexedDB-Store (Frontend) | Prisma-Modell | Server-Tabelle |
|---|---|---|
| `groups` | `Group` | `groups` |
| `athletes` | `Athlete` | `athletes` |
| `competitions` | `Competition` | `competitions` |
| `entries` | `StartlistEntry` | `startlist_entries` |
| `results` | `Result` (inkl. optionaler `laps`-Rundenzeiten) | `results` |
| `exercises` | `Exercise` | `exercises` |
| `templates` | `Template` (Sets/Blöcke als `Json`) | `templates` |
| `plans` | `Plan` (Tage als `Json`) | `plans` |
| `sessions` | `TrainingSession` (Anwesenheit als `Json`) | `sessions` |
| `actionItems` | `ActionItem` | `action_items` |

Jedes Modell trägt `clubId` (Mandantenfähigkeit) und `deletedAt`
(Soft-Delete, von der Sync-API in Phase 3 genutzt). Client-generierte
UUIDs bleiben als Primärschlüssel erhalten.

**Gemeinsame Vertragsdefinition:** `packages/shared-types/src/entities.ts`
enthält für jedes Modell ein passendes Zod-Schema — inklusive einer
Registry `ENTITY_SCHEMAS` (SyncStore → Schema), die die Sync-API (Phase 3)
direkt nutzt, um eingehende Sync-Events generisch zu validieren, statt für
jeden Store einen eigenen Validierungspfad zu brauchen. Auf API-Seite
übernimmt `apps/api/src/db/entityRegistry.ts` dieselbe Rolle für die
Zuordnung SyncStore → Prisma-Delegate.

**Migrationen:** `apps/api/prisma/migrations/` enthält eine committete,
reviewbare Migrationshistorie (Code-Review, Befund W5) — zuvor lief sowohl
CI als auch jedes Deployment über `prisma db push`, das das Schema direkt
aus `schema.prisma` erzeugt, ohne Historie, ohne Review-Möglichkeit für
einzelne Schemaänderungen und ohne Rollback-Pfad. Eine künftige
Schemaänderung entsteht lokal per

```bash
cd apps/api
npm run prisma:migrate -- --name <kurze-beschreibung>
```

(erzeugt eine neue Datei unter `prisma/migrations/`, die committet wird);
CI (`.github/workflows/ci.yml`) und jedes Deployment
(`docs/deployment/*.md`) wenden die Historie stattdessen nicht-interaktiv
per `npx prisma migrate deploy` an.

**Seed-Daten:** `apps/api/prisma/seed.ts` spiegelt inhaltlich
`apps/web/js/seed.js` (ein Demo-Verein, sechs Athlet:innen, vier
Nutzer:innen inkl. Superadmin, Übungskatalog, zwei Vorlagen, ein
Trainingsplan, zwei Einheiten, drei Handlungsfelder, zwei Wettkämpfe).

> ⚠️ **Nur gegen eine leere Entwicklungsdatenbank ausführen — niemals auf
> einer Produktivinstanz.** Das Skript legt u. a. ein Superadmin-Konto an;
> gegen die falsche `DATABASE_URL` gelaufen, hebelt das die gesamte
> einladungsbasierte Registrierung aus. Es bricht daher bei
> `NODE_ENV=production` immer ab und verlangt zusätzlich eine explizite
> Bestätigung. Alle vier Demo-Konten teilen sich ein bei jedem Lauf neu
> zufällig erzeugtes Passwort, das ausschließlich in der Konsolenausgabe
> dieses einen Laufs erscheint (nicht im Quellcode).

```bash
SEED_CONFIRM=yes-demo-data npm run prisma:seed --workspace=apps/api
```

Die referenzielle Integrität der Demo-Daten (z. B. „jede Übungs-Referenz
in einer Vorlage zeigt auf eine existierende Übung") ist unabhängig von
einer Datenbank durch reine Unit-Tests abgedeckt
(`test/prisma/seedData.test.ts`) — `buildDemoData()` ist bewusst als reine
Funktion von der eigentlichen Prisma-Schreiblogik getrennt.

**Bewusst nicht Teil von Phase 2:** REST-/CRUD-Endpunkte für diese
Ressourcen (z. B. `/api/athletes`). Der primäre Schreibpfad ist laut Plan
die generische Sync-API (Phase 3); direkte Ressourcen-Endpunkte bleiben
optional und würden die Sync-Logik nicht berühren.

## Sync-API (Phase 3)

Generische Push/Pull-Synchronisierung über alle zehn fachlichen Stores
hinweg — kein separater Codepfad je Store:

| Endpunkt | Zweck |
|---|---|
| `POST /api/sync/push` | Lokale Änderungen hochladen (Idempotenz über Event-`id`, Payload-Validierung über `ENTITY_SCHEMAS`, Vereins-Scoping) |
| `GET /api/sync/pull` | Änderungen anderer Geräte/Nutzer:innen des eigenen Vereins abholen (paginiert, cursor-basiert) |

**Konfliktlogik** (`packages/sync-protocol`, bereits seit Phase 0 fertig):
last-write-wins für die meisten Stores, „nie überschreiben" (neuer
Datensatz mit neuer Server-id statt Überschreiben) für `results` — eine
Zeitmessung soll nie stillschweigend verschwinden. Nur `trainer`, `admin`
und `athlete` dürfen synchronisieren; `superadmin` wird abgewiesen (gehört
zu keinem Verein).

## DSGVO: Auskunft & Löschung (Art. 15 + 17)

Vervollständigt die bereits in Phase 1 vorbereitete Consent-Infrastruktur
(`consentGivenAt`/`consentVersion` auf `User`, `DataDeletionRequest`-Modell):

| Endpunkt | Zweck |
|---|---|
| `GET /api/me/export` | Recht auf Auskunft (Art. 15) — bündelt eigenes Profil + (falls verknüpft) Athletenprofil, Ergebnisse, Startlisteneinträge, Handlungsfelder, Anwesenheitseinträge als JSON |
| `DELETE /api/me` | Recht auf Löschung (Art. 17) — Body `{ currentPassword, code? \| recoveryCode? }` (Code nur bei aktiver Zwei-Faktor-Anmeldung, 5/Min je Token); sofortiger Soft-Delete + Widerruf aller Sitzungen, liefert das Datum der endgültigen Löschung (`purgeAfter`) |

**Zweistufiger Löschprozess:**
1. `DELETE /api/me` löst sofort einen Soft-Delete aus (Konto + verknüpfte
   fachliche Daten bekommen `deletedAt` gesetzt, alle Refresh Tokens werden
   widerrufen) und legt einen `DataDeletionRequest` mit `purgeAfter` an
   (Standard: 30 Tage, konfigurierbar über `DATA_ERASURE_RETENTION_DAYS`).
2. Der tägliche Job `purge-deleted-data` des integrierten Schedulers (siehe
   „Hintergrundjobs" unten) führt den endgültigen, unwiderruflichen
   Hard-Purge aus, sobald `purgeAfter` erreicht ist. Löscht dabei: RefreshTokens, (falls verknüpft) Athletenprofil samt
   Ergebnissen/Startlisteneinträgen/Handlungsfeldern, entfernt die
   Anwesenheits-Einträge dieser Person aus den JSON-Anwesenheitslisten
   aller Trainingseinheiten des Vereins, und zuletzt den `User`-Datensatz
   selbst (per `onDelete: Cascade` verschwindet der `DataDeletionRequest`
   damit automatisch mit).

**Grenzfall „Gerät war länger offline als die Aufbewahrungsfrist" — zwei
Verbesserungen:**

1. **Tombstones** (`SyncTombstone`-Modell): Bevor der Purge-Job eine Zeile
   unwiderruflich löscht, legt er eine schlanke Löschmarkierung an (nur
   `clubId`/`store`/`entityId`/`deletedAt`, keine Personendaten, bewusst
   ohne Fremdschlüssel-Beziehung). `GET /api/sync/pull` (siehe
   `sync.gateway.ts`) meldet Löschungen jetzt auch anhand dieser
   Tombstones — so erfährt ein Gerät, das während der **gesamten**
   Aufbewahrungsfrist nie online war, trotzdem noch von der Löschung,
   obwohl die eigentliche Zeile physisch längst weg ist.
2. **Verständliche Fehlermeldung statt roher Datenbank-Fehler:** Versucht
   ein solches Gerät danach trotzdem, einen neuen Datensatz für die
   endgültig gelöschte Person zu pushen, scheitert das an der
   Datenbank-Fremdschlüsselbeziehung (Prisma-Fehlercode `P2003`).
   `sync.service.ts`s `describeSyncError()` erkennt das gezielt und liefert
   eine klare Meldung („… existiert nicht mehr …") statt der rohen
   Postgres-Fehlermeldung.

**Sync-Bookkeeping-Bereinigung:** derselbe tägliche Job
(`purge-deleted-data`) entfernt zusätzlich veraltete Zeilen aus zwei intern
buchführenden Tabellen, die sonst unbegrenzt wachsen würden — `SyncedEvent`
(Idempotenz-Ledger für `POST /api/sync/push`, Standard 90 Tage, über
`SYNC_EVENT_RETENTION_DAYS` konfigurierbar) und `SyncTombstone` (siehe
oben, Standard 180 Tage, über `SYNC_TOMBSTONE_RETENTION_DAYS`
konfigurierbar — deutlich großzügiger, da eine Löschmarkierung erst
verschwinden darf, sobald jedes Gerät seinen Sync-Cursor darüber hinaus
vorangetrieben hat).

**Frontend:** „Mein Profil" ruft beide Endpunkte direkt auf. Der
Export-Button fällt bei nicht erreichbarem Server auf einen Export der
lokal zwischengespeicherten Daten zurück (mit entsprechendem Hinweis); der
Lösch-Button verlangt eine erfolgreiche Server-Antwort, bevor der lokale
Cache aufgeräumt wird — ein fehlgeschlagener Serveraufruf darf nie dazu
führen, dass nur lokal etwas verschwindet, während das Konto serverseitig
unverändert weiterbesteht.

## Hintergrundjobs (integrierter Scheduler)

Der API-Prozess führt drei Hintergrundjobs selbst aus
(`apps/api/src/jobs/scheduler/`) — ein Cronjob ist nicht nötig:

| Job | Zeitplan | Aufgabe |
|---|---|---|
| `purge-deleted-data` | täglich ab 02:00 UTC | DSGVO-Hard-Purge (siehe oben), Sync-Bookkeeping- und Audit-Log-Bereinigung |
| `notify-expiring-qualifications` | täglich ab 03:00 UTC | Ablauf-Erinnerungen für Qualifikationen |
| `notify-upcoming-sessions` | alle 6 Stunden | Push-Erinnerungen an bevorstehende Trainingseinheiten |

- **Fälligkeit statt Uhrzeit-Trigger:** alle `JOB_SCHEDULER_TICK_SECONDS`
  (Standard 300) prüft der Scheduler, ob ein Job fällig ist. Ein
  verpasster Termin (Server aus, Neustart) wird dadurch nachgeholt.
- **Sperre über die Datenbank** (Tabelle `scheduled_job_states`): mehrere
  API-Instanzen und zusätzlich noch eingerichtete Cronjobs führen einen Job
  nie gleichzeitig aus. Ein abgestürzter Lauf gibt die Sperre nach einer
  Stunde frei und wird dann nachgeholt.
- **Status:** `GET /api/admin/jobs` (nur superadmin) liefert letzten Lauf,
  Ergebnis-Zähler, Fehler und nächsten Termin je Job — angezeigt in der
  Superadmin-Oberfläche (`/admin`) und in der Nutzerverwaltung (Reiter
  „Hintergrundjobs"). Der öffentliche `GET /health` meldet nur
  `"jobs": "ok" | "stale" | "unknown"`.
- **Manuell ausführen:** `npm run purge-deleted-data`,
  `npm run notify-expiring-qualifications`, `npm run notify-upcoming-sessions`
  (im Ordner `apps/api`) — unter derselben Sperre, erscheinen im Status.
- **Abschalten:** `JOB_SCHEDULER_ENABLED=false`. Dann müssen die Jobs per
  Cron laufen (`docs/deployment/deployment.md`, Abschnitt 12.4) — sonst
  bleiben zur Löschung vorgemerkte Konten dauerhaft im Soft-Delete-Zustand.

## DSGVO: Rechtliche Vereinsangaben (Impressum & Datenschutzhinweis)

Ergänzt die Selbstauskunft/Löschung oben um die **Anbieterkennzeichnung**:
jeder Verein ist laut eigenem Datenschutzhinweis selbst datenschutzrechtlich
Verantwortlicher, daher werden Impressum (§ 5 DDG) und Datenschutz-Kontakt
(Art. 13 DSGVO) jetzt **pro Verein** gepflegt statt als eine für alle Vereine
identische Platzhalterseite. Details, Geltungsbereich (aktuell nur
deutsches Recht) und der dokumentierte Folgeaufwand für weitere
Rechtsordnungen: `docs/Plans/club-legal-info-plan.md`.

| Endpunkt | Zweck |
|---|---|
| `GET /api/clubs/:id/legal-info` | Angaben abrufen — jede Rolle des eigenen Vereins, Superadmin für jeden Verein |
| `PATCH /api/clubs/:id/legal-info` | Angaben ändern — nur admin (eigener Verein) oder superadmin |

Die Vorab-Anzeige ohne Login (`authScreens.js`) bleibt bewusst generisch —
vor der Anmeldung ist der Verein der besuchenden Person noch nicht bekannt.

## Frontend-Integration (Phase 4)

`apps/web` ist jetzt vollständig mit `apps/api` verbunden:

- **`js/apiClient.js`** — einziger Ort für HTTP-Aufrufe ans Backend.
  **Bewusst vollständig cookie-frei:** `/auth/login`, `/auth/register` und
  `/auth/refresh` liefern Access- und Refresh-Token direkt im JSON-Body
  zurück (kein `Set-Cookie`, kein `@fastify/cookie` im Backend); das
  Access Token bleibt nur im Speicher (Modulvariable, mindert XSS-Risiko),
  das Refresh Token wird in `localStorage` persistiert
  (`getStoredRefreshToken()`/`setTokens()`/`clearTokens()`), damit
  `restoreSession()` die Sitzung nach einem Seiten-Reload wiederherstellen
  kann. Automatisches Refresh+Retry bei 401. API-Basis-URL überschreibbar
  für lokale Entwicklung: `localStorage.setItem('lane1-api-base-url', 'http://localhost:3000')`.
- **`js/state.js`** — echte Sitzung statt lokalem Profil-Umschalter:
  `login()`, `acceptInvitation()`, `logout()`, `restoreSession()`.
- **`js/modules/authScreens.js`** — Login-Bildschirm (E-Mail/Passwort +
  DSGVO-Einwilligungs-Checkbox, Pflichtfeld gemäß Backend) sowie die
  Einladungsannahme (`#/accept-invite/<token>` — zeigt Rolle/Verein aus
  `POST /api/invitations/preview` mit dem Token im Body, danach
  Name+Passwort+Einwilligung).
- **`js/syncClient.js`** — löst die frühere Simulation in
  `modules/syncQueue.js` ab: `push()`/`pull()` gegen die echte Sync-API.
  **Wichtiger Bugfix während der Umsetzung:** `pull()` schreibt eingehende
  Änderungen über neue `putWithoutSync()`/`removeWithoutSync()`-Funktionen
  in `db.js`, NICHT über die normalen `put()`/`remove()` — sonst hätte
  jede vom Server abgeholte Änderung sofort wieder ein neues lokales
  Outbox-Event erzeugt (Endlosschleife aus Push/Pull).
- **`js/modules/userManagement.js`** — ruft jetzt `POST/GET /api/clubs`
  und `POST/GET/DELETE /api/invitations` echt auf, statt den Ablauf nur
  lokal zu simulieren.
- **`js/seed.js`** — lokale Fake-Konten (users/clubs/invitations) werden
  nicht mehr geseedet, da Login jetzt ein echtes Backend-Konto braucht;
  fachliche Demo-Daten (Athlet:innen, Wettkämpfe, …) bleiben als
  Offline-Cache-Inhalt bestehen.

Alle drei Verifikationsschritte (Login-Fluss, Einladungsannahme-Fluss,
Push/Pull-Rundlauf) wurden mit einer echten DOM-Simulation
(jsdom + fake-indexeddb + gemocktem `fetch`) end-to-end getestet.

## Bestehende Vereinsmitglieder anzeigen (`GET /api/users`)

`GET /api/users?clubId=<uuid>` — nur `admin`/`superadmin`. Liefert alle
aktiven (nicht gelöschten) Mitglieder eines Vereins, serverseitig sortiert
nach Rollen-Hierarchie (admin → trainer → athlete) und danach nach Namen.
Ein `admin`-Konto sieht immer den eigenen Verein (eine mitgeschickte
abweichende `clubId` wird ignoriert, analog zu `POST /api/invitations`);
ein `superadmin`-Konto gehört zu keinem Verein und muss `clubId` daher
explizit angeben (sonst `400`).

**Frontend:** Im Modul „Nutzerverwaltung" zeigt ein `admin`-Konto seinen
Verein automatisch inline an (Abschnitt „Bestehende Nutzer:innen",
gruppiert nach Rolle); ein `superadmin`-Konto sieht diese Ansicht je
Verein über einen Button „Mitglieder anzeigen" in der Vereinsliste.

## Superadmin-Oberfläche unter „/admin"

Eigenständige, **nur online verfügbare** Oberfläche unter `apps/web/admin/`
— bewusst getrennt vom normalen, offline-first App-Shell:

- **`admin/index.html` + `admin/admin.js`** — eigenständiges Skript, das
  nur wiederverwendet, was KEINE IndexedDB-Abhängigkeit hat
  (`apiClient.js`, `utils.js`, `i18n.js`). Registriert keinen eigenen
  Service Worker.
- **`sw.js`** wurde so angepasst, dass Anfragen unter `/admin/*` **nie**
  aus dem Cache bedient, **nie** selbst zwischengespeichert werden und bei
  einem Netzwerkfehler **nicht** auf das gecachte Haupt-App-Shell
  zurückfallen — sonst hätte der root-registrierte Service Worker des
  Hauptsystems `/admin` automatisch mit im Geltungsbereich gehabt.
- **Nur Superadmin-Login:** Meldet sich ein Konto mit einer anderen Rolle
  an, wird sofort wieder abgemeldet und eine klare Fehlermeldung gezeigt.
- **Vereine anlegen** (`POST /api/clubs`) — löst jetzt einen **echten
  E-Mail-Versand** der Einladung aus (siehe unten), nicht mehr nur einen
  anzuzeigenden Link.
- **Vereinsübersicht** (`GET /api/clubs`) zeigt je Verein die Anzahl
  aktiver Admins, Trainer:innen und Athlet:innen.

**Einladungs-E-Mail-Versand** (`apps/api/src/mail/mailer.ts`):
Repository-Pattern wie überall im Backend — `SmtpMailSender` (nodemailer)
für den echten Versand, `ConsoleMailSender` als Ausweichlösung, wenn kein
SMTP konfiguriert ist (protokolliert die Einladung samt Link statt eines
Absturzes — praktisch für lokale Entwicklung/Demo), `InMemoryMailSender`
für Tests. Konfiguration über `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/
`SMTP_PASSWORD`/`SMTP_FROM_EMAIL`/`SMTP_FROM_NAME` sowie
`FRONTEND_BASE_URL` (Basis-URL für den Einladungslink in der E-Mail) —
siehe `.env.example`.

**Mitgliederzahlen je Verein**: `GET /api/clubs` liefert jetzt zusätzlich
`memberCounts: { admin, trainer, athlete }` — ermittelt per
`prisma.user.groupBy()`, zählt nur aktive (nicht gelöschte) Konten.

## Demo ohne Backend unter `demo.html`

`apps/web/demo.html` — eigener Einstiegspunkt neben `index.html`, der die
**gleichen Fachmodule** (`js/modules/*.js`) über denselben Router nutzt,
aber **ganz ohne** `apps/api` läuft:

- **Drei feste Konten** statt Login: Sabine Reuter (Trainerin), Maya
  Vogel (Athletin) und Katrin Berger (Administratorin), umschaltbar über
  ein Dropdown direkt neben der Sprachauswahl in der Kopfzeile
  (`js/demoMode.js`: `DEMO_USERS`, `js/state.js`: `loginDemo()` —
  übernimmt eines der drei Objekte 1:1 als "aktuellen Nutzer", ganz ohne
  HTTP-Aufruf).
- **Vollständig isolierte Datenhaltung:** `js/db.js` öffnet für `demo.html`
  eine eigene IndexedDB-Datenbank (`lane1-demo-db` statt `lane1-db`) —
  erkannt über `js/demoMode.js`: `IS_DEMO` (Pfadprüfung auf `demo.html`).
  Dadurch kann die Demo weder bereits synchronisierte Daten eines echten
  Kontos sehen, noch bleiben nach einem echten Login jemals Demo-Daten
  zurück — beide Datenbanken existieren unabhängig nebeneinander im
  selben Origin, es gibt schlicht nichts zu vermischen oder aufzuräumen.
- **Feste `clubId`** `'0'` (`js/demoMode.js`: `DEMO_CLUB_ID`) auf jedem
  geseedeten sowie jedem in der Demo neu angelegten Datensatz (via
  `db.js: put()`, wie im echten Betrieb), um Demo-Daten eindeutig zu
  kennzeichnen. Bewusst ein String statt der Zahl `0` — als Zahl würde die
  bestehende `if (clubId)`-Prüfung in `put()` sie als "keine clubId"
  werten.
- **Sync-Warteschlange nicht funktional:** `js/modules/syncQueue.js`
  bricht "Jetzt synchronisieren" im Demo-Modus vor jedem Netzwerkaufruf ab
  und zeigt stattdessen einen Hinweis — alle Daten bleiben ausschließlich
  lokal in diesem Browser.
- **`js/demoSeed.js`** — Beispieldaten (Gruppen, Athlet:innen inkl. Maya
  Vogels verknüpftem Athletenprofil, Wettkämpfe, Zeiten, Übungen,
  Vorlagen, ein Trainingsplan, Einheiten, Handlungsfelder), analog zu
  `js/seed.js`, aber mit fester `clubId` und ohne dessen
  Aufräum-/Marker-Logik, die dort nur für den (in der Demo unmöglichen)
  Fall gebraucht wird, dass sich anschließend ein echtes Konto anmeldet.
- **`js/app-demo.js`** — eigener, schlanker Bootstrap statt `js/app.js`:
  registriert dieselben Module, aber ohne Login-Bildschirm und ohne
  automatische Hintergrund-Synchronisation.

## Build

```bash
npm run build      # baut alle Workspaces (packages zuerst, dann apps/api)
```

## Nächste Schritte

Phasen 0–4 des Plans (`docs/Plans/backend-plan.md`, Abschnitt 11) sind
umgesetzt, ebenso die DSGVO-Auskunfts-/Löschfunktion (Art. 15 + 17) und
`GET /api/users`. Es verbleiben: Phase 5 (weitere Sicherheitshärtung &
Tests, siehe „Bekannte offene Punkte" oben) und Phase 6 (optionale
Erweiterungen, z. B. Echtzeit-Sync).

Für die Veröffentlichung auf einem Hetzner-Server siehe die separat
erstellte `docs/deployment/deployment.md` (sowie die Varianten für andere Umgebungen:
`docs/deployment/deployment-netcup.md`, `docs/deployment/deployment-ovhcloud.md`,
`docs/deployment/deployment-raspberry-pi.md`,
`docs/deployment/deployment-macos.md`, `docs/deployment/deployment-github-codespaces.md`).
