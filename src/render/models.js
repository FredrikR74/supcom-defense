import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MATERIALS, COMBINED, prism, chamferBox, mergeByMaterial, namedGroup, box, cylinder, taper, rotated, strut, disc, dish, track, roadWheel, gunBarrel, scaleParts } from './modelParts.js';
import units from '../data/units.js';
import { marshal } from './marshal.js';
import { buildings } from './buildings.js';
import { createPanelTextures } from './surfaceDetail.js';


/**
 * Cybran-insektsben i tre led: från höften rakt ut, upp till knät, ut och ner
 * till vristen och en spetsig fot i marken. Varje knä har ett rött ljus.
 * Varje ben är en egen grupp ('leg0'...) med leden i höften, så att det kan
 * svängas när enheten går (se poseLeg).
 */
function insectLegs(hips, { hipY, reach, kneeY, t }) {
  const { cybranDark, cybran, enemyPanel, enemyGlow } = MATERIALS;
  return hips.map(([x, z], i) => {
    const side = Math.sign(x);
    const spread = Math.sign(z) * 0.35;
    // Punkter relativt höften.
    const out = (d, y) => [side * d * reach, y - hipY, spread * d * reach];
    const coxa = out(0.25, hipY + 0.02);
    const knee = out(0.55, kneeY);
    const ankle = out(0.95, kneeY * 0.45);
    const foot = out(1.05, 0);
    const along = (a, b, k) => a.map((v, n) => v + (b[n] - v) * k);
    const shell = (a, b, k) => along(a, b, k).map((v, n) => (n === 1 ? v + t * 0.45 : v));
    const leg = namedGroup(`leg${i}`, [
      strut([0, 0, 0], coxa, t * 1.3, cybranDark),
      strut(coxa, knee, t * 1.15, cybran),
      strut(shell(coxa, knee, 0.15), shell(coxa, knee, 0.8), t * 1.05, enemyPanel), // lårplåt
      strut(knee, along(knee, ankle, 0.55), t * 1.25, cybranDark), // underbenets kåpa
      strut(knee, ankle, t * 0.85, cybran),
      strut(ankle, foot, t * 0.5, cybranDark),
      chamferBox(t * 1.6, t * 1.6, t * 1.6, cybranDark, ...knee, t * 0.4),
      chamferBox(t * 1.1, t * 1.1, t * 1.1, cybranDark, ...ankle, t * 0.3),
      chamferBox(t * 0.5, t * 0.5, t * 0.5, enemyGlow, knee[0], knee[1] + t * 0.8, knee[2], t * 0.1),
    ], x, hipY, z);
    leg.userData.side = side;
    // Diagonala par går i takt (vänster fram + höger bak), som en insekt.
    leg.userData.phaseOffset = (i === 0 || i === 3) ? 0 : Math.PI;
    return leg;
  });
}

/**
 * Gångpose för ett insektsben: svänger fram och bak kring höften och lyfter
 * foten när benet förs framåt. `amp` 0 = stilla, 1 = full gång.
 */
export function poseLeg(leg, phase, amp) {
  const p = phase + leg.userData.phaseOffset;
  leg.rotation.y = Math.sin(p) * 0.4 * amp;
  leg.rotation.z = leg.userData.side * Math.max(0, Math.cos(p)) * 0.3 * amp;
}

/**
 * Gångpose för en tvåbent modell. `parts` är modellens namngivna delar. Enkla
 * ben ('legL', 'legR') svänger bara i höften. Commandern har också underben
 * ('shinL') och fötter ('footL'), som följer lederna: knät böjs när foten lyfts,
 * foten hålls plan och kroppen sjunker lite när benen är isär.
 */
export function poseBiped(parts, phase, amp, recoil = 0) {
  const reach = (part) => (part.userData.rest ??= part.position.clone());
  let drop = Infinity;
  for (const [key, offset] of [['L', 0], ['R', Math.PI]]) {
    const thigh = parts[`leg${key}`];
    if (!thigh) return;
    const shin = parts[`shin${key}`];
    const foot = parts[`foot${key}`];
    const p = phase + offset;
    const swing = Math.sin(p) * (shin ? 0.42 : 0.5) * amp;
    thigh.rotation.x = swing;
    if (!shin) continue;
    // Foten är i luften medan benet förs framåt (vinkeln minskar).
    const bend = Math.max(0, -Math.cos(p)) * 0.75 * amp;
    const hip = reach(thigh);
    shin.position.copy(reach(shin)).sub(hip).applyAxisAngle(X_AXIS, swing).add(hip);
    shin.rotation.x = swing + bend;
    foot.position.copy(reach(foot)).sub(reach(shin)).applyAxisAngle(X_AXIS, swing + bend).add(shin.position);
    foot.rotation.x = swing * 0.2 + bend * 0.35;
    // Den lägsta foten är den som bär och ska stå kvar på marken.
    drop = Math.min(drop, foot.position.y - reach(foot).y);
  }
  const { torso } = parts;
  if (!torso || !parts.shinL) return;
  for (const name of ['legL', 'legR', 'shinL', 'shinR', 'footL', 'footR']) {
    const part = parts[name];
    part.position.y = (name.startsWith('leg') ? reach(part).y : part.position.y) - drop;
  }
  torso.position.y = reach(torso).y - drop;
  torso.rotation.y = Math.sin(phase) * 0.05 * amp;
  torso.rotation.z = Math.cos(phase) * 0.025 * amp;
  // Kanonen följer bålen och glider bakåt i rekylen (0–1).
  const { gun } = parts;
  if (!gun) return;
  gun.rotation.copy(torso.rotation);
  gun.position.copy(reach(gun)).sub(reach(torso)).setZ(reach(gun).z - reach(torso).z - 0.28 * recoil)
    .applyEuler(torso.rotation).add(torso.position);
}

const X_AXIS = new THREE.Vector3(1, 0, 0);

/** Var byggstrålen kommer ut ([x, y, z] i modellen), om inte högst upp på enheten. */
export const BUILD_EMITTERS = {
  acu: [0.8, 1.72, 0.72],
  engineer: [0.12, 0.54, 0.39],
  engineerT2: [0.14, 0.64, 0.46],
};

