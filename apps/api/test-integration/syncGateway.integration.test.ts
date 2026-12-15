// Prüft PrismaSyncGateway gegen eine echte Datenbank (siehe
// vitest.integration.config.ts). Genau hier sitzt das sicherheitskritische
// Vereins-Scoping ("where: { id, clubId }") — kein In-Memory-Double kann
// verlässlich abbilden, ob eine WHERE-Klausel bei einer echten SQL-Abfrage
// tatsächlich greift (siehe z. B. update()/softDelete(): ein clubId-
// Mismatch führt bei Postgres zu Prismas "P2025" (Record not found), das
// InMemorySyncGateway.update() dagegen still schweigend als No-Op
// behandelt — beide sind aus Sicherheitssicht gleichwertig sicher
// (kein Schreibzugriff auf fremde Daten), aber nur dieser Test beweist
// es für den tatsächlichen Produktionscodepfad).
import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ENTITY_STORE_NAMES, MODULE_KEYS } from '@lane1/shared-types';
import { PrismaSyncGateway } from '../src/modules/sync/sync.gateway.js';
import { createSyncService } from '../src/modules/sync/sync.service.js';
import { PULL_SETTLE_MS } from '../src/modules/sync/sync.pagination.js';
import { getTestPrisma, closeTestPrisma, truncateAll, createTestClub } from './helpers.js';

const prisma = getTestPrisma();
const gateway = new PrismaSyncGateway(prisma);
// Für Tests der Gateway-Abfrage selbst: keine Wartezeit (siehe PULL_SETTLE_MS).
const NO_UPPER_BOUND = new Date('9999-12-31T00:00:00.000Z');

afterEach(async () => {
  await truncateAll();
});
afterAll(async () => {
  await closeTestPrisma();
});

function groupPayload(clubId: string, overrides: Partial<Record<string, unknown>> = {}) {
  return { id: randomUUID(), clubId, name: 'Leistungsgruppe', description: '', ...overrides };
}

describe('PrismaSyncGateway.create()/findById()', () => {
  it('legt einen Datensatz an und findet ihn anschließend club-gescoped', async () => {
    const club = await createTestClub();
    const payload = groupPayload(club.id);
    await gateway.create('groups', payload);

    const found = await gateway.findById('groups', payload.id, club.id);
    expect(found?.id).toBe(payload.id);
    expect(found?.name).toBe('Leistungsgruppe');
  });

  it('liefert null, wenn der Datensatz zu einem ANDEREN Verein gehört (Vereins-Scoping)', async () => {
    const clubA = await createTestClub(prisma, 'Verein A');
    const clubB = await createTestClub(prisma, 'Verein B');
    const payload = groupPayload(clubA.id);
    await gateway.create('groups', payload);

    expect(await gateway.findById('groups', payload.id, clubB.id)).toBeNull();
    // Ungescoped (kein clubId-Argument) findet ihn weiterhin — genutzt von
    // internen/administrativen Aufrufern (siehe SyncGateway-Interface).
    expect((await gateway.findById('groups', payload.id))?.id).toBe(payload.id);
  });
});

describe('PrismaSyncGateway.update()', () => {
  it('aktualisiert einen Datensatz des EIGENEN Vereins', async () => {
    const club = await createTestClub();
    const payload = groupPayload(club.id);
    await gateway.create('groups', payload);

    await gateway.update('groups', payload.id, club.id, { name: 'Neuer Name' });
    const found = await gateway.findById('groups', payload.id, club.id);
    expect(found?.name).toBe('Neuer Name');
  });

  // Sicherheitsregression: ein manipuliertes Event mit einer fremden
  // entityId, aber der eigenen clubId im Push-Aufruf, darf einen
  // Datensatz eines FREMDEN Vereins nicht überschreiben. Die where-Klausel
  // { id, clubId } trifft dann nicht -> Prisma wirft "P2025", statt den
  // fremden Datensatz stillschweigend zu verändern.
  it('wirft "P2025", wenn die id einem ANDEREN Verein gehört, statt den fremden Datensatz zu überschreiben', async () => {
    const clubA = await createTestClub(prisma, 'Verein A');
    const clubB = await createTestClub(prisma, 'Verein B');
    const payload = groupPayload(clubA.id, { name: 'Geheim (Verein A)' });
    await gateway.create('groups', payload);

    await expect(gateway.update('groups', payload.id, clubB.id, { name: 'Übernommen' })).rejects.toMatchObject({ code: 'P2025' });

    // Der Originaldatensatz bleibt unverändert.
    const stillOriginal = await gateway.findById('groups', payload.id, clubA.id);
    expect(stillOriginal?.name).toBe('Geheim (Verein A)');
  });
});

