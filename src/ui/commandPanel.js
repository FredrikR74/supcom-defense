import { PLAYER_ID } from '../sim/constants.js';
import { getDef, getEntity } from '../sim/entities.js';
import structures from '../data/structures.js';
import units from '../data/units.js';
import enhancements from '../data/enhancements.js';
import { enhancementsFor } from '../sim/enhancements.js';
import { upgradeTarget, queueableUnits } from '../sim/upgrades.js';
import { techName } from './tech.js';
import { overchargeOf } from '../sim/overcharge.js';
import { renderBuildMenu, renderFactoryMenu, menuTabs, shortName, TECH_TABS } from './buildMenu.js';

/**
 * Panelen längst ner, över hela skärmens bredd som i FA:
 * - Till vänster (ordermenyn): Move, Attack, Patrol och Stop för enheter,
 *   Overcharge och automatiskt Overcharge för ACU:n, Repeat och Pause för
 *   fabriker, Upgrade/Cancel upgrade och Sell för byggnader.
 * - Till höger (ca 70 %): byggmenyn för markerade byggare och en markerad
 *   ACU:s uppgraderingar, eller fabriksmenyn (se buildMenu.js), med lodräta
 *   flikar för tech-nivåer och uppgraderingsplatser. Fabrikens kö och
 *   byggarens byggkö visas överst i den. Den kan fällas ihop med fliken överst.
 * Byggs bara om när innehållet ändras. All text i spelet är på engelska.
 */

const COLLAPSE_KEY = 'supcom-defense.menuCollapsed';
const loadCollapsed = () => {
  try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
};
const saveCollapsed = (value) => {
  try { localStorage.setItem(COLLAPSE_KEY, value ? '1' : '0'); } catch { /* inte viktigt */ }
};

