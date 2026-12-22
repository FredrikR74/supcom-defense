import { MATERIALS, createKit, namedGroup } from './modelParts.js';

/**
 * Marshal, spelets commander (egen design): V-formad överkropp på breda ben,
 * smal hjälm med svept kam bakom en hög krage, skiktad sköldaxel och byggklo
 * till vänster, spolkanon till höger, och en öppen reaktor med fyra
 * bakåtsvepta utblås på ryggen.
 *
 * Delar: 'torso', 'gun' (kanonarmen, för rekylen) och per sida 'leg', 'shin'
 * och 'foot' (+ 'L'/'R'). Se poseBiped i models.js.
 */

/** Kanonens mynning i modellen ([x, y, z]), för mynningsblixten. */
export const MARSHAL_MUZZLE = [-0.8, 1.72, 1.55];

const HIP = [0.36, 1.45, 0];
/** Knä och vrist relativt höften (utåt räknas från mitten). */
const KNEE = [0.1, -0.52, 0.09];
const ANKLE = [0.13, -1.2, -0.02];
const TORSO_Y = 1.56;

const mirror = (q, profile) => profile.map(([x, y]) => [q * x, y]);

function leg(key, q) {
  const { iron, charcoal, olive, ochre, amberGlow, steelLight } = MATERIALS;
  const thigh = createKit();
  thigh.round(iron, 0.15, 0.15, 0.3, 0, 0, 0, 12, 0, 0, Math.PI / 2);
  thigh.bar(charcoal, [0, 0.04, 0], [q * KNEE[0], KNEE[1], KNEE[2]], 0.27);
  thigh.bar(olive, [q * 0.02, 0, 0.13], [q * 0.09, -0.4, 0.2], 0.23);
  thigh.bar(olive, [q * 0.15, -0.02, 0], [q * 0.22, -0.4, 0.06], 0.13);
  thigh.block(iron, 0.17, 0.02, 0.05, q * 0.06, -0.2, 0.275);
  thigh.block(iron, 0.17, 0.02, 0.05, q * 0.065, -0.25, 0.285);
  thigh.bar(steelLight, [-q * 0.04, -0.08, -0.16], [q * 0.06, -0.46, -0.1], 0.05, true);

  const shin = createKit();
  shin.round(iron, 0.14, 0.14, 0.36, 0, 0, 0, 12, 0, 0, Math.PI / 2);
  shin.round(steelLight, 0.07, 0.07, 0.39, 0, 0, 0, 8, 0, 0, Math.PI / 2);
  shin.side(charcoal, [[-0.13, -0.06], [0.13, -0.06], [0.15, -0.3], [0.05, -0.7], [-0.24, -0.7], [-0.36, -0.36], [-0.24, -0.08]], 0.28);
  shin.side(olive, [[0.08, -0.1], [0.19, -0.04], [0.28, -0.3], [0.14, -0.66], [0.04, -0.68]], 0.24);
  shin.side(ochre, [[0.09, -0.06], [0.24, 0], [0.18, 0.16], [0.06, 0.14]], 0.19); // knäskydd
  shin.block(amberGlow, 0.03, 0.2, 0.035, q * 0.15, -0.36, -0.08);
  shin.block(iron, 0.3, 0.03, 0.12, 0, -0.5, -0.17);
  for (const x of [-0.08, 0.08]) shin.bar(steelLight, [x, -0.12, -0.27], [x, -0.62, -0.27], 0.045, true); // hydraulik
  shin.block(charcoal, 0.2, 0.18, 0.04, 0, -0.36, -0.36);

  const foot = createKit();
  const y = -(HIP[1] + ANKLE[1]);
  foot.round(iron, 0.11, 0.11, 0.3, 0, 0, 0, 12, 0, 0, Math.PI / 2);
  foot.side(iron, [[-0.26, y], [0.44, y], [0.42, y + 0.07], [0.12, y + 0.22], [-0.2, y + 0.2]], 0.32);
  foot.side(olive, [[0.1, y + 0.09], [0.45, y + 0.04], [0.37, y + 0.14], [0.13, y + 0.27]], 0.25);
  for (const x of [-0.11, 0.11]) foot.side(charcoal, [[0.32, y], [0.54, y], [0.5, y + 0.07], [0.32, y + 0.1]], 0.13, x); // tår
  foot.side(charcoal, [[-0.38, y], [-0.2, y], [-0.18, y + 0.14], [-0.3, y + 0.1]], 0.2);

  const x = q * HIP[0];
  return [
    namedGroup(`leg${key}`, thigh.parts, x, HIP[1], HIP[2]),
    namedGroup(`shin${key}`, shin.parts, x + q * KNEE[0], HIP[1] + KNEE[1], KNEE[2]),
    namedGroup(`foot${key}`, foot.parts, x + q * ANKLE[0], HIP[1] + ANKLE[1], ANKLE[2]),
  ];
}

