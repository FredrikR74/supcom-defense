import { createRng } from './rng.js';
import { erode } from './erosion.js';

/**
 * Terräng som höjdkarta: (size + 1)² hörnpunkter, en ruta = 1 världsenhet.
 * heights[z * (size + 1) + x] är höjden i hörnet (x, z).
 */

const OCTAVES = [
  { cell: 32, amp: 1 },
  { cell: 16, amp: 0.5 },
  { cell: 8, amp: 0.25 },
];

const smoothstep = (t) => t * t * (3 - 2 * t);

/** En oktav value noise: slumpvärden i ett gitter, mjukt interpolerade. */
function createValueNoise(size, cell, rng) {
  const n = Math.ceil(size / cell) + 2;
  const lattice = new Float32Array(n * n);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rng.next();

  return (x, z) => {
    const gx = x / cell;
    const gz = z / cell;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const tx = smoothstep(gx - ix);
    const tz = smoothstep(gz - iz);
    const v00 = lattice[iz * n + ix];
    const v10 = lattice[iz * n + ix + 1];
    const v01 = lattice[(iz + 1) * n + ix];
    const v11 = lattice[(iz + 1) * n + ix + 1];
    const a = v00 + (v10 - v00) * tx;
    const b = v01 + (v11 - v01) * tx;
    return a + (b - a) * tz;
  };
}

/** Skrovlig bergsyta i 0..1: kanter där bruset korsar mitten blir åsar. */
function createRidgedNoise(size, rng) {
  const octaves = [
    { amp: 1, sample: createValueNoise(size, 12, rng) },
    { amp: 0.5, sample: createValueNoise(size, 6, rng) },
    { amp: 0.25, sample: createValueNoise(size, 3, rng) },
  ];
  return (x, z) => {
    let v = 0;
    for (const o of octaves) v += (1 - Math.abs(o.sample(x, z) * 2 - 1)) * o.amp;
    return v / 1.75;
  };
}

const clamp01 = (t) => Math.min(1, Math.max(0, t));
/** Bergssluttningen går från mark till full höjd över så här många rutor (S-kurva). */
const SLOPE = 9;
/** Låga förberg vid foten: så här brett och så stor del av bergshöjden. */
const SKIRT = 10;
const SKIRT_HEIGHT = 0.15;

/**
 * Hur långt in i en bergsring ({x, z, radius, width, gaps}) punkten ligger;
 * varje öppning ({angle, width}) är en passage där vinkeln är i grader från
 * +z (söder) mot +x (öster).
 */
function insideRing(x, z, ring) {
  const dx = x - ring.x;
  const dz = z - ring.z;
  const d = Math.hypot(dx, dz);
  let r = ring.width / 2 - Math.abs(d - ring.radius);
  const angle = Math.atan2(dx, dz);
  for (const gap of ring.gaps ?? []) {
    const a = gap.angle * Math.PI / 180;
    const diff = Math.abs(Math.atan2(Math.sin(angle - a), Math.cos(angle - a)));
    // Avstånd (längs ringen) in i bergväggen från passagens kant.
    r = Math.min(r, diff * d - gap.width / 2);
  }
  return r;
}

/** Hur långt in i en rak bergsrygg ({x1, z1, x2, z2, width}) punkten ligger. */
function insideRidge(x, z, ridge) {
  const vx = ridge.x2 - ridge.x1;
  const vz = ridge.z2 - ridge.z1;
  const len2 = vx * vx + vz * vz;
  const t = len2 > 0 ? clamp01(((x - ridge.x1) * vx + (z - ridge.z1) * vz) / len2) : 0;
  return ridge.width / 2 - Math.hypot(x - (ridge.x1 + vx * t), z - (ridge.z1 + vz * t));
}

/**
 * Hur mycket berg som står i (x, z): { m } 0..1 för själva berget och { skirt }
 * 0..1 för förbergen runt det. `rings` är bergsringar (se insideRing),
 * `peaks` ({x, z, radius}) fristående berg och `ridges` raka bergsryggar
 * (se insideRidge).
 */
function mountainMask(x, z, mountains) {
  const inside = mountainInside(x, z, mountains);
  return {
    m: smoothstep(clamp01(inside / SLOPE)),
    skirt: smoothstep(clamp01((inside + SKIRT) / SKIRT)),
  };
}

/** Hur långt in i närmaste berg punkten ligger (negativt utanför). */
function mountainInside(x, z, { rings, peaks, ridges }) {
  let inside = -Infinity;
  for (const ring of rings) inside = Math.max(inside, insideRing(x, z, ring));
  for (const p of peaks) inside = Math.max(inside, p.radius - Math.hypot(x - p.x, z - p.z));
  for (const r of ridges) inside = Math.max(inside, insideRidge(x, z, r));
  return inside;
}

/**
 * Som mountainMask, men med slingrande fot, spetsiga krön i stället för platta
 * och en höjd som varierar längs kedjan. Nära passagerna är formen orörd.
 */
function createNaturalShape(size, rng, mountains, warp) {
  const warpX = createValueNoise(size, 26, rng);
  const warpZ = createValueNoise(size, 26, rng);
  const edge = createValueNoise(size, 9, rng);
  const tall = createValueNoise(size, 34, rng);
  const gates = mountains.rings.flatMap((ring) => (ring.gaps ?? []).map((gap) => {
    const a = gap.angle * Math.PI / 180;
    return { x: ring.x + Math.sin(a) * ring.radius, z: ring.z + Math.cos(a) * ring.radius, r: gap.width / 2 + 5 };
  }));
  return (x, z) => {
    let free = 1;
    for (const g of gates) free = Math.min(free, smoothstep(clamp01((Math.hypot(x - g.x, z - g.z) - g.r) / 12)));
    const dx = (warpX(x, z) * 2 - 1) * warp * free;
    const dz = (warpZ(x, z) * 2 - 1) * warp * free;
    const inside = mountainInside(x + dx, z + dz, mountains) + (edge(x, z) * 2 - 1) * 2.2 * free;
    const crest = 0.72 * smoothstep(clamp01(inside / 7)) + 0.28 * clamp01(inside / 12);
    return {
      m: crest * (0.8 + 0.5 * tall(x, z)),
      skirt: smoothstep(clamp01((inside + SKIRT) / SKIRT)),
    };
  };
}

