// Generische Push/Pull-Sync-API: kein separater Codepfad je fachlichem
// Store, sondern Validierung über ENTITY_SCHEMAS[store]
// (packages/shared-types), Konfliktentscheidung über resolveConflict()
// (packages/sync-protocol) und Anwenden über den generischen SyncGateway.
//
// Diese Datei enthält nur push()/pull() selbst; Rechte-Matrix,
// Fremdschlüsselprüfung, Athlet:innen-Redaktion, Pagination und
// Fehlerübersetzung liegen in den fünf sync.*.ts-Modulen unten.
import { randomUUID } from 'node:crypto';
import {
  SyncEventSchema,
  ENTITY_SCHEMAS,
  ENTITY_STORE_NAMES,
  type SyncEvent,
  type SyncEventResult,
  type SyncChange,
  type EntityStoreName,
  type Role,
} from '@lane1/shared-types';
import { resolveConflict, strategyForStore } from '@lane1/sync-protocol';
import type { SyncGateway, SyncRecord } from './sync.gateway.js';
import { isKnownStore, canRead, canWrite, isAthleteScoped } from './sync.permissions.js';
import { assertForeignKeysWithinClub, FOREIGN_ENTITY_ERROR_CODE } from './sync.foreignKeys.js';
import { scopeChangeForAthlete } from './sync.athleteScope.js';
import { assertCommentWrite, isCommentReadable, stripLegacyEmbeddedComments, COMMENT_NOT_PERMITTED_CODE } from './sync.comments.js';
import { PULL_PAGE_SIZE, PULL_SETTLE_MS, PULL_TIE_SAFETY_LIMIT, splitAtSafeTimestampBoundary } from './sync.pagination.js';
import { describeSyncError } from './sync.errors.js';

export interface SyncRequester {
  // User-ID der anfragenden Person (request.user.sub), gebraucht für die
  // Autor:innen-Prüfung im Store "comments" (sync.comments.ts) und bei
  // Ankündigungen.
  userId: string;
  clubId: string; // Superadmin (clubId: null) darf nicht synchronisieren — siehe sync.route.ts (requireAnyRole).
  // Für die Rollen-Scopierung unten — clubId allein reicht nicht: ein
  // Athlet:innen-Konto darf zwar denselben Verein sehen wie
  // Trainer:innen/Admins, aber nicht dieselbe Datentiefe (siehe
  // sync.permissions.ts: STORE_PERMISSIONS-Kommentar). Ein Konto kann
  // mehrere Rollen gleichzeitig haben (docs/Plans/kampfrichter-modul-plan.md,
  // Abschnitt 1) — canRead()/canWrite()/isAthleteScoped() werten die
  // gesamte Menge aus, nicht nur einen Einzelwert.
  roles: readonly Role[];
  athleteId: string | null;
  // Modul-Pakete des Vereins (packages/shared-types/src/modules.ts:
  // MODULE_PACKAGES) — von sync.route.ts EINMAL pro Request per Club-
  // Lookup geladen, hier nur konsumiert (siehe canRead()/canWrite() in
  // sync.permissions.ts: zusätzlich zur Rollen-Prüfung erforderlich).
  enabledModules: readonly string[];
}

// ---- push(): Guard-Kette --------------------------------------------------
//
// Die ersten sieben Prüfstufen von push() als PUSH_GUARDS: einzeln benannte,
// einzeln testbare Funktionen mit der Signatur
// `(ctx) => SyncEventResult | null`. `null` heißt "durchgereicht", jeder
// andere Rückgabewert beendet die Verarbeitung DIESES Events sofort mit
// genau diesem Ergebnis — ob Erfolg (Idempotenz-Fast-Path) oder Fehler
// spielt für den Abbruch keine Rolle. Die achte Stufe (Konfliktentscheidung
// und Schreibzweig) bleibt in push() selbst.
//
// Jede Stufe legt ihr Zwischenergebnis in `ctx` ab und darf sich darauf
// verlassen, dass die vorherigen Stufen ihre Felder gesetzt haben: die
// Reihenfolge des Arrays unten ist verbindlich und selbst
// sicherheitsrelevant (siehe requireForeignKeysWithinClub).
interface PushCtx {
  readonly requester: SyncRequester;
  readonly gateway: SyncGateway;
  readonly raw: unknown;
  // Eine für den gesamten push()-Aufruf gemeinsame Instanz, einmalig vorab
  // für den ganzen Batch geladen, statt eines DB-Zugriffs je Event. Wird nach
  // jeder angewendeten Schreibung um die event.id ergänzt, damit auch eine
  // doppelte event.id INNERHALB desselben Batches erkannt wird.
  readonly processedEventIds: Set<string>;
  event?: SyncEvent;
  store?: EntityStoreName;
  validatedPayload?: Record<string, unknown> | null;
}

type PushGuard = (ctx: PushCtx) => Promise<SyncEventResult | null> | SyncEventResult | null;

