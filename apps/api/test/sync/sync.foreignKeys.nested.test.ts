// TC-132: verschachtelte Referenzen beim Push — Anwesenheit einer Einheit
// (attendance[].athleteId), Vorlagen eines Planzyklus
// (weeks[].days[].templateId) und die Quell-Normtabelle eines Wettkampfs
// (manualRequirements.sourceSetId). Jede gesetzte Referenz muss auf einen
// aktiven Datensatz des eigenen Vereins zeigen; eine Referenz auf einen
// fremden, nicht existierenden oder gelöschten (deletedAt gesetzt)
// Datensatz weist das Event mit `foreign_entity_missing` ab.
import { describe, it, expect } from 'vitest';
import { createSyncService } from '../../src/modules/sync/sync.service.js';
import { InMemorySyncGateway } from '../../src/modules/sync/sync.gateway.memory.js';
import { MODULE_KEYS, type EntityStoreName } from '@lane1/shared-types';

const CLUB_A = '11111111-1111-1111-1111-111111111111';
const CLUB_B = '22222222-2222-2222-2222-222222222222';
const TRAINER = { userId: '77777777-0000-0000-0000-000000000001', clubId: CLUB_A, roles: ['trainer'] as const, athleteId: null, enabledModules: MODULE_KEYS };

const OWN_ATHLETE = '55555555-5555-5555-5555-555555555551';
const OTHER_OWN_ATHLETE = '55555555-5555-5555-5555-555555555552';
const FOREIGN_ATHLETE = '66666666-6666-6666-6666-666666666661';
const OWN_TEMPLATE = '44444444-4444-4444-4444-444444444441';
const FOREIGN_TEMPLATE = '44444444-4444-4444-4444-444444444442';
const OWN_SET = '33333333-3333-3333-3333-333333333331';
const FOREIGN_SET = '33333333-3333-3333-3333-333333333332';
const SESSION_ID = '88888888-8888-8888-8888-888888888881';
const CYCLE_ID = '99999999-9999-9999-9999-999999999991';
const COMPETITION_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';

function setup() {
  const gateway = new InMemorySyncGateway();
  const service = createSyncService({ gateway, pullSettleMs: 0 });
  const now = new Date();
  const athlete = (id: string, clubId: string, deletedAt: Date | null = null) => gateway.seed('athletes', {
    id, clubId, firstName: 'Test', lastName: id.slice(-2), birthdate: now, gender: 'w', groupId: null,
    joinDate: now, active: true, notes: '', createdAt: now, updatedAt: now, deletedAt,
  });
  const template = (id: string, clubId: string, deletedAt: Date | null = null) => gateway.seed('templates', {
    id, clubId, name: 'Vorlage', description: '', tags: [], poolLength: null, sets: [], createdAt: now, updatedAt: now, deletedAt,
  });
  const requiredTimeSet = (id: string, clubId: string, deletedAt: Date | null = null) => gateway.seed('requiredTimeSets', {
    id, clubId, name: 'Normen', description: '', rules: [], qualifyingWindow: { from: null, to: null, course: null },
    createdAt: now, updatedAt: now, deletedAt,
  });
  athlete(OWN_ATHLETE, CLUB_A);
  athlete(OTHER_OWN_ATHLETE, CLUB_A);
  athlete(FOREIGN_ATHLETE, CLUB_B);
  template(OWN_TEMPLATE, CLUB_A);
  template(FOREIGN_TEMPLATE, CLUB_B);
  requiredTimeSet(OWN_SET, CLUB_A);
  requiredTimeSet(FOREIGN_SET, CLUB_B);
  return { gateway, service, athlete, template, requiredTimeSet };
}

function session(athleteIds: string[], overrides: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  return {
    id: SESSION_ID, clubId: CLUB_A, date: now, groupId: null, planId: null, trainerNote: '',
    attendance: athleteIds.map((athleteId) => ({ athleteId, present: true, rpe: null, note: '' })),
    createdAt: now, updatedAt: now, ...overrides,
  };
}

function planCycle(templateIds: string[]) {
  const now = new Date().toISOString();
  return {
    id: CYCLE_ID, clubId: CLUB_A, name: 'Zyklus', description: '',
    weeks: [
      { weekOffset: 0, label: '', days: templateIds.slice(0, 1).map((templateId) => ({ dayOfWeek: 0, templateId })) },
      { weekOffset: 1, label: '', days: templateIds.slice(1).map((templateId, i) => ({ dayOfWeek: i + 1, templateId })) },
    ],
    createdAt: now, updatedAt: now,
  };
}

function competition(sourceSetId: string | null | undefined) {
  const now = new Date().toISOString();
  return {
    id: COMPETITION_ID, clubId: CLUB_A, name: 'Bezirksmeisterschaft', date: now, location: '', course: 'SCM', notes: '',
    ...(sourceSetId === undefined ? {} : {
      manualRequirements: { rules: [], qualifyingWindow: { from: null, to: null, course: null }, sourceSetId, sourceSetName: 'Normen' },
    }),
    createdAt: now, updatedAt: now,
  };
}

let eventCounter = 0;
async function push(service: ReturnType<typeof setup>['service'], store: EntityStoreName, payload: Record<string, unknown>, action: 'create' | 'update' = 'create') {
  const [result] = await service.push(
    [{ id: `evt-nested-${++eventCounter}`, store, entityId: payload.id as string, action, payload, clientUpdatedAt: payload.updatedAt as string }],
    TRAINER,
  );
  return result!;
}

