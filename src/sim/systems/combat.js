import { TICK_SECONDS } from '../constants.js';
import { createSpatialHash } from '../spatialHash.js';
import { getDef, getEntity, removeEntity, addWreck, weaponOf } from '../entities.js';
import { recordDamage, disperseVeterancy } from '../veterancy.js';
import { updateGuardEngagement } from '../guard.js';
import { enemyShields, absorbProjectile } from '../shields.js';
import { isDetected } from '../intel.js';
import { getHeight } from '../terrain.js';
import { ENEMY_ID } from '../constants.js';
import { createTargetContext, chooseEnemyTarget, isRetargetTick } from '../enemyAi.js';
import { resolveOvercharge } from '../overcharge.js';

/** Hur nära nedslagspunkten en entitets kant måste vara för att träffas. */
const HIT_TOLERANCE = 0.3;
/** Tornet skjuter när det pekar inom så här många radianer från målet. */
const AIM_TOLERANCE = 0.25;
/** Bågens höjd mitt på vägen, som andel av skottets längd (artilleri och missiler). */
const ARC_HEIGHT = 0.35;
/** Terrängen måste vara så här mycket över skottets bana för att stoppa det. */
const TERRAIN_CLEARANCE = 0.3;
/** Direktskjutande vapen siktar så här högt över marken vid målet (målets mitt). */
const TARGET_HEIGHT = 0.6;

/**
 * Absolut höjd för ett skott vid (x, z), från mynningen (p.y0) till målet
 * (p.y1). Direktskjutande skott flyger i en rak linje, artilleri och missiler
 * i en båge. Används av både simuleringen (skottet slår ner i terräng som är
 * högre än banan, som i FA) och renderingen.
 */
export function projectileHeight(p, x, z) {
  const total = Math.hypot(p.tx - p.sx, p.tz - p.sz) || 1;
  const t = Math.min(1, Math.hypot(x - p.sx, z - p.sz) / total);
  const line = p.y0 + (p.y1 - p.y0) * t;
  return p.ballistic ? line + 4 * ARC_HEIGHT * total * t * (1 - t) : line;
}

/** Avstånd mellan provpunkterna när skottlinjen mot ett mål kontrolleras. */
const LINE_OF_FIRE_STEP = 0.5;
/** Så här många tick gäller en kontroll av skottlinjen för en attackorder. */
const LINE_OF_FIRE_TICKS = 5;

/**
 * Når ett skott från `e` med vapnet `weapon` fram till (tx, tz), eller slår det
 * i terrängen på vägen? Samma bana (rak eller båge) och samma regel som
 * projectileSystem använder. Fienden skjuter bara när skottet når fram (spelarens
 * enheter skjuter som i FA, även in i en kulle).
 */
export function hasLineOfFire(world, e, weapon, tx, tz) {
  const terrain = world.terrain;
  if (!terrain) return true;
  const p = {
    sx: e.x, sz: e.z, tx, tz,
    y0: getHeight(terrain, e.x, e.z) + (weapon.muzzleHeight ?? 1),
    y1: getHeight(terrain, tx, tz) + (weapon.ballistic ? 0 : TARGET_HEIGHT),
    ballistic: Boolean(weapon.ballistic),
  };
  const total = Math.hypot(tx - e.x, tz - e.z);
  // Sista biten (målets egen ruta) räknas inte: där slår skottet ner ändå.
  for (let d = LINE_OF_FIRE_STEP; d < total - LINE_OF_FIRE_STEP; d += LINE_OF_FIRE_STEP) {
    const x = e.x + ((tx - e.x) * d) / total;
    const z = e.z + ((tz - e.z) * d) / total;
    if (getHeight(terrain, x, z) > projectileHeight(p, x, z) + TERRAIN_CLEARANCE) return false;
  }
  return true;
}

/**
 * Skottlinjen från fienden `e` mot målet för dess attackorder, sparad på ordern
 * i LINE_OF_FIRE_TICKS tick. Spelarens enheter har alltid fri skottlinje (FA).
 */