// Stufe 1. push() nimmt `unknown[]`, nicht `SyncEvent[]`: die Route prüft nur
// die Array-Länge, die strukturelle Prüfung jedes Events passiert erst hier.
// Ein fehlerhaftes Event scheitert dadurch nur selbst, statt den ganzen Batch
// mit 400 abzulehnen.
function parseEvent(ctx: PushCtx): SyncEventResult | null {
  const parsed = SyncEventSchema.safeParse(ctx.raw);
  if (!parsed.success) {
    return { eventId: (ctx.raw as { id?: string })?.id ?? 'unknown', status: 'error', message: 'Event-Struktur ungültig.', code: 'invalid_event' };
  }
  ctx.event = parsed.data;
  return null;
}

// Stufe 2: "store" ist laut SyncEventSchema nur als der breitere Wire-Typ
// `SyncStore` geprüft (der zusätzlich "users" kennt, siehe
// isKnownStore()-Kommentar in sync.permissions.ts — Nutzerverwaltung läuft
// über eigene REST-Endpunkte, nicht über diese generische Sync-API). Ohne
// diesen Guard würde ein Event mit einem solchen, hier unbekannten Store
// weiter unten bei `ENTITY_SCHEMAS[store]` auf ein fehlendes Schema
// treffen und die gesamte Anfrage mit einer rohen TypeError abbrechen,
// statt als reguläres "error"-Ergebnis für genau dieses Event gemeldet zu
// werden.
function requireKnownStore(ctx: PushCtx): SyncEventResult | null {
  const event = ctx.event!;
  if (!isKnownStore(event.store)) {
    return { eventId: event.id, status: 'error', message: `Unbekannter Store "${event.store}".`, code: 'unknown_store' };
  }
  ctx.store = event.store;
  return null;
}

// Stufe 3: Rollen-Scopierung (siehe sync.permissions.ts: STORE_PERMISSIONS):
// unabhängig von action (create/update/delete) und unabhängig davon, ob
// der Datensatz der anfragenden Person selbst "gehört" — wer für einen
// Store laut Tabelle nicht schreiben darf, kommt hier gar nicht erst
// weiter. Für die betroffenen Stores bietet das Frontend ohnehin keine
// Schreib-UI für diese Rolle; dieser Guard schließt lediglich die
// serverseitige Lücke.
function requireWritePermission(ctx: PushCtx): SyncEventResult | null {
  const event = ctx.event!;
  const store = ctx.store!;
  if (!canWrite(store, ctx.requester.roles, ctx.requester.enabledModules)) {
    return { eventId: event.id, status: 'error', message: `Keine der Rollen [${ctx.requester.roles.join(', ')}] darf den Store "${store}" verändern.`, code: 'write_not_permitted' };
  }
  return null;
}

// Stufe 4: Idempotenz-FAST-PATH — bereits verarbeitete Events werden als
// "applied" gemeldet (nicht als Fehler), damit ein Client, der wegen eines
// Verbindungsabbruchs dieselbe Antwort nicht sah, beim erneuten Senden ein
// konsistentes Ergebnis bekommt.
//
// Prüft synchron gegen ctx.processedEventIds, das push() vorab per
// findProcessedEventIds() für den ganzen Batch lädt — clubId-gescoped, damit
// eine fremde, erratene Event-ID die korrekte Antwort bekommt statt eines
// wirkungslosen "applied".
//
// Bewusst nur ein FAST-PATH: ein Check-then-Act ohne Sperre, den zwei
// gleichzeitige push()-Aufrufe mit je eigener Menge beide passieren können.
// Er spart im Normalfall die nachfolgenden Guards und den
// Transaktionsversuch. Die nebenläufigkeitssichere Garantie liefert erst
// applyAndMarkProcessed(), das Datenänderung und Ledger-Eintrag atomar
// zusammenfasst.
function shortCircuitIfProcessed(ctx: PushCtx): SyncEventResult | null {
  const event = ctx.event!;
  if (ctx.processedEventIds.has(event.id)) {
    return { eventId: event.id, status: 'applied' };
  }
  return null;
}