function body() {
  const { iron, charcoal, olive, ochre, steelLight, amberGlow, exhaustGlow } = MATERIALS;
  const k = createKit();
  // Bäcken och höftplåtar.
  k.block(iron, 0.52, 0.24, 0.36, 0, -0.1, 0);
  k.front(ochre, [[-0.1, 0], [0.1, 0], [0.07, -0.3], [0, -0.4], [-0.07, -0.3]], 0.05, 0, -0.04, 0.24, -0.1);
  k.front(charcoal, [[-0.16, 0.08], [0.16, 0.08], [0.12, -0.38], [0, -0.48], [-0.12, -0.38]], 0.05, 0, -0.06, -0.26, 0.14);
  k.both((q) => k.front(olive, mirror(q, [[-0.1, 0.08], [0.14, 0.08], [0.17, -0.2], [0.04, -0.34], [-0.09, -0.18]]), 0.06, q * 0.25, -0.07, 0.24, -0.2, q * 0.3));
  // Midja med stötdämpare.
  k.round(iron, 0.2, 0.24, 0.28, 0, 0.1, 0, 10);
  for (const y of [0.04, 0.12, 0.2]) k.round(charcoal, 0.24, 0.24, 0.035, 0, y, 0, 10);
  k.both((q) => k.bar(steelLight, [q * 0.17, -0.02, 0.12], [q * 0.27, 0.3, 0.17], 0.06, true));
  // Bålen: V-form i kolstål med två bröstplåtar.
  k.front(charcoal, [[-0.25, 0.2], [0.25, 0.2], [0.64, 0.64], [0.58, 0.92], [-0.58, 0.92], [-0.64, 0.64]], 0.56);
  k.both((q) => {
    k.front(olive, mirror(q, [[0.07, 0.32], [0.27, 0.32], [0.58, 0.67], [0.5, 0.87], [0.13, 0.84], [0.07, 0.64]]), 0.1, 0, -0.02, 0.36, -0.12);
    for (let i = 0; i < 3; i++) k.block(amberGlow, 0.17, 0.028, 0.03, q * 0.33, 0.55 + i * 0.07, 0.36 - i * 0.008, 0, 0, q * 0.24);
    k.block(iron, 0.16, 0.05, 0.05, q * 0.36, 0.8, 0.325, -0.12); // luftintag
    k.block(iron, 0.05, 0.24, 0.3, q * 0.47, 0.5, -0.02, 0, 0, -q * 0.72);
  });
  k.front(ochre, [[-0.045, 0.24], [0.045, 0.24], [0.05, 0.72], [0, 0.82], [-0.05, 0.72]], 0.08, 0, -0.02, 0.42, -0.12);
  // Kragen står fritt runt hjälmen.
  k.both((q) => {
    k.front(charcoal, mirror(q, [[0.2, 0], [0.42, 0.02], [0.5, 0.28], [0.36, 0.3], [0.24, 0.12]]), 0.07, 0, 0.88, 0.22, -0.2);
    k.side(charcoal, [[-0.3, 0.88], [0.18, 0.88], [0.22, 1.1], [-0.36, 1.2]], 0.06, q * 0.4);
    k.side(ochre, [[-0.3, 1.14], [0.18, 1.06], [0.2, 1.1], [-0.33, 1.18]], 0.07, q * 0.4);
  });
  // Hjälmen, höjd ur kragen.
  k.round(iron, 0.11, 0.15, 0.2, 0, 0.98, 0.02, 8);
  k.side(olive, [[-0.16, 1.05], [0.14, 1.03], [0.28, 1.09], [0.26, 1.2], [0.12, 1.35], [-0.12, 1.35], [-0.23, 1.21]], 0.25, 0, 0, 0.03);
  k.front(charcoal, [[-0.09, 0.14], [0.09, 0.14], [0.07, 0.02], [0, -0.06], [-0.07, 0.02]], 0.08, 0, 1.04, 0.31, -0.1);
  k.both((q) => {
    k.block(amberGlow, 0.13, 0.04, 0.05, q * 0.066, 1.215, 0.29, 0, q * 0.25, q * 0.22);
    k.side(charcoal, [[-0.2, 1.11], [0.16, 1.13], [0.1, 1.25], [-0.34, 1.35]], 0.04, q * 0.145, 0, 0.01);
  });
  k.side(ochre, [[0.2, 1.3], [0.1, 1.41], [-0.3, 1.6], [-0.54, 1.58], [-0.2, 1.3]], 0.045, 0, 0, 0.01);
  // Ryggen: reaktor i en bur, kylflänsar och fyra utblås.
  k.block(charcoal, 0.78, 0.6, 0.24, 0, 0.6, -0.4);
  k.block(iron, 0.4, 0.44, 0.06, 0, 0.56, -0.52);
  k.block(exhaustGlow, 0.3, 0.34, 0.05, 0, 0.56, -0.54);
  for (let i = -2; i <= 2; i++) k.block(steelLight, 0.03, 0.42, 0.05, i * 0.08, 0.56, -0.575);
  k.block(ochre, 0.5, 0.045, 0.05, 0, 0.84, -0.53);
  k.both((q) => {
    k.block(olive, 0.14, 0.46, 0.1, q * 0.31, 0.58, -0.53, 0.1);
    k.bar(steelLight, [q * 0.25, 0.34, -0.5], [q * 0.18, 0.12, -0.2], 0.05, true);
    for (const [o, length] of [[0.17, 0.52], [0.35, 0.34]]) {
      const from = [q * o, 0.76, -0.4];
      const to = [q * (o + 0.08), 0.84 + length, -0.6 - length * 0.45];
      const at = (t) => from.map((v, i) => v + (to[i] - v) * t);
      k.bar(charcoal, from, to, 0.13);
      k.bar(steelLight, at(0.35), at(0.42), 0.155);
      k.bar(iron, at(0.82), at(1), 0.15);
      k.bar(exhaustGlow, at(0.99), at(1.03), 0.1);
    }
  });

  // Vänster axel: tre överlappande sköldplåtar.
  const shield = createKit();
  shield.round(iron, 0.16, 0.16, 0.4, -0.2, 0, 0, 12, 0, 0, Math.PI / 2);
  shield.side(charcoal, [[-0.44, -0.3], [0.42, -0.24], [0.54, 0.16], [0.36, 0.46], [-0.3, 0.5], [-0.52, 0.2]], 0.1, 0.07);
  shield.side(olive, [[-0.48, -0.02], [0.44, 0.02], [0.57, 0.28], [0.33, 0.56], [-0.34, 0.62], [-0.58, 0.32]], 0.09, 0.17);
  shield.side(olive, [[-0.34, -0.54], [-0.02, -0.74], [0.3, -0.48], [0.4, -0.08], [-0.4, -0.1]], 0.07, 0.14);
  shield.side(ochre, [[-0.32, 0.12], [-0.19, 0.12], [0.2, 0.47], [0.07, 0.49]], 0.03, 0.225);
  shield.side(ochre, [[-0.08, 0.12], [0, 0.12], [0.34, 0.42], [0.28, 0.46]], 0.03, 0.225);
  shield.block(amberGlow, 0.03, 0.04, 0.26, 0.185, -0.24, 0);
  shield.block(charcoal, 0.24, 0.06, 0.5, -0.04, 0.44, 0, 0, 0, -0.15);
  for (const [z, y] of [[-0.42, 0.28], [0.42, 0.26], [-0.26, -0.18], [0.26, -0.18]]) shield.block(steelLight, 0.03, 0.04, 0.04, 0.22, y, z);
  k.group(shield, 0.86, 0.7, 0, 0, 0.1, 0.1);

  // Vänster arm: byggklo med tre fingrar runt en glödande kärna.
  const claw = createKit();
  claw.bar(iron, [0, 0, 0], [0.06, -0.42, -0.04], 0.18);
  claw.round(iron, 0.13, 0.13, 0.3, 0.06, -0.44, -0.08, 12, 0, 0, Math.PI / 2);
  claw.side(charcoal, [[-0.24, -0.62], [0.34, -0.6], [0.42, -0.46], [0.3, -0.3], [-0.2, -0.3]], 0.26, 0.06);
  claw.side(olive, [[-0.16, -0.32], [0.26, -0.32], [0.2, -0.23], [-0.1, -0.23]], 0.2, 0.06);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
    const at = (r, z) => [0.06 + Math.cos(a) * r, -0.46 + Math.sin(a) * r, z];
    claw.bar(iron, at(0.1, 0.36), at(0.19, 0.54), 0.07);
    claw.bar(steelLight, at(0.19, 0.54), at(0.05, 0.78), 0.05);
  }
  claw.round(amberGlow, 0.06, 0.08, 0.2, 0.06, -0.46, 0.46, 10, Math.PI / 2);
  k.group(claw, 0.68, 0.62, 0.04, -0.1, 0.04, 0.06);

  // Höger axel.
  const pauldron = createKit();
  pauldron.round(iron, 0.16, 0.16, 0.36, 0.18, 0, 0, 12, 0, 0, Math.PI / 2);
  pauldron.side(olive, [[-0.34, -0.14], [0.32, -0.14], [0.42, 0.1], [0.22, 0.32], [-0.24, 0.34], [-0.44, 0.12]], 0.34, -0.06);
  pauldron.side(charcoal, [[-0.26, 0.32], [0.2, 0.3], [-0.1, 0.48], [-0.46, 0.52]], 0.22, -0.08);
  pauldron.block(ochre, 0.03, 0.06, 0.4, -0.245, 0.08, 0);
  pauldron.block(iron, 0.03, 0.03, 0.3, -0.245, -0.04, 0);
  k.group(pauldron, -0.82, 0.74, 0, 0, 0, 0.1);
  return k.parts;
}

