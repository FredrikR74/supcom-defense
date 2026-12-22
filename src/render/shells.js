import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { uploadFirst } from './uploadRange.js';

/**
 * Artillerigranater och missiler. Båda pekar dit de flyger, upp genom bågen och
 * ner mot målet. Granaten är en mörk projektil med glödande bakdel och en tunn
 * strimma; missilen har fenor, motorlåga och en tät rökstrimma som hänger kvar.
 */

/** Vapen (skyttens typ) -> slag och storlek. Övriga skott ritas av combatView.js. */
export const SHELL_STYLES = {
  lobo: { kind: 'shell', scale: 1 },
  medusa: { kind: 'shell', scale: 1 },
  artilleryT2: { kind: 'shell', scale: 1.7 },
  flapjack: { kind: 'missile', scale: 1.1 },
  viper: { kind: 'missile', scale: 1.05 },
  hoplite: { kind: 'missile', scale: 0.62 },
};
const DEFAULT_STYLE = { kind: 'shell', scale: 1 };

/** Slag och storlek för en projektil eller händelse, eller null om den ritas på annat sätt. */
export const shellStyle = (source, ballistic) => SHELL_STYLES[source] ?? (ballistic ? DEFAULT_STYLE : null);

const CAPACITY = 256;
/** Avstånd mellan rökpuffarna, gånger storleken. Tätare än puffarna är breda, så att strimman håller ihop. */
const PUFF_STEP = { shell: 0.3, missile: 0.2 };
/** Högst så många puffar per skott och bildruta (vid hög spelhastighet). */
const MAX_PUFFS = 14;

/** Slår ihop delar ([geometri, färg]) till en geometri med vertexfärger, med nosen mot +z. */
function colored(parts) {
  return mergeGeometries(parts.map(([geometry, hex]) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const c = new THREE.Color(hex);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.deleteAttribute('uv');
    return g;
  }));
}

/** Avsmalnande rör från z0 (radie r0) till z1 (radie r1). */
const tube = (r0, r1, z0, z1) => new THREE.CylinderGeometry(r1, r0, z1 - z0, 10).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);

const shellGeometry = () => colored([
  [tube(0.075, 0.09, -0.26, -0.16), 0x2b2d30],
  [tube(0.095, 0.095, -0.16, -0.1), 0xb98a3c], // drivband
  [tube(0.09, 0.09, -0.1, 0.08), 0x54585c],
  [tube(0.09, 0.012, 0.08, 0.32), 0x6d7276],
]);

function missileGeometry() {
  const fins = [];
  for (let k = 0; k < 4; k++) {
    const fin = new THREE.BoxGeometry(0.02, 0.17, 0.2).translate(0, 0.13, -0.36).rotateZ((k * Math.PI) / 2 + Math.PI / 4);
    fins.push([fin, 0x4a4f55]);
  }
  return colored([
    [tube(0.05, 0.075, -0.52, -0.45), 0x24272a], // munstycke
    [tube(0.08, 0.08, -0.45, 0.22), 0xd5d8d6],
    [tube(0.084, 0.084, 0.06, 0.14), 0xc58a2c], // märkband
    [tube(0.08, 0.008, 0.22, 0.5), 0x3a3f45],
    ...fins,
  ]);
}