describe('TC-132: verschachtelte Referenzen beim Push', () => {
  describe('Anwesenheit einer Einheit (attendance[].athleteId)', () => {
    it('nimmt eine Einheit mit Athlet:innen des eigenen Vereins an', async () => {
      const { service } = setup();
      expect((await push(service, 'sessions', session([OWN_ATHLETE, OTHER_OWN_ATHLETE]))).status).toBe('applied');
    });

    it('lehnt eine Einheit ab, deren Anwesenheit eine Athletin eines fremden Vereins enthält (AC-IU-110-1)', async () => {
      const { service, gateway } = setup();
      const result = await push(service, 'sessions', session([OWN_ATHLETE, FOREIGN_ATHLETE]));
      expect(result).toMatchObject({ status: 'error', code: 'foreign_entity_missing' });
      expect(await gateway.findById('sessions', SESSION_ID)).toBeNull();
    });

    it('lehnt eine nicht existierende Athleten-ID ab (dieselbe Meldung, kein Existenz-Orakel)', async () => {
      const { service } = setup();
      const result = await push(service, 'sessions', session(['66666666-6666-6666-6666-666666666669']));
      expect(result).toMatchObject({ status: 'error', code: 'foreign_entity_missing' });
    });

    it('nimmt eine Einheit ohne Anwesenheitseinträge an', async () => {
      const { service } = setup();
      expect((await push(service, 'sessions', session([]))).status).toBe('applied');
    });

    it('lehnt eine historische Einheit ab, deren Anwesenheit eine inzwischen gelöschte Athletin enthält (AC-IU-110-3)', async () => {
      const { service, gateway, athlete } = setup();
      const deletedAthlete = '55555555-5555-5555-5555-555555555559';
      athlete(deletedAthlete, CLUB_A);
      const historic = session([OWN_ATHLETE, deletedAthlete], { date: '2026-01-12T00:00:00.000Z' });
      expect((await push(service, 'sessions', historic)).status).toBe('applied');

      // Die Athletin wird gelöscht (deletedAt gesetzt); danach wird die
      // unveränderte Einheit erneut gepusht.
      athlete(deletedAthlete, CLUB_A, new Date());
      const later = new Date(Date.now() + 1000).toISOString();
      const result = await push(service, 'sessions', { ...historic, trainerNote: 'nachgetragen', updatedAt: later }, 'update');
      expect(result).toMatchObject({ status: 'error', code: 'foreign_entity_missing' });
      expect((await gateway.findById('sessions', SESSION_ID))?.trainerNote).toBe('');
    });
  });

  describe('Planzyklus (weeks[].days[].templateId)', () => {
    it('nimmt einen Zyklus mit Vorlagen des eigenen Vereins an', async () => {
      const { service } = setup();
      expect((await push(service, 'planCycles', planCycle([OWN_TEMPLATE, OWN_TEMPLATE]))).status).toBe('applied');
    });

    it('lehnt einen Zyklus mit einer Vorlage eines fremden Vereins ab (AC-IU-110-2)', async () => {
      const { service, gateway } = setup();
      const result = await push(service, 'planCycles', planCycle([OWN_TEMPLATE, FOREIGN_TEMPLATE]));
      expect(result).toMatchObject({ status: 'error', code: 'foreign_entity_missing' });
      expect(await gateway.findById('planCycles', CYCLE_ID)).toBeNull();
    });

    it('lehnt einen Zyklus mit einer gelöschten Vorlage ab', async () => {
      const { service, template } = setup();
      const deletedTemplate = '44444444-4444-4444-4444-444444444449';
      template(deletedTemplate, CLUB_A, new Date());
      const result = await push(service, 'planCycles', planCycle([OWN_TEMPLATE, deletedTemplate]));
      expect(result).toMatchObject({ status: 'error', code: 'foreign_entity_missing' });
    });
  });

  describe('Wettkampf (manualRequirements.sourceSetId)', () => {
    it('nimmt eine Normtabelle des eigenen Vereins an', async () => {
      const { service } = setup();
      expect((await push(service, 'competitions', competition(OWN_SET))).status).toBe('applied');
    });

    it('nimmt sourceSetId = null und fehlende manualRequirements an (AC-IU-110-2)', async () => {
      const { service } = setup();
      expect((await push(service, 'competitions', competition(null))).status).toBe('applied');
      const { service: other } = setup();
      expect((await push(other, 'competitions', competition(undefined))).status).toBe('applied');
    });

    it('lehnt eine Normtabelle eines fremden Vereins ab (AC-IU-110-2)', async () => {
      const { service, gateway } = setup();
      const result = await push(service, 'competitions', competition(FOREIGN_SET));
      expect(result).toMatchObject({ status: 'error', code: 'foreign_entity_missing' });
      expect(await gateway.findById('competitions', COMPETITION_ID)).toBeNull();
    });

    it('lehnt eine gelöschte Normtabelle ab', async () => {
      const { service, requiredTimeSet } = setup();
      const deletedSet = '33333333-3333-3333-3333-333333333339';
      requiredTimeSet(deletedSet, CLUB_A, new Date());
      const result = await push(service, 'competitions', competition(deletedSet));
      expect(result).toMatchObject({ status: 'error', code: 'foreign_entity_missing' });
    });
  });
});
