import { MATERIALS, createKit, mergeByMaterial, namedGroup, gunBarrel, padDetails } from './modelParts.js';

/**
 * Spelarens byggnader (egen design): sotigt stål, sluttande pansar, små gula
 * fönster och lagfärg bara på små fält. Högre tech-nivåer är högre och tyngre.
 * Origo på marken i mitten, framsidan mot +z.
 */
const M = MATERIALS;
const TAU = Math.PI * 2;

/** Grundplatta med sidan `size` och kantdetaljer. */
function pad(k, size, h = 0.2, light = M.amberGlow) {
  k.block(M.steelDark, size, h, size, 0, h / 2, 0);
  k.parts.push(...padDetails(size, h, light));
}

/** Eldrör i byggnadernas toner. */
const barrel = (k, a, b, t) => k.parts.push(...gunBarrel(a, b, t, { barrel: M.iron, sleeve: M.steelDark, glow: M.amberGlow }));

function factoryParts() {
  const k = createKit();
  pad(k, 4, 0.2);
  // Hallen baktill med en sluttande port mot byggplatsen.
  k.side(M.steel, [[-1.9, 0.2], [-0.35, 0.2], [-0.6, 1.45], [-1.0, 1.85], [-1.9, 1.85]], 2.1);
  k.block(M.iron, 1.6, 1.05, 0.08, 0, 0.74, -0.43, -0.2);
  for (let i = 0; i < 5; i++) k.block(M.steelDark, 1.5, 0.05, 0.06, 0, 0.36 + i * 0.19, -0.33 - i * 0.038, -0.2);
  k.windows(9, 0, 1.4, -0.555, 0.17);
  k.block(M.teamPanel, 1.3, 0.09, 0.04, 0, 1.62, -0.755, -0.78);
  // Byggplatsen: mörkt golv, räls och varningsränder.
  k.block(M.iron, 1.9, 0.05, 2.25, 0, 0.22, 0.8);
  for (let z = -0.1; z < 1.9; z += 0.3) k.block(M.steelDark, 1.55, 0.02, 0.07, 0, 0.255, z);
  k.both((q) => {
    k.block(M.steelLight, 0.09, 0.1, 2.25, q * 0.86, 0.28, 0.8);
    for (const z of [0, 0.6, 1.2, 1.8]) k.block(M.amberGlow, 0.05, 0.05, 0.05, q * 0.98, 0.29, z);
  });
  for (let i = -4; i <= 4; i++) k.block(M.hazard, 0.08, 0.015, 0.18, i * 0.19, 0.255, 1.82, 0, 0.5);
  // Höger: långt sluttande block som växer till ett kontrolltorn.
  k.side(M.steel, [[-1.9, 0.2], [1.85, 0.2], [1.65, 0.95], [-0.35, 1.25], [-0.55, 2.35], [-1.8, 2.35]], 0.86, 1.5);
  k.side(M.steelLight, [[-1.72, 2.35], [-0.5, 2.35], [-0.38, 2.5], [-0.6, 2.76], [-1.6, 2.76]], 0.78, 1.5);
  k.windows(6, 1.5, 2.46, -0.4, 0.11);
  k.windows(8, 1.9, 2.5, -1.05, 0.13, 'z');
  k.windows(9, 1.945, 0.95, -0.1, 0.17, 'z');
  k.block(M.teamPanel, 0.03, 0.1, 2.0, 1.945, 0.68, 0.3);
  for (const z of [1.25, 0.8, 0.35]) {
    k.block(M.steelDark, 0.56, 0.1, 0.3, 1.5, 1.2 - z * 0.15, z, 0.15);
    for (const o of [-0.06, 0.06]) k.block(M.iron, 0.46, 0.03, 0.04, 1.5, 1.255 - (z + o) * 0.15, z + o, 0.15);
  }
  k.ladder(1.2, 1.3, 2.3, -0.43);
  k.bar(M.iron, [1.72, 2.74, -1.4], [1.72, 3.5, -1.4], 0.04, true);
  k.bar(M.iron, [1.58, 3.25, -1.4], [1.86, 3.25, -1.4], 0.025);
  k.block(M.amberGlow, 0.06, 0.06, 0.06, 1.72, 3.52, -1.4);
  // Vänster: lågt förråd med tankar och rör.
  k.side(M.steel, [[-1.9, 0.2], [1.85, 0.2], [1.6, 0.68], [-0.4, 0.8], [-0.6, 1.4], [-1.9, 1.4]], 0.84, -1.5);
  for (const z of [1.15, 0.6, 0.05]) {
    k.round(M.steelDark, 0.24, 0.24, 0.34, -1.5, 0.86, z, 12);
    k.round(M.steelLight, 0.12, 0.24, 0.07, -1.5, 1.06, z, 12);
    k.bar(M.iron, [-1.3, 0.88, z], [-1.12, 0.6, z], 0.05, true);
  }
  k.block(M.teamPanel, 0.03, 0.1, 1.6, -1.935, 0.55, 0.3);
  k.windows(5, -1.935, 1.15, -1.25, 0.16, 'z');
  // Skorstenar över hallen.
  for (const x of [-0.72, -0.3, 0.12]) {
    k.round(M.steelDark, 0.12, 0.17, 0.8, x, 2.2, -1.5, 12);
    k.round(M.steelLight, 0.15, 0.15, 0.05, x, 2.3, -1.5, 12);
    k.round(M.iron, 0.135, 0.135, 0.08, x, 2.62, -1.5, 12);
  }
  k.block(M.steelDark, 0.5, 0.16, 0.5, 0.65, 1.92, -1.4);
  // Travers över byggplatsen.
  k.both((q) => {
    k.bar(M.steelDark, [q * 1.04, 0.2, 1.05], [q * 1.04, 1.85, 1.05], 0.15);
    k.bar(M.steelDark, [q * 1.04, 1.8, 1.05], [q * 0.9, 1.5, -0.62], 0.1);
    k.bar(M.iron, [q * 1.04, 1.0, 1.05], [q * 1.02, 1.6, 0.5], 0.06);
  });
  k.block(M.steel, 2.35, 0.2, 0.28, 0, 1.9, 1.05);
  k.block(M.teamPanel, 1.1, 0.08, 0.03, 0, 1.9, 1.2);
  k.both((q) => { for (const o of [0.72, 0.84, 0.96]) k.block(M.hazard, 0.05, 0.19, 0.02, q * o, 1.9, 1.195, 0, 0, 0.4); });
  k.block(M.steelDark, 0.36, 0.22, 0.34, -0.3, 1.72, 1.05);
  k.bar(M.iron, [-0.3, 1.64, 1.05], [-0.3, 1.12, 1.05], 0.06);
  k.block(M.amberGlow, 0.11, 0.09, 0.11, -0.3, 1.08, 1.05);
  return k.parts;
}