// Stufe 5: Payload-Validierung (nur bei create/update — delete hat kein
// Payload). WICHTIG: `ctx.validatedPayload` (das Ergebnis von Zods
// .strict()-Parsing) wird ab hier für ALLES verwendet — die clubId-Prüfung,
// die Fremdschlüsselprüfung, die Konfliktentscheidung und vor allem die
// eigentlichen create()/update()-Aufrufe in push() unten. Der rohe
// `event.payload` wird NICHT mehr an das Gateway durchgereicht: Da die
// Entity-Schemas jetzt `.strict()` sind, würde Zod zusätzliche, im Schema
// nicht vorgesehene Felder (z. B. "deletedAt", das kein Zod-Feld ist, aber
// eine echte Prisma-Spalte) zwar ablehnen — das nützt aber nichts, wenn
// hinterher trotzdem der ungeprüfte Rohwert an Prisma weitergereicht wird.
// Erst die Verwendung von ctx.validatedPayload schließt das
// Mass-Assignment-Risiko tatsächlich.
function validatePayload(ctx: PushCtx): SyncEventResult | null {
  const event = ctx.event!;
  const store = ctx.store!;
  if (event.action === 'delete') {
    ctx.validatedPayload = null;
    return null;
  }
  const entitySchema = ENTITY_SCHEMAS[store];
  const parsedPayload = entitySchema.safeParse(stripLegacyEmbeddedComments(store, event.payload));
  if (!parsedPayload.success) {
    return { eventId: event.id, status: 'error', message: `Payload entspricht nicht dem Schema für "${store}".`, code: 'invalid_payload' };
  }
  // "createdAt"/"updatedAt" sind im Entity-Schema Pflichtfelder (siehe
  // packages/shared-types/src/entities.ts) — der CLIENT setzt sie beim
  // lokalen Anlegen/Ändern (apps/web/js/db.js: put()) und schickt sie mit.
  // Würden sie unverändert an create()/update() weitergereicht, bestimmte
  // die lokale Client-Uhr (nicht der Server) den Zeitpunkt, der
  // gleichzeitig als PULL-Sync-Cursor dient (siehe pull() unten,
  // listChangedSince()) — eine vor- oder zurückgestellte Client-Uhr ließe
  // einen Datensatz entweder permanent als "neuester Stand" erscheinen
  // oder ihn für andere Geräte, deren Cursor bereits dahinter liegt,
  // dauerhaft unsichtbar bleiben (stiller Datenverlust). Beide Felder
  // werden daher entfernt, BEVOR der Payload für irgendetwas (clubId-
  // Prüfung, Fremdschlüssel-Prüfung, create()/update()) verwendet wird —
  // Prismas `@default(now())` bzw. `@updatedAt` (siehe schema.prisma)
  // setzen sie serverseitig sowohl bei create() als auch bei update()
  // automatisch.
  const { createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = parsedPayload.data as Record<string, unknown>;
  // Die Payload-id muss den Datensatz bezeichnen, auf den sich das Event
  // bezieht. Sonst änderte ein update auf entityId X per `data.id = Y` den
  // Primärschlüssel von X (andere Geräte behielten X als Geisterkopie), und
  // die Eigentums-/Autor:innen-Prüfungen, die `existing` über entityId laden,
  // bewerteten eine andere Zeile als die geschriebene.
  if (rest.id !== event.entityId) {
    return { eventId: event.id, status: 'error', message: 'Payload-id stimmt nicht mit der entityId des Events überein.', code: 'invalid_payload' };
  }
  ctx.validatedPayload = rest;
  return null;
}

// Stufe 6: Vereins-Scoping — ein Event darf nur Daten des eigenen Vereins
// betreffen — verhindert, dass ein manipulierter Client Daten eines
// fremden Vereins schreibt/löscht.
function requireOwnClub(ctx: PushCtx): SyncEventResult | null {
  const event = ctx.event!;
  if (event.action === 'delete') return null;
  const payloadClubId = (ctx.validatedPayload as { clubId?: string } | null)?.clubId;
  if (payloadClubId !== ctx.requester.clubId) {
    return { eventId: event.id, status: 'error', message: 'clubId des Events stimmt nicht mit dem eigenen Verein überein.', code: 'club_mismatch' };
  }
  return null;
}

// Stufe 7: Fremdschlüssel-Eigentümerprüfung (siehe sync.foreignKeys.ts).
// WICHTIG — Reihenfolge: erst NACH requireOwnClub (Stufe 6, prüft die
// clubId des Top-Level-Datensatzes), aber VOR jedem Lese-/Schreibzugriff
// in push() unten, der referenzierte IDs verwenden würde — ein Event mit
// einer clubId-fremden Referenz (z. B. athleteId eines fremden Vereins)
// wird komplett zurückgewiesen, statt teilweise angewendet zu werden.
// Diese Reihenfolge ist jetzt durch die Position in PUSH_GUARDS unten
// kodiert, nicht mehr nur durch Zeilenreihenfolge in einer Schleife.
async function requireForeignKeysWithinClub(ctx: PushCtx): Promise<SyncEventResult | null> {
  const event = ctx.event!;
  const store = ctx.store!;
  if (event.action === 'delete') return null;
  const fkError = await assertForeignKeysWithinClub(ctx.gateway, store, ctx.validatedPayload as Record<string, unknown>, ctx.requester.clubId);
  if (fkError) {
    return { eventId: event.id, status: 'error', message: fkError, code: FOREIGN_ENTITY_ERROR_CODE };
  }
  return null;
}

const PUSH_GUARDS: PushGuard[] = [
  parseEvent,
  requireKnownStore,
  requireWritePermission,
  shortCircuitIfProcessed,
  validatePayload,
  requireOwnClub,
  requireForeignKeysWithinClub,
];

export interface SyncPushOptions {
  // Wird je Event aufgerufen, dessen Schreibvorgang tatsächlich eine NEUE
  // Zeile angelegt hat — nicht für Idempotenz-Wiederholungen, nicht für ein
  // "create" auf eine bereits bestehende entityId (läuft als update) und nicht
  // für einen gleichzeitigen Doppelversuch, dessen Ledger-Eintrag ein anderer
  // Aufruf zuerst schrieb. Die Ergebnisliste selbst meldet all diese Fälle
  // gleichermaßen als "applied".
  onCreated?: (eventId: string) => void;
}

export interface SyncServiceDeps {
  gateway: SyncGateway;
  // Standard PULL_SETTLE_MS; Tests, die direkt nach einem Push pullen,
  // setzen 0.
  pullSettleMs?: number;
  now?: () => Date;
}

export function createSyncService(deps: SyncServiceDeps) {
  const pullSettleMs = deps.pullSettleMs ?? PULL_SETTLE_MS;
  const now = deps.now ?? (() => new Date());

  return {
    async push(events: unknown[], requester: SyncRequester, options: SyncPushOptions = {}): Promise<SyncEventResult[]> {
      const results: SyncEventResult[] = [];

      // Vorab-Batch-Abfragen statt je Event ein isEventProcessed() und ein
      // findById(): bei den bis zu 200 Events eines Batches sonst bis zu ~400
      // serielle Round-Trips. (applyAndMarkProcessed() bleibt je Event.)
      //
      // Bewusst nur eine grobe, fehlertolerante Vorab-Erfassung: ein Event,
      // das hier nicht erfasst wird (strukturell ungültig oder unbekannter
      // Store), scheitert ohnehin deterministisch an parseEvent()/
      // requireKnownStore() und erreicht die `existing`-Ermittlung nie. Die
      // sicherheitsrelevante Validierung bleibt vollständig in PUSH_GUARDS —
      // hier geht es allein darum, welche Werte sich vorab zu laden lohnen.
      const prefetchTargets: Array<{ id: string; store: EntityStoreName; entityId: string }> = [];
      for (const raw of events) {
        const parsed = SyncEventSchema.safeParse(raw);
        if (!parsed.success || !isKnownStore(parsed.data.store)) continue;
        prefetchTargets.push({ id: parsed.data.id, store: parsed.data.store, entityId: parsed.data.entityId });
      }

      // Stufe-4-Fast-Path (shortCircuitIfProcessed) für den GESAMTEN Batch
      // in einer Abfrage statt einer je Event. Mutable und BEWUSST per
      // Referenz an jeden ctx weitergegeben (siehe PushCtx-Kommentar oben)
      // — wird unten nach jeder erfolgreich abgeschlossenen Schreibung um
      // die jeweilige event.id ergänzt, damit eine spätere doppelte
      // event.id INNERHALB dieses Batches sie ebenfalls als bereits
      // verarbeitet erkennt (identisch zum Verhalten des vormaligen
      // Live-Checks, der den zwischenzeitlich committeten Ledger-Eintrag
      // gesehen hätte).
      const processedEventIds = await deps.gateway.findProcessedEventIds(
        prefetchTargets.map((t) => t.id),
        requester.clubId,
      );

      // "existing"-Vorabladung, gruppiert nach Store — eine
      // findManyByIdsInClub()-Abfrage JE BETROFFENEM STORE statt einer
      // findById()-Abfrage je Event.
      const entityIdsByStore = new Map<EntityStoreName, Set<string>>();
      for (const target of prefetchTargets) {
        let ids = entityIdsByStore.get(target.store);
        if (!ids) { ids = new Set(); entityIdsByStore.set(target.store, ids); }
        ids.add(target.entityId);
      }
      const prefetchedExisting = new Map<string, SyncRecord>();
      await Promise.all(
        Array.from(entityIdsByStore.entries()).map(async ([store, ids]) => {
          const found = await deps.gateway.findManyByIdsInClub(store, Array.from(ids), requester.clubId);
          for (const [id, record] of found) prefetchedExisting.set(`${store}:${id}`, record);
        }),
      );

      // Korrektheits-Absicherung: ein einzelner Offline-Datensatz kann laut
      // apps/web/js/db.js
      // (enqueueSyncEvent() vergibt bei JEDEM Aufruf eine NEUE event-id)
      // mehrere Sync-Events erzeugen, die im SELBEN Push-Batch landen
      // (z. B. anlegen, dann sofort ändern). Das oben vorab geladene
      // `prefetchedExisting` spiegelt den Datenbankstand VOR dem gesamten
      // Batch — für ein zweites Event auf dieselbe (store, entityId) wäre
      // es nach der ersten, im Batch bereits angewendeten Schreibung
      // VERALTET (z. B. fälschlich weiterhin "existiert nicht", obwohl das
      // vorherige Event im selben Batch den Datensatz gerade angelegt hat
      // — mit gravierender Folge: resolveConflict() bekäme `null` statt
      // der soeben geschriebenen Zeile und träfe dadurch die falsche
      // Konfliktentscheidung). `touchedInThisPush` erzwingt für genau
      // diesen (in der Praxis seltenen) Fall einen frischen, einzelnen
      // findById()-Aufruf statt der vorgeladenen Karte — für die
      // überwältigende Mehrheit der Events (jede entityId kommt nur einmal
      // im Batch vor) bleibt es bei der vorgeladenen Karte ohne
      // zusätzlichen Zugriff.
      const touchedInThisPush = new Set<string>();

      for (const raw of events) {
        const ctx: PushCtx = { requester, gateway: deps.gateway, raw, processedEventIds };

        let guardResult: SyncEventResult | null = null;
        for (const guard of PUSH_GUARDS) {
          guardResult = await guard(ctx);
          if (guardResult) break;
        }
        if (guardResult) {
          results.push(guardResult);
          continue;
        }

        const event = ctx.event!;
        const store = ctx.store!;
        const validatedPayload = ctx.validatedPayload ?? null;

        // WICHTIG: clubId wird IMMER mitgegeben. Ein Datensatz eines
        // fremden Vereins gilt dadurch für den gesamten weiteren Ablauf
        // (Konfliktentscheidung, serverVersion im Response, update()) als
        // nicht existent — verhindert sowohl einen Infoleak über das
        // "conflict"-Ergebnis als auch, dass unten fälschlich der
        // update()-Zweig statt insert-as-new/create() gewählt wird.
        //
        // Siehe touchedInThisPush-Kommentar oben: nur für eine (store,
        // entityId), die INNERHALB DIESES Batches bereits geschrieben
        // wurde, erfolgt hier noch ein einzelner Live-Zugriff — sonst
        // genügt die vorab geladene Karte.
        const existingKey = `${store}:${event.entityId}`;
        const existing = touchedInThisPush.has(existingKey)
          ? await deps.gateway.findById(store, event.entityId, requester.clubId)
          : (prefetchedExisting.get(existingKey) ?? null);

        // Zeilenebene, ergänzend zur Store-Ebene: "results" bleibt in
        // STORE_PERMISSIONS store-weit schreibbar (sonst bräche die
        // kollaborative Nutzung durch times.js), wird für Athlet:innen hier
        // aber auf die EIGENEN Ergebnisse verengt — ohne diese Prüfung könnte
        // jedes Athlet:innen-Konto per direktem Push die Ergebnisse anderer
        // Vereinsmitglieder anlegen, überschreiben oder löschen. "plans"
        // bleibt bewusst geteilt: PlanSchema hat nur eine groupId, keine
        // Eigentümer:in auf Personenebene — ein Trainingsplan ist ein
        // Team-Dokument.
        if (store === 'results' && isAthleteScoped(requester.roles)) {
          const ownAthleteId = requester.athleteId;
          const existingAthleteId = (existing as { athleteId?: unknown } | null)?.athleteId;
          if (existing && existingAthleteId !== ownAthleteId) {
            results.push({ eventId: event.id, status: 'error', message: 'Athlet:innen dürfen nur eigene Ergebnisse ändern oder löschen.', code: 'results_own_only' });
            continue;
          }
          if (event.action !== 'delete') {
            const payloadAthleteId = (validatedPayload as { athleteId?: unknown } | null)?.athleteId;
            if (payloadAthleteId !== ownAthleteId) {
              results.push({ eventId: event.id, status: 'error', message: 'Athlet:innen dürfen nur eigene Ergebnisse anlegen oder ändern.', code: 'results_own_only' });
              continue;
            }
          }
        }

        // Kommentare (Issue #141): Rechte hängen am Kommentar selbst —
        // anlegen im eigenen Namen, ändern nur durch die Autor:in, löschen
        // durch die Autor:in oder moderierend durch trainer/admin (Regeln in
        // sync.comments.ts). Braucht `existing`, daher inline wie die
        // "results"-Prüfung oben.
        if (store === 'comments') {
          const commentError = assertCommentWrite(
            event.action === 'delete' ? 'delete' : existing ? 'update' : 'create',
            validatedPayload as Record<string, unknown> | null,
            existing as Record<string, unknown> | null,
            requester,
          );
          if (commentError) {
            results.push({ eventId: event.id, status: 'error', message: commentError, code: COMMENT_NOT_PERMITTED_CODE });
            continue;
          }
        }

        // Analog zur Kommentar-Prüfung oben, aber für das
        // Top-Level-Feld "authorId" von Announcement (Phase 2, Abschnitt
        // 4.1 — docs/Plans/phase2-plan.md): eine NEU angelegte Ankündigung
        // muss der eigenen Identität zugeordnet sein (verhindert, dass
        // eine Ankündigung fälschlich im Namen einer anderen Person
        // erscheint), eine BESTEHENDE behält ihre ursprüngliche
        // Autor:innen-Zuordnung, unabhängig davon, wer sie gerade
        // bearbeitet (Team-Dokument, wie "plans" — jede:r trainer/admin
        // darf den Inhalt ändern, nicht aber die angezeigte Urheberschaft).
        if (store === 'announcements' && event.action !== 'delete') {
          const payloadAuthorId = (validatedPayload as { authorId?: unknown } | null)?.authorId;
          const existingAuthorId = (existing as { authorId?: unknown } | null)?.authorId;
          const expectedAuthorId = existing ? existingAuthorId : requester.userId;
          if (payloadAuthorId !== expectedAuthorId) {
            results.push({ eventId: event.id, status: 'error', message: 'Ankündigungen können nur im eigenen Namen erstellt werden und behalten ihre ursprüngliche Urheberschaft.', code: 'announcement_author_mismatch' });
            continue;
          }
        }

        // Nicht jede:r Athlet:in hat ein eigenes Konto (Athlete.accountMode).
        // Zurück auf "managed" darf ein Profil nur, solange weder ein Konto
        // verknüpft ist noch eine offene Konto-Einladung darauf zeigt —
        // sonst widerspräche das Flag dem tatsächlichen Zustand. Nur beim
        // tatsächlichen Wechsel geprüft (gespeichert != "managed"), damit
        // gewöhnliche Updates keine zusätzliche Abfrage kosten.
        if (store === 'athletes' && event.action !== 'delete' && existing) {
          const payloadMode = (validatedPayload as { accountMode?: unknown } | null)?.accountMode;
          const existingMode = (existing as { accountMode?: unknown }).accountMode;
          if (payloadMode === 'managed' && existingMode !== 'managed') {
            const state = await deps.gateway.findAthleteAccountState(event.entityId, requester.clubId);
            if (state.hasLinkedUser || state.hasOpenInvitation) {
              results.push({ eventId: event.id, status: 'error', message: 'Ein Athletenprofil mit Konto oder offener Einladung kann nicht auf "nur vom Verein verwaltet" umgestellt werden.', code: 'athlete_has_account' });
              continue;
            }
          }
        }

        const decision = resolveConflict(
          store,
          { clientUpdatedAt: event.clientUpdatedAt },
          existing ? { updatedAt: existing.updatedAt.toISOString() } : null,
        );

        if (decision.outcome === 'conflict-server-wins') {
          // Kein Redaktionsbedarf für Rolle "athlete" hier (anders als
          // beim Pull, siehe sync.athleteScope.ts): "athletes" steht laut
          // STORE_PERMISSIONS für diese Rolle nicht mehr bis hierher —
          // requireWritePermission weist einen Push-Versuch bereits als
          // Guard 3 ab, dieser Zweig ist für "athlete" auf "athletes" also
          // unerreichbar.
          results.push({ eventId: event.id, status: 'conflict', serverVersion: existing as Record<string, unknown> | null });
          continue;
        }

        // Ledger-Eintrag für applyAndMarkProcessed() unten — identisch für
        // alle vier Zweige, daher hier einmal statt viermal aufgebaut.
        const ledgerEvent = { id: event.id, clubId: requester.clubId, store, action: event.action };

        // Markiert (store, entityId) VOR dem Schreibversuch als "in diesem
        // Batch berührt" (siehe touchedInThisPush oben) — für
        // delete/update/regulären
        // create wird die bestehende Zeile unter genau dieser entityId
        // verändert. NICHT für insert-as-new: dort bleibt die ürsprüngliche
        // Zeile unter `event.entityId` unverändert (es wird eine NEUE Zeile
        // unter einer neu vergebenen id angelegt) — die vorab geladene
        // Karte bleibt für diese entityId also weiterhin gültig.
        if (decision.outcome !== 'insert-as-new') {
          touchedInThisPush.add(existingKey);
        }

        // Konfliktentscheidung erneut im Moment des Schreibens prüfen (siehe
        // SyncWriteOperation.notNewerThan): `existing` stammt aus der
        // Vorabladung, ein anderes Gerät kann die Zeile seitdem geändert
        // haben. Nur nötig, wenn eine Zeile existiert und ein neuerer
        // Serverstand das Ergebnis ändern würde — beim Löschen in
        // "results" (never-overwrite) gilt das Löschen auch sequentiell
        // unabhängig vom Serverstand.
        const notNewerThan =
          existing && !(event.action === 'delete' && strategyForStore(store) === 'never-overwrite')
            ? new Date(event.clientUpdatedAt)
            : undefined;

        // Neuer Datensatz unter neuer Server-id statt Überschreiben
        // ("results": never-overwrite) — sowohl bei sequentiell erkanntem
        // Konflikt als auch, wenn erst der Schreibvorgang einen
        // gleichzeitig committeten neueren Stand feststellt.
        const insertAsNew = async (): Promise<SyncEventResult> => {
          // "results": nie überschreiben. Die eingehende Payload trägt
          // dieselbe (client-generierte) id wie der bereits bestehende,
          // neuere Server-Datensatz — würde sie unverändert übernommen,
          // überschriebe create()/update() genau die Zeile, die laut
          // Konfliktregel erhalten bleiben soll. Stattdessen wird eine
          // NEUE Server-id vergeben; der Client erfährt sie über
          // serverVersion und muss seinen lokalen Datensatz entsprechend
          // nachziehen (z. B. die alte id durch die neue ersetzen).
          const newId = randomUUID();
          const outcome = await deps.gateway.applyAndMarkProcessed(
            { kind: 'create', store, payload: { ...(validatedPayload as Record<string, unknown>), id: newId } },
            ledgerEvent,
          );
          processedEventIds.add(event.id);
          if (outcome === 'applied') options.onCreated?.(event.id);
          // 'already-processed': ein GLEICHZEITIGER Versuch hat den
          // Ledger-Eintrag zuerst geschrieben — DIESER Aufruf hat seine
          // eigene, hier lokal erzeugte newId dadurch NIE tatsächlich
          // gespeichert. Sie in serverVersion zu melden wäre eine
          // Phantom-id, die es in der Datenbank nicht gibt. serverVersion
          // bleibt in diesem Fall daher bewusst weg — identisch zum
          // Verhalten des isEventProcessed()-Fast-Pfads oben, der für
          // exakt denselben "das ist längst passiert"-Fall ebenfalls
          // ohne serverVersion antwortet.
          return outcome === 'applied'
            ? { eventId: event.id, status: 'applied', serverVersion: { id: newId } }
            : { eventId: event.id, status: 'applied' };
        };

        // Ergebnis 'stale' des Gateways: ein gleichzeitig committeter,
        // neuerer Stand hat gewonnen. Entschieden wird wie im sequentiellen
        // Fall, nur gegen den jetzt aktuellen Stand: "results" wird als neuer
        // Datensatz angelegt, alle anderen Stores melden "conflict" mit dem
        // aktuellen Serverstand. Das verlierende Event erhält keinen
        // Ledger-Eintrag; ein Retry führt deshalb erneut zu diesem Ergebnis.
        const resolveStale = async (): Promise<SyncEventResult> => {
          if (event.action !== 'delete' && strategyForStore(store) === 'never-overwrite') return insertAsNew();
          const current = await deps.gateway.findById(store, event.entityId, requester.clubId);
          return { eventId: event.id, status: 'conflict', serverVersion: current as Record<string, unknown> | null };
        };

        try {
          if (event.action === 'delete') {
            // Datenänderung UND Ledger-Eintrag werden ATOMAR in einer
            // Transaktion geschrieben (siehe applyAndMarkProcessed()),
            // nicht in zwei getrennten Schritten: bräche der Prozess
            // zwischen beiden ab (Deploy, OOM, DB-Verbindungsabbruch),
            // würde ein erneut gesendetes Event beim Retry ein zweites Mal
            // angewendet. Der Rückgabewert 'already-processed' ändert die
            // Antwort für delete/update/reguläres create NICHT — nur der
            // insert-as-new-Zweig braucht ihn, um zu wissen, ob die HIER
            // erzeugte serverVersion.id tatsächlich geschrieben wurde.
            const outcome = await deps.gateway.applyAndMarkProcessed(
              { kind: 'softDelete', store, id: event.entityId, clubId: requester.clubId, notNewerThan },
              ledgerEvent,
            );
            if (outcome === 'stale') {
              results.push(await resolveStale());
              continue;
            }
            processedEventIds.add(event.id);
            results.push({ eventId: event.id, status: 'applied' });
          } else if (decision.outcome === 'insert-as-new') {
            results.push(await insertAsNew());
            continue;
          } else if (existing) {
            // Ohne id: der Primärschlüssel ist durch `where: { id: entityId }`
            // festgelegt und wird nie über die Payload geändert.
            const { id: _id, ...updateData } = validatedPayload as Record<string, unknown>;
            const outcome = await deps.gateway.applyAndMarkProcessed(
              { kind: 'update', store, id: event.entityId, clubId: requester.clubId, payload: updateData, notNewerThan },
              ledgerEvent,
            );
            if (outcome === 'stale') {
              results.push(await resolveStale());
              continue;
            }
            processedEventIds.add(event.id);
            results.push({ eventId: event.id, status: 'applied' });
          } else {
            const outcome = await deps.gateway.applyAndMarkProcessed({ kind: 'create', store, payload: validatedPayload as Record<string, unknown> }, ledgerEvent);
            processedEventIds.add(event.id);
            if (outcome === 'applied') options.onCreated?.(event.id);
            results.push({ eventId: event.id, status: 'applied' });
          }
        } catch (err) {
          const { message, code } = describeSyncError(err);
          results.push({ eventId: event.id, status: 'error', message, code });
        }
      }

      return results;
    },

    async pull(
      query: { since?: string; cursor?: string },
      requester: SyncRequester,
    ): Promise<{ changes: SyncChange[]; nextCursor: string | null; hasMore: boolean }> {
      const since = query.cursor ? new Date(query.cursor) : query.since ? new Date(query.since) : null;

      // Verengt bereits die Abfrage, nicht erst das geladene Ergebnis (der
      // canRead()-Filter weiter unten bleibt zusätzlich bestehen). Sonst
      // skalierten Datenbankarbeit und Seitenzahl mit dem GESAMTEN
      // Vereinsbestand, unabhängig davon, wie viel davon die anfragende Rolle
      // überhaupt sehen darf.
      const readableStores = ENTITY_STORE_NAMES.filter((store) => canRead(store, requester.roles, requester.enabledModules));

      // Nur Zeilen, deren Transaktion sicher abgeschlossen ist (siehe
      // PULL_SETTLE_MS). `hasMore` bezieht sich ebenfalls nur auf diesen
      // Bereich: jüngere Zeilen holt der nächste reguläre Sync-Zyklus.
      const until = new Date(now().getTime() - pullSettleMs);
      const rows = await deps.gateway.listChangedSince(requester.clubId, since, until, PULL_PAGE_SIZE + 1, readableStores);
      // Bleibt für den Rest der Funktion unverändert — auch im
      // Extremfall-Zweig unten (siehe dortiger Kommentar: dort wird
      // absichtlich weiterhin `true` angenommen, nicht neu berechnet).
      const hasMore = rows.length > PULL_PAGE_SIZE;
      let page = splitAtSafeTimestampBoundary(rows, PULL_PAGE_SIZE);

      // Extremfall von splitAtSafeTimestampBoundary(): das GESAMTE
      // Blickfenster (PULL_PAGE_SIZE + 1 Zeilen) trägt denselben
      // Zeitstempel — innerhalb des bereits geladenen Fensters gibt es
      // keine sichere Schnittstelle. Eine gezielte Nachfrage GENAU dieses
      // Zeitstempels (mit einem deutlich höheren, aber endlichen Limit)
      // löst ihn vollständig auf, BEVOR der Cursor darauf gesetzt wird —
      // sonst träte beim nächsten Pull exakt derselbe Sprung erneut auf.
      // `hasMore` bleibt danach vorsorglich `true`: ob darüber hinaus noch
      // mehr wartet, ist nicht sicher bekannt (der Sicherheits-Deckel
      // könnte selbst schon ausgeschöpft sein) — ein harmloser zusätzlicher
      // Pull-Zyklus klärt das.
      if (hasMore && page.length === 0) {
        const tiedAt = rows[0]!.updatedAt;
        const widened = await deps.gateway.listChangedSince(requester.clubId, new Date(tiedAt.getTime() - 1), until, PULL_TIE_SAFETY_LIMIT, readableStores);
        page = widened.filter((row) => row.updatedAt.getTime() === tiedAt.getTime());
      }

      let changes: SyncChange[] = page.map((row) => ({
        store: row.store,
        entityId: row.entityId,
        action: row.action,
        payload: row.payload,
        updatedAt: row.updatedAt.toISOString(),
      }));

      // Rollen-Scopierung beim Lesen, Store-Ebene (siehe sync.permissions.ts:
      // STORE_PERMISSIONS): Changes aus einem Store, den die anfragende
      // Rolle laut Tabelle gar nicht lesen darf, werden komplett
      // unterdrückt. Mit den heutigen drei synchronisierenden Rollen
      // (trainer/admin/athlete) ist das noch ein No-Op — jeder Store ist
      // für alle drei lesbar (siehe Tabelle) — aber der Mechanismus greift
      // automatisch, sobald künftig eine Rolle mit eingeschränktem
      // Lesezugriff hinzukommt. Zusätzlich (kein No-Op mehr, siehe
      // STORE_MODULE_MAP in sync.permissions.ts): Changes aus einem Store,
      // dessen Modul-Paket der Verein nicht gebucht hat, werden ebenso
      // unterdrückt.
      //
      // `readableStores` oben grenzt dieselbe Bedingung schon vor der Abfrage
      // ein; dieser Filter bleibt als davon unabhängige Absicherung bestehen,
      // falls eine künftige Gateway-Implementierung `stores` einmal nicht
      // respektiert. Im Normalfall ein No-Op.
      changes = changes.filter((change) => canRead(change.store, requester.roles, requester.enabledModules));

      // Kommentare folgen der Sichtbarkeit ihres Ziels (sync.comments.ts):
      // ein Kommentar an einen Plan erreicht nur, wer Pläne lesen darf und
      // deren Paket gebucht hat. Löschungen tragen kein Ziel und bleiben.
      changes = changes.filter((change) =>
        change.store !== 'comments' || change.action === 'delete' ||
        isCommentReadable(change.payload as Record<string, unknown> | null, requester.roles, requester.enabledModules));

      // Rollen-Scopierung beim Lesen, Zeilen-/Feld-Ebene (siehe
      // sync.athleteScope.ts): WICHTIG — die Filterung erfolgt NACH der
      // Pagination (auf `page`, nicht auf `rows`) — `hasMore`/`nextCursor`
      // bleiben dadurch unverändert korrekt, auch wenn dem Client dadurch
      // weniger als PULL_PAGE_SIZE sichtbare Changes in dieser Seite ankommen.
      if (isAthleteScoped(requester.roles)) {
        changes = changes
          .map((change) => scopeChangeForAthlete(change, requester.athleteId))
          .filter((change): change is SyncChange => change !== null);
      }

      // `nextCursor` wird IMMER zurückgegeben, sobald diese Seite Zeilen
      // enthält — nicht nur, wenn `hasMore` gesetzt ist. Der Client
      // (syncClient.js: pull()) persistiert einen Cursor nur, wenn er
      // nicht `null` ist; bliebe er auf der letzten Seite eines
      // Sync-Zyklus `null`, würde bei ≤ PULL_PAGE_SIZE Änderungen seit dem
      // letzten Sync (der Normalfall — alle passen in eine einzige Seite)
      // NIE ein Cursor gespeichert, und jeder automatische
      // Hintergrund-Sync (alle 60 s, siehe app.js) zöge dauerhaft den
      // kompletten Vereinsbestand erneut. `page` ist nach der
      // Grenzbehandlung oben (splitAtSafeTimestampBoundary()) niemals leer,
      // solange `rows` selbst nicht leer war — der Cursor zeigt also immer
      // auf die tatsächlich zuletzt ausgelieferte Zeile.
      const lastRow = page.at(-1);
      const nextCursor = lastRow ? lastRow.updatedAt.toISOString() : null;
      return { changes, nextCursor, hasMore };
    },
  };
}

export type SyncService = ReturnType<typeof createSyncService>;
