/**
 * Grafiknivåer, från finast till snabbast. `pixelRatio` är taket för skärmens
 * pixeltäthet, `shadowSize` skuggkartans sida (0 = inga skuggor),
 * `shadowInterval` hur många bildrutor varje skuggkarta används, och `bump`
 * om ytorna får relief per pixel. `simple` ger enklare ljus och marktextur
 * och tar bort gräset. `effects` är andelen partiklar i explosioner och rök.
 */
export const QUALITY_LEVELS = [
  { name: 'high', pixelRatio: 2, shadowSize: 2048, shadowInterval: 1, bump: true, simple: false, effects: 1 },
  { name: 'medium', pixelRatio: 1.25, shadowSize: 1024, shadowInterval: 2, bump: false, simple: false, effects: 0.65 },
  { name: 'low', pixelRatio: 1, shadowSize: 0, shadowInterval: 1, bump: false, simple: true, effects: 0.4 },
  { name: 'minimal', pixelRatio: 0.6, shadowSize: 0, shadowInterval: 1, bump: false, simple: true, effects: 0.25 },
];

/** Valen i menyn. 'auto' anpassar nivån efter hur fort bilden ritas. */
export const QUALITY_MODES = ['auto', 'high', 'medium', 'low'];

const STORAGE_KEY = 'graphicsQuality';

export function loadQualityMode() {
  try {
    const mode = localStorage.getItem(STORAGE_KEY);
    return QUALITY_MODES.includes(mode) ? mode : 'auto';
  } catch { return 'auto'; }
}

export function saveQualityMode(mode) {
  try { localStorage.setItem(STORAGE_KEY, mode); } catch { /* inte viktigt */ }
}

/** Känner igen grafikdrivrutiner som ritar med processorn i stället för ett grafikkort. */
export function isSoftwareRenderer(name) {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name ?? '');
}

/** Långsammare än så här (sekunder per bildruta) sänker nivån; snabbare än det andra höjer den. */
const SLOW_FRAME = 1 / 42;
const FAST_FRAME = 1 / 56;
/** Så länge måste det vara långsamt respektive snabbt innan nivån ändras. */
const SLOW_SECONDS = 1.5;
const FAST_SECONDS = 10;
/** Tid efter ett byte som inte räknas (shaders byggs om). */
const SETTLE_SECONDS = 1;

/**
 * Väljer nivå i QUALITY_LEVELS. I autoläget börjar den på 'medium', sänks när
 * bilden hackar och höjs försiktigt när den flyter. En nivå som visat sig vara
 * för tung provas inte igen. Utan grafikkort (`software`) börjar den på den lägsta.
 */
export function createQualityControl(mode = 'auto', { software = false } = {}) {
  const indexOf = (name) => QUALITY_LEVELS.findIndex((l) => l.name === name);
  let level = 0;
  let best = 0;
  let settle = 0;
  let time = 0;
  let frames = 0;
  let fast = 0;

  const change = (next) => {
    level = next;
    settle = SETTLE_SECONDS;
    time = frames = fast = 0;
  };
  const control = {
    get mode() { return mode; },
    get level() { return QUALITY_LEVELS[level]; },
    setMode(next) {
      mode = next;
      best = 0;
      change(indexOf(mode === 'auto' ? (software ? 'minimal' : 'medium') : mode));
    },
    /** Anropas varje bildruta med verklig tid. Returnerar true om nivån ändrades. */
    frame(seconds) {
      // Mycket långa bildrutor är en flik i bakgrunden eller en laddning, inte grafiken.
      if (mode !== 'auto' || !(seconds > 0) || seconds > 0.5) return false;
      if (settle > 0) {
        settle -= seconds;
        return false;
      }
      time += seconds;
      frames++;
      if (time < SLOW_SECONDS) return false;
      const average = time / frames;
      fast = average < FAST_FRAME ? fast + time : 0;
      time = frames = 0;
      if (average > SLOW_FRAME && level < QUALITY_LEVELS.length - 1) {
        best = level + 1;
        change(level + 1);
        return true;
      }
      if (fast >= FAST_SECONDS && level > best) {
        change(level - 1);
        return true;
      }
      return false;
    },
  };
  control.setMode(mode);
  return control;
}
