import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createShells, SHELL_STYLES, shellStyle } from '../src/render/shells.js';
import units from '../src/data/units.js';
import structures from '../src/data/structures.js';

const BLUE = new THREE.Color(0x7dd3fc);

function setup() {
  const puffs = [];
  const shells = createShells({ trail: { spawn: (p) => puffs.push(p) }, fire: { spawn() {} } });
  return { shells, puffs };
}

/** Flyger 12 rutor längs z med steget `step` och räknar rökpuffarna. */
function fly(source, step, detail = 1) {
  const { shells, puffs } = setup();
  const p = { owner: 1, source };
  const dir = new THREE.Vector3(0, 0, 1);
  for (let z = 0; z <= 12 + 1e-9; z += step) {
    shells.begin();
    shells.add(p, SHELL_STYLES[source], new THREE.Vector3(0, 5, z), dir, BLUE, detail);
    shells.end();
  }
  return puffs.length;
}

describe('granater och missiler', () => {
  it('alla vapen med båge har en egen stil', () => {
    const ballistic = Object.entries({ ...units, ...structures }).filter(([, d]) => d.weapon?.ballistic).map(([type]) => type);
    expect(ballistic.length).toBeGreaterThan(3);
    for (const type of ballistic) expect(SHELL_STYLES[type], type).toBeDefined();
    expect(shellStyle('striker', false)).toBeNull();
  });

  it('nosen pekar i flygriktningen', () => {
    const { shells } = setup();
    const dir = new THREE.Vector3(0.3, 0.8, -0.5).normalize();
    shells.begin();
    shells.add({ owner: 1 }, SHELL_STYLES.flapjack, new THREE.Vector3(1, 2, 3), dir, BLUE, 1);
    shells.end();
    const drawn = shells.group.children.filter((mesh) => mesh.count === 1);
    expect(drawn.length).toBe(3); // kropp och två lågor
    const m = new THREE.Matrix4();
    drawn[0].getMatrixAt(0, m);
    expect(new THREE.Vector3(0, 0, 1).transformDirection(m).dot(dir)).toBeCloseTo(1, 4);
  });

  it('rökstrimman är lika tät oavsett bildfrekvens, och glesare på låg grafik', () => {
    const smooth = fly('flapjack', 0.1);
    expect(Math.abs(fly('flapjack', 0.6) - smooth)).toBeLessThanOrEqual(3);
    expect(fly('flapjack', 0.1, 0.4)).toBeLessThan(smooth * 0.6);
  });
});