/** Modeller med origo på marken i mitten och framsidan mot +z. */
const MODELS = {
  acu: marshal,
  ...buildings,
  /**
   * Cybran Quantum Gateway (fiendens spawnpunkter): åttkantig, mörk sockel med en
   * glödande röd grop, sex vassa spikar som kröker in över den, och en svävande
   * röd kärna i en taggig bur.
   */
  cybranGateway() {
    const { cybran, cybranDark, enemyPanel, enemyGlow } = MATERIALS;
    const octagon = (r, h, material, y, flare = 1.05) =>
      rotated(taper(r, r * flare, h, material, 0, y, 0, 8), 0, Math.PI / 8);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), enemyGlow);
    orb.position.y = 2.1;
    const parts = [
      octagon(2.0, 0.28, cybranDark, 0.14),
      octagon(1.92, 0.05, enemyPanel, 0.3, 1),
      octagon(1.6, 0.18, cybran, 0.41),
      octagon(1.05, 0.08, cybranDark, 0.54),
      taper(0.9, 0.9, 0.03, enemyGlow, 0, 0.59, 0, 24), // grop
      orb,
      strut([0, 0.6, 0], [0, 1.75, 0], 0.08, enemyGlow, true),
    ];
    for (const [rx, ry] of [[0, 0], [Math.PI / 2, 0], [Math.PI / 2, Math.PI / 2]]) {
      const cage = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.035, 4, 12), cybranDark);
      cage.position.y = 2.1;
      cage.rotation.set(rx, ry, 0);
      parts.push(cage);
    }
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const at = (r, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
      const curve = [at(1.5, 0.45), at(1.8, 1.4), at(1.6, 2.4), at(1.05, 3.1), at(0.5, 3.35)];
      const foot = prism([[-0.35, 0.3], [0.35, 0.3], [0.2, 0.75], [-0.25, 0.65]], 0.5, cybranDark, 0, 0.03);
      foot.position.set(...at(1.5, 0));
      foot.rotation.y = a + Math.PI / 2;
      parts.push(foot);
      for (let k = 0; k < curve.length - 1; k++) {
        parts.push(strut(curve[k], curve[k + 1], 0.26 - k * 0.055, k % 2 ? cybranDark : cybran));
      }
      parts.push(strut(at(1.95, 1.2), at(1.78, 2.3), 0.05, enemyPanel));
      parts.push(strut(at(1.55, 1.3), at(1.4, 2.3), 0.04, enemyGlow));
      // Små taggar mellan spikarna.
      const b = a + Math.PI / 6;
      const mid = (r, y) => [Math.sin(b) * r, y, Math.cos(b) * r];
      parts.push(strut(mid(1.7, 0.3), mid(2.05, 0.95), 0.08, cybran));
      parts.push(chamferBox(0.08, 0.08, 0.08, enemyGlow, ...mid(1.35, 0.55), 0.01));
    }
    return mergeByMaterial(parts);
  },

  /**
   * Cybran Mantis: hukande, framåtlutad kropp med pansarplåtar som pilar bakåt,
   * en ryggkam, ett sensorhuvud med tre röda ögon och två tunga laserarmar.
   */
  mantis() {
    const { cybran, cybranDark, enemyPanel, enemyGlow } = MATERIALS;
    const parts = [
      // Kropp: kilformad, låg fram och hög bak.
      prism([[-0.5, 0.48], [0.2, 0.42], [0.48, 0.52], [0.4, 0.68], [-0.05, 0.8], [-0.5, 0.74]], 0.5, cybran, 0, 0.03),
      prism([[-0.45, 0.78], [0.1, 0.8], [-0.25, 0.92], [-0.55, 0.86]], 0.12, cybranDark, 0, 0.02), // ryggkam
      chamferBox(0.04, 0.03, 0.42, enemyGlow, 0, 0.83, -0.12, 0.01),
      rotated(chamferBox(0.3, 0.02, 0.36, enemyPanel, 0, 0.775, 0.18, 0.005), 0.26),
      // Huvud med tre ögon.
      prism([[0.36, 0.5], [0.6, 0.52], [0.62, 0.6], [0.44, 0.66], [0.32, 0.64]], 0.26, cybranDark, 0, 0.02),
      ...[-0.07, 0, 0.07].map((x) => chamferBox(0.035, 0.03, 0.02, enemyGlow, x, 0.575, 0.635, 0.006)),
      // Vassa käftar under huvudet.
      ...[-1, 1].map((side) => strut([side * 0.1, 0.52, 0.5], [side * 0.05, 0.42, 0.7], 0.04, cybran)),
      // Bakre motorkåpa med ventiler.
      chamferBox(0.36, 0.18, 0.16, cybranDark, 0, 0.62, -0.56, 0.03),
      chamferBox(0.26, 0.03, 0.02, enemyGlow, 0, 0.63, -0.645, 0.005),
    ];
    const legs = insectLegs([[-0.2, 0.25], [0.2, 0.25], [-0.2, -0.28], [0.2, -0.28]], { hipY: 0.55, reach: 0.6, kneeY: 0.82, t: 0.07 });
    for (const side of [-1, 1]) {
      const plate = prism([[-0.45, 0], [0.3, 0], [0.18, 0.16], [-0.5, 0.12]], 0.04, enemyPanel, 0, 0.01);
      plate.position.set(side * 0.27, 0.62, 0);
      plate.rotation.z = side * 0.5;
      const x = side * 0.36;
      parts.push(
        plate,
        // Laserarm: axelled, kåpa, rör och glödande mynning.
        chamferBox(0.14, 0.14, 0.14, cybranDark, side * 0.3, 0.6, 0.18, 0.03),
        prism([[-0.02, 0.5], [0.32, 0.52], [0.4, 0.57], [0.32, 0.63], [-0.02, 0.63]], 0.12, cybran, x, 0.02),
        strut([x, 0.55, 0.25], [x, 0.53, 0.78], 0.06, cybranDark, true),
        strut([x, 0.53, 0.66], [x, 0.53, 0.72], 0.085, cybran, true),
        strut([x, 0.53, 0.78], [x, 0.53, 0.81], 0.05, enemyGlow, true),
      );
    }
    return [...mergeByMaterial(parts), ...legs];
  },

  /**
   * Cybran Mole (Land Scout): liten, rund spindel på tunna ben med en
   * sensorparabol på en mast och två antenner.
   */
  mole() {
    const { cybran, cybranDark, enemyPanel, enemyGlow } = MATERIALS;
    return mergeByMaterial([
      taper(0.2, 0.26, 0.12, cybran, 0, 0.42, 0, 8), // underrede
      taper(0.13, 0.22, 0.12, cybran, 0, 0.54, 0, 8), // kupol
      taper(0.235, 0.235, 0.025, enemyPanel, 0, 0.485, 0, 8),
      prism([[0.15, 0.4], [0.32, 0.43], [0.3, 0.5], [0.15, 0.54]], 0.16, cybranDark, 0, 0.015), // nos
      chamferBox(0.1, 0.03, 0.02, enemyGlow, 0, 0.47, 0.32, 0.005),
      strut([0, 0.58, -0.08], [0, 0.98, -0.12], 0.035, cybranDark, true),
      dish(0.2, cybran, 0, 0.97, -0.13, 0.6),
      strut([0, 0.98, -0.12], [0, 1.1, -0.04], 0.025, cybranDark, true),
      chamferBox(0.05, 0.05, 0.05, enemyGlow, 0, 1.11, -0.03, 0.01),
      strut([-0.08, 0.58, -0.12], [-0.16, 0.9, -0.3], 0.015, cybranDark, true),
      strut([0.08, 0.58, -0.12], [0.16, 0.9, -0.3], 0.015, cybranDark, true),
    ]).concat(insectLegs([[-0.14, 0.12], [0.14, 0.12], [-0.14, -0.12], [0.14, -0.12]], { hipY: 0.42, reach: 0.42, kneeY: 0.6, t: 0.045 }));
  },

  /**
   * Cybran Medusa (Mobile Light Artillery): bred, tung kropp på fyra kraftiga
   * ben och ett granatkastartorn med grovt rör, rekylkåpa och ammunitionstrummor.
   */
  medusa() {
    const { cybran, cybranDark, enemyPanel, enemyGlow } = MATERIALS;
    const parts = [
      prism([[-0.55, 0.46], [0.36, 0.44], [0.55, 0.56], [0.42, 0.72], [-0.42, 0.76], [-0.6, 0.64]], 0.62, cybran, 0, 0.03),
      chamferBox(0.66, 0.05, 0.5, cybranDark, 0, 0.47, 0, 0.02), // buksköld
      prism([[0.3, 0.5], [0.58, 0.54], [0.56, 0.62], [0.36, 0.68]], 0.3, cybranDark, 0, 0.02), // nos
      ...[-0.06, 0.06].map((x) => chamferBox(0.04, 0.03, 0.02, enemyGlow, x, 0.59, 0.6, 0.005)),
      // Torn: sockel, kåpa, rör med rekylhylsa och glödande mynning.
      taper(0.24, 0.3, 0.1, cybranDark, 0, 0.8, -0.1, 8),
      taper(0.31, 0.31, 0.025, enemyPanel, 0, 0.765, -0.1, 8),
      prism([[-0.32, 0.84], [0.12, 0.84], [0.2, 0.96], [-0.1, 1.08], [-0.34, 1.0]], 0.36, cybran, 0, 0.02),
      ...gunBarrel([0, 0.98, -0.05], [0, 1.5, 0.45], 0.14, { barrel: cybranDark, sleeve: cybran }),
      strut([0, 1.5, 0.45], [0, 1.54, 0.49], 0.12, enemyGlow, true),
      chamferBox(0.04, 0.03, 0.3, enemyGlow, 0, 1.085, -0.15, 0.01),
    ];
    for (const side of [-1, 1]) {
      const drum = taper(0.1, 0.1, 0.16, cybranDark, side * 0.27, 0.9, -0.32, 8);
      drum.rotation.z = Math.PI / 2;
      const plate = prism([[-0.5, 0], [0.35, 0], [0.25, 0.14], [-0.55, 0.1]], 0.04, enemyPanel, 0, 0.01);
      plate.position.set(side * 0.31, 0.56, 0);
      plate.rotation.z = side * 0.55;
      parts.push(drum, plate);
    }
    const legs = insectLegs([[-0.26, 0.28], [0.26, 0.28], [-0.26, -0.3], [0.26, -0.3]], { hipY: 0.55, reach: 0.68, kneeY: 0.85, t: 0.085 });
    return [...mergeByMaterial(parts), ...legs];
  },

  /**
   * UEF MA12 Striker: lågt, kantigt skrov med sluttande front mellan två breda
   * bandpaket, och ett kilformat torn ('turret') med långt rör och mynningsbroms.
   */
  striker() {
    const { armor, armorDark, tread, teamPanel, glow } = MATERIALS;

    // Lång, låg och smal som FA:s MA12 Striker (ca 1,7 gånger så lång som bred).
    const hull = [];
    for (const side of [-1, 1]) {
      const x = side * 0.37;
      hull.push(
        ...track({ x, half: 0.8, h: 0.29, w: 0.24, wheels: 6 }),
        prism([[-0.78, 0.29], [0.78, 0.29], [0.86, 0.33], [0.74, 0.4], [-0.76, 0.4]], 0.27, armor, x), // stänkskärm
        chamferBox(0.06, 0.02, 1.15, teamPanel, x + side * 0.05, 0.41, -0.02, 0.005),
        chamferBox(0.1, 0.07, 0.24, armorDark, x, 0.43, -0.5, 0.015), // packlåda
        strut([side * 0.2, 0.42, -0.74], [side * 0.2, 0.42, -0.86], 0.08, armorDark, true), // avgasrör
      );
    }
    // Skrov med sluttande front, motordäck baktill och strålkastare.
    hull.push(prism([[-0.74, 0.2], [0.56, 0.2], [0.82, 0.34], [0.66, 0.49], [-0.66, 0.49], [-0.77, 0.4]], 0.54, armor, 0, 0.03));
    const glacis = chamferBox(0.34, 0.02, 0.17, teamPanel, 0, 0.44, 0.745, 0.005);
    glacis.rotation.x = 0.85;
    hull.push(glacis, chamferBox(0.4, 0.04, 0.34, armorDark, 0, 0.5, -0.47, 0.01));
    for (const z of [-0.58, -0.47, -0.36]) hull.push(box(0.36, 0.02, 0.03, armor, 0, 0.53, z));
    for (const x of [-0.19, 0.19]) hull.push(chamferBox(0.07, 0.05, 0.03, glow, x, 0.32, 0.79, 0.01));

    const hatch = cylinder(0.08, 0.05, armorDark, -0.08, 0.24, -0.1, 10);
    const turret = namedGroup('turret', [
      prism([[-0.32, 0], [0.26, 0], [0.36, 0.11], [0.26, 0.21], [-0.26, 0.21], [-0.36, 0.12]], 0.42, armor, 0, 0.03),
      chamferBox(0.02, 0.09, 0.36, teamPanel, -0.215, 0.11, -0.02, 0.005),
      chamferBox(0.02, 0.09, 0.36, teamPanel, 0.215, 0.11, -0.02, 0.005),
      hatch,
      chamferBox(0.07, 0.07, 0.09, armorDark, 0.13, 0.26, -0.18, 0.01), // sensor
      chamferBox(0.04, 0.03, 0.02, glow, 0.13, 0.27, -0.125, 0.005),
      chamferBox(0.17, 0.14, 0.12, armorDark, 0, 0.11, 0.38), // mantel
      ...gunBarrel([0, 0.11, 0.42], [0, 0.11, 1.22], 0.075),
      prism([[-0.46, 0.05], [-0.34, 0.02], [-0.34, 0.2], [-0.46, 0.17]], 0.34, armorDark, 0, 0.02), // packkorg
      ...[-0.17, 0.17].flatMap((x) => [0, 1].map((k) => strut([x, 0.19, 0.08 + k * 0.06], [x * 1.3, 0.25, 0.13 + k * 0.06], 0.035, armorDark, true))), // rökkastare
      strut([-0.15, 0.2, -0.24], [-0.17, 0.52, -0.3], 0.012, armorDark, true), // antenn
    ], 0, 0.49, -0.04);

    return [...mergeByMaterial(hull), turret];
  },

  /** UEF Snoop (Land Scout): snabb, fyrhjulig spaningsbil med kulspruta och sensorparabol ('turret'). */
  snoop() {
    const { armor, armorDark, tread, teamPanel, glow, amberGlow } = MATERIALS;
    const parts = [
      prism([[-0.42, 0.14], [0.3, 0.14], [0.44, 0.24], [0.34, 0.34], [-0.36, 0.36]], 0.42, armor, 0, 0.025),
      chamferBox(0.3, 0.02, 0.4, teamPanel, 0, 0.375, -0.06, 0.005),
      rotated(chamferBox(0.26, 0.02, 0.06, glow, 0, 0.3, 0.4, 0.004), 0.6), // strålkastare
    ];
    for (const side of [-1, 1]) {
      for (const z of [-0.26, 0.26]) {
        parts.push(...roadWheel(0.135, 0.1, side * 0.27, 0.135, z));
        parts.push(prism([[z - 0.17, 0.2], [z + 0.17, 0.2], [z + 0.1, 0.3], [z - 0.1, 0.3]], 0.12, armor, side * 0.27, 0.012)); // hjulhus
      }
      parts.push(
        chamferBox(0.03, 0.03, 0.22, teamPanel, side * 0.225, 0.29, 0, 0.006),
        chamferBox(0.05, 0.03, 0.02, amberGlow, side * 0.13, 0.3, -0.385, 0.005), // baklyktor
        strut([side * 0.17, 0.17, 0.4], [side * 0.17, 0.17, 0.5], 0.03, armorDark),
      );
    }
    parts.push(chamferBox(0.44, 0.05, 0.04, armorDark, 0, 0.17, 0.5, 0.012)); // stötfångare
    const turret = namedGroup('turret', [
      chamferBox(0.2, 0.1, 0.22, armorDark, 0, 0.05, 0, 0.02),
      ...gunBarrel([0.05, 0.08, 0.08], [0.05, 0.08, 0.4], 0.032), // kulspruta
      strut([-0.05, 0.1, -0.08], [-0.05, 0.28, -0.1], 0.02, armorDark, true),
      dish(0.15, armor, -0.05, 0.28, -0.1, 0.9),
      chamferBox(0.03, 0.03, 0.02, glow, -0.05, 0.34, -0.02, 0.005),
    ], 0, 0.36, -0.02);
    return [...mergeByMaterial(parts), turret];
  },

  /**
   * UEF Mech Marine (Light Assault Bot): liten tvåbent robot med en
   * överkropp ('turret') som vrids mot målet och en kulspruta på varje arm.
   * Benen ('legL', 'legR') har leden i höften.
   */
  mechMarine() {
    const { armor, armorDark, teamPanel, glow, amberGlow } = MATERIALS;
    const HIP_Y = 0.48;
    const leg = (name, x) => namedGroup(name, [
      chamferBox(0.1, 0.1, 0.12, armorDark, 0, 0, 0, 0.02),
      prism([[-0.06, -0.02], [0.08, -0.02], [0.09, -0.22], [-0.05, -0.24]], 0.12, armor, 0, 0.015),
        disc(0.05, 0.13, armorDark, 0, -0.23, 0.02),
      prism([[0.03, -0.17], [0.1, -0.19], [0.1, -0.27], [0.04, -0.28]], 0.1, teamPanel, 0, 0.01), // knäskydd
      prism([[-0.07, -0.25], [0.07, -0.25], [0.06, -0.42], [-0.06, -0.42]], 0.11, armor, 0, 0.015),
      prism([[-0.08, -0.48], [0.14, -0.48], [0.15, -0.45], [0.06, -0.41], [-0.07, -0.41]], 0.13, armorDark, 0, 0.01),
    ], x, HIP_Y, 0);
    const upper = namedGroup('turret', [
      chamferBox(0.2, 0.08, 0.14, armorDark, 0, 0.02, 0, 0.02), // bäcken
      prism([[-0.12, 0.08], [0.1, 0.08], [0.15, 0.18], [0.12, 0.34], [-0.12, 0.34]], 0.3, armor, 0, 0.02), // bål
      chamferBox(0.16, 0.02, 0.14, teamPanel, 0, 0.35, 0.0, 0.005),
      prism([[-0.05, 0.34], [0.08, 0.34], [0.11, 0.39], [0.06, 0.45], [-0.05, 0.44]], 0.1, armor, 0, 0.01), // huvud
      rotated(chamferBox(0.08, 0.025, 0.02, amberGlow, 0, 0.405, 0.1, 0.004), -0.4),
      ...[-1, 1].flatMap((side) => [
        rotated(prism([[-0.1, -0.05], [0.1, -0.05], [0.11, 0.02], [0.06, 0.07], [-0.06, 0.07], [-0.11, 0.02]], 0.12, armor, 0, 0.015), 0, 0, 0).translateX(side * 0.21).translateY(0.31), // axel
        chamferBox(0.09, 0.02, 0.1, teamPanel, side * 0.21, 0.39, 0, 0.005),
        chamferBox(0.08, 0.16, 0.1, armorDark, side * 0.21, 0.18, 0.02, 0.015), // arm
        chamferBox(0.09, 0.08, 0.2, armor, side * 0.21, 0.1, 0.1, 0.015), // vapenarm
        chamferBox(0.02, 0.05, 0.16, teamPanel, side * 0.258, 0.1, 0.1, 0.004),
        ...gunBarrel([side * 0.21, 0.1, 0.18], [side * 0.21, 0.1, 0.36], 0.032),
      ]),
      // Ryggsäck med två utblås.
      chamferBox(0.2, 0.18, 0.08, armorDark, 0, 0.24, -0.16, 0.015),
      ...[-0.05, 0.05].map((x) => strut([x, 0.3, -0.16], [x, 0.38, -0.21], 0.05, armorDark, true)),
      chamferBox(0.1, 0.06, 0.02, glow, 0, 0.21, 0.135, 0.006), // bröstlampa
    ], 0, HIP_Y, 0);
    return [leg('legR', -0.09), leg('legL', 0.09), upper];
  },

  /**
   * UEF Lobo (Mobile Light Artillery): sexhjulig lavett med lågt flak, en
   * förarhytt framtill, ett artilleritorn ('turret') baktill med ett grovt rör
   * snett uppåt och hydraulcylindrar, stödben baktill och ammunitionslådor.
   */
  lobo() {
    const { armor, armorDark, tread, teamPanel, glow } = MATERIALS;
    const parts = [
      chamferBox(0.56, 0.1, 1.15, armorDark, 0, 0.24, 0, 0.02), // chassi
      prism([[0.22, 0.29], [0.5, 0.29], [0.58, 0.36], [0.48, 0.5], [0.22, 0.5]], 0.46, armor, 0, 0.025), // hytt
      rotated(chamferBox(0.36, 0.02, 0.08, glow, 0, 0.43, 0.535, 0.004), 0.95), // vindruta
      ...[-0.18, 0.18].map((x) => chamferBox(0.09, 0.05, 0.03, glow, x, 0.33, 0.57, 0.01)), // strålkastare
      chamferBox(0.3, 0.03, 0.12, teamPanel, 0, 0.515, 0.33, 0.006), // hyttak
      chamferBox(0.5, 0.06, 0.05, armorDark, 0, 0.25, 0.6, 0.012), // stötfångare
      chamferBox(0.48, 0.05, 0.62, armor, 0, 0.31, -0.2, 0.01), // flak
      chamferBox(0.5, 0.02, 0.08, teamPanel, 0, 0.345, 0.15, 0.005),
    ];
    for (const side of [-1, 1]) {
      for (const z of [-0.42, -0.08, 0.36]) {
        parts.push(...roadWheel(0.155, 0.13, side * 0.31, 0.155, z));
      }
      parts.push(
        prism([[-0.58, 0.26], [0.56, 0.26], [0.5, 0.32], [-0.52, 0.32]], 0.1, armor, side * 0.31, 0.01), // stänkskärm
        chamferBox(0.02, 0.04, 0.8, teamPanel, side * 0.365, 0.3, -0.02, 0.004),
        // Stödben som fälls ner baktill.
        strut([side * 0.22, 0.28, -0.52], [side * 0.36, 0.05, -0.66], 0.05, armorDark),
        chamferBox(0.12, 0.03, 0.12, armorDark, side * 0.37, 0.025, -0.68, 0.01),
        chamferBox(0.12, 0.1, 0.16, armorDark, side * 0.16, 0.39, 0.0, 0.015), // ammunitionslåda
      );
    }
    const turret = namedGroup('turret', [
      taper(0.2, 0.24, 0.08, armorDark, 0, 0.04, 0, 10), // vridkrans
      chamferBox(0.3, 0.14, 0.32, armor, 0, 0.14, 0, 0.025), // vagga
      chamferBox(0.04, 0.2, 0.22, armor, -0.13, 0.26, 0.04, 0.01), // sidosköldar
      chamferBox(0.04, 0.2, 0.22, armor, 0.13, 0.26, 0.04, 0.01),
      ...gunBarrel([0, 0.26, 0.0], [0, 0.84, 0.69], 0.11), // rör
      strut([0, 0.3, 0.05], [0, 0.46, 0.24], 0.17, armor, true), // rekylhylsa
      chamferBox(0.32, 0.03, 0.12, teamPanel, 0, 0.215, -0.1, 0.006),
      strut([-0.08, 0.16, -0.08], [-0.08, 0.42, 0.22], 0.035, armor, true), // hydraulik
      strut([0.08, 0.16, -0.08], [0.08, 0.42, 0.22], 0.035, armor, true),
    ], 0, 0.33, -0.25);
    return [...mergeByMaterial(parts), turret];
  },

  /** UEF Archer (Mobile Anti-Air Gun): bandvagn med ett torn ('turret') med två rälskanoner mot himlen. */
  archer() {
    const { armor, armorDark, tread, teamPanel, glow } = MATERIALS;
    const parts = [
      prism([[-0.48, 0.15], [0.36, 0.15], [0.5, 0.26], [0.42, 0.36], [-0.44, 0.38]], 0.46, armor, 0, 0.025),
    ];
    for (const side of [-1, 1]) {
      parts.push(
        ...track({ x: side * 0.32, half: 0.52, h: 0.22, w: 0.18, wheels: 5 }),
        prism([[-0.5, 0.2], [0.5, 0.2], [0.54, 0.26], [0.46, 0.29], [-0.48, 0.29]], 0.2, armor, side * 0.33, 0.015),
        chamferBox(0.05, 0.015, 0.7, teamPanel, side * 0.37, 0.3, 0, 0.004),
      );
    }
    const turret = namedGroup('turret', [
      taper(0.2, 0.24, 0.12, armorDark, 0, 0.06, 0, 10),
      chamferBox(0.34, 0.2, 0.3, armor, 0, 0.2, 0, 0.03),
      chamferBox(0.36, 0.02, 0.2, teamPanel, 0, 0.31, -0.02, 0.005),
      ...[-0.12, 0.12].flatMap((x) => [
        ...[-0.03, 0.03].map((d) => strut([x + d, 0.24, 0.05], [x + d, 0.68, 0.44], 0.035, armorDark)), // rälskanon
        ...[0.45, 0.62, 0.8].map((k) => chamferBox(0.11, 0.05, 0.05, armor, x, 0.24 + 0.44 * k, 0.05 + 0.39 * k, 0.01)),
        strut([x, 0.25, 0.06], [x, 0.4, 0.19], 0.1, armor),
        strut([x, 0.28, 0.085], [x, 0.67, 0.43], 0.022, glow),
      ]),
      strut([0, 0.3, -0.12], [0, 0.42, -0.14], 0.03, armorDark, true),
      dish(0.09, armor, 0, 0.42, -0.14, 0.8), // radar
    ], 0, 0.38, -0.04);
    return [...mergeByMaterial(parts), turret];
  },

  /**
   * UEF T1 Engineer: låg, långsträckt bandvagn med en liten pansrad hytt, en
   * tvådelad kranarm med byggnozzel och ett motorblock baktill.
   */
  engineer() {
    const { armor, armorDark, tread, teamPanel, glow, hazard, amberGlow } = MATERIALS;
    const parts = [
      ...[-0.12, -0.04, 0.04, 0.12].map((x) => rotated(box(0.035, 0.012, 0.1, hazard, x, 0.283, 0.49, 0), 0.8, 0.4)), // varningsränder
      cylinder(0.03, 0.05, amberGlow, -0.15, 0.5, 0.06, 8), // varningsljus
      prism([[-0.5, 0.12], [0.38, 0.12], [0.54, 0.22], [0.44, 0.32], [-0.46, 0.34]], 0.42, armor, 0, 0.025), // skrov
      prism([[0, 0.32], [0.3, 0.32], [0.36, 0.38], [0.22, 0.48], [0, 0.48]], 0.22, armorDark, -0.08, 0.02), // hytt
      rotated(chamferBox(0.16, 0.02, 0.07, glow, -0.08, 0.44, 0.3, 0.004), 0.62), // fönster
      chamferBox(0.3, 0.08, 0.2, armorDark, -0.06, 0.37, -0.32, 0.02), // motor
      ...[-0.38, -0.32, -0.26].map((z) => box(0.26, 0.012, 0.025, armor, -0.06, 0.415, z)),
      strut([-0.2, 0.34, -0.42], [-0.22, 0.75, -0.46], 0.012, armorDark, true), // antenn
      // Kranarm: vridbar fot, två led och en nozzel.
      taper(0.08, 0.1, 0.08, armorDark, 0.12, 0.38, -0.22, 10),
      strut([0.12, 0.42, -0.22], [0.12, 0.72, -0.02], 0.06, hazard),
      strut([0.12, 0.46, -0.1], [0.12, 0.62, -0.02], 0.03, armor, true), // hydraulik
      chamferBox(0.08, 0.08, 0.08, armorDark, 0.12, 0.72, -0.02, 0.015),
      strut([0.12, 0.72, -0.02], [0.12, 0.6, 0.32], 0.05, hazard),
      strut([0.12, 0.6, 0.32], [0.12, 0.55, 0.38], 0.07, armorDark, true), // nozzel
      strut([0.12, 0.55, 0.38], [0.12, 0.54, 0.39], 0.05, glow, true),
    ];
    for (const side of [-1, 1]) {
      const x = side * 0.3;
      parts.push(
        ...track({ x, half: 0.51, h: 0.17, w: 0.16, wheels: 5 }),
        prism([[-0.5, 0.15], [0.5, 0.15], [0.54, 0.2], [0.46, 0.23], [-0.48, 0.23]], 0.18, armor, x, 0.015), // stänkskärm
        chamferBox(0.04, 0.012, 0.8, teamPanel, x, 0.24, 0, 0.003),
      );
    }
    return mergeByMaterial(parts);
  },


  // ---- UEF T2: enheter ----

  /** UEF T2 Engineer: T1-ingenjören i större skala med en andra kranarm och tjockare pansar. */
  engineerT2() {
    const { armor, armorDark, teamPanel, glow, hazard } = MATERIALS;
    const extra = mergeByMaterial([
      taper(0.07, 0.09, 0.07, armorDark, -0.12, 0.38, -0.12, 10),
      strut([-0.12, 0.42, -0.12], [-0.12, 0.66, 0.06], 0.05, hazard),
      strut([-0.12, 0.66, 0.06], [-0.12, 0.56, 0.3], 0.045, hazard),
      strut([-0.12, 0.56, 0.3], [-0.12, 0.52, 0.35], 0.06, armorDark, true),
      strut([-0.12, 0.52, 0.35], [-0.12, 0.51, 0.36], 0.045, glow, true),
      chamferBox(0.5, 0.03, 0.14, teamPanel, 0, 0.345, 0.2, 0.005),
      prism([[0.5, 0.06], [0.56, 0.03], [0.6, 0.14], [0.56, 0.26], [0.5, 0.24]], 0.74, hazard, 0, 0.015), // plogblad
      ...[-0.2, 0.2].map((x) => strut([x, 0.2, 0.36], [x, 0.15, 0.54], 0.05, armorDark)),
    ]);
    return scaleParts([...MODELS.engineer(), ...extra], 1.18);
  },

  /**
   * UEF Pillar (Heavy Tank): bredare och högre än Striker, med tjocka sidokjolar
   * och ett kantigt torn ('turret') med två parallella gausskanoner.
   */
  pillar() {
    const { armor, armorDark, tread, teamPanel, glow } = MATERIALS;
    const hull = [];
    for (const side of [-1, 1]) {
      const x = side * 0.45;
      hull.push(
        ...track({ x, half: 0.88, h: 0.34, w: 0.28, wheels: 6 }),
        prism([[-0.84, 0.35], [0.84, 0.35], [0.93, 0.4], [0.8, 0.46], [-0.82, 0.46]], 0.34, armor, x, 0.02), // stänkskärm
        ...[-0.56, 0, 0.56].map((z) => prism([[z - 0.25, 0.2], [z + 0.25, 0.2], [z + 0.27, 0.3], [z + 0.24, 0.44], [z - 0.24, 0.44], [z - 0.27, 0.3]], 0.05, armor, side * 0.625, 0.012)), // sidokjol i tre plåtar
        ...[-0.56, 0, 0.56].map((z) => chamferBox(0.02, 0.06, 0.34, teamPanel, side * 0.655, 0.34, z, 0.005)),
        strut([side * 0.22, 0.46, -0.84], [side * 0.22, 0.48, -0.98], 0.1, armorDark, true), // avgasrör
      );
    }
    hull.push(
      prism([[-0.82, 0.22], [0.6, 0.22], [0.9, 0.38], [0.72, 0.55], [-0.74, 0.55], [-0.86, 0.44]], 0.68, armor, 0, 0.03),
      rotated(chamferBox(0.44, 0.02, 0.2, teamPanel, 0, 0.5, 0.81, 0.005), 0.9),
      chamferBox(0.5, 0.05, 0.36, armorDark, 0, 0.57, -0.52, 0.01),
    );
    for (const x of [-0.24, 0.24]) hull.push(chamferBox(0.08, 0.05, 0.03, glow, x, 0.36, 0.88, 0.01));
    const barrels = [-0.09, 0.09].flatMap((x) => [
      ...gunBarrel([x, 0.13, 0.44], [x, 0.13, 1.28], 0.075),
    ]);
    const turret = namedGroup('turret', [
      prism([[-0.38, 0], [0.3, 0], [0.42, 0.13], [0.3, 0.25], [-0.3, 0.25], [-0.42, 0.14]], 0.52, armor, 0, 0.03),
      chamferBox(0.02, 0.1, 0.42, teamPanel, -0.265, 0.13, -0.02, 0.005),
      chamferBox(0.02, 0.1, 0.42, teamPanel, 0.265, 0.13, -0.02, 0.005),
      chamferBox(0.32, 0.16, 0.14, armorDark, 0, 0.13, 0.42), // mantel
      chamferBox(0.09, 0.09, 0.1, armorDark, -0.14, 0.3, -0.2, 0.01),
      chamferBox(0.05, 0.03, 0.02, glow, -0.14, 0.31, -0.145, 0.005),
      ...barrels,
      prism([[-0.56, 0.06], [-0.4, 0.02], [-0.4, 0.24], [-0.56, 0.2]], 0.42, armorDark, 0, 0.02), // packkorg
      cylinder(0.09, 0.05, armorDark, 0.13, 0.27, -0.08, 10), // lucka
      ...[-0.21, 0.21].flatMap((x) => [0, 1, 2].map((k) => strut([x, 0.23, 0.02 + k * 0.06], [x * 1.25, 0.3, 0.07 + k * 0.06], 0.04, armorDark, true))),
    ], 0, 0.55, -0.06);
    return [...mergeByMaterial(hull), turret];
  },

  /**
   * UEF Mongoose (Gatling Bot): kraftig tvåbent robot med en överkropp ('turret')
   * som bär en gatlingkanon på höger arm och en granatkastare på vänster.
   */
  mongoose() {
    const { armor, armorDark, teamPanel, glow, amberGlow } = MATERIALS;
    const HIP_Y = 0.6;
    const leg = (name, x) => namedGroup(name, [
      chamferBox(0.14, 0.14, 0.16, armorDark, 0, 0, 0, 0.02),
      prism([[-0.08, -0.02], [0.1, -0.02], [0.12, -0.28], [-0.06, -0.3]], 0.16, armor, 0, 0.02),
      disc(0.06, 0.18, armorDark, 0, -0.29, 0.02),
      prism([[0.04, -0.21], [0.13, -0.24], [0.13, -0.34], [0.05, -0.36]], 0.13, teamPanel, 0, 0.012), // knäskydd
      prism([[-0.09, -0.31], [0.08, -0.31], [0.07, -0.52], [-0.08, -0.52]], 0.15, armor, 0, 0.02),
      prism([[-0.11, -0.6], [0.18, -0.6], [0.19, -0.56], [0.08, -0.51], [-0.09, -0.51]], 0.18, armorDark, 0, 0.01),
    ], x, HIP_Y, 0);
    const gatling = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const dx = Math.cos(a) * 0.035;
      const dy = Math.sin(a) * 0.035;
      gatling.push(strut([0.28 + dx, 0.12 + dy, 0.2], [0.28 + dx, 0.12 + dy, 0.55], 0.022, armorDark, true));
    }
    const upper = namedGroup('turret', [
      chamferBox(0.28, 0.1, 0.18, armorDark, 0, 0.03, 0, 0.02),
      prism([[-0.16, 0.1], [0.13, 0.1], [0.19, 0.24], [0.15, 0.44], [-0.16, 0.44]], 0.4, armor, 0, 0.025),
      chamferBox(0.22, 0.02, 0.2, teamPanel, 0, 0.45, 0, 0.005),
      prism([[-0.06, 0.44], [0.1, 0.44], [0.13, 0.5], [0.08, 0.56], [-0.06, 0.55]], 0.14, armor, 0, 0.01),
      rotated(chamferBox(0.11, 0.03, 0.02, amberGlow, 0, 0.512, 0.118, 0.005), -0.45),
      // Höger: gatlingkanon med trumma.
      ...[-1, 1].flatMap((side) => {
        const plate = prism([[-0.14, -0.07], [0.14, -0.07], [0.16, 0.02], [0.09, 0.09], [-0.09, 0.09], [-0.16, 0.02]], 0.16, armor, 0, 0.02);
        plate.position.set(side * 0.28, 0.38, 0);
        plate.rotation.z = -side * 0.18;
        return [plate, rotated(chamferBox(0.12, 0.02, 0.14, teamPanel, side * 0.295, 0.485, 0, 0.006), 0, 0, -side * 0.18)];
      }),
      chamferBox(0.15, 0.15, 0.24, armorDark, 0.28, 0.12, 0.08, 0.02),
      rotated(cylinder(0.06, 0.05, armor, 0.28, 0.12, 0.2, 10), Math.PI / 2),
      ...gatling,
      // Vänster: granatkastare.
      chamferBox(0.13, 0.13, 0.26, armor, -0.28, 0.14, 0.06, 0.02),
      chamferBox(0.02, 0.07, 0.22, teamPanel, -0.35, 0.14, 0.06, 0.004),
      ...gunBarrel([-0.28, 0.14, 0.16], [-0.28, 0.16, 0.4], 0.075),
      chamferBox(0.28, 0.24, 0.1, armorDark, 0, 0.3, -0.21, 0.02), // ryggsäck
      ...[-0.08, 0.08].map((x) => strut([x, 0.38, -0.21], [x, 0.5, -0.28], 0.06, armorDark, true)),
      chamferBox(0.14, 0.07, 0.02, glow, 0, 0.27, 0.175, 0.006),
    ], 0, HIP_Y, 0);
    return [leg('legR', -0.12), leg('legL', 0.12), upper];
  },

  /**
   * UEF Riptide (Amphibious Tank): svävande skrov med pontoner på sidorna,
   * glödande lyftmunstycken under och ett lågt torn ('turret') med kravallkanon.
   */
  riptide() {
    const { armor, armorDark, teamPanel, glow } = MATERIALS;
    const hull = [
      prism([[-0.75, 0.22], [0.55, 0.22], [0.82, 0.32], [0.68, 0.46], [-0.7, 0.46], [-0.8, 0.36]], 0.62, armor, 0, 0.03),
      chamferBox(0.42, 0.04, 0.36, armorDark, 0, 0.48, -0.48, 0.01),
      rotated(chamferBox(0.36, 0.02, 0.16, teamPanel, 0, 0.42, 0.72, 0.005), 0.8),
    ];
    for (const side of [-1, 1]) {
      hull.push(
        prism([[-0.82, 0.14], [0.78, 0.14], [0.9, 0.24], [0.8, 0.36], [-0.78, 0.36], [-0.86, 0.26]], 0.26, armor, side * 0.42, 0.02),
        chamferBox(0.03, 0.04, 1.3, teamPanel, side * 0.545, 0.3, 0, 0.005),
      );
      hull.push(
        chamferBox(0.2, 0.08, 1.4, armorDark, side * 0.42, 0.12, 0, 0.03), // luftkjol
        chamferBox(0.21, 0.02, 1.2, glow, side * 0.42, 0.075, 0, 0.006),
        // Drivfläkt i en ring baktill.
        rotated(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 6, 14), armorDark), 0, 0, 0).translateX(side * 0.3).translateY(0.6).translateZ(-0.74),
        ...[0, 1, 2].map((i) => rotated(box(0.28, 0.035, 0.012, armor, side * 0.3, 0.6, -0.74), 0, 0, (i * Math.PI) / 3)),
        chamferBox(0.05, 0.14, 0.08, armorDark, side * 0.3, 0.47, -0.74, 0.01),
      );
    }
    const turret = namedGroup('turret', [
      prism([[-0.3, 0], [0.22, 0], [0.32, 0.1], [0.22, 0.19], [-0.24, 0.19], [-0.32, 0.1]], 0.44, armor, 0, 0.03),
      chamferBox(0.46, 0.03, 0.2, teamPanel, 0, 0.19, -0.08, 0.005),
      chamferBox(0.16, 0.12, 0.1, armorDark, 0, 0.1, 0.32),
      ...gunBarrel([0, 0.1, 0.34], [0, 0.1, 0.92], 0.095),
      chamferBox(0.08, 0.06, 0.1, armorDark, 0.12, 0.24, -0.08, 0.012),
      chamferBox(0.05, 0.03, 0.02, glow, 0.12, 0.245, -0.025, 0.005),
    ], 0, 0.46, -0.05);
    return [...mergeByMaterial(hull), turret];
  },

  /**
   * UEF Flapjack (Mobile Missile Launcher): sexhjulig lastbil med hytt och en
   * uppfälld missillåda med sex rör baktill.
   */
  flapjack() {
    const { armor, armorDark, tread, teamPanel, glow, hazard } = MATERIALS;
    const parts = [
      chamferBox(0.56, 0.1, 1.25, armorDark, 0, 0.24, 0, 0.02),
      prism([[0.3, 0.29], [0.58, 0.29], [0.66, 0.38], [0.56, 0.54], [0.3, 0.54]], 0.48, armor, 0, 0.025),
      rotated(chamferBox(0.38, 0.02, 0.09, glow, 0, 0.46, 0.615, 0.004), 0.95),
      chamferBox(0.5, 0.06, 0.7, armor, 0, 0.32, -0.18, 0.01),
      chamferBox(0.52, 0.02, 0.08, teamPanel, 0, 0.36, 0.2, 0.005),
      strut([0, 0.34, -0.45], [0, 0.55, -0.32], 0.08, armorDark, true),
    ];
    // Missillådan, uppfälld snett mot himlen, med sex rör där missilernas nosar syns.
    const launcher = new THREE.Group();
    launcher.position.set(0, 0.64, -0.2);
    launcher.rotation.x = -0.5;
    launcher.add(
      chamferBox(0.5, 0.32, 0.7, armor, 0, 0, 0, 0.03),
      chamferBox(0.52, 0.05, 0.3, teamPanel, 0, 0.145, -0.08, 0.01),
      chamferBox(0.46, 0.28, 0.03, armorDark, 0, 0, 0.35, 0.01),
      chamferBox(0.4, 0.22, 0.05, armorDark, 0, 0, -0.36, 0.015),
    );
    for (const x of [-0.15, 0, 0.15]) {
      for (const y of [-0.07, 0.07]) {
        const nose = rotated(new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 8), hazard), Math.PI / 2);
        nose.position.set(x, y, 0.42);
        launcher.add(disc(0.06, 0.04, armor, x, y, 0.365, 'z', 10), disc(0.045, 0.05, armorDark, x, y, 0.367, 'z', 10), nose);
      }
    }
    parts.push(
      launcher,
      ...[-0.18, 0.18].map((x) => chamferBox(0.09, 0.05, 0.03, glow, x, 0.35, 0.655, 0.01)), // strålkastare
      chamferBox(0.32, 0.03, 0.14, teamPanel, 0, 0.555, 0.42, 0.006), // hyttak
      chamferBox(0.52, 0.06, 0.05, armorDark, 0, 0.25, 0.67, 0.012),
      ...[-0.17, 0.17].map((x) => strut([x, 0.35, 0.1], [x, 0.56, 0.02], 0.05, armor, true)), // lyftcylindrar
    );
    for (const side of [-1, 1]) {
      for (const z of [-0.45, -0.1, 0.4]) {
        parts.push(...roadWheel(0.155, 0.13, side * 0.31, 0.155, z));
      }
      parts.push(prism([[-0.62, 0.26], [0.6, 0.26], [0.54, 0.32], [-0.56, 0.32]], 0.1, armor, side * 0.31, 0.01));
    }
    return mergeByMaterial(parts);
  },

  /** UEF Sky Boxer (Mobile AA Flak Artillery): bandvagn med ett flaktorn ('turret') med två grova rör uppåt. */
  skyBoxer() {
    const { armor, armorDark, tread, teamPanel, glow } = MATERIALS;
    const parts = [
      prism([[-0.55, 0.15], [0.42, 0.15], [0.56, 0.27], [0.46, 0.4], [-0.5, 0.42]], 0.52, armor, 0, 0.025),
      chamferBox(0.4, 0.04, 0.3, armorDark, 0, 0.43, -0.36, 0.01),
    ];
    for (const side of [-1, 1]) {
      parts.push(
        ...track({ x: side * 0.36, half: 0.6, h: 0.24, w: 0.2, wheels: 5 }),
        prism([[-0.58, 0.22], [0.58, 0.22], [0.62, 0.28], [0.54, 0.31], [-0.56, 0.31]], 0.22, armor, side * 0.37, 0.015),
        chamferBox(0.05, 0.015, 0.8, teamPanel, side * 0.42, 0.32, 0, 0.004),
      );
    }
    const turret = namedGroup('turret', [
      taper(0.24, 0.28, 0.12, armorDark, 0, 0.06, 0, 10),
      chamferBox(0.44, 0.28, 0.4, armor, 0, 0.26, 0, 0.04),
      chamferBox(0.46, 0.03, 0.26, teamPanel, 0, 0.41, -0.04, 0.005),
      ...[-0.14, 0.14].flatMap((x) => [
        ...gunBarrel([x, 0.3, 0.08], [x, 0.86, 0.5], 0.09),
        disc(0.1, 0.1, armorDark, x * 1.9, 0.26, -0.06), // ammunitionstrumma
      ]),
      chamferBox(0.06, 0.04, 0.03, glow, 0, 0.36, 0.2, 0.01),
      strut([0, 0.4, -0.14], [0, 0.54, -0.16], 0.03, armorDark, true),
      dish(0.11, armor, 0, 0.54, -0.16, 0.8),
    ], 0, 0.42, -0.05);
    return [...mergeByMaterial(parts), turret];
  },

  /** UEF Parashield (Mobile Shield Generator): liten svävare med en sköldemitter på en mast. */
  parashield() {
    const { armor, armorDark, teamPanel, glow } = MATERIALS;
    const emitter = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), glow);
    emitter.position.set(0, 0.95, -0.05);
    const ring = rotated(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 6, 20), armorDark), Math.PI / 2);
    ring.position.set(0, 0.95, -0.05);
    const parts = [
      rotated(chamferBox(0.26, 0.02, 0.08, glow, 0, 0.32, 0.45, 0.005), 0.75), // vindruta
      prism([[-0.45, 0.18], [0.35, 0.18], [0.5, 0.26], [0.4, 0.36], [-0.4, 0.38]], 0.46, armor, 0, 0.025),
      chamferBox(0.42, 0.02, 0.3, teamPanel, 0, 0.385, -0.05, 0.005),
      taper(0.14, 0.2, 0.12, armorDark, 0, 0.44, -0.05, 10),
      strut([0, 0.5, -0.05], [0, 0.85, -0.05], 0.05, armorDark, true),
      emitter,
      ring,
    ];
    for (const side of [-1, 1]) {
      parts.push(prism([[-0.48, 0.1], [0.42, 0.1], [0.5, 0.18], [0.42, 0.28], [-0.44, 0.28]], 0.14, armorDark, side * 0.3, 0.015));
      parts.push(
        chamferBox(0.13, 0.03, 0.7, glow, side * 0.3, 0.085, 0, 0.008),
        chamferBox(0.03, 0.03, 0.5, teamPanel, side * 0.375, 0.2, 0, 0.006),
        // Två klor som håller emittern.
        strut([side * 0.08, 0.5, -0.05], [side * 0.24, 0.78, -0.05], 0.05, armor),
        strut([side * 0.24, 0.78, -0.05], [side * 0.2, 1.06, -0.05], 0.04, armor),
      );
    }
    return mergeByMaterial(parts);
  },

  // ---- Cybran T2 (fiender) ----

  /**
   * Cybran Rhino (Heavy Tank): lågt, kilformat skrov på band med vassa
   * pansarplåtar och ett torn ('turret') med en partikelkanon.
   */
  rhino() {
    const { cybran, cybranDark, enemyPanel, enemyGlow } = MATERIALS;
    const hull = [
      prism([[-0.85, 0.2], [0.55, 0.2], [0.95, 0.3], [0.7, 0.5], [-0.7, 0.52], [-0.9, 0.38]], 0.7, cybran, 0, 0.03),
      chamferBox(0.04, 0.03, 0.9, enemyGlow, 0, 0.53, -0.1, 0.01),
      ...[-0.1, 0.1].map((x) => chamferBox(0.05, 0.03, 0.02, enemyGlow, x, 0.36, 0.93, 0.005)),
    ];
    for (const side of [-1, 1]) {
      const plate = prism([[-0.8, 0], [0.75, 0], [0.6, 0.16], [-0.85, 0.12]], 0.04, enemyPanel, 0, 0.01);
      plate.position.set(side * 0.4, 0.42, 0);
      plate.rotation.z = side * 0.45;
      hull.push(
        ...track({ x: side * 0.46, half: 0.9, h: 0.3, w: 0.26, wheels: 5, belt: cybranDark, wheel: cybran, hub: enemyPanel }),
        prism([[-0.92, 0.28], [0.8, 0.28], [1.02, 0.3], [0.78, 0.4], [-0.86, 0.4]], 0.24, cybran, side * 0.45, 0.02), // stänkskärm med spets
        plate,
      );
    }
    const turret = namedGroup('turret', [
      prism([[-0.4, 0], [0.22, 0], [0.38, 0.1], [0.2, 0.24], [-0.36, 0.22]], 0.5, cybran, 0, 0.03),
      ...[-1, 1].map((side) => prism([[-0.52, 0.06], [0.1, 0.04], [0.02, 0.17], [-0.6, 0.2]], 0.04, enemyPanel, side * 0.27, 0.01)), // vingplåtar
      chamferBox(0.04, 0.03, 0.4, enemyGlow, 0, 0.25, -0.1, 0.01),
      strut([0, 0.11, 0.3], [0, 0.11, 1.05], 0.08, cybran, true),
      ...[0.42, 0.55, 0.68].map((z) => disc(0.075, 0.06, cybranDark, 0, 0.11, z, 'z', 8)),
      strut([0, 0.11, 1.05], [0, 0.11, 1.09], 0.07, enemyGlow, true),
    ], 0, 0.5, -0.08);
    return [...mergeByMaterial(hull), turret];
  },

  /** Cybran Hoplite (Rocket Bot): smal insektsrobot med ett raketpaket på ryggen och tre röda ögon. */
  hoplite() {
    const { cybran, cybranDark, enemyPanel, enemyGlow } = MATERIALS;
    const parts = [
      prism([[-0.4, 0.55], [0.22, 0.5], [0.42, 0.6], [0.32, 0.74], [-0.1, 0.82], [-0.42, 0.76]], 0.42, cybran, 0, 0.03),
      prism([[0.3, 0.56], [0.52, 0.58], [0.54, 0.66], [0.38, 0.72]], 0.22, cybranDark, 0, 0.02),
      ...[-0.06, 0, 0.06].map((x) => chamferBox(0.03, 0.03, 0.02, enemyGlow, x, 0.625, 0.55, 0.006)),
      // Raketpaketet: en låda med nio rör riktade framåt-uppåt.
      rotated(chamferBox(0.46, 0.34, 0.4, cybranDark, 0, 1.02, -0.22, 0.03), -0.35),
      rotated(chamferBox(0.48, 0.04, 0.3, enemyPanel, 0, 1.2, -0.28, 0.01), -0.35),
    ];
    for (const x of [-0.13, 0, 0.13]) {
      for (const y of [0.94, 1.06]) {
        const z = y > 1 ? -0.06 : -0.015;
        parts.push(rotated(disc(0.06, 0.05, cybran, x, y + 0.06, z, 'z', 8), Math.PI / 2 - 0.35));
        parts.push(rotated(disc(0.04, 0.07, enemyGlow, x, y + 0.06, z, 'z', 8), Math.PI / 2 - 0.35));
      }
    }
    const legs = insectLegs([[-0.18, 0.2], [0.18, 0.2], [-0.18, -0.24], [0.18, -0.24]], { hipY: 0.58, reach: 0.62, kneeY: 0.86, t: 0.07 });
    return [...mergeByMaterial(parts), ...legs];
  },

  /**
   * Cybran Wagner (Amphibious Tank): bred, rundad kropp på fyra kraftiga ben med
   * en raketkastare och en elektronkanon i fronten.
   */
  wagner() {
    const { cybran, cybranDark, enemyPanel, enemyGlow } = MATERIALS;
    const parts = [
      prism([[-0.65, 0.5], [0.45, 0.48], [0.7, 0.6], [0.55, 0.8], [-0.5, 0.86], [-0.7, 0.7]], 0.75, cybran, 0, 0.04),
      chamferBox(0.8, 0.06, 0.6, cybranDark, 0, 0.5, 0, 0.02),
      chamferBox(0.05, 0.03, 0.8, enemyGlow, 0, 0.87, -0.05, 0.01),
      // Raketkastare till vänster, elektronkanon till höger.
      chamferBox(0.22, 0.2, 0.36, cybranDark, -0.28, 0.82, 0.35, 0.03),
      chamferBox(0.16, 0.03, 0.03, enemyGlow, -0.28, 0.82, 0.54, 0.005),
      ...gunBarrel([0.24, 0.72, 0.4], [0.24, 0.72, 0.92], 0.09, { barrel: cybranDark, sleeve: cybran }),
      // Huvud med tre ögon och en ryggkam.
      prism([[0.55, 0.52], [0.82, 0.55], [0.84, 0.64], [0.6, 0.74]], 0.24, cybranDark, 0, 0.02),
      ...[-0.07, 0, 0.07].map((x) => chamferBox(0.035, 0.035, 0.02, enemyGlow, x, 0.6, 0.85, 0.006)),
      ...[-0.36, -0.12, 0.12].map((z) => prism([[z - 0.12, 0.84], [z + 0.08, 0.84], [z - 0.1, 0.98]], 0.05, enemyPanel, 0.14, 0.01)),
      ...[-0.36, -0.12, 0.12].map((z) => prism([[z - 0.12, 0.84], [z + 0.08, 0.84], [z - 0.1, 0.98]], 0.05, enemyPanel, -0.14, 0.01)),
      strut([0.24, 0.72, 0.9], [0.24, 0.72, 0.94], 0.07, enemyGlow, true),
    ];
    for (const side of [-1, 1]) {
      const plate = prism([[-0.55, 0], [0.4, 0], [0.3, 0.16], [-0.6, 0.12]], 0.04, enemyPanel, 0, 0.01);
      plate.position.set(side * 0.38, 0.62, 0);
      plate.rotation.z = side * 0.5;
      parts.push(plate);
    }
    const legs = insectLegs([[-0.3, 0.3], [0.3, 0.3], [-0.3, -0.32], [0.3, -0.32]], { hipY: 0.58, reach: 0.72, kneeY: 0.88, t: 0.09 });
    return [...mergeByMaterial(parts), ...legs];
  },

  /** Cybran Viper (Mobile Missile Launcher): lång insektskropp med en upprest missilramp på ryggen. */
  viper() {
    const { cybran, cybranDark, enemyPanel, enemyGlow } = MATERIALS;
    const parts = [
      prism([[-0.7, 0.48], [0.4, 0.46], [0.62, 0.56], [0.48, 0.7], [-0.6, 0.74]], 0.55, cybran, 0, 0.03),
      chamferBox(0.6, 0.04, 0.5, enemyPanel, 0, 0.75, -0.1, 0.01),
      prism([[0.45, 0.48], [0.74, 0.5], [0.76, 0.58], [0.5, 0.68]], 0.26, cybranDark, 0, 0.02), // huvud
      ...[-0.06, 0.06].map((x) => chamferBox(0.04, 0.03, 0.02, enemyGlow, x, 0.55, 0.77, 0.006)),
      // Missilramp: två missiler i en ram, snett uppåt.
      strut([0, 0.75, -0.4], [0, 1.0, -0.1], 0.08, cybranDark, true),
      ...[-0.12, 0.12].flatMap((x) => [
        strut([x, 0.8, -0.58], [x, 1.18, 0.08], 0.05, cybranDark), // skena
        strut([x, 0.88, -0.56], [x, 1.26, 0.1], 0.11, cybran, true), // missil
        strut([x, 1.26, 0.1], [x, 1.34, 0.24], 0.075, enemyPanel, true),
        strut([x, 1.34, 0.24], [x, 1.37, 0.29], 0.04, enemyGlow, true),
        strut([x, 0.88, -0.56], [x, 0.86, -0.6], 0.08, enemyGlow, true),
        rotated(chamferBox(0.24, 0.015, 0.12, cybranDark, x, 0.92, -0.49, 0.004), -0.52), // fenor
      ]),
    ];
    const legs = insectLegs([[-0.24, 0.26], [0.24, 0.26], [-0.24, -0.34], [0.24, -0.34]], { hipY: 0.55, reach: 0.66, kneeY: 0.84, t: 0.075 });
    return [...mergeByMaterial(parts), ...legs];
  },
};

