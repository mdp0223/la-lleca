import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function mulberry(s) {
  return function () {
    s |= 0;
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let sharedGradientMap = null;

export function createToonGradientMap() {
  const data = new Uint8Array([
    82, 82, 82, 255,
    148, 148, 148, 255,
    208, 208, 208, 255,
    255, 255, 255, 255
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getSharedToonGradientMap() {
  if (!sharedGradientMap) sharedGradientMap = createToonGradientMap();
  return sharedGradientMap;
}

export function makeToonMat(opts = {}) {
  const params = {
    gradientMap: opts.gradientMap || getSharedToonGradientMap(),
    color: opts.color ?? 0xffffff,
    vertexColors: !!opts.vertexColors,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1.0,
    fog: opts.fog !== undefined ? opts.fog : true
  };
  if (opts.map) params.map = opts.map;
  if (opts.emissive !== undefined) params.emissive = opts.emissive;
  if (opts.emissiveMap) params.emissiveMap = opts.emissiveMap;
  if (opts.emissiveIntensity !== undefined) params.emissiveIntensity = opts.emissiveIntensity;
  if (opts.polygonOffset) {
    params.polygonOffset = true;
    params.polygonOffsetFactor = opts.polygonOffsetFactor ?? -1;
    params.polygonOffsetUnits = opts.polygonOffsetUnits ?? -2;
  }
  if (opts.side !== undefined) params.side = opts.side;
  if (opts.depthWrite !== undefined) params.depthWrite = opts.depthWrite;
  return new THREE.MeshToonMaterial(params);
}

function makeCanvasTex(w, h, aniso, drawFn, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  drawFn(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = aniso;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function scaleBoxUVs(geo, w, h, d, tileU = 1, tileV = 1) {
  const uv = geo.attributes.uv;
  // BoxGeometry vertex layout: 6 faces x 4 vertices (+X, -X, +Y, -Y, +Z, -Z)
  const dims = [
    [d, h], [d, h],
    [w, d], [w, d],
    [w, h], [w, h]
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = dims[f];
    const base = f * 4;
    for (let v = 0; v < 4; v++) {
      const idx = base + v;
      uv.setXY(idx, uv.getX(idx) * su * tileU, uv.getY(idx) * sv * tileV);
    }
  }
  uv.needsUpdate = true;
}

export function createGeometryBatcher() {
  const buckets = new Map();
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const sc = new THREE.Vector3();

  function normalizeGeo(rawGeo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shade = 1.0) {
    let g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    euler.set(rx, ry, rz);
    quat.setFromEuler(euler);
    pos.set(x, y, z);
    sc.set(sx, sy, sz);
    m4.compose(pos, quat, sc);
    g.applyMatrix4(m4);

    if (!g.attributes.normal) g.computeVertexNormals();
    const count = g.attributes.position.count;
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = shade;
      cols[i * 3 + 1] = shade;
      cols[i * 3 + 2] = shade;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') {
        g.deleteAttribute(k);
      }
    }
    return g;
  }

  function pushBox(mat, w, h, d, x, y, z, opts = {}) {
    const {
      rx = 0, ry = 0, rz = 0,
      tileU = 0, tileV = 0,
      shade = 1.0
    } = opts;
    const box = new THREE.BoxGeometry(w, h, d);
    if (tileU > 0 || tileV > 0) {
      scaleBoxUVs(box, w, h, d, tileU || 1, tileV || 1);
    }
    const g = normalizeGeo(box, x, y, z, rx, ry, rz, 1, 1, 1, shade);
    box.dispose();
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  }

  function pushGeo(mat, geo, x, y, z, opts = {}) {
    const {
      rx = 0, ry = 0, rz = 0,
      sx = 1, sy = 1, sz = 1,
      shade = 1.0
    } = opts;
    const g = normalizeGeo(geo, x, y, z, rx, ry, rz, sx, sy, sz, shade);
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  }

  function flush(parent, opts = {}) {
    const { castShadow = false, receiveShadow = false } = opts;
    const meshes = [];
    for (const [mat, geos] of buckets.entries()) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      parent.add(mesh);
      meshes.push(mesh);
    }
    buckets.clear();
    return meshes;
  }

  return { pushBox, pushGeo, flush };
}

/* ---------------- Illustrated Canvas Textures ---------------- */

function drawBalconyTiles(g, W, H) {
  const rng = mulberry(1402);
  g.fillStyle = '#c8aa86';
  g.fillRect(0, 0, W, H);
  const grid = 8;
  const s = W / grid;
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const x = c * s;
      const y = r * s;
      const t = rng();
      g.fillStyle = t < 0.34 ? '#cfb18b' : t < 0.7 ? '#c2a37d' : '#b79670';
      g.fillRect(x + 2, y + 2, s - 4, s - 4);
      g.fillStyle = 'rgba(255,244,226,0.18)';
      g.fillRect(x + 3, y + 3, s - 6, 4);
      g.strokeStyle = 'rgba(42,30,22,0.52)';
      g.lineWidth = 2;
      g.strokeRect(x + 1, y + 1, s - 2, s - 2);
    }
  }
  for (let i = 0; i < 240; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(32,20,14,0.10)' : 'rgba(255,248,234,0.10)';
    g.fillRect(rng() * W, rng() * H, 2 + rng() * 3, 2 + rng() * 3);
  }
}

function drawPlasterWall(g, W, H, dark = false) {
  const rng = mulberry(dark ? 881 : 337);
  g.fillStyle = dark ? '#656c78' : '#b9b2a4';
  g.fillRect(0, 0, W, H);
  const step = 128;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
      g.fillRect(x + 2, y + 2, step - 4, step - 4);
      g.fillStyle = 'rgba(20,24,30,0.36)';
      for (const [ox, oy] of [[18, 18], [step - 18, 18], [18, step - 18], [step - 18, step - 18]]) {
        g.beginPath();
        g.arc(x + ox, y + oy, 2.5, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.strokeStyle = 'rgba(22,26,32,0.38)';
  g.lineWidth = 2.5;
  for (let i = 0; i <= W; i += step) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(W, i); g.stroke();
  }
  for (let i = 0; i < 42; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(18,22,28,0.15)' : 'rgba(255,255,255,0.1)';
    g.fillRect(rng() * W, rng() * H, 2 + rng() * 3, 10 + rng() * 26);
  }
}

function drawRoadAvenue(g, W, H) {
  const rng = mulberry(4510);
  g.fillStyle = '#313741';
  g.fillRect(0, 0, W, H);
  // Tire tracks along both directions
  g.fillStyle = 'rgba(18,21,27,0.32)';
  g.fillRect(W * 0.14, 0, W * 0.25, H);
  g.fillRect(W * 0.61, 0, W * 0.25, H);
  for (let i = 0; i < 480; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.15)';
    g.fillRect(rng() * W, rng() * H, 2 + rng() * 3, 2 + rng() * 3);
  }
  // Double-yellow center divider
  g.fillStyle = '#f2be38';
  g.fillRect(W * 0.478, 0, 8, H);
  g.fillRect(W * 0.506, 0, 8, H);
  // Dashed white lane dividers + directional arrows (right-hand traffic)
  g.fillStyle = '#ebedf0';
  for (let y = 16; y < H; y += 96) {
    g.fillRect(W * 0.24, y, 6, 46);
    g.fillRect(W * 0.74, y, 6, 46);
  }
  const drawLaneArrow = (cx, cy, dirY) => {
    g.fillStyle = 'rgba(235,238,242,0.58)';
    g.beginPath();
    g.moveTo(cx, cy + dirY * 24);
    g.lineTo(cx - 14, cy + dirY * 2);
    g.lineTo(cx - 5, cy + dirY * 2);
    g.lineTo(cx - 5, cy - dirY * 22);
    g.lineTo(cx + 5, cy - dirY * 22);
    g.lineTo(cx + 5, cy + dirY * 2);
    g.lineTo(cx + 14, cy + dirY * 2);
    g.closePath();
    g.fill();
  };
  for (let y = 128; y < H; y += 256) {
    drawLaneArrow(W * 0.25, y, 1);
    drawLaneArrow(W * 0.75, y, -1);
  }
  // Outer white road borders
  g.fillStyle = 'rgba(235,238,242,0.72)';
  g.fillRect(10, 0, 7, H);
  g.fillRect(W - 17, 0, 7, H);
  // Comic ink cracks
  g.strokeStyle = 'rgba(14,16,22,0.58)';
  g.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const x = rng() * W;
    const y = rng() * H;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rng() - 0.5) * 44, y + 18 + rng() * 34);
    g.stroke();
  }
}