describe('PrismaSyncGateway.softDelete()', () => {
  it('markiert einen Datensatz des eigenen Vereins als gelöscht', async () => {
    const club = await createTestClub();
    const payload = groupPayload(club.id);
    await gateway.create('groups', payload);

    await gateway.softDelete('groups', payload.id, club.id);
    const raw = await prisma.group.findUnique({ where: { id: payload.id } });
    expect(raw?.deletedAt).not.toBeNull();
  });

  it('wirft "P2025" bei einem clubId-Mismatch, statt einen fremden Datensatz zu löschen', async () => {
    const clubA = await createTestClub(prisma, 'Verein A');
    const clubB = await createTestClub(prisma, 'Verein B');
    const payload = groupPayload(clubA.id);
    await gateway.create('groups', payload);

    await expect(gateway.softDelete('groups', payload.id, clubB.id)).rejects.toMatchObject({ code: 'P2025' });
    const raw = await prisma.group.findUnique({ where: { id: payload.id } });
    expect(raw?.deletedAt).toBeNull();
  });
});

describe('PrismaSyncGateway.listChangedSince()', () => {
  it('liefert nur Änderungen des eigenen Vereins, aufsteigend nach updatedAt sortiert', async () => {
    const clubA = await createTestClub(prisma, 'Verein A');
    const clubB = await createTestClub(prisma, 'Verein B');
    // Bewusst in absteigender Zeit-Reihenfolge angelegt, um die Sortierung
    // tatsächlich zu prüfen (nicht nur zufällig durch die Anlage-
    // Reihenfolge zu bestätigen).
    const older = await prisma.group.create({ data: { clubId: clubA.id, name: 'Älter', updatedAt: new Date('2026-01-01T00:00:00.000Z') } });
    const newer = await prisma.group.create({ data: { clubId: clubA.id, name: 'Neuer', updatedAt: new Date('2026-06-01T00:00:00.000Z') } });
    await prisma.group.create({ data: { clubId: clubB.id, name: 'Fremder Verein' } });

    const changes = await gateway.listChangedSince(clubA.id, null, NO_UPPER_BOUND, 100, ENTITY_STORE_NAMES);
    expect(changes.map((c) => c.entityId)).toEqual([older.id, newer.id]);
  });

  it('berücksichtigt "since" (nur Änderungen NACH dem Zeitpunkt)', async () => {
    const club = await createTestClub();
    await prisma.group.create({ data: { clubId: club.id, name: 'Alt', updatedAt: new Date('2026-01-01T00:00:00.000Z') } });
    const recent = await prisma.group.create({ data: { clubId: club.id, name: 'Neu', updatedAt: new Date('2026-06-01T00:00:00.000Z') } });

    const changes = await gateway.listChangedSince(club.id, new Date('2026-03-01T00:00:00.000Z'), NO_UPPER_BOUND, 100, ENTITY_STORE_NAMES);
    expect(changes.map((c) => c.entityId)).toEqual([recent.id]);
  });

  it('meldet einen soft-gelöschten Datensatz als action: "delete" mit payload: null', async () => {
    const club = await createTestClub();
    const row = await prisma.group.create({ data: { clubId: club.id, name: 'Wird gelöscht', deletedAt: new Date() } });

    const changes = await gateway.listChangedSince(club.id, null, NO_UPPER_BOUND, 100, ENTITY_STORE_NAMES);
    expect(changes).toEqual([expect.objectContaining({ entityId: row.id, action: 'delete', payload: null })]);
  });

  it('mischt Tombstones fremd-gelöschter Zeilen korrekt nach updatedAt in die Änderungsliste ein', async () => {
    const club = await createTestClub();
    const stillExisting = await prisma.group.create({ data: { clubId: club.id, name: 'Lebt noch', updatedAt: new Date('2026-01-01T00:00:00.000Z') } });
    await prisma.syncTombstone.create({
      data: { clubId: club.id, store: 'athletes', entityId: 'purged-athlete', deletedAt: new Date('2026-06-01T00:00:00.000Z') },
    });

    const changes = await gateway.listChangedSince(club.id, null, NO_UPPER_BOUND, 100, ENTITY_STORE_NAMES);
    expect(changes.map((c) => c.entityId)).toEqual([stillExisting.id, 'purged-athlete']);
    expect(changes[1]).toMatchObject({ store: 'athletes', action: 'delete', payload: null });
  });

  // Code-Review, Befund P2: listChangedSince() holte vormals aus JEDEM der
  // zehn Stores bis zu `limit` VOLLSTÄNDIGE Zeilen — bei einem Store mit
  // deutlich mehr Kandidaten, als am Ende global ausgeliefert werden, war
  // das größtenteils verschwendete Arbeit (Nutzdaten geladen, die
  // Millisekunden später wieder verworfen wurden). Diese Tests beweisen
  // die Korrektur strukturell (per Query-Log), nicht nur das bereits oben
  // abgedeckte funktionale Verhalten (korrekte globale Sortierung/Kürzung).
  describe('kein Volltreffer-Overfetch pro Store (Code-Review, Befund P2)', () => {
    it('lädt für einen Store mit vielen Kandidaten, der NICHT in die finalen `limit` Zeilen fällt, gar keine Nutzdaten nach', async () => {
      const club = await createTestClub();

      // 5 "groups"-Zeilen mit ÄLTEREN Zeitstempeln — garantiert innerhalb
      // der finalen (aufsteigend sortierten) limit=5 Zeilen.
      for (let i = 0; i < 5; i++) {
        await prisma.group.create({
          data: { clubId: club.id, name: `Gruppe ${i}`, updatedAt: new Date(2020, 0, 1 + i) },
        });
      }
      // 20 "sessions"-Zeilen mit NEUEREN Zeitstempeln — allesamt außerhalb
      // der finalen limit=5 Zeilen (die 5 älteren "groups"-Zeilen belegen
      // bereits die gesamte Seite).
      for (let i = 0; i < 20; i++) {
        await prisma.trainingSession.create({
          data: { clubId: club.id, date: new Date(), attendance: [{ athleteId: randomUUID(), present: true }], updatedAt: new Date(2025, 0, 1 + i) },
        });
      }

      const instrumented = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
      const queries: string[] = [];
      instrumented.$on('query' as never, (e: { query: string }) => queries.push(e.query));
      let changes;
      try {
        const instrumentedGateway = new PrismaSyncGateway(instrumented);
        changes = await instrumentedGateway.listChangedSince(club.id, null, NO_UPPER_BOUND, 5, ENTITY_STORE_NAMES);
      } finally {
        await instrumented.$disconnect();
      }

      // Funktional weiterhin korrekt: die fünf älteren "groups"-Zeilen.
      expect(changes).toHaveLength(5);
      expect(changes.every((c) => c.store === 'groups')).toBe(true);

      // "sessions" wird für die schlanke Wasserstand-Abfrage EINMAL
      // abgefragt — aber NIE für die volle Nutzlast (keine Abfrage
      // enthält die JSONB-Spalte "attendance"), da kein einziger
      // Kandidat aus "sessions" die finalen limit=5 Zeilen erreicht.
      const sessionQueries = queries.filter((q) => q.includes('"sessions"'));
      expect(sessionQueries).toHaveLength(1);
      expect(sessionQueries[0]).not.toContain('"attendance"');

      // "groups" wird zweimal abgefragt: einmal die schlanke
      // Wasserstand-Abfrage, einmal die volle Nutzlast NUR für die 5
      // tatsächlich benötigten ids.
      const groupQueries = queries.filter((q) => q.includes('"groups"') && !q.includes('"clubs"'));
      expect(groupQueries).toHaveLength(2);
      expect(groupQueries.some((q) => q.includes('"name"'))).toBe(true);
    });

    it('lädt Nutzdaten aus MEHREREN Stores, wenn die finalen `limit` Zeilen sich über sie verteilen', async () => {
      const club = await createTestClub();
      const group = await prisma.group.create({ data: { clubId: club.id, name: 'X', updatedAt: new Date('2026-01-01') } });
      const session = await prisma.trainingSession.create({
        data: { clubId: club.id, date: new Date(), attendance: [], updatedAt: new Date('2026-01-02') },
      });

      const changes = await gateway.listChangedSince(club.id, null, NO_UPPER_BOUND, 100, ENTITY_STORE_NAMES);
      expect(changes.map((c) => c.entityId)).toEqual([group.id, session.id]);
      expect(changes[0]?.payload).toMatchObject({ name: 'X' });
      expect(changes[1]?.payload).toMatchObject({ id: session.id });
    });
  });
});