/** Högsta tech-nivån bland typerna (som FA väljer fliken för en T2-fabrik eller T2-ingenjör). */
function topTech(types) {
  let best = 'TECH1';
  for (const t of types) {
    const tc = getDef(t)?.techCategory ?? 'TECH1';
    if (TECH_TABS.findIndex((x) => x.key === tc) > TECH_TABS.findIndex((x) => x.key === best)) best = tc;
  }
  return best;
}
export function createCommandPanel(el, {
  onBuild, onProduce, onCancelProduce, onRepeat, onPause, onSell, onPatrol, onEnhance, onCancelEnhance,
  onUpgrade, onCancelUpgrade, onCancelOrders, onMode, onStop, onAutoOvercharge,
}) {
  let signature = '';
  /** Markeringen och den högsta tech-nivån förra gången, för att välja tech-flik. */
  let lastSelection = '';
  let lastTop = '';
  /** Bygg- och fabriksmenyn ihopfälld (sparas mellan spel). */
  let collapsed = loadCollapsed();
  /** Framstegsstapel för en uppgradering som pågår, och för byggarens pågående bygge. */
  let upgradeBar = null;
  let builderBar = null;
  /** Framstegsstapel på Cancel upgrade-knappen för ACU:ns uppgradering. */
  let enhanceButtonBar = null;
  /** Enhetstyp -> framstegsstapel i dess produktionsknapp; uppdateras varje frame. */
  let progressBars = new Map();
  /** Framstegsstapel i köns första ruta. */
  let queueBar = null;
  /** Uppgradering -> framstegsstapel i dess ruta; uppdateras varje frame. */
  let enhanceBars = new Map();
  /** Byggmenyns flik ('build' eller en uppgraderingsplats), tech-nivå och ruta under musen. */
  let tab = 'build';
  let tech = 'TECH1';
  let hovered = null;
  /** Ritar om byggmenyns informationsruta; sätts när menyn byggs. */
  let refreshMenu = null;

  /** Som i FA: Ctrl eller Shift gör att ett klick gäller 5 i stället för 1. */
  const batch = (e) => (e.ctrlKey || e.shiftKey || queueing ? 5 : 1);
  /** Knappen Queue på pekskärm är på (motsvarar Shift). */
  let queueing = false;

  /**
   * Fabrikens kö i ordning, där flera av samma typ i rad visas som en ruta med
   * antal (som i FA). Ordningen bevaras: bara intilliggande av samma typ slås
   * ihop, och pilar visar i vilken ordning de kommer ut. Vänsterklick lägger till fler av samma typ, högerklick tar
   * bort från slutet av gruppen; med Ctrl/Shift 5 åt gången.
   */
  function queueStrip(factory) {
    const strip = document.createElement('div');
    strip.className = 'cmd-queue';
    strip.title = 'Left-click: add · Right-click: remove · Shift/Ctrl: 5 at a time';
    const groups = [];
    factory.productionQueue.forEach((type, i) => {
      const last = groups[groups.length - 1];
      if (last?.type === type) last.count++;
      else groups.push({ type, start: i, count: 1 });
    });
    groups.forEach(({ type, start, count }, g) => {
      // Pilar visar i vilken ordning enheterna kommer ut.
      if (g > 0) {
        const arrow = document.createElement('span');
        arrow.className = 'queue-arrow';
        arrow.textContent = '›';
        strip.appendChild(arrow);
      }
      const def = units[type];
      const chip = document.createElement('span');
      chip.className = 'queue-chip' + (start === 0 ? ' queue-current' : '');
      chip.textContent = (def.unitName ?? techName(def)) + (count > 1 ? ` ×${count}` : '');
      if (start === 0) {
        queueBar = document.createElement('span');
        queueBar.className = 'queue-progress';
        chip.appendChild(queueBar);
      }
      chip.addEventListener('mousedown', (e) => e.stopPropagation());
      chip.addEventListener('click', (e) => onProduce(type, batch(e)));
      chip.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        // Ta bort de sista i gruppen, så att den som byggs tas sist.
        const n = Math.min(batch(e), count);
        onCancelProduce(factory.id, start + count - n, n);
      });
      strip.appendChild(chip);
    });
    if (factory.paused) {
      const paused = document.createElement('span');
      paused.className = 'queue-paused';
      paused.textContent = 'Paused';
      strip.appendChild(paused);
    }
    if (factory.repeat) {
      const loop = document.createElement('span');
      loop.className = 'queue-repeat';
      loop.textContent = '↻ repeat';
      strip.appendChild(loop);
    }
    return strip;
  }

  /**
   * Högerklick i fabriksmenyn: ta bort de `n` sista av `type` ur varje fabriks
   * kö (den sista gruppen av typen, så att den som byggs tas sist).
   */
  function removeQueued(factories, type, n) {
    for (const f of factories) {
      const end = f.productionQueue.lastIndexOf(type);
      if (end < 0) continue;
      let start = end;
      while (start > 0 && end - start + 1 < n && f.productionQueue[start - 1] === type) start--;
      onCancelProduce(f.id, start, end - start + 1);
    }
  }

  /**
   * Byggarens kö (FA visar ingenjörens byggkö som fabrikens): byggorder i
   * ordning, flera av samma byggnad i rad som en ruta med antal. Högerklick tar
   * bort den sista i gruppen (Shift/Ctrl: 5), så att den som byggs tas sist.
   */
  function builderStrip(unit) {
    const strip = document.createElement('div');
    strip.className = 'cmd-queue';
    strip.title = 'Build queue · Right-click: remove · Shift/Ctrl: 5 at a time';
    const groups = [];
    unit.orders.forEach((o, i) => {
      if (o.type !== 'build') return;
      const last = groups[groups.length - 1];
      if (last?.structure === o.structure && last.indices[last.indices.length - 1] === i - 1) last.indices.push(i);
      else groups.push({ structure: o.structure, indices: [i] });
    });
    groups.forEach(({ structure, indices }, g) => {
      if (g > 0) {
        const arrow = document.createElement('span');
        arrow.className = 'queue-arrow';
        arrow.textContent = '›';
        strip.appendChild(arrow);
      }
      const chip = document.createElement('span');
      const current = indices[0] === 0;
      chip.className = 'queue-chip' + (current ? ' queue-current' : '');
      chip.textContent = shortName(structure) + (indices.length > 1 ? ` ×${indices.length}` : '');
      if (current) {
        builderBar = document.createElement('span');
        builderBar.className = 'queue-progress';
        chip.appendChild(builderBar);
      }
      chip.addEventListener('mousedown', (e) => e.stopPropagation());
      chip.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        onCancelOrders(unit.id, indices.slice(-Math.min(batch(e), indices.length)));
      });
      strip.appendChild(chip);
    });
    return strip;
  }

  /** En knapp i ordermenyn: symbol, namn och kortkommando (eller en kort status). */
  function button(icon, label, sub, onClick, { active = false, disabled = false, title = '' } = {}) {
    const b = document.createElement('button');
    if (title) b.title = title;
    b.className = 'cmd' + (active ? ' cmd-active' : '') + (disabled ? ' cmd-disabled' : '');
    b.innerHTML = `<span class="cmd-icon">${icon}</span><span class="cmd-label">${label}</span>` +
      (sub ? `<span class="cmd-sub">${sub}</span>` : '');
    b.addEventListener('click', (e) => { if (!disabled) onClick(e); });
    // Klick på panelen ska inte nå spelplanen.
    b.addEventListener('mousedown', (e) => e.stopPropagation());
    return b;
  }

  return {
    update(world, selection, ui) {
      queueing = Boolean(ui.queue);
      const selected = world.entities.filter((e) => selection.has(e.id) && e.owner === PLAYER_ID);

      const buildable = new Set();
      for (const e of selected) {
        if (e.kind === 'unit') for (const t of units[e.type].builds ?? []) buildable.add(t);
      }
      // Även ofärdiga fabriker: man kan köa medan de byggs.
      const factories = selected.filter((e) => e.kind === 'structure' && structures[e.type].produces);
      // Medan en fabrik uppgraderas går nästa tech-nivås enheter också att köa.
      const producible = new Set(factories.flatMap(queueableUnits));
      const queued = (type) => factories.reduce(
        (n, e) => n + e.productionQueue.filter((t) => t === type).length, 0);
      const repeat = factories.length > 0 && factories.every((f) => f.repeat);
      const paused = factories.length > 0 && factories.every((f) => f.paused);
      // Uppgraderingar visas för den första markerade enheten som kan få några (ACU:n).
      const enhanceable = selected.find((e) => e.kind === 'unit' && enhancementsFor(e.type).length) ?? null;
      const enhanceOrders = enhanceable?.orders.filter((o) => o.type === 'enhance') ?? [];
      const sellable = selected.filter((e) => e.kind === 'structure' && getDef(e.type).cost && !getDef(e.type).unsellable);
      // Byggnader som kan uppgraderas (alla till samma typ som den första) och som uppgraderas just nu.
      const upgradeTo = selected.map(upgradeTarget).find(Boolean) ?? null;
      const upgradable = selected.filter((e) => upgradeTarget(e) === upgradeTo && upgradeTo);
      const upgrading = selected.filter((e) => e.kind === 'structure' && e.upgrade);

      // Framsteget ändras varje frame, så det uppdateras utan att panelen byggs om.
      const updateProgress = () => {
        if (queueBar && queueFactory) {
          queueBar.style.width = `${(queueFactory.built ? queueFactory.productionProgress : 0) * 100}%`;
        }
        for (const [type, bar] of progressBars) {
          const busy = factories.filter((f) => f.built && f.productionQueue[0] === type);
          const pct = busy.length ? Math.max(...busy.map((f) => f.productionProgress)) * 100 : 0;
          bar.style.width = `${pct}%`;
        }
        for (const [key, bar] of enhanceBars) {
          const order = enhanceOrders.find((o) => o.enhancement === key);
          bar.style.width = `${(order?.progress ?? 0) * 100}%`;
        }
        // Bara den som pågår (först i ACU:ns order) har framsteg.
        const enhancing = enhanceable?.orders[0]?.type === 'enhance' ? enhanceable.orders[0] : null;
        if (enhanceButtonBar) enhanceButtonBar.style.width = `${(enhancing?.progress ?? 0) * 100}%`;
        if (upgradeBar && upgrading[0]) upgradeBar.style.width = `${upgrading[0].upgrade.progress * 100}%`;
        if (builderBar && queueBuilder) {
          const site = queueBuilder.buildJob?.kind === 'structure' ? getEntity(world, queueBuilder.buildJob.targetId) : null;
          builderBar.style.width = `${(site?.progress ?? 0) * 100}%`;
        }
        refreshMenu?.();
      };

      const hasUnits = selected.some((e) => e.kind === 'unit');
      // ACU:n (den första markerade som kan skjuta Overcharge) och lagrad energi.
      const ocUnit = selected.find((e) => overchargeOf(e)) ?? null;
      const overcharger = ocUnit ? { unit: ocUnit, oc: overchargeOf(ocUnit) } : null;
      const energy = world.players[PLAYER_ID].economy.energy.stored;
      if (!menuTabs(enhanceable).some((t) => t.key === tab)) tab = 'build';
      // Kön visas för en markerad fabrik (den första om flera är markerade).
      const queueFactory = factories[0] ?? null;
      const builders = selected.filter((e) => e.kind === 'unit' && units[e.type].builds?.length);
      // Byggkön visas för den första markerade byggaren som har byggorder.
      const queueBuilder = queueFactory ? null : builders.find((e) => e.orders.some((o) => o.type === 'build')) ?? null;
      const builderOrders = queueBuilder?.orders.filter((o) => o.type === 'build').map((o) => [o.structure, o.x, o.z]) ?? [];

      // Ny markering, eller en fabrik som blivit T2: välj den högsta tech-nivån, som i FA.
      const selectionKey = selected.map((e) => e.id).join(',');
      const top = topTech(factories.length ? producible : buildable);
      if (selectionKey !== lastSelection || top !== lastTop) tech = top;
      lastSelection = selectionKey;
      lastTop = top;
      const sig = JSON.stringify([
        hasUnits, ui.mode, queueFactory?.id, queueFactory?.productionQueue,
        [...buildable], [...producible].map((t) => [t, queued(t)]), factories.length, repeat, paused,
        sellable.length, ui.placing?.type, enhanceable?.id, enhanceable?.enhancements,
        enhanceOrders.map((o) => o.enhancement), tab, tech,
        upgradable.map((e) => e.id), upgrading.map((e) => [e.id, e.upgrade.to]),
        queueBuilder?.id, builderOrders, collapsed,
        ocUnit?.id, ocUnit?.autoOvercharge, overcharger && energy >= overcharger.oc.energyRequired,
      ]);
      if (sig === signature) {
        updateProgress();
        return;
      }
      signature = sig;

      el.replaceChildren();
      progressBars = new Map();
      enhanceBars = new Map();
      refreshMenu = null;
      queueBar = null;
      upgradeBar = null;
      builderBar = null;
      enhanceButtonBar = null;

      // Ordermenyn till vänster.
      const orders = document.createElement('div');
      orders.className = 'bar-orders';
      const grid = document.createElement('div');
      grid.className = 'ord-grid';
      orders.appendChild(grid);
      if (hasUnits) {
        grid.appendChild(button('➜', 'Move', '', () => onMode('move'), {
          active: ui.mode === 'move', title: 'Move: click a point (Shift queues)',
        }));
        grid.appendChild(button('✛', 'Attack', '', () => onMode('attack'), {
          active: ui.mode === 'attack', title: 'Attack: click an enemy, or the ground to attack-move (Shift queues)',
        }));
        grid.appendChild(button('⟲', 'Patrol', 'P', () => onMode('patrol'), { active: ui.mode === 'patrol' }));
        grid.appendChild(button('■', 'Stop', 'H', () => onStop(), { title: 'Stop: clear all orders' }));
      }
      if (overcharger) {
        const ready = energy >= overcharger.oc.energyRequired;
        grid.appendChild(button('ϟ', 'Overcharge', 'O', () => onMode('overcharge'), {
          active: ui.mode === 'overcharge',
          disabled: !ready,
          title: `Overcharge: click an enemy. Needs ${overcharger.oc.energyRequired} stored energy; ` +
            `drains 6 energy per point of damage (${overcharger.oc.minDamage}–${overcharger.oc.maxDamage} damage).`,
        }));
        grid.appendChild(button('ϟ', 'Auto OC', '',
          () => onAutoOvercharge(!overcharger.unit.autoOvercharge), {
            active: Boolean(overcharger.unit.autoOvercharge),
            title: 'Auto-Overcharge: fire Overcharge at the cannon\'s target whenever there is enough energy',
          }));
      }
      if (enhanceOrders.length) {
        const b = button('✕', 'Cancel', '',
          () => onCancelEnhance(enhanceOrders[0].enhancement), { title: `Cancel ${enhancements[enhanceOrders[0].enhancement].name}` });
        enhanceButtonBar = document.createElement('span');
        enhanceButtonBar.className = 'cmd-progress';
        b.appendChild(enhanceButtonBar);
        grid.appendChild(b);
      }
      if (factories.length) {
        grid.appendChild(button('↻', 'Repeat', '', () => onRepeat(!repeat), { active: repeat, title: `Repeat: ${repeat ? 'on' : 'off'}` }));
        grid.appendChild(button('❚❚', 'Pause', '', () => onPause(!paused), { active: paused, title: paused ? 'Paused' : 'Running' }));
      }
      if (upgradable.length) {
        const def = structures[upgradeTo];
        const time = def.buildTime / structures[upgradable[0].type].buildPower;
        grid.appendChild(button('⬆', 'Upgrade', '', () => onUpgrade(upgradable.map((e) => e.id)), {
          title: `Upgrade to ${def.name} (Tech ${def.techCategory.slice(-1)}): ${def.cost.mass} mass, ` +
            `${def.cost.energy} energy, ${Math.round(time)} s` + (upgradable.length > 1 ? ` each (${upgradable.length})` : ''),
        }));
      }
      if (upgrading.length) {
        const b = button('✕', 'Cancel', '',
          () => onCancelUpgrade(upgrading.map((e) => e.id)), { title: `Cancel the upgrade to ${shortName(upgrading[0].upgrade.to)}` });
        upgradeBar = document.createElement('span');
        upgradeBar.className = 'cmd-progress';
        b.appendChild(upgradeBar);
        grid.appendChild(b);
      }
      if (sellable.length) {
        grid.appendChild(button('$', 'Sell', 'Del', () => onSell(), { title: 'Sell (Delete)' }));
      }

      // Byggmenyn till höger, med fabrikens kö eller byggarens byggkö överst.
      const header = queueFactory?.productionQueue.length ? queueStrip(queueFactory)
        : queueBuilder ? builderStrip(queueBuilder) : null;
      const build = document.createElement('div');
      build.className = 'bar-build';
      let menu = null;
      if (!collapsed && builders.length) {
        menu = renderBuildMenu({
          buildable: [...buildable],
          powerFor: (type) => builders.filter((e) => units[e.type].builds.includes(type))
            .reduce((sum, e) => sum + units[e.type].buildPower, 0),
          enhanceable,
          enhanceOrders,
          enhancePower: enhanceable ? units[enhanceable.type].buildPower : 0,
          tab,
          tech,
          placing: ui.placing?.type,
          hovered,
          header,
        }, {
          onTab: (key) => { tab = key; signature = ''; },
          onTech: (key) => { tech = key; signature = ''; },
          onHover: (key) => { hovered = key; },
          onBuild,
          onEnhance: (key, queue) => onEnhance(key, queue || queueing),
          onCancelEnhance,
        });
        enhanceBars = menu.bars;
      } else if (!collapsed && factories.length) {
        menu = renderFactoryMenu({
          producible: [...producible],
          queued,
          power: structures[factories[0].type].buildPower,
          tech,
          hovered,
          header,
        }, {
          // Som i FA: Ctrl- eller Shift-klick köar 5 åt gången, högerklick tar bort.
          onProduce: (type, e) => onProduce(type, batch(e)),
          onRemove: (type, e) => removeQueued(factories, type, batch(e)),
          onTech: (key) => { tech = key; signature = ''; },
          onHover: (key) => { hovered = key; },
        });
        progressBars = menu.bars;
      }
      if (menu) {
        build.appendChild(menu.root);
        refreshMenu = menu.refresh;
      } else if (header) {
        build.appendChild(header);
      }

      // Fliken som fäller ihop eller fäller ut byggmenyn.
      if (builders.length || factories.length) {
        const toggle = document.createElement('button');
        toggle.className = 'cmd-collapse';
        toggle.textContent = collapsed ? '▴ Show menu' : '▾ Hide menu';
        toggle.title = collapsed ? 'Show the build menu' : 'Hide the build menu (stays hidden until shown again)';
        toggle.addEventListener('mousedown', (e) => e.stopPropagation());
        toggle.addEventListener('click', () => {
          collapsed = !collapsed;
          saveCollapsed(collapsed);
          signature = '';
        });
        el.appendChild(toggle);
      }
      if (grid.childElementCount) el.appendChild(orders);
      if (build.childElementCount) el.appendChild(build);
      el.classList.toggle('bar-narrow', !build.childElementCount);
      el.hidden = !grid.childElementCount && !build.childElementCount;
      document.body.classList.toggle('has-bar', !el.hidden);
      updateProgress();
    },
  };
}