function drawCrosswalk(g, W, H) {
  g.fillStyle = '#313741';
  g.fillRect(0, 0, W, H);
  const stripes = 6;
  const sw = W / stripes;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = '#eceef2';
    g.fillRect(i * sw + 10, 18, sw - 20, H - 36);
    g.strokeStyle = 'rgba(16,20,26,0.58)';
    g.lineWidth = 3;
    g.strokeRect(i * sw + 10, 18, sw - 20, H - 36);
  }
}

function drawSidewalk(g, W, H) {
  const rng = mulberry(2310);
  g.fillStyle = '#aaa79e';
  g.fillRect(0, 0, W, H);
  const step = 64;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      const v = rng();
      g.fillStyle = v < 0.35 ? '#b9b6ad' : v < 0.7 ? '#a9a69d' : '#9c998f';
      g.fillRect(x + 2, y + 2, step - 4, step - 4);
      g.fillStyle = 'rgba(255,255,250,0.12)';
      g.fillRect(x + 3, y + 3, step - 6, 4);
      g.strokeStyle = 'rgba(26,28,32,0.52)';
      g.lineWidth = 2;
      g.strokeRect(x + 1, y + 1, step - 2, step - 2);
    }
  }
}

function drawMdpStone(g, W, H) {
  const rng = mulberry(7719);
  g.fillStyle = '#6f6556';
  g.fillRect(0, 0, W, H);
  const rows = 10;
  const rh = H / rows;
  const tones = ['#d2bfa2', '#b9a384', '#9e8f7b', '#c6b190', '#8b8378'];
  for (let r = 0; r < rows; r++) {
    let x = -(r % 2) * 38;
    const y = r * rh;
    while (x < W) {
      const bw = 54 + Math.floor(rng() * 58);
      g.fillStyle = tones[Math.floor(rng() * tones.length)];
      g.beginPath();
      g.roundRect(x + 2, y + 2, bw - 4, rh - 4, 4);
      g.fill();
      g.fillStyle = 'rgba(255,244,222,0.22)';
      g.fillRect(x + 4, y + 3, bw - 8, 4);
      g.strokeStyle = 'rgba(34,26,18,0.62)';
      g.lineWidth = 2.2;
      g.stroke();
      x += bw;
    }
  }
}

