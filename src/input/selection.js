import { queueCommand, isAssistable } from '../sim/commands.js';
import { PLAYER_ID } from '../sim/constants.js';
import { needsRepair, getDef } from '../sim/entities.js';

/** Hur långt musen måste dras (pixlar) innan det räknas som lådmarkering. */
const DRAG_THRESHOLD = 5;

/**
 * Id:n för `owner`s entiteter vars skärmposition ligger i rektangeln.
 * Finns det enheter i rutan väljs bara de (byggnader ignoreras), som i SupCom.
 */
export function selectInRect(entities, toScreen, rect, owner) {
  const x0 = Math.min(rect.x0, rect.x1);
  const x1 = Math.max(rect.x0, rect.x1);
  const y0 = Math.min(rect.y0, rect.y1);
  const y1 = Math.max(rect.y0, rect.y1);
  const inside = entities.filter((e) => {
    if (e.owner !== owner || (e.kind !== 'unit' && e.kind !== 'structure')) return false;
    const p = toScreen(e);
    return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  });
  // Som FA-motorn: bara det med bästa (lägsta) SelectionPriority i rutan väljs.
  const best = Math.min(...inside.map(selectionPriority));
  return inside.filter((e) => selectionPriority(e) === best).map((e) => e.id);
}

/** Två klick på samma typ inom så här många ms räknas som ett dubbelklick. */
const DOUBLE_CLICK_MS = 350;

/**
 * Id:n för `owner`s entiteter av typen `type` som syns på skärmen
 * (`width` × `height` pixlar), som när man dubbelklickar på en enhet i FA.
 */
export function selectSameTypeOnScreen(entities, toScreen, width, height, owner, type) {
  return entities.filter((e) => {
    if (e.owner !== owner || e.type !== type) return false;
    const p = toScreen(e);
    return p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height;
  }).map((e) => e.id);
}

/**
 * FA:s General.SelectionPriority: stridsenheter 1 (standard), ACU och ingenjörer 3,
 * byggnader 5. En lådmarkering med blandat innehåll tar bara den lägsta.
 */
export function selectionPriority(e) {
  const def = getDef(e.type);
  return def?.selectionPriority ?? (e.kind === 'structure' ? 5 : 1);
}

/**
 * Vänsterklick/dra markerar. Högerklick ger flyttorder, fabrikswaypoint eller assist (Shift köar).
 * `selection` är ett Set med entitets-id:n.
 */
