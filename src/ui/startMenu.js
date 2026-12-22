import { difficultyLabel } from '../sim/director.js';
import { listSaves, deleteSave } from './saveStore.js';
import { QUALITY_MODES, loadQualityMode, saveQualityMode } from '../render/quality.js';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * Listan med sparade spel (dold om det inte finns några). `onLoad(id)` laddar ett
 * spel; går det inte visas felet under listan.
 */
async function showSaves(el, maps, onLoad) {
  const list = el.querySelector('.menu-save-list');
  const message = el.querySelector('.menu-save-error');
  const fail = (text, error) => {
    console.error(error);
    message.textContent = `${text}: ${error?.message ?? error}`;
    message.hidden = false;
  };
  let saves = [];
  try {
    saves = await listSaves();
  } catch (error) {
    console.error(error); // t.ex. avstängd lagring: menyn fungerar ändå
  }

  for (const save of saves) {
    const row = document.createElement('div');
    row.className = 'menu-save';
    row.innerHTML = `
      <button class="menu-map menu-save-load"><span class="menu-map-name"></span><span class="menu-map-desc"></span></button>
      <button class="menu-save-delete">Delete</button>`;
    const load = row.querySelector('.menu-save-load');
    const remove = row.querySelector('.menu-save-delete');
    const mapName = maps.find((m) => m.id === save.mapId)?.name ?? save.mapId;
    row.querySelector('.menu-map-name').textContent = `${mapName} · ${clock(save.elapsed)}`;
    row.querySelector('.menu-map-desc').textContent =
      `${difficultyLabel(save.difficulty)} (${save.difficulty}) · saved ${new Date(save.savedAt).toLocaleString()}`;

    load.addEventListener('click', async () => {
      message.hidden = true;
      load.disabled = true;
      try {
        await onLoad(save.id);
      } catch (error) {
        fail('Could not load the game', error);
      }
      load.disabled = false;
    });
    // Två klick, så att ett sparat spel inte tas bort av misstag.
    let armed = false;
    remove.addEventListener('blur', () => {
      armed = false;
      remove.textContent = 'Delete';
    });
    remove.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        remove.focus(); // Safari fokuserar inte knappar vid klick
        remove.textContent = 'Sure?';
        return;
      }
      try {
        await deleteSave(save.id);
        row.remove();
        el.hidden = list.children.length === 0;
      } catch (error) {
        fail('Could not delete the save', error);
      }
    });
    list.appendChild(row);
  }
  el.hidden = saves.length === 0;
}

/**
 * Startmeny: välj karta och svårighetsgrad, eller ladda ett sparat spel.
 * Returnerar ett löfte som löses med { map, difficulty } när spelaren trycker
 * Start, eller { loaded } (det `loadGame(id)` gav). All text är på engelska.
 */
export function showStartMenu(el, maps, { difficulty = 50, loadGame }) {
  el.innerHTML = `
    <div class="menu-box">
      <div class="menu-title">SupCom Defense</div>
      <div class="menu-sub">Hold the Quantum Gateway against the endless Cybran assault</div>
      <div class="menu-saves" hidden>
        <div class="menu-section">Load game</div>
        <div class="menu-save-list"></div>
        <div class="menu-save-error" hidden></div>
      </div>
      <div class="menu-section">Map</div>
      <div class="menu-maps"></div>
      <div class="menu-section">Difficulty</div>
      <label class="menu-difficulty">
        <span class="menu-difficulty-label"></span>
        <input type="range" min="0" max="100" step="1" />
      </label>
      <div class="menu-section">Graphics</div>
      <div class="menu-quality"></div>
      <button class="menu-start">Start</button>
      <div class="menu-help">
        WASD / screen edge: pan · Wheel: zoom · Left-click: select · Right-click: move, attack, repair, reclaim<br />
        Shift: queue · P: patrol · Ctrl+1–9: set group · 1–9: select group · Delete: sell · Space: pause · +/−: game speed · Ctrl+S: save · M: sound · G: graphics
      </div>
      <div class="menu-dev"><a href="${import.meta.env.BASE_URL}sfx/CREDITS.txt" target="_blank" rel="noopener">Sound credits</a>${
        import.meta.env.DEV ? ' · Dev: <a href="/sounds.html">Sound test</a> · <a href="/models.html">Models</a>' : ''}</div>
    </div>`;
  const mapList = el.querySelector('.menu-maps');
  const slider = el.querySelector('input');
  const label = el.querySelector('.menu-difficulty-label');
  let chosen = maps[0];

  for (const map of maps) {
    const b = document.createElement('button');
    b.className = 'menu-map';
    b.innerHTML = `<span class="menu-map-name">${map.name}</span><span class="menu-map-desc">${map.description}</span>`;
    b.addEventListener('click', () => {
      chosen = map;
      for (const other of mapList.children) other.classList.toggle('menu-map-active', other === b);
    });
    if (map === chosen) b.classList.add('menu-map-active');
    mapList.appendChild(b);
  }

  const qualityRow = el.querySelector('.menu-quality');
  for (const mode of QUALITY_MODES) {
    const b = document.createElement('button');
    b.textContent = mode[0].toUpperCase() + mode.slice(1);
    b.classList.toggle('menu-quality-active', mode === loadQualityMode());
    b.addEventListener('click', () => {
      saveQualityMode(mode);
      for (const other of qualityRow.children) other.classList.toggle('menu-quality-active', other === b);
    });
    qualityRow.appendChild(b);
  }

  const showLabel = () => {
    label.textContent = `${slider.value} · ${difficultyLabel(Number(slider.value))}`;
  };
  slider.value = difficulty;
  slider.addEventListener('input', showLabel);
  showLabel();

  el.hidden = false;
  return new Promise((resolve) => {
    showSaves(el.querySelector('.menu-saves'), maps, async (id) => {
      const loaded = await loadGame(id);
      el.hidden = true;
      resolve({ loaded });
    });
    el.querySelector('.menu-start').addEventListener('click', () => {
      el.hidden = true;
      resolve({ map: chosen, difficulty: Number(slider.value) });
    });
  });
}
