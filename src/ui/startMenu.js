import { difficultyLabel } from '../sim/director.js';
import { touch } from '../input/touchMode.js';
import { listSaves, deleteSave } from './saveStore.js';
import { createMapPreview } from './mapPreview.js';
import { createVolumeSliders } from './volume.js';
import { QUALITY_MODES, loadQualityMode, saveQualityMode } from '../render/quality.js';

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Senaste valen i menyn, så att den öppnas som spelaren lämnade den. */
const STORAGE_KEY = 'startMenu';
function loadChoice() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch { return {}; }
}
function saveChoice(choice) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(choice)); } catch { /* inte viktigt */ }
}

/** Snabbval för svårighetsgraden; reglaget kan ställas däremellan. */
const DIFFICULTIES = [10, 25, 50, 70, 85, 100];

const QUALITY_HINTS = {
  auto: 'Adjusts itself to keep the game smooth',
  high: 'Shadows and full detail',
  medium: 'Softer shadows, fewer effects',
  low: 'Fastest, for older computers',
};

const CONTROLS = [
  ['Camera', [['W A S D', 'Pan (or the screen edge)'], ['Wheel', 'Zoom'], ['Space', 'Pause'], ['+ / −', 'Game speed']]],
  ['Units', [['Left-click', 'Select'], ['Right-click', 'Move, attack, repair, reclaim'], ['Shift', 'Queue orders'], ['P', 'Patrol'], ['Delete', 'Sell']]],
  ['Groups & game', [['Ctrl + 1–9', 'Set group'], ['1–9', 'Select group'], ['Ctrl + S', 'Save'], ['M', 'Sound'], ['G', 'Graphics']]],
];