export function createSelectionInput(canvas, boxEl, view, world, selection, ui = {}) {
  let drag = null; // { x0, y0, x1, y1, shift, active }
  let lastClick = { type: null, time: -Infinity };

  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toNdc = ({ x, y }) => ({
    x: (x / canvas.clientWidth) * 2 - 1,
    y: -(y / canvas.clientHeight) * 2 + 1,
  });

  function select(ids, additive) {
    if (!additive) selection.clear();
    if (additive && ids.length === 1 && selection.has(ids[0])) {
      selection.delete(ids[0]);
      return;
    }
    for (const id of ids) selection.add(id);
  }

  /** Ordern för läget i `ui.mode` ('move', 'attack' eller 'overcharge') i punkten `p`. */
  function modeOrder(p, queue) {
    const ndc = toNdc(p);
    const ids = [...selection];
    const target = world.entities.find((ent) => ent.id === view.pickEntityAtNdc(ndc.x, ndc.y));
    const enemy = target && target.owner !== PLAYER_ID && target.owner !== 0 ? target : null;
    if (ui.mode === 'move' || (ui.mode === 'attack' && !enemy)) {
      // Attack på marken är attack-move: gå dit och anfall det som syns på vägen.
      const ground = view.pickAtNdc(ndc.x, ndc.y);
      const type = ui.mode === 'move' ? 'move' : 'attackMove';
      if (ground) queueCommand(world, { type, owner: PLAYER_ID, ids, x: ground.x, z: ground.z, queue });
    } else if (enemy) {
      queueCommand(world, { type: ui.mode, owner: PLAYER_ID, ids, targetId: enemy.id, queue });
    } else {
      return; // Overcharge kräver ett mål: läget ligger kvar
    }
    if (!queue) ui.mode = null;
  }

  /** Lägger en patrullpunkt i `p`. Med `queue` ligger läget kvar för fler. */
  function patrolPoint(p, queue) {
    const ndc = toNdc(p);
    const ground = view.pickAtNdc(ndc.x, ndc.y);
    if (ground) {
      queueCommand(world, { type: 'patrol', owner: PLAYER_ID, ids: [...selection], x: ground.x, z: ground.z, queue });
    }
    if (queue) ui.patrolPlaced = true;
    else ui.mode = null;
  }

  const isBuilder = (id) => {
    // Byggare = enheter med byggkraft (ACU, ingenjörer); fabriker räknas inte.
    const ent = world.entities.find((x) => x.id === id);
    return ent?.kind === 'unit' && (getDef(ent.type)?.buildPower ?? 0) > 0;
  };

  /** Den naturliga ordern för det som finns i `p`: gå, anfall, reparera, återvinn eller assistera. */
  function contextOrder(p, queue) {
    const ids = [...selection];
    if (ids.length === 0) return;
    const ndc = toNdc(p);
    // Högerklick på något eget som går att assistera: en ofärdig byggnad,
    // en annan enhet, en fabrik eller en byggnad som kan uppgraderas (t.ex.
    // en Mass Extractor). Simuleringen avgör vilka som kan hjälpa.
    const targetId = view.pickEntityAtNdc(ndc.x, ndc.y);
    const target = world.entities.find((ent) => ent.id === targetId);
    const assistable = target?.owner === PLAYER_ID && isAssistable(target);
    // Högerklick på en fiende: anfall.
    if (target && target.owner !== PLAYER_ID && target.owner !== 0) {
      queueCommand(world, { type: 'attack', owner: PLAYER_ID, ids, targetId, queue });
      return;
    }
    // Högerklick på ett vrak: byggare återvinner det, övriga går dit (som i FA).
    let moveIds = ids;
    if (target?.kind === 'wreck') {
      const builders = ids.filter(isBuilder);
      if (builders.length > 0) queueCommand(world, { type: 'reclaim', owner: PLAYER_ID, ids: builders, targetId, queue });
      moveIds = ids.filter((id) => !isBuilder(id));
      if (moveIds.length === 0) return;
    } else if (target?.owner === PLAYER_ID && needsRepair(target) && ids.some((id) => id !== targetId)) {
      // Byggare reparerar; övriga assisterar (följer och skyddar) en skadad enhet.
      queueCommand(world, { type: 'repair', owner: PLAYER_ID, ids: ids.filter(isBuilder), targetId, queue });
      if (target.kind === 'unit') {
        const others = ids.filter((id) => id !== targetId && !isBuilder(id));
        if (others.length > 0) queueCommand(world, { type: 'assist', owner: PLAYER_ID, ids: others, targetId, queue });
      }
      return;
    }
    const helpers = ids.filter((id) => id !== targetId);
    if (assistable && helpers.length > 0) {
      queueCommand(world, { type: 'assist', owner: PLAYER_ID, ids: helpers, targetId, queue });
      return;
    }
    const ground = view.pickAtNdc(ndc.x, ndc.y);
    if (!ground) return;
    // Enheter går dit, fabriker får en waypoint dit.
    const order = { owner: PLAYER_ID, ids: moveIds, x: ground.x, z: ground.z, queue };
    queueCommand(world, { type: 'move', ...order });
    queueCommand(world, { type: 'setRally', ...order });
  }

  /** Klick i `p`: markera det som finns där. Två snabba klick tar alla av samma typ i bild. */
  function clickSelect(p, additive) {
    const ndc = toNdc(p);
    const id = view.pickEntityAtNdc(ndc.x, ndc.y);
    const picked = world.entities.find((ent) => ent.id === id);
    if (picked?.owner === PLAYER_ID) {
      // Dubbelklick: alla egna av samma typ som syns i bild.
      const now = performance.now();
      const double = lastClick.type === picked.type && now - lastClick.time < DOUBLE_CLICK_MS;
      lastClick = double ? { type: null, time: -Infinity } : { type: picked.type, time: now };
      if (double) {
        if (!additive) selection.clear();
        const ids = selectSameTypeOnScreen(world.entities, (ent) => view.entityScreenPos(ent),
          canvas.clientWidth, canvas.clientHeight, PLAYER_ID, picked.type);
        for (const id of ids) selection.add(id);
      } else {
        select([picked.id], additive);
      }
      ui.inspectId = null;
    } else if (picked) {
      // Fiende eller vrak: visa den i infopanelen, men markera den inte.
      selection.clear();
      ui.inspectId = picked.id;
    } else if (!additive) {
      selection.clear();
      ui.inspectId = null;
    }
  }

  function boxSelect(rect, additive) {
    select(selectInRect(world.entities, (ent) => view.entityScreenPos(ent), rect, PLAYER_ID), additive);
    ui.inspectId = null;
  }

  /** Ritar markeringsrutan, eller döljer den om `rect` är null. */
  function showBox(rect) {
    boxEl.hidden = !rect;
    if (!rect) return;
    boxEl.style.left = `${Math.min(rect.x0, rect.x1)}px`;
    boxEl.style.top = `${Math.min(rect.y0, rect.y1)}px`;
    boxEl.style.width = `${Math.abs(rect.x1 - rect.x0)}px`;
    boxEl.style.height = `${Math.abs(rect.y1 - rect.y0)}px`;
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Patrullpunkter med Shift: när Shift släpps är patrullen klar och nästa
  // klick är ett vanligt klick igen (annars blir en dragmarkering en ny punkt).
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift' && ui.mode === 'patrol' && ui.patrolPlaced) ui.mode = null;
  });

  canvas.addEventListener('mousedown', (e) => {
    const p = local(e);
    // Orderlägen från ordermenyn: vänsterklick ger ordern, högerklick avbryter.
    if (ui.mode === 'move' || ui.mode === 'attack' || ui.mode === 'overcharge') {
      if (e.button === 2) {
        ui.mode = null;
        return;
      }
      if (e.button === 0) modeOrder(p, e.shiftKey);
      return;
    }
    // Patrullläge (P): nästa klick på marken blir en patrullpunkt.
    if (ui.mode === 'patrol' && (e.button === 0 || e.button === 2)) {
      patrolPoint(p, e.shiftKey);
      return;
    }
    if (e.button === 0) {
      drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, shift: e.shiftKey, active: false };
    } else if (e.button === 2) {
      contextOrder(p, e.shiftKey);
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    const p = local(e);
    drag.x1 = p.x;
    drag.y1 = p.y;
    if (!drag.active && Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > DRAG_THRESHOLD) {
      drag.active = true;
    }
    if (drag.active) showBox(drag);
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button !== 0 || !drag) return;
    if (drag.active) boxSelect(drag, drag.shift);
    else clickSelect({ x: drag.x0, y: drag.y0 }, drag.shift);
    showBox(null);
    drag = null;
  });

  return {
    clickSelect,
    boxSelect,
    showBox,

    /**
     * Ett tryck med fingret. Finns inget högerklick, så vad som träffas avgör:
     * egna saker markeras, allt annat blir en order till markerade enheter.
     * `queue` motsvarar Shift.
     */
    tap(p, queue) {
      if (ui.mode === 'context') {
        contextOrder(p, queue);
        if (!queue) ui.mode = null;
        return;
      }
      if (ui.mode === 'patrol') return void patrolPoint(p, queue);
      if (ui.mode) return void modeOrder(p, queue);
      const ndc = toNdc(p);
      const target = world.entities.find((ent) => ent.id === view.pickEntityAtNdc(ndc.x, ndc.y));
      const units = world.entities.filter((ent) => selection.has(ent.id) && ent.kind === 'unit');
      if (target?.owner === PLAYER_ID) {
        // Byggare hjälper till med en ofärdig eller skadad byggnad.
        const help = target.kind === 'structure' && (!target.built || needsRepair(target)) && units.some((u) => isBuilder(u.id));
        if (help) contextOrder(p, queue);
        else clickSelect(p, false);
      } else if (units.length > 0) {
        contextOrder(p, queue);
      } else {
        clickSelect(p, false);
      }
    },

    /** Tar bort id:n för entiteter som inte längre finns. */
    prune() {
      for (const id of selection) {
        if (!world.entities.some((e) => e.id === id)) selection.delete(id);
      }
    },
  };
}