/**
 * Ytdetaljer för alla modeller: paneltexturer (UEF raka plåtar, Cybran avfasade)
 * med bumpkarta, och en miljökarta så att metallen får reflexer. Anropas en gång
 * med spelets renderer, eftersom texturerna ritas på en canvas.
 */
export function applySurfaceDetail(renderer) {
  const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const uef = createPanelTextures({ seed: 7 });
  const cybran = createPanelTextures({ seed: 13, cut: true });
  for (const [material, textures] of [[COMBINED.uef, uef], [COMBINED.cybran, cybran], [MATERIALS.exhaustGlow], [MATERIALS.coilGlow]]) {
    material.envMap = environment;
    material.envMapIntensity = 0.7;
    material.userData.envMap = environment;
    if (textures) {
      material.map = textures.map;
      material.bumpScale = 1.2;
      material.userData.bump = textures.bump;
      material.bumpMap = textures.bump;
    }
    material.needsUpdate = true;
  }
  WRECK_MATERIAL.envMap = environment;
  WRECK_MATERIAL.envMapIntensity = 0.3;
  WRECK_MATERIAL.needsUpdate = true;
}

/** Trådmodell för byggnader under uppbyggnad (FA:s "wireframe" som fylls i). */
export const BUILD_WIRE_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0x67e8f9, wireframe: true, transparent: true, opacity: 0.35, depthWrite: false,
});