function extractorParts() {
  const k = createKit();
  k.round(M.steelDark, 0.88, 0.96, 0.2, 0, 0.1, 0, 6);
  k.round(M.iron, 0.6, 0.6, 0.04, 0, 0.22, 0, 12);
  k.round(M.massGlow, 0.36, 0.42, 0.1, 0, 0.27, 0, 12);
  k.round(M.steelDark, 0.24, 0.32, 0.26, 0, 0.42, 0, 12);
  k.round(M.iron, 0.17, 0.17, 0.95, 0, 0.92, 0, 12);
  for (const y of [0.72, 0.9, 1.08]) k.round(M.steelLight, 0.22, 0.22, 0.05, 0, y, 0, 12);
  k.both((q) => {
    k.side(M.steel, [[-0.46, 0.18], [0.46, 0.18], [0.28, 1.34], [-0.28, 1.34]], 0.22, q * 0.5);
    k.side(M.steelDark, [[-0.3, 0.3], [0.3, 0.3], [0.2, 0.95], [-0.2, 0.95]], 0.04, q * 0.625);
    k.block(M.teamPanel, 0.02, 0.22, 0.16, q * 0.65, 0.66, 0);
    k.windows(3, q * 0.625, 1.12, 0, 0.12, 'z', M.massGlow);
    k.bar(M.iron, [0, 1.3, q * 0.28], [0, 0.22, q * 0.72], 0.08, true);
    k.bar(M.steelLight, [0, 1.3, q * 0.28], [0, 0.85, q * 0.46], 0.11, true);
    k.bar(M.iron, [q * 0.3, 0.3, 0.45], [q * 0.2, 0.42, 0.2], 0.06, true);
  });
  k.block(M.steel, 1.28, 0.26, 0.64, 0, 1.44, 0);
  k.block(M.steelDark, 0.46, 0.2, 0.46, 0, 1.65, 0);
  k.round(M.massGlow, 0.13, 0.13, 0.05, 0, 1.76, 0, 10);
  k.ladder(0.42, 0.25, 1.3, 0.4);
  return k.parts;
}

