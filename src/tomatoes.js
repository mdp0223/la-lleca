import * as THREE from 'three';
import { getSharedToonGradientMap, makeToonMat } from './stylized-art.js';

const GRAVITY = 9.81;
const AIR_DRAG = 0.018;
const TOMATO_RADIUS = 0.068;
const MAX_FLYING = 32;
const MAX_GROUND_SPLATS = 26;
const MAX_TRAIL_DOTS = 180;

export const MIXED_PROJECTILE_POOL = ['tomato', 'egg', 'balloon', 'watermelon'];

export const PROJECTILES = {
  tomato: {
    id: 'tomato',
    icon: '🍅',
    label: 'Tomate',
    massKg: 0.18,
    weightLabel: '180g',
    radius: 0.068,
    dragAreaFactor: 0.020,
    minLaunchScale: 0.98,
    maxLaunchScale: 1.02,
    batSpeedScale: 1.0,
    hitPadBonus: 0,
    splatScale: 1.0,
    wobbleBonus: 0,
    scoreMult: 1.0,
    tag: '',
    popupColor: '#ff6b6b',
    trailColor: 0xff6b6b,
    burstColors: [0xef4444, 0x991b1b, 0xfde68a]
  },
  egg: {
    id: 'egg',
    icon: '🥚',
    label: 'Huevo',
    massKg: 0.06,
    weightLabel: '60g',
    radius: 0.052,
    dragAreaFactor: 0.025,
    minLaunchScale: 1.14,
    maxLaunchScale: 1.24,
    batSpeedScale: 1.14,
    hitPadBonus: 0,
    splatScale: 0.92,
    wobbleBonus: -0.08,
    scoreMult: 1.15,
    tag: '¡HUEVAZO!',
    popupColor: '#fde047',
    trailColor: 0xfef3c7,
    burstColors: [0xfefce8, 0xfacc15, 0xf59e0b]
  },
  balloon: {
    id: 'balloon',
    icon: '🎈',
    label: 'Bomba de Agua',
    massKg: 0.45,
    weightLabel: '450g',
    radius: 0.082,
    dragAreaFactor: 0.015,
    minLaunchScale: 0.80,
    maxLaunchScale: 0.88,
    batSpeedScale: 0.86,
    hitPadBonus: 0.22,
    splatScale: 1.48,
    wobbleBonus: 0.22,
    scoreMult: 1.2,
    tag: '¡EMPAPADO!',
    popupColor: '#38bdf8',
    trailColor: 0x38bdf8,
    burstColors: [0x38bdf8, 0x0ea5e9, 0xe0f2fe]
  },
  watermelon: {
    id: 'watermelon',
    icon: '🍉',
    label: 'Sandía',
    massKg: 3.2,
    weightLabel: '3.2kg',
    radius: 0.11,
    dragAreaFactor: 0.007,
    minLaunchScale: 0.56,
    maxLaunchScale: 0.74,
    batSpeedScale: 0.68,
    hitPadBonus: 0.16,
    splatScale: 1.55,
    wobbleBonus: 0.4,
    scoreMult: 1.5,
    tag: '¡SANDIAZO!',
    popupColor: '#4ade80',
    trailColor: 0x4ade80,
    burstColors: [0xf43f5e, 0x16a34a, 0x1e293b]
  }
};

export function computeLaunchSpeedScale(projectileType = 'tomato', force01 = 0.5) {
  const spec = PROJECTILES[projectileType] || PROJECTILES.tomato;
  const t = THREE.MathUtils.clamp(force01, 0, 1);
  return THREE.MathUtils.lerp(spec.minLaunchScale, spec.maxLaunchScale, t);
}