describe('PrismaSyncGateway.findClubIdForUser()', () => {
  it('liefert die clubId eines existierenden Nutzers', async () => {
    const club = await createTestClub();
    const user = await prisma.user.create({
      data: { clubId: club.id, name: 'Trainer:in', email: `t-${randomUUID()}@example.org`, passwordHash: 'hash', role: 'trainer', roles: ['trainer'] },
    });
    expect(await gateway.findClubIdForUser(user.id)).toBe(club.id);
  });

  it('liefert null für eine unbekannte userId', async () => {
    expect(await gateway.findClubIdForUser(randomUUID())).toBeNull();
  });

  it('liefert null für superadmin (clubId ist dort null)', async () => {
    const user = await prisma.user.create({
      data: { clubId: null, name: 'Super', email: `s-${randomUUID()}@example.org`, passwordHash: 'hash', role: 'superadmin', roles: ['superadmin'] },
    });
    expect(await gateway.findClubIdForUser(user.id)).toBeNull();
  });
});

describe('PrismaSyncGateway.isEventProcessed()/markEventProcessed()', () => {
  it('meldet ein noch nicht verarbeitetes Event als nicht verarbeitet, danach als verarbeitet', async () => {
    const club = await createTestClub();
    const eventId = randomUUID();
    expect(await gateway.isEventProcessed(eventId, club.id)).toBe(false);

    await gateway.markEventProcessed(eventId, club.id, 'groups', 'create');
    expect(await gateway.isEventProcessed(eventId, club.id)).toBe(true);
  });

  // Aufräumarbeit (Code-Review): isEventProcessed() ist clubId-gescoped —
  // ein fremdes Event-ID-Ratespiel darf nicht als "bereits verarbeitet"
  // erkannt werden, nur weil irgendein ANDERER Verein diese id bereits
  // verwendet hat.
  it('ist clubId-gescoped — ein anderer Verein sieht dasselbe Event nicht als verarbeitet', async () => {
    const clubA = await createTestClub(prisma, 'Verein A');
    const clubB = await createTestClub(prisma, 'Verein B');
    const eventId = randomUUID();

    await gateway.markEventProcessed(eventId, clubA.id, 'groups', 'create');
    expect(await gateway.isEventProcessed(eventId, clubA.id)).toBe(true);
    expect(await gateway.isEventProcessed(eventId, clubB.id)).toBe(false);
  });
});

