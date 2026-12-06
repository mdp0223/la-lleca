import * as THREE from 'three';
import { getSharedToonGradientMap, makeToonMat } from './stylized-art.js';

const GRAVITY = 9.81;
const AIR_DRAG = 0.022;
const MAX_PIGEONS = 7;
const MAX_FEATHERS = 150;

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vE = new THREE.Vector3();
const _qInv = new THREE.Quaternion();

let sharedBaseballAssets = null;

function getSharedAssets() {
  if (sharedBaseballAssets) return sharedBaseballAssets;

  // Lathe profile for a realistic tapered ash-wood baseball bat (y from -0.05 knob to +0.80 crown)
  const pts = [
    new THREE.Vector2(0.0, -0.055),
    new THREE.Vector2(0.024, -0.048),
    new THREE.Vector2(0.024, -0.032),
    new THREE.Vector2(0.015, -0.02),
    new THREE.Vector2(0.014, 0.22),
    new THREE.Vector2(0.02, 0.38),
    new THREE.Vector2(0.033, 0.56),
    new THREE.Vector2(0.037, 0.72),
    new THREE.Vector2(0.034, 0.785),
    new THREE.Vector2(0.022, 0.805),
    new THREE.Vector2(0.0, 0.81)
  ];
  const gradientMap = getSharedToonGradientMap();
  const batWoodGeo = new THREE.LatheGeometry(pts, 16);
  const batWoodMat = makeToonMat({
    gradientMap,
    color: 0xdca96e
  });

  const batGripGeo = new THREE.CylinderGeometry(0.0165, 0.016, 0.24, 12);
  const batGripMat = makeToonMat({ gradientMap, color: 0x1e293b });

  const sweetBandGeo = new THREE.CylinderGeometry(0.0375, 0.0355, 0.14, 16, 1, true);
  const sweetBandMat = makeToonMat({
    gradientMap,
    color: 0xdc2626
  });

  const stripeGeo = new THREE.CylinderGeometry(0.0378, 0.0378, 0.016, 16, 1, true);
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

  // Pigeon shared geometries & materials
  const bodyGeo = new THREE.SphereGeometry(0.11, 12, 10);
  bodyGeo.scale(0.85, 0.88, 1.48);

  const headGeo = new THREE.SphereGeometry(0.062, 10, 8);
  const neckGeo = new THREE.CylinderGeometry(0.056, 0.072, 0.075, 10);
  const beakGeo = new THREE.ConeGeometry(0.02, 0.062, 6);
  beakGeo.rotateX(Math.PI / 2);

  const wingGeo = new THREE.BoxGeometry(0.24, 0.02, 0.15);
  wingGeo.translate(0.11, 0, 0);
  const wingStripeGeo = new THREE.BoxGeometry(0.19, 0.024, 0.045);
  wingStripeGeo.translate(0.11, 0, -0.02);

  const tailGeo = new THREE.BoxGeometry(0.1, 0.018, 0.14);
  const legGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.09, 5);
  const eyeGeo = new THREE.SphereGeometry(0.013, 6, 5);
  const starGeo = new THREE.OctahedronGeometry(0.024, 0);

  const featherGeo = new THREE.PlaneGeometry(0.09, 0.036);

  const bodyMat = makeToonMat({ gradientMap, color: 0x8a95a5 });
  const darkSlateMat = makeToonMat({ gradientMap, color: 0x384454 });
  const neckGreenMat = makeToonMat({ gradientMap, color: 0x10b981 });
  const neckPurpleMat = makeToonMat({ gradientMap, color: 0x8b5cf6 });
  const beakMat = makeToonMat({ gradientMap, color: 0xf59e0b });
  const legMat = makeToonMat({ gradientMap, color: 0xea580c });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const starMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });

  sharedBaseballAssets = {
    batWoodGeo,
    batWoodMat,
    batGripGeo,
    batGripMat,
    sweetBandGeo,
    sweetBandMat,
    stripeGeo,
    stripeMat,
    bodyGeo,
    headGeo,
    neckGeo,
    beakGeo,
    wingGeo,
    wingStripeGeo,
    tailGeo,
    legGeo,
    eyeGeo,
    starGeo,
    featherGeo,
    bodyMat,
    darkSlateMat,
    neckGreenMat,
    neckPurpleMat,
    beakMat,
    legMat,
    eyeMat,
    pupilMat,
    starMat
  };
  return sharedBaseballAssets;
}

/**
 * Creates a detailed 3D baseball bat group.
 * - alignGrip=true (Quest 3 WebXR gripSpace): aligns shaft along -Z (W3C gripSpace rod/handle axis)
 *   so the handle rests naturally collinear with the Touch Plus controller grip instead of 90° off.
 * - alignGrip=false (PC / Mobile 1st-person camera rig): keeps upright baseball stance orientation.
 */
