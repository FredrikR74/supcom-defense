import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createModel, poseBiped } from '../src/render/models.js';
import { MARSHAL_MUZZLE } from '../src/render/marshal.js';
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

  it('commanderns mynningspunkt ligger vid kanonens främre ände', () => {
    const parts = partsOf(createModel('acu'));
    const box = new THREE.Box3().setFromObject(parts.gun, true);
    expect(Math.abs(MARSHAL_MUZZLE[2] - box.max.z)).toBeLessThan(0.12);
    expect(box.clone().expandByScalar(0.12).containsPoint(new THREE.Vector3(...MARSHAL_MUZZLE))).toBe(true);
  });

  it('rekylen drar kanonen bakåt och släpper tillbaka den', () => {
    const parts = partsOf(createModel('acu'));
    const rest = parts.gun.position.clone();
    poseBiped(parts, 0, 0, 1);
    expect(parts.gun.position.z).toBeLessThan(rest.z - 0.2);
    poseBiped(parts, 0, 0, 0);
    expect(parts.gun.position.distanceTo(rest)).toBeLessThan(1e-6);
  });
});