function extractorT2Parts() {
  const k = createKit();
  // En andra press ovanpå, med sidokolvar.
  k.both((q) => {
    k.side(M.steel, [[-0.26, 1.56], [0.26, 1.56], [0.18, 2.1], [-0.18, 2.1]], 0.16, q * 0.42);
    k.block(M.teamPanel, 0.02, 0.14, 0.14, q * 0.515, 1.84, 0);
    k.round(M.steelDark, 0.13, 0.15, 0.7, 0, 0.5, q * 0.76, 10);
    k.round(M.steelLight, 0.08, 0.08, 0.5, 0, 1.0, q * 0.76, 10);
    k.block(M.steelDark, 0.24, 0.12, 0.34, 0, 1.28, q * 0.62);
  });
  k.block(M.steel, 1.05, 0.2, 0.5, 0, 2.18, 0);
  k.round(M.steelDark, 0.2, 0.26, 0.16, 0, 2.35, 0, 10);
  k.round(M.massGlow, 0.13, 0.13, 0.05, 0, 2.45, 0, 10);
  return k.parts;
}

function extractorT3Parts() {
  const k = createKit();
  // Glödande krans runt foten, fyra strävor och en krona.
  k.round(M.massGlow, 0.93, 0.93, 0.05, 0, 0.215, 0, 6);
  k.round(M.steelDark, 0.86, 0.9, 0.08, 0, 0.23, 0, 6);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    k.side(M.steelDark, [[0.62, 0.2], [0.98, 0.2], [0.9, 0.9], [0.62, 1.7], [0.54, 1.7]], 0.14, 0, 0, 0, a);
    k.block(M.massGlow, 0.05, 0.2, 0.05, Math.sin(a) * 0.92, 0.85, Math.cos(a) * 0.92);
  }
  k.block(M.steelLight, 0.62, 0.16, 0.4, 0, 2.54, 0);
  k.both((q) => k.bar(M.steelDark, [q * 0.28, 2.55, 0], [q * 0.42, 2.92, 0], 0.09));
  k.round(M.massGlow, 0.1, 0.16, 0.22, 0, 2.72, 0, 8);
  return k.parts;
}