export function orderLineOfFire(world, e, order, t, weapon) {
  if (e.owner !== ENEMY_ID || !world.terrain) return true;
  const c = order.lineOfFire;
  if (c && c.targetId === t.id && world.tick - c.tick < LINE_OF_FIRE_TICKS) return c.ok;
  const ok = hasLineOfFire(world, e, weapon, t.x, t.z);
  order.lineOfFire = { targetId: t.id, tick: world.tick, ok };
  return ok;
}

/** Max antal händelser som sparas om ingen läser dem (t.ex. i tester). */
const MAX_EVENTS = 2000;

const isTargetable = (e) => e.kind === 'unit' || e.kind === 'structure';
const areEnemies = (a, b) => a.owner !== b.owner && a.owner !== 0 && b.owner !== 0;

/** Vapnet för en entitet som kan skjuta just nu (byggnader måste vara klara), annars null. */
export function activeWeapon(e) {
  if (!isTargetable(e) || (e.kind === 'structure' && !e.built)) return null;
  return weaponOf(e);
}

/**
 * Kan vapnet skjuta på `t` på avståndet `dist` (till kanten)? Luftvärn
 * (`antiAir`) skjuter bara på flyg, och inget vapen skjuter närmare än sin
 * minsta räckvidd (FA:s MinRadius).
 */
export function canTarget(weapon, t, dist) {
  if (Boolean(weapon.antiAir) !== Boolean(getDef(t.type)?.air)) return false;
  return dist <= weapon.range && dist >= (weapon.minRange ?? 0);
}

/** Avstånd från `a`s mitt till `b`s kant. */
export function edgeDistance(a, b) {
  return Math.hypot(b.x - a.x, b.z - a.z) - b.radius;
}

