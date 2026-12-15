// Lasttest der Sync-API (POST /api/sync/push, GET /api/sync/pull).
//
// Startet die echte API als Kindprozess gegen eine echte PostgreSQL-
// Datenbank und spricht sie per HTTP mit vielen virtuellen Geräten
// gleichzeitig an. Jedes Szenario prüft, dass die Daten unter Last korrekt
// bleiben (nichts verloren, nichts doppelt, nichts in einen fremden Verein,
// keine Serverfehler), und berichtet Latenz-Perzentile und Durchsatz.
// Latenz-Obergrenzen gelten nur, wenn LOAD_MAX_PUSH_P95_MS bzw.
// LOAD_MAX_PULL_P95_MS gesetzt sind.
//
// Aufruf: siehe README, „Lasttests“. Die Datenbank wird vorher und nachher
// geleert.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  resolveProfile,
  latencyBudgetMs,
  startApiServer,
  measure,
  printReport,
  deviceToken,
  mixedBatch,
  athleteCreateEvent,
  athleteUpdateEvent,
  inParallel,
  sleep,
  Device,
  Recorder,
  type ApiServer,
  type PullChange,
  type PushEvent,
  type PushResult,
  type ScenarioReport,
} from './harness.js';
import { getTestPrisma, closeTestPrisma, truncateAll, createTestClub } from '../test-integration/helpers.js';

const profile = resolveProfile();
const prisma = getTestPrisma();
const reports: ScenarioReport[] = [];

let server: ApiServer;
const clubIds: string[] = [];

beforeAll(async () => {
  await truncateAll();
  server = await startApiServer(profile);
  for (let i = 0; i < profile.clubs; i++) clubIds.push((await createTestClub(prisma, `Lastverein ${i + 1}`)).id);
}, 60_000);

afterAll(async () => {
  printReport(profile, reports);
  await server?.stop();
  await truncateAll();
  await closeTestPrisma();
}, 60_000);

async function devicesFor(clubId: string, count: number, recorder: Recorder): Promise<Device[]> {
  const devices: Device[] = [];
  for (let i = 0; i < count; i++) devices.push(new Device(server, await deviceToken(server.keyPair, clubId), recorder, clubId));
  return devices;
}

function expectAllApplied(results: PushResult[], events: PushEvent[]) {
  const notApplied = results.filter((r) => r.status !== 'applied');
  expect(notApplied, JSON.stringify(notApplied.slice(0, 3))).toEqual([]);
  expect(results.map((r) => r.eventId)).toEqual(events.map((e) => e.id));
}

// Alle nicht gelöschten Zeilen der vier Stores, die die Szenarien
// schreiben, je Verein als "store:id" — genau das muss ein vollständig
// synchronisiertes Gerät haben. Mit `changedAfter` nur die danach
// geänderten (für ein Gerät, das an dieser Stelle zu pullen begann).
async function storedKeys(clubId: string, changedAfter?: Date): Promise<Set<string>> {
  const where = { clubId, deletedAt: null, ...(changedAfter ? { updatedAt: { gt: changedAfter } } : {}) };
  const select = { id: true } as const;
  const [groups, athletes, exercises, results] = await Promise.all([
    prisma.group.findMany({ where, select }),
    prisma.athlete.findMany({ where, select }),
    prisma.exercise.findMany({ where, select }),
    prisma.result.findMany({ where, select }),
  ]);
  return new Set([
    ...groups.map((r) => `groups:${r.id}`),
    ...athletes.map((r) => `athletes:${r.id}`),
    ...exercises.map((r) => `exercises:${r.id}`),
    ...results.map((r) => `results:${r.id}`),
  ]);
}

function liveKeys(seen: Map<string, PullChange>): Set<string> {
  return new Set([...seen.values()].filter((c) => c.action !== 'delete').map((c) => `${c.store}:${c.entityId}`));
}

function expectSameKeys(actual: Set<string>, expected: Set<string>) {
  const missing = [...expected].filter((k) => !actual.has(k));
  const extra = [...actual].filter((k) => !expected.has(k));
  expect({ missing: missing.length, extra: extra.length, sampleMissing: missing.slice(0, 3), sampleExtra: extra.slice(0, 3) })
    .toEqual({ missing: 0, extra: 0, sampleMissing: [], sampleExtra: [] });
}