export const buildings = {
  /**
   * Kärnan som ska försvaras: fyra lutande pyloner runt en glödande platta,
   * förenade av en tung krans med en emitter i mitten.
   */
  core() {
    const k = createKit();
    pad(k, 4, 0.3, M.glow);
    k.round(M.steel, 1.5, 1.65, 0.2, 0, 0.38, 0, 8, 0, Math.PI / 8);
    k.round(M.iron, 1.2, 1.25, 0.1, 0, 0.51, 0, 24);
    k.round(M.glow, 1.0, 1.0, 0.04, 0, 0.57, 0, 24);
    k.round(M.steelDark, 0.5, 0.5, 0.03, 0, 0.59, 0, 24);
    k.round(M.glow, 0.42, 0.42, 0.03, 0, 0.605, 0, 24);
    k.side(M.steel, [[1.3, 0.3], [1.98, 0.3], [1.9, 0.36], [1.4, 0.5]], 1.0);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const p = createKit();
      p.side(M.steel, [[1.5, 0.25], [2.4, 0.25], [2.3, 1.1], [1.75, 2.7], [1.35, 3.1], [1.15, 2.9], [1.6, 1.5]], 0.6);
      p.side(M.steelDark, [[2.2, 0.25], [2.5, 0.25], [2.42, 1.0], [2.1, 1.7], [2.05, 1.4]], 0.36);
      p.block(M.teamPanel, 0.62, 0.5, 0.16, 0, 1.75, 1.92, -0.33);
      p.both((q) => {
        p.windows(3, q * 0.315, 1.1, 2.02, 0.13, 'z');
        p.block(M.glow, 0.03, 0.55, 0.05, q * 0.315, 2.1, 1.66, -0.33);
      });
      p.block(M.glow, 0.24, 0.5, 0.04, 0, 1.55, 1.56, -0.02);
      p.bar(M.steelDark, [0, 2.8, 1.3], [0, 2.68, 0.5], 0.2);
      p.block(M.amberGlow, 0.08, 0.08, 0.08, 0, 3.14, 1.36);
      k.group(p, 0, 0, 0, 0, a);
    }
    k.round(M.steelDark, 0.62, 0.5, 0.3, 0, 2.7, 0, 8, 0, Math.PI / 8);
    k.round(M.steelLight, 0.4, 0.6, 0.16, 0, 2.93, 0, 8, 0, Math.PI / 8);
    k.round(M.glow, 0.32, 0.16, 0.2, 0, 2.46, 0, 12);
    k.round(M.glow, 0.05, 0.05, 1.8, 0, 1.5, 0, 8);
    return mergeByMaterial(k.parts);
  },

  /** Landfabrik: öppen byggplats med travers mellan ett förråd och ett kontrolltorn. */
  landFactory: () => mergeByMaterial(factoryParts()),

  /** T2-fabriken: högre torn med radar, en andra travers och pansarkjolar. */
  landFactoryT2() {
    const k = createKit();
    k.side(M.steel, [[-1.6, 2.76], [-0.75, 2.76], [-0.9, 3.5], [-1.5, 3.5]], 0.66, 1.5);
    k.side(M.steelLight, [[-1.55, 3.5], [-0.8, 3.5], [-0.7, 3.62], [-0.9, 3.84], [-1.45, 3.84]], 0.74, 1.5);
    k.windows(6, 1.5, 3.6, -0.7, 0.1);
    k.block(M.teamPanel, 0.03, 0.3, 0.4, 1.85, 3.1, -1.2);
    k.bar(M.iron, [1.5, 3.84, -1.2], [1.5, 4.1, -1.2], 0.07, true);
    k.front(M.steelDark, [[-0.4, 0], [0.4, 0], [0.34, 0.26], [-0.34, 0.26]], 0.07, 1.5, 4.08, -1.15, -0.25);
    k.both((q) => {
      k.bar(M.steelDark, [q * 1.04, 0.2, 1.72], [q * 1.04, 1.62, 1.72], 0.14);
      k.side(M.steelDark, [[-1.2, 0.2], [1.6, 0.2], [1.45, 0.52], [-1.05, 0.52]], 0.07, q * 1.965);
      for (const z of [-0.7, 0.2, 1.1]) k.block(M.steelLight, 0.05, 0.05, 0.05, q * 2.01, 0.4, z);
    });
    k.block(M.steel, 2.3, 0.17, 0.24, 0, 1.68, 1.72);
    k.block(M.teamPanel, 0.9, 0.07, 0.03, 0, 1.68, 1.85);
    k.block(M.steelDark, 0.3, 0.18, 0.28, 0.35, 1.53, 1.72);
    k.bar(M.iron, [0.35, 1.45, 1.72], [0.35, 1.0, 1.72], 0.05);
    k.block(M.amberGlow, 0.1, 0.08, 0.1, 0.35, 0.96, 1.72);
    // Tyngre tak på hallen och förrådet.
    k.side(M.steelDark, [[-1.85, 1.4], [-0.7, 1.4], [-0.85, 1.95], [-1.85, 1.95]], 0.7, -1.5);
    k.windows(5, -1.5, 1.68, -0.74, 0.12);
    k.block(M.steelLight, 0.5, 0.1, 0.8, -1.5, 2.0, -1.38);
    return mergeByMaterial([...factoryParts(), ...k.parts]);
  },

  /** Massutvinnare: en tung press som stampar borren i marken. */
  massExtractor: () => mergeByMaterial(extractorParts()),
  massExtractorT2: () => mergeByMaterial([...extractorParts(), ...extractorT2Parts()]),
  massExtractorT3: () => mergeByMaterial([...extractorParts(), ...extractorT2Parts(), ...extractorT3Parts()]),

  /** Kraftverk: en reaktor inklämd mellan fyra strävpelare. */
  powerGenerator() {
    const k = createKit();
    pad(k, 1.85, 0.18, M.energyGlow);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      k.side(M.steel, [[0.28, 0.18], [0.98, 0.18], [0.9, 0.42], [0.54, 1.3], [0.34, 1.4]], 0.3, 0, 0, 0, a);
      k.side(M.steelDark, [[0.84, 0.18], [1.05, 0.18], [0.98, 0.46], [0.76, 0.86]], 0.18, 0, 0, 0, a);
      const b = (i * Math.PI) / 2;
      k.block(M.energyGlow, 0.24, 0.42, 0.04, Math.sin(b) * 0.46, 0.72, Math.cos(b) * 0.46, 0, b);
      for (const y of [0.6, 0.72, 0.84]) k.block(M.iron, 0.27, 0.03, 0.05, Math.sin(b) * 0.48, y, Math.cos(b) * 0.48, 0, b);
      k.block(M.teamPanel, 0.36, 0.09, 0.03, Math.sin(b) * 0.935, 0.09, Math.cos(b) * 0.935, 0, b);
    }
    k.round(M.steelDark, 0.4, 0.48, 1.0, 0, 0.66, 0, 12);
    k.round(M.energyGlow, 0.42, 0.42, 0.05, 0, 1.16, 0, 12);
    k.round(M.steel, 0.3, 0.45, 0.32, 0, 1.34, 0, 12);
    k.round(M.iron, 0.26, 0.29, 0.18, 0, 1.58, 0, 12);
    k.round(M.energyGlow, 0.2, 0.2, 0.03, 0, 1.675, 0, 12);
    k.both((q) => k.bar(M.iron, [q * 0.84, 0.26, 0.2], [q * 0.36, 0.42, 0.1], 0.1, true));
    return mergeByMaterial(k.parts);
  },

  /** T2-kraftverk: bred reaktor med åtta strävor och kyltorn i hörnen. */
  powerGeneratorT2() {
    const k = createKit();
    pad(k, 2.9, 0.24, M.energyGlow);
    k.round(M.steelDark, 0.72, 0.88, 1.3, 0, 0.88, 0, 16);
    for (const y of [0.75, 1.02, 1.29]) k.round(M.energyGlow, 0.835 - (y - 0.75) * 0.13, 0.835 - (y - 0.75) * 0.13, 0.08, 0, y, 0, 16);
    k.round(M.steel, 0.5, 0.8, 0.42, 0, 1.72, 0, 16);
    k.round(M.iron, 0.42, 0.48, 0.24, 0, 2.03, 0, 16);
    k.round(M.energyGlow, 0.34, 0.34, 0.04, 0, 2.16, 0, 16);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const main = i % 2 === 0;
      k.side(M.steel, main
        ? [[0.55, 0.24], [1.4, 0.24], [1.3, 0.55], [0.86, 1.8], [0.62, 1.9]]
        : [[0.6, 0.24], [1.15, 0.24], [1.08, 0.5], [0.84, 1.4], [0.66, 1.45]], main ? 0.3 : 0.18, 0, 0, 0, a);
      if (main) k.block(M.teamPanel, 0.32, 0.26, 0.05, Math.sin(a) * 1.175, 0.95, Math.cos(a) * 1.175, 0, a);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.round(M.steel, 0.2, 0.28, 0.95, sx * 1.1, 0.7, sz * 1.1, 10);
      k.round(M.steelLight, 0.24, 0.24, 0.06, sx * 1.1, 0.85, sz * 1.1, 10);
      k.round(M.iron, 0.19, 0.21, 0.12, sx * 1.1, 1.22, sz * 1.1, 10);
      k.round(M.energyGlow, 0.14, 0.14, 0.03, sx * 1.1, 1.29, sz * 1.1, 10);
      k.bar(M.iron, [sx * 1.0, 0.9, sz * 1.0], [sx * 0.55, 1.1, sz * 0.55], 0.1, true);
    }
    return mergeByMaterial(k.parts);
  },

  /** Massfabrikator: två käftar som pressar ihop en glödande kub. */
  massFabricator() {
    const k = createKit();
    pad(k, 1.8, 0.2, M.massGlow);
    k.block(M.steelDark, 1.3, 0.3, 1.1, 0, 0.34, 0);
    k.block(M.massGlow, 0.44, 0.44, 0.44, 0, 0.88, 0, 0, Math.PI / 4);
    k.round(M.iron, 0.3, 0.42, 0.16, 0, 0.56, 0, 8);
    k.both((q) => {
      k.front(M.steel, [[0.42, 0.2], [0.86, 0.2], [0.82, 0.9], [0.5, 1.5], [0.2, 1.5], [0.2, 1.34], [0.46, 1.1]].map(([x, y]) => [q * x, y]), 0.8);
      k.block(M.teamPanel, 0.03, 0.3, 0.34, q * 0.855, 0.62, 0, 0, 0, q * 0.05);
      k.block(M.steelLight, 0.26, 0.08, 0.5, q * 0.35, 1.54, 0);
      k.bar(M.iron, [q * 0.72, 0.3, 0.5], [q * 0.4, 1.35, 0.42], 0.08, true);
      k.windows(4, 0, 0.36, q * 0.555, 0.18, 'x', M.massGlow);
    });
    k.round(M.iron, 0.13, 0.2, 0.2, 0, 1.3, 0, 8);
    return mergeByMaterial(k.parts);
  },

  /** Massförråd: fyra pansrade silor runt en central pump. */
  massStorage() {
    const k = createKit();
    pad(k, 1.8, 0.2, M.massGlow);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const [x, z] = [sx * 0.41, sz * 0.41];
      k.round(M.steel, 0.34, 0.38, 0.62, x, 0.5, z, 10);
      k.round(M.massGlow, 0.35, 0.35, 0.05, x, 0.84, z, 10);
      k.round(M.steelDark, 0.2, 0.35, 0.16, x, 0.94, z, 10);
      k.round(M.iron, 0.09, 0.09, 0.08, x, 1.05, z, 8);
      k.bar(M.iron, [x, 1.05, z], [sx * 0.08, 1.12, sz * 0.08], 0.06, true);
      k.block(M.teamPanel, 0.18, 0.2, 0.04, sx * 0.665, 0.52, sz * 0.665, 0, Math.atan2(sx, sz));
    }
    k.round(M.steelDark, 0.16, 0.22, 1.0, 0, 0.7, 0, 8);
    k.round(M.massGlow, 0.1, 0.1, 0.05, 0, 1.22, 0, 8);
    k.both((q) => {
      k.side(M.steelDark, [[-0.16, 0.2], [0.16, 0.2], [0.1, 0.72], [-0.1, 0.72]], 0.16, q * 0.76);
      k.block(M.steelDark, 0.24, 0.5, 0.14, 0, 0.45, q * 0.76);
    });
    return mergeByMaterial(k.parts);
  },

  /** Energiförråd: tre kondensatorer mellan tjocka ribbor. */
  energyStorage() {
    const k = createKit();
    pad(k, 1.8, 0.2, M.energyGlow);
    for (const z of [-0.5, 0, 0.5]) {
      k.round(M.steelDark, 0.21, 0.21, 1.02, 0, 0.62, z, 12, 0, 0, Math.PI / 2);
      for (const x of [-0.32, -0.11, 0.11, 0.32]) k.round(M.energyGlow, 0.225, 0.225, 0.05, x, 0.62, z, 12, 0, 0, Math.PI / 2);
    }
    k.both((q) => {
      k.side(M.steel, [[-0.8, 0.2], [0.8, 0.2], [0.7, 0.9], [0.45, 1.1], [-0.45, 1.1], [-0.7, 0.9]], 0.22, q * 0.64);
      k.block(M.teamPanel, 0.02, 0.12, 0.7, q * 0.76, 0.8, 0);
      k.windows(5, q * 0.76, 0.5, 0, 0.18, 'z', M.energyGlow);
    });
    k.block(M.steelDark, 1.1, 0.12, 0.3, 0, 1.12, 0);
    k.both((q) => {
      k.round(M.steelLight, 0.05, 0.08, 0.3, q * 0.34, 1.3, 0, 8);
      k.round(M.energyGlow, 0.07, 0.07, 0.07, q * 0.34, 1.48, 0, 8);
    });
    return mergeByMaterial(k.parts);
  },

  /** Mur: sluttande stålblock med pansarkrön; fungerar i alla riktningar. */
  wall() {
    const k = createKit();
    k.block(M.steelDark, 1.0, 0.24, 1.0, 0, 0.12, 0);
    k.round(M.steel, 0.56, 0.68, 0.72, 0, 0.58, 0, 4, 0, Math.PI / 4);
    k.block(M.steelDark, 0.92, 0.18, 0.92, 0, 1.0, 0);
    k.round(M.steelLight, 0.36, 0.56, 0.12, 0, 1.14, 0, 4, 0, Math.PI / 4);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      k.block(M.amberGlow, 0.22, 0.04, 0.03, Math.sin(a) * 0.465, 1.0, Math.cos(a) * 0.465, 0, a);
      k.block(M.steelDark, 0.2, 0.6, 0.1, Math.sin(a) * 0.43, 0.54, Math.cos(a) * 0.43, 0, a);
    }
    return mergeByMaterial(k.parts);
  },

  /** Kanontorn: lågt bunkertorn ('turret') med dubbla rör. */
  pointDefense() {
    const k = createKit();
    k.round(M.steelDark, 0.42, 0.52, 0.22, 0, 0.11, 0, 8, 0, Math.PI / 8);
    k.round(M.steel, 0.32, 0.41, 0.22, 0, 0.33, 0, 8, 0, Math.PI / 8);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      k.block(M.amberGlow, 0.13, 0.035, 0.03, Math.sin(a) * 0.45, 0.13, Math.cos(a) * 0.45, 0, a);
    }
    const t = createKit();
    t.side(M.steel, [[-0.31, 0], [0.2, 0], [0.34, 0.1], [0.22, 0.25], [-0.2, 0.29], [-0.36, 0.14]], 0.42);
    t.side(M.steelLight, [[-0.16, 0.27], [0.1, 0.25], [0.03, 0.33], [-0.13, 0.34]], 0.24);
    t.both((q) => {
      t.block(M.teamPanel, 0.02, 0.06, 0.24, q * 0.215, 0.15, -0.06);
      barrel(t, [q * 0.095, 0.12, 0.24], [q * 0.095, 0.12, 0.84], 0.065);
    });
    t.windows(3, 0, 0.215, 0.265, 0.07);
    t.block(M.iron, 0.28, 0.13, 0.07, 0, 0.14, -0.34);
    return [...mergeByMaterial(k.parts), namedGroup('turret', t.parts, 0, 0.45, 0)];
  },

  /** T2-kanontorn: tung bunker med tre rör och pansarplåtar. */
  pointDefenseT2() {
    const k = createKit();
    pad(k, 1.85, 0.18);
    k.round(M.steelDark, 0.76, 0.88, 0.3, 0, 0.33, 0, 8, 0, Math.PI / 8);
    k.round(M.steel, 0.56, 0.74, 0.36, 0, 0.65, 0, 8, 0, Math.PI / 8);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      k.side(M.steel, [[0.62, 0.18], [0.92, 0.18], [0.84, 0.5], [0.6, 0.76]], 0.34, 0, 0, 0, a);
      k.block(M.teamPanel, 0.2, 0.1, 0.03, Math.sin(a) * 0.885, 0.36, Math.cos(a) * 0.885, 0, a);
    }
    const t = createKit();
    t.side(M.steel, [[-0.56, 0], [0.36, 0], [0.6, 0.18], [0.4, 0.44], [-0.38, 0.52], [-0.64, 0.26]], 0.78);
    t.side(M.steelLight, [[-0.3, 0.49], [0.18, 0.45], [0.05, 0.6], [-0.26, 0.62]], 0.42);
    t.both((q) => {
      t.side(M.steelDark, [[-0.5, 0.06], [0.34, 0.06], [0.46, 0.2], [0.26, 0.36], [-0.4, 0.38]], 0.06, q * 0.42);
      t.block(M.teamPanel, 0.02, 0.09, 0.4, q * 0.46, 0.22, -0.06);
    });
    for (const [x, y] of [[-0.22, 0.17], [0.22, 0.17], [0, 0.27]]) barrel(t, [x, y, 0.42], [x, y, 1.32], 0.09);
    t.windows(4, 0, 0.42, 0.42, 0.09);
    t.block(M.iron, 0.5, 0.24, 0.12, 0, 0.26, -0.6);
    t.bar(M.iron, [-0.28, 0.5, -0.25], [-0.28, 0.9, -0.3], 0.02, true);
    return [...mergeByMaterial(k.parts), namedGroup('turret', t.parts, 0, 0.83, 0)];
  },

  /** T2-artilleri: sluttande lavett med ett enormt rör och rekylcylindrar. */
  artilleryT2() {
    const k = createKit();
    pad(k, 1.9, 0.22);
    k.round(M.steelDark, 0.74, 0.86, 0.34, 0, 0.39, 0, 8, 0, Math.PI / 8);
    k.round(M.iron, 0.64, 0.64, 0.08, 0, 0.6, 0, 16);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      k.side(M.steel, [[0.6, 0.22], [1.2, 0.22], [1.12, 0.38], [0.66, 0.58]], 0.24, 0, 0, 0, a);
    }
    const t = createKit();
    t.both((q) => {
      t.side(M.steel, [[-0.62, 0], [0.5, 0], [0.42, 0.3], [0.14, 0.72], [-0.2, 0.72], [-0.6, 0.36]], 0.18, q * 0.36);
      t.block(M.teamPanel, 0.02, 0.1, 0.42, q * 0.46, 0.22, -0.08);
      t.bar(M.steelLight, [q * 0.17, 0.2, -0.3], [q * 0.13, 0.86, 0.62], 0.07, true);
      t.windows(3, q * 0.46, 0.42, -0.1, 0.12, 'z');
    });
    t.block(M.steelDark, 0.6, 0.16, 0.9, 0, 0.08, -0.06);
    t.round(M.iron, 0.16, 0.16, 0.86, 0, 0.5, 0, 12, 0, 0, Math.PI / 2);
    t.block(M.steelDark, 0.42, 0.42, 0.56, 0, 0.4, -0.18, -0.72);
    barrel(t, [0, 0.52, 0.08], [0, 1.72, 1.45], 0.17);
    return [...mergeByMaterial(k.parts), namedGroup('turret', t.parts, 0, 0.64, 0)];
  },

  /** Sköldgenerator: tre klor runt en glödande pelare. */
  shieldGenerator() {
    const k = createKit();
    k.round(M.steelDark, 1.32, 1.46, 0.22, 0, 0.11, 0, 6);
    k.round(M.iron, 0.86, 0.86, 0.05, 0, 0.24, 0, 16);
    for (let i = 0; i < 3; i++) {
      const a = (i * TAU) / 3;
      const c = createKit();
      c.side(M.steel, [[0.48, 0.2], [1.24, 0.2], [1.14, 0.6], [0.6, 1.85], [0.46, 2.5], [0.32, 2.5], [0.38, 1.35]], 0.32);
      c.side(M.steelDark, [[1.0, 0.2], [1.34, 0.2], [1.24, 0.62], [0.94, 1.2]], 0.2);
      c.block(M.teamPanel, 0.34, 0.32, 0.06, 0, 1.35, 0.835, -0.41);
      c.block(M.amberGlow, 0.12, 0.5, 0.04, 0, 1.0, 0.37, -0.09);
      c.block(M.amberGlow, 0.07, 0.07, 0.07, 0, 2.53, 0.39);
      k.group(c, 0, 0, 0, 0, a);
      const b = a + Math.PI / 3;
      k.block(M.steel, 0.42, 0.36, 0.34, Math.sin(b) * 0.92, 0.38, Math.cos(b) * 0.92, 0, b);
      k.block(M.amberGlow, 0.24, 0.05, 0.03, Math.sin(b) * 1.1, 0.42, Math.cos(b) * 1.1, 0, b);
      k.bar(M.iron, [Math.sin(b) * 0.82, 0.5, Math.cos(b) * 0.82], [Math.sin(b) * 0.3, 0.7, Math.cos(b) * 0.3], 0.09, true);
    }
    k.round(M.steelDark, 0.3, 0.5, 0.66, 0, 0.56, 0, 12);
    k.round(M.amberGlow, 0.17, 0.17, 1.15, 0, 1.42, 0, 12);
    for (const y of [1.1, 1.4, 1.7]) k.round(M.iron, 0.25, 0.25, 0.07, 0, y, 0, 12);
    k.round(M.steelLight, 0.12, 0.26, 0.26, 0, 2.08, 0, 12);
    return mergeByMaterial(k.parts);
  },

  /** Radar: bred, bruten skärm på en fackverksmast. */
  radar() {
    const k = createKit();
    pad(k, 1.6, 0.18);
    k.side(M.steel, [[-0.6, 0.18], [0.6, 0.18], [0.44, 0.66], [-0.52, 0.66]], 1.06);
    k.windows(6, 0, 0.46, 0.53, 0.13);
    k.block(M.teamPanel, 0.03, 0.12, 0.6, 0.54, 0.42, 0);
    mast(k, 0.26, 0.66, 1.75);
    screen(k, 1.5, 1.78, 0.62);
    return mergeByMaterial(k.parts);
  },

  /** T2-radar: högre mast, dubbla skärmar och ett ställverk vid foten. */
  radarT2() {
    const k = createKit();
    pad(k, 1.8, 0.2);
    k.side(M.steel, [[-0.72, 0.2], [0.72, 0.2], [0.52, 0.9], [-0.62, 0.9]], 1.2);
    k.windows(7, 0, 0.66, 0.6, 0.13);
    k.both((q) => {
      k.side(M.steelDark, [[-0.4, 0.2], [0.4, 0.2], [0.3, 0.6], [-0.3, 0.6]], 0.18, q * 0.7);
      k.block(M.teamPanel, 0.02, 0.12, 0.36, q * 0.8, 0.42, 0);
    });
    mast(k, 0.3, 0.9, 2.5);
    screen(k, 1.75, 2.52, 0.78);
    screen(k, 0.95, 1.5, 0.4);
    k.bar(M.iron, [0, 3.2, 0], [0, 3.75, 0], 0.035, true);
    k.block(M.amberGlow, 0.07, 0.07, 0.07, 0, 3.77, 0);
    return mergeByMaterial(k.parts);
  },
};

