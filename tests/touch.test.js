import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createWorld, PLAYER_ID } from '../src/sim/world.js';
import { addStructure, addUnit } from '../src/sim/entities.js';
import { createSelectionInput } from '../src/input/selection.js';
import { createTouchInput } from '../src/input/touchInput.js';
import { createCameraRig } from '../src/render/cameraRig.js';
import firstDefense from '../src/data/maps/firstDefense.js';

const makeCanvas = () => Object.assign(new EventTarget(), {
  clientWidth: 100, clientHeight: 100, getBoundingClientRect: () => ({ left: 0, top: 0 }),
});

describe('fingrar på spelplanen', () => {
  let canvas;
  let calls;
  let rig;
  const send = (type, id, x, y) => canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: id, pointerType: 'touch', clientX: x, clientY: y }));

  beforeEach(() => {
    vi.useFakeTimers();
    canvas = makeCanvas();
    calls = [];
    rig = { drag: (a, b) => calls.push(['drag', a, b]), zoomAt: (x, y, f) => calls.push(['zoom', f]) };
    createTouchInput(canvas, rig, {
      onTap: () => calls.push(['tap']),
      onBox: (rect, done) => calls.push(['box', rect, done]),
      onHold: () => calls.push(['hold']),
    });
  });
  afterEach(() => vi.useRealTimers());
  const names = () => [...new Set(calls.map((c) => c[0]))];

  it('ett kort tryck, även om fingret darrar', () => {
    send('pointerdown', 1, 50, 50);
    send('pointermove', 1, 54, 52);
    send('pointerup', 1, 54, 52);
    expect(names()).toEqual(['tap']);
  });

  it('ett drag flyttar kameran och blir inget tryck', () => {
    send('pointerdown', 1, 50, 50);
    send('pointermove', 1, 70, 50);
    send('pointermove', 1, 80, 50);
    send('pointerup', 1, 80, 50);
    vi.advanceTimersByTime(1000);
    expect(names()).toEqual(['drag']);
  });

  it('håll och dra ger en ruta, håll och släpp ger onHold', () => {
    send('pointerdown', 1, 10, 10);
    vi.advanceTimersByTime(500);
    send('pointermove', 1, 60, 70);
    send('pointerup', 1, 60, 70);
    expect(calls).toContainEqual(['box', { x0: 10, y0: 10, x1: 60, y1: 70 }, true]);
    expect(names()).toEqual(['box']);
    calls.length = 0;
    send('pointerdown', 1, 10, 10);
    vi.advanceTimersByTime(500);
    send('pointerup', 1, 10, 10);
    expect(names()).toContain('hold');
  });

  it('nyp isär zoomar in, och fingret som är kvar blir inget tryck', () => {
    send('pointerdown', 1, 40, 50);
    send('pointerdown', 2, 60, 50);
    send('pointermove', 2, 90, 50);
    const zoom = calls.find((c) => c[0] === 'zoom')[1];
    expect(zoom).toBeLessThan(1);
    send('pointerup', 2, 90, 50);
    send('pointerup', 1, 40, 50);
    vi.advanceTimersByTime(1000);
    expect(names().sort()).toEqual(['drag', 'zoom']);
  });

  it('marken följer fingret', () => {
    const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 500);
    const real = createCameraRig(camera, { mapSize: 128, distance: 40 });
    const ground = (p) => real.rayAt(p.x, p.y).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    const before = ground({ x: 0.1, y: -0.2 });
    real.drag({ x: 0.1, y: -0.2 }, { x: -0.3, y: 0.25 });
    const after = ground({ x: -0.3, y: 0.25 });
    expect(after.x).toBeCloseTo(before.x, 4);
    expect(after.z).toBeCloseTo(before.z, 4);
  });
});

describe('tryck på spelplanen', () => {
  let world;
  let selection;
  let ui;
  let input;
  let under;
  beforeEach(() => {
    globalThis.window = new EventTarget();
    world = createWorld({ map: firstDefense });
    selection = new Set();
    ui = { mode: null };
    under = null;
    input = createSelectionInput(makeCanvas(), { hidden: true, style: {} }, {
      pickAtNdc: () => ({ x: 40, z: 40 }), pickEntityAtNdc: () => under, entityScreenPos: () => ({ x: -1, y: -1 }),
    }, world, selection, ui);
  });
  const tap = (queue = false) => input.tap({ x: 50, y: 50 }, queue);
  const types = () => world.commands.map((c) => c.type);

  it('markerar egna enheter och går till marken', () => {
    under = world.acuId;
    tap();
    expect([...selection]).toEqual([world.acuId]);
    under = null;
    tap(true);
    expect(world.commands[0]).toMatchObject({ type: 'move', ids: [world.acuId], queue: true });
    expect(selection.has(world.acuId)).toBe(true);
  });

  it('anfaller en fiende, eller visar den om inget är markerat', () => {
    const enemy = addUnit(world, 'mantis', { x: 30, z: 30, owner: 2 });
    under = enemy.id;
    tap();
    expect(ui.inspectId).toBe(enemy.id);
    expect(world.commands).toHaveLength(0);
    selection.add(world.acuId);
    tap();
    expect(world.commands[0]).toMatchObject({ type: 'attack', targetId: enemy.id });
  });

  it('byggare hjälper en ofärdig byggnad, men en färdig markeras', () => {
    const site = addStructure(world, 'landFactory', { x: 40, z: 40, owner: PLAYER_ID, built: false });
    selection.add(world.acuId);
    under = site.id;
    tap();
    expect(types()).toEqual(['assist']);
    site.built = true;
    site.hp = site.maxHp;
    tap();
    expect([...selection]).toEqual([site.id]);
  });

  it('Assist-läget ger ordern i stället för att markera, en gång', () => {
    const factory = addStructure(world, 'landFactory', { x: 40, z: 40, owner: PLAYER_ID, built: true });
    selection.add(world.acuId);
    ui.mode = 'context';
    under = factory.id;
    tap();
    expect(types()).toEqual(['assist']);
    expect(ui.mode).toBe(null);
    expect([...selection]).toEqual([world.acuId]);
  });

  it('en markerad byggnad avmarkeras av ett tryck på marken', () => {
    const radar = addStructure(world, 'landFactory', { x: 40, z: 40, owner: PLAYER_ID, built: true });
    selection.add(radar.id);
    tap();
    expect(selection.size).toBe(0);
    expect(world.commands).toHaveLength(0);
  });
});
