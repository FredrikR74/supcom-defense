import { createTerrainForMap } from '../sim/world.js';

/**
 * Förhandsbild av en karta för startmenyn: terrängen uppifrån med ljus från
 * nordväst, i kartans egna färger, plus kärnan, fiendens startpunkter och
 * massfyndigheterna. Terrängen är samma som i spelet.
 */

const GRASS = 0x5f6e3e;
const ROCK = 0xa0978a;
const rgb = (hex) => [hex >> 16, (hex >> 8) & 255, hex & 255];

/** Ritar terrängen i en ny canvas med en pixel per ruta. */
function drawTerrain(map) {
  const { size, heights } = createTerrainForMap(map);
  const n = size + 1;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const grass = rgb(map.look?.colors?.grass ?? GRASS);
  const rock = rgb(map.look?.colors?.rock ?? ROCK);
  const base = map.terrain.plateau.height;
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = z * n + x;
      const dx = heights[i + 1] - heights[i];
      const dz = heights[i + n] - heights[i];
      const light = Math.max(0.15, (0.75 + dx * 0.55 + dz * 0.55) / Math.sqrt(1 + dx * dx + dz * dz));
      const stone = Math.min(1, Math.max(0, Math.hypot(dx, dz) * 1.1 - 0.35, (heights[i] - base - 5) / 9));
      const o = (z * size + x) * 4;
      for (let k = 0; k < 3; k++) image.data[o + k] = (grass[k] + (rock[k] - grass[k]) * stone) * light * 1.15;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Ritar kartans förhandsbild i `canvas`, som är kvadratisk. */
export function createMapPreview(map) {
  const terrain = drawTerrain(map);
  return {
    drawTo(canvas) {
      const ctx = canvas.getContext('2d');
      const s = canvas.width;
      const k = s / map.size;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(terrain, 0, 0, s, s);
      const dot = (p, r, color) => {
        ctx.beginPath();
        ctx.arc(p.x * k, p.z * k, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = Math.max(1, s / 260);
        ctx.strokeStyle = '#0b0f14';
        ctx.stroke();
      };
      for (const d of map.massDeposits) dot(d, s / 90, '#a3e635');
      for (const p of map.spawns) dot(p, s / 42, '#ef4444');
      dot(map.core, s / 34, '#60a5fa');
    },
  };
}
