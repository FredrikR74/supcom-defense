import * as THREE from 'three';

/** Markens färger; en karta kan byta ut dem med `look.colors`. */
const COLORS = {
  grass: 0x5f6e3e,
  dry: 0x857f52,
  dirt: 0x7d6c52,
  rock: 0xa0978a,
  rockDark: 0x6d655c,
  snow: 0xe4e8e8,
  /** Fläckar av ljung (bara om kartan har `look.heather`). */
  heather: 0x76606f,
  scorch: 0x2e2a25,
};

/** Avstånd från (x, z) till sträckan a–b. */
function segmentDistance(x, z, [ax, az], [bx, bz]) {
  const vx = bx - ax;
  const vz = bz - az;
  const t = Math.min(1, Math.max(0, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
}

/** Avstånd till närmaste stig i `trails` (listor av [x, z]-punkter). */
export function trailDistance(x, z, trails = []) {
  let best = Infinity;
  for (const points of trails) {
    for (let i = 0; i + 1 < points.length; i++) best = Math.min(best, segmentDistance(x, z, points[i], points[i + 1]));
  }
  return best;
}

/** Mjukt brus i 0..1 (summa av sinusvågor), för fläckar av torrt gräs och jord. */
function patchNoise(x, z, scale, seed) {
  const s = seed * 0.37;
  return 0.5 + 0.25 * Math.sin(x * 0.11 * scale + s) * Math.cos(z * 0.13 * scale - s) +
    0.15 * Math.sin((x + z) * 0.31 * scale + s * 2) + 0.1 * Math.cos((x - z) * 0.57 * scale - s);
}

/**
 * Detaljtextur för marken: kornig yta med strån, småsten och mörkare fläckar.
 * Multipliceras med vertexfärgen, så den ger struktur men inte färg.
 */
function createDetailTextures(renderer) {
  const size = 512;
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return [canvas, canvas.getContext('2d')];
  };
  const [colorCanvas, c] = make();
  const [bumpCanvas, b] = make();
  let seed = 12345;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  c.fillStyle = '#d8d8d8';
  c.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  // Fläckar av ljusare och mörkare mark.
  for (let i = 0; i < 120; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 10 + rand() * 40;
    const light = rand() < 0.5;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, light ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.14)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Strån och korn.
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 2 + rand() * 5;
    const a = rand() * Math.PI;
    const v = rand();
    c.strokeStyle = v < 0.5 ? `rgba(0,0,0,${0.08 + rand() * 0.12})` : `rgba(255,255,255,${0.06 + rand() * 0.1})`;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    c.stroke();
    b.strokeStyle = v < 0.5 ? '#606060' : '#a0a0a0';
    b.beginPath();
    b.moveTo(x, y);
    b.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    b.stroke();
  }
  // Småsten.
  for (let i = 0; i < 400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 2.5;
    c.fillStyle = `rgba(${rand() < 0.5 ? '40,36,30' : '230,225,215'},0.25)`;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    b.fillStyle = '#d0d0d0';
    b.beginPath();
    b.arc(x, y, r, 0, Math.PI * 2);
    b.fill();
  }

  const texture = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: texture(colorCanvas, true), bump: texture(bumpCanvas, false) };
}

/** Sidan på markens block, i rutor. */
const CHUNK_SIZE = 32;

/** Hur många världsenheter detaljtexturen täcker. */
const DETAIL_SIZE = 7;

/**
 * Blandar gräs, klippa och snö per pixel i stället för per hörn: texturen i
 * tre skalor bryter upp upprepningen, och klippan får skikt efter höjden och en
 * textur från sidan, så att den inte dras ut i branterna.
 */