// Code-Review, Befund C3: create()/update()/softDelete() und
// markEventProcessed() waren bislang ZWEI getrennte Schreibvorgänge ohne
// gemeinsame Transaktion — dieser Block prüft applyAndMarkProcessed()
// gegen ECHTES Postgres, insbesondere die beiden Eigenschaften, die kein
// In-Memory-Double verlässlich abbilden kann (Node ist single-threaded,
// ein In-Memory-Double kennt keine echte Nebenläufigkeit/kein echtes
// Transaktions-Rollback): (1) zwei WIRKLICH gleichzeitige Versuche
// desselben Events wenden es trotzdem nur einmal an, (2) ein
// fehlschlagender Schreibversuch hinterlässt keinen Ledger-Eintrag.
describe('PrismaSyncGateway.applyAndMarkProcessed() (Code-Review, Befund C3)', () => {
  it('schreibt Datenänderung und Ledger-Eintrag gemeinsam bei erfolgreicher Anwendung', async () => {
    const club = await createTestClub();
    const payload = groupPayload(club.id);
    const eventId = randomUUID();

    const outcome = await gateway.applyAndMarkProcessed(
      { kind: 'create', store: 'groups', payload },
      { id: eventId, clubId: club.id, store: 'groups', action: 'create' },
    );

    expect(outcome).toBe('applied');
    expect(await gateway.findById('groups', payload.id, club.id)).not.toBeNull();
    expect(await gateway.isEventProcessed(eventId, club.id)).toBe(true);
  });

  // Der eigentliche Regressionstest: zwei ECHT GLEICHZEITIGE Versuche mit
  // demselben Event-Id — genau der Fall, den weder ein In-Memory-Double
  // noch ein rein sequenzieller Test abbilden kann, der aber vor dieser
  // Korrektur zu einem doppelt angewendeten Event führen konnte (der
  // frühere Ablauf: isEventProcessed()-Prüfung, DANN — getrennt — die
  // eigentliche Schreibaktion plus markEventProcessed(); zwei Anfragen
  // konnten die Prüfung beide passieren, bevor eine von beiden geschrieben
  // hatte).
  it('wendet ein Event bei zwei ECHT gleichzeitigen Versuchen nur EINMAL an (Race-Condition-Schutz)', async () => {
    const club = await createTestClub();
    const eventId = randomUUID();
    const idA = randomUUID();
    const idB = randomUUID();

    const [outcomeA, outcomeB] = await Promise.all([
      gateway.applyAndMarkProcessed(
        { kind: 'create', store: 'groups', payload: groupPayload(club.id, { id: idA, name: 'Von Versuch A' }) },
        { id: eventId, clubId: club.id, store: 'groups', action: 'create' },
      ),
      gateway.applyAndMarkProcessed(
        { kind: 'create', store: 'groups', payload: groupPayload(club.id, { id: idB, name: 'Von Versuch B' }) },
        { id: eventId, clubId: club.id, store: 'groups', action: 'create' },
      ),
    ]);

    expect([outcomeA, outcomeB].sort()).toEqual(['already-processed', 'applied']);

    // Nur EINER der beiden Datensätze wurde tatsächlich angelegt — nicht
    // etwa beide (was bei einem ungeschützten Check-then-Act passieren
    // könnte).
    const created = (await Promise.all([
      gateway.findById('groups', idA, club.id),
      gateway.findById('groups', idB, club.id),
    ])).filter((r) => r !== null);
    expect(created).toHaveLength(1);
  });

  // Atomizität in die andere Richtung: schlägt die eigentliche
  // Datenänderung fehl, darf KEIN Ledger-Eintrag zurückbleiben — sonst
  // würde ein späterer, korrigierter Retry desselben Events fälschlich
  // als "bereits verarbeitet" abgewiesen, obwohl nie etwas geschrieben
  // wurde.
  it('hinterlässt KEINEN Ledger-Eintrag, wenn die Datenänderung selbst fehlschlägt', async () => {
    const club = await createTestClub();
    const eventId = randomUUID();

    // update() auf eine nicht existierende id -> Prismas "P2025".
    await expect(
      gateway.applyAndMarkProcessed(
        { kind: 'update', store: 'groups', id: randomUUID(), clubId: club.id, payload: { name: 'X' } },
        { id: eventId, clubId: club.id, store: 'groups', action: 'update' },
      ),
    ).rejects.toMatchObject({ code: 'P2025' });

    expect(await gateway.isEventProcessed(eventId, club.id)).toBe(false);

    // Ein späterer, korrigierter Versuch DESSELBEN Events funktioniert
    // danach normal — kein hängengebliebener Ledger-Eintrag blockiert ihn.
    const payload = groupPayload(club.id);
    const outcome = await gateway.applyAndMarkProcessed(
      { kind: 'create', store: 'groups', payload },
      { id: eventId, clubId: club.id, store: 'groups', action: 'create' },
    );
    expect(outcome).toBe('applied');
  });

  // Code-Review-Korrektur (Phase 2, Abschnitt 4.2 — docs/Plans/phase2-plan.md):
  // ParentLink.athlete trägt zwar onDelete: Cascade, das greift aber NUR
  // bei einer echten SQL-DELETE (z. B. dem harten DSGVO-Purge), nicht bei
  // diesem Soft-Delete (reines "deletedAt"-UPDATE). Ohne die explizite
  // Aufräumung in applyAndMarkProcessed() (siehe sync.gateway.ts) bliebe
  // eine ParentLink-Zeile dauerhaft auf ein unsichtbares Athletenprofil
  // verweisen.
  it('löscht verknüpfte ParentLink-Zeilen, wenn eine Athletin/ein Athlet per Sync soft-gelöscht wird', async () => {
    const club = await createTestClub();
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'Mara', lastName: 'Vogel' } });
    const parentUser = await prisma.user.create({
      data: { clubId: club.id, name: 'Petra Vogel', email: `parent-${randomUUID()}@example.org`, passwordHash: 'x', role: 'parent', roles: ['parent'] },
    });
    await prisma.parentLink.create({ data: { userId: parentUser.id, athleteId: athlete.id } });

    const outcome = await gateway.applyAndMarkProcessed(
      { kind: 'softDelete', store: 'athletes', id: athlete.id, clubId: club.id },
      { id: randomUUID(), clubId: club.id, store: 'athletes', action: 'delete' },
    );

    expect(outcome).toBe('applied');
    expect(await prisma.parentLink.findMany({ where: { userId: parentUser.id } })).toHaveLength(0);
    // Das Elternkonto selbst bleibt unberührt — nur die Verknüpfung
    // verschwindet (siehe docs/Plans/phase2-plan.md, Abschnitt 4.2).
    expect(await prisma.user.findUnique({ where: { id: parentUser.id } })).not.toBeNull();
  });

  // Gegenprobe: ein Soft-Delete eines ANDEREN Stores darf keine
  // ParentLink-Zeilen berühren (die store-spezifische Ausnahme in
  // applyAndMarkProcessed() muss tatsächlich auf "athletes" beschränkt
  // bleiben).
  it('lässt ParentLink-Zeilen beim Soft-Delete eines anderen Stores unberührt', async () => {
    const club = await createTestClub();
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'Mara', lastName: 'Vogel' } });
    const parentUser = await prisma.user.create({
      data: { clubId: club.id, name: 'Petra Vogel', email: `parent-${randomUUID()}@example.org`, passwordHash: 'x', role: 'parent', roles: ['parent'] },
    });
    await prisma.parentLink.create({ data: { userId: parentUser.id, athleteId: athlete.id } });
    const groupPayloadForDelete = groupPayload(club.id);
    await gateway.create('groups', groupPayloadForDelete);

    await gateway.applyAndMarkProcessed(
      { kind: 'softDelete', store: 'groups', id: groupPayloadForDelete.id, clubId: club.id },
      { id: randomUUID(), clubId: club.id, store: 'groups', action: 'delete' },
    );

    expect(await prisma.parentLink.findMany({ where: { userId: parentUser.id } })).toHaveLength(1);
  });
});