function expectWithinBudget(report: ScenarioReport) {
  const pushBudget = latencyBudgetMs('push');
  const pullBudget = latencyBudgetMs('pull');
  for (const [op, s] of Object.entries(report.requests)) {
    const budget = op.startsWith('push') ? pushBudget : pullBudget;
    if (budget !== null) expect(s.p95, `${report.scenario} ${op} p95`).toBeLessThanOrEqual(budget);
  }
}

describe(`Sync-API unter Last (Profil "${profile.name}")`, () => {
  it('steady push: viele Geräte in mehreren Vereinen pushen gleichzeitig gemischte Batches', async () => {
    const pushed = new Map<string, PushEvent[]>();
    const report = await measure(server, 'steady push', profile.clubs * profile.devicesPerClub, async (recorder) => {
      const devices = (await Promise.all(clubIds.map((id) => devicesFor(id, profile.devicesPerClub, recorder)))).flat();
      await inParallel(
        devices.map((device) => async () => {
          for (let b = 0; b < profile.pushBatchesPerDevice; b++) {
            const events = mixedBatch(device.clubId, profile.pushBatchSize);
            expectAllApplied(await device.push(events), events);
            const list = pushed.get(device.clubId) ?? [];
            list.push(...events);
            pushed.set(device.clubId, list);
          }
        }),
      );
    });
    reports.push(report);

    expect(report.nonOkResponses).toBe(0);
    for (const clubId of clubIds) {
      const expected = new Set(pushed.get(clubId)!.map((e) => `${e.store}:${e.entityId}`));
      expectSameKeys(await storedKeys(clubId), expected);
    }
    expectWithinBudget(report);
  });

  it('max batches: Geräte pushen gleichzeitig Batches mit 500 Events (das Limit je Anfrage)', async () => {
    const report = await measure(server, 'max batches', profile.largeBatchDevices, async (recorder) => {
      const devices: Device[] = [];
      for (let i = 0; i < profile.largeBatchDevices; i++) {
        devices.push(...(await devicesFor(clubIds[i % clubIds.length]!, 1, recorder)));
      }
      await inParallel(
        devices.map((device) => async () => {
          for (let b = 0; b < profile.largeBatchesPerDevice; b++) {
            const events = mixedBatch(device.clubId, 500);
            expectAllApplied(await device.push(events, 'push(500)'), events);
          }
        }),
      );
    });
    reports.push(report);
    expect(report.nonOkResponses).toBe(0);
    expectWithinBudget(report);
  });

  it('cold start: viele neue Geräte je Verein pullen gleichzeitig den gesamten Bestand', async () => {
    // Alles bisher Geschriebene muss zuerst aus der Wartezeit heraus sein.
    await sleep(profile.pullSettleMs + 500);
    const expectedByClub = new Map<string, Set<string>>();
    for (const clubId of clubIds) expectedByClub.set(clubId, await storedKeys(clubId));

    const pulledByDevice: Array<{ clubId: string; seen: Map<string, PullChange> }> = [];
    const report = await measure(server, 'cold start pull', profile.clubs * profile.coldPullDevicesPerClub, async (recorder) => {
      const devices = (await Promise.all(clubIds.map((id) => devicesFor(id, profile.coldPullDevicesPerClub, recorder)))).flat();
      await inParallel(
        devices.map((device) => async () => {
          const seen = new Map<string, PullChange>();
          await device.pullAll(null, seen);
          pulledByDevice.push({ clubId: device.clubId, seen });
        }),
      );
    });
    reports.push(report);

    expect(report.nonOkResponses).toBe(0);
    // Jedes Gerät hat genau die Zeilen des eigenen Vereins: keine fehlt
    // (Pagination unter Last), keine stammt aus einem anderen Verein
    // (Vereins-Scoping).
    for (const { clubId, seen } of pulledByDevice) expectSameKeys(liveKeys(seen), expectedByClub.get(clubId)!);
    expectWithinBudget(report);
  });

  // TC-103 (NFR-SEC-006): Geräte verschiedener Personen hinter einer
  // gemeinsamen Adresse (Vereinsheim-WLAN) schließen den Erstabgleich ohne
  // ein einziges 429 ab; die Limits gelten je Person, nicht je IP.
  it('shared IP: viele Personen hinter einer Adresse pullen gleichzeitig den gesamten Bestand ohne 429', async () => {
    await sleep(profile.pullSettleMs + 500);
    const clubId = clubIds[0]!;
    const expected = await storedKeys(clubId);
    const sharedIp = '192.168.100.1';

    const seenByDevice: Array<Map<string, PullChange>> = [];
    const report = await measure(server, 'shared IP pull', profile.sharedIpDevices, async (recorder) => {
      const devices: Device[] = [];
      for (let i = 0; i < profile.sharedIpDevices; i++) {
        devices.push(new Device(server, await deviceToken(server.keyPair, clubId), recorder, clubId, sharedIp));
      }
      await inParallel(
        devices.map((device) => async () => {
          const seen = new Map<string, PullChange>();
          await device.pullAll(null, seen);
          seenByDevice.push(seen);
        }),
      );
    });
    reports.push(report);

    expect(report.rateLimited).toBe(0);
    expect(report.nonOkResponses).toBe(0);
    for (const seen of seenByDevice) expectSameKeys(liveKeys(seen), expected);
  });

  it('pull while pushing: Geräte, die während starker Schreiblast pullen, erhalten am Ende jede Zeile', async () => {
    await sleep(profile.pullSettleMs + 500);
    const startedAt = (await prisma.$queryRaw<Array<{ now: Date }>>`SELECT now() AS now`)[0]!.now;
    const readerState: Array<{ device: Device; seen: Map<string, PullChange>; cursor: string | null }> = [];
    const report = await measure(
      server,
      'pull while pushing',
      profile.clubs * (profile.liveWritersPerClub + profile.liveReadersPerClub),
      async (recorder) => {
        const writers = (await Promise.all(clubIds.map((id) => devicesFor(id, profile.liveWritersPerClub, recorder)))).flat();
        const readers = (await Promise.all(clubIds.map((id) => devicesFor(id, profile.liveReadersPerClub, recorder)))).flat();

        // Lesende Geräte starten am aktuellen Ende des Bestands, wie ein
        // bereits synchronisiertes Gerät: Cursor = jetzige Datenbankzeit.
        // Alles davor ist nach der Wartezeit oben sicher committet.
        const startCursor = startedAt.toISOString();
        for (const device of readers) readerState.push({ device, seen: new Map<string, PullChange>(), cursor: startCursor });

        let writing = true;
        const writes = inParallel(
          writers.map((device) => async () => {
            for (let b = 0; b < profile.liveBatchesPerWriter; b++) {
              const events = mixedBatch(device.clubId, profile.pushBatchSize);
              expectAllApplied(await device.push(events), events);
            }
          }),
        ).finally(() => {
          writing = false;
        });
        const polls = inParallel(
          readerState.map((state) => async () => {
            while (writing) {
              state.cursor = await state.device.pullAll(state.cursor, state.seen, 'pull(poll)');
              await sleep(1000);
            }
          }),
        );
        await Promise.all([writes, polls]);

        // Ein weiterer regulärer Sync-Zyklus nach Ablauf der Wartezeit.
        await sleep(profile.pullSettleMs + 500);
        await inParallel(
          readerState.map((state) => async () => {
            state.cursor = await state.device.pullAll(state.cursor, state.seen, 'pull(poll)');
          }),
        );
      },
    );
    reports.push(report);

    expect(report.nonOkResponses).toBe(0);
    // Jedes Gerät hat genau die Zeilen, die seit seinem Start geschrieben
    // wurden — nicht mehr, nicht weniger.
    for (const { device, seen } of readerState) expectSameKeys(liveKeys(seen), await storedKeys(device.clubId, startedAt));
  });

  it('retry storm: derselbe Batch, mehrfach gleichzeitig gesendet, wird genau einmal angewendet', async () => {
    const clubId = clubIds[0]!;
    const before = await storedKeys(clubId);
    const batches: PushEvent[][] = [];
    const report = await measure(server, 'retry storm', profile.retryBatches * profile.retryCopies, async (recorder) => {
      const devices = await devicesFor(clubId, profile.retryCopies, recorder);
      for (let b = 0; b < profile.retryBatches; b++) batches.push(mixedBatch(clubId, profile.pushBatchSize));
      await inParallel(
        batches.flatMap((events) =>
          devices.map((device) => async () => {
            // Jede Kopie muss "applied" melden: die Wiederholung eines
            // Events, das eine andere Kopie schon schrieb, beantwortet das
            // Ledger (synced_events).
            expectAllApplied(await device.push(events, 'push(retry)'), events);
          }),
        ),
      );
    });
    reports.push(report);

    expect(report.nonOkResponses).toBe(0);
    const events = batches.flat();
    const expected = new Set([...before, ...events.map((e) => `${e.store}:${e.entityId}`)]);
    expectSameKeys(await storedKeys(clubId), expected);
    expect(await prisma.syncedEvent.count({ where: { id: { in: events.map((e) => e.id) } } })).toBe(events.length);
  });

  // Gleichzeitige Änderungen derselben Zeile: die Schreibtransaktion prüft
  // die Konfliktregel erneut gegen den Stand im Moment des Schreibens (siehe
  // SyncWriteOperation.notNewerThan in sync.gateway.ts). Ein Event, dessen
  // clientUpdatedAt vor dem Stand einer gleichzeitig committeten Änderung
  // liegt, erhält "conflict" statt die neuere Fassung zu überschreiben.
  // Gespeichert bleibt deshalb je Datensatz die als "applied" gemeldete
  // Fassung mit dem jüngsten clientUpdatedAt.
  it('concurrent edits: viele Geräte ändern gleichzeitig dieselben Athlet:innen, ohne Fehler und ohne vermischte Datensätze', async () => {
    const clubId = clubIds[0]!;
    const athleteIds = Array.from({ length: profile.editAthletes }, () => randomUUID());
    const applied = new Map<string, Set<string>>(athleteIds.map((id) => [id, new Set<string>()]));
    // Je Datensatz die als "applied" gemeldeten Fassungen mit ihrem clientUpdatedAt.
    const appliedAt = new Map<string, Array<{ name: string; at: number }>>(athleteIds.map((id) => [id, []]));
    const statuses = { applied: 0, conflict: 0, error: 0 };

    const report = await measure(server, 'concurrent edits', profile.editDevices, async (recorder) => {
      const devices = await devicesFor(clubId, profile.editDevices, recorder);
      const creates = athleteIds.map((id) => athleteCreateEvent(clubId, id, 'Start'));
      expectAllApplied(await devices[0]!.push(creates), creates);
      for (const id of athleteIds) applied.get(id)!.add('Start');

      for (let round = 0; round < profile.editRounds; round++) {
        await inParallel(
          devices.map((device, d) => async () => {
            const name = `D${d}R${round}`;
            const events = athleteIds.map((id) => athleteUpdateEvent(clubId, id, name));
            const results = await device.push(events, 'push(edit)');
            results.forEach((result, i) => {
              statuses[result.status] += 1;
              if (result.status === 'applied') {
                applied.get(events[i]!.entityId)!.add(name);
                appliedAt.get(events[i]!.entityId)!.push({ name, at: Date.parse(events[i]!.clientUpdatedAt) });
              }
            });
          }),
        );
      }
    });
    reports.push(report);

    expect(report.nonOkResponses).toBe(0);
    expect(statuses.error).toBe(0);
    // Jede gespeicherte Athlet:in muss genau einer Fassung entsprechen, die
    // der Server als "applied" gemeldet hat — nie einer Mischung oder einer
    // abgelehnten Fassung.
    const rows = await prisma.athlete.findMany({ where: { id: { in: athleteIds } }, select: { id: true, firstName: true } });
    expect(rows).toHaveLength(athleteIds.length);
    for (const row of rows) expect(applied.get(row.id)!.has(row.firstName), `${row.id} = ${row.firstName}`).toBe(true);
    // AC-IU-101-6: die gespeicherte Fassung ist die jüngste angewendete —
    // nie eine ältere, die zufällig zuletzt committet hat.
    for (const row of rows) {
      const versions = appliedAt.get(row.id)!;
      if (versions.length === 0) continue;
      const newest = Math.max(...versions.map((v) => v.at));
      const newestNames = versions.filter((v) => v.at === newest).map((v) => v.name);
      expect(newestNames, `${row.id} = ${row.firstName}`).toContain(row.firstName);
    }
    console.log(`concurrent edits: ${statuses.applied} applied, ${statuses.conflict} conflict`);
  });
});
