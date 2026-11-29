// @vitest-environment jsdom
//
// Vorschau „Als Nächstes" im Wettkampfmodus: die nächsten drei Läufe nach
// dem aktuellen, in Laufreihenfolge (buildLiveGroups).
import { describe, it, expect, vi } from 'vitest';

vi.mock('../js/modules/actionItems.js', () => ({ openItemModal: () => {}, fetchAssignableTrainers: async () => [] }));

const { buildLiveGroups, upcomingGroups, UPCOMING_PREVIEW_COUNT, strokeOfEvent, sexOfAthlete } = await import('../js/modules/competitionLive.js');

const entry = (eventNumber, heat, lane) => ({ eventNumber, heat, lane, event: '100 Freistil', athleteId: `a${eventNumber}${heat}${lane}` });
const groups = buildLiveGroups([
  entry('1', 1, 4), entry('1', 2, 3), entry('2', 1, 5), entry('3', 1, 2), entry('3', 2, 6),
]);

describe('upcomingGroups', () => {
  it('liefert standardmäßig die nächsten drei Läufe nach dem aktuellen', () => {
    expect(UPCOMING_PREVIEW_COUNT).toBe(3);
    expect(upcomingGroups(groups, 0).map(g => `${g.eventNumber}/${g.heat}`)).toEqual(['1/2', '2/1', '3/1']);
  });

  it('kürzt die Vorschau am Ende der Laufliste', () => {
    expect(upcomingGroups(groups, 3).map(g => `${g.eventNumber}/${g.heat}`)).toEqual(['3/2']);
  });

  it('ist beim letzten Lauf leer', () => {
    expect(upcomingGroups(groups, groups.length - 1)).toEqual([]);
  });
});

describe('Seitenbalken: Schwimmart und Geschlecht', () => {
  it('liest die Schwimmart aus dem Disziplinnamen', () => {
    expect(strokeOfEvent('100 Freistil')).toBe('Freistil');
    expect(strokeOfEvent('4x100 Lagen')).toBe('Lagen');
    expect(strokeOfEvent('200 Schmetterling')).toBe('Schmetterling');
    expect(strokeOfEvent('Unbekannt')).toBeNull();
    expect(strokeOfEvent(undefined)).toBeNull();
  });

  it('ordnet das Geschlecht w/m/d zu', () => {
    expect(sexOfAthlete({ gender: 'w' })).toBe('w');
    expect(sexOfAthlete({ gender: 'm' })).toBe('m');
    expect(sexOfAthlete({ gender: 'd' })).toBe('d');
    expect(sexOfAthlete({})).toBeNull();
    expect(sexOfAthlete(undefined)).toBeNull();
  });
});
