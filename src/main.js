import { createWorld, tickWorld, TICK_SECONDS, PLAYER_ID } from './sim/world.js';
import { getEntity, getDef } from './sim/entities.js';
import { queueCommand } from './sim/commands.js';
import { spawnSquad } from './sim/squads.js';
import { acuRespawnIn } from './sim/acu.js';
import { isVisibleAt } from './sim/intel.js';
import { createFixedStep } from './loop.js';
import { createRenderer } from './render/renderer.js';
import { QUALITY_MODES, loadQualityMode, saveQualityMode } from './render/quality.js';
import { createCameraInput } from './input/cameraInput.js';
import { createBuildInput } from './input/buildInput.js';
import { createTouchInput } from './input/touchInput.js';
import { touch, initTouchMode, enterFullscreen } from './input/touchMode.js';
import { createTouchBar } from './ui/touchBar.js';
import { createSelectionInput } from './input/selection.js';
import { createDebugOverlay } from './ui/debug.js';
import { createFrameProfiler } from './devtools/frameProfiler.js';
import { createResourcePanel } from './ui/resourcePanel.js';
import { createControlGroups } from './input/controlGroups.js';
import { createHoverInfo } from './ui/hoverInfo.js';
import { createCommandPanel } from './ui/commandPanel.js';
import { createThreatPanel } from './ui/threatPanel.js';
import { createSelectionInfo } from './ui/selectionInfo.js';
import { createIdlePanel } from './ui/idlePanel.js';
import { createAcuButton } from './ui/acuButton.js';
import { createMinimap } from './ui/minimap.js';
import { createSound } from './ui/sound.js';
import { showStartMenu } from './ui/startMenu.js';
import { addSave, readSave } from './ui/saveStore.js';
import { saveWorld, restoreWorld } from './sim/saveGame.js';
import maps from './data/maps/index.js';
import gameConfig from './data/gameConfig.js';
import enhancements from './data/enhancements.js';
import structures from './data/structures.js';

/** Spelhastigheter man stegar mellan med +/− (1× är normal). */
const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 3, 4];

/** Tipsraden överst för orderlägena (se startMode). */
const MODE_HINTS = {
  move: 'Move: click a point · Shift queues · Right-click or Esc cancels',
  attack: 'Attack: click an enemy · Shift queues · Right-click or Esc cancels',
  patrol: 'Patrol: click a point · Shift adds more · Esc cancels',
  overcharge: 'Overcharge: click an enemy · Right-click or Esc cancels',
};

/** Samma lägen på pekskärm. */
const TOUCH_HINTS = {
  move: 'Move: tap a point',
  attack: 'Attack: tap an enemy or the ground',
  patrol: 'Patrol: tap a point',
  overcharge: 'Overcharge: tap an enemy',
  context: 'Tap what to assist or repair, or a rally point',
};
/** Hastigheterna som knappen på pekskärm växlar mellan. */
const TOUCH_SPEEDS = [1, 2, 4, 0.5];

const $ = (id) => document.getElementById(id);
const sound = createSound();

/** Antal egna enheter och byggnader (kärnan räknas inte), för räknaren i resurspanelen. */
function ownCounts(world) {
  let units = 0;
  let structures = 0;
  for (const e of world.entities) {
    if (e.owner !== PLAYER_ID) continue;
    if (e.kind === 'unit') units++;
    else if (e.kind === 'structure' && e.id !== world.coreId) structures++;
  }
  return { units, structures };
}

/** Läser in ett sparat spel: { world, camera, groups }. */
async function loadGame(id) {
  const game = await readSave(id);
  if (!game) throw new Error('The save no longer exists');
  return { ...game, world: restoreWorld(game.world, maps) };
}

