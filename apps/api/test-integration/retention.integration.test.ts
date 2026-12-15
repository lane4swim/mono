// TC-111 (IU-118, BR-037, NFR-PRIV-002): Aufbewahrungsgrenze von 180 Tagen.
// Prüft den täglichen Aufräumlauf gegen eine echte Datenbank: soft-gelöschte
// Sync-Zeilen, abgelaufene/eingelöste/widerrufene Einladungen sowie
// Refresh- und Passwort-Reset-Tokens verschwinden nach 180 Tagen, jüngere
// bleiben; gepurgte Sync-Zeilen erhalten einen Löschvermerk, über den ein
// Gerät mit älterem Stand die Zeile beim nächsten Pull entfernt.
import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { ENTITY_STORE_NAMES } from '@lane1/shared-types';
import { PrismaRetentionGateway } from '../src/jobs/erasure.repository.js';
import { purgeRetention } from '../src/jobs/purgeRetention.js';
import { PrismaSyncGateway } from '../src/modules/sync/sync.gateway.js';
import { getTestPrisma, closeTestPrisma, truncateAll, createTestClub } from './helpers.js';

const prisma = getTestPrisma();
const gateway = new PrismaRetentionGateway(prisma);

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date();
const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * DAY_MS);

afterEach(async () => {
  await truncateAll();
});
afterAll(async () => {
  await closeTestPrisma();
});

async function createUser(clubId: string): Promise<{ id: string }> {
  return prisma.user.create({
    data: { name: 'Testperson', email: `${randomUUID()}@example.org`, passwordHash: 'x', role: 'trainer', roles: ['trainer'], clubId },
  });
}

