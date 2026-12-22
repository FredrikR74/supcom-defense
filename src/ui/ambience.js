/**
 * De kontinuerliga ljuden: var de kommer ifrån i världen just nu, och
 * ljudslingorna som spelas (skapade i kod, så inga filer behövs).
 */

/** Så länge ett nytt vrak brinner och ryker (även i renderingen, se combatView.js). */
export const BURN_SECONDS = 14;

/**
 * Håller reda på ljudkällorna. `sources(world, isVisible)` ger listor av
 * { x, z, level }: `build` där något byggs, `fire` vid nya vrak och `engine`
 * vid enheter som rör sig.
 */
export function createAmbienceTracker() {
  /** Vrak-id -> ticket då det först sågs (-Infinity för kartans gamla vrak). */
  const wrecks = new Map();
  let first = true;
  return {
    sources(world, isVisible = () => true) {
      const out = { build: [], fire: [], engine: [] };
      const seen = new Set();
      const sites = new Map();
      for (const e of world.entities) {
        if (e.kind === 'wreck') {
          seen.add(e.id);
          if (!wrecks.has(e.id)) wrecks.set(e.id, first ? -Infinity : world.tick);
          const left = 1 - (world.tick - wrecks.get(e.id)) / 10 / BURN_SECONDS;
          if (left > 0 && isVisible(e.x, e.z)) out.fire.push({ x: e.x, z: e.z, level: Math.min(1, left * 2) });
        } else if (e.kind === 'unit') {
          if (e.buildJob) sites.set(e.buildJob.targetId ?? e.id, e);
          const moved = Math.hypot(e.x - e.prevX, e.z - e.prevZ);
          if (moved > 0.01 && isVisible(e.x, e.z)) out.engine.push({ x: e.x, z: e.z, level: Math.min(1.5, e.radius) });
        }
      }
      // Ett ljud per byggplats, hur många som än hjälps åt.
      for (const [id, builder] of sites) {
        const { x, z } = world.byId.get(id) ?? builder;
        if (isVisible(x, z)) out.build.push({ x, z, level: 1 });
      }
      for (const id of wrecks.keys()) if (!seen.has(id)) wrecks.delete(id);
      first = false;
      return out;
    },
  };
}

/** Gör slutet av `data` till en mjuk övergång till början, så att slingan inte klickar. */
function seamless(data, fade) {
  const n = data.length - fade;
  const out = data.slice(0, n);
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = data[i] * Math.sqrt(t) + data[n + i] * Math.sqrt(1 - t);
  }
  return out;
}

/** Skalar till samma medelnivå (RMS), så att nivåerna i sound.js går att jämföra. */
function normalize(data, target = 0.1) {
  let mean = 0;
  for (const v of data) mean += v / data.length;
  let sum = 0;
  for (const v of data) sum += (v - mean) ** 2;
  const k = target / Math.sqrt(sum / data.length || 1);
  return data.map((v) => Math.max(-1, Math.min(1, (v - mean) * k)));
}

/** Fyller `seconds` sekunder med `sample(t, brown, white)`; `brown` är dovt brus runt noll. */
function render(rate, seconds, sample) {
  const fade = Math.floor(rate * 0.4);
  const data = new Float32Array(Math.floor(rate * seconds) + fade);
  let brown = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    brown = brown * 0.985 + white * 0.12;
    data[i] = sample(i / rate, brown, white);
  }
  return normalize(seamless(data, fade));
}

const TAU = Math.PI * 2;

/** Slingorna, som funktioner av samplingsfrekvensen. */
export const LOOPS = {
  /** Byggstrålen: en pulserande elektrisk ton med ett tunt fräsande. */
  build(rate) {
    return render(rate, 4, (t, brown, white) => {
      const pulse = 0.7 + 0.3 * Math.sin(TAU * 7 * t);
      const hum = Math.sin(TAU * 220 * t) + 0.6 * Math.sin(TAU * 331 * t) + 0.35 * Math.sin(TAU * 662.5 * t);
      return hum * pulse * 0.5 + white * 0.16 * (0.5 + 0.5 * Math.sin(TAU * 11 * t));
    });
  },
  /** Eld: dovt mullrande med oregelbundna knaster. */
  fire(rate) {
    let crackle = 0;
    return render(rate, 6, (t, brown, white) => {
      if (Math.random() < 14 / rate) crackle = 0.4 + Math.random() * 1.6;
      crackle *= 1 - 260 / rate;
      return brown * 0.55 + white * crackle;
    });
  },
  /** Motorer: låg, ojämn dieselton. */
  engine(rate) {
    return render(rate, 4, (t, brown) => {
      const beat = 0.75 + 0.25 * Math.sin(TAU * 13 * t);
      let tone = 0;
      for (let k = 1; k <= 6; k++) tone += Math.sin(TAU * 46 * k * t + k * k) / k;
      return tone * beat * 0.6 + brown * 0.5;
    });
  },
  /** Strid långt borta: ett muller som böljar. */
  battle(rate) {
    let low = 0;
    return render(rate, 8, (t, brown) => {
      low += (brown - low) * Math.min(1, 700 / rate);
      return low * (0.6 + 0.25 * Math.sin(TAU * 0.5 * t) + 0.15 * Math.sin(TAU * 1.25 * t + 1));
    });
  },
};
