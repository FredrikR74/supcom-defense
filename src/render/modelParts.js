import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boxProjectUVs } from './surfaceDetail.js';

export const PLAYER_COLOR = 0x3b82f6;
export const ENEMY_COLOR = 0xb91c1c;

/** Standardmaterial för modellerna; hörnfärgerna är bakad skuggning (se bakeShading). */
const surface = (options) => new THREE.MeshStandardMaterial({ flatShading: true, vertexColors: true, ...options });
/** Glödande material: mörk grund, så att färgen inte fräts ut till vitt i solen. */
const glowing = (color, emissive, emissiveIntensity) => surface({ color, emissive, emissiveIntensity, roughness: 0.35 });

export const MATERIALS = {
  concrete: surface({ color: 0xa09f98, roughness: 0.9 }),
  glow: glowing(0x0e4a66, 0x2fb8f5, 1.15),
  massGlow: glowing(0x2c4a08, 0x8ad61a, 1),
  energyGlow: glowing(0x6b4500, 0xffb21a, 1.05),
  enemyGlow: glowing(0x5c0a06, 0xff3320, 1.25),
  /** Varningsljus och visir (commandern och byggmaskiner). */
  /** Marshals utblås och kanonspolar: egna material, så att styrkan kan ändras i spelet. */
  exhaustGlow: glowing(0x6b3200, 0xff8a14, 0.8),
  coilGlow: glowing(0x6b3200, 0xff9a20, 0.8),
  amberGlow: glowing(0x6b3200, 0xff8a14, 1.25),
  /** UEF-pansar: ljusgrått och facetterat (flatShading ger skarpa kanter). */
  armor: surface({ color: 0xb4bbc3, metalness: 0.45, roughness: 0.48 }),
  armorDark: surface({ color: 0x474f5a, metalness: 0.5, roughness: 0.6 }),
  tread: surface({ color: 0x2b2e33, metalness: 0.25, roughness: 0.9 }),
  /** Byggnadernas sotiga stål i fyra toner. */
  steel: surface({ color: 0x8b9192, metalness: 0.35, roughness: 0.62 }),
  steelDark: surface({ color: 0x50575a, metalness: 0.4, roughness: 0.68 }),
  steelLight: surface({ color: 0xb3b5ae, metalness: 0.3, roughness: 0.58 }),
  iron: surface({ color: 0x2f3437, metalness: 0.4, roughness: 0.75 }),
  /** Marshals pansar: olivgrönt över kolstål, med ockra märkning. */
  olive: surface({ color: 0x77804f, metalness: 0.25, roughness: 0.55 }),
  charcoal: surface({ color: 0x5a6266, metalness: 0.45, roughness: 0.5 }),
  ochre: surface({ color: 0xd8942a, metalness: 0.25, roughness: 0.5 }),
  /** Gul varningsfärg på byggmaskiner och ramper. */
  hazard: surface({ color: 0xe0a021, metalness: 0.25, roughness: 0.55 }),
  teamPanel: surface({ color: 0x2f6fe8, metalness: 0.35, roughness: 0.4, emissive: 0x1d4ed8, emissiveIntensity: 0.14 }),
  /** Cybran: mörk metall med röda lagfärgsfält. */
  cybran: surface({ color: 0x565b5c, metalness: 0.6, roughness: 0.42 }),
  cybranDark: surface({ color: 0x2e3234, metalness: 0.55, roughness: 0.5 }),
  enemyPanel: surface({ color: 0xc8201c, metalness: 0.35, roughness: 0.42, emissive: 0x7f1d1d, emissiveIntensity: 0.25 }),
};

/** Material vars styrka ändras i spelet och därför inte kan bakas in. */
const DYNAMIC = new Set([MATERIALS.exhaustGlow, MATERIALS.coilGlow]);
const CYBRAN = new Set([MATERIALS.cybran, MATERIALS.cybranDark, MATERIALS.enemyPanel, MATERIALS.enemyGlow]);
const BAKED = new Set(Object.values(MATERIALS).filter((m) => !DYNAMIC.has(m)));

/**
 * Gemensamt material för en hel modell: färg, glöd, råhet och metall ligger i
 * hörnen (se mergeByMaterial), så att modellen ritas med ett enda anrop.
 */
function combinedMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 glow;
        attribute vec2 finish;
        varying vec3 vGlow;
        varying vec2 vFinish;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = glow;
        vFinish = finish;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGlow;
        varying vec2 vFinish;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
      .replace('#include <metalnessmap_fragment>', `
        #ifdef USE_ENVMAP
          float metalnessFactor = vFinish.y;
        #else
          float metalnessFactor = 0.0; // utan reflexer skulle metallen bli svart
        #endif`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = vGlow;');
  };
  material.customProgramCacheKey = () => 'combined';
  return material;
}

