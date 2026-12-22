import * as THREE from 'three';

/** Riktning mot solen: från sydväst, så att sidorna mot kameran är belysta. */
const SUN_DIRECTION = new THREE.Vector3(-70, 88, 52).normalize();
const SUN_DISTANCE = 220;

/**
 * Solen, himmelsljuset och skuggorna, samma i spelet och i modellvisaren.
 * Skuggkartan täcker bara området runt kameran (se `follow`), så att skuggorna
 * är skarpa inzoomat oavsett hur stor kartan är.
 */
export function createLighting(scene, renderer) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x4a4030, 1.25));
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.5);
  sun.castShadow = true;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = SUN_DISTANCE * 2;
  scene.add(sun, sun.target);

  // Skuggkamerans axlar, för att flytta den i hela texlar (annars flimrar kanterna).
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIRECTION).normalize();
  const up = new THREE.Vector3().crossVectors(SUN_DIRECTION, right);
  const center = new THREE.Vector3();
  let extent = 0;
  let mapSize = 2048;
  sun.shadow.mapSize.set(mapSize, mapSize);

  return {
    sun,
    /** Skuggkartans sida i pixlar. */
    setShadowSize(size) {
      if (size === mapSize) return;
      mapSize = size;
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    },
    /** Lägger skuggorna runt `target` med halva bredden `half` (världsenheter). */
    follow(target, half) {
      // Storleken ändras i steg, så att skuggorna inte kryper medan man zoomar.
      const size = 2 ** (Math.ceil(Math.log2(half) * 2) / 2);
      if (size !== extent) {
        extent = size;
        Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size });
        sun.shadow.camera.updateProjectionMatrix();
      }
      const texel = (2 * size) / mapSize;
      const snap = (axis) => Math.round(target.dot(axis) / texel) * texel;
      center.copy(right).multiplyScalar(snap(right))
        .addScaledVector(up, snap(up))
        .addScaledVector(SUN_DIRECTION, target.dot(SUN_DIRECTION));
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
    },
  };
}
