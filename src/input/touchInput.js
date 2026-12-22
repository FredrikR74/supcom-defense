import { HOLD_MS, SLOP } from './touchMode.js';

/**
 * Fingrar på spelplanen:
 * - dra med ett finger: flytta kameran (marken följer fingret)
 * - nyp eller dra med två: zooma och flytta
 * - tryck: `onTap(p)`
 * - håll still och dra: markeringsruta, `onBox(rect, färdig)`; släpp utan att
 *   dra ger `onHold(p)`
 * - `grab(p)` kan ta över ett drag (t.ex. för att flytta en byggnad som placeras):
 *   den returnerar en funktion som får fingrets läge, eller null.
 * Punkter är i pixlar från spelplanens övre vänstra hörn.
 */
export function createTouchInput(canvas, rig, { onTap, onBox, onHold, grab = () => null }) {
  /** Fingrar på skärmen: id -> senaste läget. */
  const fingers = new Map();
  /** 'press' (ännu oklart), 'pan', 'grab', 'box', 'pinch' eller 'done' (väntar på att alla släpper). */
  let state = null;
  let start = null;
  let mover = null;
  let timer = null;

  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const ndc = (p) => ({ x: (p.x / canvas.clientWidth) * 2 - 1, y: -(p.y / canvas.clientHeight) * 2 + 1 });
  const rectTo = (p) => ({ x0: start.x, y0: start.y, x1: p.x, y1: p.y });
  const pinch = () => {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  function reset() {
    clearTimeout(timer);
    if (state === 'box') onBox(null, false);
    state = null;
    mover = null;
  }

  // Utan detta skickar webbläsaren också mushändelser för varje tryck.
  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    canvas.setPointerCapture?.(e.pointerId);
    const p = local(e);
    fingers.set(e.pointerId, p);
    if (fingers.size === 1) {
      state = 'press';
      start = p;
      timer = setTimeout(() => {
        state = 'box';
        navigator.vibrate?.(15);
        onBox(rectTo(start), false);
      }, HOLD_MS);
    } else {
      reset();
      state = fingers.size === 2 ? 'pinch' : 'done';
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const prev = fingers.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    if (state === 'pinch') {
      const before = pinch();
      fingers.set(e.pointerId, p);
      const after = pinch();
      const at = ndc(after);
      rig.drag(ndc(before), at);
      rig.zoomAt(at.x, at.y, before.d / after.d);
      return;
    }
    fingers.set(e.pointerId, p);
    if (state === 'press' && Math.hypot(p.x - start.x, p.y - start.y) > SLOP) {
      clearTimeout(timer);
      mover = grab(start);
      state = mover ? 'grab' : 'pan';
      if (state === 'pan') rig.drag(ndc(start), ndc(p));
    } else if (state === 'pan') {
      rig.drag(ndc(prev), ndc(p));
    }
    if (state === 'grab') mover(p);
    if (state === 'box') onBox(rectTo(p), false);
  });

  const lift = (e) => {
    if (!fingers.has(e.pointerId)) return;
    const p = local(e);
    fingers.delete(e.pointerId);
    const ended = state;
    const cancelled = e.type === 'pointercancel';
    if (ended === 'pinch' || ended === 'done') {
      // Fingret som är kvar ska inte bli ett tryck.
      state = fingers.size > 0 ? 'done' : null;
      return;
    }
    reset();
    if (cancelled) return;
    if (ended === 'press') onTap(start);
    if (ended === 'box') {
      if (Math.hypot(p.x - start.x, p.y - start.y) > SLOP) onBox(rectTo(p), true);
      else onHold(start);
    }
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
}
