import * as THREE from 'three';
import { getSharedToonGradientMap, makeToonMat } from './stylized-art.js';

const SKIN_TONES = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
const JACKET_COLORS = [
  0x2563eb, 0x0f766e, 0xdc2626, 0xf59e0b, 0x7c3aed,
  0x334155, 0xec4899, 0x16a34a, 0xe2e8f0, 0x9a3412
];
const PANTS_COLORS = [0x1e293b, 0x334155, 0x1e3a5f, 0x3f3f46, 0x44403c];
const HAIR_COLORS = [0x1c1917, 0x451a03, 0x78350f, 0xd6b370, 0x9ca3af];

const gradientMap = getSharedToonGradientMap();
const toonCache = new Map();
function getToonMat(hex) {
  if (!toonCache.has(hex)) {
    toonCache.set(hex, makeToonMat({ gradientMap, color: hex }));
  }
  return toonCache.get(hex);
}

const sharedGeos = {
  leg: new THREE.BoxGeometry(0.14, 0.74, 0.16),
  shoe: new THREE.BoxGeometry(0.15, 0.1, 0.24),
  torso: new THREE.BoxGeometry(0.42, 0.56, 0.24),
  pack: new THREE.BoxGeometry(0.28, 0.38, 0.14),
  head: new THREE.BoxGeometry(0.24, 0.25, 0.24),
  hair: new THREE.BoxGeometry(0.26, 0.1, 0.26),
  eye: new THREE.BoxGeometry(0.032, 0.032, 0.02),
  arm: new THREE.BoxGeometry(0.12, 0.54, 0.13)
};
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111827 });

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function createPedestrianMesh() {
  const group = new THREE.Group();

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

  // Body container (bobs subtly while walking)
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
  group.add(leftLegPivot, rightLegPivot, body);
  group.scale.setScalar(scale);

  return {
    group,
    body,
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
      // Pre-populate a few pedestrians already crossing the bridge
      for (let i = 0; i < 5; i++) {
        this._spawn(true);
      }
    }
  }

  clear() {
    for (const p of this.pedestrians) {
      this.group.remove(p.mesh.group);
    }
    this.pedestrians = [];
  }

  _spawn(randomX = false) {
    if (this.pedestrians.length >= this.maxCount) return;

    const dir = Math.random() < 0.5 ? 1 : -1;
    // Slight lane preference: right-hand walking, leaving center/rails natural
    const baseZ = dir === 1
      ? THREE.MathUtils.randFloat(0.15, 1.05)
      : THREE.MathUtils.randFloat(-1.05, -0.15);

    const startX = randomX
      ? THREE.MathUtils.randFloat(-14, 14)
      : -dir * this.spanHalf;

    // Avoid spawning right on top of another pedestrian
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
      // Optional brief stop to admire the view
      pauseX: !isJogger && Math.random() < 0.25 ? THREE.MathUtils.randFloat(-5.5, 5.5) : null,
      pauseTimer: 0,
      pausedOnce: false,
      staggerT: 0,
      panicT: 0,
      splatMesh: null
    });
  }

  reactHit(pedestrian, worldPos = null, projectileType = 'tomato') {
    if (!pedestrian) return;
    pedestrian.pauseTimer = 0;
    pedestrian.pausedOnce = true;
    pedestrian.staggerT = 0.45;
    pedestrian.panicT = 3.8;
    if (!pedestrian.splatMesh && pedestrian.mesh?.body) {
      const colorMap = {
        tomato: 0xef4444,
        egg: 0xfacc15,
        balloon: 0x38bdf8,
        watermelon: 0x22c55e
      };
      const splat = new THREE.Mesh(
        new THREE.CircleGeometry(0.14, 10),
        new THREE.MeshBasicMaterial({ color: colorMap[projectileType] || 0xef4444, side: THREE.DoubleSide })
      );
      splat.position.set(0, 1.05, 0.14);
      pedestrian.mesh.body.add(splat);
      pedestrian.splatMesh = splat;
    }
    if (worldPos && pedestrian.mesh?.group) {
      const away = pedestrian.mesh.group.position.x - worldPos.x;
      if (Math.abs(away) > 0.05) pedestrian.dir = away >= 0 ? 1 : -1;
    }
  }

  update(dt, playerPos) {
    if (!this.active) return;

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this._spawn(false);
      this.spawnTimer = THREE.MathUtils.randFloat(1.6, 3.4);
    }

    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];

      // Check optional scenic pause near the railing
      if (p.pauseX !== null && !p.pausedOnce && Math.abs(p.x - p.pauseX) < 0.35) {
        p.pausedOnce = true;
        p.pauseTimer = THREE.MathUtils.randFloat(2.2, 4.5);
      }

      if (p.pauseTimer > 0) {
        p.pauseTimer -= dt;
        // Turn gently toward the nearer railing (North or South view)
        const targetYaw = p.z >= 0 ? 0 : Math.PI;
        p.mesh.group.rotation.y = THREE.MathUtils.lerp(p.mesh.group.rotation.y, targetYaw, Math.min(1, dt * 4));
        // Relax limbs
        p.mesh.leftLegPivot.rotation.x *= 0.85;
        p.mesh.rightLegPivot.rotation.x *= 0.85;
        p.mesh.leftArmPivot.rotation.x *= 0.85;
        p.mesh.rightArmPivot.rotation.x *= 0.85;
        p.mesh.body.position.y = THREE.MathUtils.lerp(p.mesh.body.position.y, 0, 0.2);
        continue;
      }

      // Advance along the bridge (with panic sprint if recently hit)
      if (p.staggerT > 0) p.staggerT = Math.max(0, p.staggerT - dt);
      if (p.panicT > 0) p.panicT = Math.max(0, p.panicT - dt);
      const speedMult = p.staggerT > 0 ? 0.35 : p.panicT > 0 ? 1.95 : 1.0;
      p.x += p.dir * p.speed * speedMult * dt;

      // Gently sidestep the player so pedestrians don't walk through the camera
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

      // Gentle arch elevation matching the bridge deck curve
      const archY = Math.max(0, 0.22 * (1 - (p.x / 16) * (p.x / 16))) - 0.22;
      p.mesh.group.position.set(p.x, archY, p.z);

      const walkYaw = p.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      p.mesh.group.rotation.y = THREE.MathUtils.lerp(p.mesh.group.rotation.y, walkYaw, Math.min(1, dt * 6));

      // Walking / jogging / panic limb cycle
      const freq = p.panicT > 0 ? 13.5 : p.isJogger ? 10.5 : 6.2;
      const amp = p.panicT > 0 ? 0.85 : p.isJogger ? 0.72 : 0.45;
      p.phase += dt * freq;
      const swing = Math.sin(p.phase) * amp;

      p.mesh.leftLegPivot.rotation.x = swing;
      p.mesh.rightLegPivot.rotation.x = -swing;
      if (p.panicT > 0) {
        // Panic arm waving overhead!
        p.mesh.leftArmPivot.rotation.x = -2.4 + Math.sin(p.phase * 1.6) * 0.65;
        p.mesh.rightArmPivot.rotation.x = -2.4 - Math.sin(p.phase * 1.6) * 0.65;
      } else {
        p.mesh.leftArmPivot.rotation.x = -swing * 0.85;
        p.mesh.rightArmPivot.rotation.x = swing * 0.85;
      }
      p.mesh.body.rotation.x = p.staggerT > 0 ? -0.35 * (p.staggerT / 0.45) : 0;
      p.mesh.body.position.y = Math.abs(Math.sin(p.phase)) * (p.isJogger || p.panicT > 0 ? 0.06 : 0.025);

      // Remove when past the bridge ends
      if (Math.abs(p.x) > this.spanHalf + 1.5) {
        this.group.remove(p.mesh.group);
        this.pedestrians.splice(i, 1);
      }
    }
  }
}
