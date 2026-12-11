import * as THREE from 'three';
import {
  createVehicleMesh,
  EffectsManager,
  applyVehicleImpactVisual,
  updateVehicleReactionVisuals
} from './vehicles.js';
import { TomatoSystem, createTomatoCrateProp, PROJECTILES, pickProjectileType } from './tomatoes.js';
import { computeBatExitVelocity } from './baseball.js';
import { sound } from './audio.js';

const _vHood = new THREE.Vector3();
const _vPedHead = new THREE.Vector3();
const _vPedTorso = new THREE.Vector3();

export const MODES = {
  classic: {
    id: 'classic',
    label: 'Clásico',
    shortDesc: 'Arrojá proyectiles a los autos y agachate cuando pasa la policía.',
    defaults: { police: true, arsenal: 'tomatoes' }
  },
  chaos: {
    id: 'chaos',
    label: 'Caos Total',
    shortDesc: 'Tráfico a full, impactos explosivos y combos x8. ¡Reventá todo!',
    defaults: { police: false, arsenal: 'mixed' }
  },
  'red-only': {
    id: 'red-only',
    label: 'Solo Rojos',
    shortDesc: 'Solo pegale a autos rojos y dorados. Si tocás un civil perdés vida.',
    defaults: { police: true, arsenal: 'tomatoes' }
  },
  baseball: {
    id: 'baseball',
    label: 'Bate Callejero',
    shortDesc: 'Elevá el proyectil y batealo hacia los autos para clavar jonrones.',
    defaults: { police: false, arsenal: 'tomatoes' }
  }
};

export function normalizeModeId(id) {
  if (MODES[id]) return id;
  if (id === 'combined' || id === 'tomatoes' || id === 'police-stealth') return 'classic';
  return 'classic';
}

export function resolveMatchOptions(modeId, overrides = null) {
  const safeMode = normalizeModeId(modeId);
  const defs = MODES[safeMode].defaults;
  if (!overrides || typeof overrides !== 'object') {
    return { ...defs };
  }
  return {
    police: typeof overrides.police === 'boolean' ? overrides.police : defs.police,
    arsenal: overrides.arsenal === 'mixed' ? 'mixed' : overrides.arsenal === 'tomatoes' ? 'tomatoes' : defs.arsenal
  };
}

export class LaLlecaGame {
  constructor(scene, street, hud) {
    this.scene = scene;
    this.street = street;
    this.hud = hud;
    this.effects = new EffectsManager(scene);
    this.tomatoes = new TomatoSystem(scene);
    this.tomatoCrate = createTomatoCrateProp();
    this.tomatoCrate.visible = false;
    this.scene.add(this.tomatoCrate);

    this.vehiclesGroup = new THREE.Group();
    this.scene.add(this.vehiclesGroup);

    this.vehicles = [];
    this.mode = 'classic';
    this.options = { ...MODES.classic.defaults };
    this.hasLives = true;
    this.nextProjectile = 'tomato';
    this.score = 0;
    this.combo = 0;
    this.lives = 3;
    this.round = 1;
    this.targetsInRound = 0;
    this.gameOver = false;
    this.running = false;
    this.lastThrow = null;
    this.quickTapTipShown = false;

    this.standingY = 1.62;
    this.standingCalibrated = false;
    this.crouched = false;
    this.inCover = false;
    this.lastHeadPos = new THREE.Vector3(0, 1.62, 0.2);
    this.policeDanger = 0;
    this.damageFlash = 0;
    this.pedestrianThreat = 0;
    this.angryPedestrianCount = 0;
    this.gameOverReason = '';
    this.banner = '';
    this.bannerTimer = 0;

    // Street MR calibration state: 0 = idle, 1 = waiting point A, 2 = waiting point B
    this.calStep = 0;
    this.calPointA = null;

    this.spawnTimer = 0.6;
    this.elapsed = 0;
    this.spatialAudio = null;
    this._sirenCooldown = 0;
    this.onStateChange = null;
    this.onPlayerDamaged = null;
  }

  _computeHasLives() {
    return this.mode === 'red-only' || this.options.police || Boolean(this.street?.pedestrians?.active);
  }

  syncLivesForEnvironment() {
    const nextHasLives = this._computeHasLives();
    this.hasLives = nextHasLives;
    if (!nextHasLives) {
      this.lives = 99;
    } else if (this.lives > 3) {
      this.lives = 3;
    }
    if (!this.street?.pedestrians?.active) {
      this.pedestrianThreat = 0;
      this.angryPedestrianCount = 0;
    }
    this._emitState();
  }

  setSpatialAudio(spatialAudio) {
    this.spatialAudio = spatialAudio || null;
  }

  start(modeId = this.mode, options = null) {
    const safeMode = normalizeModeId(modeId);
    this.mode = safeMode;
    this.options = options
      ? resolveMatchOptions(safeMode, options)
      : resolveMatchOptions(safeMode, this.options);

    this.clearVehicles();
    this.tomatoes.clear();
    this.street?.pedestrians?.resetAll?.();
    this.score = 0;
    this.combo = 0;
    this.hasLives = this._computeHasLives();
    this.lives = this.hasLives ? 3 : 99;
    this.round = 1;
    this.targetsInRound = 0;
    this.gameOver = false;
    this.gameOverReason = '';
    this.running = true;
    this.policeDanger = 0;
    this.damageFlash = 0;
    this.pedestrianThreat = 0;
    this.angryPedestrianCount = 0;
    this.spawnTimer = 0.4;
    this.calStep = 0;
    this.lastThrow = null;
    this.quickTapTipShown = false;
    this.nextProjectile = pickProjectileType(this.options.arsenal);
    this.street.setCalibrating(false);
    this._syncCrateVisibility();
    this.setBanner(MODES[this.mode].shortDesc, 4.8);
    this._emitState();
  }

  isThrowMode() {
    return this.mode !== 'baseball';
  }

  isTomatoMode() {
    return this.isThrowMode();
  }

  isBaseballMode() {
    return this.mode === 'baseball';
  }

  setMode(modeId, options = null) {
    const safeMode = normalizeModeId(modeId);
    const nextOpts = resolveMatchOptions(safeMode, options || MODES[safeMode].defaults);
    this.start(safeMode, nextOpts);
  }

  setOptions(partial = {}) {
    const prevArsenal = this.options.arsenal;
    this.options = resolveMatchOptions(this.mode, { ...this.options, ...partial });
    this.hasLives = this._computeHasLives();

    if (!this.options.police) {
      this.policeDanger = 0;
      for (let i = this.vehicles.length - 1; i >= 0; i--) {
        if (this.vehicles[i].spec.isPolice) {
          this._disposeVehicleSplats(this.vehicles[i]);
          this.vehiclesGroup.remove(this.vehicles[i].mesh.group);
          this.vehicles.splice(i, 1);
        }
      }
    }

    if (!this.hasLives) {
      this.lives = 99;
    } else if (this.lives > 3) {
      this.lives = 3;
    }

    if (this.options.arsenal !== prevArsenal || !PROJECTILES[this.nextProjectile]) {
      this.nextProjectile = pickProjectileType(this.options.arsenal);
    }
    this.tomatoCrate.userData?.setArsenal?.(this.options.arsenal);

    const parts = [
      this.options.police ? '🚔 Con Policía' : '🕊️ Sin Policía',
      this.options.arsenal === 'mixed' ? '🎒 Variado (🍅🥚🎈🍉)' : '🍅 Solo Tomates'
    ];
    this.setBanner(`Opciones: ${parts.join(' · ')}`, 2.6);
    this._emitState();
  }

