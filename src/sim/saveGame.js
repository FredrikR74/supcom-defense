import { createWorld } from './world.js';
import { getDef } from './entities.js';
import { updateIntelGrids } from './intel.js';
import { computeFlowField, cellIndex } from './pathing.js';
import { markOccupancy } from './placement.js';

/**
 * Sparar och återställer hela simuleringen. Allt i världen sparas utom det som
 * kan räknas fram igen: terräng, siktrutnät, flödesfält och uppslagningstabeller.
 * Kartan och spelbalansen (config) tas alltid från den version av spelet som laddar.
 */

/** Höj när sparade världar från äldre versioner inte längre går att använda. */
export const SAVE_VERSION = 1;

/** Fält i världen som byggs upp igen i stället för att sparas. */
const DERIVED = new Set([
  'rng', 'config', 'map', 'terrain', 'occupancy', 'steep', 'intel', 'flow', 'byId', 'unitPathCache', 'events',
]);

/** Ett rent JSON-värde med hela världens tillstånd. */
export function saveWorld(world) {
  const state = Object.fromEntries(Object.entries(world).filter(([key]) => !DERIVED.has(key)));
  const { config: _config, ...director } = world.director;
  const { enemyKnownVersion, enemyKnownArmed } = world.intel;
  return {
    version: SAVE_VERSION,
    mapId: world.map.id,
    rngState: world.rng.getState(),
    intel: { enemyKnownVersion, enemyKnownArmed },
    state: encode({ ...state, director }),
  };
}

/** Bygger en värld från `saveWorld`. Kastar ett fel om den inte går att använda. */
export function restoreWorld(save, maps) {
  if (save?.version !== SAVE_VERSION) throw new Error('This save is from another version of the game');
  const map = maps.find((m) => m.id === save.mapId);
  if (!map) throw new Error('The map in this save no longer exists');
  const { director, ...state } = decode(save.state);
  const unknown = state.entities.find((e) => !getDef(e.type));
  if (unknown) throw new Error(`This save contains an unknown unit: ${unknown.type}`);

  const world = createWorld({ map, config: { difficulty: director.difficulty } });
  Object.assign(world, state);
  Object.assign(world.director, director);
  Object.assign(world.intel, save.intel);
  world.rng.setState(save.rngState);
  world.byId = new Map(world.entities.map((e) => [e.id, e]));
  world.occupancy.fill(0);
  for (const e of world.entities) if (e.kind === 'structure') markOccupancy(world, e, e.id);
  // markOccupancy begär ny vägsökning; behåll det sparade läget så att enheternas vägar gäller.
  world.pathDirty = state.pathDirty;
  updateIntelGrids(world);
  world.flow = computeFlowField(world);
  freeStuckUnits(world);
  return world;
}

/**
 * Kartans berg kan ha ändrats sedan spelet sparades. Markenheter som nu står
 * inne i ett berg flyttas till närmaste ruta med väg till kärnan.
 */
function freeStuckUnits(world) {
  const n = world.terrain.size;
  for (const e of world.entities) {
    if (e.kind !== 'unit' || getDef(e.type).air || !world.steep[cellIndex(world, e.x, e.z)]) continue;
    let best = Infinity;
    let to = null;
    for (let i = 0; i < n * n; i++) {
      if (!Number.isFinite(world.flow.dist[i])) continue;
      const x = (i % n) + 0.5;
      const z = Math.floor(i / n) + 0.5;
      const d = (x - e.x) ** 2 + (z - e.z) ** 2;
      if (d < best) {
        best = d;
        to = { x, z };
      }
    }
    if (to) Object.assign(e, to, { prevX: to.x, prevZ: to.z });
  }
}

/**
 * JSON klarar inte Map, Set, Infinity eller att samma objekt förekommer på flera
 * ställen. Sådana värden skrivs som { $: sort, ... }; delade objekt får ett
 * nummer första gången (`id`) och hänvisas sedan till med det (`ref`).
 */
export function encode(root) {
  const counts = new Map();
  const count = (v) => {
    if (typeof v === 'function' || typeof v === 'symbol') throw new Error(`Cannot save a ${typeof v}`);
    if (v === null || typeof v !== 'object') return;
    counts.set(v, (counts.get(v) ?? 0) + 1);
    if (counts.get(v) > 1) return;
    if (v instanceof Map) for (const [k, x] of v) { count(k); count(x); }
    else if (v instanceof Set || Array.isArray(v)) for (const x of v) count(x);
    else if (Object.getPrototypeOf(v) === Object.prototype) for (const x of Object.values(v)) count(x);
    else throw new Error(`Cannot save a ${v.constructor?.name}`);
  };
  count(root);

  const ids = new Map();
  const write = (v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { $: 'number', v: String(v) };
    if (v === null || typeof v !== 'object') return v;
    if (ids.has(v)) return { $: 'ref', id: ids.get(v) };
    const shared = counts.get(v) > 1;
    if (shared) ids.set(v, ids.size);
    const id = ids.get(v);
    if (v instanceof Map) return { $: 'map', id, v: [...v].map(([k, x]) => [write(k), write(x)]) };
    if (v instanceof Set) return { $: 'set', id, v: [...v].map(write) };
    if (Array.isArray(v)) {
      const list = v.map(write);
      return shared ? { $: 'array', id, v: list } : list;
    }
    const object = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, write(x)]));
    return shared ? { $: 'object', id, v: object } : object;
  };
  return write(root);
}

export function decode(root) {
  const byId = new Map();
  const read = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(read);
    if (v.$ === undefined) return readInto({}, v);
    if (v.$ === 'number') return Number(v.v);
    if (v.$ === 'ref') return byId.get(v.id);
    const result = { map: () => new Map(), set: () => new Set(), array: () => [], object: () => ({}) }[v.$]();
    // Registreras före innehållet, så att det kan hänvisa tillbaka hit.
    if (v.id !== undefined) byId.set(v.id, result);
    if (v.$ === 'map') for (const [k, x] of v.v) result.set(read(k), read(x));
    else if (v.$ === 'set') for (const x of v.v) result.add(read(x));
    else if (v.$ === 'array') for (const x of v.v) result.push(read(x));
    else readInto(result, v.v);
    return result;
  };
  const readInto = (target, source) => {
    for (const [k, x] of Object.entries(source)) target[k] = read(x);
    return target;
  };
  return read(root);
}
