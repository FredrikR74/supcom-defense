import * as THREE from 'three';
import { createModel } from './models.js';
import { COMBINED } from './modelParts.js';

/** Bygganimationens färg (byggstrålarnas cyan). */
export const BUILD_GLOW = new THREE.Color(0x67e8f9);

const netMaterial = new THREE.LineBasicMaterial({
  color: BUILD_GLOW, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
});
const scanGeometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const scanMaterial = new THREE.MeshBasicMaterial({
  color: BUILD_GLOW, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});
/** Byggnadstyp -> nätets linjer (modellens skarpa kanter), delas av alla byggen av typen. */
const nets = new Map();

function netGeometries(type) {
  if (!nets.has(type)) {
    const model = createModel(type);
    model.updateMatrixWorld(true);
    const list = [];
    model.traverse((o) => { if (o.isMesh) list.push(new THREE.EdgesGeometry(o.geometry, 35).applyMatrix4(o.matrixWorld)); });
    nets.set(type, list);
  }
  return nets.get(type);
}

/**
 * Bygganimationen för en byggnad: ett glödande nät i full storlek, där
 * modellen blir synlig nerifrån och upp till en lysande skanningslinje.
 * `mesh` är byggnadens modell, `top` dess höjd och `radius` halva sidan.
 */
export function createBuildReveal(type, mesh, top, radius) {
  const net = new THREE.Group();
  for (const geometry of netGeometries(type)) net.add(new THREE.LineSegments(geometry, netMaterial));
  const scan = new THREE.Mesh(scanGeometry, scanMaterial);
  scan.scale.set(radius, 1, radius);
  scan.renderOrder = 5;
  net.add(scan);

  // Eget material per bygge, eftersom gränsens höjd skiljer sig. Shadern är samma.
  const revealY = { value: 0 };
  const originals = new Map();
  const materials = new Map();
  mesh.traverse((o) => {
    if (!o.isMesh) return;
    originals.set(o, o.material);
    if (o.material !== COMBINED.uef && o.material !== COMBINED.cybran) return;
    if (!materials.has(o.material)) materials.set(o.material, revealMaterial(o.material, revealY));
    o.material = materials.get(o.material);
  });

  return {
    net,
    /** Gränsens höjd över marken just nu. */
    height: 0,
    update(progress) {
      this.height = top * (0.03 + 0.97 * progress);
      net.position.copy(mesh.position);
      scan.position.y = this.height;
      revealY.value = mesh.position.y + this.height;
      for (const o of originals.keys()) o.castShadow = progress > 0.5;
    },
    /** Återställer modellens vanliga material när bygget är klart eller borta. */
    dispose() {
      for (const [o, material] of originals) {
        o.material = material;
        o.castShadow = true;
      }
      for (const material of materials.values()) material.dispose();
    },
  };
}

function revealMaterial(source, revealY) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, map: source.map, bumpMap: source.bumpMap, bumpScale: source.bumpScale,
    envMap: source.envMap, envMapIntensity: source.envMapIntensity, side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    source.onBeforeCompile(shader);
    shader.uniforms.revealY = revealY;
    shader.uniforms.revealGlow = { value: BUILD_GLOW };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWorldY;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldY = (modelMatrix * vec4(transformed, 1.0)).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWorldY;\nuniform float revealY;\nuniform vec3 revealGlow;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vWorldY > revealY) discard;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        totalEmissiveRadiance += revealGlow * 1.6 * smoothstep(0.22, 0.0, revealY - vWorldY);`);
  };
  material.customProgramCacheKey = () => 'combined|reveal';
  return material;
}
