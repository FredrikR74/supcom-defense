import * as THREE from 'three';
import { createCameraRig } from './cameraRig.js';
import { createTerrainMesh } from './terrainMesh.js';
import { createTerrainProps } from './terrainProps.js';
import { createMapMarkers } from './mapMarkers.js';
import { createEntityView } from './entityView.js';
import { createPathDebug } from './pathDebug.js';
import { createCombatView } from './combatView.js';
import { createHealthBars } from './healthBars.js';
import { createGhost, setGhostState, applySurfaceDetail } from './models.js';
import { PLAYER_ID } from '../sim/constants.js';
import { createNoBuildZones } from './noBuildZones.js';
import { createLighting } from './lighting.js';
import { createFogOfWar } from './fogOfWar.js';
import { createQualityControl, isSoftwareRenderer } from './quality.js';
import { COMBINED } from './modelParts.js';
import { isVisibleAt, isDetected } from '../sim/intel.js';
import { raycastTerrain, isInsideMap, getHeight } from '../sim/terrain.js';
import { touch } from '../input/touchMode.js';

/** Så nära (pixlar) en enhet ett tryck med fingret räknas som en träff. */
const FINGER_PIXELS = 18;

/** Över detta kameraavstånd visas strategiska ikoner i stället för meshes. */
export const STRATEGIC_DISTANCE = 110;
/**
 * Som FA:s IconFadeInZoom: från det här avståndet tonas de strategiska ikonerna
 * in ovanpå modellerna, så att typ och tech-nivå syns innan man zoomat ut helt.
 */
export const ICON_FADE_DISTANCE = 70;