const TOUCH_CONTROLS = [
  ['Camera', [['Drag', 'Move'], ['Pinch', 'Zoom'], ['ACU button twice', 'Go to the ACU']]],
  ['Units', [['Tap', 'Select, or give an order'], ['Hold, then drag', 'Select with a box'], ['Double-tap', 'Select all of a type'], ['✕', 'Deselect']]],
  ['Building', [['Drag', 'Move the building'], ['Build', 'Confirm the place'], ['Row', 'Build several in a line'], ['Hold a button', 'Read about it, or remove from the queue']]],
];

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
      <button class="menu-save-load"><span class="menu-save-tag">Continue</span><span class="menu-save-name"></span><span class="menu-save-info"></span></button>
      <button class="menu-save-delete">Delete</button>`;
    const load = row.querySelector('.menu-save-load');
    const remove = row.querySelector('.menu-save-delete');
    const mapName = maps.find((m) => m.id === save.mapId)?.name ?? save.mapId;
    row.querySelector('.menu-save-name').textContent = `${mapName} · ${clock(save.elapsed)}`;
    row.querySelector('.menu-save-info').textContent =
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
export function showStartMenu(el, maps, { difficulty = 50, loadGame, sound }) {
  const kbd = (keys) => `<kbd>${keys}</kbd>`;
  el.innerHTML = `
    <div class="menu-box">
      <header class="menu-head">
        <h1 class="menu-title">SupCom Defense</h1>
        <p class="menu-sub">Hold the Quantum Gateway against the endless Cybran assault</p>
      </header>
      <section class="menu-saves" hidden>
        <h2 class="menu-section">Saved games</h2>
        <div class="menu-save-list"></div>
        <div class="menu-save-error" role="alert" hidden></div>
      </section>
      <div class="menu-columns">
        <section>
          <h2 class="menu-section">Choose a map</h2>
          <div class="menu-maps" role="radiogroup" aria-label="Map"></div>
        </section>
        <section class="menu-setup">
          <div class="menu-preview">
            <canvas width="560" height="560"></canvas>
            <div>
              <div class="menu-facts"></div>
              <div class="menu-legend"><span>Your base</span><span class="spawn">Enemy</span><span class="mass">Mass</span></div>
            </div>
          </div>
          <h2 class="menu-section">Difficulty <output class="menu-difficulty-label"></output></h2>
          <div class="menu-segments menu-levels"></div>
          <input class="menu-slider" type="range" min="0" max="100" step="1" aria-label="Difficulty" />
          <h2 class="menu-section">Graphics <output class="menu-quality-hint"></output></h2>
          <div class="menu-segments menu-quality"></div>
          <div class="menu-volume"></div>
          <button class="menu-start">Start</button>
        </section>
      </div>
      <details class="menu-help">
        <summary>Controls</summary>
        <div class="menu-controls">${(touch.active ? TOUCH_CONTROLS : CONTROLS).map(([title, rows]) => `<div><h3>${title}</h3><dl>${
          rows.map(([keys, what]) => `<dt>${kbd(keys)}</dt><dd>${what}</dd>`).join('')}</dl></div>`).join('')}</div>
      </details>
      <div class="menu-dev"><a href="${import.meta.env.BASE_URL}sfx/CREDITS.txt" target="_blank" rel="noopener">Sound credits</a>${
        import.meta.env.DEV ? ' · Dev: <a href="/sounds.html">Sound test</a> · <a href="/models.html">Models</a>' : ''}</div>
    </div>`;
  const mapList = el.querySelector('.menu-maps');
  const bigPreview = el.querySelector('.menu-preview canvas');
  const slider = el.querySelector('.menu-slider');
  const label = el.querySelector('.menu-difficulty-label');
  const last = loadChoice();
  let chosen = maps.find((m) => m.id === last.mapId) ?? maps[0];

  /** Kart-id -> förhandsbild. Ritas en i taget efter att menyn visats, den valda först. */
  const previews = new Map();
  const cards = new Map();
  const mark = (buttons, active) => {
    for (const b of buttons) {
      b.classList.toggle('menu-active', b === active);
      b.setAttribute('aria-checked', String(b === active));
    }
  };
  const showChosen = () => {
    mark(cards.values(), cards.get(chosen.id));
    for (const [id, card] of cards) card.tabIndex = id === chosen.id ? 0 : -1;
    const routes = chosen.spawns.length;
    el.querySelector('.menu-facts').innerHTML = [
      [`${chosen.size} × ${chosen.size}`, 'Size'],
      [routes, routes === 1 ? 'Enemy route' : 'Enemy routes'],
      [chosen.massDeposits.length, 'Mass deposits'],
    ].map(([value, name]) => `<div><b>${value}</b>${name}</div>`).join('');
    bigPreview.getContext('2d').clearRect(0, 0, bigPreview.width, bigPreview.height);
    previews.get(chosen.id)?.drawTo(bigPreview);
  };
  const choose = (map) => {
    chosen = map;
    showChosen();
  };

  for (const map of maps) {
    const b = document.createElement('button');
    b.className = 'menu-map';
    b.setAttribute('role', 'radio');
    b.innerHTML = '<canvas width="168" height="168"></canvas><span><span class="menu-map-name"></span><span class="menu-map-desc"></span></span>';
    b.querySelector('.menu-map-name').textContent = map.name;
    b.querySelector('.menu-map-desc').textContent = map.description;
    b.addEventListener('click', () => choose(map));
    b.addEventListener('dblclick', () => el.querySelector('.menu-start').click());
    cards.set(map.id, b);
    mapList.appendChild(b);
  }
  // Piltangenterna byter karta, som i en vanlig valgrupp.
  mapList.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    choose(maps[(maps.indexOf(chosen) + step + maps.length) % maps.length]);
    cards.get(chosen.id).focus();
  });
  showChosen();

  const waiting = [chosen, ...maps.filter((m) => m !== chosen)];
  const drawNext = () => {
    if (el.hidden || waiting.length === 0) return;
    const map = waiting.shift();
    const preview = createMapPreview(map);
    previews.set(map.id, preview);
    preview.drawTo(cards.get(map.id).querySelector('canvas'));
    if (map === chosen) preview.drawTo(bigPreview);
    setTimeout(drawNext, 30);
  };
  setTimeout(drawNext, 30);

  /** En rad knappar där en är vald. Returnerar en funktion som markerar ett värde. */
  const segments = (row, name, options, onPick) => {
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-label', name);
    const buttons = options.map(([value, text]) => {
      const b = document.createElement('button');
      b.setAttribute('role', 'radio');
      b.textContent = text;
      b.addEventListener('click', () => onPick(value));
      row.appendChild(b);
      return b;
    });
    return (value) => mark(buttons, buttons[options.findIndex(([v]) => v === value)]);
  };

  const showQuality = segments(el.querySelector('.menu-quality'), 'Graphics',
    QUALITY_MODES.map((mode) => [mode, mode[0].toUpperCase() + mode.slice(1)]), (mode) => {
      saveQualityMode(mode);
      updateQuality(mode);
    });
  const updateQuality = (mode) => {
    showQuality(mode);
    el.querySelector('.menu-quality-hint').textContent = QUALITY_HINTS[mode];
  };
  updateQuality(loadQualityMode());

  createVolumeSliders(el.querySelector('.menu-volume'), sound, 'Sound');

  const showLevel = segments(el.querySelector('.menu-levels'), 'Difficulty',
    DIFFICULTIES.map((value) => [value, difficultyLabel(value)]), (value) => {
      slider.value = value;
      showLabel();
    });
  const showLabel = () => {
    const value = Number(slider.value);
    label.textContent = `${difficultyLabel(value)} · ${value}`;
    showLevel(DIFFICULTIES.find((v) => difficultyLabel(v) === difficultyLabel(value)));
  };
  slider.value = Number.isFinite(last.difficulty) ? last.difficulty : difficulty;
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
      saveChoice({ mapId: chosen.id, difficulty: Number(slider.value) });
      resolve({ map: chosen, difficulty: Number(slider.value) });
    });
  });
}
