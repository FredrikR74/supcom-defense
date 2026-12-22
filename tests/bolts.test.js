import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boltStyle, BOLT_STYLES, createBolts } from '../src/render/bolts.js';
import { barrelIndex, MUZZLES, restingMuzzles, salvoOf } from '../src/render/muzzles.js';
import { shellStyle } from '../src/render/shells.js';
import { createModel } from '../src/render/models.js';
import units from '../src/data/units.js';
import structures from '../src/data/structures.js';

const direct = Object.entries({ ...units, ...structures })
  .filter(([type, d]) => d.weapon && !shellStyle(type, d.weapon.ballistic)).map(([type]) => type);

describe('direktskjutande skott', () => {
  it('alla vapen har en egen stil och en känd mynning', () => {
    expect(direct.length).toBeGreaterThan(8);
    for (const type of direct) {
      expect(BOLT_STYLES[type], type).toBeDefined();
      if (type !== 'acu') expect(MUZZLES[type], type).toBeDefined(); // commandern: se marshal.js
    }
  });

  it('mynningarna sitter längst fram på modellens vapen', () => {
    for (const type of Object.keys(MUZZLES)) {
      const box = new THREE.Box3().setFromObject(createModel(type)).expandByScalar(0.06);
      for (const p of restingMuzzles(type)) {
        expect(box.containsPoint(p), type).toBe(true);
        expect(p.z, type).toBeGreaterThan(0);
      }
    }
  });

  it('två pipor växlar, och en salva använder alla', () => {
    expect([0, 1, 2, 3].map((shot) => barrelIndex(2, 1, shot, 0))).toEqual([0, 1, 0, 1]);
    expect([-1 / 3, 0, 1 / 3].map((spread) => barrelIndex(3, 3, 7, spread))).toEqual([0, 1, 2]);
    expect([-0.25, 0.25].map((spread) => barrelIndex(2, 2, 7, spread))).toEqual([0, 1]);
    expect(salvoOf('pillar')).toBe(2);
    expect(salvoOf('acu')).toBe(1);
  });

  it('mynningsflamman slocknar av sig själv', () => {
    const bolts = createBolts(8);
    bolts.flash(new THREE.Vector3(), new THREE.Vector3(0, 0, 1), new THREE.Color(1, 1, 1), boltStyle('striker', 1));
    bolts.begin(); bolts.end(0.03);
    expect(bolts.count).toBe(1);
    for (let i = 0; i < 5; i++) { bolts.begin(); bolts.end(0.03); }
    expect(bolts.count).toBe(0);
  });
});