export function createRenderer(canvas, world, { quality: qualityMode = 'auto' } = {}) {
  const { map, terrain } = world;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: qualityMode !== 'low', powerPreference: 'high-performance' });
  applySurfaceDetail(renderer);
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const software = isSoftwareRenderer(gpuName);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0f14);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 1000);
  const rig = createCameraRig(camera, {
    mapSize: map.size,
    groundHeight: map.terrain.plateau.height,
  });
  rig.target.x = map.core.x;
  rig.target.z = map.core.z;
  rig.apply();

  const lighting = createLighting(scene, renderer);

  const ground = createTerrainMesh(terrain, renderer, { seed: map.seed, look: map.look, wrecks: map.wrecks, core: map.core });
  scene.add(ground.group);
  const props = createTerrainProps(map, terrain);
  scene.add(props);
  const markers = createMapMarkers(map, terrain);
  scene.add(markers.meshes, markers.icons);
  const fog = createFogOfWar(terrain.size);
  for (const material of new Set([...ground.materials, ...props.children.map((m) => m.material), ...markers.materials])) fog.apply(material);
  const entities = createEntityView(terrain);
  scene.add(entities.meshes, entities.icons, entities.overlay);
  const pathDebug = createPathDebug(terrain);
  scene.add(pathDebug.group);
  const combat = createCombatView(terrain);
  scene.add(combat.group);
  const healthBars = createHealthBars();
  scene.add(healthBars.group);

  // Byggförbudszonerna runt fiendens gateways visas medan man placerar en byggnad.
  const noBuildZones = createNoBuildZones(map, terrain, world.config.gatewayNoBuildRadius);
  scene.add(noBuildZones);

  // Förhandsvisningar av byggnader man håller på att placera: en pool per typ.
  const placementGhosts = {};

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  const quality = createQualityControl(qualityMode, { software });
  let frameCount = 0;
  function applyQuality() {
    const { pixelRatio, shadowSize, bump, simple, effects } = quality.level;
    combat.setDetail(effects);
    entities.setTrackMarks(!simple);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatio));
    if (shadowSize) lighting.setShadowSize(shadowSize);
    for (const mesh of props.children) if (mesh.name === 'grass') mesh.visible = !simple;
    const groundMaterial = ground.materials[0];
    if ('SIMPLE_GROUND' in groundMaterial.defines !== simple) {
      groundMaterial.defines = simple ? { SIMPLE_GROUND: '' } : {};
      groundMaterial.needsUpdate = true;
    }
    for (const material of [COMBINED.uef, COMBINED.cybran]) {
      const envMap = simple ? null : material.userData.envMap;
      if (material.envMap === envMap) continue;
      material.envMap = envMap;
      material.needsUpdate = true;
    }
    for (const material of [COMBINED.uef, COMBINED.cybran, ground.materials[0]]) {
      const map = bump ? material.userData.bump : null;
      if (material.bumpMap === map) continue;
      material.bumpMap = map;
      material.needsUpdate = true;
    }
    frameCount = 0;
    resize();
  }
  applyQuality();
  renderer.shadowMap.autoUpdate = false;

  const pickGround = (ray) => {
    const p = raycastTerrain(terrain, ray.origin, ray.direction);
    return p && isInsideMap(terrain, p.x, p.z) ? p : null;
  };

  /** Den som valt mindre rörelse i systemet slipper kameraskakningen. */
  const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const raycaster = new THREE.Raycaster();
  const ndcVec = new THREE.Vector2();

  function toScreen(worldPoint) {
    const p = worldPoint.project(camera);
    return {
      x: (p.x + 1) / 2 * canvas.clientWidth,
      y: (1 - p.y) / 2 * canvas.clientHeight,
    };
  }

  return {
    rig,
    pickGround,
    /** Markpunkt under en skärmpunkt i NDC, eller null. */
    pickAtNdc(ndcX, ndcY) {
      return pickGround(rig.rayAt(ndcX, ndcY));
    },
    /**
     * Entitets-id under en skärmpunkt i NDC, eller null. Missar strålen alla
     * meshes (t.ex. en nästan platt ofärdig byggnad) räcker det att markpunkten
     * ligger inom en byggnads fotavtryck.
     */
    pickEntityAtNdc(ndcX, ndcY) {
      raycaster.setFromCamera(ndcVec.set(ndcX, ndcY), camera);
      const hit = entities.pick(raycaster);
      if (hit !== null) return hit;
      const ground = pickGround(raycaster.ray);
      if (!ground) return null;
      const structure = world.entities.find((e) => e.kind === 'structure' &&
        Math.abs(ground.x - e.x) <= e.radius && Math.abs(ground.z - e.z) <= e.radius);
      if (structure) return structure.id;
      // Små enheter i rörelse är svåra att träffa: ta närmaste enhet eller vrak nära markpunkten.
      // Ett finger är grövre än en muspekare.
      const finger = touch.active ? (rig.distance * FINGER_PIXELS) / (camera.projectionMatrix.elements[5] * canvas.clientHeight / 2) : 0;
      const tolerance = Math.max(0.8 + rig.distance * 0.01, finger);
      let best = null;
      let bestDist = Infinity;
      for (const e of world.entities) {
        if (e.kind !== 'unit' && e.kind !== 'wreck') continue;
        if (!isDetected(PLAYER_ID, e)) continue; // dolda fiender i dimman går inte att träffa
        const d = Math.hypot(e.x - ground.x, e.z - ground.z) - e.radius;
        if (d <= tolerance && d < bestDist) {
          best = e;
          bestDist = d;
        }
      }
      return best?.id ?? null;
    },
    /** Skärmposition i pixlar för en punkt på marken. */
    groundScreenPos(x, z) {
      return toScreen(new THREE.Vector3(x, getHeight(terrain, x, z), z));
    },
    /** Skärmposition i pixlar för entitetens mitt. */
    entityScreenPos(entity) {
      return toScreen(entities.center(entity));
    },
    /** Skärmposition i pixlar för punkten ovanför en entitet. */
    entityLabelScreenPos(entity) {
      return toScreen(entities.labelAnchor(entity));
    },
    /**
     * Visar förhandsvisningar för `type` på platserna i `placements` ([{ pos, ok }]),
     * gröna om ok, annars röda. Tom lista döljer alla.
     */
    setPlacementGhosts(type, placements = []) {
      noBuildZones.visible = Boolean(type);
      // Räckvidden visas för den sista platsen (där musen är), inte för hela muren.
      entities.setPlacementRanges(type, placements.slice(-1).map((p) => p.pos));
      for (const [t, pool] of Object.entries(placementGhosts)) {
        pool.forEach((g, i) => { g.visible = t === type && i < placements.length; });
      }
      if (!type) return;
      const pool = (placementGhosts[type] ??= []);
      placements.forEach(({ pos, ok }, i) => {
        if (!pool[i]) {
          pool[i] = createGhost(type);
          scene.add(pool[i]);
        }
        pool[i].visible = true;
        pool[i].position.set(pos.x, getHeight(terrain, pos.x, pos.z), pos.z);
        setGhostState(pool[i], ok ? 'ok' : 'bad');
      });
    },
    /** Markpunkterna (på platåns höjd) i skärmens fyra hörn, för minikartan. */
    viewFootprint() {
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -map.terrain.plateau.height);
      const out = [];
      for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
        const p = rig.rayAt(x, y).intersectPlane(plane, new THREE.Vector3());
        if (!p) return null;
        out.push({ x: p.x, z: p.z });
      }
      return out;
    },
    /** Flyttar kameran så att den tittar på (x, z). */
    centerOn(x, z) {
      rig.target.x = x;
      rig.target.z = z;
      rig.apply();
    },
    /** Felsökning: visa/dölj blockerade rutor respektive flödesfältet. */
    toggleBlockedCells() { pathDebug.toggleBlocked(); },
    toggleFlowField() { pathDebug.toggleFlow(); },
    isStrategic() {
      return rig.distance > STRATEGIC_DISTANCE;
    },
    /** `measure(name, fn)` (valfri) mäter tiden för varje steg, se devtools/frameProfiler.js. */
    render(world, alpha, selection, frameSeconds = 0, measure = (_name, fn) => fn()) {
      const strategic = rig.distance > STRATEGIC_DISTANCE;
      measure('render: entities', () => entities.sync(world, alpha, selection, PLAYER_ID, frameSeconds));
      fog.update(world);
      pathDebug.update(world);
      markers.setStrategic(strategic);
      // Skuggor bara när modellerna syns; i den strategiska vyn är de för små.
      const { shadowSize, shadowInterval } = quality.level;
      const shadows = !strategic && shadowSize > 0;
      if (lighting.sun.castShadow !== shadows) frameCount = 0;
      lighting.sun.castShadow = shadows;
      if (shadows && frameCount++ % shadowInterval === 0) {
        lighting.follow(rig.target, Math.min(rig.distance * 1.15 + 6, 130));
        renderer.shadowMap.needsUpdate = true;
      }
      const fade = THREE.MathUtils.clamp((rig.distance - ICON_FADE_DISTANCE) / (STRATEGIC_DISTANCE - ICON_FADE_DISTANCE), 0, 1);
      entities.setStrategic(strategic, fade);
      // Händelser (skott, träffar, explosioner) blir effekter och töms sedan.
      measure('render: effects', () => {
        // Skott, träffar och explosioner i dimman syns inte (som i FA).
        combat.handleEvents(world.events.filter((ev) => ev.x === undefined || isVisibleAt(world, ev.x, ev.z)), entities.muzzleOf);
        world.events.length = 0;
        combat.buildEffects(entities.buildContacts, entities.finished, frameSeconds);
        combat.update(world, alpha, frameSeconds);
      });
      healthBars.group.visible = !strategic;
      if (!strategic) measure('render: health bars', () => healthBars.update(world, camera, (e) => entities.labelAnchor(e)));
      // Kameran skakar när commandern sprängs, mindre på avstånd. Läget återställs
      // direkt, så att klick och panorering inte påverkas.
      const { strength, x: shakeX, z: shakeZ } = combat.shake;
      const near = 1 - Math.hypot(shakeX - rig.target.x, shakeZ - rig.target.z) / 90;
      const jolt = strength > 0 && near > 0 && !calmMotion.matches ? strength ** 2 * near * rig.distance * 0.012 : 0;
      if (jolt > 0) {
        const t = performance.now() / 1000;
        camera.position.x += Math.sin(t * 47) * jolt;
        camera.position.y += Math.sin(t * 61 + 1) * jolt;
        camera.updateMatrixWorld();
      }
      measure('render: gpu', () => renderer.render(scene, camera));
      if (jolt > 0) rig.apply();
    },
    /** Anropas med verklig tid per bildruta, så att autoläget kan anpassa grafiken. */
    trackFrame(seconds) {
      if (quality.frame(seconds)) applyQuality();
    },
    /** Grafikkortets namn, och om bilden ritas av processorn i stället. */
    gpu: { name: gpuName, software },
    get quality() { return { mode: quality.mode, level: quality.level.name }; },
    setQuality(mode) {
      quality.setMode(mode);
      applyQuality();
    },
    /** Antal draw calls och trianglar i senaste bildrutan. */
    stats() {
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
  };
}