/** Lysande kon bakåt från `z0`, som tonar ut mot spetsen. */
function flameGeometry(r, length, z0) {
  const g = new THREE.ConeGeometry(r, length, 8, 4, true).rotateX(-Math.PI / 2).translate(0, 0, z0 - length / 2);
  const z = g.attributes.position;
  const colors = new Float32Array(z.count * 3);
  for (let i = 0; i < z.count; i++) colors.fill((1 - (z0 - z.getZ(i)) / length) ** 1.4, i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const FORWARD = new THREE.Vector3(0, 0, 1);
const FLAME_CORE = new THREE.Color(0xfff1c9);
const FLAME = new THREE.Color(0xff9a3c);
const EMBER = new THREE.Color(0xffb562);
const TRAIL_HOT = new THREE.Color(0xc9a98a);
const MISSILE_SMOKE = { 1: new THREE.Color(0xf2f4f5), 2: new THREE.Color(0xcfc3bf) };
const MISSILE_SMOKE_END = new THREE.Color(0xb4b6b8);
const SHELL_SMOKE = new THREE.Color(0xc4c0b8);

/** `trail` och `fire` är partikelsystem från combatView.js. */
export function createShells({ trail, fire }) {
  const group = new THREE.Group();
  const instanced = (geometry, material) => {
    const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    mesh.count = 0;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };
  const lit = () => new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x20242a });
  const glow = (opacity) => new THREE.MeshBasicMaterial({
    transparent: true, opacity, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const meshes = {
    shell: instanced(shellGeometry(), lit()),
    missile: instanced(missileGeometry(), lit()),
    // Granatens glödande bakdel, med en kort svans i skyttens färg.
    ember: instanced(new THREE.IcosahedronGeometry(0.08, 1).translate(0, 0, -0.27), new THREE.MeshBasicMaterial({ toneMapped: false })),
    streak: instanced(flameGeometry(0.085, 1.7, -0.27), glow(0.7)),
    flameCore: instanced(flameGeometry(0.055, 0.6, -0.5), glow(1)),
    flame: instanced(flameGeometry(0.11, 1.25, -0.5), glow(0.8)),
  };
  const counts = {};

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const size = new THREE.Vector3();
  const tint = new THREE.Color();
  const put = (name, sx, sz, color) => {
    const i = counts[name]++;
    m.compose(pos, q, size.set(sx, sx, sz));
    meshes[name].setMatrixAt(i, m);
    meshes[name].setColorAt(i, color);
  };
  const white = new THREE.Color(1, 1, 1);

  /** Projektil -> var senaste rökpuffen släpptes. */
  const last = new WeakMap();

  return {
    group,
    begin() { for (const name of Object.keys(meshes)) counts[name] = 0; },

    /**
     * Ritar `p` i `at` med riktningen `dir` (båda Vector3, `dir` normerad).
     * `detail` är grafiknivåns andel partiklar.
     */
    add(p, style, at, dir, color, detail) {
      const { kind, scale } = style;
      if (counts[kind] >= CAPACITY) return;
      pos.copy(at);
      q.setFromUnitVectors(FORWARD, dir);
      put(kind, scale, scale, tint.copy(white).lerp(color, 0.18));
      const flicker = 0.8 + Math.random() * 0.4;
      if (kind === 'missile') {
        put('flameCore', scale, scale * flicker, FLAME_CORE);
        put('flame', scale, scale * flicker, FLAME);
      } else {
        put('ember', scale, scale, EMBER);
        put('streak', scale, scale, color);
      }

      // Röken släpps efter sträckan, inte tiden, så att strimman blir jämn i alla farter.
      const from = last.get(p);
      if (!from) {
        last.set(p, at.clone());
        return;
      }
      const missile = kind === 'missile';
      const step = (PUFF_STEP[kind] * scale) / Math.max(0.4, detail);
      const d = from.distanceTo(at);
      const n = Math.floor(d / step);
      const spacing = n > MAX_PUFFS ? d / MAX_PUFFS : step;
      const back = (missile ? 0.75 : 0.35) * scale;
      for (let k = 1; k <= Math.min(n, MAX_PUFFS); k++) {
        const t = (k * spacing) / d;
        const x = from.x + (at.x - from.x) * t - dir.x * back;
        const y = from.y + (at.y - from.y) * t - dir.y * back;
        const z = from.z + (at.z - from.z) * t - dir.z * back;
        const drift = () => (Math.random() - 0.5) * 0.25;
        if (missile) {
          trail.spawn({
            x, y, z, vx: drift(), vy: 0.12 + drift(), vz: drift(), color: MISSILE_SMOKE[p.owner] ?? MISSILE_SMOKE[1], endColor: MISSILE_SMOKE_END,
            from: 0.24 * scale, to: 0.85 * scale, life: 1.5 + Math.random() * 0.5, alpha: 0.6, fadePower: 1.2,
          });
        } else {
          trail.spawn({
            x, y, z, color: TRAIL_HOT, endColor: SHELL_SMOKE,
            from: 0.13 * scale, to: 0.34 * scale, life: 0.8, alpha: 0.34, fadePower: 1.2,
          });
        }
      }
      if (n > 0) from.lerp(at, Math.min(1, (Math.min(n, MAX_PUFFS) * spacing) / d));
      // Skenet från motorn.
      if (missile && Math.random() < 0.5) {
        fire.spawn({ x: at.x - dir.x * 0.6 * scale, y: at.y - dir.y * 0.6 * scale, z: at.z - dir.z * 0.6 * scale, color: FLAME, from: 0.7 * scale, to: 0.4 * scale, life: 0.07, alpha: 0.5 });
      }
    },

    end() {
      for (const [name, mesh] of Object.entries(meshes)) {
        mesh.count = counts[name];
        mesh.visible = mesh.count > 0;
        uploadFirst(mesh.instanceMatrix, mesh.count);
        uploadFirst(mesh.instanceColor, mesh.count);
      }
    },
  };
}