export function createBaseballBatMesh({ alignGrip = true } = {}) {
  const a = getSharedAssets();
  const root = new THREE.Group();

  const shaft = new THREE.Group();
  if (alignGrip) {
    // WebXR gripSpace: -Z points out the thumb/top of the fist along the controller handle.
    // LatheGeometry is built along +Y (y = -0.055 knob -> +0.81 crown), so -PI/2 aligns +Y -> -Z.
    shaft.rotation.x = -Math.PI / 2;
    shaft.position.set(0, 0, 0.11);
  } else {
    shaft.rotation.x = -0.35;
  }
  root.add(shaft);

  const wood = new THREE.Mesh(a.batWoodGeo, a.batWoodMat);
  shaft.add(wood);

  const gripTape = new THREE.Mesh(a.batGripGeo, a.batGripMat);
  gripTape.position.y = 0.09;
  shaft.add(gripTape);

  const sweetBand = new THREE.Mesh(a.sweetBandGeo, a.sweetBandMat);
  sweetBand.position.y = 0.64;
  shaft.add(sweetBand);

  const stripeA = new THREE.Mesh(a.stripeGeo, a.stripeMat);
  stripeA.position.y = 0.565;
  const stripeB = new THREE.Mesh(a.stripeGeo, a.stripeMat);
  stripeB.position.y = 0.715;
  shaft.add(stripeA, stripeB);

  // Markers at handle start (s=0) and barrel tip (s=1) for exact world-space swept tracking
  const handleMarker = new THREE.Object3D();
  handleMarker.position.set(0, 0.2, 0);
  shaft.add(handleMarker);

  const tipMarker = new THREE.Object3D();
  tipMarker.position.set(0, 0.8, 0);
  shaft.add(tipMarker);

  root.userData = { shaft, handleMarker, tipMarker };
  return root;
}

// Closest point on segment AB to point P; returns { distSq, s, point }
function closestPointOnSegment(p, a, b, outPoint) {
  const abX = b.x - a.x;
  const abY = b.y - a.y;
  const abZ = b.z - a.z;
  const abLenSq = abX * abX + abY * abY + abZ * abZ;
  let s = 0;
  if (abLenSq > 1e-8) {
    s = ((p.x - a.x) * abX + (p.y - a.y) * abY + (p.z - a.z) * abZ) / abLenSq;
    s = THREE.MathUtils.clamp(s, 0, 1);
  }
  outPoint.set(a.x + abX * s, a.y + abY * s, a.z + abZ * s);
  return p.distanceToSquared(outPoint);
}

/**
 * Tracks a 3D baseball bat's swept barrel capsule in world space,
 * computing exact barrel velocity at contact point `s`, swing force, and sweet-spot hits.
 */
export class BaseballBatTracker {
  constructor() {
    this.samples = [];
    this.maxWindowSec = 0.1;
    this.prevHandle = new THREE.Vector3();
    this.prevTip = new THREE.Vector3();
    this.currHandle = new THREE.Vector3();
    this.currTip = new THREE.Vector3();
    this.hasPrev = false;
    this.liveTipSpeed = 0;
    this.liveForce01 = 0;
    this.lastWhooshMs = 0;
  }

  reset() {
    this.samples.length = 0;
    this.hasPrev = false;
    this.liveTipSpeed = 0;
    this.liveForce01 = 0;
  }

  sample(handleWorld, tipWorld, nowSec) {
    if (this.hasPrev) {
      this.prevHandle.copy(this.currHandle);
      this.prevTip.copy(this.currTip);
    } else {
      this.prevHandle.copy(handleWorld);
      this.prevTip.copy(tipWorld);
      this.hasPrev = true;
    }
    this.currHandle.copy(handleWorld);
    this.currTip.copy(tipWorld);

    const prev = this.samples[this.samples.length - 1];
    if (prev && nowSec - prev.t < 0.004) return;

    this.samples.push({
      t: nowSec,
      handle: handleWorld.clone(),
      tip: tipWorld.clone()
    });

    const cutoff = nowSec - this.maxWindowSec;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }

