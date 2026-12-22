import { BURN_SECONDS } from '../ui/ambience.js';
import * as THREE from 'three';
import { createBolts, boltColor, boltStyle, OVERCHARGE_BOLT } from './bolts.js';
import { salvoOf } from './muzzles.js';
import { createShells, shellStyle } from './shells.js';
import { uploadFirst } from './uploadRange.js';
import { getHeight } from '../sim/terrain.js';
import { isVisibleAt } from '../sim/intel.js';
import { projectileHeight } from '../sim/systems/combat.js';

const OWNER_COLORS = {
  1: new THREE.Color(0x7dd3fc), // UEF: blå plasma
  2: new THREE.Color(0xff5a4f), // Cybran: röd laser
};
const DEFAULT_COLOR = new THREE.Color(0xffffff);
const WHITE = new THREE.Color(0xffffff);
const SHIELD_FLASH = new THREE.Color(0x93c5fd);

function canvasTexture(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  return new THREE.CanvasTexture(canvas);
}

/** Mjuk rund glöd. */
const glowTexture = () => canvasTexture(64, (ctx, s) => {
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
});

/** Ojämn rökboll: många mjuka fläckar, så att röken inte ser ut som en jämn cirkel. */
const smokeTexture = () => canvasTexture(128, (ctx, s) => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * s * 0.22;
    const x = s / 2 + Math.cos(a) * d;
    const y = s / 2 + Math.sin(a) * d;
    const r = s * (0.12 + rnd() * 0.16);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }
});

/** Brännmärke på marken som en alfamask med ojämn kant. */
const scorchTexture = () => canvasTexture(128, (ctx, s) => {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * s * 0.12;
    const x = s / 2 + Math.cos(a) * d;
    const y = s / 2 + Math.sin(a) * d;
    const r = s * (0.22 + rnd() * 0.16);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.3)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }
});

/** Ring för tryckvågen. */
const ringTexture = () => canvasTexture(128, (ctx, s) => {
  const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
});

/**
 * Partikelsystem: alla partiklar av ett slag ritas med ett enda anrop (Points
 * med egen shader), så att stora strider med många explosioner inte blir tunga.
 * Varje partikel har position, fart, tyngdkraft, storlek som växer, färg som
 * skiftar och opacitet som tonar ut.
 */
function createParticles(texture, capacity, blending, { depthTest = true } = {}) {
  const positions = new Float32Array(capacity * 3);
  const colors = new Float32Array(capacity * 4);
  const sizes = new Float32Array(capacity);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('rgba', new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: texture }, scale: { value: 500 } },
    vertexShader: `
      attribute vec4 rgba;
      attribute float size;
      uniform float scale;
      varying vec4 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * scale / -mv.z;
        gl_Position = projectionMatrix * mv;
        vColor = rgba;
      }`,
    fragmentShader: `
      uniform sampler2D map;
      varying vec4 vColor;
      void main() {
        float a = texture2D(map, gl_PointCoord).a * vColor.a;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vColor.rgb, a);
      }`,
    transparent: true,
    depthWrite: false,
    depthTest,
    blending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = blending === THREE.AdditiveBlending ? 6 : 5;
  // Punktstorleken i pixlar beror på skärmens höjd och kamerans synfält.
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getDrawingBufferSize(size);
    material.uniforms.scale.value = (size.y * camera.projectionMatrix.elements[5]) / 2;
  };

  /** Aktiva partiklar; varje är ett vanligt objekt (få fält, återanvänds inte). */
  let list = [];
  const c0 = new THREE.Color();

  return {
    points,
    spawn(p) {
      if (list.length >= capacity) return;
      list.push({ age: -(p.delay ?? 0), vx: 0, vy: 0, vz: 0, gravity: 0, drag: 0, alpha: 1, ...p });
    },
    update(dt) {
      let n = 0;
      const next = [];
      for (const p of list) {
        p.age += dt;
        if (p.age >= p.life) continue;
        next.push(p);
        if (p.age < 0) continue; // fördröjd
        const t = p.age / p.life;
        p.vy += p.gravity * dt;
        const damp = Math.max(0, 1 - p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
        p.vz *= damp;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        positions[n * 3] = p.x;
        positions[n * 3 + 1] = p.y;
        positions[n * 3 + 2] = p.z;
        c0.copy(p.color);
        if (p.endColor) c0.lerp(p.endColor, Math.min(1, t * 1.4));
        // Tonar in snabbt och ut mot slutet.
        const fade = Math.min(1, p.age / 0.04) * (1 - t) ** (p.fadePower ?? 1);
        const a = p.alpha * fade;
        colors[n * 4] = c0.r;
        colors[n * 4 + 1] = c0.g;
        colors[n * 4 + 2] = c0.b;
        colors[n * 4 + 3] = a;
        sizes[n] = p.from + (p.to - p.from) * (1 - (1 - t) ** 2);
        n++;
      }
      list = next;
      geometry.setDrawRange(0, n);
      uploadFirst(geometry.attributes.position, n);
      uploadFirst(geometry.attributes.rgba, n);
      uploadFirst(geometry.attributes.size, n);
    },
  };
}

