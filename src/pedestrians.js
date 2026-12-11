import * as THREE from 'three';
import { getSharedToonGradientMap, makeToonMat } from './stylized-art.js';

const SKIN_TONES = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const JACKET_COLORS = [
  0x2563eb, 0x0f766e, 0xdc2626, 0xf59e0b, 0x7c3aed,
  0x334155, 0xec4899, 0x16a34a, 0xe2e8f0, 0x9a3412
];
const PANTS_COLORS = [0x1e293b, 0x334155, 0x1e3a5f, 0x3f3f46, 0x44403c];
const HAIR_COLORS = [0x1c1917, 0x451a03, 0x78350f, 0xd6b370, 0x9ca3af];

const CONFRONT_SHOUTS = [
  '¡EH, QUÉ HACÉS?!',
  '¡A MÍ ME TIRÁS?!',
  '¡PARÁ, LOCO!',
  '¡QUÉ TE PASA?!',
  '¡VENÍ ACÁ!',
  '¡AHORA VAS A VER!'
];
const PUNCH_SHOUTS = ['👊 ¡TOMÁ!', '👊 ¡COMÉ!', '💢 ¡RAJÁ!'];
const HURT_SHOUTS = ['😵 ¡UGH!', '💢 ¡PARÁ!', '🍅 ¡EY!'];

const PROJECTILE_PED_DAMAGE = {
  tomato: 38,
  egg: 28,
  balloon: 45,
  watermelon: 85,
  bat: 55
};

const SPLAT_COLOR_MAP = {
  tomato: 0xef4444,
  egg: 0xfacc15,
  balloon: 0x38bdf8,
  watermelon: 0x22c55e
};

const gradientMap = getSharedToonGradientMap();
const toonCache = new Map();
function getToonMat(hex) {
  if (!toonCache.has(hex)) {
    toonCache.set(hex, makeToonMat({ gradientMap, color: hex }));
  }
  return toonCache.get(hex);
}

const splatMatCache = new Map();
function getSplatMat(hex) {
  if (!splatMatCache.has(hex)) {
    splatMatCache.set(hex, new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide }));
  }
  return splatMatCache.get(hex);
}

const sharedGeos = {
  leg: new THREE.BoxGeometry(0.14, 0.74, 0.16),
  shoe: new THREE.BoxGeometry(0.15, 0.1, 0.24),
  torso: new THREE.BoxGeometry(0.42, 0.56, 0.24),
  pack: new THREE.BoxGeometry(0.28, 0.38, 0.14),
  head: new THREE.BoxGeometry(0.24, 0.25, 0.24),
  hair: new THREE.BoxGeometry(0.26, 0.1, 0.26),
  eye: new THREE.BoxGeometry(0.032, 0.032, 0.02),
  arm: new THREE.BoxGeometry(0.12, 0.54, 0.13),
  eyebrow: new THREE.BoxGeometry(0.08, 0.022, 0.025),
  splat: new THREE.CircleGeometry(0.13, 10),
  star: new THREE.OctahedronGeometry(0.055, 0)
};
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
const eyebrowMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
const starMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function lerpAngle(a, b, t) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}

