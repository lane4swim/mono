import { describe, it, expect } from 'vitest';
import { getEntityDelegate, ENTITY_STORE_NAMES } from '../../src/db/entityRegistry.js';
import { Prisma, type PrismaClient } from '@prisma/client';
import { ENTITY_SCHEMAS } from '@lane1/shared-types';

// Ein Stub reicht hier völlig aus: der Test prüft nur, dass
// getEntityDelegate() für jeden Store-Namen ein UNTERSCHIEDLICHES,
// tatsächlich vorhandenes Objekt vom (Fake-)Prisma-Client zurückgibt —
// keine echte Datenbankverbindung nötig.
function makeFakePrismaClient(): PrismaClient {
  const makeDelegate = (name: string) => ({ __name: name, findMany: async () => [], findUnique: async () => null, create: async () => ({}), update: async () => ({}) });
  return {
    athlete: makeDelegate('athlete'),
    group: makeDelegate('group'),
    competition: makeDelegate('competition'),
    startlistEntry: makeDelegate('startlistEntry'),
    result: makeDelegate('result'),
    exercise: makeDelegate('exercise'),
    template: makeDelegate('template'),
    sectionTemplate: makeDelegate('sectionTemplate'),
    plan: makeDelegate('plan'),
    planCycle: makeDelegate('planCycle'),
    trainingSession: makeDelegate('trainingSession'),
    actionItem: makeDelegate('actionItem'),
    announcement: makeDelegate('announcement'),
    calendarEntry: makeDelegate('calendarEntry'),
    requiredTimeSet: makeDelegate('requiredTimeSet'),
    comment: makeDelegate('comment'),
  } as unknown as PrismaClient;
}

describe('getEntityDelegate', () => {
  const prisma = makeFakePrismaClient();

  it('liefert für jeden fachlichen Store ein Delegate', () => {
    ENTITY_STORE_NAMES.forEach((store) => {
      expect(() => getEntityDelegate(prisma, store)).not.toThrow();
    });
  });

  it('bildet "entries" korrekt auf das startlistEntry-Delegate ab (abweichender Name)', () => {
    const delegate = getEntityDelegate(prisma, 'entries') as unknown as { __name: string };
    expect(delegate.__name).toBe('startlistEntry');
  });

  it('bildet "sessions" korrekt auf das trainingSession-Delegate ab (abweichender Name)', () => {
    const delegate = getEntityDelegate(prisma, 'sessions') as unknown as { __name: string };
    expect(delegate.__name).toBe('trainingSession');
  });

  it('bildet "athletes" korrekt auf das athlete-Delegate ab', () => {
    const delegate = getEntityDelegate(prisma, 'athletes') as unknown as { __name: string };
    expect(delegate.__name).toBe('athlete');
  });

  it('bildet "planCycles" korrekt auf das planCycle-Delegate ab', () => {
    const delegate = getEntityDelegate(prisma, 'planCycles') as unknown as { __name: string };
    expect(delegate.__name).toBe('planCycle');
  });

  it('liefert für jeden Store ein Delegate mit den erwarteten CRUD-Methoden', () => {
    ENTITY_STORE_NAMES.forEach((store) => {
      const delegate = getEntityDelegate(prisma, store);
      expect(typeof delegate.findMany).toBe('function');
      expect(typeof delegate.findUnique).toBe('function');
      expect(typeof delegate.create).toBe('function');
      expect(typeof delegate.update).toBe('function');
    });
  });
});

describe('ENTITY_STORE_NAMES', () => {
  it('enthält genau die sechzehn fachlichen Stores (ohne "users")', () => {
    expect(ENTITY_STORE_NAMES).toHaveLength(16);
    expect(ENTITY_STORE_NAMES).not.toContain('users');
  });
});

// Der Sync-Push schreibt den geparsten Payload direkt ins Prisma-Modell
// (sync.gateway.ts: applyAndMarkProcessed()). Ein Schemafeld ohne Spalte
// lässt JEDEN Schreibvorgang dieses Stores mit einem Prisma-
// Validierungsfehler scheitern. Der In-Memory-Gateway der übrigen Tests
// nimmt jedes Feld an — nur dieser Abgleich bemerkt die Abweichung.
describe('ENTITY_SCHEMAS gegen die Prisma-Modelle', () => {
  const prisma = makeFakePrismaClient();

  it.each(ENTITY_STORE_NAMES)('jedes Feld des Schemas für "%s" hat eine Spalte', (store) => {
    const delegateName = (getEntityDelegate(prisma, store) as unknown as { __name: string }).__name;
    const model = Prisma.dmmf.datamodel.models.find((m) => m.name.charAt(0).toLowerCase() + m.name.slice(1) === delegateName);
    expect(model, `Prisma-Modell für "${store}"`).toBeDefined();
    const columns = new Set(model!.fields.map((f) => f.name));
    const fields = Object.keys(ENTITY_SCHEMAS[store].shape);
    expect(fields.filter((field) => !columns.has(field))).toEqual([]);
  });
});
