/**
 * Om spelaren använder fingrarna just nu. Styr både layouten (klassen `touch`
 * på body) och hur tryck tolkas. Byter själv när man går över till mus, t.ex.
 * på en laptop med pekskärm.
 */
export const touch = { active: false };

export function setTouch(active) {
  touch.active = active;
  document.body.classList.toggle('touch', active);
}

/** Startar avkänningen. Anropas en gång, före menyn. */
export function initTouchMode() {
  setTouch(matchMedia('(pointer: coarse)').matches);
  const watch = (e) => {
    const active = e.pointerType !== 'mouse';
    if (active !== touch.active) setTouch(active);
  };
  window.addEventListener('pointerdown', watch, true);
  window.addEventListener('pointermove', watch, true);
  // Safari zoomar annars sidan när man nyper över panelerna.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  initLongPress();
}

/** Helskärm i liggande läge, där webbläsaren kan det. Kräver ett tryck. */
export async function enterFullscreen() {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch { /* spelet fungerar ändå */ }
}

/** Så länge hålls ett finger still innan det räknas som ett långt tryck. */
export const HOLD_MS = 380;
/** Så långt (pixlar) får fingret glida och ändå räknas som ett tryck. */
export const SLOP = 10;

/**
 * Ett långt tryck på en ruta i panelerna motsvarar högerklick (ta bort ur kön,
 * avbryt). Telefonerna gör olika här, så deras egen händelse stoppas.
 */
function initLongPress() {
  let press = null;
  let swallowClick = false;
  const cancel = () => {
    clearTimeout(press?.timer);
    press = null;
  };
  window.addEventListener('pointerdown', (e) => {
    cancel();
    swallowClick = false;
    const tile = touch.active && e.target.closest?.('.bm-tile, .queue-chip, .sel-tile');
    if (!tile) return;
    press = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        swallowClick = true;
        for (const type of ['mousedown', 'contextmenu']) {
          tile.dispatchEvent(new MouseEvent(type, { button: 2, bubbles: true, cancelable: true }));
        }
      }, HOLD_MS + 100),
    };
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) cancel();
  }, true);
  window.addEventListener('pointerup', cancel, true);
  window.addEventListener('pointercancel', cancel, true);
  window.addEventListener('contextmenu', (e) => {
    if (!touch.active || !e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  for (const type of ['mousedown', 'click']) {
    window.addEventListener(type, (e) => {
      if (!swallowClick || !e.isTrusted) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
}

/** Dubbeltryck: telefoner räknar inte alltid klicken i `detail`. */
export function createDoubleTap() {
  let last = -Infinity;
  return (e) => {
    const double = e.detail >= 2 || (touch.active && e.timeStamp - last < 350);
    last = double ? -Infinity : e.timeStamp;
    return double;
  };
}
