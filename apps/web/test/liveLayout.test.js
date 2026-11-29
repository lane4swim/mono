// @vitest-environment jsdom
//
// Live-Layout (Wettkampf-/Trainingsmodus): Navigation ausblenden und beim
// Verlassen wieder einblenden — siehe js/liveLayout.js.
import { describe, it, expect } from 'vitest';
import { enterLiveLayout, exitLiveLayout } from '../js/liveLayout.js';

describe('liveLayout', () => {
  it('setzt und entfernt die Body-Klasse', () => {
    enterLiveLayout();
    expect(document.body.classList.contains('live-layout')).toBe(true);
    enterLiveLayout();
    exitLiveLayout();
    expect(document.body.classList.contains('live-layout')).toBe(false);
  });
});