/**
 * Platta effekter på marken (brännmärken och tryckvågor), instansierade med en
 * egen enkel shader: texturens alfa är formen, och instansens färg är färgen
 * gånger styrkan (som tonar mot noll). Brännmärken blandas normalt (mörk färg
 * över marken), tryckvågor additivt (lyser).
 */
function createGroundMarks(texture, capacity, darken) {
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: texture } },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vColor = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: darken ? `
      uniform sampler2D map;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        // vColor.r = styrka (0–1); färgen är ett mörkt, varmt brunsvart.
        gl_FragColor = vec4(0.06, 0.05, 0.045, texture2D(map, vUv).a * vColor.r);
      }` : `
      uniform sampler2D map;
      varying vec2 vUv;
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor * texture2D(map, vUv).a, 1.0);
      }`,
    transparent: true,
    blending: darken ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, capacity);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = darken ? 2 : 4;
  let list = [];
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  return {
    mesh,
    spawn(mark) {
      if (list.length >= capacity) list.shift();
      list.push({ age: 0, ...mark });
    },
    update(dt) {
      list = list.filter((k) => (k.age += dt) < k.life);
      list.forEach((k, i) => {
        const t = k.age / k.life;
        const size = k.from + (k.to - k.from) * (1 - (1 - t) ** 2);
        m.makeScale(size, 1, size).setPosition(k.x, k.y, k.z);
        mesh.setMatrixAt(i, m);
        // Håller full styrka till `hold`, tonar sedan ut.
        const strength = Math.max(0, k.hold ? Math.min(1, (1 - t) / (1 - k.hold)) : 1 - t);
        mesh.setColorAt(i, c.copy(k.color).multiplyScalar(strength));
      });
      mesh.count = list.length;
      mesh.visible = mesh.count > 0;
      uploadFirst(mesh.instanceMatrix, mesh.count);
      uploadFirst(mesh.instanceColor, mesh.count);
    },
  };
}

const rand = (min, max) => min + Math.random() * (max - min);

/** Så länge ljuskupolen från commanderns explosion syns. */
const DOME_SECONDS = 0.9;

/** Skrotbitar som kastas ut, studsar en gång mot marken och krymper bort. */
function createDebris(capacity, ground) {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.22, 0.07, 0.15), new THREE.MeshLambertMaterial({ color: 0x3a3835 }), capacity,
  );
  mesh.count = 0;
  mesh.frustumCulled = false;
  let list = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  return {
    mesh,
    spawn(x, y, z, s, n) {
      for (let i = 0; i < n && list.length < capacity; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = rand(1.5, 5) * Math.sqrt(s);
        list.push({
          x, y, z, vx: Math.cos(a) * speed, vy: rand(3, 8) * Math.sqrt(s), vz: Math.sin(a) * speed,
          spin: rand(-9, 9), turn: rand(0, 6), size: rand(0.5, 1.3) * Math.sqrt(s), age: 0, life: rand(1.8, 3.2),
        });
      }
    },
    update(dt) {
      list = list.filter((d) => (d.age += dt) < d.life);
      list.forEach((d, i) => {
        d.vy -= 15 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        d.turn += d.spin * dt;
        const floor = ground(d.x, d.z) + 0.05;
        if (d.y < floor) {
          d.y = floor;
          d.vy = d.vy < -3 ? -d.vy * 0.3 : 0;
          d.vx *= 0.4;
          d.vz *= 0.4;
          d.spin *= 0.3;
        }
        const shrink = Math.min(1, (d.life - d.age) / 0.5);
        m.compose(pos.set(d.x, d.y, d.z), q.setFromEuler(euler.set(d.turn, d.turn * 0.7, 0)), scale.setScalar(d.size * shrink));
        mesh.setMatrixAt(i, m);
      });
      mesh.count = list.length;
      mesh.visible = mesh.count > 0;
      uploadFirst(mesh.instanceMatrix, mesh.count);
    },
  };
}

/**
 * Projektiler och effekter från simuleringens händelser:
 * - plasma och laser: se bolts.js;
 *   artillerigranater och missiler: se shells.js
 * - mynningsblixtar, gnistor vid träff
 * - explosioner i lager: blixt, eldklot som stiger och mörknar, gnistor som
 *   faller, en tryckvåg längs marken, rök som stiger, och ett brännmärke som
 *   bleknar. Byggnader ger större och längre explosioner.
 */