describe('purgeRetention() — soft-gelöschte Sync-Zeilen (AC-IU-118-1)', () => {
  it('löscht Zeilen, die vor 181 Tagen soft-gelöscht wurden, mit Löschvermerk und behält die vor 179 Tagen gelöschten', async () => {
    const club = await createTestClub();
    const old = await prisma.exercise.create({ data: { clubId: club.id, name: 'Alt', category: 'technik', deletedAt: daysAgo(181) } });
    const young = await prisma.exercise.create({ data: { clubId: club.id, name: 'Jung', category: 'technik', deletedAt: daysAgo(179) } });
    const active = await prisma.exercise.create({ data: { clubId: club.id, name: 'Aktiv', category: 'technik' } });

    const result = await purgeRetention(gateway, 180, NOW);

    expect(result.purgedRows).toBe(1);
    expect(await prisma.exercise.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await prisma.exercise.findUnique({ where: { id: young.id } })).not.toBeNull();
    expect(await prisma.exercise.findUnique({ where: { id: active.id } })).not.toBeNull();

    const tombstones = await prisma.syncTombstone.findMany({ where: { clubId: club.id } });
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0]).toMatchObject({ store: 'exercises', entityId: old.id });
    // Der Vermerk trägt den Purge-Zeitpunkt (nicht das alte deletedAt), damit
    // seine eigene Aufbewahrung von 180 Tagen ab dem Purge zählt.
    expect(tombstones[0]!.deletedAt.getTime()).toBeGreaterThanOrEqual(NOW.getTime() - 1000);
  });

  it('räumt eine gelöschte Teilstruktur in einem Lauf ab: Athlet:in mit Ergebnis und Kommentar, Gruppe danach', async () => {
    const club = await createTestClub();
    const group = await prisma.group.create({ data: { clubId: club.id, name: 'Alt', deletedAt: daysAgo(200) } });
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'A', lastName: 'B', groupId: group.id, deletedAt: daysAgo(200) } });
    const result = await prisma.result.create({ data: { clubId: club.id, athleteId: athlete.id, event: '100F', date: daysAgo(300), deletedAt: daysAgo(190) } });
    const comment = await prisma.comment.create({
      data: { clubId: club.id, targetStore: 'results', targetId: result.id, authorName: 'X', text: 'Gut', deletedAt: daysAgo(190) },
    });

    const outcome = await purgeRetention(gateway, 180, NOW);

    expect(outcome.purgedRows).toBe(4);
    expect(await prisma.group.findUnique({ where: { id: group.id } })).toBeNull();
    expect(await prisma.athlete.findUnique({ where: { id: athlete.id } })).toBeNull();
    expect(await prisma.result.findUnique({ where: { id: result.id } })).toBeNull();
    expect(await prisma.comment.findUnique({ where: { id: comment.id } })).toBeNull();
    const stores = (await prisma.syncTombstone.findMany({ where: { clubId: club.id } })).map((t) => t.store).sort();
    expect(stores).toEqual(['athletes', 'comments', 'groups', 'results']);
  });

  it('löscht Kommentare an einer gepurgten Zeile mit, auch wenn sie selbst nicht gelöscht sind', async () => {
    const club = await createTestClub();
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'A', lastName: 'B' } });
    const result = await prisma.result.create({ data: { clubId: club.id, athleteId: athlete.id, event: '100F', date: daysAgo(300), deletedAt: daysAgo(190) } });
    const comment = await prisma.comment.create({ data: { clubId: club.id, targetStore: 'results', targetId: result.id, authorName: 'X', text: 'Gut' } });

    await purgeRetention(gateway, 180, NOW);

    expect(await prisma.comment.findUnique({ where: { id: comment.id } })).toBeNull();
    expect(await prisma.syncTombstone.findFirst({ where: { store: 'comments', entityId: comment.id } })).not.toBeNull();
  });

  it('behält eine abgelaufene Zeile, solange eine andere Zeile per Fremdschlüssel auf sie verweist', async () => {
    const club = await createTestClub();
    const group = await prisma.group.create({ data: { clubId: club.id, name: 'Alt', deletedAt: daysAgo(200) } });
    const athlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'A', lastName: 'B', groupId: group.id } });
    const oldAthlete = await prisma.athlete.create({ data: { clubId: club.id, firstName: 'C', lastName: 'D', deletedAt: daysAgo(200) } });
    // Jüngeres, noch nicht fälliges Ergebnis der gelöschten Person.
    await prisma.result.create({ data: { clubId: club.id, athleteId: oldAthlete.id, event: '50F', date: daysAgo(300), deletedAt: daysAgo(10) } });

    const outcome = await purgeRetention(gateway, 180, NOW);

    expect(outcome.purgedRows).toBe(0);
    expect(await prisma.group.findUnique({ where: { id: group.id } })).not.toBeNull();
    expect((await prisma.athlete.findUnique({ where: { id: athlete.id } }))!.groupId).toBe(group.id);
    expect(await prisma.athlete.findUnique({ where: { id: oldAthlete.id } })).not.toBeNull();
    expect(await prisma.syncTombstone.count()).toBe(0);
  });

  it('kennt jeden Sync-Store (kein Store bleibt von der Aufbewahrungsgrenze ausgenommen)', () => {
    expect([...gateway.purgeOrder()].sort()).toEqual([...ENTITY_STORE_NAMES].sort());
  });
});