/**
 * Genererar kullig terräng. `plateau` ({x, z, radius, blend, height}) plattar till
 * en cirkel för basen och tonar över till kullarna inom `blend` enheter.
 * `ring` (en bergsring), `rings`, `peaks` och `ridges` lägger till berg (se
 * mountainMask) med höjden `mountainHeight`; deras branta sidor gör dem oframkomliga.
 * `natural` ({ warp, droplets }) ger oregelbundna berg: foten slingrar sig upp till
 * `warp` rutor, höjden varierar längs kedjan och regnvatten har skurit raviner.
 * Passagerna behåller sin plats och bredd.
 */
export function generateTerrain({
  size, seed, hillHeight = 8, plateau = null, ring = null, rings = null, peaks = null, ridges = null,
  mountainHeight = 16, natural = null,
}) {
  const rng = createRng(seed);
  const octaves = OCTAVES.map((o) => ({ ...o, sample: createValueNoise(size, o.cell, rng) }));
  const totalAmp = OCTAVES.reduce((sum, o) => sum + o.amp, 0);
  const mountains = { rings: [...(ring ? [ring] : []), ...(rings ?? [])], peaks: peaks ?? [], ridges: ridges ?? [] };
  const hasMountains = mountains.rings.length + mountains.peaks.length + mountains.ridges.length > 0;
  const ridged = hasMountains ? createRidgedNoise(size, rng) : null;

  const shape = ridged && natural ? createNaturalShape(size, rng, mountains, natural.warp) : null;

  const n = size + 1;
  const heights = new Float32Array(n * n);
  /** Hur mycket vattnet får ändra marken i varje hörn (bara berg och förberg). */
  const erodible = shape ? new Float32Array(n * n) : null;
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      let h = 0;
      for (const o of octaves) h += o.sample(x, z) * o.amp;
      h = (h / totalAmp) * hillHeight;

      if (plateau) {
        const d = Math.hypot(x - plateau.x, z - plateau.z);
        if (d <= plateau.radius) {
          h = plateau.height;
        } else if (d < plateau.radius + plateau.blend) {
          const t = smoothstep((d - plateau.radius) / plateau.blend);
          h = plateau.height + (h - plateau.height) * t;
        }
      }
      if (shape) {
        const { m, skirt } = shape(x, z);
        h += mountainHeight * (m * (0.62 + 0.6 * ridged(x, z)) + skirt * SKIRT_HEIGHT);
        const flat = plateau ? smoothstep(clamp01((Math.hypot(x - plateau.x, z - plateau.z) - plateau.radius) / plateau.blend)) : 1;
        erodible[z * n + x] = skirt * flat;
      } else if (ridged) {
        const { m, skirt } = mountainMask(x, z, mountains);
        h += mountainHeight * (m * (0.7 + 0.55 * ridged(x, z)) + skirt * SKIRT_HEIGHT);
      }
      heights[z * n + x] = h;
    }
  }
  if (erodible) erode(heights, n, erodible, rng, natural.droplets);
  return { size, heights };
}

/** Bilinjärt interpolerad höjd. Punkter utanför kartan kläms mot kanten. */
export function getHeight(terrain, x, z) {
  const { size, heights } = terrain;
  const n = size + 1;
  const cx = Math.min(Math.max(x, 0), size);
  const cz = Math.min(Math.max(z, 0), size);
  const ix = Math.min(Math.floor(cx), size - 1);
  const iz = Math.min(Math.floor(cz), size - 1);
  const tx = cx - ix;
  const tz = cz - iz;
  const h00 = heights[iz * n + ix];
  const h10 = heights[iz * n + ix + 1];
  const h01 = heights[(iz + 1) * n + ix];
  const h11 = heights[(iz + 1) * n + ix + 1];
  const a = h00 + (h10 - h00) * tx;
  const b = h01 + (h11 - h01) * tx;
  return a + (b - a) * tz;
}

export function isInsideMap(terrain, x, z) {
  return x >= 0 && z >= 0 && x <= terrain.size && z <= terrain.size;
}

/**
 * Skjuter en stråle mot terrängen. `dir` ska vara normaliserad.
 * Stegar framåt tills strålen hamnar under marken och förfinar sedan med bisektion.
 * Returnerar träffpunkten {x, y, z} eller null.
 */
export function raycastTerrain(terrain, origin, dir, { maxDistance = 2000, step = 0.5 } = {}) {
  const below = (t) =>
    origin.y + dir.y * t <= getHeight(terrain, origin.x + dir.x * t, origin.z + dir.z * t);
  if (below(0)) return null;

  let prev = 0;
  for (let t = step; t <= maxDistance; t += step) {
    if (below(t)) {
      let lo = prev;
      let hi = t;
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2;
        if (below(mid)) hi = mid;
        else lo = mid;
      }
      const x = origin.x + dir.x * hi;
      const z = origin.z + dir.z * hi;
      return { x, y: getHeight(terrain, x, z), z };
    }
    prev = t;
  }
  return null;
}