/** Modellernas gemensamma material, ett per uppsättning paneltexturer. */
export const COMBINED = { uef: combinedMaterial(), cybran: combinedMaterial() };

/** Bakar in materialets egenskaper i geometrins hörn. */
function bakeMaterial(geometry, material) {
  const { color, uv } = geometry.attributes;
  const glow = new Float32Array(color.count * 3);
  const finish = new Float32Array(color.count * 2);
  const e = material.emissive.clone().multiplyScalar(material.emissiveIntensity);
  // Glödande delar har inga paneler: hela ytan läser samma punkt i texturen.
  const plain = material.emissiveIntensity >= 0.5 && e.r + e.g + e.b > 0;
  for (let i = 0; i < color.count; i++) {
    color.setXYZ(i, color.getX(i) * material.color.r, color.getY(i) * material.color.g, color.getZ(i) * material.color.b);
    glow.set([e.r, e.g, e.b], i * 3);
    finish.set([material.roughness, material.metalness], i * 2);
    if (plain) uv.setXY(i, 0.5, 0.5);
  }
  geometry.setAttribute('glow', new THREE.BufferAttribute(glow, 3));
  geometry.setAttribute('finish', new THREE.BufferAttribute(finish, 2));
}

/** Så högt upp från modelldelens botten som den bakade markskuggan når. */
const SHADE_HEIGHT = 0.55;

/**
 * Bakar in enkel skuggning som hörnfärger: mörkare mot marken och på ytor som
 * vetter nedåt, och ljusare på smala fasningar, så att kanterna ser slitna ut.
 */
function bakeShading(geometry, bottom) {
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    corner.forEach((v, k) => v.fromBufferAttribute(pos, i + k));
    normal.crossVectors(ab.subVectors(corner[1], corner[0]), ac.subVectors(corner[2], corner[0]));
    const doubleArea = normal.length();
    const longest = Math.max(ab.length(), ac.length(), corner[1].distanceTo(corner[2])) || 1;
    normal.divideScalar(doubleArea || 1);
    const slanted = Math.max(Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)) < 0.9;
    const edge = slanted && doubleArea / longest < 0.06 ? 1.28 : 1;
    const facing = normal.y < -0.3 ? 0.55 : 0.9 + 0.1 * Math.max(0, normal.y);
    corner.forEach((v, k) => {
      const lift = THREE.MathUtils.smoothstep(v.y - bottom, 0, SHADE_HEIGHT);
      colors.fill(facing * edge * (0.62 + 0.38 * lift), (i + k) * 3, (i + k) * 3 + 3);
    });
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Prisma: en sidoprofil i (z, y) som dras ut längs x med bredden `width`,
 * centrerad kring x = `x`. Små fasningar på kanterna fångar ljuset.
 */
export function prism(profile, width, material, x = 0, bevel = 0.02) {
  const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, width - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  });
  geometry.rotateY(-Math.PI / 2); // profilens x -> världens z, utdragningen -> x
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  geometry.translate(x - (min.x + max.x) / 2, 0, 0);
  return new THREE.Mesh(geometry, material);
}

/** Låda med fasade kanter. */
export function chamferBox(w, h, d, material, x, y, z, c = 0.03) {
  const hz = d / 2 - c;
  const hy = h / 2 - c;
  const m = prism([[-hz, -hy], [hz, -hy], [hz, hy], [-hz, hy]], w, material, 0, c);
  m.position.set(x, y, z);
  return m;
}

/**
 * Slår ihop alla meshar i `parts` till en enda mesh med ett gemensamt material
 * (utom de få material som ändras i spelet), så att en detaljerad modell bara
 * kostar ett draw call per rörlig del.
 */
export function mergeByMaterial(parts) {
  const holder = new THREE.Group();
  holder.add(...parts);
  holder.updateMatrixWorld(true);
  const byMaterial = new Map();
  let shared = COMBINED.uef;
  holder.traverse((o) => { if (o.isMesh && CYBRAN.has(o.material)) shared = COMBINED.cybran; });
  const bottom = new THREE.Box3().setFromObject(holder).min.y;
  holder.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    }
    g.clearGroups();
    g.computeVertexNormals(); // hörnen delas inte, så ytorna blir plana utan flatShading
    boxProjectUVs(g);
    bakeShading(g, bottom);
    const material = BAKED.has(o.material) ? shared : o.material;
    if (material === shared) bakeMaterial(g, o.material);
    if (!byMaterial.has(material)) byMaterial.set(material, []);
    byMaterial.get(material).push(g);
  });
  return [...byMaterial].map(([material, geometries]) => new THREE.Mesh(mergeGeometries(geometries), material));
}

/** Grupp med namn vars innehåll slås ihop per material. */
export function namedGroup(name, parts, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.name = name;
  g.add(...mergeByMaterial(parts));
  g.position.set(x, y, z);
  return g;
}

