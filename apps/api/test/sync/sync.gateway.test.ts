// TC-135 (IU-101): Schutz gegen verlorene Aktualisierungen bei gleichzeitigen
// Sync-Schreibvorgängen. push() lädt den bestehenden Datensatz VOR der
// Schreibtransaktion; schreibt ein anderes Gerät dieselbe Zeile genau
// dazwischen, muss die Schreibtransaktion den aktuellen Stand erneut prüfen
// und das veraltete Event wie im sequentiellen Fall behandeln (Konflikt bzw.
// "insert-as-new" für "results"), statt den neueren Stand zu überschreiben.
import { describe, it, expect } from 'vitest';
import type { EntityStoreName } from '@lane1/shared-types';
import { MODULE_KEYS } from '@lane1/shared-types';
import { createSyncService } from '../../src/modules/sync/sync.service.js';
import { InMemorySyncGateway } from '../../src/modules/sync/sync.gateway.memory.js';
import type { SyncWriteOperation, ApplyOutcome, SyncRecord } from '../../src/modules/sync/sync.gateway.js';

const CLUB_A = '11111111-1111-1111-1111-111111111111';
const CLUB_B = '22222222-2222-2222-2222-222222222222';
const GROUP_ID = '33333333-3333-3333-3333-333333333333';
const ATHLETE_ID = '55555555-5555-5555-5555-555555555555';
const RESULT_ID = '44444444-4444-4444-4444-444444444444';
const PLAN_ID = '99999999-6666-6666-6666-666666666661';
const COMMENT_ID = '99999999-5555-5555-5555-555555555551';
const TRAINER_USER_ID = '77777777-0000-0000-0000-000000000001';
const ATHLETE_USER_ID = '77777777-0000-0000-0000-000000000002';

const T_OLD = '2026-06-01T00:00:00.000Z';
const T_CLIENT = '2026-06-05T00:00:00.000Z';
const T_CONCURRENT = '2026-06-10T00:00:00.000Z';

const asTrainer = (clubId: string) => ({ userId: TRAINER_USER_ID, clubId, roles: ['trainer'] as const, athleteId: null, enabledModules: MODULE_KEYS });
const asAthlete = (clubId: string) => ({ userId: ATHLETE_USER_ID, clubId, roles: ['athlete'] as const, athleteId: ATHLETE_ID, enabledModules: MODULE_KEYS });

// Simuliert ein zweites Gerät, dessen Schreibvorgang GENAU zwischen der
// Vorabladung in push() und der Schreibtransaktion dieses Aufrufs committet.
class RacingGateway extends InMemorySyncGateway {
  private pending: Array<{ store: EntityStoreName; record: SyncRecord }> = [];

  commitConcurrentlyBeforeNextWrite(store: EntityStoreName, record: SyncRecord): void {
    this.pending.push({ store, record });
  }

  override async applyAndMarkProcessed(
    operation: SyncWriteOperation,
    event: { id: string; clubId: string; store: EntityStoreName; action: string },
  ): Promise<ApplyOutcome> {
    for (const { store, record } of this.pending.splice(0)) this.seed(store, record);
    return super.applyAndMarkProcessed(operation, event);
  }
}

function groupRow(name: string, updatedAt: string, clubId = CLUB_A): SyncRecord {
  return { id: GROUP_ID, clubId, name, description: '', createdAt: new Date(T_OLD), updatedAt: new Date(updatedAt), deletedAt: null };
}

function groupPayload(name: string, updatedAt: string) {
  return { id: GROUP_ID, clubId: CLUB_A, name, description: '', createdAt: T_OLD, updatedAt };
}

function seedAthlete(gateway: InMemorySyncGateway) {
  gateway.seed('athletes', {
    id: ATHLETE_ID, clubId: CLUB_A, firstName: 'Mara', lastName: 'Vogel', birthdate: new Date('2009-03-14T00:00:00.000Z'), gender: 'w', groupId: null,
    joinDate: new Date('2019-08-01T00:00:00.000Z'), active: true, notes: '', createdAt: new Date(T_OLD), updatedAt: new Date(T_OLD), deletedAt: null,
  });
}

function resultRow(time: number, updatedAt: string): SyncRecord {
  return { id: RESULT_ID, clubId: CLUB_A, athleteId: ATHLETE_ID, event: '100 Freistil', time, date: new Date(T_OLD), course: 'LCM', competitionId: null, place: null, isPB: false, createdAt: new Date(T_OLD), updatedAt: new Date(updatedAt), deletedAt: null };
}

function setup() {
  const gateway = new RacingGateway();
  const service = createSyncService({ gateway, pullSettleMs: 0 });
  return { gateway, service };
}