    if (this.samples.length >= 2) {
      const a = this.samples[this.samples.length - 2];
      const b = this.samples[this.samples.length - 1];
      const dt = Math.max(0.005, b.t - a.t);
      const tipSpd = b.tip.distanceTo(a.tip) / dt;
      this.liveTipSpeed = THREE.MathUtils.lerp(this.liveTipSpeed, tipSpd, 0.5);
      this.liveForce01 = THREE.MathUtils.clamp((this.liveTipSpeed - 2.2) / 11.5, 0, 1);
    }
  }

  /**
   * Computes peak-weighted barrel velocity at normalized bat position s in [0, 1].
   */
  getVelocityAt(s) {
    if (this.samples.length < 2) {
      return { velocity: new THREE.Vector3(), speed: 0, force01: 0 };
    }

    const clampedS = THREE.MathUtils.clamp(s, 0, 1);
    const n = this.samples.length;
    const nowT = this.samples[n - 1].t;
    let bestSpeed = 0;
    const weightedVel = new THREE.Vector3();
    let wSum = 0;

    // Look across last 4 intervals (covers ~45-60ms, preventing single-frame tracking hiccups)
    const startIdx = Math.max(1, n - 4);
    for (let i = startIdx; i < n; i++) {
      const s0 = this.samples[i - 1];
      const s1 = this.samples[i];
      const dt = s1.t - s0.t;
      if (dt < 0.004 || dt > 0.08) continue;

      _vA.copy(s0.handle).lerp(s0.tip, clampedS);
      _vB.copy(s1.handle).lerp(s1.tip, clampedS);
      const segVel = _vC.copy(_vB).sub(_vA).divideScalar(dt).clone();
      const spd = segVel.length();
      if (spd > bestSpeed) bestSpeed = spd;

      const age = Math.max(0, nowT - s1.t);
      const w = Math.exp(-age / 0.032) * (0.4 + 0.6 * (spd / Math.max(0.5, bestSpeed)));
      weightedVel.addScaledVector(segVel, w);
      wSum += w;
    }

    if (wSum > 0) weightedVel.divideScalar(wSum);
    const avgSpd = weightedVel.length();
    // Blend 55% average + 45% peak so crisp wrist swings transfer full kinetic pop
    const finalSpeed = avgSpd * 0.55 + bestSpeed * 0.45;
    if (avgSpd > 0.01) weightedVel.multiplyScalar(finalSpeed / avgSpd);

    const force01 = THREE.MathUtils.clamp((finalSpeed - 1.8) / 11.2, 0, 1);
    return { velocity: weightedVel, speed: finalSpeed, force01 };
  }

  /**
   * Anti-tunneling swept bat collision against a spherical target (tomato or pigeon).
   */
  testSweptHit(targetPos, targetRadius, extraPad = 0.13) {
    if (!this.hasPrev) return null;

    const subSteps = 4;
    let bestDistSq = Infinity;
    let bestS = 0.7;
    const bestPt = new THREE.Vector3();
    const tmpPt = new THREE.Vector3();

    for (let step = 0; step <= subSteps; step++) {
      const frac = step / subSteps;
      _vD.copy(this.prevHandle).lerp(this.currHandle, frac);
      _vE.copy(this.prevTip).lerp(this.currTip, frac);
      const dSq = closestPointOnSegment(targetPos, _vD, _vE, tmpPt);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPt.copy(tmpPt);
        // Compute normalized s along this step's segment
        const lenSq = _vD.distanceToSquared(_vE);
        bestS = lenSq > 1e-6 ? Math.sqrt(_vD.distanceToSquared(tmpPt) / lenSq) : 0.7;
      }
    }

    const barrelRadius = 0.022 + bestS * 0.022;
    const hitRadius = barrelRadius + targetRadius + extraPad;
    if (bestDistSq > hitRadius * hitRadius) return null;

    const { velocity, speed, force01 } = this.getVelocityAt(Math.max(0.35, bestS));
    const sweetSpot = bestS >= 0.55 && bestS <= 0.98;
    return {
      hit: true,
      s: bestS,
      sweetSpot,
      contactPoint: bestPt,
      batVelocity: velocity,
      batSpeed: speed,
      force01
    };
  }
}

/**
 * Computes realistic exit velocity when a baseball bat strikes a tomato or pigeon.
 * Incorporates sweet-spot multiplier, natural slight launch elevation toward the street,
 * and handles both soft bunts and crushing Home Run swings.
 */