// Issue #93: syncService.push() gegen den ECHTEN Prisma-Pfad — ein update
// schreibt die Payload ohne `id`, und eine von der entityId abweichende
// payload.id kann den Primärschlüssel nicht mehr verändern.
describe('syncService.push() mit PrismaSyncGateway (Issue #93)', () => {
  const service = createSyncService({ gateway });

  function trainer(clubId: string) {
    return { userId: randomUUID(), clubId, roles: ['trainer'] as const, athleteId: null, enabledModules: MODULE_KEYS };
  }
  function groupEvent(action: 'create' | 'update', entityId: string, payload: Record<string, unknown>) {
    const now = new Date().toISOString();
    return { id: randomUUID(), store: 'groups', entityId, action, payload: { ...payload, createdAt: now, updatedAt: now }, clientUpdatedAt: now };
  }

  it('legt an und aktualisiert per update, ohne die id zu verändern', async () => {
    const club = await createTestClub();
    const payload = groupPayload(club.id);
    const onCreated: string[] = [];

    const createEvent = groupEvent('create', payload.id, payload);
    const [created] = await service.push([createEvent], trainer(club.id), { onCreated: (id) => onCreated.push(id) });
    const [updated] = await service.push([groupEvent('update', payload.id, { ...payload, name: 'Neu' })], trainer(club.id), {
      onCreated: (id) => onCreated.push(id),
    });

    expect(created!.status).toBe('applied');
    expect(updated!.status).toBe('applied');
    expect((await gateway.findById('groups', payload.id, club.id))?.name).toBe('Neu');
    expect(onCreated).toEqual([createEvent.id]);
  });

  it('lehnt ein update mit abweichender payload.id ab und lässt den Primärschlüssel unverändert', async () => {
    const club = await createTestClub();
    const payload = groupPayload(club.id);
    await service.push([groupEvent('create', payload.id, payload)], trainer(club.id));

    const otherId = randomUUID();
    const [result] = await service.push([groupEvent('update', payload.id, { ...payload, id: otherId, name: 'Manipuliert' })], trainer(club.id));

    expect(result).toMatchObject({ status: 'error', code: 'invalid_payload' });
    expect((await gateway.findById('groups', payload.id, club.id))?.name).toBe('Leistungsgruppe');
    expect(await gateway.findById('groups', otherId, club.id)).toBeNull();
  });
});