export function pickProjectileType(arsenal = 'tomatoes', prevType = null) {
  if (arsenal !== 'mixed') return 'tomato';
  const candidates = prevType
    ? MIXED_PROJECTILE_POOL.filter((t) => t !== prevType)
    : MIXED_PROJECTILE_POOL;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _mA = new THREE.Matrix4();

// Shared procedural geometries & textures (allocated once, zero per-throw GC!)
let sharedAssets = null;

function createSplatTexture(seed = 1) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  // Outer crimson splatter star + organic lobes
  const lobes = 14 + Math.floor(rand() * 5);
  ctx.save();
  ctx.translate(cx, cy);

  const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, 108);
  grad.addColorStop(0, '#991b1b');
  grad.addColorStop(0.45, '#dc2626');
  grad.addColorStop(0.82, '#ef4444');
  grad.addColorStop(1, 'rgba(220, 38, 38, 0.85)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  for (let i = 0; i <= lobes * 2; i++) {
    const ang = (i / (lobes * 2)) * Math.PI * 2;
    const isTip = i % 2 === 0;
    const rad = isTip ? 66 + rand() * 44 : 34 + rand() * 20;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.quadraticCurveTo(Math.cos(ang - 0.14) * rad * 0.85, Math.sin(ang - 0.14) * rad * 0.85, x, y);
  }
  ctx.closePath();
  ctx.fill();

  // Detached splash droplets around the edge
  for (let i = 0; i < 18; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 74 + rand() * 44;
    const r = 3.5 + rand() * 8.5;
    ctx.fillStyle = i % 3 === 0 ? '#b91c1c' : '#ef4444';
    ctx.beginPath();
    ctx.ellipse(
      Math.cos(ang) * dist,
      Math.sin(ang) * dist,
      r * (1.1 + rand() * 0.5),
      r * 0.78,
      ang,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Glossy wet juice highlights
  ctx.fillStyle = 'rgba(255, 225, 225, 0.34)';
  for (let i = 0; i < 6; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 10 + rand() * 34;
    ctx.beginPath();
    ctx.ellipse(Math.cos(ang) * dist, Math.sin(ang) * dist, 7 + rand() * 8, 3.5 + rand() * 4, ang, 0, Math.PI * 2);
    ctx.fill();
  }

  // Little yellowish tomato seeds!
  ctx.fillStyle = '#fde68a';
  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 13; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 8 + rand() * 54;
    const x = Math.cos(ang) * dist;
    const y = Math.sin(ang) * dist;
    ctx.beginPath();
    ctx.ellipse(x, y, 4.2, 2.3, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEggSplatTexture(seed = 1) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  let s = seed * 7919 + 31337;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  ctx.save();
  ctx.translate(cx, cy);
  const lobes = 12;
  ctx.fillStyle = 'rgba(254, 252, 232, 0.92)';
  ctx.beginPath();
  for (let i = 0; i <= lobes * 2; i++) {
    const ang = (i / (lobes * 2)) * Math.PI * 2;
    const rad = i % 2 === 0 ? 72 + rand() * 34 : 44 + rand() * 18;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.quadraticCurveTo(Math.cos(ang - 0.14) * rad * 0.88, Math.sin(ang - 0.14) * rad * 0.88, x, y);
  }
  ctx.closePath();
  ctx.fill();

  for (let i = 0; i < 10; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 78 + rand() * 32;
    ctx.fillStyle = 'rgba(254, 249, 195, 0.85)';
    ctx.beginPath();
    ctx.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, 4 + rand() * 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bright yolk center
  const yGrad = ctx.createRadialGradient(-6, -6, 4, 0, 0, 38);
  yGrad.addColorStop(0, '#fef08a');
  yGrad.addColorStop(0.65, '#facc15');
  yGrad.addColorStop(1, '#eab308');
  ctx.fillStyle = yGrad;
  ctx.beginPath();
  ctx.arc((rand() - 0.5) * 14, (rand() - 0.5) * 14, 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.beginPath();
  ctx.ellipse(-10, -12, 9, 5, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWaterSplatTexture(seed = 1) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  let s = seed * 6553 + 19283;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  ctx.save();
  ctx.translate(cx, cy);
  const grad = ctx.createRadialGradient(0, 0, 10, 0, 0, 114);
  grad.addColorStop(0, 'rgba(56, 189, 248, 0.72)');
  grad.addColorStop(0.55, 'rgba(14, 165, 233, 0.62)');
  grad.addColorStop(1, 'rgba(186, 230, 253, 0.35)');
  ctx.fillStyle = grad;

  const lobes = 16;
  ctx.beginPath();
  for (let i = 0; i <= lobes * 2; i++) {
    const ang = (i / (lobes * 2)) * Math.PI * 2;
    const rad = i % 2 === 0 ? 78 + rand() * 40 : 42 + rand() * 20;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.quadraticCurveTo(Math.cos(ang - 0.12) * rad * 0.85, Math.sin(ang - 0.12) * rad * 0.85, x, y);
  }
  ctx.closePath();
  ctx.fill();

  for (let i = 0; i < 22; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 72 + rand() * 46;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(125, 211, 252, 0.8)' : 'rgba(224, 242, 254, 0.78)';
    ctx.beginPath();
    ctx.ellipse(Math.cos(ang) * dist, Math.sin(ang) * dist, 7 + rand() * 7, 3.5 + rand() * 3, ang, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWatermelonSplatTexture(seed = 1) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  let s = seed * 8191 + 42421;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  ctx.save();
  ctx.translate(cx, cy);
  const grad = ctx.createRadialGradient(0, 0, 12, 0, 0, 114);
  grad.addColorStop(0, '#be123c');
  grad.addColorStop(0.55, '#f43f5e');
  grad.addColorStop(0.88, '#fb7185');
  grad.addColorStop(1, 'rgba(244, 63, 94, 0.78)');
  ctx.fillStyle = grad;

  const lobes = 15;
  ctx.beginPath();
  for (let i = 0; i <= lobes * 2; i++) {
    const ang = (i / (lobes * 2)) * Math.PI * 2;
    const rad = i % 2 === 0 ? 74 + rand() * 42 : 42 + rand() * 20;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.quadraticCurveTo(Math.cos(ang - 0.14) * rad * 0.86, Math.sin(ang - 0.14) * rad * 0.86, x, y);
  }
  ctx.closePath();
  ctx.fill();

  // Green rind chunks
  for (let i = 0; i < 8; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 62 + rand() * 42;
    ctx.fillStyle = i % 2 === 0 ? '#16a34a' : '#15803d';
    ctx.beginPath();
    ctx.ellipse(Math.cos(ang) * dist, Math.sin(ang) * dist, 10 + rand() * 7, 5 + rand() * 4, ang, 0, Math.PI * 2);
    ctx.fill();
  }

  // Black watermelon seeds
  ctx.fillStyle = '#0f172a';
  for (let i = 0; i < 16; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 10 + rand() * 58;
    ctx.beginPath();
    ctx.ellipse(Math.cos(ang) * dist, Math.sin(ang) * dist, 5.2, 2.8, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWatermelonRindTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#14532d';
  for (let i = 0; i < 8; i++) {
    const x = i * 32;
    ctx.beginPath();
    ctx.moveTo(x + 4, 0);
    for (let y = 0; y <= 128; y += 16) {
      ctx.lineTo(x + 10 + Math.sin(y * 0.18 + i) * 5, y);
    }
    for (let y = 128; y >= 0; y -= 16) {
      ctx.lineTo(x + 22 + Math.sin(y * 0.18 + i) * 5, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getSharedAssets() {
  if (sharedAssets) return sharedAssets;

  const bodyGeo = new THREE.SphereGeometry(TOMATO_RADIUS, 16, 12);
  bodyGeo.scale(1.06, 0.84, 1.06);

  const eggGeo = new THREE.SphereGeometry(0.044, 14, 11);
  eggGeo.scale(0.92, 1.32, 0.92);

  const balloonGeo = new THREE.SphereGeometry(0.076, 16, 12);
  balloonGeo.scale(0.96, 1.12, 0.96);
  const balloonKnotGeo = new THREE.ConeGeometry(0.022, 0.026, 7);

  const watermelonGeo = new THREE.SphereGeometry(0.102, 18, 13);
  watermelonGeo.scale(1.24, 0.96, 0.96);

  const gradientMap = getSharedToonGradientMap();

  const bodyMat = makeToonMat({
    gradientMap,
    color: 0xe62020,
    emissive: 0x260404
  });

  const eggMat = makeToonMat({
    gradientMap,
    color: 0xfef3c7,
    emissive: 0x29200e
  });

  const balloonMat = makeToonMat({
    gradientMap,
    color: 0x38bdf8,
    emissive: 0x072c44
  });

  const watermelonTex = createWatermelonRindTexture();
  const watermelonMat = makeToonMat({
    gradientMap,
    map: watermelonTex,
    color: 0xffffff
  });

  const ripeGoldMat = makeToonMat({
    gradientMap,
    color: 0xf59e0b,
    emissive: 0x3b1f00
  });

  const ghostMat = makeToonMat({
    gradientMap,
    color: 0xff4d4d,
    transparent: true,
    opacity: 0.34,
    depthWrite: false
  });
  const eggGhostMat = makeToonMat({
    gradientMap,
    color: 0xfef08a,
    transparent: true,
    opacity: 0.36,
    depthWrite: false
  });
  const balloonGhostMat = makeToonMat({
    gradientMap,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.36,
    depthWrite: false
  });
  const watermelonGhostMat = makeToonMat({
    gradientMap,
    color: 0x4ade80,
    transparent: true,
    opacity: 0.36,
    depthWrite: false
  });

  const calyxGeo = new THREE.ConeGeometry(0.026, 0.014, 5);
  calyxGeo.rotateX(Math.PI);
  const calyxMat = makeToonMat({ gradientMap, color: 0x228b22 });

  const stemGeo = new THREE.CylinderGeometry(0.005, 0.007, 0.024, 6);

  const splatGeo = new THREE.PlaneGeometry(1, 1);
  const splatTextures = [createSplatTexture(1), createSplatTexture(7), createSplatTexture(19)];
  const splatTexturesByType = {
    tomato: splatTextures,
    egg: [createEggSplatTexture(2), createEggSplatTexture(11)],
    balloon: [createWaterSplatTexture(3), createWaterSplatTexture(13)],
    watermelon: [createWatermelonSplatTexture(5), createWatermelonSplatTexture(17)]
  };

  const dropletGeo = new THREE.SphereGeometry(0.042, 6, 5);
  const seedGeo = new THREE.BoxGeometry(0.028, 0.015, 0.045);
  const trailGeo = new THREE.SphereGeometry(0.026, 6, 5);
  const arcDotGeo = new THREE.SphereGeometry(0.07, 8, 6);

  sharedAssets = {
    bodyGeo,
    eggGeo,
    balloonGeo,
    balloonKnotGeo,
    watermelonGeo,
    bodyMat,
    eggMat,
    balloonMat,
    watermelonMat,
    ripeGoldMat,
    ghostMat,
    eggGhostMat,
    balloonGhostMat,
    watermelonGhostMat,
    calyxGeo,
    calyxMat,
    stemGeo,
    splatGeo,
    splatTextures,
    splatTexturesByType,
    dropletGeo,
    seedGeo,
    trailGeo,
    arcDotGeo
  };
  return sharedAssets;
}

export function createProjectileMesh(type = 'tomato', { ghost = false, scale = 1.0 } = {}) {
  const a = getSharedAssets();
  const group = new THREE.Group();

  if (type === 'egg') {
    const egg = new THREE.Mesh(a.eggGeo, ghost ? a.eggGhostMat : a.eggMat);
    group.add(egg);
    group.scale.setScalar(scale);
    return group;
  }

  if (type === 'balloon') {
    const mat = ghost ? a.balloonGhostMat : a.balloonMat;
    const body = new THREE.Mesh(a.balloonGeo, mat);
    group.add(body);
    if (!ghost) {
      const knot = new THREE.Mesh(a.balloonKnotGeo, mat);
      knot.position.y = 0.088;
      knot.rotation.x = Math.PI;
      group.add(knot);
    }
    group.scale.setScalar(scale);
    return group;
  }

  if (type === 'watermelon') {
    const melon = new THREE.Mesh(a.watermelonGeo, ghost ? a.watermelonGhostMat : a.watermelonMat);
    group.add(melon);
    group.scale.setScalar(scale);
    return group;
  }

  const body = new THREE.Mesh(a.bodyGeo, ghost ? a.ghostMat : a.bodyMat);
  group.add(body);

  // 5-point green star leaves on top + short stem
  const calyxGroup = new THREE.Group();
  calyxGroup.position.y = TOMATO_RADIUS * 0.78;
  const centerLeaf = new THREE.Mesh(a.calyxGeo, a.calyxMat);
  calyxGroup.add(centerLeaf);

  const stem = new THREE.Mesh(a.stemGeo, a.calyxMat);
  stem.position.y = 0.012;
  stem.rotation.z = 0.22;
  calyxGroup.add(stem);

  if (!ghost) {
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const leaf = new THREE.Mesh(a.calyxGeo, a.calyxMat);
      leaf.scale.set(0.55, 0.8, 1.35);
      leaf.position.set(Math.cos(ang) * 0.018, -0.003, Math.sin(ang) * 0.018);
      leaf.rotation.set(0.45 * Math.sin(ang), -ang, -0.45 * Math.cos(ang));
      calyxGroup.add(leaf);
    }
  } else {
    calyxGroup.visible = false;
  }

  group.add(calyxGroup);
  group.scale.setScalar(scale);
  return group;
}

export function createTomatoMesh({ ghost = false, scale = 1.0 } = {}) {
  return createProjectileMesh('tomato', { ghost, scale });
}

// Wooden crate of projectiles for visual flair on the balcony / bridge in VR
export function createTomatoCrateProp() {
  const group = new THREE.Group();
  const gradientMap = getSharedToonGradientMap();
  const woodMat = makeToonMat({ gradientMap, color: 0x9c6b3b });
  const darkWoodMat = makeToonMat({ gradientMap, color: 0x6f4725 });

  // Crate bottom & slatted walls
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.34), darkWoodMat);
  bottom.position.y = 0.015;
  group.add(bottom);

  for (const sz of [-0.16, 0.16]) {
    for (const y of [0.07, 0.16]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.022), woodMat);
      slat.position.set(0, y, sz);
      group.add(slat);
    }
  }
  for (const sx of [-0.22, 0.22]) {
    for (const y of [0.07, 0.16]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.065, 0.34), darkWoodMat);
      slat.position.set(sx, y, 0);
      group.add(slat);
    }
  }

  // Pile of ripe tomatoes inside the crate
  const tomatoPile = new THREE.Group();
  const coords = [
    [-0.13, 0.09, -0.07],
    [0.0, 0.09, -0.08],
    [0.13, 0.09, -0.07],
    [-0.12, 0.09, 0.07],
    [0.01, 0.09, 0.08],
    [0.13, 0.09, 0.06],
    [-0.06, 0.18, -0.01],
    [0.07, 0.18, 0.01],
    [0.0, 0.23, -0.03]
  ];
  for (let i = 0; i < coords.length; i++) {
    const [x, y, z] = coords[i];
    const t = createProjectileMesh('tomato', { scale: 0.92 + (i % 3) * 0.06 });
    t.position.set(x, y, z);
    t.rotation.set(i * 0.4, i * 1.1, i * 0.25);
    tomatoPile.add(t);
  }
  group.add(tomatoPile);

  // Mixed arsenal pile (tomatoes, eggs, water balloons, and a watermelon)
  const mixedPile = new THREE.Group();
  mixedPile.visible = false;
  const mixedSpecs = [
    { type: 'watermelon', pos: [-0.09, 0.14, 0.0], rot: [0.1, 0.4, 0.2], scale: 0.95 },
    { type: 'balloon', pos: [0.11, 0.11, -0.06], rot: [0.2, 0.8, 0.1], scale: 0.95 },
    { type: 'balloon', pos: [0.12, 0.11, 0.06], rot: [-0.2, 0.3, 0.2], scale: 0.9 },
    { type: 'tomato', pos: [0.02, 0.09, 0.08], rot: [0.3, 1.1, 0.2], scale: 0.95 },
    { type: 'tomato', pos: [0.04, 0.18, -0.01], rot: [0.4, 0.5, 0.1], scale: 0.95 },
    { type: 'egg', pos: [-0.14, 0.09, 0.09], rot: [0.6, 0.2, 0.8], scale: 1.0 },
    { type: 'egg', pos: [0.15, 0.18, 0.01], rot: [0.3, 0.9, 0.4], scale: 1.0 }
  ];
  for (const spec of mixedSpecs) {
    const item = createProjectileMesh(spec.type, { scale: spec.scale });
    item.position.set(...spec.pos);
    item.rotation.set(...spec.rot);
    mixedPile.add(item);
  }
  group.add(mixedPile);

  group.userData.setArsenal = (arsenal) => {
    const isMixed = arsenal === 'mixed';
    tomatoPile.visible = !isMixed;
    mixedPile.visible = isMixed;
  };

  return group;
}

/**
 * Tracks a single XR controller's 6DoF world motion, angular wrist-whip,
 * linear velocity, and swing acceleration ("force") to produce realistic,
 * responsive throws on Meta Quest 3 pads (or hand tracking).
 */
export class ControllerThrowTracker {
  constructor() {
    this.samples = [];
    this.maxWindowSec = 0.18;
    this.holding = false;
    this.holdSource = null; // 'squeeze' | 'select'
    this.holdStartSec = 0;
    this.liveSpeed = 0;
    this.liveForce01 = 0;
    this.peakSwingAccel = 0;
    this.lastPos = new THREE.Vector3();
    this.hasLastPos = false;
  }

  reset() {
    this.samples.length = 0;
    this.holding = false;
    this.holdSource = null;
    this.liveSpeed = 0;
    this.liveForce01 = 0;
    this.peakSwingAccel = 0;
    this.hasLastPos = false;
  }

  beginHold(source, nowSec) {
    this.holding = true;
    this.holdSource = source;
    this.holdStartSec = nowSec;
    this.peakSwingAccel = 0;
  }

  sample(worldPos, worldQuat, nowSec) {
    const prev = this.samples[this.samples.length - 1];
    if (prev && nowSec - prev.t < 0.004) return;

    this.samples.push({
      t: nowSec,
      pos: worldPos.clone(),
      quat: worldQuat.clone()
    });

    // Keep ring buffer trimmed to ~180ms
    const cutoff = nowSec - this.maxWindowSec;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }

    this.lastPos.copy(worldPos);
    this.hasLastPos = true;

    // Update live speed/force for haptic & visual feedback during windup
    if (this.samples.length >= 2) {
      const a = this.samples[this.samples.length - 2];
      const b = this.samples[this.samples.length - 1];
      const dt = Math.max(0.005, b.t - a.t);
      const spd = b.pos.distanceTo(a.pos) / dt;
      this.liveSpeed = THREE.MathUtils.lerp(this.liveSpeed, spd, 0.45);
      this.liveForce01 = THREE.MathUtils.clamp((this.liveSpeed - 0.8) / 5.5, 0, 1);
    }
  }

  /**
   * Computes realistic release kinematics from the recent motion window.
   * Handles finger-lift deceleration, wrist-snap tangential velocity, and swing force.
   */
  computeRelease(nowSec, fallbackForwardDir) {
    const holdDuration = Math.max(0, nowSec - this.holdStartSec);
    const recent = this.samples.filter((s) => nowSec - s.t <= 0.135);

    const origin = this.hasLastPos ? this.lastPos.clone() : new THREE.Vector3();

    if (recent.length < 2) {
      const dir = (fallbackForwardDir || new THREE.Vector3(0, 0, -1)).clone().normalize();
      dir.y += 0.24;
      dir.normalize();
      return {
        origin,
        velocity: dir.multiplyScalar(10.5),
        angularVelocity: new THREE.Vector3(6, 2, -4),
        rawSpeed: 0,
        launchSpeed: 10.5,
        force01: 0.42,
        holdDuration,
        wasQuickTap: true
      };
    }

    // Build segment kinematics (linear + angular wrist-whip)
    // In WebXR grip space (+Y up along handle, -Z forward), an overhand wrist snap
    // rotates around -X so a +Y fingertip lever arm produces clean forward (-Z) whip.
    const segs = [];
    const wristOffsetLocal = new THREE.Vector3(0, 0.065, -0.025);

    for (let i = 1; i < recent.length; i++) {
      const s0 = recent[i - 1];
      const s1 = recent[i];
      const dt = s1.t - s0.t;
      if (dt < 0.004 || dt > 0.09) continue;

      const linVel = s1.pos.clone().sub(s0.pos).divideScalar(dt);

      // Angular velocity from quaternion delta dq = q1 * q0^-1
      _qInv.copy(s0.quat).invert();
      _qA.copy(s1.quat).multiply(_qInv);
      if (_qA.w < 0) {
        _qA.set(-_qA.x, -_qA.y, -_qA.z, -_qA.w);
      }
      const wClamped = THREE.MathUtils.clamp(_qA.w, -1, 1);
      const angle = 2 * Math.acos(wClamped);
      const omega = new THREE.Vector3();
      if (angle > 0.001) {
        const s = Math.sqrt(Math.max(1e-8, 1 - wClamped * wClamped));
        omega.set(_qA.x / s, _qA.y / s, _qA.z / s).multiplyScalar(Math.min(32, angle / dt));
      }

      // Tangential whip velocity from wrist rotation: omega x r_world
      const rWorld = wristOffsetLocal.clone().applyQuaternion(s1.quat);
      const whipVel = _vA.crossVectors(omega, rWorld).clone();
      // Damp extreme tracking noise on whip
      if (whipVel.length() > 3.5) whipVel.setLength(3.5);

      const totalVel = linVel.clone().add(whipVel);
      const speed = totalVel.length();
      const age = Math.max(0, nowSec - s1.t);

      segs.push({ t: (s0.t + s1.t) * 0.5, age, vel: totalVel, speed, omega });
    }

    if (segs.length === 0) {
      const dir = (fallbackForwardDir || new THREE.Vector3(0, 0, -1)).clone().normalize();
      dir.y += 0.24;
      dir.normalize();
      return {
        origin,
        velocity: dir.multiplyScalar(10.5),
        angularVelocity: new THREE.Vector3(6, 2, -4),
        rawSpeed: 0,
        launchSpeed: 10.5,
        force01: 0.42,
        holdDuration,
        wasQuickTap: true
      };
    }

    // Find peak-speed segment in the release sweet-spot window (last 115ms)
    let peakSeg = segs[segs.length - 1];
    for (const seg of segs) {
      if (seg.age <= 0.115 && seg.speed > peakSeg.speed) {
        peakSeg = seg;
      }
    }

    const peakSpeed = peakSeg.speed;
    const peakDir = peakSpeed > 0.05 ? peakSeg.vel.clone().divideScalar(peakSpeed) : new THREE.Vector3(0, -1, 0);

    // Weighted blend of segments aligned with the throw direction (filters out backswing & release-frame drop!)
    const blendedVel = new THREE.Vector3();
    const blendedOmega = new THREE.Vector3();
    let weightSum = 0;

    for (const seg of segs) {
      const align = peakSpeed > 0.15 ? seg.vel.dot(peakDir) / Math.max(0.01, seg.speed) : 1;
      if (peakSpeed > 0.8 && align < 0.35) continue; // Ignore wind-up backswing

      const recencyW = Math.exp(-seg.age / 0.058);
      const speedW = peakSpeed > 0.2 ? Math.pow(seg.speed / peakSpeed, 1.8) : 1;
      const w = recencyW * (0.25 + 0.75 * speedW);

      blendedVel.addScaledVector(seg.vel, w);
      blendedOmega.addScaledVector(seg.omega, w);
      weightSum += w;
    }

    if (weightSum > 0) {
      blendedVel.divideScalar(weightSum);
      blendedOmega.divideScalar(weightSum);
    } else {
      blendedVel.copy(peakSeg.vel);
      blendedOmega.copy(peakSeg.omega);
    }

    // Blend slightly toward peak magnitude so button-release deceleration never kills a strong whip
    const avgSpeed = blendedVel.length();
    const rawSpeed = avgSpeed * 0.55 + peakSpeed * 0.45;
    if (avgSpeed > 0.01) {
      blendedVel.multiplyScalar(rawSpeed / avgSpeed);
    }

    // Measure swing acceleration / force along the throw direction
    let peakForwardAccel = 0;
    for (let i = 1; i < segs.length; i++) {
      const dt = Math.max(0.006, segs[i].t - segs[i - 1].t);
      const dv = _vB.copy(segs[i].vel).sub(segs[i - 1].vel);
      const fwdAccel = dv.dot(peakDir) / dt;
      if (fwdAccel > peakForwardAccel) peakForwardAccel = fwdAccel;
    }

    // Quick stationary tap fallback (so a quick click still tosses forward, whereas holding & dropping gently falls straight down!)
    if (rawSpeed < 0.78 && holdDuration < 0.18 && fallbackForwardDir) {
      const dir = fallbackForwardDir.clone().normalize();
      dir.y += 0.26;
      dir.normalize();
      return {
        origin,
        velocity: dir.multiplyScalar(11.2),
        angularVelocity: new THREE.Vector3(7, 2, -5),
        rawSpeed,
        launchSpeed: 11.2,
        force01: 0.45,
        holdDuration,
        wasQuickTap: true
      };
    }

    const speedNorm = THREE.MathUtils.clamp((rawSpeed - 0.75) / 6.2, 0, 1);
    const accelNorm = THREE.MathUtils.clamp((peakForwardAccel - 4.0) / 36.0, 0, 1);
    const force01 = THREE.MathUtils.clamp(speedNorm * 0.65 + accelNorm * 0.35, 0, 1);

    // Physical power-transfer curve:
    // - Gentle drop (< 0.8 m/s): ~1.0x true speed (drops realistically straight off Puente Illia!)
    // - Natural indoor swing (3.5–5.5 m/s): reaches the avenue 14m away comfortably
    // - Hard whip (6.5+ m/s): fast power throw across the full street
    const speedCurve = THREE.MathUtils.smoothstep(rawSpeed, 0.7, 6.2);
    const powerBoost = 1.0 + speedCurve * 1.38 + force01 * 0.58;
    const launchSpeed = Math.min(26.5, rawSpeed * powerBoost);

    const launchVel = blendedVel.clone();
    if (rawSpeed > 0.02) {
      launchVel.multiplyScalar(launchSpeed / rawSpeed);
    }

    // Subtle VR ergonomic release-angle compensation (only on outward throws, never on downward drops!)
    const horizSpeed = Math.hypot(launchVel.x, launchVel.z);
    if (rawSpeed > 1.5 && horizSpeed > 2.2 && launchVel.y / Math.max(0.1, launchSpeed) > -0.38) {
      launchVel.y += Math.min(1.45, horizSpeed * 0.09);
    }

    // Clamp spin to natural visual range; add gentle organic tumble if controller didn't twist much
    if (blendedOmega.length() < 2.2 && launchSpeed > 2.5) {
      blendedOmega.set(
        (Math.random() - 0.5) * 6 + 4,
        (Math.random() - 0.5) * 4,
        (Math.random() - 0.5) * 6
      );
    } else if (blendedOmega.length() > 24) {
      blendedOmega.setLength(24);
    }

    return {
      origin,
      velocity: launchVel,
      angularVelocity: blendedOmega,
      rawSpeed,
      launchSpeed: launchVel.length(),
      force01,
      holdDuration,
      wasQuickTap: false
    };
  }
}

// Compute tighter visual car surface half-extents so decals hug the actual car body
function getVisualBounds(spec) {
  if (spec.kind === 'truck') {
    return { hx: 1.15, minY: 0.35, maxY: 2.83, hz: 3.18 };
  }
  if (spec.kind === 'sport') {
    return { hx: 0.98, minY: 0.34, maxY: 1.36, hz: 2.15 };
  }
  if (spec.kind === 'police') {
    return { hx: 0.98, minY: 0.36, maxY: 1.75, hz: 2.23 };
  }
  return { hx: 0.95, minY: 0.36, maxY: 1.73, hz: 2.11 };
}

// Continuous segment vs AABB intersection returning { t, normal } or null
function intersectSegmentAABB(p0, p1, minX, maxX, minY, maxY, minZ, maxZ) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  let tMin = 0;
  let tMax = 1;
  let hitAxis = -1;
  let hitSign = 0;

  const axes = [
    [p0.x, dx, minX, maxX, 0],
    [p0.y, dy, minY, maxY, 1],
    [p0.z, dz, minZ, maxZ, 2]
  ];

  for (const [o, d, bMin, bMax, axis] of axes) {
    if (Math.abs(d) < 1e-7) {
      if (o < bMin || o > bMax) return null;
    } else {
      let t1 = (bMin - o) / d;
      let t2 = (bMax - o) / d;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tMin) {
        tMin = t1;
        hitAxis = axis;
        hitSign = sign;
      }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return null;
    }
  }

  const normal = new THREE.Vector3();
  if (hitAxis === 0) normal.set(hitSign, 0, 0);
  else if (hitAxis === 1) normal.set(0, hitSign, 0);
  else if (hitAxis === 2) normal.set(0, 0, hitSign);
  else {
    // Started inside box: pick nearest face (usually top roof!)
    normal.set(0, 1, 0);
  }

  return { t: tMin, normal };
}

// Continuous segment vs sphere intersection returning hit t in [0,1] or null
function intersectSegmentSphere(p0, p1, center, radius) {
  const d = _vC.copy(p1).sub(p0);
  const f = _vD.copy(p0).sub(center);
  const a = d.dot(d);
  if (a < 1e-8) return f.lengthSq() <= radius * radius ? 0 : null;
  const b = 2 * f.dot(d);
  const c = f.dot(f) - radius * radius;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);
  const t1 = (-b - disc) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  const t2 = (-b + disc) / (2 * a);
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

/**
 * Manages flying 3D tomatoes, juicy splat decals (stuck to cars or asphalt),
 * pulp/seed bursts, aerodynamic flight trails, and optional aim trajectory preview.
 */
export class TomatoSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.flying = [];
    this.groundSplats = [];
    this.droplets = [];
    this.trails = [];

    // Parabolic aim preview dots (used on PC / Mobile 3D while charging a throw)
    this.arcGroup = new THREE.Group();
    this.arcGroup.visible = false;
    this.arcDots = [];
    const a = getSharedAssets();
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i < 10 ? 0xff6b6b : 0xfacc15,
        transparent: true,
        opacity: 0.82 - i * 0.042,
        depthWrite: false
      });
      const dot = new THREE.Mesh(a.arcDotGeo, mat);
      dot.scale.setScalar(1.1 - i * 0.045);
      this.arcGroup.add(dot);
      this.arcDots.push(dot);
    }
    this.group.add(this.arcGroup);
  }

  clear() {
    for (const f of this.flying) {
      this.group.remove(f.mesh);
    }
    this.flying.length = 0;

    for (const s of this.groundSplats) {
      this.group.remove(s.mesh);
      s.mesh.material.dispose();
    }
    this.groundSplats.length = 0;

    for (const d of this.droplets) {
      this.group.remove(d.mesh);
      d.mesh.material.dispose();
    }
    this.droplets.length = 0;

    for (const tr of this.trails) {
      this.group.remove(tr.mesh);
      tr.mesh.material.dispose();
    }
    this.trails.length = 0;

    this.hideArcPreview();
  }

  showArcPreview(origin, velocity, floorY = -4.6, projectileType = 'tomato', force01 = 0.5) {
    this.arcGroup.visible = true;
    const spec = PROJECTILES[projectileType] || PROJECTILES.tomato;
    const p = _vA.copy(origin);
    const launchScale = computeLaunchSpeedScale(projectileType, force01);
    const v = _vB.copy(velocity).multiplyScalar(launchScale);
    const stepDt = 0.085;
    const dragK = spec.dragAreaFactor ?? AIR_DRAG;

    for (let i = 0; i < this.arcDots.length; i++) {
      const subSteps = 2;
      const subDt = stepDt / subSteps;
      for (let k = 0; k < subSteps; k++) {
        const spd = v.length();
        v.x -= dragK * spd * v.x * subDt;
        v.y -= (GRAVITY + dragK * spd * v.y) * subDt;
        v.z -= dragK * spd * v.z * subDt;
        p.addScaledVector(v, subDt);
      }
      const dot = this.arcDots[i];
      dot.position.copy(p);
      dot.material.color.setHex(i < 10 ? spec.trailColor : 0xfacc15);
      dot.visible = p.y >= floorY - 0.15;
    }
  }

  hideArcPreview() {
    this.arcGroup.visible = false;
  }

  spawnTomato(origin, velocity, angularVelocity, meta = {}) {
    if (this.flying.length >= MAX_FLYING) {
      const oldest = this.flying.shift();
      this.group.remove(oldest.mesh);
    }

    const projectileType = PROJECTILES[meta.projectileType] ? meta.projectileType : 'tomato';
    const spec = PROJECTILES[projectileType];
    const scale = 0.95 + Math.random() * 0.18;
    const mesh = createProjectileMesh(projectileType, { scale });
    mesh.position.copy(origin);
    this.group.add(mesh);

    const isSelfToss = Boolean(meta.isSelfToss);
    const vel = velocity.clone();
    const rawForce = meta.force01 ?? THREE.MathUtils.clamp((velocity.length() - 3) / 18, 0, 1);
    if (!isSelfToss) {
      vel.multiplyScalar(computeLaunchSpeedScale(projectileType, rawForce));
    }

    const launchSpeed = vel.length();
    const force01 = rawForce;

    const item = {
      mesh,
      projectileType,
      spec,
      prevPos: origin.clone(),
      pos: origin.clone(),
      launchPos: origin.clone(),
      vel,
      angVel: (angularVelocity || new THREE.Vector3(6, 2, -4)).clone(),
      launchSpeed,
      force01,
      age: 0,
      trailAcc: 0,
      batted: false,
      sweetSpot: false,
      batCooldown: 0,
      isSelfToss,
      meta
    };
    this.flying.push(item);
    return item;
  }

  applyBatHit(tomato, exitVelocity, hitForce01, sweetSpot = false) {
    if (!tomato || tomato.batCooldown > 0) return false;
    tomato.vel.copy(exitVelocity);
    tomato.launchSpeed = exitVelocity.length();
    tomato.force01 = Math.max(hitForce01, sweetSpot ? 0.78 : 0.45);
    tomato.launchPos.copy(tomato.pos);
    tomato.batted = true;
    tomato.sweetSpot = sweetSpot;
    tomato.isSelfToss = false;
    tomato.batCooldown = 0.22;
    tomato.age = 0;
    tomato.angVel.set(16 + Math.random() * 10, (Math.random() - 0.5) * 12, 12 + Math.random() * 8);

    // Spray a crisp mist of juice droplets right off the bat barrel!
    const dir = exitVelocity.clone().normalize();
    this.spawnSplatBurst(tomato.pos, dir, 0.25 + hitForce01 * 0.45, tomato.projectileType);
    return true;
  }

  spawnSplatBurst(worldPos, normal, intensity01 = 0.6, projectileType = 'tomato') {
    const a = getSharedAssets();
    const spec = PROJECTILES[projectileType] || PROJECTILES.tomato;
    const count = Math.round((14 + intensity01 * 16) * (projectileType === 'watermelon' ? 1.35 : 1));
    const n = (normal || new THREE.Vector3(0, 1, 0)).clone().normalize();
    const palette = spec.burstColors;

    for (let i = 0; i < count; i++) {
      const isSeed = i % 5 === 0 && (projectileType === 'tomato' || projectileType === 'watermelon');
      const color = isSeed && projectileType === 'tomato' ? palette[2] : palette[i % palette.length];
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1
      });
      const mesh = new THREE.Mesh(isSeed ? a.seedGeo : a.dropletGeo, mat);
      mesh.position.copy(worldPos).addScaledVector(n, 0.04);
      const sc = isSeed
        ? 0.9 + Math.random() * 0.7
        : (0.6 + Math.random() * (1.2 + intensity01 * 0.7)) * (projectileType === 'balloon' ? 1.25 : 1);
      mesh.scale.setScalar(sc);

      const spread = (2.2 + intensity01 * 4.2) * (projectileType === 'balloon' || projectileType === 'watermelon' ? 1.2 : 1);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * spread * 2 + n.x * (1.5 + Math.random() * 3.5),
        1.2 + Math.random() * (3.2 + intensity01 * 2.8) + n.y * 1.5,
        (Math.random() - 0.5) * spread * 2 + n.z * (1.5 + Math.random() * 3.5)
      );
      this.group.add(mesh);
      this.droplets.push({
        mesh,
        vel,
        life: 0.45 + Math.random() * 0.42,
        maxLife: 0.87
      });
    }
  }

  attachCarSplat(vehicle, localHitPoint, localNormal, intensity01 = 0.6, projectileType = 'tomato') {
    const a = getSharedAssets();
    const spec = PROJECTILES[projectileType] || PROJECTILES.tomato;
    const pool = a.splatTexturesByType[projectileType] || a.splatTextures;
    const tex = pool[Math.floor(Math.random() * pool.length)];
    const size = (0.65 + intensity01 * 0.42) * spec.splatScale;

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      side: THREE.DoubleSide
    });
    const decal = new THREE.Mesh(a.splatGeo, mat);
    decal.scale.setScalar(size);

    // Clamp splat flush to visual car body bounds so it never floats on the oversized hitbox
    const vb = getVisualBounds(vehicle.spec);
    const pos = localHitPoint.clone();
    const n = localNormal.clone().normalize();
    if (Math.abs(n.y) > 0.7) {
      pos.x = THREE.MathUtils.clamp(pos.x, -vb.hx * 0.75, vb.hx * 0.75);
      pos.y = n.y > 0 ? vb.maxY + 0.025 : vb.minY;
      pos.z = THREE.MathUtils.clamp(pos.z, -vb.hz * 0.72, vb.hz * 0.72);
    } else if (Math.abs(n.x) > 0.7) {
      pos.x = Math.sign(n.x) * (vb.hx + 0.025);
      pos.y = THREE.MathUtils.clamp(pos.y, vb.minY + 0.25, vb.maxY - 0.2);
      pos.z = THREE.MathUtils.clamp(pos.z, -vb.hz * 0.78, vb.hz * 0.78);
    } else {
      pos.x = THREE.MathUtils.clamp(pos.x, -vb.hx * 0.75, vb.hx * 0.75);
      pos.y = THREE.MathUtils.clamp(pos.y, vb.minY + 0.25, vb.maxY - 0.25);
      pos.z = Math.sign(n.z || 1) * (vb.hz + 0.025);
    }

    decal.position.copy(pos);
    // Orient plane Z-axis along localNormal + random spin
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * Math.PI * 2);
    decal.quaternion.copy(quat).multiply(spin);
    (vehicle.mesh.bodyGroup || vehicle.mesh.group).add(decal);

    if (!vehicle.splatMats) vehicle.splatMats = [];
    vehicle.splatMats.push(mat);
  }

  addGroundSplat(worldPos, intensity01 = 0.5, projectileType = 'tomato') {
    if (this.groundSplats.length >= MAX_GROUND_SPLATS) {
      const old = this.groundSplats.shift();
      this.group.remove(old.mesh);
      old.mesh.material.dispose();
    }

    const a = getSharedAssets();
    const spec = PROJECTILES[projectileType] || PROJECTILES.tomato;
    const pool = a.splatTexturesByType[projectileType] || a.splatTextures;
    const tex = pool[Math.floor(Math.random() * pool.length)];
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });
    const mesh = new THREE.Mesh(a.splatGeo, mat);
    const size = (0.62 + intensity01 * 0.45) * spec.splatScale;
    mesh.scale.setScalar(size);
    mesh.position.set(worldPos.x, worldPos.y + 0.03, worldPos.z);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    this.group.add(mesh);

    this.groundSplats.push({ mesh, life: 13.0, maxLife: 13.0 });
  }

  _spawnTrailDot(pos, force01, projectileType = 'tomato') {
    if (this.trails.length >= MAX_TRAIL_DOTS) {
      const old = this.trails.shift();
      this.group.remove(old.mesh);
      old.mesh.material.dispose();
    }
    const a = getSharedAssets();
    const spec = PROJECTILES[projectileType] || PROJECTILES.tomato;
    const mat = new THREE.MeshBasicMaterial({
      color: force01 > 0.72 ? 0xfacc15 : spec.trailColor,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(a.trailGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(0.75 + force01 * 0.6);
    this.group.add(mesh);
    this.trails.push({ mesh, life: 0.24, maxLife: 0.24 });
  }

  /**
   * Steps all flying projectiles, trails, droplets, and splats.
   * Supports both 3D virtual vehicles (`vehicles`) and Camera XR markers (`sphereTargets`).
   */
  update(dt, {
    vehicles = [],
    pedestrians = [],
    sphereTargets = [],
    groundY = -4.6,
    onVehicleHit = null,
    onPedestrianHit = null,
    onSphereHit = null,
    onGroundHit = null
  } = {}) {
    // 1. Update flying projectiles with gravity + air drag + swept collision
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const t = this.flying[i];
      const spec = t.spec || PROJECTILES.tomato;
      t.age += dt;
      if (t.batCooldown > 0) t.batCooldown = Math.max(0, t.batCooldown - dt);
      t.prevPos.copy(t.pos);

      // Gentle self-toss hang-time before being batted makes batting super fun & readable!
      const gEff = t.isSelfToss && !t.batted && t.age < 1.15 ? GRAVITY * 0.74 : GRAVITY;

      // Semi-implicit Euler with real aerodynamic quadratic drag per projectile
      const speed = t.vel.length();
      const dragFactor = (spec.dragAreaFactor ?? AIR_DRAG) * speed;
      t.vel.x -= dragFactor * t.vel.x * dt;
      t.vel.y -= (gEff + dragFactor * t.vel.y) * dt;
      t.vel.z -= dragFactor * t.vel.z * dt;

      t.pos.addScaledVector(t.vel, dt);
      t.mesh.position.copy(t.pos);

      t.mesh.rotation.x += t.angVel.x * dt;
      t.mesh.rotation.y += t.angVel.y * dt;
      t.mesh.rotation.z += t.angVel.z * dt;

      // Subtle aerodynamic flight trail
      t.trailAcc += dt;
      if (t.trailAcc >= 0.024 && speed > 2.2) {
        t.trailAcc = 0;
        this._spawnTrailDot(t.pos, t.force01, t.projectileType);
      }

      let hitHandled = false;

      // A. Check swept OBB collision against 3D vehicles
      if (vehicles.length > 0) {
        let bestHit = null;
        for (let vi = 0; vi < vehicles.length; vi++) {
          const v = vehicles[vi];
          const vPos = v.mesh.group.position;
          // Fast broad-phase sphere reject
          if (t.pos.distanceToSquared(vPos) > 42 && t.prevPos.distanceToSquared(vPos) > 42) continue;

          _qInv.copy(v.mesh.group.quaternion).invert();
          const localP0 = _vA.copy(t.prevPos).sub(vPos).applyQuaternion(_qInv);
          const localP1 = _vB.copy(t.pos).sub(vPos).applyQuaternion(_qInv);

          const vb = getVisualBounds(v.spec);
          // Slightly forgiving hit margin (0.28m + projectile splash bonus) so fast moving cars feel awesome to hit!
          const pad = 0.28 + spec.hitPadBonus;
          const res = intersectSegmentAABB(
            localP0,
            localP1,
            -vb.hx - pad,
            vb.hx + pad,
            Math.max(0.05, vb.minY - 0.15),
            vb.maxY + pad,
            -vb.hz - pad,
            vb.hz + pad
          );

          if (res && (!bestHit || res.t < bestHit.t)) {
            const localHit = localP0.clone().lerp(localP1, res.t);
            const worldHit = localHit.clone().applyQuaternion(v.mesh.group.quaternion).add(vPos);
            const worldNormal = res.normal.clone().applyQuaternion(v.mesh.group.quaternion).normalize();
            bestHit = {
              t: res.t,
              vehicle: v,
              vehicleIndex: vi,
              localHit,
              localNormal: res.normal.clone(),
              worldHit,
              worldNormal
            };
          }
        }

        if (bestHit) {
          const impactSpeed = t.vel.length();
          const intensity01 = THREE.MathUtils.clamp((impactSpeed - 4) / 18, 0.25, 1);
          const travelDist = t.launchPos.distanceTo(bestHit.worldHit);
          const isRoofDrop = bestHit.localNormal.y > 0.7 && t.vel.y < -6.5 && Math.hypot(t.vel.x, t.vel.z) < 7.5;

          this.attachCarSplat(bestHit.vehicle, bestHit.localHit, bestHit.localNormal, intensity01, t.projectileType);
          this.spawnSplatBurst(bestHit.worldHit, bestHit.worldNormal, intensity01, t.projectileType);

          onVehicleHit?.({
            vehicle: bestHit.vehicle,
            vehicleIndex: bestHit.vehicleIndex,
            localHit: bestHit.localHit,
            localNormal: bestHit.localNormal,
            worldPos: bestHit.worldHit,
            worldNormal: bestHit.worldNormal,
            impactSpeed,
            momentum: spec.massKg * impactSpeed,
            launchSpeed: t.launchSpeed,
            force01: t.force01,
            intensity01,
            travelDist,
            isRoofDrop,
            batted: t.batted,
            sweetSpot: t.sweetSpot,
            projectileType: t.projectileType
          });

          this.group.remove(t.mesh);
          this.flying.splice(i, 1);
          hitHandled = true;
        }
      }

      // B. Check Camera XR 3D sphere targets (real cars tracked by AI in MR!)
      if (!hitHandled && sphereTargets.length > 0) {
        let bestS = null;
        for (const st of sphereTargets) {
          const hitT = intersectSegmentSphere(t.prevPos, t.pos, st.center, st.radius + 0.35 + spec.hitPadBonus);
          if (hitT !== null && (!bestS || hitT < bestS.t)) {
            bestS = { t: hitT, target: st };
          }
        }
        if (bestS) {
          const worldHit = t.prevPos.clone().lerp(t.pos, bestS.t);
          const worldNormal = worldHit.clone().sub(bestS.target.center).normalize();
          const impactSpeed = t.vel.length();
          const intensity01 = THREE.MathUtils.clamp((impactSpeed - 4) / 18, 0.3, 1);
          this.spawnSplatBurst(worldHit, worldNormal, intensity01, t.projectileType);
          onSphereHit?.({
            target: bestS.target,
            worldPos: worldHit,
            impactSpeed,
            launchSpeed: t.launchSpeed,
            force01: t.force01,
            intensity01,
            travelDist: t.launchPos.distanceTo(worldHit),
            batted: t.batted,
            sweetSpot: t.sweetSpot,
            projectileType: t.projectileType
          });
          this.group.remove(t.mesh);
          this.flying.splice(i, 1);
          hitHandled = true;
        }
      }

      // C. Check pedestrians on Puente Illia (skip KO; angry attackers can be hit point-blank!)
      if (!hitHandled && pedestrians.length > 0) {
        for (const p of pedestrians) {
          if (p.state === 'ko') continue;
          const isAngry = p.state && p.state !== 'walking';
          if (!isAngry && (t.age <= 0.14 || (t.isSelfToss && !t.batted))) continue;

          const pPos = p.mesh.group.position;
          const headCenter = _vA.set(pPos.x, pPos.y + 1.48, pPos.z);
          const headR = isAngry ? 0.32 + spec.hitPadBonus * 0.4 : 0.26;
          const headHitT = intersectSegmentSphere(t.prevPos, t.pos, headCenter, headR);

          const torsoCenter = _vB.set(pPos.x, pPos.y + 0.95, pPos.z);
          const torsoR = isAngry ? 0.48 + spec.hitPadBonus * 0.5 : 0.42;
          const torsoHitT = intersectSegmentSphere(t.prevPos, t.pos, torsoCenter, torsoR);

          let bestT = null;
          let hitCenter = torsoCenter;
          let headshot = false;
          if (headHitT !== null && (torsoHitT === null || headHitT <= torsoHitT)) {
            bestT = headHitT;
            hitCenter = headCenter;
            headshot = true;
          } else if (torsoHitT !== null) {
            bestT = torsoHitT;
            hitCenter = torsoCenter;
          }

          if (bestT !== null) {
            const worldHit = t.prevPos.clone().lerp(t.pos, bestT);
            const normal = worldHit.clone().sub(hitCenter).normalize();
            const impactSpeed = t.vel.length();
            const intensity01 = THREE.MathUtils.clamp((impactSpeed - 3.5) / 16, 0.3, 1);
            this.spawnSplatBurst(worldHit, normal, Math.max(0.5, intensity01), t.projectileType);
            onPedestrianHit?.({
              pedestrian: p,
              worldPos: worldHit,
              impactSpeed,
              intensity01,
              force01: t.force01,
              batted: t.batted,
              sweetSpot: t.sweetSpot,
              projectileType: t.projectileType,
              headshot
            });
            this.group.remove(t.mesh);
            this.flying.splice(i, 1);
            hitHandled = true;
            break;
          }
        }
      }

      // D. Check street / asphalt / ground collision
      if (!hitHandled && t.pos.y <= groundY + spec.radius) {
        const dy = t.pos.y - t.prevPos.y;
        const frac = Math.abs(dy) > 1e-5 ? THREE.MathUtils.clamp((groundY - t.prevPos.y) / dy, 0, 1) : 1;
        const hitPos = t.prevPos.clone().lerp(t.pos, frac);
        hitPos.y = groundY;

        const impactSpeed = t.vel.length();
        const intensity01 = THREE.MathUtils.clamp((impactSpeed - 3) / 18, 0.2, 1);
        this.addGroundSplat(hitPos, intensity01, t.projectileType);
        this.spawnSplatBurst(hitPos, new THREE.Vector3(0, 1, 0), intensity01 * 0.85, t.projectileType);
        onGroundHit?.({ worldPos: hitPos, impactSpeed, intensity01, projectileType: t.projectileType });

        this.group.remove(t.mesh);
        this.flying.splice(i, 1);
        hitHandled = true;
      }

      // E. Lifetime / out-of-bounds cleanup
      if (!hitHandled && (t.age > 6.5 || t.pos.y < groundY - 12 || t.pos.lengthSq() > 140 * 140)) {
        this.group.remove(t.mesh);
        this.flying.splice(i, 1);
      }
    }

    // 2. Update juicy pulp & seed droplets
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.group.remove(d.mesh);
        d.mesh.material.dispose();
        this.droplets.splice(i, 1);
        continue;
      }
      d.vel.y -= 13.5 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += 7 * dt;
      d.mesh.rotation.y += 5 * dt;
      d.mesh.material.opacity = Math.min(1, (d.life / d.maxLife) * 1.4);
    }

    // 3. Fade flight trail dots
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.group.remove(tr.mesh);
        tr.mesh.material.dispose();
        this.trails.splice(i, 1);
        continue;
      }
      const k = tr.life / tr.maxLife;
      tr.mesh.material.opacity = k * 0.5;
      tr.mesh.scale.setScalar(0.35 + k * 0.75);
    }

    // 4. Fade old ground splats smoothly
    for (let i = this.groundSplats.length - 1; i >= 0; i--) {
      const s = this.groundSplats[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.group.remove(s.mesh);
        s.mesh.material.dispose();
        this.groundSplats.splice(i, 1);
        continue;
      }
      if (s.life < 2.2) {
        s.mesh.material.opacity = Math.max(0, (s.life / 2.2) * 0.92);
      }
    }
  }
}