export function box(w, h, d, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

export function cylinder(r, h, material, x, y, z, segments = 16) {
  return taper(r, r, h, material, x, y, z, segments);
}

/** Cylinder som smalnar av (olika radie upptill och nedtill). */
export function taper(rTop, rBottom, h, material, x, y, z, segments = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, segments), material);
  m.position.set(x, y, z);
  return m;
}

/** Vrider en del (radianer kring x, y och z) och returnerar den. */
export function rotated(mesh, x = 0, y = 0, z = 0) {
  mesh.rotation.set(x, y, z);
  return mesh;
}

const UP = new THREE.Vector3(0, 1, 0);

/** Balk från punkt `a` till `b` ([x, y, z]) med tjockleken `t`, fyrkantig eller rund. */
export function strut(a, b, t, material, round = false) {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const length = dir.length();
  dir.normalize();
  const geometry = round
    ? new THREE.CylinderGeometry(t / 2, t / 2, length, 8)
    : new THREE.BoxGeometry(t, length, t);
  const m = new THREE.Mesh(geometry, material);
  m.quaternion.setFromUnitVectors(UP, dir);
  m.position.copy(from).addScaledVector(dir, length / 2);
  return m;
}

/** Skiva eller nav: en cylinder längs x-axeln (`axis` 'x') eller z-axeln ('z'). */
export function disc(r, w, material, x, y, z, axis = 'x', segments = 12) {
  const m = cylinder(r, w, material, x, y, z, segments);
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  else m.rotation.x = Math.PI / 2;
  return m;
}

/** Skålformad parabol med tjocklek och en fast riktning (`tilt` radianer kring x). */
export function dish(r, material, x, y, z, tilt) {
  const depth = r * 0.38;
  const t = r * 0.07;
  const outline = [[0, 0], [r * 0.45, depth * 0.22], [r * 0.8, depth * 0.66], [r, depth], [r, depth + t],
    [r * 0.78, depth * 0.66 + t], [r * 0.42, depth * 0.22 + t], [0, t]];
  const m = new THREE.Mesh(new THREE.LatheGeometry(outline.map(([a, b]) => new THREE.Vector2(a, b)), 18), material);
  m.position.set(x, y, z);
  m.rotation.x = tilt;
  return m;
}

/**
 * Bandpaket på ena sidan: ett smalt band med tvärgående länkar runt om, och
 * bärhjul med nav på utsidan. `x` är bandets mitt, `half` halva längden.
 */
export function track({ x, half, h, w, wheels = 5, belt = MATERIALS.tread, wheel = MATERIALS.armorDark, hub = MATERIALS.armor }) {
  const side = Math.sign(x);
  const c = h * 0.45;
  const outline = [[-half, c], [-half + c, 0.02], [half - c, 0.02], [half, c], [half - c * 0.6, h], [-half + c * 0.6, h]];
  const parts = [prism(outline, w * 0.86, belt, x, 0.015)];
  // Länkarna följer bandets kontur.
  outline.forEach(([z0, y0], i) => {
    const [z1, y1] = outline[(i + 1) % outline.length];
    const length = Math.hypot(z1 - z0, y1 - y0);
    const count = Math.max(1, Math.round(length / 0.13));
    for (let k = 0; k < count; k++) {
      const t = (k + 0.5) / count;
      const link = box(w, 0.04, 0.065, belt, x, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t);
      link.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
      parts.push(link);
    }
  });
  const r = h * 0.4;
  for (let i = 0; i < wheels; i++) {
    const z = wheels === 1 ? 0 : -half + c + ((half - c) * 2 * i) / (wheels - 1);
    parts.push(disc(r, 0.04, wheel, x + side * w * 0.47, h * 0.5, z, 'x', 10));
    parts.push(disc(r * 0.42, 0.05, hub, x + side * w * 0.5, h * 0.5, z, 'x', 6));
  }
  return parts;
}

/** Hjul med däck, fälg och nav, sett från sidan `side`. */
export function roadWheel(r, w, x, y, z) {
  const side = Math.sign(x);
  const { tread, armorDark, armor } = MATERIALS;
  return [
    disc(r, w, tread, x, y, z, 'x', 14),
    disc(r * 0.62, w + 0.012, armorDark, x, y, z, 'x', 10),
    disc(r * 0.26, w + 0.035, armor, x + side * 0.004, y, z, 'x', 6),
  ];
}

/** Rör från `a` till `b` med en grövre hylsa vid roten och en mynningsbroms. */
export function gunBarrel(a, b, t, { barrel = MATERIALS.armorDark, sleeve = MATERIALS.armor, glow = null } = {}) {
  const at = (k) => a.map((v, i) => v + (b[i] - v) * k);
  const parts = [
    strut(a, b, t, barrel, true),
    strut(at(0), at(0.38), t * 1.5, sleeve, true),
    strut(at(0.42), at(0.47), t * 1.35, barrel, true),
    strut(at(0.86), b, t * 1.55, barrel, true),
    strut(at(0.9), at(0.94), t * 1.75, sleeve, true),
  ];
  if (glow) parts.push(strut(b, at(1.015), t * 0.95, glow, true));
  return parts;
}

