import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createQualityControl } from '../src/render/quality.js';
import { createModel } from '../src/render/models.js';
import structures from '../src/data/structures.js';

const run = (q, fps, seconds) => { for (let i = 0; i < fps * seconds; i++) q.frame(1 / fps); };

describe('grafiknivå', () => {
  it('auto sänker nivån när det hackar och stannar på den lägsta', () => {
    const q = createQualityControl('auto');
    expect(q.level.name).toBe('medium');
    run(q, 20, 4);
    expect(q.level.name).toBe('low');
    run(q, 20, 20);
    expect(q.level.name).toBe('minimal');
  });

  it('auto höjer nivån när det flyter, men provar inte en för tung nivå igen', () => {
    const q = createQualityControl('auto');
    run(q, 60, 15);
    expect(q.level.name).toBe('high');
    run(q, 25, 3.2);
    expect(q.level.name).toBe('medium');
    run(q, 60, 60);
    expect(q.level.name).toBe('medium');
  });

  it('ett fast val ändras inte, och en flik i bakgrunden räknas inte', () => {
    const fixed = createQualityControl('high');
    run(fixed, 10, 20);
    expect(fixed.level.name).toBe('high');
    const auto = createQualityControl('auto');
    for (let i = 0; i < 20; i++) auto.frame(1);
    expect(auto.level.name).toBe('medium');
  });

  it('en byggnad ritas med en mesh per rörlig del', () => {
    for (const type of Object.keys(structures)) {
      let meshes = 0;
      createModel(type).traverse((o) => { if (o.isMesh) meshes++; });
      expect(meshes, type).toBeLessThanOrEqual(2);
    }
  });

  it('modeller av samma typ delar geometri men inte läge', () => {
    const [a, b] = [createModel('acu'), createModel('acu')];
    const torso = (m) => m.getObjectByName('torso');
    expect(torso(a)).not.toBe(torso(b));
    expect(torso(a).children[0].geometry).toBe(torso(b).children[0].geometry);
    torso(a).position.add(new THREE.Vector3(1, 0, 0));
    expect(torso(b).position.x).toBe(0);
  });
});