function drawWood(g, W, H, light = false) {
  const rng = mulberry(light ? 221 : 619);
  g.fillStyle = light ? '#c79b66' : '#8d633e';
  g.fillRect(0, 0, W, H);
  const planks = 8;
  const ph = H / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    g.fillStyle = rng() < 0.5 ? 'rgba(255,232,198,0.11)' : 'rgba(24,14,6,0.14)';
    g.fillRect(0, y, W, ph);
    g.strokeStyle = 'rgba(32,18,8,0.44)';
    g.lineWidth = 1.6;
    for (let s = 0; s < 4; s++) {
      const gy = y + 8 + rng() * (ph - 16);
      g.beginPath();
      g.moveTo(0, gy);
      g.bezierCurveTo(W * 0.33, gy + (rng() - 0.5) * 12, W * 0.66, gy + (rng() - 0.5) * 12, W, gy);
      g.stroke();
    }
    // Plank nail dots
    g.fillStyle = 'rgba(20,14,10,0.55)';
    for (const nx of [18, W - 18]) {
      g.beginPath(); g.arc(nx, y + ph * 0.25, 2.5, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(nx, y + ph * 0.75, 2.5, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(22,12,6,0.72)';
    g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }
}

function drawOceanWater(g, W, H) {
  const rng = mulberry(834);
  g.fillStyle = '#144466';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 24; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(30,104,138,0.28)' : 'rgba(10,38,62,0.28)';
    g.beginPath();
    g.ellipse(rng() * W, rng() * H, 40 + rng() * 60, 12 + rng() * 18, 0, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 46; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const len = 34 + rng() * 64;
    g.strokeStyle = rng() < 0.3 ? 'rgba(225,246,255,0.42)' : 'rgba(130,206,238,0.3)';
    g.lineWidth = 2.5 + rng() * 1.8;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + len * 0.5, y - 6, x + len, y);
    g.stroke();
  }
}

function drawSand(g, W, H) {
  const rng = mulberry(6421);
  g.fillStyle = '#cfb182';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 54; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(164,126,76,0.18)' : 'rgba(248,228,192,0.22)';
    g.beginPath();
    g.ellipse(rng() * W, rng() * H, 22 + rng() * 48, 10 + rng() * 20, rng() * 0.4, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(92,66,36,0.26)';
  g.lineWidth = 2;
  for (let i = 0; i < 20; i++) {
    const x = rng() * W;
    const y = rng() * H;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 25, y + 6, x + 52, y);
    g.stroke();
  }
}

function drawGrass(g, W, H) {
  const rng = mulberry(3912);
  g.fillStyle = '#3f6d45';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 45; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(92,148,84,0.24)' : 'rgba(28,56,34,0.24)';
    g.beginPath();
    g.ellipse(rng() * W, rng() * H, 24 + rng() * 44, 16 + rng() * 28, rng() * 0.8, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(20,44,24,0.5)';
  g.lineWidth = 2;
  for (let i = 0; i < 65; i++) {
    const x = rng() * W;
    const y = rng() * H;
    g.beginPath();
    g.moveTo(x, y); g.lineTo(x - 4, y - 10);
    g.moveTo(x, y); g.lineTo(x + 3, y - 12);
    g.stroke();
  }
}

function drawTaxiSign(g, W, H) {
  g.fillStyle = '#f8d22e';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#181a1f';
  g.lineWidth = 8;
  g.strokeRect(4, 4, W - 8, H - 8);
  g.fillStyle = '#181a1f';
  g.font = '900 56px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('TAXI', W / 2, H / 2 + 2);
}

function drawPoliceStripe(g, W, H) {
  g.fillStyle = '#f2f6fb';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d4ed8';
  g.fillRect(0, 0, W, 18);
  g.fillRect(0, H - 18, W, 18);
  g.fillStyle = '#14244a';
  g.font = '900 54px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('POLICÍA', W / 2, H / 2 + 2);
}

export function createIllustratedFacadeMaterials(aniso, gradientMap) {
  const N = 4;
  const palettes = [
    { wall: '#b8856c', trim: '#824638', awning: '#a6382e', litP: 0.42 },
    { wall: '#6e7c8c', trim: '#3d4c5c', awning: '#2d577d', litP: 0.36 },
    { wall: '#c7b89c', trim: '#7c6b58', awning: '#b8832e', litP: 0.48 },
    { wall: '#945748', trim: '#59332a', awning: '#2a5a4e', litP: 0.32 }
  ];
  const rng = mulberry(5182);
  const mats = [];

  for (let i = 0; i < N; i++) {
    const pal = palettes[i];
    const alb = document.createElement('canvas');
    alb.width = alb.height = 1024;
    const emi = document.createElement('canvas');
    emi.width = emi.height = 1024;
    const g = alb.getContext('2d');
    const ge = emi.getContext('2d');
    const W = 1024;
    const H = 1024;
    const cell = 128;

    g.fillStyle = pal.wall;
    g.fillRect(0, 0, W, H);
    ge.fillStyle = '#000000';
    ge.fillRect(0, 0, W, H);

    // Subtle masonry & comic speckles
    for (let y = 0; y < H; y += 32) {
      g.fillStyle = 'rgba(0,0,0,0.08)';
      g.fillRect(0, y + 30, W, 2);
    }
    for (let n = 0; n < 600; n++) {
      g.fillStyle = rng() < 0.5 ? 'rgba(16,14,14,0.11)' : 'rgba(255,255,255,0.08)';
      g.fillRect(rng() * W, rng() * H, 4 + rng() * 10, 2.5);
    }

    // Floor cornices & vertical drain pipe
    for (let r = 0; r < 8; r++) {
      const y = r * cell;
      g.fillStyle = 'rgba(18,16,16,0.34)';
      g.fillRect(0, y + cell - 9, W, 9);
      g.fillStyle = 'rgba(255,248,236,0.14)';
      g.fillRect(0, y, W, 4);
    }
    g.fillStyle = 'rgba(22,24,28,0.46)';
    g.fillRect(6, 0, 7, H);

    for (let r = 0; r < 8; r++) {
      const isGroundFloor = r === 7;
      for (let cx = 0; cx < 8; cx++) {
        const x = cx * cell + 22;
        const y = r * cell + 18;
        const ww = 84;
        const wh = 88;
        const isLit = rng() < pal.litP;

        // Ink outer frame
        g.fillStyle = 'rgba(14,14,18,0.72)';
        g.fillRect(x - 6, y - 6, ww + 12, wh + 12);

        if (isLit) {
          const warm = rng() < 0.78 ? '#ffd384' : '#c6e5ff';
          const gr = g.createLinearGradient(x, y, x, y + wh);
          gr.addColorStop(0, warm);
          gr.addColorStop(1, '#755638');
          g.fillStyle = gr;
          g.fillRect(x, y, ww, wh);
          ge.fillStyle = warm;
          ge.fillRect(x + 4, y + 4, ww - 8, wh - 8);
          // Drawn room silhouette
          g.fillStyle = 'rgba(24,18,14,0.36)';
          if (rng() < 0.5) g.fillRect(x + 8, y + wh - 34, 24, 34);
          else g.fillRect(x + ww - 30, y + wh - 28, 22, 28);
        } else {
          const gr = g.createLinearGradient(x, y, x + ww * 0.6, y + wh);
          gr.addColorStop(0, '#3a4e64');
          gr.addColorStop(0.55, '#192330');
          gr.addColorStop(1, '#0b0e14');
          g.fillStyle = gr;
          g.fillRect(x, y, ww, wh);

          g.fillStyle = 'rgba(198,226,252,0.18)';
          g.beginPath();
          g.moveTo(x + 10, y + 6);
          g.lineTo(x + 30, y + 6);
          g.lineTo(x + 12, y + wh - 8);
          g.lineTo(x + 4, y + wh - 8);
          g.closePath();
          g.fill();
        }

        // Blinds / curtains
        if (rng() < 0.44) {
          const ch = Math.floor((0.24 + rng() * 0.34) * wh);
          g.fillStyle = 'rgba(30,26,26,0.56)';
          g.fillRect(x, y, ww, ch);
          ge.fillStyle = '#000000';
          ge.fillRect(x, y, ww, ch);
        } else if (rng() < 0.35) {
          g.fillStyle = 'rgba(205,190,165,0.35)';
          g.fillRect(x, y, 16, wh);
          g.fillRect(x + ww - 16, y, 16, wh);
          ge.fillStyle = '#000000';
          ge.fillRect(x, y, 16, wh);
          ge.fillRect(x + ww - 16, y, 16, wh);
        }

        // Window mullion & sill
        g.fillStyle = '#1f2026';
        g.fillRect(x + ww / 2 - 2.5, y, 5, wh);
        g.fillRect(x, y + wh * 0.42, ww, 4);
        ge.fillStyle = '#000000';
        ge.fillRect(x + ww / 2 - 2.5, y, 5, wh);
        ge.fillRect(x, y + wh * 0.42, ww, 4);
        g.fillStyle = 'rgba(232,226,214,0.52)';
        g.fillRect(x - 6, y + wh + 1, ww + 12, 7);

        // Ground-floor striped shop awning
        if (isGroundFloor && cx % 2 === 0) {
          g.fillStyle = pal.awning;
          g.fillRect(x - 8, y - 4, ww + 16, 18);
          g.fillStyle = 'rgba(255,248,236,0.44)';
          for (let sx = x - 6; sx < x + ww + 6; sx += 16) {
            g.fillRect(sx, y - 4, 7, 18);
          }
        }

        g.strokeStyle = 'rgba(10,10,14,0.78)';
        g.lineWidth = 3;
        g.strokeRect(x, y, ww, wh);
      }
    }

    const albTex = new THREE.CanvasTexture(alb);
    albTex.wrapS = albTex.wrapT = THREE.RepeatWrapping;
    albTex.anisotropy = aniso;
    albTex.colorSpace = THREE.SRGBColorSpace;

    const emiTex = new THREE.CanvasTexture(emi);
    emiTex.wrapS = emiTex.wrapT = THREE.RepeatWrapping;
    emiTex.anisotropy = aniso;
    emiTex.colorSpace = THREE.SRGBColorSpace;

    mats.push(
      makeToonMat({
        gradientMap,
        map: albTex,
        emissive: 0xffffff,
        emissiveMap: emiTex,
        emissiveIntensity: 0.72,
        vertexColors: true
      })
    );
  }

  return mats;
}

export function createLaLlecaMaterialLibrary(aniso, gradientMap) {
  const balconyTileTex = makeCanvasTex(512, 512, aniso, drawBalconyTiles, 1, 1);
  const plasterWallTex = makeCanvasTex(512, 512, aniso, (g, W, H) => drawPlasterWall(g, W, H, false), 1, 1);
  const concreteDarkTex = makeCanvasTex(512, 512, aniso, (g, W, H) => drawPlasterWall(g, W, H, true), 1, 1);
  const roadAvenueTex = makeCanvasTex(512, 512, aniso, drawRoadAvenue, 1, 1);
  const crosswalkTex = makeCanvasTex(512, 256, aniso, drawCrosswalk, 1, 1);
  const sidewalkTex = makeCanvasTex(512, 512, aniso, drawSidewalk, 1, 1);
  const mdpStoneTex = makeCanvasTex(512, 512, aniso, drawMdpStone, 1, 1);
  const woodDeckTex = makeCanvasTex(512, 512, aniso, (g, W, H) => drawWood(g, W, H, false), 1, 1);
  const woodLightTex = makeCanvasTex(512, 512, aniso, (g, W, H) => drawWood(g, W, H, true), 1, 1);
  const oceanWaterTex = makeCanvasTex(512, 512, aniso, drawOceanWater, 10, 18);
  const sandTex = makeCanvasTex(512, 512, aniso, drawSand, 2, 16);
  const grassTex = makeCanvasTex(512, 512, aniso, drawGrass, 3, 20);
  const taxiSignTex = makeCanvasTex(256, 96, aniso, drawTaxiSign, 1, 1);
  const policeStripeTex = makeCanvasTex(512, 128, aniso, drawPoliceStripe, 1, 1);

  return {
    balconyFloor: makeToonMat({ gradientMap, map: balconyTileTex, color: 0xffffff, vertexColors: true }),
    plaster: makeToonMat({ gradientMap, map: plasterWallTex, color: 0xe6dfd3, vertexColors: true }),
    plasterWarm: makeToonMat({ gradientMap, map: plasterWallTex, color: 0xd9c2a8, vertexColors: true }),
    concreteDark: makeToonMat({ gradientMap, map: concreteDarkTex, color: 0x9aa2ad, vertexColors: true }),
    mdpStone: makeToonMat({ gradientMap, map: mdpStoneTex, color: 0xffffff, vertexColors: true }),
    woodDeck: makeToonMat({ gradientMap, map: woodDeckTex, color: 0xffffff, vertexColors: true }),
    woodLight: makeToonMat({ gradientMap, map: woodLightTex, color: 0xffffff, vertexColors: true }),
    sidewalk: makeToonMat({ gradientMap, map: sidewalkTex, color: 0xffffff, vertexColors: true }),
    roadAvenue: makeToonMat({ gradientMap, map: roadAvenueTex, color: 0xffffff, vertexColors: true }),
    roadCrosswalk: makeToonMat({
      gradientMap,
      map: crosswalkTex,
      color: 0xffffff,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3
    }),
    sand: makeToonMat({ gradientMap, map: sandTex, color: 0xffffff, vertexColors: true }),
    grass: makeToonMat({ gradientMap, map: grassTex, color: 0xffffff, vertexColors: true }),
    rock: makeToonMat({ gradientMap, map: mdpStoneTex, color: 0x7b756d, vertexColors: true }),
    rockInst: makeToonMat({ gradientMap, map: mdpStoneTex, color: 0x7b756d }),
    foliage: makeToonMat({ gradientMap, color: 0x3b7a4a, vertexColors: true }),
    foliageDark: makeToonMat({ gradientMap, color: 0x265c3b, vertexColors: true }),
    treeFoliage: makeToonMat({ gradientMap, color: 0xffffff }),
    treeFoliageDark: makeToonMat({ gradientMap, color: 0xd0ead6 }),
    treeBark: makeToonMat({ gradientMap, map: woodDeckTex, color: 0x755238 }),
    bark: makeToonMat({ gradientMap, map: woodDeckTex, color: 0x755238, vertexColors: true }),
    terracotta: makeToonMat({ gradientMap, color: 0xb6583e, vertexColors: true }),
    steel: new THREE.MeshStandardMaterial({ color: 0x2a3442, roughness: 0.36, metalness: 0.72 }),
    steelCable: new THREE.MeshStandardMaterial({ color: 0xc2cddb, roughness: 0.24, metalness: 0.85 }),
    doorGlass: new THREE.MeshStandardMaterial({ color: 0x25384d, roughness: 0.16, metalness: 0.65 }),
    doorWarmInterior: new THREE.MeshBasicMaterial({ color: 0xffcf7a, fog: false }),
    lampGlow: new THREE.MeshBasicMaterial({ color: 0xffe49e, fog: false }),
    oceanWater: new THREE.MeshStandardMaterial({
      map: oceanWaterTex,
      color: 0xffffff,
      roughness: 0.24,
      metalness: 0.36
    }),
    facades: createIllustratedFacadeMaterials(aniso, gradientMap),
    taxiSignTex,
    policeStripeTex,
    woodLightTex
  };
}

/* ---------------- Illustrated Sky Dome & Atmospheres ---------------- */

export const MAP_ATMOSPHERES = {
  balcony: {
    top: '#131e3a',
    mid: '#2b406e',
    bot: '#8b5b6b',
    fog: '#26304c',
    fogNear: 42,
    fogFar: 220,
    bgHex: 0x26304c,
    hemiSky: 0xaac4f0,
    hemiGround: 0x3b3545,
    hemiIntensity: 1.2,
    sunColor: 0xffcf96,
    sunIntensity: 1.85,
    sunPos: [16, 26, 14],
    stars: true,
    discColor: '#fff0c9',
    discSize: 24,
    isSunsetCoast: false
  },
  'puente-illia': {
    top: '#1b3864',
    mid: '#426d96',
    bot: '#e4915e',
    fog: '#5c6c84',
    fogNear: 52,
    fogFar: 255,
    bgHex: 0x5c6c84,
    hemiSky: 0xcbe0f8,
    hemiGround: 0x454d5e,
    hemiIntensity: 1.28,
    sunColor: 0xffcfa0,
    sunIntensity: 2.15,
    sunPos: [28, 22, 12],
    stars: false,
    discColor: '#ffd485',
    discSize: 44,
    isSunsetCoast: true
  }
};

function paintLaLlecaSky(canvas, atm, mapId) {
  const W = canvas.width;
  const H = canvas.height;
  const g = canvas.getContext('2d');
  const rng = mulberry((mapId || 'b').charCodeAt(0) * 131 + 19);

  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0.0, atm.top);
  gr.addColorStop(0.24, atm.mid);
  gr.addColorStop(0.46, atm.bot);
  gr.addColorStop(0.54, atm.fog);
  gr.addColorStop(1.0, atm.fog);
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);

  if (atm.stars) {
    for (let i = 0; i < 90; i++) {
      const x = rng() * W;
      const y = rng() * H * 0.34;
      const r = 0.8 + rng() * 1.4;
      g.fillStyle = `rgba(245, 248, 255, ${0.35 + rng() * 0.55})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Sun / moon glow disc
  const dx = atm.isSunsetCoast ? W * 0.74 : W * 0.28;
  const dy = atm.isSunsetCoast ? H * 0.43 : H * 0.24;
  const glow = g.createRadialGradient(dx, dy, 4, dx, dy, atm.discSize * 2.5);
  glow.addColorStop(0, atm.discColor);
  glow.addColorStop(0.35, atm.isSunsetCoast ? 'rgba(255,176,104,0.45)' : 'rgba(230,235,255,0.28)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.beginPath();
  g.arc(dx, dy, atm.discSize * 2.5, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = atm.discColor;
  g.beginPath();
  g.arc(dx, dy, atm.discSize * 0.55, 0, Math.PI * 2);
  g.fill();

  // Illustrated comic clouds above horizon
  const cloudCount = 18;
  for (let i = 0; i < cloudCount; i++) {
    const cx = rng() * W;
    const cy = H * (0.16 + rng() * 0.25);
    const cw = 68 + rng() * 135;
    const ch = 16 + rng() * 24;
    const litCol = atm.isSunsetCoast ? 'rgba(255, 212, 152, 0.72)' : 'rgba(138, 128, 168, 0.42)';
    const shadeCol = atm.isSunsetCoast ? 'rgba(72, 68, 108, 0.54)' : 'rgba(22, 30, 56, 0.56)';
    const puffs = 4 + Math.floor(rng() * 4);

    g.fillStyle = shadeCol;
    for (let k = 0; k < puffs; k++) {
      const px = cx + (k - puffs * 0.5) * (cw / puffs) * 0.72;
      const py = cy + 5 + Math.abs(k - puffs * 0.5) * 2.4;
      const pr = ch * (0.65 + rng() * 0.4);
      g.beginPath();
      g.ellipse(px, py, pr * 1.45, pr * 0.72, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = litCol;
    for (let k = 0; k < puffs; k++) {
      const px = cx + (k - puffs * 0.5) * (cw / puffs) * 0.72;
      const py = cy - Math.sin((k / Math.max(1, puffs - 1)) * Math.PI) * ch * 0.42;
      const pr = ch * (0.62 + rng() * 0.4);
      g.beginPath();
      g.ellipse(px, py, pr * 1.38, pr * 0.7, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Painted distant horizon silhouette
  const horY = H * 0.495;
  g.fillStyle = atm.isSunsetCoast ? 'rgba(56, 68, 92, 0.36)' : 'rgba(16, 22, 40, 0.55)';
  g.beginPath();
  g.moveTo(0, horY + 14);
  for (let x = 0; x <= W; x += 22) {
    const h = atm.isSunsetCoast
      ? Math.sin(x * 0.014) * 10 + Math.cos(x * 0.033) * 6
      : ((Math.floor(x / 22) * 37) % 18) + 6;
    g.lineTo(x, horY - 8 - Math.abs(h));
  }
  g.lineTo(W, horY + 18);
  g.closePath();
  g.fill();
}

export function createIllustratedSkyDome(aniso) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(280, 28, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, fog: false })
  );
  mesh.renderOrder = -10;

  let lastMapId = null;
  function updateSky(mapId) {
    if (mapId === lastMapId) return;
    lastMapId = mapId;
    const atm = MAP_ATMOSPHERES[mapId] || MAP_ATMOSPHERES.balcony;
    paintLaLlecaSky(canvas, atm, mapId);
    tex.needsUpdate = true;
  }

  updateSky('balcony');
  return { mesh, updateSky };
}
