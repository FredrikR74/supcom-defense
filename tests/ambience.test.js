import { describe, it, expect } from 'vitest';
import { createAmbienceTracker, LOOPS, BURN_SECONDS } from '../src/ui/ambience.js';
import { zoomMix } from '../src/ui/sound.js';
import { loadVolume, volumeGain, DEFAULT_VOLUME } from '../src/ui/volume.js';

function worldOf(entities, tick = 0) {
  return { tick, entities, byId: new Map(entities.map((e) => [e.id, e])) };
}

describe('ljudkällor', () => {
  it('ett bygge låter en gång, vid byggnaden, hur många som än hjälps åt', () => {
    const site = { id: 9, kind: 'structure', x: 20, z: 30 };
    const builder = (id) => ({ id, kind: 'unit', x: id, z: 0, prevX: id, prevZ: 0, radius: 1, buildJob: { targetId: 9 } });
    const { build, engine } = createAmbienceTracker().sources(worldOf([site, builder(1), builder(2)]));
    expect(build).toEqual([{ x: 20, z: 30, level: 1 }]);
    expect(engine).toEqual([]);
  });

  it('bara nya vrak brinner, och de slocknar', () => {
    const tracker = createAmbienceTracker();
    const old = { id: 1, kind: 'wreck', x: 0, z: 0 };
    const fresh = { id: 2, kind: 'wreck', x: 5, z: 5 };
    expect(tracker.sources(worldOf([old])).fire).toEqual([]);
    expect(tracker.sources(worldOf([old, fresh], 100)).fire).toHaveLength(1);
    expect(tracker.sources(worldOf([old, fresh], 100 + BURN_SECONDS * 10)).fire).toEqual([]);
  });

  it('det som är dolt i dimman hörs inte', () => {
    const e = { id: 1, kind: 'unit', x: 1, z: 0, prevX: 0, prevZ: 0, radius: 1 };
    expect(createAmbienceTracker().sources(worldOf([e])).engine).toHaveLength(1);
    expect(createAmbienceTracker().sources(worldOf([e]), () => false).engine).toEqual([]);
  });
});

describe('slingor', () => {
  it.each(Object.keys(LOOPS))('%s har rätt nivå och går runt utan klick', (name) => {
    const data = LOOPS[name](8000);
    const rms = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
    expect(rms).toBeGreaterThan(0.07);
    expect(rms).toBeLessThan(0.12);
    // Skarven är inte ett större hopp än de som finns inne i slingan.
    let step = 0;
    for (let i = 1; i < data.length; i++) step = Math.max(step, Math.abs(data[i] - data[i - 1]));
    expect(Math.abs(data[0] - data[data.length - 1])).toBeLessThanOrEqual(step);
  });
});

describe('zoom och volym', () => {
  it('normal zoom är oförändrad, nära är starkare och långt ut svagare och dovare', () => {
    expect(zoomMix()).toMatchObject({ gain: 1, hearing: 90, muffle: 1 });
    expect(zoomMix(15).gain).toBeGreaterThan(1);
    expect(zoomMix(190).gain).toBeLessThan(0.6);
    expect(zoomMix(190).muffle).toBeLessThan(0.3);
  });

  it('standardvolymen är spelets normala nivå', () => {
    expect(loadVolume()).toEqual(DEFAULT_VOLUME);
    expect(volumeGain(DEFAULT_VOLUME.effects)).toBe(1);
    expect(volumeGain(0)).toBe(0);
  });
});