describe('purgeRetention() — Einladungen und Tokens (AC-IU-118-2)', () => {
  it('löscht Einladungen, die vor mehr als 180 Tagen abgelaufen, eingelöst oder widerrufen wurden, und behält jüngere', async () => {
    const club = await createTestClub();
    const base = { email: 'x@example.org', role: 'trainer', clubId: club.id };
    const expiredOld = await prisma.invitation.create({ data: { ...base, tokenHash: randomUUID(), expiresAt: daysAgo(181) } });
    const usedOld = await prisma.invitation.create({ data: { ...base, tokenHash: randomUUID(), expiresAt: daysAgo(100), usedAt: daysAgo(181) } });
    const revokedOld = await prisma.invitation.create({ data: { ...base, tokenHash: randomUUID(), expiresAt: daysAgo(100), revokedAt: daysAgo(181) } });
    const expiredYoung = await prisma.invitation.create({ data: { ...base, tokenHash: randomUUID(), expiresAt: daysAgo(179) } });
    const usedYoung = await prisma.invitation.create({ data: { ...base, tokenHash: randomUUID(), expiresAt: daysAgo(179), usedAt: daysAgo(179) } });
    const open = await prisma.invitation.create({ data: { ...base, tokenHash: randomUUID(), expiresAt: daysAgo(-5) } });

    const outcome = await purgeRetention(gateway, 180, NOW);

    expect(outcome.deletedInvitations).toBe(3);
    for (const gone of [expiredOld, usedOld, revokedOld]) expect(await prisma.invitation.findUnique({ where: { id: gone.id } })).toBeNull();
    for (const kept of [expiredYoung, usedYoung, open]) expect(await prisma.invitation.findUnique({ where: { id: kept.id } })).not.toBeNull();
  });

  it('löscht Refresh- und Passwort-Reset-Tokens, die vor mehr als 180 Tagen abgelaufen, eingelöst oder widerrufen wurden', async () => {
    const club = await createTestClub();
    const user = await createUser(club.id);
    const rt = (data: { expiresAt: Date; revokedAt?: Date }) => prisma.refreshToken.create({ data: { userId: user.id, tokenHash: randomUUID(), ...data } });
    const prt = (data: { expiresAt: Date; usedAt?: Date }) => prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: randomUUID(), ...data } });

    const rtExpiredOld = await rt({ expiresAt: daysAgo(181) });
    const rtRevokedOld = await rt({ expiresAt: daysAgo(170), revokedAt: daysAgo(181) });
    const rtYoung = await rt({ expiresAt: daysAgo(179), revokedAt: daysAgo(179) });
    const rtActive = await rt({ expiresAt: daysAgo(-20) });
    const prtExpiredOld = await prt({ expiresAt: daysAgo(181) });
    const prtUsedOld = await prt({ expiresAt: daysAgo(170), usedAt: daysAgo(181) });
    const prtYoung = await prt({ expiresAt: daysAgo(179), usedAt: daysAgo(179) });

    const outcome = await purgeRetention(gateway, 180, NOW);

    expect(outcome.deletedRefreshTokens).toBe(2);
    expect(outcome.deletedPasswordResetTokens).toBe(2);
    for (const gone of [rtExpiredOld, rtRevokedOld]) expect(await prisma.refreshToken.findUnique({ where: { id: gone.id } })).toBeNull();
    for (const kept of [rtYoung, rtActive]) expect(await prisma.refreshToken.findUnique({ where: { id: kept.id } })).not.toBeNull();
    for (const gone of [prtExpiredOld, prtUsedOld]) expect(await prisma.passwordResetToken.findUnique({ where: { id: gone.id } })).toBeNull();
    expect(await prisma.passwordResetToken.findUnique({ where: { id: prtYoung.id } })).not.toBeNull();
  });
});

describe('purgeRetention() — Offline-Gerät (AC-IU-118-3)', () => {
  it('ein Gerät mit älterem Stand erhält beim nächsten Pull ein delete für die gepurgte Zeile', async () => {
    const club = await createTestClub();
    const old = await prisma.exercise.create({ data: { clubId: club.id, name: 'Alt', category: 'technik', deletedAt: daysAgo(181) } });
    // Stand des Geräts: zuletzt vor dem Purge gepullt.
    const deviceCursor = new Date(Date.now() - 1000);

    await purgeRetention(gateway, 180, new Date());

    const changes = await new PrismaSyncGateway(prisma).listChangedSince(club.id, deviceCursor, new Date(Date.now() + 1000), 200, ENTITY_STORE_NAMES);
    expect(changes).toContainEqual(expect.objectContaining({ store: 'exercises', entityId: old.id, action: 'delete' }));
  });
});