  consumeNextProjectile() {
    const current = PROJECTILES[this.nextProjectile] ? this.nextProjectile : 'tomato';
    if (this.options.arsenal === 'mixed') {
      this.nextProjectile = pickProjectileType('mixed', current);
    } else {
      this.nextProjectile = 'tomato';
    }
    return current;
  }

  _syncCrateVisibility() {
    const show = this.running && !this.street.isMR;
    this.tomatoCrate.visible = show;
    this.tomatoCrate.userData?.setArsenal?.(this.options.arsenal);
    if (show) {
      if (this.street.mapId === 'puente-illia') {
        this.tomatoCrate.position.set(1.3, 0.0, -1.25);
        this.tomatoCrate.rotation.y = -0.35;
      } else {
        this.tomatoCrate.position.set(1.05, 0.0, -0.82);
        this.tomatoCrate.rotation.y = -0.25;
      }
    }
  }

  throwTomato(origin, velocity, angularVelocity, meta = {}) {
    if (!this.running || this.gameOver) {
      return { thrown: false };
    }
    const isSelfToss =
      Boolean(meta.isSelfToss) ||
      (this.isBaseballMode() && velocity.y > 1.2 && Math.hypot(velocity.x, velocity.z) < 4.8);

    const projectileType =
      meta.projectileType && PROJECTILES[meta.projectileType]
        ? meta.projectileType
        : this.consumeNextProjectile();
    const projSpec = PROJECTILES[projectileType];

    // Throwing while a police car is actively scanning and standing exposed increases exposure!
    if (this.options.police && !isSelfToss) {
      const scanningCop = this.vehicles.find((v) => v.spec.isPolice && v.inScanZone && !v.resolved);
      if (scanningCop) {
        const hidden = this.crouched || this.street.isPointHiddenFromPolice(scanningCop.mesh.group.position, this.lastHeadPos);
        if (!hidden) {
          scanningCop.exposure += 0.35;
          if (scanningCop.exposure >= 1.0) {
            this._triggerPoliceSpotted(scanningCop, '🚔 ¡Te vio el patrullero lanzando!');
          }
        }
      }
    }

    const item = this.tomatoes.spawnTomato(origin, velocity, angularVelocity, {
      ...meta,
      isSelfToss,
      projectileType
    });
    sound.playTomatoWhoosh(isSelfToss ? 0.25 : item.force01);
    this.spatialAudio?.playWhoosh?.(origin, isSelfToss ? 0.4 : 0.7 + item.force01 * 1.4);
    if (!isSelfToss) {
      this.lastThrow = {
        speedKmh: Math.round(item.launchSpeed * 3.6),
        forcePct: Math.round(item.force01 * 100),
        kind: 'tomato',
        projectileType,
        projectileIcon: projSpec.icon,
        wasQuickTap: Boolean(meta.wasQuickTap)
      };
    }
    if (this.isThrowMode() && meta.wasQuickTap && !this.quickTapTipShown) {
      this.quickTapTipShown = true;
      this.setBanner('💡 Mantené agarre/gatillo, mové el brazo y soltá para lanzar con tu fuerza real', 4.5);
    }
    this._emitState();
    return { thrown: true, speed: item.launchSpeed, force01: item.force01, projectileType };
  }

  popTomatoForBat(headPos, headQuat, handOffsetSide = 0, handWorldPos = null) {
    if (!this.running || this.gameOver || !this.isBaseballMode()) return false;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(headQuat);
    fwd.y = 0;
    if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);

    const strikeZone = headPos
      .clone()
      .addScaledVector(fwd, 0.56)
      .addScaledVector(right, handOffsetSide * 0.14);
    strikeZone.y = Math.max(0.76, headPos.y - 0.34);

    let origin = strikeZone.clone();
    if (
      handWorldPos &&
      handWorldPos.y > headPos.y - 0.85 &&
      handWorldPos.distanceTo(headPos) < 1.1
    ) {
      origin.copy(handWorldPos);
    }

