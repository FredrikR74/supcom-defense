import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createModel, poseBiped } from '../src/render/models.js';
import units from '../src/data/units.js';
import structures from '../src/data/structures.js';

const partsOf = (model) => Object.fromEntries(model.children.filter((o) => o.name).map((o) => [o.name, o]));
const lowest = (object) => new THREE.Box3().setFromObject(object, true).min.y;

describe('modeller', () => {
  it('varje enhet och byggnad har en modell som står på marken', () => {
    for (const type of [...Object.keys(units), ...Object.keys(structures)]) {
      const y = lowest(createModel(type));
      expect(y, type).toBeGreaterThan(-0.08);
      expect(y, type).toBeLessThan(0.15);
    }
  });

  it('commanderns stödfot stannar vid marken genom hela steget', () => {
    const model = createModel('acu');
    const parts = partsOf(model);
    for (let i = 0; i < 24; i++) {
      poseBiped(parts, (i / 24) * Math.PI * 2, 1);
      const y = Math.min(lowest(parts.footL), lowest(parts.footR));
      expect(Math.abs(y), `fas ${i}`).toBeLessThan(0.09);
    }
  });

  it('commandern återgår till vilopose när den stannar', () => {
    const model = createModel('acu');
    const parts = partsOf(model);
    const rest = Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.position.clone()]));
    poseBiped(parts, 1.3, 1);
    poseBiped(parts, 1.3, 0);
    for (const [name, part] of Object.entries(parts)) {
      expect(part.position.distanceTo(rest[name]), name).toBeLessThan(1e-6);
      expect(Math.abs(part.rotation.x), name).toBeLessThan(1e-6);
    }
  });
});
