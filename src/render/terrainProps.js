import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getHeight } from '../sim/terrain.js';
import { computeSteepCells } from '../sim/pathing.js';
import { createRng } from '../sim/rng.js';
import { trailDistance } from './terrainMesh.js';

/**
 * Natur på kartan, bara för utseendet (enheter går rakt igenom): gräs, buskar,
 * gran- och lövträd, stenblock, ljung och skrot vid vraken. Allt placeras med kartans seed så att samma
 * karta alltid ser likadan ut, och ritas instansierat (några få draw calls).
 * Basplatån, spawnpunkterna och fyndigheterna hålls fria.
 */

/** Sidan på områdena som naturen delas in i vid ritning. */
const AREA_SIZE = 32;

/** Trädens storlek: små, så att maskinerna och bergen känns stora. */
const TREE_SCALE = 0.62;

/** Slår ihop delar till en geometri med vertexfärg per del. */
function coloredGeometry(parts) {
  return mergeGeometries(parts.map(([geometry, color]) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const c = new THREE.Color(color);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    }
    return g;
  }));
}

const at = (g, x, y, z) => g.translate(x, y, z);

/** Flyttar varje hörn i sidled med ett tal som bara beror på läget, så att ytan håller ihop. */
function jitter(geometry, amount, seed = 1) {
  const pos = geometry.attributes.position;
  const hash = (x, y, z, k) => {
    const v = Math.sin(Math.round(x * 97) * 12.9 + Math.round(y * 97) * 78.2 + Math.round(z * 97) * 37.7 + k * 9.1 + seed) * 43758.5;
    return (v - Math.floor(v)) * 2 - 1;
  };
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    pos.setXYZ(i, x + hash(x, y, z, 1) * amount, y + hash(x, y, z, 2) * amount * 0.7, z + hash(x, y, z, 3) * amount);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function pineGeometry() {
  const tier = (r, h, y, color, seed) => [at(jitter(new THREE.ConeGeometry(r, h, 8), 0.07, seed), 0, y, 0), color];
  return coloredGeometry([
    [at(new THREE.CylinderGeometry(0.06, 0.12, 0.7, 6), 0, 0.35, 0), 0x574030],
    tier(0.72, 0.8, 0.85, 0x2b4a2a, 1),
    tier(0.58, 0.75, 1.25, 0x32552f, 2),
    tier(0.43, 0.7, 1.65, 0x3a6034, 3),
    tier(0.27, 0.65, 2.05, 0x456d3a, 4),
  ]);
}

function broadleafGeometry() {
  const crown = (r, x, y, z, color, seed) => [at(jitter(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.82, 1), r * 0.12, seed), x, y, z), color];
  return coloredGeometry([
    [at(new THREE.CylinderGeometry(0.06, 0.12, 0.9, 6), 0, 0.45, 0), 0x5b4632],
    crown(0.58, 0, 1.2, 0, 0x4f7034, 1),
    crown(0.4, 0.36, 1.42, 0.14, 0x5e803b, 2),
    crown(0.37, -0.32, 1.1, -0.2, 0x46652f, 3),
    crown(0.33, -0.1, 1.6, 0.12, 0x6b8d42, 4),
  ]);
}

/** Buske i tre klumpar med de givna färgerna (även ljung). */
function bushGeometry([a, b, c]) {
  const clump = (r, x, y, z, color, seed) => [at(jitter(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.7, 1), r * 0.15, seed), x, y, z), color];
  return coloredGeometry([
    clump(0.32, 0, 0.15, 0, a, 1),
    clump(0.24, 0.24, 0.12, 0.08, b, 2),
    clump(0.21, -0.2, 0.1, -0.13, c, 3),
  ]);
}

function rockGeometry() {
  return coloredGeometry([
    [jitter(new THREE.IcosahedronGeometry(0.5, 1).scale(1, 0.72, 0.85), 0.09, 5), 0x958c80],
    [at(jitter(new THREE.IcosahedronGeometry(0.24, 0).scale(1, 0.7, 1), 0.05, 6), 0.48, -0.12, 0.2), 0x857c71],
  ]);
}

/** Skrotbitar från gamla strider: en bucklig plåt och ett par balkar. */
function debrisGeometry() {
  return coloredGeometry([
    [at(jitter(new THREE.BoxGeometry(0.5, 0.06, 0.34, 2, 1, 2), 0.05, 7).rotateZ(0.25), 0, 0.09, 0), 0x4c4a47],
    [at(new THREE.BoxGeometry(0.06, 0.06, 0.6).rotateY(0.7).rotateX(0.15), 0.25, 0.07, 0.12), 0x35322f],
    [at(new THREE.BoxGeometry(0.16, 0.12, 0.14).rotateY(0.4), -0.3, 0.06, 0.2), 0x6a4a34],
  ]);
}