describe('TC-135 InMemorySyncGateway — Vorbedingung im Schreibvorgang', () => {
  it('wendet ein Update nicht an, wenn die Zeile neuer ist als notNewerThan, und schreibt keinen Ledger-Eintrag', async () => {
    const gateway = new InMemorySyncGateway();
    gateway.seed('groups', groupRow('Serverstand', T_CONCURRENT));
    const outcome = await gateway.applyAndMarkProcessed(
      { kind: 'update', store: 'groups', id: GROUP_ID, clubId: CLUB_A, payload: { name: 'Alt' }, notNewerThan: new Date(T_CLIENT) },
      { id: 'evt-stale', clubId: CLUB_A, store: 'groups', action: 'update' },
    );
    expect(outcome).toBe('stale');
    expect((await gateway.findById('groups', GROUP_ID))?.name).toBe('Serverstand');
    expect(await gateway.isEventProcessed('evt-stale', CLUB_A)).toBe(false);
  });

  it('wendet ein Löschen nicht an, wenn die Zeile neuer ist als notNewerThan', async () => {
    const gateway = new InMemorySyncGateway();
    gateway.seed('groups', groupRow('Serverstand', T_CONCURRENT));
    const outcome = await gateway.applyAndMarkProcessed(
      { kind: 'softDelete', store: 'groups', id: GROUP_ID, clubId: CLUB_A, notNewerThan: new Date(T_CLIENT) },
      { id: 'evt-stale-del', clubId: CLUB_A, store: 'groups', action: 'delete' },
    );
    expect(outcome).toBe('stale');
    expect((await gateway.findById('groups', GROUP_ID))?.deletedAt).toBeNull();
  });

  it('wendet ein Update an, wenn die Zeile gleich alt oder älter ist', async () => {
    const gateway = new InMemorySyncGateway();
    gateway.seed('groups', groupRow('Serverstand', T_CLIENT));
    const outcome = await gateway.applyAndMarkProcessed(
      { kind: 'update', store: 'groups', id: GROUP_ID, clubId: CLUB_A, payload: { name: 'Neu' }, notNewerThan: new Date(T_CLIENT) },
      { id: 'evt-ok', clubId: CLUB_A, store: 'groups', action: 'update' },
    );
    expect(outcome).toBe('applied');
    expect((await gateway.findById('groups', GROUP_ID))?.name).toBe('Neu');
  });

  it('AC-IU-101-5: prüft die Vorbedingung nur gegen die Zeile des eigenen Vereins', async () => {
    const gateway = new InMemorySyncGateway();
    gateway.seed('groups', groupRow('Fremd', T_OLD, CLUB_B));
    await expect(
      gateway.applyAndMarkProcessed(
        { kind: 'update', store: 'groups', id: GROUP_ID, clubId: CLUB_A, payload: { name: 'Übernahme' }, notNewerThan: new Date(T_CLIENT) },
        { id: 'evt-foreign', clubId: CLUB_A, store: 'groups', action: 'update' },
      ),
    ).rejects.toMatchObject({ code: 'P2025' });
    expect((await gateway.findById('groups', GROUP_ID))?.name).toBe('Fremd');
    expect(await gateway.isEventProcessed('evt-foreign', CLUB_A)).toBe(false);
  });
});

