import { describe, it, expect } from 'vitest';
import { createWorld, tickWorld, PLAYER_ID, ENEMY_ID } from '../src/sim/world.js';
import { saveWorld, restoreWorld, encode, decode } from '../src/sim/saveGame.js';
import { queueCommand } from '../src/sim/commands.js';
import maps from '../src/data/maps/index.js';

const testMap = maps.find((m) => m.id === 'mountainPassTest');
const throughJson = (v) => JSON.parse(JSON.stringify(v));
const run = (world, ticks) => { for (let i = 0; i < ticks; i++) tickWorld(world); };

/** En strid med order av olika slag i gång. */
function battle() {
  const world = createWorld({ map: testMap, config: { difficulty: 70 } });
  const own = (type) => world.entities.filter((e) => e.owner === PLAYER_ID && e.type === type).map((e) => e.id);
  const order = (type, data) => queueCommand(world, { type, owner: PLAYER_ID, ...data });
  const [first, ...rest] = own('striker');
  order('patrol', { ids: [first], x: 96, z: 136 });
  order('assist', { ids: rest, targetId: first });
  order('move', { ids: own('lobo'), x: 100, z: 124 });
  order('build', { ids: own('engineer'), structure: 'pointDefense', x: 96.5, z: 124.5 });
  order('enhance', { ids: own('acu'), enhancement: 'zephyrAmplifier' });
  for (const id of own('landFactory')) order('produce', { id, unit: 'striker', count: 5 });
  return world;
}

describe('sparade spel', () => {
  it.each([1, 300, 900, 1500])('fortsätter exakt likadant efter laddning (tick %i)', (ticks) => {
    const world = battle();
    run(world, ticks);
    const loaded = restoreWorld(throughJson(saveWorld(world)), maps);
    expect(saveWorld(loaded)).toEqual(saveWorld(world));
    expect(loaded.occupancy).toEqual(world.occupancy);
    expect(loaded.flow).toEqual(world.flow);

    run(world, 600);
    run(loaded, 600);
    expect(world.entities.some((e) => e.owner === ENEMY_ID)).toBe(true);
    expect(saveWorld(loaded)).toEqual(saveWorld(world));
  });

  it('sparar order som getts under paus', () => {
    const world = battle();
    const loaded = restoreWorld(throughJson(saveWorld(world)), maps);
    expect(loaded.commands).toEqual(world.commands);
    expect(loaded.commands.length).toBeGreaterThan(0);
  });

  it('påverkar inte det pågående spelet', () => {
    const world = battle();
    run(world, 100);
    const save = saveWorld(world);
    const before = throughJson(save);
    run(world, 100);
    expect(throughJson(save)).toEqual(before);
  });

  it('vägrar okända versioner, kartor och enheter', () => {
    const save = saveWorld(battle());
    expect(() => restoreWorld({ ...save, version: 0 }, maps)).toThrow(/version/);
    expect(() => restoreWorld({ ...save, mapId: 'x' }, maps)).toThrow(/map/);
    const broken = throughJson(save);
    broken.state.entities[0].type = 'x';
    expect(() => restoreWorld(broken, maps)).toThrow(/unknown unit/);
  });

  it('klarar Map, Set, Infinity och delade och cirkulära objekt', () => {
    const shared = { a: 1 };
    const list = [shared];
    const root = { m: new Map([[3, shared]]), s: new Set([1, 2]), n: -Infinity, list, again: list };
    root.self = root;
    const out = decode(throughJson(encode(root)));
    expect(out.m.get(3)).toBe(out.list[0]);
    expect(out.again).toBe(out.list);
    expect(out.self).toBe(out);
    expect(out.s).toEqual(new Set([1, 2]));
    expect(out.n).toBe(-Infinity);
    expect(() => encode({ f: () => 1 })).toThrow();
  });
});

describe('sparningar från före en kartändring', () => {
  it('flyttar enheter som hamnat inne i ett berg till mark med väg till kärnan', () => {
    const map = maps.find((m) => m.id === 'highlands');
    const world = createWorld({ map });
    const acu = world.entities.find((e) => e.type === 'acu');
    const n = world.terrain.size;
    const i = world.steep.findIndex((s, k) => s && Math.abs((k % n) - 128) < 40 && k > n * 150);
    Object.assign(acu, { x: (i % n) + 0.5, z: Math.floor(i / n) + 0.5 });
    const loaded = restoreWorld(JSON.parse(JSON.stringify(saveWorld(world))), maps);
    const moved = loaded.entities.find((e) => e.id === acu.id);
    const cell = Math.floor(moved.z) * n + Math.floor(moved.x);
    expect(loaded.steep[cell]).toBe(0);
    expect(Number.isFinite(loaded.flow.dist[cell])).toBe(true);
    expect(Math.hypot(moved.x - acu.x, moved.z - acu.z)).toBeLessThan(25);
  });
});
