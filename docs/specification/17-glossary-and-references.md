# 17. Glossary and References

## 17.1 Glossary

| Term | German (UI/code) | Meaning |
|---|---|---|
| Club | Verein | Tenant; all domain data belongs to exactly one club (`clubId`). |
| Superadmin | Superadministrator:in | Platform operator account outside any club. |
| Admin | Admin | Club administrator (management, not training). |
| Trainer / coach | Trainer:in | Plans and runs training and competitions. |
| Athlete | Athlet:in | Swimmer; may have an account linked to an athlete profile. |
| Athlete profile | Athletenprofil | Master data record (`Athlete`), may exist without an account (`accountMode = managed`). |
| Referee | Kampfrichter:in | Official at competitions; module `kampfrichter`. |
| Parent | Erziehungsberechtigte:r | Guardian with read-only access to linked children. |
| Group | Gruppe / Trainingsgruppe | Training group with responsible trainers. |
| Module package | Modul / Paket | Bookable feature set per club (`MODULE_PACKAGES`). |
| Plan | Trainingsplan | Weekly plan of training days for a group. |
| Set | Satz | Plain set: distance × repetitions with intensity and rest. |
| Repeat block | Wiederholungsblock | Group of sets repeated n times. |
| Section | Abschnitt | Headed part of a training day (e.g. warm-up). |
| Template | Vorlage | Reusable training session. |
| Section template | Abschnitts-Vorlage | Reusable section. |
| Exercise catalogue | Übungskatalog | Library of exercises. |
| Plan cycle | Vorlagen-Zyklus | Multi-week sequence of templates applied to a group. |
| Training mode | Trainingsmodus | Pool-deck mode stepping through a plan. |
| Session | Trainingseinheit / Einheit | Recorded training occurrence with attendance. |
| RPE | RPE (empfundene Belastung) | Rating of perceived exertion, 1–10. |
| Action item | Handlungsfeld | Documented observation/development goal per athlete. |
| CSV export | CSV-Export | Client-side download of results or attendance as a spreadsheet file (FR-146). |
| Formula injection | — | Spreadsheet evaluating a cell that starts with `=`, `+`, `-`, `@` as a formula; neutralised by BR-035. |
| BOM | — | UTF-8 byte order mark at file start; makes Excel read umlauts correctly. |
| Competition | Wettkampf | Swim meet. |
| Start list entry | Startlisten-Eintrag / Meldung | Athlete entered in an event (heat, lane, seed time). |
| Entry deadline | Meldeschluss | External deadline for entries. |
| Selection deadline | Interne Startauswahl | Internal deadline for choosing starts. |
| Required time | Pflichtzeit / Normzeit | Qualifying time needed to enter an event. |
| Required-time set | Normtabelle | Reusable table of required times. |
| Qualifying window | Nachweiszeitraum | Period (and course) in which a result counts for a required time. |
| JG / AL | Jahrgang / Altersklasse | Age class by birth year / by age in competition year. |
| Live mode | Wettkampfmodus | Pool-deck mode for heats with stopwatches. |
| PB | Bestzeit | Personal best. |
| LCM / SCM | Langbahn 50 m / Kurzbahn 25 m | Pool course. |
| Result status OK/DS/NA/AB/AU/ZU | gültig / disqualifiziert / nicht angetreten / abgemeldet / aufgegeben / Zeitüberschreitung | DSV result statuses. |
| DSV7 / DSV8 | DSV-Format | German Swimming Federation file formats for definitions and results. |
| Lenex | Lenex | XML-based international swimming data format (not yet supported). |
| Qualification | Qualifikation | Licence/certificate with expiry (e.g. trainer licence, lifeguard). |
| Announcement | Ankündigung | Organisational message to group/club. |
| Season planning entry | Kalendereintrag / Saisonplanung | Holidays, closures, camps, recurring training slots. |
| View | Ansicht | Task-oriented navigation bundle. |
| Sync queue / outbox | Sync-Warteschlange | Local queue of unsynchronised changes. |
| Tombstone | Löschmarkierung | Minimal record of a hard deletion for sync. |
| Ledger | Idempotenz-Ledger (`synced_events`) | Applied event IDs to make push idempotent. |
| LWW | last-write-wins | Conflict strategy: newer server state rejects older event. |
| Never-overwrite | nie überschreiben | Conflict strategy for results: insert as new. |
| Soft delete | Soft-Delete | Mark `deletedAt` instead of removing. |
| Purge | endgültige Löschung | Hard deletion after retention. |
| Audit log | Audit-Log | Read-only log of security-relevant actions. |
| MFA / TOTP | Zwei-Faktor-Anmeldung | Time-based one-time password second factor. |
| Recovery code | Wiederherstellungscode | One-time fallback code for MFA. |
| Imprint | Impressum | Legally required provider identification (§ 5 DDG). |
| DPO | Datenschutzbeauftragte:r | Data protection officer. |

## 17.2 References

| Ref | Document | Use |
|---|---|---|
| R-01 | `README.md` (root) | Overview, central building blocks, endpoints, tests, jobs |
| R-02 | `docs/handbuch.md` | Functional handbook (German), scope and "not implemented" list |
| R-03 | `docs/rollenhandbuch.html` | Role handbook |
| R-04 | `docs/Plans/backend-plan.md` | Backend architecture, sync design, load test results |
| R-05 | `docs/Plans/*.md` (10 further plans) | Feature designs: legal info, MFA, required times, DSV import, qualifications, club admin phase 3, pool length, training planning phase 1, referees, phase 2 |
| R-06 | `docs/deployment/*.md` | Operation guides for six targets |
| R-07 | `docs/reviews-handled/*.md` | Security and code reviews with handled findings |
| R-08 | `docs/future-features-brainstorm.md`, `docs/todo.md` | Backlog ideas |
| R-09 | `apps/api/prisma/schema.prisma`, `migrations/` | Physical data model |
| R-10 | `packages/shared-types/src/*.ts` | Contracts (schemas, roles, modules) |
| R-11 | `packages/sync-protocol/src/conflictResolution.ts` | Conflict strategies |
| R-12 | `.github/workflows/ci.yml` | Quality gates |
| R-13 | RFC 6238 (TOTP), RFC 7519 (JWT), Web Push (RFC 8030/8291/8292), GDPR (EU 2016/679), DDG § 5 | External standards |
