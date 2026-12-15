// TC-111 (IU-118): Orchestrierung des Aufräumlaufs — Stichtag und Summen.
import { describe, it, expect } from 'vitest';
import { purgeRetention } from '../../src/jobs/purgeRetention.js';
import type { RetentionGateway } from '../../src/jobs/erasure.repository.js';

function recordingGateway(): RetentionGateway & { cutoffs: Date[]; purgeTimes: Date[] } {
  const cutoffs: Date[] = [];
  const purgeTimes: Date[] = [];
  return {
    cutoffs,
    purgeTimes,
    purgeOrder: () => [],
    purgeSoftDeletedRows: async (cutoff, now) => { cutoffs.push(cutoff); purgeTimes.push(now); return 4; },
    deleteStaleInvitations: async (cutoff) => { cutoffs.push(cutoff); return 3; },
    deleteStaleRefreshTokens: async (cutoff) => { cutoffs.push(cutoff); return 2; },
    deleteStalePasswordResetTokens: async (cutoff) => { cutoffs.push(cutoff); return 1; },
  };
}

describe('purgeRetention()', () => {
  it('rechnet den Stichtag aus der Frist und gibt die Zahlen je Bereich zurück', async () => {
    const gateway = recordingGateway();
    const now = new Date('2026-12-15T02:00:00.000Z');

    const result = await purgeRetention(gateway, 180, now);

    expect(result).toEqual({ purgedRows: 4, deletedInvitations: 3, deletedRefreshTokens: 2, deletedPasswordResetTokens: 1 });
    const expectedCutoff = new Date('2026-06-18T02:00:00.000Z');
    expect(gateway.cutoffs).toHaveLength(4);
    for (const cutoff of gateway.cutoffs) expect(cutoff).toEqual(expectedCutoff);
    expect(gateway.purgeTimes).toEqual([now]);
  });

  it('lehnt eine Frist über 180 Tagen ab, auch ohne Umweg über die Konfiguration', async () => {
    await expect(purgeRetention(recordingGateway(), 181, new Date())).rejects.toThrow(/180/);
  });
});
