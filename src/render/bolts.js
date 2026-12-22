import * as THREE from 'three';
import { uploadFirst } from './uploadRange.js';

/**
 * Direktskjutande skott: plasma, kulspruteeld och laser. Varje skott är en
 * ljusstrimma som alltid vänder bredsidan mot kameran och tonar mjukt utåt,
 * så att den aldrig får hårda kanter. Alla skott ritas i ett enda anrop.
 */

/** Ren, mättad färg per ägare. Kärnan är alltid nästan vit. */
export const BOLT_COLORS = {
  1: new THREE.Color(0x3aa0ff), // UEF: blå plasma
  2: new THREE.Color(0xff3020), // Cybran: röd laser
};
const NEUTRAL = new THREE.Color(0xffffff);

/**
 * Vapen (skyttens typ) -> längd, bredd och slag.
 * - plasma: ljust huvud med en svans som smalnar av
 * - laser: jämn stråle, spetsig i båda ändar
 * - heavy: plasma med energi som virvlar runt skottet (commandern)
 */
export const BOLT_STYLES = {
  acu: { kind: 'heavy', length: 2.6, width: 0.17 },
  mechMarine: { kind: 'plasma', length: 0.8, width: 0.045 },
  mongoose: { kind: 'plasma', length: 1.15, width: 0.045 },
  snoop: { kind: 'plasma', length: 0.6, width: 0.035 },
  striker: { kind: 'plasma', length: 1.3, width: 0.085 },
  pillar: { kind: 'plasma', length: 1.4, width: 0.09 },
  riptide: { kind: 'plasma', length: 1.2, width: 0.055 },
  archer: { kind: 'plasma', length: 1.1, width: 0.045 },
  skyBoxer: { kind: 'plasma', length: 0.8, width: 0.075 },
  pointDefense: { kind: 'plasma', length: 1.5, width: 0.08 },
  pointDefenseT2: { kind: 'plasma', length: 1.7, width: 0.11 },
  mantis: { kind: 'laser', length: 1, width: 0.04 },
  mole: { kind: 'laser', length: 0.65, width: 0.032 },
  rhino: { kind: 'laser', length: 2.4, width: 0.06 },
  wagner: { kind: 'heavy', length: 1.5, width: 0.12 },
};
export const OVERCHARGE_BOLT = { kind: 'heavy', length: 3.6, width: 0.36 };

export const boltStyle = (source, owner) => BOLT_STYLES[source] ?? { kind: owner === 2 ? 'laser' : 'plasma', length: 1.1, width: 0.07 };
export const boltColor = (owner) => BOLT_COLORS[owner] ?? NEUTRAL;

const KIND = { plasma: 0, laser: 1, heavy: 2 };
/** Glödens räckvidd utanför kärnan, i kärnbredder. */
const GLOW = 4;

const vertexShader = `
  attribute vec3 head;
  attribute vec3 dir;
  attribute vec3 tint;
  attribute vec4 shape; // längd, bredd, slag, styrka
  varying vec2 vAt;
  varying vec3 vTint;
  varying vec4 vShape;
  void main() {
    vec3 toCamera = cameraPosition - head;
    // Aldrig smalare än ungefär en pixel, så att skotten syns även utzoomat.
    float width = max(shape.y, length(toCamera) * 0.0016);
    float reach = width * ${GLOW}.0;
    vec3 side = cross(dir, toCamera);
    side = length(side) > 1e-4 ? normalize(side) : vec3(1.0, 0.0, 0.0);
    // position.x: -0,5..0,5 tvärs över. position.y: 0 = svans, 1 = framför huvudet.
    float along = mix(-shape.x - reach, reach, position.y);
    float across = position.x * 2.0 * reach;
    vAt = vec2(along, across);
    vTint = tint;
    vShape = vec4(shape.x, width, shape.z, shape.w);
    gl_Position = projectionMatrix * viewMatrix * vec4(head + dir * along + side * across, 1.0);
  }`;

