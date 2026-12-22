import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createModel } from '../src/render/models.js';
import { createBuildReveal } from '../src/render/buildReveal.js';
import { createWorld, tickWorld } from '../src/sim/world.js';
import { addUnit } from '../src/sim/entities.js';
import { QUALITY_LEVELS } from '../src/render/quality.js';
import maps from '../src/data/maps/index.js';
import structures from '../src/data/structures.js';

describe('bygganimation', () => {
  it('gränsen stiger med bygget och modellen får tillbaka sitt material', () => {
    for (const type of Object.keys(structures)) {
      const mesh = createModel(type);
      const materials = () => {
        const list = [];
        mesh.traverse((o) => { if (o.isMesh) list.push(o.material); });
        return list;
      };
      const before = materials();
      const top = new THREE.Box3().setFromObject(mesh).max.y;
      const reveal = createBuildReveal(type, mesh, top, 1);
      expect(materials(), type).not.toEqual(before);
      reveal.update(0.2);
      const low = reveal.height;
      reveal.update(1);
      expect(reveal.height, type).toBeGreaterThan(low);
      expect(reveal.height, type).toBeCloseTo(top);
      reveal.dispose();
      materials().forEach((m, i) => expect(m).toBe(before[i]));
    }
  });
});

describe('händelser för effekterna', () => {
  it('skott och dödsfall säger vilken enhet det gäller', () => {
    const world = createWorld({ seed: 1, map: maps[0], config: {} });
    const acu = world.entities.find((e) => e.type === 'acu');
    const enemy = addUnit(world, 'mantis', { x: acu.x + 4, z: acu.z, owner: 2 });
    enemy.hp = 1;
    const events = [];
    for (let i = 0; i < 60; i++) {
      tickWorld(world);
      events.push(...world.events.splice(0));
    }
    expect(events.some((ev) => ev.type === 'fire' && ev.source === 'acu' && ev.sourceId === acu.id)).toBe(true);
    expect(events.some((ev) => ev.type === 'death' && ev.unit === 'mantis')).toBe(true);
  });

  it('lägre grafiknivåer ritar färre partiklar', () => {
    for (let i = 1; i < QUALITY_LEVELS.length; i++) expect(QUALITY_LEVELS[i].effects).toBeLessThan(QUALITY_LEVELS[i - 1].effects);
  });
});