/**
 * Detaljer på en fyrkantig grundplatta med sidan `size` och ovansidan `y`:
 * lampor i hörnen, varningsränder framtill och luckor längs sidorna.
 */
export function padDetails(size, y, light = MATERIALS.glow) {
  const { armor, armorDark, hazard } = MATERIALS;
  const e = size / 2;
  const parts = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(
        chamferBox(0.16, 0.07, 0.16, armor, sx * (e - 0.12), y + 0.02, sz * (e - 0.12), 0.02),
        chamferBox(0.07, 0.05, 0.07, light, sx * (e - 0.12), y + 0.07, sz * (e - 0.12), 0.01),
      );
    }
    parts.push(chamferBox(0.03, y * 0.5, size * 0.34, armorDark, sx * (e + 0.005), y * 0.5, 0, 0.01));
  }
  for (let i = -2; i <= 2; i++) {
    parts.push(rotated(box(size * 0.035, 0.015, 0.13, hazard, i * size * 0.085, y + 0.006, e - 0.11), 0, 0.5));
  }
  return parts;
}

/**
 * Skalar en färdig modell (delarna överst i modellen) runt origo, t.ex. för en
 * större variant av en enhet. Rörliga delar behåller sina namn och leder.
 */
export function scaleParts(parts, s) {
  for (const o of parts) {
    o.position.multiplyScalar(s);
    o.scale.multiplyScalar(s);
  }
  return parts;
}

/**
 * Korta byggfunktioner som samlar delar i en lista. Profiler: `side` ritas i
 * (z, y) och dras ut längs x, `front` ritas i (x, y) och dras ut längs z.
 */
export function createKit() {
  const parts = [];
  const add = (mesh) => {
    parts.push(mesh);
    return mesh;
  };
  const kit = {
    parts,
    add,
    block: (m, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const small = Math.min(w, h, d);
      return add(rotated(small < 0.05 ? box(w, h, d, m, x, y, z) : chamferBox(w, h, d, m, x, y, z, Math.min(0.03, small * 0.2)), rx, ry, rz));
    },
    round: (m, rTop, rBottom, h, x, y, z, segments = 12, rx = 0, ry = 0, rz = 0) =>
      add(rotated(taper(rTop, rBottom, h, m, x, y, z, segments), rx, ry, rz)),
    side: (m, profile, w, x = 0, y = 0, z = 0, ry = 0) => {
      const mesh = prism(profile, w, m, 0, Math.min(0.02, w * 0.2));
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      return add(mesh);
    },
    front: (m, profile, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      // Samma prisma, vriden så att profilens första axel blir x.
      const mesh = prism(profile, d, m, 0, Math.min(0.015, d * 0.2));
      mesh.geometry.rotateY(Math.PI / 2);
      return add(rotated(mesh.translateX(x).translateY(y).translateZ(z), rx, ry, rz));
    },
    bar: (m, a, b, t, isRound = false) => add(strut(a, b, t, m, isRound)),
    /** Rad med små fönster längs x (eller z). */
    windows: (n, x, y, z, step, axis = 'x', m = MATERIALS.amberGlow) => {
      for (let i = 0; i < n; i++) {
        const o = (i - (n - 1) / 2) * step;
        add(axis === 'x' ? box(step * 0.55, 0.045, 0.025, m, x + o, y, z) : box(0.025, 0.045, step * 0.55, m, x, y, z + o));
      }
    },
    /** Stege från `y0` till `y1` på en vägg vid (x, z); `axis` är stegpinnarnas riktning. */
    ladder: (x, y0, y1, z, axis = 'x') => {
      const m = MATERIALS.iron;
      const h = y1 - y0;
      for (const o of [-0.05, 0.05]) add(axis === 'x' ? box(0.015, h, 0.02, m, x + o, y0 + h / 2, z) : box(0.02, h, 0.015, m, x, y0 + h / 2, z + o));
      for (let y = y0 + 0.05; y < y1; y += 0.09) add(axis === 'x' ? box(0.1, 0.014, 0.02, m, x, y, z) : box(0.02, 0.014, 0.1, m, x, y, z));
    },
    /** Lägger ett annat kits delar som en vriden grupp. */
    group: (other, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const g = new THREE.Group();
      g.add(...other.parts);
      g.position.set(x, y, z);
      g.rotation.set(rx, ry, rz);
      return add(g);
    },
    both: (fn) => { fn(-1); fn(1); },
  };
  return kit;
}