function createPedestrianMesh() {
  const group = new THREE.Group();
  const fallRoot = new THREE.Group();
  group.add(fallRoot);

  const skinMat = getToonMat(pick(SKIN_TONES));
  const torsoMat = getToonMat(pick(JACKET_COLORS));
  const pantsMat = getToonMat(pick(PANTS_COLORS));
  const hairMat = getToonMat(pick(HAIR_COLORS));
  const shoeMat = getToonMat(0x111827);

  const scale = 0.92 + Math.random() * 0.16;

  // Legs (pivoted at hip y = 0.78)
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.1, 0.78, 0);
  const leftLeg = new THREE.Mesh(sharedGeos.leg, pantsMat);
  leftLeg.position.y = -0.37;
  const leftShoe = new THREE.Mesh(sharedGeos.shoe, shoeMat);
  leftShoe.position.set(0, -0.73, 0.04);
  leftLegPivot.add(leftLeg, leftShoe);

  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.1, 0.78, 0);
  const rightLeg = new THREE.Mesh(sharedGeos.leg, pantsMat);
  rightLeg.position.y = -0.37;
  const rightShoe = new THREE.Mesh(sharedGeos.shoe, shoeMat);
  rightShoe.position.set(0, -0.73, 0.04);
  rightLegPivot.add(rightLeg, rightShoe);

  // Body container (bobs subtly while walking / lunges on punch)
  const body = new THREE.Group();

  // Torso
  const torso = new THREE.Mesh(sharedGeos.torso, torsoMat);
  torso.position.y = 1.06;
  torso.castShadow = true;
  body.add(torso);

  // Optional backpack
  if (Math.random() < 0.38) {
    const pack = new THREE.Mesh(sharedGeos.pack, getToonMat(pick(PANTS_COLORS)));
    pack.position.set(0, 1.08, -0.18);
    body.add(pack);
  }

  // Head + hair/cap + comic eyes
  const head = new THREE.Mesh(sharedGeos.head, skinMat);
  head.position.y = 1.48;
  body.add(head);

  const hair = new THREE.Mesh(sharedGeos.hair, hairMat);
  hair.position.y = 1.59;
  body.add(hair);

  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(sharedGeos.eye, eyeMat);
    eye.position.set(s * 0.055, 1.49, 0.122);
    body.add(eye);
  }

  // Arms (pivoted at shoulder y = 1.3)
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.28, 1.3, 0);
  const leftArm = new THREE.Mesh(sharedGeos.arm, torsoMat);
  leftArm.position.y = -0.24;
  leftArmPivot.add(leftArm);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.28, 1.3, 0);
  const rightArm = new THREE.Mesh(sharedGeos.arm, torsoMat);
  rightArm.position.y = -0.24;
  rightArmPivot.add(rightArm);

  body.add(leftArmPivot, rightArmPivot);
  fallRoot.add(leftLegPivot, rightLegPivot, body);
  group.scale.setScalar(scale);

  return {
    group,
    fallRoot,
    body,
    head,
    leftLegPivot,
    rightLegPivot,
    leftArmPivot,
    rightArmPivot
  };
}

export class PedestrianSystem {
  constructor(parentGroup) {
    this.group = new THREE.Group();
    parentGroup.add(this.group);

    this.pedestrians = [];
    this.active = false;
    this.spawnTimer = 0.6;
    this.maxCount = 9;
    this.spanHalf = 19.5;
  }

  setActive(active) {
    this.active = active;
    this.group.visible = active;
    if (active && this.pedestrians.length === 0) {
      for (let i = 0; i < 5; i++) {
        this._spawn(true);
      }
    }
  }

  _disposePedestrian(p) {
    if (!p) return;
    if (p.mesh?.group) {
      this.group.remove(p.mesh.group);
    }
    if (p.bubble) {
      p.bubble.sprite?.material?.dispose?.();
      p.bubble.tex?.dispose?.();
      p.bubble = null;
    }
  }

  clear() {
    for (const p of this.pedestrians) {
      this._disposePedestrian(p);
    }
    this.pedestrians = [];
  }

  resetAll() {
    this.clear();
    this.spawnTimer = 0.6;
    if (this.active) {
      for (let i = 0; i < 5; i++) {
        this._spawn(true);
      }
    }
  }

  _spawn(randomX = false) {
    if (this.pedestrians.length >= this.maxCount) return;

    const dir = Math.random() < 0.5 ? 1 : -1;
    const baseZ = dir === 1
      ? THREE.MathUtils.randFloat(0.15, 1.05)
      : THREE.MathUtils.randFloat(-1.05, -0.15);

    const startX = randomX
      ? THREE.MathUtils.randFloat(-14, 14)
      : -dir * this.spanHalf;

    if (this.pedestrians.some((p) => Math.abs(p.x - startX) < 1.6 && Math.abs(p.z - baseZ) < 0.7)) {
      return;
    }

    const isJogger = Math.random() < 0.16;
    const speed = isJogger
      ? THREE.MathUtils.randFloat(2.5, 3.2)
      : THREE.MathUtils.randFloat(1.05, 1.65);

    const mesh = createPedestrianMesh();
    mesh.group.position.set(startX, 0, baseZ);
    mesh.group.rotation.y = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
    this.group.add(mesh.group);

    this.pedestrians.push({
      mesh,
      dir,
      x: startX,
      z: baseZ,
      baseZ,
      speed,
      isJogger,
      phase: Math.random() * Math.PI * 2,
      pauseX: !isJogger && Math.random() < 0.25 ? THREE.MathUtils.randFloat(-5.5, 5.5) : null,
      pauseTimer: 0,
      pausedOnce: false,
      state: 'walking', // 'walking' | 'approach' | 'confront' | 'windup' | 'punch' | 'recover' | 'ko'
      hp: 100,
      maxHp: 100,
      stateTimer: 0,
      confrontedOnce: false,
      punchDealt: false,
      punchArm: 1,
      aggroLostTimer: 0,
      staggerT: 0,
      koTimer: 0,
      batHitCooldown: 0,
      speechText: '',
      splatCount: 0,
      angryBrows: null,
      bubble: null,
      koStars: null
    });
  }