/** Mörkt, matt material för vrak. */
export const WRECK_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 1, metalness: 0.2 });

/** Alla enheter utom commandern ritas mindre, så att Marshal och fabrikerna känns enorma. */
const UNIT_SCALE = 0.82;

/**
 * Modellskala per typ: T2-enheter är tydligt större än T1-enheterna med samma
 * roll, som i FA (t.ex. Hoplite mot Mantis, Mongoose mot Mech Marine).
 */
const MODEL_SCALE = {
  pillar: 1.1,
  mongoose: 1.35,
  riptide: 1.1,
  flapjack: 1.15,
  skyBoxer: 1.15,
  parashield: 1.15,
  rhino: 1.1,
  hoplite: 1.35,
  wagner: 1.3,
  viper: 1.2,
};

/** Färdiga modeller per typ; kopiorna delar geometri och material. */
const templates = new Map();

export function createModel(type) {
  if (!templates.has(type)) templates.set(type, buildModel(type));
  return templates.get(type).clone();
}

function buildModel(type) {
  const group = new THREE.Group();
  group.add(...MODELS[type]());
  const isUnit = type in units && type !== 'acu';
  group.scale.setScalar((MODEL_SCALE[type] ?? 1) * (isUnit ? UNIT_SCALE : 1));
  group.traverse((o) => { o.castShadow = o.receiveShadow = Boolean(o.isMesh); });
  return group;
}

const ghostMaterials = {
  ok: new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.45, depthWrite: false }),
  bad: new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.45, depthWrite: false }),
  queued: new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.3, depthWrite: false }),
};

/** Halvgenomskinlig kopia av en modell. `state`: 'ok' | 'bad' | 'queued'. */
export function createGhost(type, state = 'ok') {
  const ghost = createModel(type);
  setGhostState(ghost, state);
  return ghost;
}

export function setGhostState(ghost, state) {
  if (ghost.userData.ghostState === state) return;
  ghost.userData.ghostState = state;
  ghost.traverse((o) => {
    if (!o.isMesh) return;
    o.material = ghostMaterials[state];
    o.castShadow = false;
  });
}

/** Marshals glöd: utblåsen när den bygger och kanonspolarna runt varje skott (0–1). */
export function setMarshalGlow(exhaust, coils) {
  MATERIALS.exhaustGlow.emissiveIntensity = 0.7 + 1.1 * exhaust;
  MATERIALS.coilGlow.emissiveIntensity = 0.6 + 1.6 * coils;
}