describe('TC-135 syncService.push — gleichzeitige Schreibvorgänge', () => {
  it('AC-IU-101-1: das ältere Event verliert gegen ein gleichzeitig committetes neueres und meldet conflict mit serverVersion', async () => {
    const { gateway, service } = setup();
    gateway.seed('groups', groupRow('Ausgangsstand', T_OLD));
    gateway.commitConcurrentlyBeforeNextWrite('groups', groupRow('Gerät B', T_CONCURRENT));

    const results = await service.push(
      [{ id: 'evt-a', store: 'groups', entityId: GROUP_ID, action: 'update', payload: groupPayload('Gerät A', T_CLIENT), clientUpdatedAt: T_CLIENT }],
      asTrainer(CLUB_A),
    );

    expect(results[0]!.status).toBe('conflict');
    expect((results[0]!.serverVersion as { name: string }).name).toBe('Gerät B');
    expect((await gateway.findById('groups', GROUP_ID))?.name).toBe('Gerät B');
  });

  it('AC-IU-101-1: ein veraltetes Löschen verliert ebenfalls gegen ein gleichzeitiges neueres Update', async () => {
    const { gateway, service } = setup();
    gateway.seed('groups', groupRow('Ausgangsstand', T_OLD));
    gateway.commitConcurrentlyBeforeNextWrite('groups', groupRow('Gerät B', T_CONCURRENT));

    const results = await service.push(
      [{ id: 'evt-del', store: 'groups', entityId: GROUP_ID, action: 'delete', payload: null, clientUpdatedAt: T_CLIENT }],
      asTrainer(CLUB_A),
    );

    expect(results[0]!.status).toBe('conflict');
    expect((await gateway.findById('groups', GROUP_ID))?.deletedAt).toBeNull();
  });

  it('AC-IU-101-2: ein veraltetes "results"-Update wird bei einem gleichzeitigen neueren Stand als neuer Datensatz angelegt', async () => {
    const { gateway, service } = setup();
    seedAthlete(gateway);
    gateway.seed('results', resultRow(62.0, T_OLD));
    gateway.commitConcurrentlyBeforeNextWrite('results', resultRow(60.1, T_CONCURRENT));

    const payload = { id: RESULT_ID, clubId: CLUB_A, athleteId: ATHLETE_ID, event: '100 Freistil', time: 61.5, date: T_OLD, course: 'LCM', competitionId: null, place: null, isPB: false, createdAt: T_OLD, updatedAt: T_CLIENT };
    const results = await service.push(
      [{ id: 'evt-res', store: 'results', entityId: RESULT_ID, action: 'update', payload, clientUpdatedAt: T_CLIENT }],
      asTrainer(CLUB_A),
    );

    expect(results[0]!.status).toBe('applied');
    const newId = (results[0]!.serverVersion as { id: string } | undefined)?.id;
    expect(newId).toBeDefined();
    expect(newId).not.toBe(RESULT_ID);
    expect((await gateway.findById('results', RESULT_ID))?.time).toBe(60.1);
    expect((await gateway.findById('results', newId!))?.time).toBe(61.5);
  });

  it('AC-IU-101-3: Athlet:innen erhalten beim verlorenen Wettlauf dieselbe Konfliktantwort wie im sequentiellen Fall', async () => {
    const now = new Date();
    const plan = { id: PLAN_ID, clubId: CLUB_A, name: 'Woche', weekStart: now, groupId: null, status: 'aktiv', days: [], createdAt: now, updatedAt: now, deletedAt: null };
    const commentRow = (text: string, updatedAt: string): SyncRecord => ({
      id: COMMENT_ID, clubId: CLUB_A, targetStore: 'plans', targetId: PLAN_ID, entryId: null, authorId: ATHLETE_USER_ID, authorName: 'Mara Vogel',
      text, editedAt: null, createdAt: new Date(T_OLD), updatedAt: new Date(updatedAt), deletedAt: null,
    });
    const payload = { id: COMMENT_ID, clubId: CLUB_A, targetStore: 'plans', targetId: PLAN_ID, entryId: null, authorId: ATHLETE_USER_ID, authorName: 'Mara Vogel', text: 'Gerät A', editedAt: T_CLIENT, createdAt: T_OLD, updatedAt: T_CLIENT };
    const event = { id: 'evt-comment', store: 'comments' as const, entityId: COMMENT_ID, action: 'update' as const, payload, clientUpdatedAt: T_CLIENT };

    const sequential = setup();
    sequential.gateway.seed('plans', plan);
    sequential.gateway.seed('comments', commentRow('Gerät B', T_CONCURRENT));
    const expected = await sequential.service.push([event], asAthlete(CLUB_A));

    const racing = setup();
    racing.gateway.seed('plans', plan);
    racing.gateway.seed('comments', commentRow('Ausgangsstand', T_OLD));
    racing.gateway.commitConcurrentlyBeforeNextWrite('comments', commentRow('Gerät B', T_CONCURRENT));
    const actual = await racing.service.push([event], asAthlete(CLUB_A));

    expect(expected[0]!.status).toBe('conflict');
    expect(actual).toEqual(expected);
  });

  it('AC-IU-101-4: das verlierende Event erhält keinen Ledger-Eintrag; ein Retry liefert dasselbe Ergebnis', async () => {
    const { gateway, service } = setup();
    gateway.seed('groups', groupRow('Ausgangsstand', T_OLD));
    gateway.commitConcurrentlyBeforeNextWrite('groups', groupRow('Gerät B', T_CONCURRENT));
    const event = { id: 'evt-retry', store: 'groups' as const, entityId: GROUP_ID, action: 'update' as const, payload: groupPayload('Gerät A', T_CLIENT), clientUpdatedAt: T_CLIENT };

    const first = await service.push([event], asTrainer(CLUB_A));
    expect(await gateway.isEventProcessed('evt-retry', CLUB_A)).toBe(false);
    const retry = await service.push([event], asTrainer(CLUB_A));

    expect(first[0]!.status).toBe('conflict');
    expect(retry).toEqual(first);
    expect((await gateway.findById('groups', GROUP_ID))?.name).toBe('Gerät B');
  });
});