/** Fackverksmast med halva bredden `r` från `y0` till `y1`. */
function mast(k, r, y0, y1) {
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const at = ([sx, sz], y) => {
    const w = r * (1 - 0.5 * ((y - y0) / (y1 - y0)));
    return [sx * w, y, sz * w];
  };
  const steps = Math.round((y1 - y0) / 0.38);
  corners.forEach((c, i) => {
    k.bar(M.steelDark, at(c, y0), at(c, y1), 0.07);
    for (let s = 0; s < steps; s++) {
      const a = y0 + ((y1 - y0) * s) / steps;
      const b = y0 + ((y1 - y0) * (s + 1)) / steps;
      k.bar(M.iron, at(c, a), at(corners[(i + 1) % 4], b), 0.035);
    }
  });
  k.block(M.steelDark, r * 1.3, 0.14, r * 1.3, 0, y1 + 0.02, 0);
}

/** Bruten radarskärm, `w` bred och `h` hög, med underkanten vid `y`. */
function screen(k, w, y, h) {
  const z = 0.16;
  k.side(M.steel, [[z, y], [z + 0.08, y], [z + 0.2, y + h / 2], [z + 0.08, y + h], [z, y + h], [z + 0.11, y + h / 2]], w);
  k.both((q) => k.block(M.steelLight, 0.06, h * 0.96, 0.16, q * (w / 2 + 0.02), y + h / 2, z + 0.09));
  for (let i = -2; i <= 2; i++) k.block(M.steelDark, 0.035, h * 0.86, 0.05, (i * w) / 6, y + h / 2, z + 0.03);
  k.block(M.teamPanel, w * 0.3, 0.07, 0.05, 0, y + h * 0.9, z + 0.12);
  k.block(M.steelDark, 0.24, 0.2, 0.26, 0, y + h * 0.4, 0);
  k.bar(M.iron, [0, y + h / 2, z + 0.1], [0, y + h / 2, z + 0.5], 0.05, true);
  k.block(M.amberGlow, 0.08, 0.08, 0.07, 0, y + h / 2, z + 0.52);
}