export function computeBatExitVelocity(batHit, fallbackForwardDir, minExit = 8.5, maxExit = 33.5) {
  const { batVelocity, batSpeed, force01, sweetSpot } = batHit;
  const sweetMult = sweetSpot ? 1.24 : 0.96;

  let dir;
  if (batSpeed > 1.2) {
    dir = batVelocity.clone().normalize();
  } else if (fallbackForwardDir) {
    dir = fallbackForwardDir.clone().normalize();
  } else {
    dir = new THREE.Vector3(0, 0.15, -1).normalize();
  }

  // Natural slight loft on strong horizontal swings so batted balls/pigeons arc over the rail toward traffic!
  if (dir.y > -0.35 && dir.y < 0.26 && batSpeed > 3.0) {
    dir.y = THREE.MathUtils.lerp(dir.y, 0.22, 0.42);
    dir.normalize();
  }

  // Transfer curve: soft tap (~3 m/s) -> ~9 m/s, solid swing (~7 m/s) -> ~19 m/s, monster swing (~12+ m/s) -> ~32 m/s
  const rawExit = (3.8 + batSpeed * 2.15) * sweetMult;
  const exitSpeed = THREE.MathUtils.clamp(rawExit, minExit, maxExit);
  const hitForce01 = THREE.MathUtils.clamp(((exitSpeed - minExit) / (maxExit - minExit)) * 0.85 + force01 * 0.15, 0, 1);

  return {
    velocity: dir.multiplyScalar(exitSpeed),
    exitSpeed,
    hitForce01,
    sweetSpot
  };
}

function createPigeonMesh() {
  const a = getSharedAssets();
  const group = new THREE.Group();

  const body = new THREE.Mesh(a.bodyGeo, a.bodyMat);
  group.add(body);

  const neck = new THREE.Mesh(a.neckGeo, Math.random() < 0.5 ? a.neckGreenMat : a.neckPurpleMat);
  neck.position.set(0, 0.068, 0.095);
  neck.rotation.x = 0.25;
  group.add(neck);

  const head = new THREE.Mesh(a.headGeo, a.darkSlateMat);
  head.position.set(0, 0.12, 0.125);
  group.add(head);

  const beak = new THREE.Mesh(a.beakGeo, a.beakMat);
  beak.position.set(0, 0.115, 0.19);
  group.add(beak);

  // Bright yellow/amber eyes
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(a.eyeGeo, a.eyeMat);
    eye.position.set(s * 0.048, 0.132, 0.152);
    group.add(eye);
    const pupil = new THREE.Mesh(a.eyeGeo, a.pupilMat);
    pupil.scale.setScalar(0.55);
    pupil.position.set(s * 0.055, 0.133, 0.159);
    group.add(pupil);
  }

  // Flapping left & right wings
  const rightWingPivot = new THREE.Group();
  rightWingPivot.position.set(0.068, 0.025, 0.01);
  const rWing = new THREE.Mesh(a.wingGeo, a.bodyMat);
  const rStripe = new THREE.Mesh(a.wingStripeGeo, a.darkSlateMat);
  rightWingPivot.add(rWing, rStripe);
  group.add(rightWingPivot);

  const leftWingPivot = new THREE.Group();
  leftWingPivot.position.set(-0.068, 0.025, 0.01);
  const lWing = new THREE.Mesh(a.wingGeo, a.bodyMat);
  lWing.scale.x = -1;
  const lStripe = new THREE.Mesh(a.wingStripeGeo, a.darkSlateMat);
  lStripe.scale.x = -1;
  leftWingPivot.add(lWing, lStripe);
  group.add(leftWingPivot);

  // Tail
  const tail = new THREE.Mesh(a.tailGeo, a.darkSlateMat);
  tail.position.set(0, 0.005, -0.185);
  tail.rotation.x = 0.16;
  group.add(tail);

  // Little orange legs
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(a.legGeo, a.legMat);
    leg.position.set(s * 0.036, -0.095, -0.01);
    leg.rotation.x = -0.35;
    group.add(leg);
  }

  // Cartoon dizzy/K.O. spinning stars halo (hidden until hit!)
  const starsHalo = new THREE.Group();
  starsHalo.position.set(0, 0.22, 0.12);
  starsHalo.visible = false;
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(a.starGeo, a.starMat);
    star.position.set(Math.cos(ang) * 0.09, 0, Math.sin(ang) * 0.09);
    starsHalo.add(star);
  }
  group.add(starsHalo);

  const sc = 1.05 + Math.random() * 0.18;
  group.scale.setScalar(sc);

  return { group, leftWingPivot, rightWingPivot, starsHalo };
}

function getVehicleVisualBounds(spec) {
  if (spec.kind === 'truck') return { hx: 1.15, minY: 0.35, maxY: 2.83, hz: 3.18 };
  if (spec.kind === 'sport') return { hx: 0.98, minY: 0.34, maxY: 1.36, hz: 2.15 };
  if (spec.kind === 'police') return { hx: 0.98, minY: 0.36, maxY: 1.75, hz: 2.23 };
  return { hx: 0.95, minY: 0.36, maxY: 1.73, hz: 2.11 };
}

