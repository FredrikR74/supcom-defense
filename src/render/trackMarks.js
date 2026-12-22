import * as THREE from 'three';

/**
 * Bandspår efter stridsvagnar och andra bandfordon. Varje avtryck är en platta
 * som följer marken och tonar bort i shadern, så att bara nya avtryck behöver
 * skickas till grafikkortet. Allt ritas i ett anrop.
 */

/** Bandens läge (från mitten) och bredd i modellen, per enhetstyp. */
const TRACKS = {
  striker: { x: 0.37, w: 0.24 },
  pillar: { x: 0.45, w: 0.28 },
  archer: { x: 0.32, w: 0.18 },
  engineer: { x: 0.3, w: 0.16 },
  skyBoxer: { x: 0.36, w: 0.2 },
  rhino: { x: 0.46, w: 0.26 },
};

const CAPACITY = 2400;
/** Avstånd mellan avtrycken och hur länge de syns (sekunder). */
const STEP = 0.7;
const LIFE = 45;

/** Två rader larvfötter: v går längs färdriktningen, u tvärs över ett band. */
function treadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(3, 0, 26, 64);
  ctx.fillStyle = 'rgba(0,0,0,0.95)';
  for (let y = 0; y < 64; y += 16) ctx.fillRect(2, y + 3, 28, 8);
  return new THREE.CanvasTexture(canvas);
}

/** `groundY(x, z)` är markhöjden och `scale` hur stora enheterna ritas. */
export function createTrackMarks(groundY, scale) {
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const born = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY).fill(-1e6), 1);
  geometry.setAttribute('born', born);
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: treadTexture() }, time: { value: 0 } },
    vertexShader: `
      attribute float born;
      uniform float time;
      varying vec2 vUv;
      varying float vStrength;
      void main() {
        vUv = uv;
        vStrength = clamp((1.0 - (time - born) / ${LIFE.toFixed(1)}) * 2.0, 0.0, 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D map;
      varying vec2 vUv;
      varying float vStrength;
      void main() {
        gl_FragColor = vec4(0.07, 0.055, 0.035, texture2D(map, vUv).a * vStrength * 0.42);
      }`,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  let time = 0;
  let next = 0;
  let enabled = true;
  let newest = -Infinity;
  /** Entitets-id -> var senaste avtrycket gjordes. */
  const last = new Map();
  const m = new THREE.Matrix4();
  const along = new THREE.Vector3();
  const across = new THREE.Vector3();
  const up = new THREE.Vector3();

  /** Ett avtryck med mitten i (x, z), lutat som marken. */
  function stamp(x, z, sin, cos, width) {
    const half = STEP / 2;
    const side = width / 2;
    along.set(sin * STEP, groundY(x + sin * half, z + cos * half) - groundY(x - sin * half, z - cos * half), cos * STEP);
    across.set(cos * width, groundY(x + cos * side, z - sin * side) - groundY(x - cos * side, z + sin * side), -sin * width);
    up.crossVectors(along, across).normalize();
    m.makeBasis(across, up, along).setPosition(x, groundY(x, z) + 0.03, z);
    mesh.setMatrixAt(next, m);
    born.setX(next, time);
    mesh.instanceMatrix.addUpdateRange(next * 16, 16);
    born.addUpdateRange(next, 1);
    mesh.instanceMatrix.needsUpdate = true;
    born.needsUpdate = true;
    mesh.count = Math.max(mesh.count, next + 1);
    next = (next + 1) % CAPACITY;
    newest = time;
  }

  return {
    mesh,
    setEnabled(value) { enabled = value; },

    /** Lämnar spår efter `entity`, som ritas i (x, z) i den här bildrutan. */
    follow(entity, x, z) {
      const track = TRACKS[entity.type];
      if (!track || !enabled) return;
      const p = last.get(entity.id);
      if (!p) {
        last.set(entity.id, { x, z, seen: time });
        return;
      }
      p.seen = time;
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < STEP) return;
      // Efter ett långt hopp (t.ex. ut ur dimman) börjar spåret om härifrån.
      if (d < STEP * 4) {
        const sin = dx / d;
        const cos = dz / d;
        for (let k = 1; k * STEP <= d; k++) {
          const cx = p.x + sin * STEP * (k - 0.5);
          const cz = p.z + cos * STEP * (k - 0.5);
          for (const side of [-1, 1]) {
            const o = side * track.x * scale;
            stamp(cx + cos * o, cz - sin * o, sin, cos, track.w * scale);
          }
        }
        const used = Math.floor(d / STEP) * STEP;
        p.x += sin * used;
        p.z += cos * used;
      } else {
        p.x = x;
        p.z = z;
      }
    },

    update(dt) {
      time += dt;
      material.uniforms.time.value = time;
      mesh.visible = enabled && time - newest < LIFE;
      for (const [id, p] of last) if (time - p.seen > 1) last.delete(id);
    },
  };
}
