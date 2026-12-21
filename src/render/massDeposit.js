import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Radie där en Mass Extractors fot täcker marken; kristallerna innanför hålls låga. */
const FOOT_RADIUS = 0.85;

/**
 * En massfyndighet: en krans av sten runt en glödande malmpöl med kristaller.
 * Allt innanför FOOT_RADIUS är så lågt att en Mass Extractor ovanpå döljer det.
 */
export function createDepositParts() {
  const stones = [];
  const crystals = [];
  // Slumpen är fast, så att fyndigheterna ser likadana ut varje gång.
  let seed = 31;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const matrix = new THREE.Matrix4();
  const add = (list, geometry, x, y, z, rx, ry, rz) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    g.applyMatrix4(matrix.makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    list.push(g.translate(x, y, z));
  };

  const STONES = 11;
  for (let i = 0; i < STONES; i++) {
    const a = (i / STONES) * Math.PI * 2 + rand() * 0.25;
    const r = 1.05 + rand() * 0.18;
    const s = 0.17 + rand() * 0.13;
    add(stones, new THREE.DodecahedronGeometry(s, 0).scale(1.2, 0.75, 1), Math.cos(a) * r, 0.04, Math.sin(a) * r, rand(), rand() * 6, rand());
  }
  // Den mörka gropen med en glödande pöl i mitten.
  add(stones, new THREE.CylinderGeometry(0.95, 1.1, 0.1, 14), 0, 0.03, 0, 0, 0, 0);
  add(crystals, new THREE.CylinderGeometry(0.5, 0.55, 0.05, 9), 0, 0.085, 0, 0, 0.3, 0);
  for (let i = 0; i < 5; i++) {
    // Glödande ådror ut från pölen.
    const a = (i / 5) * Math.PI * 2 + 0.4;
    add(crystals, new THREE.BoxGeometry(0.42, 0.04, 0.07), Math.cos(a) * 0.68, 0.08, Math.sin(a) * 0.68, 0, -a + 0.2, 0);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand();
    const r = 0.2 + rand() * (FOOT_RADIUS - 0.45);
    add(crystals, new THREE.ConeGeometry(0.075, 0.2, 5), Math.cos(a) * r, 0.14, Math.sin(a) * r, Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
  }
  for (let i = 0; i < 4; i++) {
    // Högre kristaller utanför foten.
    const a = (i / 4) * Math.PI * 2 + 0.2 + rand() * 0.5;
    const h = 0.4 + rand() * 0.25;
    add(crystals, new THREE.ConeGeometry(0.09, h, 5), Math.cos(a) * 1.12, h * 0.4, Math.sin(a) * 1.12, Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4);
  }

  return [
    { geometry: mergeGeometries(stones), material: new THREE.MeshStandardMaterial({ color: 0x5c564c, roughness: 0.95, flatShading: true }) },
    {
      geometry: mergeGeometries(crystals),
      material: new THREE.MeshStandardMaterial({ color: 0x4d7c0f, emissive: 0x7bd10f, emissiveIntensity: 0.65, roughness: 0.3, flatShading: true }),
    },
  ];
}