/** Högerarmen med spolkanonen; origo i axeln. */
function cannon() {
  const { iron, charcoal, olive, ochre, steelLight, amberGlow, coilGlow } = MATERIALS;
  const k = createKit();
  k.bar(iron, [0, 0, 0], [-0.06, -0.4, -0.1], 0.2);
  k.side(charcoal, [[-0.48, -0.62], [0.36, -0.66], [0.48, -0.5], [0.36, -0.26], [-0.34, -0.24], [-0.54, -0.4]], 0.34, -0.08);
  k.side(olive, [[-0.3, -0.25], [0.4, -0.27], [0.6, -0.38], [0.58, -0.3], [0.3, -0.16], [-0.26, -0.16]], 0.26, -0.08);
  k.side(olive, [[-0.3, -0.54], [0.26, -0.56], [0.32, -0.46], [0.22, -0.36], [-0.26, -0.36]], 0.03, -0.26);
  for (let i = 0; i < 4; i++) k.block(amberGlow, 0.03, 0.03, 0.05, -0.28, -0.46, -0.18 + i * 0.12);
  k.round(iron, 0.1, 0.1, 1.0, -0.08, -0.46, 0.9, 12, Math.PI / 2);
  k.side(charcoal, [[0.44, -0.37], [1.12, -0.35], [1.04, -0.27], [0.44, -0.24]], 0.13, -0.08);
  k.side(charcoal, [[0.44, -0.62], [0.92, -0.58], [1.06, -0.55], [0.44, -0.53]], 0.11, -0.08);
  for (const z of [0.6, 0.77, 0.94]) {
    k.round(ochre, 0.128, 0.128, 0.05, -0.08, -0.46, z, 12, Math.PI / 2);
    k.round(coilGlow, 0.118, 0.118, 0.045, -0.08, -0.46, z + 0.055, 12, Math.PI / 2);
  }
  k.side(steelLight, [[1.22, -0.58], [1.46, -0.55], [1.46, -0.37], [1.22, -0.34]], 0.22, -0.08);
  for (const z of [1.29, 1.37]) k.block(iron, 0.25, 0.1, 0.03, -0.08, -0.46, z);
  k.round(coilGlow, 0.065, 0.065, 0.03, -0.08, -0.46, 1.48, 12, Math.PI / 2);
  k.round(iron, 0.17, 0.17, 0.22, -0.08, -0.66, -0.16, 12, 0, 0, Math.PI / 2); // ammunitionstrumma
  k.round(ochre, 0.08, 0.08, 0.24, -0.08, -0.66, -0.16, 8, 0, 0, Math.PI / 2);
  return k.parts;
}

export function marshal() {
  return [
    ...leg('R', -1),
    ...leg('L', 1),
    namedGroup('torso', body(), 0, TORSO_Y, 0),
    namedGroup('gun', cannon(), -0.74, TORSO_Y + 0.62, 0),
  ];
}