function patchTerrainShader(material, colors) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rockColor = { value: colors.rock };
    shader.uniforms.rockDark = { value: colors.rockDark };
    shader.uniforms.snowColor = { value: colors.snow };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 surface;
        varying vec3 vSurface;
        varying vec3 vGround;
        varying vec3 vGroundNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSurface = surface;
        vGround = position;
        vGroundNormal = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSurface;
        varying vec3 vGround;
        varying vec3 vGroundNormal;
        uniform vec3 rockColor;
        uniform vec3 rockDark;
        uniform vec3 snowColor;`)
      .replace('#include <color_fragment>', '')
      .replace('#include <map_fragment>', `
        float fine = texture2D(map, vMapUv).r / 0.68;
        #ifdef SIMPLE_GROUND
          float mid = 1.0;
        #else
          float mid = texture2D(map, vMapUv * 0.23 + 0.37).r / 0.68;
        #endif
        float wide = texture2D(map, vMapUv * 0.047 + 0.71).r / 0.68;
        vec3 side = abs(vGroundNormal);
        float across = side.x > side.z ? vGround.z : vGround.x;
        #ifdef SIMPLE_GROUND
          float cliff = 1.0;
        #else
          float cliff = texture2D(map, vec2(across * 0.09, vGround.y * 0.16)).r / 0.68;
        #endif
        float ragged = (mid - 1.0) * 1.3 + (wide - 1.0) * 1.1;
        vec3 soil = vColor.rgb * fine * mix(1.0, mid, 0.7) * mix(1.0, wide, 0.9);
        float strata = 0.5 + 0.5 * sin(vGround.y * 1.15 + (wide - 1.0) * 16.0 + (mid - 1.0) * 5.0 + across * 0.11);
        vec3 stone = mix(rockDark, rockColor, clamp(0.45 + strata * 0.3 + (mid - 1.0) * 1.2, 0.0, 1.0));
        stone *= mix(1.0, cliff, 0.9) * mix(1.0, fine, 0.6);
        float rocky = smoothstep(0.38, 0.62, vSurface.x + ragged);
        vec3 land = mix(soil, stone, rocky);
        float snowy = smoothstep(0.4, 0.62, vSurface.y + ragged * 0.8);
        diffuseColor.rgb = mix(land, snowColor * mix(1.0, fine, 0.3), snowy) * vSurface.z;`);
  };
  material.customProgramCacheKey = () => 'terrain';
}

/** Sidorna runt kartans kant, ner till `depth` under lägsta punkten. */
function createMapEdge(terrain, depth = 7) {
  const { size, heights } = terrain;
  const n = size + 1;
  let bottom = Infinity;
  for (const h of heights) bottom = Math.min(bottom, h);
  bottom -= depth;
  const top = new THREE.Color(0x4a3f30);
  const low = new THREE.Color(0x14110e);
  const positions = [];
  const colors = [];
  const wall = (x0, z0, x1, z1) => {
    const y0 = heights[z0 * n + x0];
    const y1 = heights[z1 * n + x1];
    for (const [x, y, z, c] of [[x0, y0, z0, top], [x0, bottom, z0, low], [x1, y1, z1, top],
      [x1, y1, z1, top], [x0, bottom, z0, low], [x1, bottom, z1, low]]) {
      positions.push(x, y, z);
      colors.push(c.r, c.g, c.b);
    }
  };
  for (let i = 0; i < size; i++) {
    wall(i, size, i + 1, size); // söder
    wall(i + 1, 0, i, 0); // norr
    wall(0, i, 0, i + 1); // väster
    wall(size, i + 1, size, i); // öster
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
}

export function createTerrainMesh(terrain, renderer, { seed = 1, look = {}, wrecks = [], core = null } = {}) {
  const palette = Object.fromEntries(
    Object.entries({ ...COLORS, ...look.colors }).map(([k, hex]) => [k, new THREE.Color(hex)]),
  );
  const { size, heights } = terrain;
  const n = size + 1;

  // Markens normalhöjd: medianen, så att berg inte förskjuter skalan.
  const sorted = Float32Array.from(heights).sort();
  const ground = sorted[Math.floor(sorted.length / 2)];
  // Snö bara på riktiga berg: högt över marken och nära kartans högsta topp.
  const snowLine = Math.max(ground + 11, sorted[sorted.length - 1] - 5);

  const positions = new Float32Array(n * n * 3);
  const uvs = new Float32Array(n * n * 2);
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = z * n + x;
      positions.set([x, heights[i], z], i * 3);
      uvs.set([x / DETAIL_SIZE, z / DETAIL_SIZE], i * 2);
    }
  }

  /** Trianglarna för rutorna från (x0, z0) till (x1, z1). */
  const cellIndices = (x0, z0, x1, z1) => {
    const out = [];
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const a = z * n + x;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        out.push(a, c, b, b, c, d);
      }
    }
    return out;
  };

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(cellIndices(0, 0, size, size));
  geometry.computeVertexNormals();

  // Hörnfärgen är marken (gräs, torrt gräs, jord, ljung); `surface` säger hur
  // mycket klippa och snö som ska blandas in per pixel (se patchTerrainShader) och
  // hur ljus ytan är: raviner är mörkare och åsar ljusare.
  const { smoothstep, clamp } = THREE.MathUtils;
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(n * n * 3);
  const surface = new Float32Array(n * n * 3);
  const c = new THREE.Color();
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = z * n + x;
      const dry = smoothstep(patchNoise(x, z, 1, seed), 0.5, 0.85);
      let dirt = smoothstep(patchNoise(x, z, 2.3, seed + 7), 0.7, 0.88) * 0.6;
      // Upptrampade stigar och slitage runt basens kärna.
      const wobble = (patchNoise(x, z, 5, seed + 11) - 0.5) * 2.4;
      if (look.trails) dirt = Math.max(dirt, 0.85 * (1 - smoothstep(trailDistance(x, z, look.trails) + wobble, 1.2, 3.6)));
      if (core) dirt = Math.max(dirt, 0.75 * (1 - smoothstep(Math.hypot(x - core.x, z - core.z) + wobble, 3.5, 7)));
      c.copy(palette.grass).lerp(palette.dry, dry);
      if (look.heather) c.lerp(palette.heather, smoothstep(patchNoise(x, z, 1.7, seed + 23), 0.62, 0.8) * 0.7);
      c.lerp(palette.dirt, dirt);
      // Sotig mark där det ligger vrak.
      let burnt = 0;
      for (const w of wrecks) burnt = Math.max(burnt, 1 - smoothstep(Math.hypot(x - w.x, z - w.z) + wobble * 0.5, 0.8, 3.4));
      c.lerp(palette.scorch, burnt * 0.7);
      // Lite ljusare på krön och mörkare i svackor.
      const rel = heights[i] - ground;
      c.multiplyScalar(0.96 + clamp(rel * 0.03, -0.12, 0.14));
      colors.set([c.r, c.g, c.b], i * 3);
      const steep = clamp((1 - normals.getY(i)) * 3.4, 0, 1);
      const altitude = clamp((rel - 6) / 8, 0, 1);
      surface[i * 3] = Math.max(steep, altitude * 0.8);
      surface[i * 3 + 1] = smoothstep(heights[i], snowLine, snowLine + 3) * (1 - steep * 0.6);
      let around = 0;
      for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) around += heights[clamp(z + dz, 0, size) * n + clamp(x + dx, 0, size)];
      surface[i * 3 + 2] = 1 - clamp((around / 4 - heights[i]) * 0.22, -0.16, 0.38);
    }
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('surface', new THREE.BufferAttribute(surface, 3));

  const detail = createDetailTextures(renderer);
  // Marken är matt, så det enklare Lambert-ljuset ser likadant ut och är mycket billigare.
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    map: detail.map,
    bumpMap: detail.bump,
    bumpScale: 1.4,
  });
  material.userData.bump = detail.bump;
  material.defines = {};
  patchTerrainShader(material, palette);
  const corner = new THREE.Vector3();
  const edge = createMapEdge(terrain);
  const group = new THREE.Group();
  group.add(edge);
  // Marken delas i block som delar hörn, så att bara de som syns (eller kastar
  // skugga in i bilden) ritas.
  for (let z0 = 0; z0 < size; z0 += CHUNK_SIZE) {
    for (let x0 = 0; x0 < size; x0 += CHUNK_SIZE) {
      const x1 = Math.min(size, x0 + CHUNK_SIZE);
      const z1 = Math.min(size, z0 + CHUNK_SIZE);
      const chunk = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(geometry.attributes)) chunk.setAttribute(name, attribute);
      chunk.setIndex(cellIndices(x0, z0, x1, z1));
      const bounds = new THREE.Box3();
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) bounds.expandByPoint(corner.set(x, heights[z * n + x], z));
      }
      chunk.boundingBox = bounds;
      chunk.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(chunk, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return { group, materials: [material, edge.material] };
}
