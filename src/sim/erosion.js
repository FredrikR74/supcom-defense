/**
 * Vattenerosion: regndroppar rinner nedför höjdkartan, tar med sig jord där det
 * är brant och lämnar den där det planar ut. Det ger raviner, åsar och svämkäglor
 * vid bergens fot. Samma `rng` ger alltid samma resultat.
 */

/** Hur mycket droppen fortsätter rakt fram i stället för att följa lutningen. */
const INERTIA = 0.08;
const CAPACITY = 3.2;
const MIN_CAPACITY = 0.01;
const ERODE = 0.28;
const DEPOSIT = 0.25;
const EVAPORATE = 0.02;
const GRAVITY = 4;
const MAX_STEPS = 48;
/** Så brett (rutor åt varje håll) skär droppen, så att ravinerna blir mjuka och inte gryniga. */
const BRUSH = 3;

/**
 * Ändrar `heights` (n × n hörn) på plats. `allowed` (0–1 per hörn) begränsar var
 * marken får ändras, och droppar startar bara där den är över noll.
 */
export function erode(heights, n, allowed, rng, droplets) {
  /** Fördelar en höjdändring på rutans fyra hörn. */
  const change = (i, u, v, amount) => {
    heights[i] += amount * (1 - u) * (1 - v) * allowed[i];
    heights[i + 1] += amount * u * (1 - v) * allowed[i + 1];
    heights[i + n] += amount * (1 - u) * v * allowed[i + n];
    heights[i + n + 1] += amount * u * v * allowed[i + n + 1];
  };

  const brush = [];
  let total = 0;
  for (let dz = -BRUSH; dz <= BRUSH; dz++) {
    for (let dx = -BRUSH; dx <= BRUSH; dx++) {
      const weight = BRUSH - Math.sqrt(dx * dx + dz * dz);
      if (weight <= 0) continue;
      brush.push({ dx, dz, weight });
      total += weight;
    }
  }
  const carve = (cx, cz, amount) => {
    for (const { dx, dz, weight } of brush) {
      const px = cx + dx;
      const pz = cz + dz;
      if (px < 0 || pz < 0 || px >= n || pz >= n) continue;
      const k = pz * n + px;
      heights[k] -= (amount * weight * allowed[k]) / total;
    }
  };

  for (let d = 0; d < droplets; d++) {
    let x = rng.next() * (n - 1.001);
    let z = rng.next() * (n - 1.001);
    if (allowed[Math.floor(z) * n + Math.floor(x)] < 0.05) continue;
    let dirX = 0;
    let dirZ = 0;
    let speed = 1;
    let water = 1;
    let sediment = 0;

    for (let step = 0; step < MAX_STEPS; step++) {
      const ix = Math.floor(x);
      const iz = Math.floor(z);
      const i = iz * n + ix;
      const u = x - ix;
      const v = z - iz;
      const h00 = heights[i];
      const h10 = heights[i + 1];
      const h01 = heights[i + n];
      const h11 = heights[i + n + 1];
      const height = h00 * (1 - u) * (1 - v) + h10 * u * (1 - v) + h01 * (1 - u) * v + h11 * u * v;
      const gradX = (h10 - h00) * (1 - v) + (h11 - h01) * v;
      const gradZ = (h01 - h00) * (1 - u) + (h11 - h10) * u;
      dirX = dirX * INERTIA - gradX * (1 - INERTIA);
      dirZ = dirZ * INERTIA - gradZ * (1 - INERTIA);
      const length = Math.sqrt(dirX * dirX + dirZ * dirZ);
      if (length < 1e-6) break;
      dirX /= length;
      dirZ /= length;
      x += dirX;
      z += dirZ;
      if (x < 0 || z < 0 || x >= n - 1 || z >= n - 1) break;

      const jx = Math.floor(x);
      const jz = Math.floor(z);
      const j = jz * n + jx;
      const s = x - jx;
      const t = z - jz;
      const next = heights[j] * (1 - s) * (1 - t) + heights[j + 1] * s * (1 - t) +
        heights[j + n] * (1 - s) * t + heights[j + n + 1] * s * t;
      const drop = height - next;
      const capacity = Math.max(drop * speed * water * CAPACITY, MIN_CAPACITY);
      if (drop < 0 || sediment > capacity) {
        // Uppför: fyll gropen. Annars: lämna en del av det som inte kan bäras.
        const amount = drop < 0 ? Math.min(-drop, sediment) : (sediment - capacity) * DEPOSIT;
        sediment -= amount;
        change(i, u, v, amount);
      } else {
        const amount = Math.min((capacity - sediment) * ERODE, drop);
        sediment += amount;
        carve(Math.round(x - dirX), Math.round(z - dirZ), amount);
      }
      speed = Math.sqrt(Math.max(0, speed * speed + drop * GRAVITY));
      water *= 1 - EVAPORATE;
    }
  }

  // Kapa enstaka spikar och gropar, så att ingen ensam ruta blir för brant att köra på.
  for (let pass = 0; pass < 3; pass++) {
    const before = Float32Array.from(heights);
    for (let z = 1; z < n - 1; z++) {
      for (let x = 1; x < n - 1; x++) {
        const i = z * n + x;
        if (allowed[i] === 0) continue;
        const around = [before[i - 1], before[i + 1], before[i - n], before[i + n]].sort((a, b) => a - b);
        heights[i] = Math.min(around[2] + 0.2, Math.max(around[1] - 0.2, before[i]));
      }
    }
  }
  // Jämna ut högarna av sediment: mycket på flacka dalbottnar, lite i branterna.
  for (let pass = 0; pass < 4; pass++) {
    const before = Float32Array.from(heights);
    for (let z = 1; z < n - 1; z++) {
      for (let x = 1; x < n - 1; x++) {
        const i = z * n + x;
        const slope = Math.max(Math.abs(before[i + 1] - before[i - 1]), Math.abs(before[i + n] - before[i - n])) / 2;
        const flat = Math.min(1, Math.max(pass === 0 ? 0.4 : 0, 1.3 - slope * 1.6));
        const mean = (before[i - 1] + before[i + 1] + before[i - n] + before[i + n]) / 4;
        heights[i] += (mean - before[i]) * 0.8 * flat * allowed[i];
      }
    }
  }
}