export function createCombatView(terrain, capacity = 2048) {
  const group = new THREE.Group();

  const bolts = createBolts(capacity);
  group.add(bolts.mesh);
  /** Skytt -> antal skott, så att enheter med två pipor växlar mellan dem. */
  const shots = new Map();
  /** Projektil -> punkten där den ritas starta (pipans mynning). */
  const starts = new WeakMap();
  let muzzleOf = () => null;
  let trailTimer = 0;

  // Glöden testas inte mot djupet: stora eldklot nära marken skulle annars
  // klippas av med en rak kant där de skär genom marken.
  const fire = createParticles(glowTexture(), 6000, THREE.AdditiveBlending, { depthTest: false });
  const smoke = createParticles(smokeTexture(), 3000, THREE.NormalBlending);
  /** Rökstrimmor efter granater och missiler. */
  const trail = createParticles(smokeTexture(), 5000, THREE.NormalBlending);
  const shells = createShells({ trail, fire });
  group.add(shells.group);
  const scorches = createGroundMarks(scorchTexture(), 200, true);
  const shockwaves = createGroundMarks(ringTexture(), 64, false);
  // Lågor och gnistor vid byggen döljs däremot av det som står framför.
  const flames = createParticles(glowTexture(), 1500, THREE.AdditiveBlending);
  /** Ljusskenet från explosioner på marken. */
  const groundGlow = createGroundMarks(glowTexture(), 64, false);
  const debris = createDebris(300, (x, z) => getHeight(terrain, x, z));
  group.add(scorches.mesh, groundGlow.mesh, shockwaves.mesh, debris.mesh, trail.points, smoke.points, flames.points, fire.points);

  /** Lysande kupol som växer när commandern (eller kärnan) förstörs. */
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0xffdca0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  dome.visible = false;
  dome.renderOrder = 6;
  group.add(dome);
  let domeAge = Infinity;

  /** Andel av partiklarna som ritas (grafiknivån). */
  let detail = 1;
  /** Avrundar ett partikelantal efter grafiknivån. */
  const amount = (n) => Math.max(1, Math.round(n * detail));
  /** Skakningens styrka just nu och var den kommer ifrån. */
  const shake = { strength: 0, x: 0, z: 0 };
  /** Vrak-id -> sekunder det har brunnit. */
  const burning = new Map();
  let firstUpdate = true;

  const ground = (x, z) => getHeight(terrain, x, z);
  const C = (hex) => new THREE.Color(hex);
  const FLASH = C(0xfff4d6);
  const FIRE_HOT = C(0xffd27a);
  const FIRE_COOL = C(0xa8240a);
  const SPARK = C(0xffe9a8);
  const SPARK_END = C(0xff5a00);
  const SMOKE = C(0x3b3631);
  const SMOKE_END = C(0x77716a);
  const DUST = C(0x6b5b48);
  const DUST_END = C(0x8a7c69);
  /** Brännmärkets täckning (bara röd kanal används: 0–1). */
  const SCORCH = new THREE.Color(0.85, 0, 0);
  const SHOCK = C(0xffb46a);
  const GROUND_LIGHT = C(0xff8a30);
  const MUZZLE_SMOKE = C(0xa39d94);
  const LAUNCH_SMOKE = C(0xc4c4c2);
  const DIRT = C(0x3d3226);
  const BUILD_SPARK = C(0xb8f6ff);
  const BUILD_SPARK_END = C(0x1c9fd0);
  const BLAST_LIGHT = C(0xffe2b0);

  /**
   * Explosion med storleken `s` (ungefär radien i rutor) vid (x, z).
   * `dusty`: artillerinedslag i marken (dammigt i stället för svart rök).
   */
  function explode(x, z, s, { dusty = false, long = false } = {}) {
    const y = ground(x, z);
    fire.spawn({ x, y: y + 0.4 * s, z, color: FLASH, from: 1.8 * s, to: 3.4 * s, life: 0.14, alpha: 1 });
    const fireballs = amount(6 + s * 4);
    for (let i = 0; i < fireballs; i++) {
      const a = Math.random() * Math.PI * 2;
      const out = rand(0.6, 2.2) * s;
      fire.spawn({
        x: x + Math.cos(a) * 0.25 * s, y: y + rand(0.2, 0.6) * s, z: z + Math.sin(a) * 0.25 * s,
        vx: Math.cos(a) * out, vy: rand(0.8, 2.4) * s, vz: Math.sin(a) * out, drag: 3,
        color: FIRE_HOT, endColor: FIRE_COOL, from: rand(0.7, 1.1) * s, to: rand(1.6, 2.6) * s,
        life: rand(0.35, 0.65) * (long ? 1.4 : 1), alpha: 0.9, delay: rand(0, 0.08), fadePower: 1.5,
      });
    }
    const sparks = amount(9 + s * 8);
    for (let i = 0; i < sparks; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = rand(3, 8) * Math.sqrt(s);
      fire.spawn({
        x, y: y + 0.4, z,
        vx: Math.cos(a) * speed, vy: rand(2.5, 7) * Math.sqrt(s), vz: Math.sin(a) * speed, gravity: -14, drag: 0.6,
        color: SPARK, endColor: SPARK_END, from: 0.22, to: 0.1, life: rand(0.45, 0.9), alpha: 1,
      });
    }
    const puffs = amount(5 + s * 4);
    for (let i = 0; i < puffs; i++) {
      const a = Math.random() * Math.PI * 2;
      const out = rand(0.2, 0.9) * s;
      smoke.spawn({
        x: x + Math.cos(a) * 0.3 * s, y: y + rand(0.6, 1.1) * s, z: z + Math.sin(a) * 0.3 * s,
        vx: Math.cos(a) * out, vy: rand(0.6, 1.3) * (dusty ? 0.6 : 1), vz: Math.sin(a) * out, drag: 1.2,
        color: dusty ? DUST : SMOKE, endColor: dusty ? DUST_END : SMOKE_END,
        from: rand(0.7, 1.0) * s, to: rand(1.8, 2.6) * s, life: rand(2, 3.4) * (long ? 1.6 : 1),
        alpha: dusty ? 0.45 : 0.65, delay: rand(0.05, 0.2), fadePower: 0.8,
      });
    }
    shockwaves.spawn({ x, y: y + 0.06, z, color: SHOCK, from: 0.4 * s, to: 4.2 * s, life: 0.35 });
    groundGlow.spawn({ x, y: y + 0.05, z, color: GROUND_LIGHT, from: 6 * s, to: 5 * s, life: dusty ? 0.25 : 0.55 });
    if (!dusty) debris.spawn(x, y + 0.4 * s, z, s, amount(3 + s * 5));
    scorches.spawn({ x, y: y + 0.03, z, color: SCORCH, from: 1.4 * s, to: 1.6 * s, life: long ? 14 : 8, hold: 0.6 });
  }

  /** Artilleriskott: en lång eldtunga i skottriktningen och ett moln framför mynningen. */
  function artilleryBlast(at, dx, dz, s) {
    // Eldröret pekar snett uppåt.
    const [ux, uy, uz] = [dx * 0.75, 0.66, dz * 0.75];
    fire.spawn({ ...at, color: FLASH, from: 1.1 * s, to: 1.9 * s, life: 0.09 });
    for (let i = 0; i < 5; i++) {
      const d = i * 0.24 * s;
      fire.spawn({
        x: at.x + ux * d, y: at.y + uy * d, z: at.z + uz * d, vx: ux * 3, vy: uy * 3, vz: uz * 3,
        color: FIRE_HOT, endColor: FIRE_COOL, from: (0.62 - i * 0.09) * s, to: (0.9 - i * 0.12) * s, life: 0.13 + i * 0.015,
      });
    }
    for (let i = 0; i < amount(9); i++) {
      const speed = rand(0.6, 3.2) * s;
      smoke.spawn({
        ...at, vx: ux * speed + rand(-0.4, 0.4), vy: uy * speed * 0.7 + 0.2, vz: uz * speed + rand(-0.4, 0.4), drag: 2.6,
        color: MUZZLE_SMOKE, endColor: SMOKE_END, from: 0.3 * s, to: rand(0.8, 1.3) * s, life: rand(0.8, 1.5), alpha: 0.42, delay: 0.03,
      });
    }
  }

  /** Missilstart: eld och rök slår ut bakåt och längs marken medan missilen lämnar rampen. */
  function missileLaunch(at, dx, dz, s) {
    fire.spawn({ ...at, color: FLASH, endColor: FIRE_HOT, from: 0.9 * s, to: 1.5 * s, life: 0.16 });
    for (let i = 0; i < amount(14); i++) {
      const out = rand(0.8, 3.4) * s;
      const side = rand(-1.1, 1.1) * s;
      smoke.spawn({
        x: at.x - dx * 0.3, y: at.y, z: at.z - dz * 0.3, vx: -dx * out + dz * side, vy: rand(-0.4, 0.5), vz: -dz * out - dx * side, drag: 2.2,
        color: LAUNCH_SMOKE, endColor: SMOKE_END, from: 0.35 * s, to: rand(1, 1.7) * s, life: rand(1.1, 2.1), alpha: 0.45, delay: rand(0, 0.12),
      });
    }
    for (let i = 0; i < 4; i++) {
      fire.spawn({
        ...at, vx: -dx * rand(1, 4), vz: -dz * rand(1, 4), color: FIRE_HOT, endColor: FIRE_COOL,
        from: 0.5 * s, to: 0.8 * s, life: rand(0.15, 0.28), alpha: 0.8,
      });
    }
  }

  /** Granatens nedslag: jord som kastas rakt upp och faller tillbaka, och damm längs marken. */
  function shellImpact(x, z, s) {
    const y = ground(x, z);
    explode(x, z, 0.55 * s, { dusty: true });
    for (let i = 0; i < amount(16); i++) {
      const a = Math.random() * Math.PI * 2;
      const out = rand(0.2, 1.5) * s;
      smoke.spawn({
        x, y: y + 0.15, z, vx: Math.cos(a) * out, vy: rand(3.5, 7.5) * Math.sqrt(s), vz: Math.sin(a) * out, gravity: -11,
        color: DIRT, endColor: DUST, from: 0.28 * s, to: rand(0.5, 0.9) * s, life: rand(0.7, 1.15), alpha: 0.85,
      });
    }
    for (let i = 0; i < amount(9); i++) {
      const a = Math.random() * Math.PI * 2;
      const out = rand(2.5, 4) * s;
      smoke.spawn({
        x, y: y + 0.2, z, vx: Math.cos(a) * out, vz: Math.sin(a) * out, drag: 3,
        color: DUST, endColor: DUST_END, from: 0.4 * s, to: rand(1, 1.5) * s, life: rand(0.9, 1.5), alpha: 0.35,
      });
    }
    debris.spawn(x, y + 0.3, z, 0.6 * s, amount(4));
  }

  /** Commanderns (och kärnans) undergång: ljussken, kupol, dubbla tryckvågor, rökpelare och en bränd krater. */
  function cataclysm(x, z, s) {
    const y = ground(x, z);
    explode(x, z, 2.2 * s, { long: true });
    fire.spawn({ x, y: y + 1.5, z, color: WHITE, endColor: BLAST_LIGHT, from: 9 * s, to: 15 * s, life: 0.45, alpha: 0.85 });
    groundGlow.spawn({ x, y: y + 0.08, z, color: BLAST_LIGHT, from: 30 * s, to: 22 * s, life: 1.6 });
    shockwaves.spawn({ x, y: y + 0.1, z, color: BLAST_LIGHT, from: 1, to: 26 * s, life: 0.8 });
    shockwaves.spawn({ x, y: y + 0.12, z, color: SHOCK, from: 1, to: 17 * s, life: 1.3 });
    debris.spawn(x, y + 1, z, 2.4 * s, amount(40));
    // En pelare som stiger och breder ut sig högst upp.
    for (let i = 0; i < amount(46); i++) {
      const t = Math.random();
      const a = Math.random() * Math.PI * 2;
      const spread = (t > 0.7 ? 2.4 : 0.7) * s;
      const delay = 0.15 + t * 0.7;
      smoke.spawn({
        x: x + Math.cos(a) * 0.4, y: y + 0.6 + t * 4.5 * s, z: z + Math.sin(a) * 0.4,
        vx: Math.cos(a) * spread, vy: rand(1, 2.2), vz: Math.sin(a) * spread, drag: 0.7,
        color: SMOKE, endColor: SMOKE_END, from: rand(1.2, 1.8) * s, to: rand(3, 4.6) * s, life: rand(4, 7), alpha: 0.6, delay, fadePower: 0.8,
      });
      fire.spawn({
        x: x + Math.cos(a) * 0.3, y: y + 0.6 + t * 4 * s, z: z + Math.sin(a) * 0.3,
        vx: Math.cos(a) * spread, vy: rand(1.2, 2.6), vz: Math.sin(a) * spread, drag: 1,
        color: FIRE_HOT, endColor: FIRE_COOL, from: rand(1, 1.6) * s, to: rand(2, 3) * s, life: rand(0.7, 1.3), alpha: 0.7, delay: delay * 0.8,
      });
    }
    // Damm som rullar ut längs marken bakom tryckvågen.
    for (let i = 0; i < amount(30); i++) {
      const a = Math.random() * Math.PI * 2;
      const out = rand(7, 11) * s;
      smoke.spawn({
        x: x + Math.cos(a), y: y + 0.4, z: z + Math.sin(a), vx: Math.cos(a) * out, vy: 0.3, vz: Math.sin(a) * out, drag: 1.8,
        color: DUST, endColor: DUST_END, from: 1, to: rand(2.4, 3.4) * s, life: rand(1.6, 2.8), alpha: 0.4, delay: 0.1,
      });
    }
    scorches.spawn({ x, y: y + 0.04, z, color: SCORCH, from: 8 * s, to: 9 * s, life: 90, hold: 0.8 });
    scorches.spawn({ x, y: y + 0.05, z, color: SCORCH, from: 5 * s, to: 5.5 * s, life: 90, hold: 0.8 });
    dome.position.set(x, y, z);
    dome.scale.setScalar(0.01);
    dome.userData.size = 8 * s;
    domeAge = 0;
    Object.assign(shake, { strength: 1, x, z });
  }

  /** Nya vrak brinner en stund: lågor först, sedan bara rök. */
  function burnWrecks(world, dt) {
    const seen = new Set();
    for (const e of world.entities) {
      if (e.kind !== 'wreck') continue;
      seen.add(e.id);
      // Vraken som låg på kartan från början har slocknat för länge sedan.
      if (!burning.has(e.id)) burning.set(e.id, firstUpdate ? Infinity : 0);
      const age = burning.get(e.id) + dt;
      burning.set(e.id, age);
      if (age > BURN_SECONDS || !isVisibleAt(world, e.x, e.z)) continue;
      const left = 1 - age / BURN_SECONDS;
      const r = e.radius ?? 0.6;
      const spot = () => [e.x + rand(-0.5, 0.5) * r, e.z + rand(-0.5, 0.5) * r];
      const y = ground(e.x, e.z) + 0.25;
      if (left > 0.35 && Math.random() < dt * 16 * detail) {
        const [x, z] = spot();
        flames.spawn({
          x, y, z, vy: rand(0.7, 1.4), color: FIRE_HOT, endColor: FIRE_COOL,
          from: rand(0.45, 0.75) * r * (0.6 + left), to: 0.1, life: rand(0.35, 0.7), alpha: 0.8,
        });
      }
      if (Math.random() < dt * 5 * detail) {
        const [x, z] = spot();
        smoke.spawn({
          x, y: y + 0.4, z, vx: 0.35, vy: rand(0.8, 1.3), vz: 0.1, color: SMOKE, endColor: SMOKE_END,
          from: 0.5 * r, to: rand(1.6, 2.4) * r, life: rand(2, 3.2), alpha: 0.2 + 0.3 * left, fadePower: 0.9,
        });
      }
    }
    for (const id of burning.keys()) if (!seen.has(id)) burning.delete(id);
    firstUpdate = false;
  }

  const ahead = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const end = new THREE.Vector3();

  /** Svagt sken på marken i skottets färg. */
  function boltLight(x, z, owner, strength, from, life) {
    groundGlow.spawn({ x, y: ground(x, z) + 0.05, z, color: boltColor(owner).clone().multiplyScalar(strength), from, to: from * 0.75, life });
  }

  /** Träff av plasma eller laser: ett sken och gnistor i skottets färg, större för tyngre vapen. */
  function boltImpact(x, y, z, owner, style) {
    const color = boltColor(owner);
    const s = style.width / 0.085; // stridsvagnens skott = 1
    fire.spawn({ x, y, z, color: WHITE, endColor: color, from: 0.3 + 0.25 * s, to: 0.5 + 0.5 * s, life: 0.09 + 0.03 * s });
    fire.spawn({ x, y, z, color, from: 0.5 + 0.4 * s, to: 0.7 + 0.9 * s, life: 0.16 + 0.07 * s, alpha: 0.7 });
    for (let i = 0; i < amount(3 + 4 * s); i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = rand(1.5, 4) * Math.sqrt(s);
      fire.spawn({
        x, y, z, vx: Math.cos(a) * speed, vy: rand(1, 3.5) * Math.sqrt(s), vz: Math.sin(a) * speed, gravity: -10, drag: 1,
        color: WHITE, endColor: color, from: 0.1 + 0.04 * s, to: 0.04, life: rand(0.18, 0.4),
      });
    }
    if (style.kind !== 'heavy') return;
    const g = ground(x, z);
    shockwaves.spawn({ x, y: g + 0.07, z, color, from: 0.3, to: 1.7 * s, life: 0.28 });
    boltLight(x, z, owner, 0.4, 2.2 * s, 0.3);
    for (let i = 0; i < amount(4); i++) {
      smoke.spawn({ x, y, z, vx: rand(-0.7, 0.7), vy: rand(0.4, 1), vz: rand(-0.7, 0.7), drag: 1.5, color: SMOKE_END, from: 0.4, to: rand(0.9, 1.4), life: rand(0.7, 1.2), alpha: 0.3 });
    }
  }

  return {
    group,
    shake,

    /** Andel av partiklarna som ritas, 0–1 (se quality.js). */
    setDetail(value) { detail = value; },

    /** Gnistor där byggstrålarna träffar, och en ljusring när en byggnad blir klar. */
    buildEffects(contacts, finished, dt) {
      for (const c of contacts) {
        if (Math.random() > dt * 22 * detail) continue;
        const a = Math.random() * Math.PI * 2;
        flames.spawn({
          ...c, vx: Math.cos(a) * rand(0.6, 2), vy: rand(0.8, 2.6), vz: Math.sin(a) * rand(0.6, 2), gravity: -8,
          color: BUILD_SPARK, endColor: BUILD_SPARK_END, from: 0.2, to: 0.06, life: rand(0.3, 0.6),
        });
      }
      for (const f of finished) {
        shockwaves.spawn({ x: f.x, y: f.y + 0.08, z: f.z, color: BUILD_SPARK_END, from: f.radius, to: f.radius * 4, life: 0.6 });
        for (let i = 0; i < amount(18); i++) {
          const a = Math.random() * Math.PI * 2;
          flames.spawn({
            x: f.x + Math.cos(a) * f.radius, y: f.y + Math.random() * f.top, z: f.z + Math.sin(a) * f.radius, vy: rand(1, 2.4),
            color: BUILD_SPARK, endColor: BUILD_SPARK_END, from: 0.22, to: 0.05, life: rand(0.5, 1),
          });
        }
      }
    },

    /** Skapar effekter för händelser från simuleringen. */
    handleEvents(events, findMuzzle = () => null) {
      muzzleOf = findMuzzle;
      for (const ev of events) {
        const color = OWNER_COLORS[ev.owner] ?? DEFAULT_COLOR;
        const y = ground(ev.x, ev.z);
        const style = shellStyle(ev.source, ev.ballistic);
        if (ev.type === 'fire' && style) {
          const d = Math.hypot(ev.tx - ev.x, ev.tz - ev.z) || 1;
          const dx = (ev.tx - ev.x) / d;
          const dz = (ev.tz - ev.z) / d;
          const missile = style.kind === 'missile';
          const muzzle = (!missile && muzzleOf(ev)) || { x: ev.x + dx * 0.4, y: y + ev.y, z: ev.z + dz * 0.4 };
          (missile ? missileLaunch : artilleryBlast)({ x: muzzle.x, y: muzzle.y, z: muzzle.z }, dx, dz, style.scale);
        } else if (ev.type === 'fire') {
          const shot = (shots.get(ev.sourceId) ?? -1) + 1;
          shots.set(ev.sourceId, shot);
          const bolt = ev.overcharge ? OVERCHARGE_BOLT : boltStyle(ev.source, ev.owner);
          const salvo = salvoOf(ev.source);
          for (let k = 0; k < salvo; k++) {
            const muzzle = muzzleOf(ev, shot, (k + 0.5) / salvo - 0.5);
            pos.set(ev.x, y + ev.y, ev.z);
            if (muzzle) pos.copy(muzzle);
            ahead.set(ev.tx - pos.x, 0, ev.tz - pos.z).normalize();
            bolts.flash(pos, ahead, boltColor(ev.owner), bolt);
            const glow = 0.35 + bolt.width * 4;
            fire.spawn({ x: pos.x, y: pos.y, z: pos.z, color: boltColor(ev.owner), from: glow, to: glow * 1.5, life: 0.09, alpha: 0.7 });
          }
          if (bolt.kind === 'heavy') {
            boltLight(pos.x, pos.z, ev.owner, 0.28, 3, 0.18);
            for (let i = 0; i < amount(3); i++) {
              const v = rand(0.4, 1.6);
              smoke.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: ahead.x * v, vy: 0.4, vz: ahead.z * v, drag: 2, color: SMOKE_END, from: 0.2, to: 0.65, life: rand(0.5, 0.9), alpha: 0.25 });
            }
          }
        } else if ((ev.type === 'hit' || ev.type === 'miss') && style) {
          if (style.kind === 'missile') explode(ev.x, ev.z, 0.75 * style.scale);
          else shellImpact(ev.x, ev.z, style.scale);
        } else if ((ev.type === 'hit' || ev.type === 'miss') && ev.overcharge) {
          explode(ev.x, ev.z, 1.2);
        } else if (ev.type === 'hit') {
          boltImpact(ev.x, y + Math.min(ev.y, 0.8), ev.z, ev.owner, boltStyle(ev.source, ev.owner));
        } else if (ev.type === 'shieldHit') {
          // Skölden tar skottet: en blå blixt i bubblan.
          fire.spawn({ x: ev.x, y: y + ev.y, z: ev.z, color: SHIELD_FLASH, from: 0.8, to: 1.8, life: 0.2 });
        } else if (ev.type === 'death') {
          if (ev.unit === 'acu' || ev.unit === 'core') {
            cataclysm(ev.x, ev.z, ev.unit === 'core' ? 1.4 : 1);
            continue;
          }
          const structure = ev.kind === 'structure';
          const s = Math.max(0.55, (ev.size ?? 0.6) * (structure ? 1 : 1.1));
          explode(ev.x, ev.z, s, { long: structure });
        }
      }
    },

    update(world, alpha, frameSeconds) {
      bolts.begin();
      shells.begin();
      trailTimer += frameSeconds;
      const emitTrail = trailTimer >= 0.04;
      if (emitTrail) trailTimer = 0;
      for (const p of world.projectiles) {
        const x = p.prevX + (p.x - p.prevX) * alpha;
        const z = p.prevZ + (p.z - p.prevZ) * alpha;
        if (!isVisibleAt(world, x, z)) continue; // i dimman
        // Absolut bana från simuleringen (rak eller båge), annars en fast höjd över marken.
        const y = p.y0 !== undefined ? projectileHeight(p, x, z) : ground(x, z) + p.y;
        const color = OWNER_COLORS[p.owner] ?? DEFAULT_COLOR;
        const shell = p.overcharge ? null : shellStyle(p.source, p.ballistic);
        if (shell) {
          const total = Math.hypot(p.tx - p.sx, p.tz - p.sz) || 1;
          const flown = Math.hypot(x - p.sx, z - p.sz);
          // Syns först när den har lämnat röret eller rampen.
          if (flown < 0.5 * shell.scale) continue;
          const [ux, uz] = [(p.tx - p.sx) / total, (p.tz - p.sz) / total];
          /** Punkten efter sträckan `s`; en salva sprids i sidled mitt på vägen och samlas vid målet. */
          const along = (s, out) => {
            const px = p.sx + ux * s;
            const pz = p.sz + uz * s;
            const t = Math.min(1, s / total);
            const side = (p.spread ?? 0) * (0.5 + Math.min(2, total * 0.12) * Math.sin(Math.PI * t)) * (1 - t * t);
            return out.set(px + uz * side, p.y0 !== undefined ? projectileHeight(p, px, pz) : y, pz - ux * side);
          };
          along(flown, pos);
          along(flown + 0.15, ahead).sub(pos).normalize();
          shells.add(p, shell, pos, ahead, color, detail);
          continue;
        }
        const style = p.overcharge ? OVERCHARGE_BOLT : boltStyle(p.source, p.owner);
        // Skottet ritas från pipans mynning till målet, inte från enhetens mitt.
        let start = starts.get(p);
        if (!start) {
          start = muzzleOf(p, shots.get(p.sourceId) ?? 0, p.spread ?? 0) ?? new THREE.Vector3(p.sx, p.y0 ?? y, p.sz);
          starts.set(p, start);
        }
        const total = Math.hypot(p.tx - p.sx, p.tz - p.sz) || 1;
        const t = Math.min(1, Math.hypot(x - p.sx, z - p.sz) / total);
        end.set(p.tx, p.y1 ?? y, p.tz);
        ahead.copy(end).sub(start);
        const flown = ahead.length() * t;
        if (flown < 0.05) continue;
        ahead.normalize();
        pos.copy(start).lerp(end, t);
        // Svansen når aldrig bakom mynningen.
        bolts.add(pos, ahead, boltColor(p.owner), flown < style.length ? { ...style, length: flown } : style);
        if (style.kind === 'heavy' && emitTrail) {
          const s = style.width / 0.17;
          fire.spawn({
            x: pos.x - ahead.x * 0.5, y: pos.y, z: pos.z - ahead.z * 0.5, vx: rand(-0.6, 0.6), vy: rand(-0.3, 0.6), vz: rand(-0.6, 0.6),
            color: WHITE, endColor: boltColor(p.owner), from: 0.16 * s, to: 0.05, life: rand(0.2, 0.4),
          });
          boltLight(pos.x, pos.z, p.owner, 0.22, 1.9 * s, 0.1);
        }
      }

      fire.update(frameSeconds);
      shells.end();
      bolts.end(frameSeconds);
      trail.update(frameSeconds);
      smoke.update(frameSeconds);
      scorches.update(frameSeconds);
      shockwaves.update(frameSeconds);
      groundGlow.update(frameSeconds);
      debris.update(frameSeconds);
      burnWrecks(world, frameSeconds);
      flames.update(frameSeconds);
      domeAge += frameSeconds;
      const t = domeAge / DOME_SECONDS;
      dome.visible = t < 1;
      if (dome.visible) {
        dome.scale.setScalar(Math.max(0.01, dome.userData.size * (1 - (1 - t) ** 3)));
        dome.material.opacity = 0.55 * (1 - t) ** 1.5;
      }
      shake.strength = Math.max(0, shake.strength - frameSeconds / 1.3);
    },
  };
}
