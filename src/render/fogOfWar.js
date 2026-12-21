import * as THREE from 'three';

/**
 * Krigsdimman som i FA ("Explored"): terrängen syns hela tiden, men det som
 * ligger utanför egen sikt är mörkare, gråare och kallare. Sikten per ruta
 * (se sim/intel.js) blir en suddad textur som läses direkt i markens, naturens
 * och fyndigheternas material (se `apply`), så att även träd och stenar mörknar.
 */
export function createFogOfWar(size) {
  const data = new Uint8Array(size * size);
  const temp = new Float32Array(size * size);
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const uniforms = { visionMap: { value: texture }, visionScale: { value: 1 / size } };
  let lastTick = -1;

  /** Suddar sikten (box 5×5, en riktning i taget) så att kanten inte blir trappig. */
  function blur(vision) {
    const R = 2;
    const clamp = (v) => Math.max(0, Math.min(size - 1, v));
    for (let z = 0; z < size; z++) {
      const row = z * size;
      let sum = 0;
      for (let k = -R; k <= R; k++) sum += vision[row + clamp(k)] ? 1 : 0;
      for (let x = 0; x < size; x++) {
        temp[row + x] = sum;
        sum += (vision[row + clamp(x + R + 1)] ? 1 : 0) - (vision[row + clamp(x - R)] ? 1 : 0);
      }
    }
    const scale = 255 / (2 * R + 1) ** 2;
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let k = -R; k <= R; k++) sum += temp[clamp(k) * size + x];
      for (let z = 0; z < size; z++) {
        data[z * size + x] = Math.round(sum * scale);
        sum += temp[clamp(z + R + 1) * size + x] - temp[clamp(z - R) * size + x];
      }
    }
  }

  return {
    /** Låter materialet mörkna i dimman. Tar hand om ett eventuellt tidigare shadertillägg. */
    apply(material) {
      const previous = material.onBeforeCompile;
      material.onBeforeCompile = (shader, renderer) => {
        previous.call(material, shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
            varying vec2 vVisionPos;`)
          .replace('#include <project_vertex>', `#include <project_vertex>
            vec4 visionWorld = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              visionWorld = instanceMatrix * visionWorld;
            #endif
            vVisionPos = (modelMatrix * visionWorld).xz;`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            varying vec2 vVisionPos;
            uniform sampler2D visionMap;
            uniform float visionScale;`)
          .replace('#include <opaque_fragment>', `
            float seen = smoothstep(0.1, 0.9, texture2D(visionMap, vVisionPos * visionScale).r);
            float fogLuma = dot(outgoingLight, vec3(0.3, 0.6, 0.1));
            vec3 fogged = mix(vec3(fogLuma) * vec3(0.86, 0.96, 1.12), outgoingLight, 0.6) * 0.6;
            outgoingLight = mix(fogged, outgoingLight, seen);
            #include <opaque_fragment>`);
      };
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => `${key}|vision`;
      material.needsUpdate = true;
    },
    /** Räknar om dimman när simuleringen gått ett tick. */
    update(world) {
      if (!world.intel || world.tick === lastTick) return;
      lastTick = world.tick;
      blur(world.intel.vision);
      texture.needsUpdate = true;
    },
  };
}