/** Startar spelet i `world`. `camera` och `groups` (kontrollgrupper) kommer från ett sparat spel. */
function startGame({ world, camera = null, groups = [] }) {
  const canvas = $('game');
  // Tillåt längre frames vid hög spelhastighet, annars hinner simuleringen inte med.
  const step = createFixedStep(TICK_SECONDS, { maxFrameSeconds: 1 });
  const view = createRenderer(canvas, world, { quality: loadQualityMode() });
  if (camera) {
    view.rig.distance = camera.distance;
    view.centerOn(camera.x, camera.z);
  }
  const cameraInput = createCameraInput(canvas, view.rig, view.pickGround);
  const debug = createDebugOverlay($('debug'));
  const profiler = createFrameProfiler();
  const measure = profiler.measure;
  const resources = createResourcePanel($('resources'));
  const hoverInfo = createHoverInfo($('hover'));

  const gpuWarning = $('gpu-warning');
  gpuWarning.hidden = !view.gpu.software;
  // Windows reservdrivrutin: oftast har webbläsaren tappat kontakten med grafikkortet, och då räcker en omstart.
  if (/basic render/i.test(view.gpu.name)) {
    gpuWarning.querySelector('span').textContent = 'The browser has lost contact with your graphics card, so the game will be slow. ' +
      'Restart the whole browser (in Chrome: open chrome://restart). If that does not help, restart the computer and update the graphics driver.';
  }
  gpuWarning.querySelector('button').addEventListener('click', () => { gpuWarning.hidden = true; });

  const selection = new Set();
  /** Delat UI-tillstånd. `placing`: { type } när spelaren placerar en byggnad. */
  const ui = { placing: null };
  /** Paus och spelhastighet (index i SPEEDS). */
  const time = { paused: false, speed: SPEEDS.indexOf(1) };

  // Byggläget skapas före markeringen så att det får klicken först.
  const buildInput = createBuildInput(canvas, view, world, selection, ui);
  const selectionInput = createSelectionInput(canvas, $('selection-box'), view, world, selection, ui);

  canvas.addEventListener('pointerdown', () => $('threat').classList.remove('threat-open'));
  createTouchInput(canvas, view.rig, {
    onTap: (p) => (ui.placing ? buildInput.moveTo(p) : selectionInput.tap(p, Boolean(ui.queue))),
    onBox: (rect, done) => {
      if (done && !ui.placing) selectionInput.boxSelect(rect, false);
      selectionInput.showBox(done || ui.placing ? null : rect);
    },
    onHold: (p) => { if (!ui.placing) selectionInput.clickSelect(p, false); },
    grab: (p) => buildInput.grab(p),
  });

  /**
   * Orderlägen från ordermenyn (som i FA): nästa klick blir en order.
   * 'move' (en punkt), 'attack' (en fiende), 'patrol' (patrullpunkter, P) och
   * 'overcharge' (en fiende, O; bara ACU:n).
   */
  const startMode = (mode) => {
    if (selection.size === 0) return;
    ui.placing = null;
    ui.mode = ui.mode === mode ? null : mode;
    ui.patrolPlaced = false;
  };
  const startPatrol = () => startMode('patrol');
  const stopSelected = () => {
    ui.mode = null;
    queueCommand(world, { type: 'stop', owner: PLAYER_ID, ids: selectedIds() });
  };

  const selectedIds = () => [...selection];
  const sellSelected = () => queueCommand(world, { type: 'sell', owner: PLAYER_ID, ids: selectedIds() });

  const commandPanel = createCommandPanel($('commands'), {
    onBuild: (type) => { ui.placing = { type }; },
    onProduce: (unit, count = 1) => {
      for (const id of selectedIds()) queueCommand(world, { type: 'produce', owner: PLAYER_ID, id, unit, count });
    },
    onCancelProduce: (id, index, count = 1) =>
      queueCommand(world, { type: 'cancelProduce', owner: PLAYER_ID, id, index, count }),
    onRepeat: (value) => queueCommand(world, { type: 'setRepeat', owner: PLAYER_ID, ids: selectedIds(), value }),
    onPause: (value) => queueCommand(world, { type: 'setPaused', owner: PLAYER_ID, ids: selectedIds(), value }),
    onEnhance: (enhancement, queue = false) =>
      queueCommand(world, { type: 'enhance', owner: PLAYER_ID, ids: selectedIds(), enhancement, queue }),
    onCancelEnhance: (enhancement) =>
      queueCommand(world, { type: 'cancelEnhance', owner: PLAYER_ID, ids: selectedIds(), enhancement }),
    onMode: startMode,
    onStop: stopSelected,
    onAutoOvercharge: (value) => queueCommand(world, { type: 'setAutoOvercharge', owner: PLAYER_ID, ids: selectedIds(), value }),
    onSell: sellSelected,
    onUpgrade: (ids) => queueCommand(world, { type: 'upgrade', owner: PLAYER_ID, ids }),
    onCancelUpgrade: (ids) => queueCommand(world, { type: 'cancelUpgrade', owner: PLAYER_ID, ids }),
    onCancelOrders: (id, indices) => queueCommand(world, { type: 'cancelOrders', owner: PLAYER_ID, id, indices }),
  });

  const threatPanel = createThreatPanel($('threat'), $('toast'), {
    onDifficulty: (value) => queueCommand(world, { type: 'setDifficulty', owner: PLAYER_ID, value }),
    onSave: saveGame,
    onGraphics: nextQuality,
    sound,
  });

  function nextQuality() {
    const mode = QUALITY_MODES[(QUALITY_MODES.indexOf(view.quality.mode) + 1) % QUALITY_MODES.length];
    view.setQuality(mode);
    saveQualityMode(mode);
    threatPanel.toast(`Graphics: ${mode[0].toUpperCase()}${mode.slice(1)}`);
  }

  /** Egna stridsenheter (inte byggare), för knappen Army. */
  const army = () => world.entities.filter((e) => e.owner === PLAYER_ID && e.kind === 'unit' &&
    getDef(e.type).weapon && !getDef(e.type).buildPower);
  const touchBar = createTouchBar($('touch-bar'), {
    onPause: () => { time.paused = !time.paused; },
    onSpeed: () => {
      const next = TOUCH_SPEEDS[(TOUCH_SPEEDS.indexOf(SPEEDS[time.speed]) + 1) % TOUCH_SPEEDS.length];
      time.speed = SPEEDS.indexOf(next);
    },
    onPanel: () => $('threat').classList.toggle('threat-open'),
    onArmy: () => { for (const e of army()) selection.add(e.id); },
    onContext: () => startMode('context'),
    onQueue: () => {
      ui.queue = !ui.queue;
      if (!ui.queue) ui.mode = null; // som när Shift släpps
    },
    onDeselect: () => {
      selection.clear();
      ui.mode = null;
      ui.queue = false;
    },
    onBuild: () => buildInput.build(Boolean(ui.queue)),
    onRow: () => buildInput.toggleRow(),
    onCancel: () => buildInput.cancel(),
  });
  function updateTouchBar() {
    const selected = { units: 0, factories: 0, others: 0 };
    for (const id of selection) {
      const e = getEntity(world, id);
      if (!e) continue;
      if (e.kind === 'unit') selected.units++;
      else if (structures[e.type]?.produces) selected.factories++;
      else selected.others++;
    }
    if (selection.size === 0) ui.queue = false;
    const placement = buildInput.status();
    touchBar.update({
      paused: time.paused, speedText: `${SPEEDS[time.speed]}×`, panelOpen: $('threat').classList.contains('threat-open'),
      selected, mode: ui.mode, queueing: Boolean(ui.queue), rowing: Boolean(placement?.row), placement, hasArmy: army().length > 0,
      statusText: world.director.state === 'grace' ? $('threat').querySelector('.threat-status').textContent : $('threat').querySelector('.threat-enemies').textContent,
    });
  }
  const portrait = matchMedia('(orientation: portrait) and (max-width: 600px)');

  /** Sparar spelet som det är just nu; det laddas från startmenyn. */
  async function saveGame() {
    const { state, elapsed, difficulty } = world.director;
    if (state === 'defeat') return;
    const { target, distance } = view.rig;
    try {
      await addSave({ mapId: world.map.id, savedAt: Date.now(), elapsed, difficulty }, {
        world: saveWorld(world),
        camera: { x: target.x, z: target.z, distance },
        groups: controlGroups.entries(),
      });
      threatPanel.toast('Game saved');
    } catch (error) {
      console.error(error);
      threatPanel.toast('Could not save the game');
    }
  }

  /** Kärnan föll: visa hur länge man höll ut och en knapp för att börja om. */
  function showGameOver(elapsed) {
    const el = $('gameover');
    const m = Math.floor(elapsed / 60);
    const s = String(Math.floor(elapsed % 60)).padStart(2, '0');
    el.querySelector('.gameover-time').textContent = `You held out for ${m}:${s}`;
    el.querySelector('.gameover-restart').onclick = () => location.reload();
    el.hidden = false;
  }

  const modeHint = $('mode-hint');
  const speedHint = $('speed');
  /** Behåll bara markerade av `type` (eller ta bort dem, med `keep = false`). */
  const filterSelection = (type, keep) => {
    for (const id of [...selection]) {
      const e = getEntity(world, id);
      if (!e || (e.type === type) !== keep) selection.delete(id);
    }
  };
  const selectionInfo = createSelectionInfo($('info'), {
    onSelectOnly: (type) => filterSelection(type, true),
    onDeselect: (type) => filterSelection(type, false),
  });
  const acuButton = createAcuButton($('acu'), {
    onSelect: (acu) => {
      selection.clear();
      selection.add(acu.id);
    },
    onCenter: (acu) => view.centerOn(acu.x, acu.z),
  });
  const minimap = createMinimap($('minimap'), world, view);
  const idlePanel = createIdlePanel($('idle'), {
    // Markerar utan att flytta kameran.
    onSelect: (unit) => {
      selection.clear();
      selection.add(unit.id);
    },
    onSelectAll: (all) => {
      selection.clear();
      for (const unit of all) selection.add(unit.id);
    },
  });

  const controlGroups = createControlGroups(world, selection, groups);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyS' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault(); // webbläsarens "Spara sidan"
      if (!e.repeat) saveGame();
      return;
    }
    if (e.target instanceof HTMLInputElement) return;
    // Kontrollgrupper: Ctrl+siffra sparar (Alt+siffra om webbläsaren tar Ctrl+siffra
    // till flikbyte), siffran väljer, Shift+siffra lägger till, dubbeltryck centrerar.
    const digit = /^Digit(\d)$/.exec(e.code)?.[1];
    if (digit !== undefined) {
      if (e.ctrlKey || e.altKey) {
        e.preventDefault();
        const n = controlGroups.save(digit);
        threatPanel.toast(n > 0 ? `Group ${digit} set (${n})` : `Group ${digit} cleared`);
      } else {
        const group = controlGroups.recall(digit, { add: e.shiftKey });
        if (group?.double) {
          const cx = group.entities.reduce((sum, u) => sum + u.x, 0) / group.entities.length;
          const cz = group.entities.reduce((sum, u) => sum + u.z, 0) / group.entities.length;
          view.centerOn(cx, cz);
        }
      }
      return;
    }
    if (e.code === 'Delete') sellSelected();
    if (e.code === 'KeyP') startPatrol();
    if (e.code === 'KeyO' && [...selection].some((id) => getEntity(world, id)?.type === 'acu')) startMode('overcharge');
    if (e.code === 'KeyH') stopSelected();
    if (e.code === 'Escape') ui.mode = null;
    if (e.code === 'Space' || e.code === 'Pause') {
      e.preventDefault();
      time.paused = !time.paused;
    }
    // Tecknet (`key`), inte tangentens plats: på svenskt tangentbord ligger + där US har −.
    if (e.key === '+' || e.code === 'NumpadAdd') time.speed = Math.min(SPEEDS.length - 1, time.speed + 1);
    if (e.key === '-' || e.code === 'NumpadSubtract') time.speed = Math.max(0, time.speed - 1);
    if (e.code === 'KeyM') threatPanel.toast(sound.toggleMute() ? 'Sound off' : 'Sound on');
    // G = nästa grafiknivå.
    if (e.code === 'KeyG') nextQuality();
    // Felsökning: F7 = debugruta, F8 = blockerade rutor, F9 = flödesfältet.
    if (e.code === 'F7') {
      e.preventDefault();
      $('debug').hidden = !$('debug').hidden;
    }
    if (e.code === 'F8') {
      e.preventDefault();
      view.toggleBlockedCells();
    }
    if (e.code === 'F9') {
      e.preventDefault();
      view.toggleFlowField();
    }
    // Bara i dev: N = en trupp med åtta Mantis vid en slumpad spawnpunkt.
    if (import.meta.env.DEV && e.code === 'KeyN') {
      spawnSquad(world, Array(8).fill('mantis'), Math.floor(Math.random() * world.map.spawns.length));
    }
  });

  // Felsökning i webbläsarkonsolen (bara i dev): game.world, game.tick(100).
  if (import.meta.env.DEV) {
    window.game = {
      world,
      selection,
      view,
      /** Tid per del av bildrutan (ms), som i debugrutan. */
      get profile() { return Object.fromEntries(profiler.report().map(([k, v]) => [k, +v.toFixed(2)])); },
      ui,
      time,
      /** Skapar en trupp med `n` fiender av `type` vid spawnpunkt `spawnIndex`. */
      spawn(n = 1, type = 'mantis', spawnIndex = 0) {
        return spawnSquad(world, Array(n).fill(type), spawnIndex).id;
      },
      tick(n = 1) {
        for (let i = 0; i < n; i++) tickWorld(world);
        return world.tick;
      },
    };
  }

  let last = performance.now();

  function frame(now) {
    const frameSeconds = (now - last) / 1000;
    last = now;

    // Stående telefon: spelet väntar tills man vrider den (se #rotate).
    const waiting = touch.active && portrait.matches;
    const gameSeconds = time.paused || waiting ? 0 : frameSeconds * SPEEDS[time.speed];
    const { ticks, alpha } = step.advance(gameSeconds);
    measure('sim', () => { for (let i = 0; i < ticks; i++) tickWorld(world); });

    view.trackFrame(frameSeconds);
    // Begränsa så att en lång frame (t.ex. efter en bakgrundsflik) inte ger ett jättehopp.
    cameraInput.update(Math.min(frameSeconds, 0.1));
    selectionInput.prune();

    const ndc = cameraInput.mouseNdc();
    buildInput.update(ndc);
    for (const ev of world.events) {
      if (ev.type === 'defeat') showGameOver(ev.elapsed);
      if (ev.type === 'acuDeath') threatPanel.toast(`ACU destroyed! Respawning in ${ev.seconds} s`);
      if (ev.type === 'acuRespawn') threatPanel.toast('ACU respawned at the Quantum Gateway');
      if (ev.type === 'enhanced' && ev.owner === PLAYER_ID) threatPanel.toast(`Upgrade complete: ${enhancements[ev.enhancement].name}`);
      if (ev.type === 'upgraded' && ev.owner === PLAYER_ID) {
        const def = structures[ev.structure];
        threatPanel.toast(`Upgrade complete: ${def.name} (Tech ${def.techCategory.slice(-1)})`);
      }
      if (ev.type === 'shieldDown' && ev.owner === PLAYER_ID) threatPanel.toast('Shield down!');
    }
    // Det som händer i dimman hörs inte heller.
    const listener = { x: view.rig.target.x, z: view.rig.target.z, distance: view.rig.distance };
    measure('sound', () => sound.handleEvents(
      world.events.filter((ev) => ev.x === undefined || isVisibleAt(world, ev.x, ev.z)), listener));
    measure('sound', () => sound.updateAmbience(world, listener, { paused: time.paused, isVisible: (x, z) => isVisibleAt(world, x, z) }));
    view.render(world, alpha, selection, time.paused ? 0 : frameSeconds, measure);

    const hovered = measure('hover pick', () => ndc && !ui.placing && getEntity(world, view.pickEntityAtNdc(ndc.x, ndc.y)));
    hoverInfo.update(hovered, hovered && view.entityLabelScreenPos(hovered));
    resources.update(world.players[PLAYER_ID].economy, ownCounts(world));
    measure('command panel', () => commandPanel.update(world, selection, ui));
    const hint = (touch.active ? TOUCH_HINTS : MODE_HINTS)[ui.mode];
    modeHint.hidden = !hint;
    if (hint && modeHint.textContent !== hint) modeHint.textContent = hint;
    if (touch.active) updateTouchBar();
    measure('threat panel', () => threatPanel.update(world, { respawnIn: acuRespawnIn(world) }));
    measure('selection info', () => selectionInfo.update(world, selection, ui));
    measure('idle panel', () => idlePanel.update(world));
    measure('acu button', () => acuButton.update(world, selection));
    measure('minimap', () => minimap.update());

    const speed = SPEEDS[time.speed];
    speedHint.hidden = !time.paused && speed === 1;
    speedHint.textContent = time.paused ? 'PAUSED' : `Speed ${speed}×`;

    if (!$('debug').hidden) {
      const cursor = ndc && view.pickAtNdc(ndc.x, ndc.y);
      debug.update(world, frameSeconds, [
        `gfx ${view.quality.mode} (${view.quality.level}) ${canvas.width}x${canvas.height}`,
        `gpu ${view.gpu.name.slice(0, 90)}`,
        `calls ${view.stats().calls}  tris ${view.stats().triangles}`,
        ...profiler.report().map(([name, ms]) => `${name.padEnd(15)}${ms.toFixed(1)} ms`),
        `zoom ${view.rig.distance.toFixed(0)}${view.isStrategic() ? ' (strategic)' : ''}`,
        cursor
          ? `mouse ${cursor.x.toFixed(1)}, ${cursor.z.toFixed(1)}  h ${cursor.y.toFixed(2)}`
          : 'mouse -',
      ]);
    }
    profiler.endFrame(frameSeconds);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

const newGame = ({ map, difficulty }) => ({ world: createWorld({ seed: 1, map, config: { difficulty } }) });

initTouchMode();
// Startmeny först; i dev kan `?quick` hoppa direkt in i första kartan.
const params = new URLSearchParams(location.search);
if (import.meta.env.DEV && params.has('quick')) {
  startGame(newGame({ map: maps[0], difficulty: gameConfig.difficulty }));
} else {
  showStartMenu($('menu'), maps, { difficulty: gameConfig.difficulty, loadGame, sound }).then((choice) => {
    if (touch.active) enterFullscreen();
    sound.init(); // Start-klicket är en användarhandling, så ljud får spelas
    startGame(choice.loaded ?? newGame(choice));
  });
}