  _ensureAngryVisuals(p) {
    if (!p.angryBrows && p.mesh?.body) {
      const brows = [];
      for (const s of [-1, 1]) {
        const brow = new THREE.Mesh(sharedGeos.eyebrow, eyebrowMat);
        brow.position.set(s * 0.055, 1.545, 0.128);
        brow.rotation.z = -s * 0.35;
        p.mesh.body.add(brow);
        brows.push(brow);
      }
      p.angryBrows = brows;
    }

    if (!p.bubble && p.mesh?.group && typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 96;
      const ctx = canvas.getContext('2d');
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(0, 2.02, 0);
      sprite.scale.set(1.15, 0.43, 1);
      sprite.renderOrder = 18;
      p.mesh.group.add(sprite);
      p.bubble = { sprite, canvas, ctx, tex, lastSig: '' };
    }
  }

  _updateBubble(p) {
    if (!p.bubble || !p.bubble.ctx) return;
    const hpStep = Math.ceil(p.hp / 5);
    const sig = `${p.state}|${p.speechText}|${hpStep}`;
    if (sig === p.bubble.lastSig) return;
    p.bubble.lastSig = sig;

    const { canvas, ctx, tex } = p.bubble;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const isStrike = p.state === 'windup' || p.state === 'punch';
    const isKO = p.state === 'ko';
    const borderColor = isStrike ? '#ff2b4a' : isKO ? '#38bdf8' : '#fb923c';

    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.beginPath();
    ctx.roundRect(6, 6, 244, 84, 18);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    ctx.fillStyle = isStrike ? '#fde047' : isKO ? '#7dd3fc' : '#ffffff';
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.speechText || '¡EY!', 128, isKO ? 48 : 38, 224);

    if (!isKO) {
      const barX = 28;
      const barY = 64;
      const barW = 200;
      const barH = 12;
      const ratio = THREE.MathUtils.clamp(p.hp / Math.max(1, p.maxHp), 0, 1);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, barH, 6);
      ctx.fill();