function grassGeometry() {
  // Fem strån som en tofs, mörka vid roten och ljusa i toppen.
  const positions = [];
  const colors = [];
  const root = new THREE.Color(0x4a5e2b);
  const tip = new THREE.Color(0xa3ad5a);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const lean = 0.12;
    const h = 0.32 + (k % 2) * 0.1;
    const bx = Math.cos(a) * 0.05;
    const bz = Math.sin(a) * 0.05;
    const px = Math.cos(a + Math.PI / 2) * 0.035;
    const pz = Math.sin(a + Math.PI / 2) * 0.035;
    positions.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean);
    colors.push(root.r, root.g, root.b, root.r, root.g, root.b, tip.r, tip.g, tip.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

export function createTerrainProps(map, terrain) {
  const group = new THREE.Group();
  const rng = createRng(map.seed * 31 + 7);
  const size = terrain.size;
  const steep = computeSteepCells(terrain);
  const isSteep = (x, z) => steep[Math.min(size - 1, Math.floor(z)) * size + Math.min(size - 1, Math.floor(x))] === 1;
  const nearSteep = (x, z, r) => {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (isSteep(x + dx, z + dz)) return true;
    return false;
  };

  // Fria områden: basplatån, spawnpunkter, fyndigheter och vrak från start.
  const keepClear = [
    { x: map.core.x, z: map.core.z, r: map.terrain.plateau.radius + 3 },
    ...map.spawns.map((s) => ({ ...s, r: 5 })),
    ...map.massDeposits.map((d) => ({ ...d, r: 2.5 })),
    ...(map.wrecks ?? []).map((w) => ({ ...w, r: 2 })),
  ];
  const clear = (x, z, extra = 0) => keepClear.every((k) => Math.hypot(x - k.x, z - k.z) > k.r + extra);
  // Skogsdungar där detta brus är högt.
  const forest = (x, z) => 0.5 + 0.3 * Math.sin(x * 0.09 + map.seed) * Math.cos(z * 0.08 - map.seed) +
    0.2 * Math.sin((x - z) * 0.21 + map.seed * 0.5);

  const kinds = {
    pine: { geometry: pineGeometry(), items: [] },
    broadleaf: { geometry: broadleafGeometry(), items: [] },
    bush: { geometry: bushGeometry([0x4b6a30, 0x5a7a39, 0x415c2a]), items: [] },
    heather: { geometry: bushGeometry([0x8a5a80, 0xa06f93, 0x5b6a3a]), items: [] },
    rock: { geometry: rockGeometry(), items: [] },
    debris: { geometry: debrisGeometry(), items: [] },
    grass: { geometry: grassGeometry(), items: [], doubleSide: true },
  };

  const place = (kind, x, z, scale, sink = 0.05) => {
    kinds[kind].items.push({ x, y: getHeight(terrain, x, z) - sink * scale, z, scale, rot: rng.next() * Math.PI * 2 });
  };

  const look = map.look ?? {};
  for (const w of map.wrecks ?? []) {
    for (let k = 0; k < 7; k++) {
      const a = rng.next() * Math.PI * 2;
      const d = 1.3 + rng.next() * 2.6;
      place('debris', w.x + Math.cos(a) * d, w.z + Math.sin(a) * d, 0.5 + rng.next() * 0.8, 0.02);
    }
  }

  const area = size * size;
  for (let i = 0; i < area * 0.22; i++) {
    const x = 1 + rng.next() * (size - 2);
    const z = 1 + rng.next() * (size - 2);
    const steepHere = isSteep(x, z);
    const r = rng.next();
    if (steepHere) {
      // Berg: stenblock och enstaka granar på sluttningarna.
      if (r < 0.08) place('rock', x, z, 0.8 + rng.next() * 1.8, 0.25);
      else if (r < 0.12) place('pine', x, z, (0.7 + rng.next() * 0.7) * TREE_SCALE, 0.1);
      continue;
    }
    if (!clear(x, z)) {
      if (r < 0.12 && clear(x, z, -map.terrain.plateau.radius * 0.6)) place('grass', x, z, 0.8 + rng.next() * 0.5, 0);
      continue;
    }
    // Bara gräs på de upptrampade stigarna.
    if (look.trails && trailDistance(x, z, look.trails) < 3.2) {
      if (r > 0.95) place('grass', x, z, 0.7 + rng.next() * 0.4, 0);
      continue;
    }
    const f = forest(x, z);
    const foothill = nearSteep(x, z, 3);
    if ((f > 0.75 && r < 0.17) || (foothill && r < 0.17)) {
      place(rng.next() < 0.6 ? 'pine' : 'broadleaf', x, z, (0.8 + rng.next() * 0.8) * TREE_SCALE);
    } else if (r < 0.03 + (f > 0.65 ? 0.05 : 0) + (foothill ? 0.04 : 0)) {
      place(look.heather && rng.next() < 0.6 ? 'heather' : 'bush', x, z, 0.6 + rng.next() * 0.6);
    } else if (r < 0.042 + (foothill ? 0.05 : 0)) {
      place('rock', x, z, 0.3 + rng.next() * 0.7, 0.2);
    } else if (r < 0.32) {
      place('grass', x, z, 0.8 + rng.next() * 0.6, 0);
    }
  }

  const matrix = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const tint = new THREE.Color();
  for (const [name, kind] of Object.entries(kinds)) {
    if (kind.items.length === 0) continue;
    const material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: name !== 'grass',
      side: kind.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    });
    // En mesh per område av kartan, så att det som är utanför bilden inte ritas.
    const areas = new Map();
    for (const it of kind.items) {
      const key = `${Math.floor(it.x / AREA_SIZE)},${Math.floor(it.z / AREA_SIZE)}`;
      if (!areas.has(key)) areas.set(key, []);
      areas.get(key).push(it);
    }
    for (const items of areas.values()) {
      const mesh = new THREE.InstancedMesh(kind.geometry, material, items.length);
      items.forEach((it, i) => {
        q.setFromAxisAngle(up, it.rot);
        matrix.compose(pos.set(it.x, it.y, it.z), q, scale.setScalar(it.scale));
        mesh.setMatrixAt(i, matrix);
        // Lite olika nyans på varje exemplar.
        const v = 0.85 + rng.next() * 0.3;
        mesh.setColorAt(i, tint.setRGB(v, v * (0.95 + rng.next() * 0.1), v));
      });
      mesh.name = name;
      mesh.receiveShadow = true;
      mesh.castShadow = name !== 'grass'; // tofsarna är för små för att synas som skugga
      group.add(mesh);
    }
  }
  return group;
}
