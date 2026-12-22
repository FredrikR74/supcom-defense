import { enterFullscreen } from '../input/touchMode.js';
import { createVolumeSliders } from './volume.js';
import { directorInfo, difficultyLabel, threatRate } from '../sim/director.js';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * Panel uppe till höger: överlevd tid, fiendens tryck just nu (och hur det växer),
 * antal fiender, ett reglage för svårighetsgrad (0–100) och en knapp som sparar spelet. Visar också korta
 * notiser. All text är på engelska.
 */
export function createThreatPanel(el, toastEl, { onDifficulty, onSave, onGraphics, sound }) {
  el.innerHTML = `
    <div class="threat-title"></div>
    <div class="threat-status"></div>
    <div class="threat-enemies"></div>
    <div class="threat-acu" hidden></div>
    <label class="threat-difficulty">
      <span class="threat-difficulty-label"></span>
      <input type="range" min="0" max="100" step="1" />
    </label>
    <button class="threat-save" title="Ctrl+S">Save game</button>
    <div class="threat-touch"><button class="threat-save threat-graphics">Graphics</button><button class="threat-save threat-full">Full screen</button></div>
    <details class="threat-sound"><summary>Sound</summary></details>`;
  const soundBox = el.querySelector('.threat-sound');
  createVolumeSliders(soundBox, sound);
  soundBox.querySelector('summary').addEventListener('click', (e) => e.currentTarget.blur()); // mellanslag är paus
  const title = el.querySelector('.threat-title');
  const status = el.querySelector('.threat-status');
  const enemies = el.querySelector('.threat-enemies');
  const acuLine = el.querySelector('.threat-acu');
  const label = el.querySelector('.threat-difficulty-label');
  const slider = el.querySelector('input');
  slider.addEventListener('mousedown', (e) => e.stopPropagation());
  // Piltangenter på reglaget ska inte panorera kameran.
  slider.addEventListener('keydown', (e) => e.stopPropagation());
  slider.addEventListener('input', () => {
    label.textContent = `Difficulty ${slider.value} · ${difficultyLabel(Number(slider.value))}`;
    onDifficulty(Number(slider.value));
  });

  const saveButton = el.querySelector('.threat-save');
  saveButton.addEventListener('click', () => {
    saveButton.blur(); // annars trycker mellanslag (paus) på knappen igen
    onSave();
  });

  // Bara på pekskärm, där tangenterna G och F11 saknas. iPhone kan inte visa sidor i helskärm.
  el.querySelector('.threat-graphics').addEventListener('click', () => onGraphics());
  const full = el.querySelector('.threat-full');
  full.hidden = !document.fullscreenEnabled;
  full.addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else enterFullscreen(); });

  let toastTimer = null;
  let sliderInitialized = false;

  return {
    /** `respawnIn`: sekunder tills ACU:n återuppstår, eller null om den lever. */
    update(world, { respawnIn = null } = {}) {
      const info = directorInfo(world);
      if (!sliderInitialized) {
        slider.value = info.difficulty;
        sliderInitialized = true;
      }
      if (document.activeElement !== slider) {
        label.textContent = `Difficulty ${info.difficulty} · ${info.label}`;
      }
      title.textContent = info.state === 'defeat'
        ? `Core destroyed at ${clock(info.elapsed)}`
        : `Survived ${clock(info.elapsed)}`;
      if (info.state === 'grace') {
        status.textContent = `Enemies arrive in ${clock(info.graceLeft)}`;
      } else {
        // Hur mycket trycket ökar den närmaste minuten.
        const inAMinute = threatRate({ ...world.director, elapsed: world.director.elapsed + 60 });
        status.textContent = `Enemy income ${info.rate.toFixed(1)} mass/s (+${(inAMinute - info.rate).toFixed(1)}/min)`;
      }
      enemies.textContent = `${info.enemies} ${info.enemies === 1 ? 'enemy' : 'enemies'} on the field`;
      acuLine.hidden = respawnIn == null;
      if (respawnIn != null) acuLine.textContent = `ACU respawns in ${clock(Math.ceil(respawnIn))}`;
    },

    /** Visar en kort notis mitt på skärmen. */
    toast(text) {
      toastEl.textContent = text;
      toastEl.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, 4000);
    },
  };
}