function emit(world, event) {
  world.events.push(event);
  if (world.events.length > MAX_EVENTS) world.events.splice(0, world.events.length - MAX_EVENTS);
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function buildHash(world) {
  const hash = createSpatialHash(4);
  let maxRadius = 0;
  for (const e of world.entities) {
    if (!isTargetable(e)) continue;
    hash.insert(e);
    maxRadius = Math.max(maxRadius, e.radius);
  }
  return { hash, maxRadius };
}

/**
 * Målprioritet som i FA (TargetPriorities för t.ex. Mantis): först mobila
 * enheter, sedan försvarsbyggnader, sedan allt annat. BENIGN-byggnader som
 * murar skjuts aldrig på automatiskt. Lägre tal = viktigare, null = aldrig.
 */
export function targetPriority(t) {
  const def = getDef(t.type);
  if (def?.benign) return null;
  if (t.kind === 'unit') return 0;
  if (def?.weapon) return 1;
  return 2;
}

/**
 * Varje entitet med vapen behåller sitt mål så länge det lever och är inom
 * räckvidd, annars väljs det viktigaste målet inom räckvidd (närmast vid lika).
 * Vapen väljer bara mål som syns eller finns på radar (intel.js).
 * Fienden väljer mål med poäng och ser över sitt val med jämna mellanrum (enemyAi.js).
 */
export function targetingSystem(world) {
  updateGuardEngagement(world);
  const { hash, maxRadius } = buildHash(world);
  let ctx = null;
  for (const e of world.entities) {
    const weapon = activeWeapon(e);
    if (!weapon) continue;

    // En attackorder bestämmer målet så fort det är inom räckvidd.
    const order = e.orders?.[0];
    if (order?.type === 'attack' || order?.type === 'overcharge') {
      const t = getEntity(world, order.targetId);
      if (t && t.hp > 0 && isDetected(e.owner, t) && canTarget(weapon, t, edgeDistance(e, t)) &&
          orderLineOfFire(world, e, order, t, weapon)) {
        e.targetId = t.id;
        continue;
      }
    }

    const current = e.targetId ? getEntity(world, e.targetId) : null;
    // Ett mål som försvunnit i dimman släpps, som i FA.
    const keep = current && current.hp > 0 && isDetected(e.owner, current) && canTarget(weapon, current, edgeDistance(e, current));

    if (e.owner === ENEMY_ID) {
      if (keep && !isRetargetTick(world, e)) continue;
      ctx ??= createTargetContext(world);
      const candidates = [];
      for (const t of hash.queryRadius(e.x, e.z, weapon.range + maxRadius)) {
        if (!areEnemies(e, t) || t.hp <= 0 || !isDetected(e.owner, t) || getDef(t.type)?.benign) continue;
        const d = edgeDistance(e, t);
        // Bara mål som skottet når fram till, inte genom en kulle.
        if (canTarget(weapon, t, d) && hasLineOfFire(world, e, weapon, t.x, t.z)) candidates.push({ t, d });
      }
      const still = keep && candidates.some((c) => c.t === current);
      e.targetId = chooseEnemyTarget(ctx, e, weapon, candidates, still ? current : null)?.id ?? null;
      continue;
    }
    if (keep) continue;

    let best = null;
    let bestPrio = Infinity;
    let bestDist = Infinity;
    for (const t of hash.queryRadius(e.x, e.z, weapon.range + maxRadius)) {
      if (!areEnemies(e, t) || t.hp <= 0 || !isDetected(e.owner, t)) continue;
      const prio = targetPriority(t);
      if (prio === null) continue;
      const d = edgeDistance(e, t);
      if (!canTarget(weapon, t, d)) continue;
      if (prio < bestPrio || (prio === bestPrio && d < bestDist)) {
        best = t;
        bestPrio = prio;
        bestDist = d;
      }
    }
    e.targetId = best?.id ?? null;
  }
}

/**
 * Var ett direktskjutande vapen ska sikta för att träffa ett mål som rör sig
 * (FA:s LeadTarget): punkten där målet, med sin fart från senaste ticket, och
 * en projektil med farten `speed` från skytten möts. Står målet still, eller
 * hinner projektilen aldrig ikapp, siktas det på där målet är nu.
 */
export function leadPoint(shooter, target, speed) {
  const vx = target.prevX === undefined ? 0 : (target.x - target.prevX) / TICK_SECONDS;
  const vz = target.prevZ === undefined ? 0 : (target.z - target.prevZ) / TICK_SECONDS;
  if (vx === 0 && vz === 0) return { x: target.x, z: target.z };
  // |d + v·t| = speed·t  =>  (v·v - s²)t² + 2(d·v)t + d·d = 0
  const dx = target.x - shooter.x;
  const dz = target.z - shooter.z;
  const a = vx * vx + vz * vz - speed * speed;
  const b = 2 * (dx * vx + dz * vz);
  const c = dx * dx + dz * dz;
  let t;
  if (Math.abs(a) < 1e-9) {
    t = b < 0 ? -c / b : -1;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return { x: target.x, z: target.z };
    const r = Math.sqrt(disc);
    const t1 = (-b - r) / (2 * a);
    const t2 = (-b + r) / (2 * a);
    t = Math.min(t1, t2) > 0 ? Math.min(t1, t2) : Math.max(t1, t2);
  }
  if (!(t > 0)) return { x: target.x, z: target.z };
  return { x: target.x + vx * t, z: target.z + vz * t };
}

/** Vrider torn, räknar ner omladdning och skjuter projektiler mot målen. */
export function weaponsSystem(world) {
  for (const e of world.entities) {
    const weapon = activeWeapon(e);
    if (!weapon) continue;
    // Omladdningen får gå under noll så att restid förs vidare och eldhastigheten
    // blir exakt, men laddar inte upp "sparade" skott när vapnet inte har mål.
    e.weaponCooldown = (e.weaponCooldown ?? 0) - TICK_SECONDS;
    const target = e.targetId ? getEntity(world, e.targetId) : null;
    if (!target) {
      e.weaponCooldown = Math.max(0, e.weaponCooldown);
      if (e.kind === 'unit') e.turretHeading = undefined; // tornet pekar framåt igen
      continue;
    }

    // Direktskjutande vapen leder målet; artilleri skjuter mot där målet står.
    const aim = weapon.ballistic ? { x: target.x, z: target.z } : leadPoint(e, target, weapon.projectileSpeed);
    const want = Math.atan2(aim.x - e.x, aim.z - e.z);
    let aimed = true;
    if (weapon.turnRate) {
      const current = e.turretHeading ?? e.heading ?? 0;
      const diff = wrapAngle(want - current);
      const maxTurn = (weapon.turnRate * Math.PI / 180) * TICK_SECONDS;
      e.turretHeading = current + Math.max(-maxTurn, Math.min(maxTurn, diff));
      aimed = Math.abs(wrapAngle(want - e.turretHeading)) <= AIM_TOLERANCE;
    } else if (e.kind === 'unit' && e.x === e.prevX && e.z === e.prevZ) {
      e.heading = want; // stillastående enheter vänder sig mot målet
    }

    if (!aimed) {
      e.weaponCooldown = Math.max(0, e.weaponCooldown);
      continue;
    }
    if (e.weaponCooldown > 1e-9) continue;
    e.weaponCooldown += 1 / weapon.rateOfFire;
    fireProjectiles(world, e, weapon, target, aim);
  }
}

/**
 * Skjuter en salva från `e` mot `aim` (siktpunkten för `target`). `extra`
 * läggs på varje projektil (t.ex. Overcharge, se overcharge.js).
 */
export function fireProjectiles(world, e, weapon, target, aim, extra = {}) {
  // Skotten flyger i en absolut bana (rak eller båge) och kan slå i terrängen.
  const arc = world.terrain ? {
    y0: getHeight(world.terrain, e.x, e.z) + (weapon.muzzleHeight ?? 1),
    y1: getHeight(world.terrain, aim.x, aim.z) + (weapon.ballistic ? 0 : TARGET_HEIGHT),
  } : {};
  // En salva kan vara flera projektiler (FA:s ProjectilesPerOnFire).
  for (let k = 0; k < (weapon.projectiles ?? 1); k++) {
    world.projectiles.push({
      ...arc,
      owner: e.owner,
      sourceId: e.id,
      targetId: target.id,
      /** Skyttens typ, så att renderingen kan rita rätt sorts skott. */
      source: e.type,
      x: e.x,
      z: e.z,
      prevX: e.x,
      prevZ: e.z,
      tx: aim.x,
      tz: aim.z,
      sx: e.x,
      sz: e.z,
      ballistic: Boolean(weapon.ballistic),
      y: weapon.muzzleHeight ?? 1,
      speed: weapon.projectileSpeed,
      damage: weapon.damage,
      damageRadius: weapon.damageRadius ?? 0,
      /** Läge i salvan, från -0,5 till 0,5 (0 för enstaka skott), så att den ritas utspridd. */
      spread: (k + 0.5) / (weapon.projectiles ?? 1) - 0.5,
      ...extra,
    });
  }
  emit(world, {
    type: 'fire', owner: e.owner, source: e.type, sourceId: e.id, x: e.x, z: e.z, y: weapon.muzzleHeight ?? 1,
    tx: aim.x, tz: aim.z, overcharge: Boolean(extra.overcharge),
  });
}

/**
 * Projektiler flyger rakt mot punkten de siktades mot. Vid nedslaget tar den
 * närmaste fiende vars kant är vid punkten skadan; har målet flyttat sig missar skottet.
 */
export function projectileSystem(world) {
  if (world.projectiles.length === 0) return;
  const { hash, maxRadius } = buildHash(world);
  const remaining = [];
  /** Fiendens sköldar per skyttens ägare (räknas bara om något slår ner). */
  const shieldsBy = new Map();
  for (const p of world.projectiles) {
    p.prevX = p.x;
    p.prevZ = p.z;
    const dx = p.tx - p.x;
    const dz = p.tz - p.z;
    const dist = Math.hypot(dx, dz);
    const step = p.speed * TICK_SECONDS;
    if (dist > step) {
      p.x += (dx / dist) * step;
      p.z += (dz / dist) * step;
      // Skottet slår ner i kullar och berg som är högre än banan, som i FA.
      const blocked = p.y0 !== undefined &&
        getHeight(world.terrain, p.x, p.z) > projectileHeight(p, p.x, p.z) + TERRAIN_CLEARANCE;
      if (!blocked) {
        remaining.push(p);
        continue;
      }
    } else {
      p.x = p.tx;
      p.z = p.tz;
    }

    // Overcharge: skadan (och energin det kostar) räknas ut vid nedslaget.
    if (p.overcharge) resolveOvercharge(world, p, hash, maxRadius);

    // En sköld tar hela skottet, även splash (se shields.js).
    if (!shieldsBy.has(p.owner)) shieldsBy.set(p.owner, enemyShields(world, p.owner));
    const shield = absorbProjectile(world, shieldsBy.get(p.owner), p);
    if (shield) {
      emit(world, { type: 'shieldHit', owner: p.owner, x: p.x, z: p.z, y: p.y, shieldId: shield.id });
      continue;
    }

    // Utan splash träffas den närmaste fienden vid nedslaget; med splash
    // (damageRadius) alla fiender vars kant är inom radien.
    const victims = [];
    const radius = HIT_TOLERANCE + (p.damageRadius ?? 0);
    let bestDist = Infinity;
    for (const t of hash.queryRadius(p.x, p.z, maxRadius + radius)) {
      if (t.owner === p.owner || t.owner === 0 || t.hp <= 0) continue;
      const d = Math.hypot(t.x - p.x, t.z - p.z) - t.radius;
      if (d > radius) continue;
      if (p.damageRadius > 0) victims.push(t);
      else if (d < bestDist) {
        victims[0] = t;
        bestDist = d;
      }
    }
    const hit = victims[0] ?? null;
    for (const t of victims) {
      // Spawnskölden tar all skada (se squads.js).
      if (t.shieldUntil > world.tick) continue;
      const wasAlive = t.hp > 0;
      // Overcharge gör en fast skada på byggnader (FAF:s structureDamage).
      const damage = p.overcharge && t.kind === 'structure' ? p.structureDamage : p.damage;
      t.hp -= damage;
      recordDamage(t, p.sourceId, damage);
      t.lastAttackerId = p.sourceId;
      // Dödande skott: skytten får en kill.
      const shooter = wasAlive && t.hp <= 0 ? getEntity(world, p.sourceId) : null;
      if (shooter) shooter.kills = (shooter.kills ?? 0) + 1;
    }
    emit(world, {
      type: hit ? 'hit' : 'miss', owner: p.owner, source: p.source, x: p.x, z: p.z, y: p.y, ballistic: p.ballistic, overcharge: Boolean(p.overcharge),
    });
  }
  world.projectiles = remaining;
}

/**
 * Fiendens AI: en fiende på väg mot kärnan som blir beskjuten utom räckhåll åker
 * dit och anfaller. Spelarens enheter gör inte så, precis som i FA: en enhet
 * utan order skjuter bara på det som är inom räckvidd och flyttar sig inte
 * (FAF nollställer GuardScanRadius för enheter som inte patrullerar eller
 * attack-movar), och enheterna i en klunga varnar inte varandra.
 */
export function retaliationSystem(world) {
  for (const e of world.entities) {
    if (e.kind !== 'unit' || e.lastAttackerId == null) continue;
    const attackerId = e.lastAttackerId;
    e.lastAttackerId = null;
    const first = e.orders[0]?.type;
    if (first !== 'attackCore' && first !== 'squad') continue;
    if (e.orders[0].goal?.retreat) continue; // en trupp som drar sig tillbaka jagar ingen
    const weapon = activeWeapon(e);
    if (!weapon || e.targetId) continue; // obeväpnad, eller har redan något att skjuta på
    const attacker = getEntity(world, attackerId);
    if (!attacker || attacker.hp <= 0 || edgeDistance(e, attacker) <= weapon.range) continue;
    if (!canTarget(weapon, attacker, weapon.range)) continue; // t.ex. luftvärn mot markenheter
    e.orders.unshift({ type: 'attack', targetId: attacker.id });
  }
}

/**
 * FA:s GuardScanRadius (lua/system/blueprints-units.lua): 1,1 × vapnets
 * räckvidd, 0,8 × för luftvärn på marken, eller värdet i enhetens data.
 */
export function guardScanRadius(type) {
  const def = getDef(type);
  if (def?.guardScanRadius != null) return def.guardScanRadius;
  const weapon = def?.weapon;
  if (!weapon) return 0;
  return (weapon.antiAir && !def.air ? 0.8 : 1.1) * weapon.range;
}

/** En patrullerande enhet jagar inte längre än så här många gånger sin GuardScanRadius. */
const PATROL_CHASE_MULT = 1.5;

/**
 * Patrull som i FA: en beväpnad patrullerande enhet som ser en fiende inom sin
 * GuardScanRadius går och anfaller den och fortsätter sedan patrullera. Strid
 * går före reparation och återvinning på patrullen, så ACU:n slutar återvinna
 * och skjuter när fiender kommer.
 */
export function patrolEngageSystem(world) {
  let hash = null;
  let maxRadius = 0;
  for (const e of world.entities) {
    if (e.kind !== 'unit' || !e.orders.length) continue;
    const weapon = activeWeapon(e);
    if (!weapon) continue;
    const first = e.orders[0];
    // Jaga inte för långt från patrullen.
    if (first.type === 'attack' && first.fromPatrol) {
      const t = getEntity(world, first.targetId);
      if (!t || edgeDistance(e, t) > guardScanRadius(e.type) * PATROL_CHASE_MULT) e.orders.shift();
      continue;
    }
    // Attack-move (som i FA) anfaller det den ser på vägen precis som en patrull.
    const onPatrol = first.type === 'patrol' || first.type === 'attackMove' || first.fromPatrol;
    if (!onPatrol) continue;
    if (e.targetId) {
      // Fiende inom räckvidd: släpp återvinning/reparation och stå och skjut.
      while (e.orders[0]?.fromPatrol) e.orders.shift();
      continue;
    }
    const scan = guardScanRadius(e.type);
    if (scan <= 0) continue;
    if (!hash) ({ hash, maxRadius } = buildHash(world));
    let best = null;
    let bestPrio = Infinity;
    let bestDist = Infinity;
    for (const t of hash.queryRadius(e.x, e.z, scan + maxRadius)) {
      if (!areEnemies(e, t) || t.hp <= 0 || !isDetected(e.owner, t)) continue;
      const prio = targetPriority(t);
      if (prio === null) continue;
      const d = edgeDistance(e, t);
      if (d > scan || Boolean(weapon.antiAir) !== Boolean(getDef(t.type)?.air)) continue;
      if (prio < bestPrio || (prio === bestPrio && d < bestDist)) {
        best = t;
        bestPrio = prio;
        bestDist = d;
      }
    }
    if (!best) continue;
    while (e.orders[0]?.fromPatrol) e.orders.shift();
    e.orders.unshift({ type: 'attack', targetId: best.id, fromPatrol: true });
  }
}

/** Entiteter med 0 HP tas bort och lämnar ett vrak med en del av sin mass. */
export function deathSystem(world) {
  const dead = world.entities.filter((e) => isTargetable(e) && e.hp <= 0);
  for (const e of dead) {
    disperseVeterancy(world, e);
    // En död byggares kö försvinner med den (och därmed köade spöken i renderingen).
    if (e.orders) e.orders.length = 0;
    const def = getDef(e.type);
    const progress = e.kind === 'structure' ? e.progress : 1;
    const techMult = world.config.wreckTechMult[def.techCategory] ?? 0.9;
    const mass = (def.cost?.mass ?? 0) * world.config.wreckMassMult * techMult * progress;
    removeEntity(world, e.id);
    if (mass > 0) {
      addWreck(world, { type: e.type, x: e.x, z: e.z, heading: e.heading ?? 0, radius: e.radius, mass });
    }
    emit(world, { type: 'death', owner: e.owner, kind: e.kind, unit: e.type, x: e.x, z: e.z, size: e.radius });
  }
}
