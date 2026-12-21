import * as THREE from 'three';
import { getHeight } from '../sim/terrain.js';
import { createIcon } from './icons.js';
import { createModel } from './models.js';
import { createDepositParts } from './massDeposit.js';

/**
 * Markörer för kartans statiska objekt (spawnpunkter, massfyndigheter):
 * 3D-mesh när man är inzoomad, strategisk ikon när man är utzoomad.
 */
export function createMapMarkers(map, terrain) {
  const meshes = new THREE.Group();
  const icons = new THREE.Group();

  function place(obj, x, z, yOffset = 0) {
    obj.position.set(x, getHeight(terrain, x, z) + yOffset, z);
  }

  // Fiendens spawnpunkter: en Cybran Quantum Gateway, vänd mot kartans mitt.
  for (const s of map.spawns) {
    const m = createModel('cybranGateway');
    place(m, s.x, s.z);
    m.rotation.y = Math.atan2(map.core.x - s.x, map.core.z - s.z);
    meshes.add(m);
    const icon = createIcon('spawn');
    place(icon, s.x, s.z, 1);
    icons.add(icon);
  }

  // Massfyndigheter: en instansierad mesh per del, vriden olika på varje plats.
  const matrix = new THREE.Matrix4();
  const materials = [];
  for (const { geometry, material } of createDepositParts()) {
    const mesh = new THREE.InstancedMesh(geometry, material, map.massDeposits.length);
    map.massDeposits.forEach((d, i) => {
      matrix.makeRotationY(i * 2.4).setPosition(d.x, getHeight(terrain, d.x, d.z), d.z);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    materials.push(material);
    meshes.add(mesh);
  }
  for (const d of map.massDeposits) {
    const icon = createIcon('mass');
    place(icon, d.x, d.z, 0.5);
    icons.add(icon);
  }

  icons.visible = false;

  return {
    meshes,
    icons,
    /** Material som ska mörkna i krigsdimman. */
    materials,
    setStrategic(strategic) {
      meshes.visible = !strategic;
      icons.visible = strategic;
    },
  };
}