const fragmentShader = `
  uniform float time;
  varying vec2 vAt;
  varying vec3 vTint;
  varying vec4 vShape;
  void main() {
    float len = max(vShape.x, 0.001);
    // Läget längs skottet: 0 vid huvudet, 1 längst bak.
    float t = clamp(-vAt.x / len, 0.0, 1.0);
    bool laser = vShape.z > 0.5 && vShape.z < 1.5;
    float taper = laser ? sqrt(max(0.0, 1.0 - pow(abs(t * 2.0 - 1.0), 3.0))) : pow(1.0 - t, 0.75);
    float fade = laser ? 1.0 : 1.0 - t * 0.8;
    // Avståndet till skottets mittlinje, i kärnbredder.
    float beyond = max(max(vAt.x, -vAt.x - len), 0.0);
    float d = length(vec2(beyond, vAt.y)) / (vShape.y * max(taper, 0.12));
    float core = exp(-d * d * 1.6);
    float glow = exp(-d * 1.15) * 0.75;
    if (vShape.z > 1.5) {
      // Två strängar energi som slingrar sig runt skottet.
      float wave = sin(vAt.x * 9.0 - time * 26.0) * vShape.y * 1.7 * smoothstep(0.0, 0.25, t);
      float strand = min(abs(vAt.y - wave), abs(vAt.y + wave)) / (vShape.y * 0.32);
      glow += exp(-strand * strand) * (1.0 - t) * step(beyond, 0.0) * 0.8;
    }
    // Tonar till noll vid rutans kant.
    float edge = 1.0 - smoothstep(0.7, 1.0, max(abs(vAt.y), beyond) / (vShape.y * ${GLOW}.0));
    float a = (core + glow) * fade * edge * vShape.w;
    vec3 color = vTint * (glow + core * 0.6) + vec3(core * core * 0.95);
    // Förmultiplicerad: lyser, men täcker marken lite så att färgen håller sig ren.
    gl_FragColor = vec4(color * fade * edge * vShape.w, min(1.0, a * 0.55));
  }`;

export function createBolts(capacity = 2048) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const attribute = (name, size) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const head = attribute('head', 3);
  const dir = attribute('dir', 3);
  const tint = attribute('tint', 3);
  const shape = attribute('shape', 4);
  geometry.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;

  let count = 0;
  /** Mynningsflammor: korta strimmor framåt från pipan. */
  let flashes = [];

  function add(at, direction, color, { kind, length, width }, strength = 1) {
    if (count >= capacity) return;
    head.setXYZ(count, at.x, at.y, at.z);
    dir.setXYZ(count, direction.x, direction.y, direction.z);
    tint.setXYZ(count, color.r, color.g, color.b);
    shape.setXYZW(count, length, width, KIND[kind], strength);
    count++;
  }

  return {
    mesh,
    get count() { return count; },
    begin() { count = 0; },
    add,

    /** En flamma ur pipan i riktningen `direction`. */
    flash(at, direction, color, style) {
      // Bred vid mynningen och spetsig framåt: ett skott som pekar baklänges.
      flashes.push({ at: at.clone(), back: direction.clone().negate(), color, age: 0, life: style.kind === 'heavy' ? 0.12 : 0.07, length: 0.35 + style.width * 6, width: style.width * 1.5 });
    },

    end(dt) {
      material.uniforms.time.value = (material.uniforms.time.value + dt) % 1000;
      flashes = flashes.filter((f) => f.age < f.life);
      for (const f of flashes) {
        const left = 1 - f.age / f.life;
        add(f.at, f.back, f.color, { kind: 'plasma', length: f.length * (0.6 + 0.4 * left), width: f.width * left }, 0.4 + 0.6 * left);
        f.age += dt;
      }
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      for (const a of [head, dir, tint, shape]) uploadFirst(a, count);
    },
  };
}