    const horiz = new THREE.Vector3(strikeZone.x - origin.x, 0, strikeZone.z - origin.z);
    if (horiz.length() > 0.42) horiz.setLength(0.42);
    const vel = new THREE.Vector3(
      horiz.x * 1.1 + fwd.x * 0.12,
      3.85,
      horiz.z * 1.1 + fwd.z * 0.12
    );
    const spin = new THREE.Vector3(3.2, 1.4, -2.2);
    const projectileType = this.consumeNextProjectile();
    this.tomatoes.spawnTomato(origin, vel, spin, { isSelfToss: true, force01: 0.22, projectileType });
    sound.playTomatoGrab();
    this._emitState();
    return true;
  }

  processBatSwing(batTracker, fallbackForwardDir, minSpeed = 1.45) {
    if (!this.running || this.gameOver || !this.isBaseballMode()) return null;

    // Check flying projectiles in strike zone (self-tossed or airborne!)
    for (const t of this.tomatoes.flying) {
      if (t.batCooldown > 0) continue;
      const spec = t.spec || PROJECTILES.tomato;
      const hit = batTracker.testSweptHit(t.pos, Math.max(0.09, spec.radius + 0.02), 0.15);
      if (!hit || hit.batSpeed < minSpeed) continue;

      const exit = computeBatExitVelocity(hit, fallbackForwardDir, 10.5, 34.5);
      exit.velocity.multiplyScalar(spec.batSpeedScale || 1.0);
      exit.exitSpeed = exit.velocity.length();
      this.tomatoes.applyBatHit(t, exit.velocity, exit.hitForce01, exit.sweetSpot);
      sound.playBatCrack(exit.hitForce01, exit.sweetSpot);
      this.spatialAudio?.playImpact?.('wood', t.pos, Math.max(0.5, exit.hitForce01));

      const label = exit.sweetSpot && exit.hitForce01 >= 0.7 ? '💥 ¡PLENO!' : '⚾ ¡BATEADO!';
      this.effects.spawnPopup(t.pos.clone(), label, exit.sweetSpot ? '#fde047' : spec.popupColor);
      this.lastThrow = {
        speedKmh: Math.round(exit.exitSpeed * 3.6),
        forcePct: Math.round(exit.hitForce01 * 100),
        kind: 'bat-tomato',
        projectileType: t.projectileType,
        projectileIcon: spec.icon,
        sweetSpot: exit.sweetSpot
      };
      this._emitState();
      return {
        hit: true,
        kind: 'tomato',
        projectileType: t.projectileType,
        force01: exit.hitForce01,
        sweetSpot: exit.sweetSpot,
        exitSpeed: exit.exitSpeed
      };
    }

    // Bat swing self-defense against pedestrians on Puente Illia
    if (this.street?.pedestrians?.active) {
      for (const p of this.street.pedestrians.pedestrians) {
        if (p.state === 'ko' || p.batHitCooldown > 0) continue;
        const pPos = p.mesh.group.position;
        _vPedHead.set(pPos.x, pPos.y + 1.48, pPos.z);
        _vPedTorso.set(pPos.x, pPos.y + 0.95, pPos.z);
        const headHit = batTracker.testSweptHit(_vPedHead, 0.32, 0.14);
        const torsoHit = batTracker.testSweptHit(_vPedTorso, 0.44, 0.14);
        const hit =
          headHit && headHit.batSpeed >= minSpeed
            ? headHit
            : torsoHit && torsoHit.batSpeed >= minSpeed
              ? torsoHit
              : null;
        if (!hit) continue;

        const headshot = Boolean(headHit && headHit.batSpeed >= minSpeed && hit === headHit);
        p.batHitCooldown = 0.38;
        sound.playBatCrack(hit.force01, hit.sweetSpot);
        this.spatialAudio?.playImpact?.('wood', hit.contactPoint, Math.max(0.5, hit.force01));
        this._handlePedestrianHit({
          pedestrian: p,
          worldPos: hit.contactPoint.clone(),
          impactSpeed: hit.batSpeed,
          intensity01: hit.force01,
          force01: hit.force01,
          source: 'bat',
          sweetSpot: hit.sweetSpot,
          headshot
        });
        return {
          hit: true,
          kind: 'pedestrian',
          force01: hit.force01,
          sweetSpot: hit.sweetSpot
        };
      }
    }

    return null;
  }

  calibrateStandingHeight(headY, announce = false) {
    if (headY > 0.75 && headY < 2.3) {
      this.standingY = headY;
      this.standingCalibrated = true;
      if (announce) {
        this.setBanner(`📏 Altura de pie fijada (${headY.toFixed(2)}m) · Agachate por debajo para esconderte`, 3.5);
        sound.playCalibrateBeep(true);
        this._emitState();
      }
      return true;
    }
    return false;
  }

  startCalibration(currentHeadY) {
    if (currentHeadY > 0.75 && currentHeadY < 2.3) {
      this.standingY = currentHeadY;
      this.standingCalibrated = true;
    }
    if (!this.street.isMR) {
      this.setBanner(`📏 Altura de pie calibrada (${this.standingY.toFixed(2)}m) · El piso permanece fijo`, 3.5);
      sound.playCalibrateBeep(true);
      this._emitState();
      return;
    }
    this.calStep = 1;
    this.calPointA = null;
    this.street.setCalibrating(true, null);
    this.setBanner('CALIBRAR 1/2: Apuntá al extremo IZQUIERDO de tu calle y dispará (stick ajusta altura)', 15);
    sound.playCalibrateBeep(false);
    this._emitState();
  }

  handleCalibrationClick(rayOrigin, rayDir) {
    let hitPoint;
    if (rayDir.y < -0.05) {
      const planeY = this.calStep === 2 && this.calPointA ? this.calPointA.y : this.street.origin.y;
      const t = (planeY - rayOrigin.y) / rayDir.y;
      const clampedT = THREE.MathUtils.clamp(t, 6, 35);
      hitPoint = rayOrigin.clone().addScaledVector(rayDir, clampedT);
    } else {
      hitPoint = rayOrigin.clone().addScaledVector(rayDir, 15);
      hitPoint.y = this.street.origin.y;
    }

    if (this.calStep === 1) {
      this.calPointA = hitPoint;
      this.calStep = 2;
      this.street.setCalibrating(true, this.calPointA);
      this.setBanner('CALIBRAR 2/2: Ahora apuntá al extremo DERECHO de tu calle y dispará', 15);
      sound.playCalibrateBeep(false);
    } else if (this.calStep === 2) {
      this.street.setFromTwoPoints(this.calPointA, hitPoint);
      this.calStep = 0;
      this.calPointA = null;
      this.street.setCalibrating(false);
      this.setBanner('¡Calle calibrada! (Usá el stick para ajuste fino)', 3.5);
      sound.playCalibrateBeep(true);
    }
    this._emitState();
  }

  setBanner(text, seconds = 2.5) {
    this.banner = text;
    this.bannerTimer = seconds;
  }

  _disposeVehicleSplats(v) {
    if (!v.splatMats) return;
    for (const mat of v.splatMats) {
      mat.dispose();
    }
    v.splatMats.length = 0;
  }

  clearVehicles() {
    for (const v of this.vehicles) {
      this._disposeVehicleSplats(v);
      this.vehiclesGroup.remove(v.mesh.group);
    }
    this.vehicles = [];
    this.tomatoes.clear();
  }

  getHitMeshes() {
    return this.vehicles.map((v) => v.mesh.hitMesh);
  }

  handleShot(raycaster) {
    if (this.calStep > 0) {
      this.handleCalibrationClick(raycaster.ray.origin, raycaster.ray.direction);
      return { hit: true, calibrated: true };
    }

    // Check 3D HUD buttons first
    const hudBtns = this.hud.getInteractiveMeshes();
    if (hudBtns.length > 0) {
      const uiHits = raycaster.intersectObjects(hudBtns, false);
      if (uiHits.length > 0) {
        const action = uiHits[0].object.userData.hudAction;
        this._handleHudAction(action);
        return { hit: true, ui: true };
      }
    }

    return { hit: false };
  }

  _destroyVehicle(idx, pos, pts, color, big, tag = '') {
    const v = this.vehicles[idx];
    if (!v) return;
    this._disposeVehicleSplats(v);
    this.score += pts;
    sound.playExplosion(big);
    this.effects.spawnExplosion(pos, v.spec.color, big ? 28 : 18);
    this.effects.spawnPopup(pos, tag ? `+${pts} ${tag}` : `+${pts}`, color);
    this.vehiclesGroup.remove(v.mesh.group);
    this.vehicles.splice(idx, 1);
    this._emitState();
  }

  _advanceRoundIfNeeded() {
    this.targetsInRound += 1;
    const needed = 5 + this.round * 2;
    if (this.targetsInRound >= needed) {
      this.targetsInRound = 0;
      this.round += 1;
      sound.playRoundUp();
      const policeNote = this.options.police ? ' · ¡Ojo con la policía!' : '';
      const msg =
        this.mode === 'baseball'
          ? `⚾ ¡RONDA ${this.round}! Más tráfico para tus batazos${policeNote}`
          : this.mode === 'chaos'
            ? `💥 ¡RONDA ${this.round}! Tráfico frenético${policeNote}`
            : this.mode === 'red-only'
              ? `🎯 ¡RONDA ${this.round}! Autos rojos más rápidos${policeNote}`
              : `🍅 ¡RONDA ${this.round}! Tráfico más rápido${policeNote}`;
      this.setBanner(msg, 3.0);
    }
  }

  _triggerPoliceSpotted(v, reason) {
    v.resolved = true;
    this.combo = 0;
    this.lives = Math.max(0, this.lives - 1);
    this.policeDanger = 1;
    sound.playSpotted();
    this.effects.spawnPopup(v.mesh.group.position.clone(), '¡TE VIERON!', '#ff4d6d');
    this.setBanner(reason, 2.8);
    if (this.hasLives && this.lives <= 0) this._endGame('🚔 ¡Te atrapó la policía!');
    this._emitState();
  }

  _endGame(reason = '') {
    this.gameOver = true;
    this.gameOverReason = reason || 'Fin de la partida';
    this.setBanner(`${this.gameOverReason} · ${this.score} pts`, 99);
    this._emitState();
  }

  _handleHudAction(action) {
    if (!action) return;
    if (action.startsWith('mode:')) {
      this.setMode(action.slice(5));
    } else if (action === 'opt:police') {
      this.setOptions({ police: !this.options.police });
    } else if (action === 'opt:arsenal') {
      this.setOptions({ arsenal: this.options.arsenal === 'mixed' ? 'tomatoes' : 'mixed' });
    } else if (action === 'action:calibrate') {
      this.startCalibration(this.standingY);
    } else if (action === 'action:restart') {
      this.start(this.mode);
    }
  }

  _pickVehicleType() {
    const r = Math.random();
    const policeChance = !this.options.police
      ? 0
      : this.mode === 'classic'
        ? Math.min(0.32, 0.18 + (this.round - 1) * 0.025)
        : this.mode === 'red-only'
          ? Math.min(0.28, 0.16 + (this.round - 1) * 0.02)
          : this.mode === 'chaos'
            ? Math.min(0.22, 0.13 + (this.round - 1) * 0.018)
            : Math.min(0.20, 0.12 + (this.round - 1) * 0.015);

    if (r < policeChance) return 'police';

    if (this.mode === 'red-only') {
      const p = Math.random();
      if (p < 0.07) return 'goldBonus';
      if (p < 0.30) return 'redSedan';
      if (p < 0.44) return 'redSport';
      if (p < 0.58) return 'blueSedan';
      if (p < 0.72) return 'whiteSedan';
      if (p < 0.84) return 'greenSedan';
      if (p < 0.93) return 'taxi';
      return 'truck';
    }

    const pool = ['redSedan', 'redSport', 'blueSedan', 'whiteSedan', 'greenSedan', 'taxi', 'truck', 'goldBonus'];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  _spawnVehicle() {
    const typeKey = this._pickVehicleType();
    const travelDir = Math.random() < 0.5 ? 1 : -1;
    const laneSign = travelDir === 1 ? 1 : -1;

    // Avoid spawning overlapping a car in the same lane (generous bumper clearance)
    const startAlong = -travelDir * this.street.halfLength;
    const crowded = this.vehicles.some(
      (v) => v.laneSign === laneSign && Math.abs(v.along - startAlong) < 12.5
    );
    if (crowded) return;

    const mesh = createVehicleMesh(typeKey);
    const [minS, maxS] = mesh.spec.speedRange;
    const modeSpeedScale = this.mode === 'chaos' ? 1.12 : 1.0;
    const speedBoost = (1 + (this.round - 1) * 0.08) * modeSpeedScale;
    const desiredSpeed = (minS + Math.random() * (maxS - minS)) * speedBoost;
    const halfLen = mesh.spec.kind === 'truck' ? 3.55 : 2.35;

    mesh.group.quaternion.copy(this.street.getHeadingQuaternion(travelDir));
    this.street.streetToWorld(startAlong, laneSign, 0, mesh.group.position);
    this.vehiclesGroup.add(mesh.group);

    this.vehicles.push({
      mesh,
      spec: mesh.spec,
      along: startAlong,
      travelDir,
      laneSign,
      speed: desiredSpeed,
      desiredSpeed,
      halfLen,
      inScanZone: false,
      scanAnnounced: false,
      exposure: 0,
      resolved: false,
      tomatoHits: 0,
      wobble: 0,
      latOffset: 0,
      latVel: 0,
      swerveState: 'normal',
      swerveTimer: 0,
      swerveDir: 0,
      swerveStyle: 'none',
      swerveYaw: 0,
      swerveYawVel: 0,
      crashTimer: 0,
      explodeFuse: 0,
      suspY: 0,
      suspVel: 0,
      dentRoll: 0,
      crashPitch: 0,
      wetTimer: 0,
      wetDripAcc: 0,
      smokeTimer: 0,
      smokeAcc: 0,
      tireSmokeAcc: 0,
      wiperTimer: 0,
      wipers: null,
      drips: [],
      lastHitType: null,
      splatMats: []
    });
  }

  _triggerVehicleSwerve(v, projectileType, momentum = 2.5) {
    if (v.swerveState === 'crashed') return;
    const crossToOtherLane = Math.random() < 0.65;
    const latDir = crossToOtherLane ? -v.laneSign : v.laneSign;
    v.swerveState = 'swerving';
    v.swerveDir = latDir;

    if (projectileType === 'egg') {
      v.swerveStyle = 'blind';
      v.latVel = latDir * (4.4 + Math.random() * 2.0);
      v.swerveYawVel = -latDir * v.travelDir * 0.85;
      v.swerveTimer = 2.6;
    } else if (projectileType === 'balloon') {
      v.swerveStyle = 'hydroplane';
      v.latVel = latDir * (5.2 + Math.random() * 2.2);
      v.swerveYawVel = -latDir * v.travelDir * 1.15;
      v.swerveTimer = 3.1;
    } else if (projectileType === 'watermelon') {
      v.swerveStyle = 'heavy';
      v.latVel = latDir * (5.8 + Math.min(2.4, momentum * 0.08));
      v.swerveYawVel = -latDir * v.travelDir * 1.35;
      v.swerveTimer = 2.3;
      v.speed *= 0.72;
    } else {
      v.swerveStyle = 'normal';
      v.latVel = latDir * (4.2 + Math.random() * 2.0);
      v.swerveYawVel = -latDir * v.travelDir * 0.75;
      v.swerveTimer = 2.2;
    }
  }

  _triggerVehicleCrash(v, other = null, isCurb = false) {
    if (v.swerveState === 'crashed') return;
    v.swerveState = 'crashed';
    v.crashTimer = isCurb ? 3.8 : 4.2;
    v.latVel = 0;
    v.swerveYawVel = 0;
    v.speed *= 0.25;
    v.crashPitch = 0.14;
    v.smokeTimer = Math.max(v.smokeTimer, isCurb ? 3.8 : 4.2);
    v.suspVel -= 4.2;
    v.swerveYaw += (Math.random() < 0.5 ? 1 : -1) * 0.45;

    const impactPos = other
      ? v.mesh.group.position.clone().lerp(other.mesh.group.position, 0.5)
      : v.mesh.group.position.clone();

    sound.playCarCrash(isCurb ? 0.75 : 0.9);
    if (!isCurb) sound.playCarHorn();
    this.spatialAudio?.playVehicle?.('crash', impactPos);
    if (!isCurb) this.spatialAudio?.playVehicle?.('horn', impactPos);

    this.effects.spawnExplosion(impactPos, isCurb ? 0xf59e0b : 0xff9f1c, isCurb ? 14 : 20);
    this.effects.spawnSmoke(impactPos, 0x94a3b8, 4);

    this.combo += 1;
    const mult = Math.min(8, 1 + Math.floor((this.combo - 1) / 2));
    const baseCrash = isCurb ? 180 : 250;
    const pts = baseCrash * mult;
    this.score += pts;
    const label = isCurb
      ? '💥 ¡CONTRA EL CORDÓN!'
      : other && other.swerveState !== 'normal'
        ? '💥 ¡CHOQUE EN CADENA!'
        : '💥 ¡CHOQUE!';
    this.effects.spawnPopup(impactPos, `+${pts} ${label}`, '#fb923c');

    if (other && other.swerveState !== 'crashed' && !other.spec.isPolice) {
      if (other.travelDir !== v.travelDir || Math.abs(v.latVel) > 4.2) {
        other.swerveState = 'crashed';
        other.crashTimer = 4.0;
        other.latVel = 0;
        other.swerveYawVel = 0;
        other.speed *= 0.25;
        other.crashPitch = -0.12;
        other.swerveYaw += (Math.random() < 0.5 ? 1 : -1) * 0.4;
        other.smokeTimer = Math.max(other.smokeTimer, 4.0);
        other.suspVel -= 3.8;
      } else {
        this._triggerVehicleSwerve(other, 'tomato', 4.0);
      }
    }
    this._emitState();
  }

  _handleTomatoVehicleHit(info) {
    const {
      vehicle: v,
      vehicleIndex,
      localHit,
      localNormal,
      worldPos,
      intensity01,
      travelDist,
      force01,
      impactSpeed,
      momentum = 2.5,
      isRoofDrop,
      batted,
      sweetSpot,
      projectileType = 'tomato'
    } = info;
    const projSpec = PROJECTILES[projectileType] || PROJECTILES.tomato;
    sound.playProjectileImpact(projectileType, intensity01, true);
    this.spatialAudio?.playImpact?.(
      projectileType === 'watermelon' ? 'wood' : 'splat',
      worldPos,
      Math.max(0.45, intensity01)
    );

    if (v.spec.isPolice) {
      if (!v.resolved && this.options.police) {
        this._triggerPoliceSpotted(
          v,
          batted ? '🚔 ¡Le bateaste un proyectil a la policía!' : '🚔 ¡Le tiraste un proyectil a la policía!'
        );
      }
      return;
    }

    // Visual impact reaction on every non-police vehicle (splats, wipers, wet drips, watermelon dent/smoke)
    applyVehicleImpactVisual(v, projectileType, localHit, localNormal, intensity01);
    v.suspVel = (v.suspVel || 0) - THREE.MathUtils.clamp(momentum * 0.14, 0.8, 5.2);

    if (this.mode === 'red-only' && !v.spec.isRed && !v.spec.isBonus) {
      v.wobble = 0.68;
      sound.playCarHorn();
      sound.playWrong();
      this.spatialAudio?.playVehicle?.('horn', worldPos);
      this.spatialAudio?.playUi?.('error', worldPos);
      this.combo = 0;
      this.lives = Math.max(0, this.lives - 1);
      this.effects.spawnPopup(worldPos, '❌ ¡CIVIL!', '#fb7185');
      this.setBanner('🎯 ¡Solo autos ROJOS! No toques civiles (-1 vida)', 2.4);
      if (this.lives <= 0) this._endGame('🎯 ¡Tocaste demasiados civiles!');
      this._emitState();
      return;
    }

    if (this.mode === 'chaos') {
      if (v.spec.isRed || v.spec.isBonus) {
        if (v.explodeFuse > 0) {
          this._destroyVehicle(vehicleIndex, worldPos, 0, '#fde047', true, '🔥 ¡BOOM!');
          return;
        }
        this.combo += 1;
        const mult = Math.min(8, 1 + Math.floor((this.combo - 1) / 2));
        let bonus = 0;
        let tag = projSpec.tag || '🔥 ¡BOOM!';
        if (batted) {
          bonus += sweetSpot ? 200 : 120;
          tag = sweetSpot && (travelDist >= 16 || force01 >= 0.72) ? '¡JONRÓN!' : '¡BATEADO!';
        } else if (isRoofDrop) {
          bonus += 60;
        } else if (travelDist >= 17.5) {
          bonus += 50;
        } else if (force01 >= 0.74 || impactSpeed >= 18) {
          bonus += 40;
        }
        const pts = Math.round(v.spec.points * projSpec.scoreMult) * mult + bonus;
        this.score += pts;
        const color = batted ? '#fde047' : v.spec.isBonus ? '#fde047' : projSpec.popupColor;
        this.effects.spawnPopup(worldPos, `+${pts} ${tag}`, color);
        v.wobble = 1.0;
        v.explodeFuse = 0.36;
        this._advanceRoundIfNeeded();
        this._emitState();
        return;
      }

      // Non-red, non-gold vehicles in Chaos: honk, screech, show projectile reaction, and swerve into crashes!
      v.tomatoHits += 1;
      sound.playCarHorn();
      sound.playTireScreech(0.55);
      this.spatialAudio?.playVehicle?.('horn', worldPos);
      this.spatialAudio?.playVehicle?.('brakes', worldPos);
      v.wobble = THREE.MathUtils.clamp((batted ? 0.9 : 0.6) + intensity01 * 0.4 + projSpec.wobbleBonus, 0.35, 1.3);

      this.combo += 1;
      const mult = Math.min(8, 1 + Math.floor((this.combo - 1) / 2));
      let bonus = 0;
      let tag = projSpec.tag;
      if (batted) {
        bonus += sweetSpot ? 200 : 120;
        tag = sweetSpot && (travelDist >= 16 || force01 >= 0.72) ? '¡JONRÓN!' : '¡BATEADO!';
      } else if (isRoofDrop) {
        bonus += 60;
      } else if (travelDist >= 17.5) {
        bonus += 50;
      } else if (force01 >= 0.74 || impactSpeed >= 18) {
        bonus += 40;
      }
      if (!tag) {
        tag =
          projectileType === 'egg'
            ? '🥚 ¡CIEGO!'
            : projectileType === 'balloon'
              ? '🎈 ¡EMPAPADO!'
              : projectileType === 'watermelon'
                ? '🍉 ¡ABOLLADO!'
                : '🍅 ¡VOLANTAZO!';
      }
      const pts = Math.round((v.tomatoHits === 1 ? v.spec.points : 70) * projSpec.scoreMult) * mult + bonus;
      this.score += pts;
      this.effects.spawnPopup(worldPos, `+${pts} ${tag}`, batted ? '#fde047' : projSpec.popupColor);
      this._triggerVehicleSwerve(v, projectileType, momentum);
      if (v.tomatoHits === 1) {
        this._advanceRoundIfNeeded();
      }
      this._emitState();
      return;
    }

    v.tomatoHits += 1;
    v.wobble = THREE.MathUtils.clamp((batted ? 0.85 : 0.55) + intensity01 * 0.45 + projSpec.wobbleBonus, 0.25, 1.2);
    if (v.tomatoHits === 1) {
      sound.playCarHorn();
      this.spatialAudio?.playVehicle?.('horn', worldPos);
    }

    this.combo += 1;
    const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
    const baseRaw = v.tomatoHits === 1 ? v.spec.points : 70;
    const basePts = Math.round(baseRaw * projSpec.scoreMult);
    let bonus = 0;
    let tag = projSpec.tag;

    if (batted) {
      bonus += sweetSpot ? 200 : 120;
      tag = sweetSpot && (travelDist >= 16 || force01 >= 0.72) ? '¡JONRÓN!' : '¡BATEADO!';
    } else if (isRoofDrop) {
      bonus += 60;
      tag = tag || '¡DESDE ARRIBA!';
    } else if (travelDist >= 17.5) {
      bonus += 50;
      tag = tag || '¡LEJOS!';
    } else if (force01 >= 0.74 || impactSpeed >= 18) {
      bonus += 40;
      tag = tag || '¡POTENTE!';
    } else if (v.tomatoHits >= 2 && !tag) {
      tag = `¡x${v.tomatoHits} SPLAT!`;
    }

    const pts = basePts * mult + bonus;
    this.score += pts;
    const color = batted ? '#fde047' : v.spec.isBonus ? '#fde047' : tag ? projSpec.popupColor : '#ff6b6b';
    this.effects.spawnPopup(worldPos, tag ? `+${pts} ${tag}` : `+${pts}`, color);

    if (v.tomatoHits === 1) {
      this._advanceRoundIfNeeded();
    }
    this._emitState();
  }

  _handlePedestrianHit(info) {
    const res = this.street?.pedestrians?.reactHit?.(info.pedestrian, info);
    if (!res || res.outcome === 'ignored') return;

    if (info.source !== 'bat') {
      sound.playProjectileImpact(info.projectileType || 'tomato', Math.max(0.45, info.intensity01 || 0.5), false);
      this.spatialAudio?.playImpact?.('splat', info.worldPos, 0.75);
    }

    if (res.outcome === 'provoked') {
      sound.playPedestrianShout();
      sound.playWrong();
      this.spatialAudio?.playUi?.('error', info.worldPos);
      this.combo = 0;
      this.effects.spawnPopup(info.worldPos, res.shout || '¡EY, QUÉ HACÉS?!', '#fb923c');
      this.setBanner('😠 ¡Enojaste a un peatón! Viene a pegarte · ¡Tirale cosas para noquearlo!', 3.2);
    } else if (res.outcome === 'ko') {
      sound.playPedestrianKO();
      this.spatialAudio?.playImpact?.('wood', info.worldPos, 0.9);
      this.effects.spawnPopup(info.worldPos, '💫 ¡NOQUEADO!', '#38bdf8');
      this.setBanner('💫 ¡Peatón noqueado en defensa propia! Seguí apuntando a los autos', 2.4);
    } else {
      this.effects.spawnPopup(info.worldPos, res.headshot ? '💥 ¡EN LA CARA!' : '🍅 ¡TOMÁ!', '#fde047');
    }
    this._emitState();
  }

  _handlePedestrianPunch({ worldPos, damage = 1 }) {
    if (!this.running || this.gameOver) return;
    this.hasLives = true;
    if (this.lives > 3) this.lives = 3;
    this.combo = 0;
    this.lives = Math.max(0, this.lives - damage);
    this.damageFlash = 1.0;

    sound.playPlayerPunched();
    this.spatialAudio?.playImpact?.('wood', worldPos, 0.95);
    this.effects.spawnPopup(worldPos, '👊 -1 VIDA', '#ff2b4a');
    this.onPlayerDamaged?.({ source: 'pedestrian', lives: this.lives, worldPos });

    if (this.lives <= 0) {
      this._endGame('🥊 ¡Te noqueó un peatón!');
    } else {
      this.setBanner(
        `👊 ¡Te pegó un peatón! (${this.lives} ${this.lives === 1 ? 'vida' : 'vidas'}) ¡Tirale cosas para noquearlo!`,
        3.0
      );
    }
    this._emitState();
  }

  _handlePedestrianWhiff({ worldPos }) {
    sound.playTomatoWhoosh(0.42);
    this.effects.spawnPopup(worldPos, '💨 ¡ESQUIVADO!', '#4ade80');
  }

  _handleTomatoGroundHit({ intensity01, worldPos, projectileType = 'tomato' }) {
    sound.playProjectileImpact(projectileType, intensity01 * 0.75, false);
    if (worldPos) {
      this.spatialAudio?.playImpact?.('splat', worldPos, Math.max(0.25, intensity01 * 0.75));
    }
    if (this.mode !== 'chaos' && this.combo > 0) {
      this.combo = 0;
      this._emitState();
    }
  }

  update(dt, headPos, isXR, desktopCrouch, headQuat = null) {
    this.elapsed += dt;
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.1);
    this.effects.update(dt);
    this._syncCrateVisibility();

    if (this.street?.pedestrians?.active) {
      this.street.pedestrians.update(dt, headPos, {
        canAttack: this.running && !this.gameOver,
        onWindup: () => sound.playPedestrianPunchWindup(),
        onPunch: (info) => this._handlePedestrianPunch(info),
        onWhiff: (info) => this._handlePedestrianWhiff(info)
      });
      const threat = this.street.pedestrians.getThreatSummary(headPos);
      this.angryPedestrianCount = threat.angryCount;
      this.pedestrianThreat = THREE.MathUtils.lerp(
        this.pedestrianThreat,
        threat.maxThreat01,
        Math.min(1, dt * 8)
      );
    } else {
      this.angryPedestrianCount = 0;
      this.pedestrianThreat = 0;
    }
    if (headPos) this.lastHeadPos.copy(headPos);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0 && !this.gameOver && this.calStep === 0) {
        this.banner = '';
      }
    }

    // Track real 6DoF crouch in Quest 3 + wall-height cover (works standing or seated!)
    if (isXR) {
      if (!this.standingCalibrated && headPos.y > 0.5 && headPos.y < 2.25) {
        this.standingY = Math.max(1.22, headPos.y);
        this.standingCalibrated = true;
      } else if (headPos.y > this.standingY && headPos.y < 2.25) {
        this.standingY = THREE.MathUtils.lerp(this.standingY, headPos.y, 0.04);
      }
      const dropCrouch = this.standingCalibrated && headPos.y > 0.28 && headPos.y < this.standingY - 0.22;
      const wallHeightCrouch = !this.street.isMR && !this.street.isSharedMap && headPos.y > 0.28 && headPos.y <= 1.04;
      this.crouched = dropCrouch || wallHeightCrouch;
    } else {
      this.crouched = desktopCrouch;
    }

    if (!this.running || this.gameOver) {
      this.tomatoes.update(dt, { groundY: this.street.origin.y });
      this.policeDanger = Math.max(0, this.policeDanger - dt * 1.5);
      this.hud.update(this.getState());
      return;
    }

    // Spawn vehicles
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this._spawnVehicle();
      const baseInterval =
        this.mode === 'chaos'
          ? Math.max(0.38, 1.02 - (this.round - 1) * 0.09)
          : Math.max(0.55, 1.45 - (this.round - 1) * 0.11);
      this.spawnTimer = baseInterval * (0.7 + Math.random() * 0.6);
    }

    let maxPoliceProx = 0;
    let maxDanger = 0;
    let closestPolicePos = null;
    let anyCopScanning = false;
    let anyCopCovered = false;

    // Same-lane traffic spacing (car-following + hard bumper guard so fast cars never overlap slow ones)
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.swerveState === 'crashed') {
        v.speed = Math.max(0, v.speed - 14 * dt);
        v.along += v.travelDir * v.speed * dt;
        continue;
      }

      let nearestGap = Infinity;
      let leader = null;
      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const other = this.vehicles[j];
        if (other.swerveState === 'crashed' && Math.abs(other.latOffset) > 1.4) continue;
        if (other.laneSign !== v.laneSign || other.travelDir !== v.travelDir) continue;
        const forwardDist = (other.along - v.along) * v.travelDir;
        if (forwardDist > 0) {
          const bumperGap = forwardDist - (v.halfLen + other.halfLen);
          if (bumperGap < nearestGap) {
            nearestGap = bumperGap;
            leader = other;
          }
        }
      }

      const safeGap = 3.2;
      const brakeZone = 9.5;
      const patrolCruiseCap =
        this.options.police && v.spec.isPolice && Math.abs(v.along) < 14.5 && !v.resolved ? 4.6 : v.desiredSpeed;
      if (leader && nearestGap < brakeZone) {
        const t = THREE.MathUtils.clamp((nearestGap - safeGap) / (brakeZone - safeGap), 0, 1);
        const targetSpeed = Math.min(patrolCruiseCap, leader.speed * (0.72 + 0.28 * t));
        v.speed = THREE.MathUtils.lerp(v.speed, Math.max(0, targetSpeed), Math.min(1, dt * 8));
      } else {
        v.speed = THREE.MathUtils.lerp(v.speed, patrolCruiseCap, Math.min(1, dt * 3));
      }

      v.along += v.travelDir * v.speed * dt;

      // Hard clamp behind leader bumper to guarantee zero clipping
      if (leader) {
        const minCenterDist = v.halfLen + leader.halfLen + 1.8;
        const maxAlong = leader.along - v.travelDir * minCenterDist;
        if ((v.along - maxAlong) * v.travelDir > 0) {
          v.along = maxAlong;
          v.speed = Math.min(v.speed, leader.speed);
        }
      }
    }

    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];

      // Delayed explosion fuse for red/gold Chaos cars so splat/impact is visible first
      if (v.explodeFuse > 0) {
        v.explodeFuse -= dt;
        if (Math.random() < 0.45) {
          this.effects.spawnSmoke(v.mesh.group.position, 0xfbbf24, 1);
        }
        if (v.explodeFuse <= 0) {
          this._destroyVehicle(i, v.mesh.group.position.clone(), 0, '#fde047', true);
          continue;
        }
      }

      // Swerve & crash physics
      if (v.swerveState === 'swerving') {
        v.swerveTimer -= dt;
        if (v.swerveStyle === 'blind') {
          v.latVel += Math.sin(this.elapsed * 9 + v.along) * 7.5 * dt;
        }
        v.latOffset += v.latVel * dt;
        v.swerveYaw += v.swerveYawVel * dt;

        const latDrag = v.swerveStyle === 'hydroplane' ? 0.55 : 1.35;
        v.latVel *= Math.exp(-latDrag * dt);
        v.swerveYawVel *= Math.exp(-1.5 * dt);

        v.tireSmokeAcc += dt;
        if (v.tireSmokeAcc >= 0.09) {
          v.tireSmokeAcc = 0;
          this.effects.spawnSmoke(v.mesh.group.position, 0xcbd5e1, 1);
        }

        const latA = v.laneSign * this.street.laneOffset + v.latOffset;
        for (let j = 0; j < this.vehicles.length; j++) {
          if (j === i) continue;
          const other = this.vehicles[j];
          if (other.explodeFuse > 0) continue;
          const latB = other.laneSign * this.street.laneOffset + other.latOffset;
          if (
            Math.abs(v.along - other.along) < (v.halfLen + other.halfLen) * 0.88 &&
            Math.abs(latA - latB) < 1.85
          ) {
            this._triggerVehicleCrash(v, other, false);
            break;
          }
        }

        if (v.swerveState === 'swerving') {
          const maxLat = this.street.laneOffset + 2.35;
          if (Math.abs(latA) > maxLat) {
            v.latOffset = Math.sign(latA) * maxLat - v.laneSign * this.street.laneOffset;
            this._triggerVehicleCrash(v, null, true);
          } else if (v.swerveTimer <= 0) {
            v.swerveState = 'normal';
            v.latVel = 0;
            v.swerveYawVel = 0;
          }
        }
      } else if (v.swerveState === 'normal' && Math.abs(v.swerveYaw) > 0.002) {
        v.swerveYaw = THREE.MathUtils.lerp(v.swerveYaw, 0, Math.min(1, dt * 2.5));
      } else if (v.swerveState === 'crashed') {
        v.crashTimer -= dt;
        if (v.crashTimer <= 0.7 && v.crashTimer > 0) {
          v.mesh.group.scale.setScalar(Math.max(0.05, v.crashTimer / 0.7));
        }
        if (v.crashTimer <= 0) {
          this._disposeVehicleSplats(v);
          this.vehiclesGroup.remove(v.mesh.group);
          this.vehicles.splice(i, 1);
          continue;
        }
      }

      this.street.streetToWorld(v.along, v.laneSign, 0, v.mesh.group.position);
      if (Math.abs(v.latOffset) > 0.001) {
        v.mesh.group.position.addScaledVector(this.street.right, v.latOffset);
      }

      v.mesh.group.quaternion.copy(this.street.getHeadingQuaternion(v.travelDir));
      if (Math.abs(v.swerveYaw) > 0.001) {
        v.mesh.group.rotateY(v.swerveYaw);
      }

      // Spin wheels
      const wheelSpin = v.speed * dt * 2.5;
      for (const w of v.mesh.wheels) {
        w.rotation.x += wheelSpin;
      }

      // Spring-damper suspension + impact wobble + dent/crash tilt on bodyGroup (wheels stay grounded!)
      const springF = -48 * v.suspY - 7.5 * v.suspVel;
      v.suspVel += springF * dt;
      v.suspY = THREE.MathUtils.clamp(v.suspY + v.suspVel * dt, -0.22, 0.16);

      let tilt = 0;
      if (v.wobble > 0.001) {
        v.wobble = Math.max(0, v.wobble - dt * 2.8);
        tilt = Math.sin(this.elapsed * 34) * v.wobble * 0.14;
      }
      if (v.mesh.bodyGroup) {
        v.mesh.bodyGroup.position.y = v.suspY;
        v.mesh.bodyGroup.rotation.z = tilt + v.dentRoll;
        v.mesh.bodyGroup.rotation.x = v.crashPitch;
      }

      updateVehicleReactionVisuals(v, dt, this.elapsed);

      if (v.wetTimer > 0) {
        v.wetTimer = Math.max(0, v.wetTimer - dt);
        v.wetDripAcc += dt;
        if (v.wetDripAcc >= 0.11) {
          v.wetDripAcc = 0;
          this.effects.spawnWaterDrip(v.mesh.group.position);
        }
      }

      if (v.smokeTimer > 0) {
        v.smokeTimer = Math.max(0, v.smokeTimer - dt);
        v.smokeAcc += dt;
        if (v.smokeAcc >= 0.14) {
          v.smokeAcc = 0;
          const hp = v.mesh.hoodPos || [0, 1.1, 1.5];
          _vHood.set(hp[0], hp[1], hp[2]);
          v.mesh.group.localToWorld(_vHood);
          this.effects.spawnSmoke(_vHood, 0xe2e8f0, 1);
        }
      }

      // Police cruiser AI (active scan, slowdown, siren alert, and crouch detection)
      if (this.options.police && v.spec.isPolice && v.mesh.policeExtras) {
        const pe = v.mesh.policeExtras;
        const flash = Math.floor(this.elapsed * 9) % 2 === 0;
        pe.redMat.color.setHex(flash ? 0xff1e33 : 0x33050a);
        pe.blueMat.color.setHex(flash ? 0x051a33 : 0x2299ff);

        // Aim searchlight toward the balcony!
        pe.cone.lookAt(headPos);

        const distAlong = Math.abs(v.along);
        const prox = Math.max(0, 1 - distAlong / 26);
        if (prox > maxPoliceProx) {
          maxPoliceProx = prox;
          closestPolicePos = v.mesh.group.position;
        }

        const nowInScan = distAlong < 14.0;

        if (nowInScan && !v.resolved) {
          anyCopScanning = true;
          v.inScanZone = true;
          maxPoliceProx = Math.max(maxPoliceProx, 0.85);
          if (!v.scanAnnounced) {
            v.scanAnnounced = true;
            sound.playCalibrateBeep(false);
            this.setBanner('🚔 ¡PATRULLERO ESCANEANDO! ¡Agachate ya!', 3.2);
          }

          const hiddenBehindWall = this.street.isPointHiddenFromPolice(v.mesh.group.position, headPos);
          const safeFromCop = this.crouched || hiddenBehindWall;
          if (safeFromCop) {
            anyCopCovered = true;
            if (hiddenBehindWall) {
              pe.cone.lookAt(headPos.x, Math.max(headPos.y, 1.15), headPos.z);
            }
          }

          if (!safeFromCop) {
            const pulse = 0.34 + 0.16 * Math.abs(Math.sin(this.elapsed * 12));
            pe.coneMat.opacity = pulse;
            pe.coneMat.color.setHex(0xff2b4a);
            v.exposure += dt * (0.88 + this.round * 0.08);
            if (v.exposure > maxDanger) maxDanger = v.exposure;
            if (v.exposure >= 1.0) {
              this._triggerPoliceSpotted(v, '🚔 ¡Te vio el patrullero! Agachate más rápido');
            }
          } else {
            pe.coneMat.opacity = 0.18;
            pe.coneMat.color.setHex(0x4ade80);
            v.exposure = Math.max(0, v.exposure - dt * 0.9);
            if (v.exposure > maxDanger) maxDanger = v.exposure;
          }
        } else {
          // Passed scan zone safely while crouched!
          if (v.inScanZone && !v.resolved) {
            v.resolved = true;
            this.score += 150;
            sound.playStealthOk();
            this.effects.spawnPopup(v.mesh.group.position.clone(), '+150 SIGILO', '#4ade80');
            this.setBanner('🛡️ ¡Bien escondido! +150 pts', 2.0);
            this._emitState();
          }
          v.inScanZone = false;
          pe.coneMat.opacity = 0.16;
          pe.coneMat.color.setHex(0x7ab8ff);
        }
      }

      // Remove vehicles that left the block
      if (Math.abs(v.along) > this.street.halfLength + 4) {
        this._disposeVehicleSplats(v);
        this.vehiclesGroup.remove(v.mesh.group);
        this.vehicles.splice(i, 1);
      }
    }

    // Step flying projectiles & continuous collision with vehicles, pedestrians & street
    this.tomatoes.update(dt, {
      vehicles: this.vehicles,
      pedestrians: this.street.pedestrians?.active ? this.street.pedestrians.pedestrians : [],
      groundY: this.street.origin.y,
      onVehicleHit: (info) => this._handleTomatoVehicleHit(info),
      onPedestrianHit: (info) => this._handlePedestrianHit(info),
      onGroundHit: (info) => this._handleTomatoGroundHit(info)
    });

    this.inCover = this.crouched || (anyCopScanning && anyCopCovered);

    this.policeDanger = this.options.police
      ? THREE.MathUtils.lerp(this.policeDanger, Math.min(1, maxDanger), 0.25)
      : Math.max(0, this.policeDanger - dt * 2.5);
    if (this.options.police && maxPoliceProx > 0.05) {
      sound.tickSiren(dt, maxPoliceProx);
      if (this.spatialAudio && closestPolicePos) {
        this._sirenCooldown -= dt;
        if (this._sirenCooldown <= 0) {
          this._sirenCooldown = 0.42;
          this.spatialAudio.playVehicle('siren', closestPolicePos);
        }
      }
    }

    this.hud.update(this.getState());
    this._emitState();
  }

  getState() {
    const nextSpec = PROJECTILES[this.nextProjectile] || PROJECTILES.tomato;
    return {
      mode: this.mode,
      modeLabel: MODES[this.mode].label,
      options: { ...this.options },
      hasLives: this.hasLives,
      nextProjectile: nextSpec.id,
      nextProjectileSpec: nextSpec,
      score: this.score,
      combo: this.combo,
      lives: this.lives,
      round: this.round,
      crouched: this.crouched || this.inCover,
      inCover: this.inCover,
      policeDanger: this.policeDanger,
      damageFlash: this.damageFlash,
      pedestrianThreat: this.pedestrianThreat,
      angryPedestrianCount: this.angryPedestrianCount,
      banner: this.banner,
      gameOver: this.gameOver,
      gameOverReason: this.gameOverReason,
      calStep: this.calStep,
      lastThrow: this.lastThrow
    };
  }

  _emitState() {
    if (this.onStateChange) this.onStateChange(this.getState());
  }
}