      ctx.fillStyle = ratio > 0.55 ? '#4ade80' : ratio > 0.28 ? '#facc15' : '#ef4444';
      if (ratio > 0) {
        ctx.beginPath();
        ctx.roundRect(barX, barY, Math.max(8, barW * ratio), barH, 6);
        ctx.fill();
      }
    }

    tex.needsUpdate = true;
  }

  _ensureKoStars(p) {
    if (p.koStars || !p.mesh?.group) return;
    const stars = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const star = new THREE.Mesh(sharedGeos.star, starMat);
      star.position.set(Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24);
      stars.add(star);
    }
    stars.position.set(0, 0.55, -1.45);
    p.mesh.group.add(stars);
    p.koStars = stars;
  }

  reactHit(pedestrian, opts = {}) {
    if (!pedestrian || pedestrian.state === 'ko') {
      return { outcome: 'ignored' };
    }

    const {
      worldPos = null,
      projectileType = 'tomato',
      intensity01 = 0.6,
      batted = false,
      sweetSpot = false,
      headshot = false,
      source = 'projectile'
    } = opts;

    const base = PROJECTILE_PED_DAMAGE[source === 'bat' ? 'bat' : projectileType] ?? 38;
    const mult =
      (0.85 + THREE.MathUtils.clamp(intensity01, 0, 1) * 0.35) *
      (headshot ? 1.35 : 1) *
      (batted ? 1.6 : 1) *
      (sweetSpot ? 1.25 : 1);
    const dmg = Math.round(base * mult);

    if (source !== 'bat' && pedestrian.splatCount < 2 && pedestrian.mesh?.body) {
      const splat = new THREE.Mesh(
        sharedGeos.splat,
        getSplatMat(SPLAT_COLOR_MAP[projectileType] || 0xef4444)
      );
      if (headshot) {
        splat.position.set((Math.random() - 0.5) * 0.08, 1.48, 0.13);
      } else {
        splat.position.set((Math.random() - 0.5) * 0.14, 1.05 + (Math.random() - 0.5) * 0.12, 0.13);
      }
      pedestrian.mesh.body.add(splat);
      pedestrian.splatCount += 1;
    }

    pedestrian.pauseTimer = 0;
    pedestrian.pausedOnce = true;
    pedestrian.aggroLostTimer = 0;

    // Horizontal knockback away from impact source
    if (worldPos) {
      let kx = pedestrian.x - worldPos.x;
      let kz = pedestrian.z - worldPos.z;
      const kLen = Math.hypot(kx, kz);
      if (kLen > 0.02) {
        kx /= kLen;
        kz /= kLen;
      } else {
        kx = -Math.sign(pedestrian.dir || 1);
        kz = 0;
      }
      const kbDist =
        source === 'bat' || projectileType === 'watermelon' || projectileType === 'balloon'
          ? 0.65
          : 0.38;
      pedestrian.x = THREE.MathUtils.clamp(pedestrian.x + kx * kbDist, -16.8, 16.8);
      pedestrian.z = THREE.MathUtils.clamp(pedestrian.z + kz * kbDist, -1.32, 1.32);
    }

    const wasWalking = pedestrian.state === 'walking';
    if (wasWalking) {
      pedestrian.hp = Math.max(35, pedestrian.hp - dmg);
      pedestrian.state = 'approach';
      pedestrian.stateTimer = 0;
      pedestrian.staggerT = 0.34;
      pedestrian.punchDealt = false;
      pedestrian.speechText = pick(CONFRONT_SHOUTS);
      this._ensureAngryVisuals(pedestrian);
      if (pedestrian.bubble) pedestrian.bubble.sprite.visible = true;
      if (pedestrian.angryBrows) {
        for (const b of pedestrian.angryBrows) b.visible = true;
      }
      this._updateBubble(pedestrian);
      return {
        outcome: 'provoked',
        damage: dmg,
        hp: pedestrian.hp,
        maxHp: pedestrian.maxHp,
        headshot,
        shout: pedestrian.speechText
      };
    }

    pedestrian.hp = Math.max(0, pedestrian.hp - dmg);
    if (pedestrian.hp <= 0) {
      pedestrian.state = 'ko';
      pedestrian.koTimer = 4.5;
      pedestrian.staggerT = 0;
      pedestrian.punchDealt = false;
      pedestrian.speechText = '💫 ¡NOQUEADO!';
      if (pedestrian.mesh?.body) {
        pedestrian.mesh.body.position.z = 0;
        pedestrian.mesh.body.rotation.y = 0;
        pedestrian.mesh.body.rotation.x = 0;
      }
      this._ensureAngryVisuals(pedestrian);
      this._ensureKoStars(pedestrian);
      this._updateBubble(pedestrian);
      return {
        outcome: 'ko',
        damage: dmg,
        hp: 0,
        maxHp: pedestrian.maxHp,
        headshot
      };
    }

    // Interrupt windup/punch on non-lethal defensive hit
    pedestrian.state = pedestrian.state === 'windup' || pedestrian.state === 'punch' ? 'recover' : 'approach';
    pedestrian.stateTimer = pedestrian.state === 'recover' ? 0.55 : 0;
    pedestrian.staggerT = 0.42;
    pedestrian.punchDealt = false;
    pedestrian.speechText = pick(HURT_SHOUTS);
    this._ensureAngryVisuals(pedestrian);
    this._updateBubble(pedestrian);

    return {
      outcome: 'hit',
      damage: dmg,
      hp: pedestrian.hp,
      maxHp: pedestrian.maxHp,
      headshot
    };
  }

  getThreatSummary(playerPos) {
    let angryCount = 0;
    let maxThreat01 = 0;
    for (const p of this.pedestrians) {
      if (p.state === 'walking' || p.state === 'ko') continue;
      angryCount += 1;
      const dist = playerPos ? Math.hypot(playerPos.x - p.x, playerPos.z - p.z) : 4;
      let t = 1 - THREE.MathUtils.clamp((dist - 1.2) / 10, 0, 1);
      if (p.state === 'confront' || p.state === 'windup' || p.state === 'punch') {
        t = Math.max(t, 0.75);
      }
      if (t > maxThreat01) maxThreat01 = t;
    }
    return { angryCount, maxThreat01 };
  }

  update(dt, playerPos, { canAttack = true, onWindup = null, onPunch = null, onWhiff = null } = {}) {
    if (!this.active) return;

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this._spawn(false);
      this.spawnTimer = THREE.MathUtils.randFloat(1.6, 3.4);
    }

    const nowMs = performance.now();

    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];
      p.batHitCooldown = Math.max(0, p.batHitCooldown - dt);

      const archY = Math.max(0, 0.22 * (1 - (p.x / 16) * (p.x / 16))) - 0.22;

      // 1. Knocked-out state
      if (p.state === 'ko') {
        p.koTimer -= dt;
        p.mesh.group.position.set(p.x, archY, p.z);
        p.mesh.fallRoot.rotation.x = THREE.MathUtils.lerp(
          p.mesh.fallRoot.rotation.x,
          -Math.PI * 0.5,
          Math.min(1, dt * 10)
        );
        p.mesh.fallRoot.position.y = THREE.MathUtils.lerp(
          p.mesh.fallRoot.position.y,
          0.14,
          Math.min(1, dt * 10)
        );
        p.mesh.leftLegPivot.rotation.x = THREE.MathUtils.lerp(p.mesh.leftLegPivot.rotation.x, 0, Math.min(1, dt * 10));
        p.mesh.rightLegPivot.rotation.x = THREE.MathUtils.lerp(p.mesh.rightLegPivot.rotation.x, 0, Math.min(1, dt * 10));
        p.mesh.leftArmPivot.rotation.x = THREE.MathUtils.lerp(p.mesh.leftArmPivot.rotation.x, 0.2, Math.min(1, dt * 10));
        p.mesh.rightArmPivot.rotation.x = THREE.MathUtils.lerp(p.mesh.rightArmPivot.rotation.x, 0.2, Math.min(1, dt * 10));
        p.mesh.leftArmPivot.rotation.z = THREE.MathUtils.lerp(p.mesh.leftArmPivot.rotation.z, -0.7, Math.min(1, dt * 10));
        p.mesh.rightArmPivot.rotation.z = THREE.MathUtils.lerp(p.mesh.rightArmPivot.rotation.z, 0.7, Math.min(1, dt * 10));

        if (p.koStars) {
          p.koStars.position.set(0, 0.55, -1.45);
          p.koStars.rotation.y += dt * 4.5;
        }
        if (p.bubble) {
          p.bubble.sprite.position.set(0, 1.05, -0.8);
        }
        if (p.koTimer < 0.6 && p.koTimer > 0) {
          p.mesh.group.scale.setScalar(Math.max(0.05, (p.koTimer / 0.6) * 0.95));
        }
        if (p.koTimer <= 0) {
          this._disposePedestrian(p);
          this.pedestrians.splice(i, 1);
        }
        continue;
      }

      // 2. Neutral walking / scenic pause
      if (p.state === 'walking') {
        p.mesh.fallRoot.rotation.x = THREE.MathUtils.lerp(p.mesh.fallRoot.rotation.x, 0, Math.min(1, dt * 8));
        p.mesh.fallRoot.position.y = THREE.MathUtils.lerp(p.mesh.fallRoot.position.y, 0, Math.min(1, dt * 8));
        p.mesh.body.rotation.y = THREE.MathUtils.lerp(p.mesh.body.rotation.y, 0, Math.min(1, dt * 8));
        p.mesh.body.position.z = 0;
        p.mesh.leftArmPivot.rotation.z = 0;
        p.mesh.rightArmPivot.rotation.z = 0;

        if (p.pauseX !== null && !p.pausedOnce && Math.abs(p.x - p.pauseX) < 0.35) {
          p.pausedOnce = true;
          p.pauseTimer = THREE.MathUtils.randFloat(2.2, 4.5);
        }

        if (p.pauseTimer > 0) {
          p.pauseTimer -= dt;
          const targetYaw = p.z >= 0 ? 0 : Math.PI;
          p.mesh.group.rotation.y = lerpAngle(p.mesh.group.rotation.y, targetYaw, Math.min(1, dt * 4));
          p.mesh.leftLegPivot.rotation.x *= 0.85;
          p.mesh.rightLegPivot.rotation.x *= 0.85;
          p.mesh.leftArmPivot.rotation.x *= 0.85;
          p.mesh.rightArmPivot.rotation.x *= 0.85;
          p.mesh.body.position.y = THREE.MathUtils.lerp(p.mesh.body.position.y, 0, 0.2);
          continue;
        }

        if (p.staggerT > 0) p.staggerT = Math.max(0, p.staggerT - dt);
        const speedMult = p.staggerT > 0 ? 0.35 : 1.0;
        p.x += p.dir * p.speed * speedMult * dt;

        let targetZ = p.baseZ;
        if (playerPos) {
          const dx = p.x - playerPos.x;
          const dz = p.z - playerPos.z;
          if (Math.abs(dx) < 2.2 && Math.abs(dz) < 1.1) {
            const pushSign = playerPos.z >= 0 ? -1 : 1;
            targetZ = THREE.MathUtils.clamp(playerPos.z + pushSign * 1.15, -1.25, 1.25);
          }
        }
        p.z = THREE.MathUtils.lerp(p.z, targetZ, Math.min(1, dt * 3.5));

        const nextArchY = Math.max(0, 0.22 * (1 - (p.x / 16) * (p.x / 16))) - 0.22;
        p.mesh.group.position.set(p.x, nextArchY, p.z);

        const walkYaw = p.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
        p.mesh.group.rotation.y = lerpAngle(p.mesh.group.rotation.y, walkYaw, Math.min(1, dt * 6));

        const freq = p.isJogger ? 10.5 : 6.2;
        const amp = p.isJogger ? 0.72 : 0.45;
        p.phase += dt * freq;
        const swing = Math.sin(p.phase) * amp;

        p.mesh.leftLegPivot.rotation.x = swing;
        p.mesh.rightLegPivot.rotation.x = -swing;
        p.mesh.leftArmPivot.rotation.x = -swing * 0.85;
        p.mesh.rightArmPivot.rotation.x = swing * 0.85;
        p.mesh.body.rotation.x = p.staggerT > 0 ? -0.35 * (p.staggerT / 0.45) : 0;
        p.mesh.body.position.y = Math.abs(Math.sin(p.phase)) * (p.isJogger ? 0.06 : 0.025);

        if (Math.abs(p.x) > this.spanHalf + 1.5) {
          this._disposePedestrian(p);
          this.pedestrians.splice(i, 1);
        }
        continue;
      }

      // 3. Angry combat states: 'approach' | 'confront' | 'windup' | 'punch' | 'recover'
      const targetX = playerPos ? playerPos.x : 0;
      const targetZ = playerPos ? playerPos.z : 0;
      const dx = targetX - p.x;
      const dz = targetZ - p.z;
      const dist = Math.hypot(dx, dz);
      const faceYaw = dist > 0.001 ? Math.atan2(dx, dz) : p.mesh.group.rotation.y;

      p.mesh.group.rotation.y = lerpAngle(p.mesh.group.rotation.y, faceYaw, Math.min(1, dt * 9));
      p.mesh.leftArmPivot.rotation.z = 0;
      p.mesh.rightArmPivot.rotation.z = 0;

      if (p.bubble) {
        p.bubble.sprite.position.set(0, 2.02, 0);
      }

      // Stagger recoil pauses attacks briefly
      if (p.staggerT > 0) {
        p.staggerT = Math.max(0, p.staggerT - dt);
        p.mesh.group.position.set(p.x, archY, p.z);
        p.mesh.body.rotation.x = -0.35 * (p.staggerT / 0.42);
        p.mesh.body.rotation.y = THREE.MathUtils.lerp(p.mesh.body.rotation.y, 0, Math.min(1, dt * 10));
        p.mesh.body.position.z = THREE.MathUtils.lerp(p.mesh.body.position.z, 0, Math.min(1, dt * 10));
        p.mesh.leftArmPivot.rotation.x = -0.85;
        p.mesh.rightArmPivot.rotation.x = -0.85;
        p.mesh.leftLegPivot.rotation.x *= 0.85;
        p.mesh.rightLegPivot.rotation.x *= 0.85;
        continue;
      }

      if (!canAttack) {
        p.mesh.group.position.set(p.x, archY, p.z);
        p.mesh.body.rotation.x = 0.08;
        p.mesh.body.rotation.y = 0;
        p.mesh.body.position.z = 0;
        p.mesh.leftLegPivot.rotation.x *= 0.85;
        p.mesh.rightLegPivot.rotation.x *= 0.85;
        p.mesh.leftArmPivot.rotation.x = -1.1;
        p.mesh.rightArmPivot.rotation.x = -1.1;
        continue;
      }

      if (p.state === 'approach') {
        if (dist > 14.5) {
          p.aggroLostTimer += dt;
          if (p.aggroLostTimer > 8.0) {
            p.state = 'walking';
            p.aggroLostTimer = 0;
            p.dir = p.x >= 0 ? -1 : 1;
            if (p.bubble) p.bubble.sprite.visible = false;
            if (p.angryBrows) {
              for (const b of p.angryBrows) b.visible = false;
            }
            continue;
          }
        } else {
          p.aggroLostTimer = 0;
        }

        if (dist > 1.08) {
          const inv = 1 / Math.max(0.001, dist);
          let vx = dx * inv * 2.65;
          let vz = dz * inv * 2.65;

          // Soft separation from other angry pedestrians
          for (let j = 0; j < this.pedestrians.length; j++) {
            if (j === i) continue;
            const o = this.pedestrians[j];
            if (o.state === 'walking' || o.state === 'ko') continue;
            const sdx = p.x - o.x;
            const sdz = p.z - o.z;
            const sDist = Math.hypot(sdx, sdz);
            if (sDist > 0.001 && sDist < 0.65) {
              const push = (0.65 - sDist) * 2.2;
              vx += (sdx / sDist) * push;
              vz += (sdz / sDist) * push;
            }
          }

          p.x = THREE.MathUtils.clamp(p.x + vx * dt, -16.5, 16.5);
          p.z = THREE.MathUtils.clamp(p.z + vz * dt, -1.32, 1.32);
        }

        const nextArchY = Math.max(0, 0.22 * (1 - (p.x / 16) * (p.x / 16))) - 0.22;
        p.mesh.group.position.set(p.x, nextArchY, p.z);

        p.phase += dt * 11.5;
        const swing = Math.sin(p.phase) * 0.75;
        p.mesh.leftLegPivot.rotation.x = swing;
        p.mesh.rightLegPivot.rotation.x = -swing;
        p.mesh.leftArmPivot.rotation.x = -swing * 0.9 - 0.35;
        p.mesh.rightArmPivot.rotation.x = swing * 0.9 - 0.35;
        p.mesh.body.rotation.x = 0.14;
        p.mesh.body.rotation.y = 0;
        p.mesh.body.position.y = Math.abs(Math.sin(p.phase)) * 0.05;
        p.mesh.body.position.z = 0;

        if (dist <= 1.35 && canAttack) {
          if (!p.confrontedOnce) {
            p.state = 'confront';
            p.confrontedOnce = true;
            p.stateTimer = 0.65;
            p.speechText = pick(CONFRONT_SHOUTS);
            this._updateBubble(p);
          } else {
            p.state = 'windup';
            p.stateTimer = 0.42;
            p.punchDealt = false;
            p.speechText = pick(PUNCH_SHOUTS);
            this._updateBubble(p);
            onWindup?.({ pedestrian: p });
          }
        }
      } else if (p.state === 'confront') {
        p.stateTimer -= dt;
        p.mesh.group.position.set(p.x, archY, p.z);
        p.mesh.leftLegPivot.rotation.x *= 0.85;
        p.mesh.rightLegPivot.rotation.x *= 0.85;
        p.mesh.body.rotation.x = 0.16;
        p.mesh.body.rotation.y = 0;
        p.mesh.body.position.y = 0;
        p.mesh.body.position.z = 0;
        p.mesh.rightArmPivot.rotation.x = -1.65 + Math.sin(nowMs * 0.025) * 0.45;
        p.mesh.leftArmPivot.rotation.x = -0.45;

        if (p.stateTimer <= 0) {
          p.state = 'windup';
          p.stateTimer = 0.42;
          p.punchDealt = false;
          p.speechText = pick(PUNCH_SHOUTS);
          this._updateBubble(p);
          onWindup?.({ pedestrian: p });
        }
      } else if (p.state === 'windup') {
        p.stateTimer -= dt;
        p.mesh.group.position.set(p.x, archY, p.z);
        p.mesh.leftLegPivot.rotation.x *= 0.85;
        p.mesh.rightLegPivot.rotation.x *= 0.85;
        p.mesh.body.rotation.x = 0.08;
        p.mesh.body.rotation.y = -p.punchArm * 0.48;
        p.mesh.body.position.y = 0;
        p.mesh.body.position.z = 0;

        if (p.punchArm > 0) {
          p.mesh.rightArmPivot.rotation.x = 0.95;
          p.mesh.leftArmPivot.rotation.x = -1.15;
        } else {
          p.mesh.leftArmPivot.rotation.x = 0.95;
          p.mesh.rightArmPivot.rotation.x = -1.15;
        }

        if (p.stateTimer <= 0) {
          p.state = 'punch';
          p.stateTimer = 0.22;
          p.punchDealt = false;
        }
      } else if (p.state === 'punch') {
        p.stateTimer -= dt;
        const progress = 1 - Math.max(0, p.stateTimer) / 0.22;
        p.mesh.group.position.set(p.x, archY, p.z);
        p.mesh.body.rotation.x = 0.18;
        p.mesh.body.rotation.y = p.punchArm * 0.55;
        p.mesh.body.position.y = 0;
        p.mesh.body.position.z = Math.sin(progress * Math.PI) * 0.18;

        const armRot = THREE.MathUtils.lerp(0.95, -1.75, Math.min(1, progress * 1.8));
        if (p.punchArm > 0) {
          p.mesh.rightArmPivot.rotation.x = armRot;
          p.mesh.leftArmPivot.rotation.x = -1.1;
        } else {
          p.mesh.leftArmPivot.rotation.x = armRot;
          p.mesh.rightArmPivot.rotation.x = -1.1;
        }

        if (progress >= 0.35 && !p.punchDealt) {
          p.punchDealt = true;
          const punchPos = new THREE.Vector3(p.x, archY + 1.35, p.z);
          if (dist <= 1.68 && canAttack) {
            onPunch?.({ pedestrian: p, worldPos: punchPos, damage: 1 });
          } else {
            onWhiff?.({ pedestrian: p, worldPos: punchPos });
          }
        }

        if (p.stateTimer <= 0) {
          p.mesh.body.position.z = 0;
          p.mesh.body.rotation.y = 0;
          p.punchArm *= -1;
          p.state = 'recover';
          p.stateTimer = 1.05;
        }
      } else if (p.state === 'recover') {
        p.stateTimer -= dt;
        p.mesh.group.position.set(p.x, archY, p.z);
        p.mesh.leftLegPivot.rotation.x *= 0.85;
        p.mesh.rightLegPivot.rotation.x *= 0.85;
        p.mesh.body.rotation.x = 0.08;
        p.mesh.body.rotation.y = 0;
        p.mesh.body.position.z = 0;
        p.mesh.body.position.y = Math.abs(Math.sin(nowMs * 0.008)) * 0.03;
        p.mesh.leftArmPivot.rotation.x = -1.15;
        p.mesh.rightArmPivot.rotation.x = -1.25;

        if (dist > 1.55 && p.stateTimer < 0.7) {
          p.state = 'approach';
        } else if (p.stateTimer <= 0) {
          if (dist <= 1.5 && canAttack) {
            p.state = 'windup';
            p.stateTimer = 0.42;
            p.punchDealt = false;
            p.speechText = pick(PUNCH_SHOUTS);
            this._updateBubble(p);
            onWindup?.({ pedestrian: p });
          } else {
            p.state = 'approach';
          }
        }
      }
    }
  }
}
