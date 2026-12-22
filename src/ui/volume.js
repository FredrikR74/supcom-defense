/** Volymen för effekter och röst: 0–100 i reglagen, där 70 är spelets normala nivå. */
const STORAGE_KEY = 'soundVolume';
export const DEFAULT_VOLUME = { effects: 70, voice: 70 };

const valid = (v) => Number.isFinite(v) && v >= 0 && v <= 100;

export function loadVolume() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    return Object.fromEntries(Object.entries(DEFAULT_VOLUME).map(([k, v]) => [k, valid(saved[k]) ? saved[k] : v]));
  } catch { return { ...DEFAULT_VOLUME }; }
}

export function saveVolume(volume) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(volume)); } catch { /* inte viktigt */ }
}

/** Reglagets värde som förstärkning. Kvadraten gör att stegen låter jämna. */
export const volumeGain = (value) => (value / 70) ** 2;

/**
 * Lägger reglagen i `el`. De ändrar ljudet direkt, och när man släpper ett
 * spelas ett prov så att man hör nivån.
 */
export function createVolumeSliders(el, sound, effectsLabel = 'Effects') {
  for (const [key, text] of [['effects', effectsLabel], ['voice', 'Voice']]) {
    const label = document.createElement('label');
    label.className = 'volume';
    label.innerHTML = `<span>${text}</span><input type="range" min="0" max="100" step="5" />`;
    const slider = label.querySelector('input');
    slider.value = sound.volume[key];
    slider.addEventListener('mousedown', (e) => e.stopPropagation());
    slider.addEventListener('keydown', (e) => e.stopPropagation()); // pilarna ska inte panorera kameran
    slider.addEventListener('input', () => sound.setVolume({ [key]: Number(slider.value) }));
    slider.addEventListener('change', () => sound.preview(key));
    // Efter musen ska tangenterna styra spelet igen.
    slider.addEventListener('pointerup', () => slider.blur());
    el.appendChild(label);
  }
}
