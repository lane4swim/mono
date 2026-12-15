// TC-108 (IU-116): Konten mit Rolle "athlete" ohne Staff-Rolle erhalten
// beim Pull nur ihre eigenen Ergebnisse. Löschmarkierungen bleiben
// unverändert (sie enthalten keine Personendaten). trainer/admin und
// kombinierte Konten (athlete + trainer) sehen weiterhin alle Ergebnisse.
import { describe, it, expect } from 'vitest';
import { MODULE_KEYS } from '@lane1/shared-types';
import { createSyncService } from '../../src/modules/sync/sync.service.js';
import { InMemorySyncGateway } from '../../src/modules/sync/sync.gateway.memory.js';
import type { TombstoneRecord } from '../../src/modules/sync/sync.gateway.js';

const CLUB = '11111111-1111-1111-1111-111111111111';
const OWN = '55555555-5555-5555-5555-555555555555';
const OTHER = '66666666-6666-6666-6666-666666666666';
const T = new Date('2026-06-01T00:00:00.000Z');

function result(id: string, athleteId: string) {
  return { id, clubId: CLUB, athleteId, event: '100 Freistil', time: 61.2, date: T, course: 'LCM', competitionId: null, place: null, isPB: false, createdAt: T, updatedAt: T, deletedAt: null };
}

function setup(tombstones: TombstoneRecord[] = []) {
  const gateway = new InMemorySyncGateway(tombstones);
  gateway.seed('results', result('r-own', OWN));
  gateway.seed('results', result('r-other', OTHER));
  const service = createSyncService({ gateway, pullSettleMs: 0 });
  return { service };
}

const requester = (roles: string[], athleteId: string | null) =>
  ({ userId: 'u1', clubId: CLUB, roles, athleteId, enabledModules: MODULE_KEYS }) as Parameters<ReturnType<typeof createSyncService>['pull']>[1];

const resultIds = (changes: Array<{ store: string; entityId: string; action: string }>) =>
  changes.filter((c) => c.store === 'results' && c.action !== 'delete').map((c) => c.entityId).sort();

describe('TC-108 pull "results" je Rolle', () => {
  it('AC-IU-116-1: Athlet:in erhält nur die eigenen Ergebnisse', async () => {
    const { service } = setup();
    const { changes } = await service.pull({}, requester(['athlete'], OWN));
    expect(resultIds(changes)).toEqual(['r-own']);
  });

  it('AC-IU-116-1: Athlet:in ohne verknüpftes Profil erhält keine Ergebnisse', async () => {
    const { service } = setup();
    const { changes } = await service.pull({}, requester(['athlete'], null));
    expect(resultIds(changes)).toEqual([]);
  });

  it('AC-IU-116-1: Löschmarkierungen für "results" bleiben unverändert erhalten', async () => {
    const { service } = setup([{ clubId: CLUB, store: 'results', entityId: 'r-purged', deletedAt: T }]);
    const { changes } = await service.pull({}, requester(['athlete'], OWN));
    expect(changes.some((c) => c.store === 'results' && c.entityId === 'r-purged' && c.action === 'delete')).toBe(true);
  });

  it.each([
    [['trainer']],
    [['admin']],
    [['athlete', 'trainer']],
  ])('AC-IU-116-2: %j erhält weiterhin alle Ergebnisse des Vereins', async (roles) => {
    const { service } = setup();
    const { changes } = await service.pull({}, requester(roles, OWN));
    expect(resultIds(changes)).toEqual(['r-other', 'r-own']);
  });
});