describe('syncService mit PrismaSyncGateway — Store "comments" (Issue #141)', () => {
  const service = createSyncService({ gateway, pullSettleMs: 0 });

  it('Athlet:in kommentiert einen Plan, bearbeitet den Kommentar, Trainer:in löscht ihn moderierend', async () => {
    const club = await createTestClub();
    const plan = await prisma.plan.create({ data: { clubId: club.id, name: 'Woche', weekStart: new Date(), days: [] } });
    const athlete = { userId: randomUUID(), clubId: club.id, roles: ['athlete'] as const, athleteId: null, enabledModules: MODULE_KEYS };
    const coach = { userId: randomUUID(), clubId: club.id, roles: ['trainer'] as const, athleteId: null, enabledModules: MODULE_KEYS };
    const id = randomUUID();
    const event = (action: 'create' | 'update' | 'delete', payload: Record<string, unknown> | null) => {
      const now = new Date().toISOString();
      return { id: randomUUID(), store: 'comments', entityId: id, action, payload: payload && { ...payload, createdAt: now, updatedAt: now }, clientUpdatedAt: now };
    };
    const comment = { id, clubId: club.id, targetStore: 'plans', targetId: plan.id, entryId: 'set-1', authorId: athlete.userId, authorName: 'Mara', text: 'Zu kurz', editedAt: null };

    expect((await service.push([event('create', comment)], athlete))[0]!.status).toBe('applied');
    const editedAt = new Date().toISOString();
    expect((await service.push([event('update', { ...comment, text: 'Doch gut', editedAt })], athlete))[0]!.status).toBe('applied');
    expect(await prisma.comment.findUnique({ where: { id } })).toMatchObject({ text: 'Doch gut', entryId: 'set-1', editedAt: new Date(editedAt) });
    expect((await service.push([event('update', { ...comment, text: 'Fremd' })], coach))[0]).toMatchObject({ status: 'error', code: 'comment_not_permitted' });

    const pulled = await service.pull({}, athlete);
    expect(pulled.changes.filter((c) => c.store === 'comments').map((c) => c.entityId)).toEqual([id]);

    expect((await service.push([event('delete', null)], coach))[0]!.status).toBe('applied');
    expect((await prisma.comment.findUnique({ where: { id } }))?.deletedAt).not.toBeNull();
  });
});

describe('PrismaSyncGateway.findAthleteAccountState()', () => {
  async function seedAthlete() {
    const club = await createTestClub(prisma);
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'Mara', lastName: 'Vogel', accountMode: 'invitable' } });
    return { club, athlete };
  }
  function invitation(clubId: string, athleteId: string, overrides: Record<string, unknown> = {}) {
    return { tokenHash: randomUUID(), email: 'x@y.de', role: 'athlete', clubId, athleteId, expiresAt: new Date(Date.now() + 86_400_000), ...overrides };
  }

  it('weder Konto noch Einladung', async () => {
    const { club, athlete } = await seedAthlete();
    expect(await gateway.findAthleteAccountState(athlete.id, club.id)).toEqual({ hasLinkedUser: false, hasOpenInvitation: false });
  });

  it('erkennt ein verknüpftes Konto', async () => {
    const { club, athlete } = await seedAthlete();
    await prisma.user.create({ data: { clubId: club.id, name: 'Mara', email: `${randomUUID()}@x.de`, passwordHash: 'h', role: 'athlete', roles: ['athlete'], athleteId: athlete.id } });
    expect(await gateway.findAthleteAccountState(athlete.id, club.id)).toMatchObject({ hasLinkedUser: true });
  });

  it('zählt nur offene Konto-Einladungen (nicht widerrufen/verwendet/abgelaufen, nicht "parent")', async () => {
    const { club, athlete } = await seedAthlete();
    await prisma.invitation.createMany({ data: [
      invitation(club.id, athlete.id, { revokedAt: new Date() }),
      invitation(club.id, athlete.id, { usedAt: new Date() }),
      invitation(club.id, athlete.id, { expiresAt: new Date(Date.now() - 1000) }),
      invitation(club.id, athlete.id, { role: 'parent' }),
    ] });
    expect(await gateway.findAthleteAccountState(athlete.id, club.id)).toEqual({ hasLinkedUser: false, hasOpenInvitation: false });

    await prisma.invitation.create({ data: invitation(club.id, athlete.id) });
    expect(await gateway.findAthleteAccountState(athlete.id, club.id)).toEqual({ hasLinkedUser: false, hasOpenInvitation: true });
  });
});