function intersectSegmentAABB(p0, p1, minX, maxX, minY, maxY, minZ, maxZ) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  let tMin = 0;
  let tMax = 1;
  const axes = [
    [p0.x, dx, minX, maxX],
    [p0.y, dy, minY, maxY],
    [p0.z, dz, minZ, maxZ]
  ];
  for (const [o, d, bMin, bMax] of axes) {
    if (Math.abs(d) < 1e-7) {
      if (o < bMin || o > bMax) return null;
    } else {
      let t1 = (bMin - o) / d;
      let t2 = (bMax - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return null;
    }
  }
  return tMin;
}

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
 * Manages urban pigeons flying near the balcony / bridge, cartoon bat hits
 * (scared / half-alive stunned / K.O. tumble), fluttering feathers, and collisions with cars.
 */
export class PigeonSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.pigeons = [];
    this.feathers = [];
    this.active = false;
    this.spawnTimer = 1.0;
  }

  setActive(active) {
    this.active = active;
    if (!active) {
      this.clear();
    } else {
      this.spawnTimer = 0.7;
    }
  }

  clear() {
    for (const p of this.pigeons) {
      this.group.remove(p.mesh.group);
    }
    this.pigeons.length = 0;

    for (const f of this.feathers) {
      this.group.remove(f.mesh);
      f.mesh.material.dispose();
    }
    this.feathers.length = 0;
  }

  spawnFeathers(worldPos, count = 14, spreadSpeed = 3.2) {
    const a = getSharedAssets();
    const palette = [0xdbe3ee, 0x94a3b8, 0x475569, 0x10b981, 0xf8fafc];
    for (let i = 0; i < count; i++) {
      if (this.feathers.length >= MAX_FEATHERS) {
        const old = this.feathers.shift();
        this.group.remove(old.mesh);
        old.mesh.material.dispose();
      }
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(a.featherGeo, mat);
      mesh.position.copy(worldPos);
      mesh.scale.setScalar(0.75 + Math.random() * 0.7);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.group.add(mesh);

      this.feathers.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * spreadSpeed * 2,
          0.6 + Math.random() * spreadSpeed * 1.1,
          (Math.random() - 0.5) * spreadSpeed * 2
        ),
        phase: Math.random() * Math.PI * 2,
        life: 1.15 + Math.random() * 1.1,
        maxLife: 2.25
      });
    }
  }

  spawnPassingPigeon(headPos, headQuat, onSpawnCoo = null) {
    const activeCruising = this.pigeons.filter((p) => p.state === 'cruising').length;
    if (this.pigeons.length >= MAX_PIGEONS || activeCruising >= 4) return null;

    // Orient swoop across the player's horizontal forward view so it passes right through batting reach!
    const fwd = new THREE.Vector3(0, 0, -1);
    if (headQuat) {
      fwd.applyQuaternion(headQuat);
    }
    fwd.y = 0;
    if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);

    const sideSign = Math.random() < 0.5 ? -1 : 1;
    // Pass ~0.78m to 1.25m in front of the player at chest-to-eye batting height!
    const forwardDist = THREE.MathUtils.randFloat(0.78, 1.28);
    const heightY = Math.max(0.85, (headPos?.y ?? 1.58) + THREE.MathUtils.randFloat(-0.26, 0.16));
    const startSpan = THREE.MathUtils.randFloat(5.2, 6.8);

    const anchor = new THREE.Vector3(headPos?.x ?? 0, heightY, headPos?.z ?? 0).addScaledVector(fwd, forwardDist);
    const pos = anchor.clone().addScaledVector(right, sideSign * startSpan);
    const speed = THREE.MathUtils.randFloat(2.15, 3.15);
    const vel = right.clone().multiplyScalar(-sideSign * speed);

    const mesh = createPigeonMesh();
    mesh.group.position.copy(pos);
    this.group.add(mesh.group);

    const p = {
      mesh,
      pos,
      prevPos: pos.clone(),
      launchPos: pos.clone(),
      vel,
      angVel: new THREE.Vector3(),
      state: 'cruising', // 'cruising' | 'scared' | 'stunned' | 'ko' | 'recovering'
      severity: null,
      hitForce01: 0,
      hitByBat: false,
      sweetSpot: false,
      carHits: 0,
      bounces: 0,
      phase: Math.random() * Math.PI * 2,
      age: 0,
      stateTimer: 0,
      batCooldown: 0,
      baseY: heightY,
      anchor,
      swoopAxis: right.clone(),
      maxSpan: startSpan + 2.5
    };
    this.pigeons.push(p);
    onSpawnCoo?.();
    return p;
  }

  /**
   * Launches a cruising pigeon when struck by the baseball bat (or a tomato).
   * Severity depends smoothly on impact force:
   * - 'scared'  (< 0.36): startled, crooked frantic flapping, dips toward cars then recovers
   * - 'stunned' (0.36..0.72): half-alive dizzy tumble with weak flapping & spinning stars
   * - 'ko'      (>= 0.72): cartoon K.O. spin rocket straight across the street!
   */
  hitPigeon(pigeon, exitVelocity, hitForce01, { sweetSpot = false, fromBat = true } = {}) {
    if (!pigeon || pigeon.batCooldown > 0) return null;

    const severity = hitForce01 >= 0.7 ? 'ko' : hitForce01 >= 0.34 ? 'stunned' : 'scared';
    pigeon.state = severity;
    pigeon.severity = severity;
    pigeon.hitForce01 = hitForce01;
    pigeon.hitByBat = fromBat;
    pigeon.sweetSpot = sweetSpot;
    pigeon.batCooldown = 0.25;
    pigeon.stateTimer = 0;
    pigeon.bounces = 0;
    pigeon.launchPos.copy(pigeon.pos);
    pigeon.vel.copy(exitVelocity);

    if (severity === 'ko') {
      pigeon.angVel.set(14 + Math.random() * 8, (Math.random() - 0.5) * 14, 10 + Math.random() * 8);
      pigeon.mesh.starsHalo.visible = true;
      this.spawnFeathers(pigeon.pos, 22, 4.4);
    } else if (severity === 'stunned') {
      pigeon.angVel.set(5.5 + Math.random() * 4, (Math.random() - 0.5) * 7, 4 + Math.random() * 4);
      pigeon.mesh.starsHalo.visible = true;
      this.spawnFeathers(pigeon.pos, 14, 3.2);
    } else {
      pigeon.angVel.set(1.5, 0, (Math.random() - 0.5) * 4);
      pigeon.mesh.starsHalo.visible = false;
      this.spawnFeathers(pigeon.pos, 7, 2.2);
    }

    return {
      pigeon,
      severity,
      exitSpeed: exitVelocity.length(),
      hitForce01,
      sweetSpot,
      worldPos: pigeon.pos.clone()
    };
  }

  update(dt, {
    headPos = null,
    headQuat = null,
    vehicles = [],
    sphereTargets = [],
    groundY = -4.6,
    onSpawnCoo = null,
    onCarHit = null,
    onSphereHit = null,
    onGroundHit = null
  } = {}) {
    // 1. Spawn passing pigeons when baseball mode is active
    if (this.active && headPos) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnPassingPigeon(headPos, headQuat, onSpawnCoo);
        this.spawnTimer = THREE.MathUtils.randFloat(2.0, 3.7);
      }
    }

    // 2. Step pigeons
    for (let i = this.pigeons.length - 1; i >= 0; i--) {
      const p = this.pigeons[i];
      p.age += dt;
      p.stateTimer += dt;
      if (p.batCooldown > 0) p.batCooldown = Math.max(0, p.batCooldown - dt);
      p.prevPos.copy(p.pos);

      if (p.state === 'cruising') {
        p.pos.addScaledVector(p.vel, dt);
        // Gentle bobbing flight + wing flapping
        p.phase += dt * 13.5;
        p.pos.y = p.baseY + Math.sin(p.phase * 0.45) * 0.08;
        p.mesh.group.position.copy(p.pos);

        // Face flight direction
        const yaw = Math.atan2(p.vel.x, p.vel.z);
        p.mesh.group.rotation.set(0, yaw, Math.sin(p.phase * 0.45) * 0.08);
        const flap = Math.sin(p.phase) * 0.72;
        p.mesh.rightWingPivot.rotation.z = flap;
        p.mesh.leftWingPivot.rotation.z = -flap;

        const along = Math.abs(_vA.copy(p.pos).sub(p.anchor).dot(p.swoopAxis));
        if (along > p.maxSpan || p.age > 11) {
          this.group.remove(p.mesh.group);
          this.pigeons.splice(i, 1);
        }
        continue;
      }

      if (p.state === 'recovering') {
        // Escaping crookedly upward after recovering from a soft/medium hit!
        p.vel.y = THREE.MathUtils.lerp(p.vel.y, 4.2, dt * 2.5);
        p.pos.addScaledVector(p.vel, dt);
        p.phase += dt * 22;
        p.mesh.group.position.copy(p.pos);
        p.mesh.group.rotation.set(-0.25, Math.atan2(p.vel.x, p.vel.z), Math.sin(p.phase * 0.5) * 0.35);
        const flap = Math.sin(p.phase) * 0.85;
        p.mesh.rightWingPivot.rotation.z = flap;
        p.mesh.leftWingPivot.rotation.z = -flap;
        if (p.mesh.starsHalo.visible) p.mesh.starsHalo.rotation.y += dt * 6;
        if (p.stateTimer > 3.2 || p.pos.y > 22) {
          this.group.remove(p.mesh.group);
          this.pigeons.splice(i, 1);
        }
        continue;
      }

      // Launched states: 'scared', 'stunned', 'ko'
      const speed = p.vel.length();
      const drag = AIR_DRAG * speed;

      if (p.state === 'scared') {
        // Half-alive soft hit: knocked outward & dipping toward street, flapping erratically!
        p.vel.x -= drag * p.vel.x * dt;
        p.vel.z -= drag * p.vel.z * dt;
        p.vel.y -= (4.8 + drag * p.vel.y) * dt;
        // Slight erratic panic weave
        p.phase += dt * 26;
        p.vel.x += Math.sin(p.phase * 0.4) * 3.5 * dt;
        p.pos.addScaledVector(p.vel, dt);

        p.mesh.group.position.copy(p.pos);
        p.mesh.group.rotation.set(
          THREE.MathUtils.clamp(-p.vel.y * 0.06, -0.7, 0.7),
          Math.atan2(p.vel.x, p.vel.z),
          Math.sin(p.phase * 0.7) * 0.65
        );
        const flap = Math.sin(p.phase) * 0.95;
        p.mesh.rightWingPivot.rotation.z = flap;
        p.mesh.leftWingPivot.rotation.z = -flap * 0.75;

        // Recover upward if it didn't bonk a car after ~1.35s and is still above street
        if (p.stateTimer > 1.35 && p.pos.y > groundY + 1.0) {
          p.state = 'recovering';
          p.stateTimer = 0;
        }
      } else if (p.state === 'stunned') {
        // Medium hit: dizzy tumbling arc, uneven weak flapping, spinning cartoon stars
        if (p.bounces === 0 || speed > 0.6) {
          p.vel.x -= drag * p.vel.x * dt;
          p.vel.z -= drag * p.vel.z * dt;
          p.vel.y -= (8.6 + drag * p.vel.y) * dt;
          p.pos.addScaledVector(p.vel, dt);
        }
        p.mesh.group.position.copy(p.pos);
        p.mesh.group.rotation.x += p.angVel.x * dt;
        p.mesh.group.rotation.y += p.angVel.y * dt;
        p.mesh.group.rotation.z += p.angVel.z * dt;
        p.mesh.starsHalo.rotation.y += dt * 7;

        p.phase += dt * 11;
        p.mesh.rightWingPivot.rotation.z = Math.sin(p.phase) * 0.48;
        p.mesh.leftWingPivot.rotation.z = Math.cos(p.phase * 0.7) * 0.32;

        // On ground dizzy for ~1.6s -> weakly flutters away alive!
        if (p.bounces > 0 && p.stateTimer > 1.7) {
          p.state = 'recovering';
          p.stateTimer = 0;
          p.vel.set((Math.random() - 0.5) * 4, 3.2, (Math.random() - 0.5) * 4);
        }
      } else if (p.state === 'ko') {
        // Hard K.O. hit: full ballistic physics, tucked limp wings, rapid tumble, cartoon stars!
        if (p.bounces < 2 || speed > 0.35) {
          p.vel.x -= drag * p.vel.x * dt;
          p.vel.z -= drag * p.vel.z * dt;
          p.vel.y -= (GRAVITY + drag * p.vel.y) * dt;
          p.pos.addScaledVector(p.vel, dt);
        }
        p.mesh.group.position.copy(p.pos);
        p.mesh.group.rotation.x += p.angVel.x * dt;
        p.mesh.group.rotation.y += p.angVel.y * dt;
        p.mesh.group.rotation.z += p.angVel.z * dt;
        p.mesh.starsHalo.rotation.y += dt * 9;

        // Wings folded stiffly in K.O. pose
        p.mesh.rightWingPivot.rotation.z = -0.35;
        p.mesh.leftWingPivot.rotation.z = 0.35;

        if (p.stateTimer > 5.0) {
          this.group.remove(p.mesh.group);
          this.pigeons.splice(i, 1);
          continue;
        }
      }

      // Check collision of launched pigeons against 3D passing vehicles!
      if (p.carHits === 0 && vehicles.length > 0 && speed > 1.5) {
        for (let vi = 0; vi < vehicles.length; vi++) {
          const v = vehicles[vi];
          const vPos = v.mesh.group.position;
          if (p.pos.distanceToSquared(vPos) > 42 && p.prevPos.distanceToSquared(vPos) > 42) continue;

          _qInv.copy(v.mesh.group.quaternion).invert();
          const lp0 = _vA.copy(p.prevPos).sub(vPos).applyQuaternion(_qInv);
          const lp1 = _vB.copy(p.pos).sub(vPos).applyQuaternion(_qInv);
          const vb = getVehicleVisualBounds(v.spec);
          const pad = 0.35;
          const hitT = intersectSegmentAABB(
            lp0,
            lp1,
            -vb.hx - pad,
            vb.hx + pad,
            Math.max(0.05, vb.minY - 0.15),
            vb.maxY + pad,
            -vb.hz - pad,
            vb.hz + pad
          );
          if (hitT !== null) {
            p.carHits += 1;
            const worldHit = p.prevPos.clone().lerp(p.pos, hitT);
            const travelDist = p.launchPos.distanceTo(worldHit);
            this.spawnFeathers(worldHit, p.state === 'ko' ? 26 : 16, 4.5);

            // Comical bounce off the car roof/hood!
            p.pos.copy(worldHit);
            p.pos.y += 0.25;
            p.vel.x *= -0.25;
            p.vel.z *= -0.25;
            p.vel.y = Math.max(3.5, Math.min(7.5, speed * 0.32));
            p.angVel.multiplyScalar(1.3);
            if (p.state === 'scared') {
              p.state = 'recovering';
              p.stateTimer = 0;
            }

            onCarHit?.({
              pigeon: p,
              vehicle: v,
              vehicleIndex: vi,
              worldPos: worldHit,
              severity: p.severity,
              hitForce01: p.hitForce01,
              sweetSpot: p.sweetSpot,
              travelDist
            });
            break;
          }
        }
      }

      // Check collision against Camera XR 3D sphere targets (real cars in MR!)
      if (p.carHits === 0 && sphereTargets.length > 0 && speed > 1.5) {
        for (const st of sphereTargets) {
          const hitT = intersectSegmentSphere(p.prevPos, p.pos, st.center, st.radius + 0.4);
          if (hitT !== null) {
            p.carHits += 1;
            const worldHit = p.prevPos.clone().lerp(p.pos, hitT);
            this.spawnFeathers(worldHit, p.state === 'ko' ? 24 : 14, 4.2);
            p.vel.set((Math.random() - 0.5) * 4, 4.5, (Math.random() - 0.5) * 4);
            onSphereHit?.({
              pigeon: p,
              target: st,
              worldPos: worldHit,
              severity: p.severity,
              hitForce01: p.hitForce01,
              sweetSpot: p.sweetSpot,
              travelDist: p.launchPos.distanceTo(worldHit)
            });
            break;
          }
        }
      }

      // Ground bounce / settle
      if (p.pos.y <= groundY + 0.14) {
        p.pos.y = groundY + 0.14;
        if (p.bounces === 0) {
          this.spawnFeathers(p.pos, 8, 2.2);
          onGroundHit?.({ pigeon: p, worldPos: p.pos.clone(), severity: p.severity });
        }
        p.bounces += 1;

        if (p.state === 'scared') {
          p.state = 'recovering';
          p.stateTimer = 0;
          p.vel.y = 3.8;
        } else {
          p.vel.y = Math.abs(p.vel.y) > 2.2 ? -p.vel.y * 0.34 : 0;
          p.vel.x *= 0.45;
          p.vel.z *= 0.45;
          p.angVel.multiplyScalar(0.35);
          if (p.state === 'ko' && Math.abs(p.vel.y) < 0.2) {
            // Classic cartoon K.O. upside-down pose on asphalt!
            p.mesh.group.rotation.z = Math.PI;
            p.angVel.set(0, 0, 0);
          }
          if (p.bounces === 1) p.stateTimer = 0;
        }
      }

      // Out of bounds cleanup
      if (p.age > 14 || p.pos.y < groundY - 14 || p.pos.lengthSq() > 140 * 140) {
        this.group.remove(p.mesh.group);
        this.pigeons.splice(i, 1);
      }
    }

    // 3. Fluttering feathers with gentle leaf-like air drag
    for (let i = this.feathers.length - 1; i >= 0; i--) {
      const f = this.feathers[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.group.remove(f.mesh);
        f.mesh.material.dispose();
        this.feathers.splice(i, 1);
        continue;
      }
      f.phase += dt * 7.5;
      // High air drag + slow gentle fall + side flutter!
      f.vel.multiplyScalar(Math.max(0, 1 - 3.6 * dt));
      f.vel.y = Math.max(-1.1, f.vel.y - 2.6 * dt);
      f.mesh.position.addScaledVector(f.vel, dt);
      f.mesh.position.x += Math.sin(f.phase) * 0.35 * dt;
      f.mesh.position.z += Math.cos(f.phase * 0.8) * 0.25 * dt;
      f.mesh.rotation.x += 2.6 * dt;
      f.mesh.rotation.y += 3.2 * dt;
      f.mesh.material.opacity = Math.min(0.95, (f.life / f.maxLife) * 1.4);
    }
  }
}
