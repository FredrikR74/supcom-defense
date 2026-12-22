import * as THREE from 'three';
import { getDef } from '../sim/entities.js';
import { createModel } from './models.js';

/**
 * Var pipornas mynningar sitter, per typ. Punkterna är i tornets koordinater för
 * modeller med torn ('turret'), annars i modellens (före skalning). En enhet med
 * flera pipor växlar mellan dem, eller skjuter med alla samtidigt om vapnet är en salva.
 */
export const MUZZLES = {
  striker: [[0, 0.11, 1.25]],
  snoop: [[0.05, 0.08, 0.42]],
  mechMarine: [[-0.21, 0.1, 0.38], [0.21, 0.1, 0.38]],
  mongoose: [[0.28, 0.12, 0.57]],
  archer: [[-0.12, 0.68, 0.44], [0.12, 0.68, 0.44]],
  pillar: [[-0.09, 0.13, 1.3], [0.09, 0.13, 1.3]],
  riptide: [[0, 0.1, 0.94]],
  skyBoxer: [[-0.14, 0.86, 0.5], [0.14, 0.86, 0.5]],
  pointDefense: [[-0.095, 0.12, 0.86], [0.095, 0.12, 0.86]],
  pointDefenseT2: [[-0.22, 0.17, 1.34], [0, 0.27, 1.34], [0.22, 0.17, 1.34]],
  mantis: [[-0.36, 0.53, 0.81], [0.36, 0.53, 0.81]],
  mole: [[0, 0.47, 0.33]],
  rhino: [[0, 0.11, 1.09]],
  wagner: [[0.24, 0.72, 0.94]],
};

/** Antal projektiler per skott för en typ. */
export const salvoOf = (type) => getDef(type)?.weapon?.projectiles ?? 1;

/** Vilken pipa: efter läget i salvan (`spread`, -0,5 till 0,5), annars växelvis. */
export function barrelIndex(barrels, salvo, shot, spread) {
  if (salvo > 1) return Math.max(0, Math.min(barrels - 1, Math.round((spread + 0.5) * barrels - 0.5)));
  return shot % barrels;
}

/** Typ -> mynningarna i modellens koordinater, med skala och torn i viloläge. */
const resting = new Map();
export function restingMuzzles(type) {
  if (!resting.has(type)) {
    const model = createModel(type);
    model.updateMatrixWorld(true);
    const part = model.getObjectByName('turret') ?? model;
    resting.set(type, MUZZLES[type].map((p) => part.localToWorld(new THREE.Vector3(...p))));
  }
  return resting.get(type);
}