// Issue #131: `updatedAt` wird vor dem Commit gestempelt. Eine Zeile, deren
// Transaktion mit älterem Stempel NACH einer neueren committet, muss ein
// späterer Pull trotzdem noch ausliefern.
describe('syncService.pull() — später committete Zeile mit älterem Stempel (Issue #131)', () => {
  function trainer(clubId: string) {
    return { userId: randomUUID(), clubId, roles: ['trainer'] as const, athleteId: null, enabledModules: MODULE_KEYS };
  }

  it('liefert die Änderung nach ihrem Commit beim nächsten Pull aus', async () => {
    let clockOffsetMs = 0;
    const service = createSyncService({ gateway, now: () => new Date(Date.now() + clockOffsetMs) });
    const club = await createTestClub();
    const g1 = await prisma.group.create({ data: { clubId: club.id, name: 'G1' } });
    const g2 = await prisma.group.create({ data: { clubId: club.id, name: 'G2' } });

    clockOffsetMs = PULL_SETTLE_MS;
    const initial = await service.pull({}, trainer(club.id));
    expect(initial.changes.map((c) => c.entityId).sort()).toEqual([g1.id, g2.id].sort());
    clockOffsetMs = 0;

    // Zweite Verbindung hält eine Zeilensperre auf G1: Push A wird
    // gestempelt, wartet dann aber auf die Sperre.
    const locker = new PrismaClient();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let lockTaken!: () => void;
    const locked = new Promise<void>((r) => (lockTaken = r));
    const lockTx = locker.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "groups" WHERE id = ${g1.id} FOR UPDATE`;
      lockTaken();
      await held;
    }, { timeout: 20_000 });
    await locked;

    const pushA = gateway.applyAndMarkProcessed(
      { kind: 'update', store: 'groups', id: g1.id, clubId: club.id, payload: { name: 'G1-late' } },
      { id: randomUUID(), clubId: club.id, store: 'groups', action: 'update' },
    );
    await new Promise((r) => setTimeout(r, 300));
    await gateway.applyAndMarkProcessed(
      { kind: 'update', store: 'groups', id: g2.id, clubId: club.id, payload: { name: 'G2-early' } },
      { id: randomUUID(), clubId: club.id, store: 'groups', action: 'update' },
    );

    // Pull, während A noch nicht committet ist.
    const during = await service.pull({ cursor: initial.nextCursor! }, trainer(club.id));
    const cursor = during.nextCursor ?? initial.nextCursor!;

    release();
    await lockTx;
    await pushA;
    await locker.$disconnect();

    clockOffsetMs = PULL_SETTLE_MS + 1_000;
    const after = await service.pull({ cursor }, trainer(club.id));
    const delivered = [...during.changes, ...after.changes];
    const g1Change = delivered.find((c) => c.entityId === g1.id);
    expect(g1Change?.payload).toMatchObject({ name: 'G1-late' });
    expect(delivered.some((c) => c.entityId === g2.id)).toBe(true);
  });
});

// TC-101 (IU-101): verlorene Aktualisierungen bei ECHT gleichzeitigen
// Schreibvorgängen. Eine zweite Transaktion ("Gerät B") hält die Zeilensperre,
// während push() von Gerät A seine Vorabladung bereits erledigt hat und im
// Schreibvorgang auf die Sperre wartet. Nach dem Commit von B muss A gegen den
// neuen Stand entscheiden — nicht gegen den vorab geladenen.
describe('TC-101 syncService.push() — gleichzeitige Schreibvorgänge auf dieselbe Zeile', () => {
  const service = createSyncService({ gateway });
  const T0 = new Date('2026-01-01T00:00:00.000Z');
  const T_B = new Date('2026-03-01T00:00:00.000Z');

  function trainer(clubId: string) {
    return { userId: randomUUID(), clubId, roles: ['trainer'] as const, athleteId: null, enabledModules: MODULE_KEYS };
  }

  // Startet Transaktion B, die die Zeile ändert und die Sperre hält, bis
  // release() aufgerufen wird.
  function holdConcurrentWrite(write: (tx: PrismaClient) => Promise<unknown>) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let locked!: () => void;
    const lockedPromise = new Promise<void>((resolve) => { locked = resolve; });
    const done = prisma.$transaction(async (tx) => {
      await write(tx as unknown as PrismaClient);
      locked();
      await gate;
    }, { timeout: 10_000 });
    return { lockedPromise, release, done };
  }

  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function race<T>(
    write: (tx: PrismaClient) => Promise<unknown>,
    pushA: () => Promise<T>,
  ): Promise<T> {
    const b = holdConcurrentWrite(write);
    await b.lockedPromise;
    const a = pushA();
    // A lädt vorab den alten (committeten) Stand und wartet dann im
    // Schreibvorgang auf die Sperre von B.
    await pause(300);
    b.release();
    await b.done;
    return a;
  }

  it('AC-IU-101-1/4: das ältere Event verliert mit conflict und serverVersion, ohne Ledger-Eintrag', async () => {
    const club = await createTestClub();
    const group = await prisma.group.create({ data: { clubId: club.id, name: 'Ausgangsstand', description: '', updatedAt: T0 } });
    const eventA = {
      id: randomUUID(), store: 'groups', entityId: group.id, action: 'update' as const,
      payload: { id: group.id, clubId: club.id, name: 'Gerät A', description: '', createdAt: T0.toISOString(), updatedAt: '2026-02-01T00:00:00.000Z' },
      clientUpdatedAt: '2026-02-01T00:00:00.000Z',
    };

    const [resultA] = await race(
      (tx) => tx.group.update({ where: { id: group.id }, data: { name: 'Gerät B', updatedAt: T_B } }),
      () => service.push([eventA], trainer(club.id)),
    );

    expect(resultA!.status).toBe('conflict');
    expect((resultA!.serverVersion as { name: string }).name).toBe('Gerät B');
    expect((await gateway.findById('groups', group.id, club.id))?.name).toBe('Gerät B');
    expect(await gateway.isEventProcessed(eventA.id, club.id)).toBe(false);

    // Retry desselben Events: gleiches Ergebnis.
    const [retry] = await service.push([eventA], trainer(club.id));
    expect(retry).toEqual(resultA);
  });

  it('AC-IU-101-1: das neuere Event gewinnt, auch wenn es auf die Sperre warten musste', async () => {
    const club = await createTestClub();
    const group = await prisma.group.create({ data: { clubId: club.id, name: 'Ausgangsstand', description: '', updatedAt: T0 } });
    const eventA = {
      id: randomUUID(), store: 'groups', entityId: group.id, action: 'update' as const,
      payload: { id: group.id, clubId: club.id, name: 'Gerät A', description: '', createdAt: T0.toISOString(), updatedAt: '2026-04-01T00:00:00.000Z' },
      clientUpdatedAt: '2026-04-01T00:00:00.000Z',
    };

    const [resultA] = await race(
      (tx) => tx.group.update({ where: { id: group.id }, data: { name: 'Gerät B', updatedAt: T_B } }),
      () => service.push([eventA], trainer(club.id)),
    );

    expect(resultA!.status).toBe('applied');
    expect((await gateway.findById('groups', group.id, club.id))?.name).toBe('Gerät A');
    expect(await gateway.isEventProcessed(eventA.id, club.id)).toBe(true);
  });

  it('AC-IU-101-1: ein veraltetes Löschen verliert gegen ein gleichzeitiges neueres Update', async () => {
    const club = await createTestClub();
    const group = await prisma.group.create({ data: { clubId: club.id, name: 'Ausgangsstand', description: '', updatedAt: T0 } });
    const eventA = { id: randomUUID(), store: 'groups', entityId: group.id, action: 'delete' as const, payload: null, clientUpdatedAt: '2026-02-01T00:00:00.000Z' };

    const [resultA] = await race(
      (tx) => tx.group.update({ where: { id: group.id }, data: { name: 'Gerät B', updatedAt: T_B } }),
      () => service.push([eventA], trainer(club.id)),
    );

    expect(resultA!.status).toBe('conflict');
    expect((await gateway.findById('groups', group.id, club.id))?.deletedAt).toBeNull();
  });

  it('AC-IU-101-2: ein veraltetes "results"-Update wird als neuer Datensatz angelegt', async () => {
    const club = await createTestClub();
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'Mara', lastName: 'Vogel' } });
    const result = await prisma.result.create({ data: { clubId: club.id, athleteId: athlete.id, event: '100 Freistil', time: 62.0, date: T0, updatedAt: T0 } });
    const eventA = {
      id: randomUUID(), store: 'results', entityId: result.id, action: 'update' as const,
      payload: {
        id: result.id, clubId: club.id, athleteId: athlete.id, event: '100 Freistil', time: 61.5, date: T0.toISOString(), course: 'LCM',
        competitionId: null, place: null, isPB: false, createdAt: T0.toISOString(), updatedAt: '2026-02-01T00:00:00.000Z',
      },
      clientUpdatedAt: '2026-02-01T00:00:00.000Z',
    };

    const [resultA] = await race(
      (tx) => tx.result.update({ where: { id: result.id }, data: { time: 60.1, updatedAt: T_B } }),
      () => service.push([eventA], trainer(club.id)),
    );

    expect(resultA!.status).toBe('applied');
    const newId = (resultA!.serverVersion as { id: string } | undefined)?.id;
    expect(newId).toBeDefined();
    expect(newId).not.toBe(result.id);
    expect((await gateway.findById('results', result.id, club.id))?.time).toBe(60.1);
    expect((await gateway.findById('results', newId!, club.id))?.time).toBe(61.5);
  });

  it('AC-IU-101-5: die Vorbedingung trifft keine Zeile eines fremden Vereins', async () => {
    const clubA = await createTestClub(prisma, 'Verein A');
    const clubB = await createTestClub(prisma, 'Verein B');
    const foreign = await prisma.group.create({ data: { clubId: clubB.id, name: 'Fremd', description: '', updatedAt: T0 } });
    const eventId = randomUUID();

    await expect(
      gateway.applyAndMarkProcessed(
        { kind: 'update', store: 'groups', id: foreign.id, clubId: clubA.id, payload: { name: 'Übernahme' }, notNewerThan: T_B },
        { id: eventId, clubId: clubA.id, store: 'groups', action: 'update' },
      ),
    ).rejects.toMatchObject({ code: 'P2025' });
    expect((await gateway.findById('groups', foreign.id))?.name).toBe('Fremd');
    expect(await gateway.isEventProcessed(eventId, clubA.id)).toBe(false);
  });
});
