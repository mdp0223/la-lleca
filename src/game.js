import * as THREE from 'three';
import { createVehicleMesh, EffectsManager } from './vehicles.js';
import { TomatoSystem, createTomatoCrateProp } from './tomatoes.js';
import { computeBatExitVelocity } from './baseball.js';
import { sound } from './audio.js';

export const MODES = {
  'red-only': {
    id: 'red-only',
    label: 'Solo Autos Rojos',
    shortDesc: 'Dispará a los autos rojos y dorados. No toques los demás.'
  },
  'police-stealth': {
    id: 'police-stealth',
    label: 'Esconderse de la Policía',
    shortDesc: 'Agachate de verdad cuando pasa un patrullero con el foco.'
  },
  chaos: {
    id: 'chaos',
    label: 'Caos / Combos',
    shortDesc: 'Reventá todo lo que pase por la calle y encadená combos.'
  },
  combined: {
    id: 'combined',
    label: 'Rondas Combinadas',
    shortDesc: 'Cazá autos rojos para subir de ronda mientras esquivás patrulleros.'
  },
  tomatoes: {
    id: 'tomatoes',
    label: 'Arrojar Tomates',
    shortDesc: 'Agarrá tomates con agarre o gatillo, mové el brazo y soltá para lanzarlos.'
  },
  baseball: {
    id: 'baseball',
    label: 'Bate Callejero',
    shortDesc: 'Toque rápido en el tomate para elevarlo y batealo hacia los autos.'
  }
};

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
    this.mode = 'combined';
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
    this.policeDanger = 0;
    this.banner = '';
    this.bannerTimer = 0;

    // Street MR calibration state: 0 = idle, 1 = waiting point A, 2 = waiting point B
    this.calStep = 0;
    this.calPointA = null;

    this.spawnTimer = 0.6;
    this.elapsed = 0;
    this.onStateChange = null;
  }

  start(modeId = this.mode) {
    if (MODES[modeId]) this.mode = modeId;
    this.clearVehicles();
    this.tomatoes.clear();
    this.score = 0;
    this.combo = 0;
    this.lives = 3;
    this.round = 1;
    this.targetsInRound = 0;
    this.gameOver = false;
    this.running = true;
    this.policeDanger = 0;
    this.spawnTimer = 0.4;
    this.calStep = 0;
    this.lastThrow = null;
    this.quickTapTipShown = false;
    this.street.setCalibrating(false);
    this._syncCrateVisibility();
    this.setBanner(MODES[this.mode].shortDesc, 4.8);
    this._emitState();
  }

  isTomatoMode() {
    return this.mode === 'tomatoes';
  }

  isBaseballMode() {
    return this.mode === 'baseball';
  }

  _syncCrateVisibility() {
    const show = this.running && (this.mode === 'tomatoes' || this.mode === 'baseball') && !this.street.isMR;
    this.tomatoCrate.visible = show;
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
    if (!this.running || this.gameOver || (!this.isTomatoMode() && !this.isBaseballMode())) {
      return { thrown: false };
    }
    const isSelfToss =
      Boolean(meta.isSelfToss) ||
      (this.isBaseballMode() && velocity.y > 1.2 && Math.hypot(velocity.x, velocity.z) < 4.8);
    const item = this.tomatoes.spawnTomato(origin, velocity, angularVelocity, { ...meta, isSelfToss });
    sound.playTomatoWhoosh(isSelfToss ? 0.25 : item.force01);
    if (!isSelfToss) {
      this.lastThrow = {
        speedKmh: Math.round(item.launchSpeed * 3.6),
        forcePct: Math.round(item.force01 * 100),
        kind: 'tomato',
        wasQuickTap: Boolean(meta.wasQuickTap)
      };
    }
    if (this.isTomatoMode() && meta.wasQuickTap && !this.quickTapTipShown) {
      this.quickTapTipShown = true;
      this.setBanner('💡 Mantené agarre/gatillo, mové el brazo y soltá para lanzar con tu fuerza real', 4.5);
    }
    this._emitState();
    return { thrown: true, speed: item.launchSpeed, force01: item.force01 };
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
    this.tomatoes.spawnTomato(origin, vel, spin, { isSelfToss: true, force01: 0.22 });
    sound.playTomatoGrab();
    return true;
  }

  processBatSwing(batTracker, fallbackForwardDir, minSpeed = 1.45) {
    if (!this.running || this.gameOver || !this.isBaseballMode()) return null;

    // Check flying tomatoes in strike zone (self-tossed or airborne!)
    for (const t of this.tomatoes.flying) {
      if (t.batCooldown > 0) continue;
      const hit = batTracker.testSweptHit(t.pos, 0.09, 0.15);
      if (!hit || hit.batSpeed < minSpeed) continue;

      const exit = computeBatExitVelocity(hit, fallbackForwardDir, 10.5, 34.5);
      this.tomatoes.applyBatHit(t, exit.velocity, exit.hitForce01, exit.sweetSpot);
      sound.playBatCrack(exit.hitForce01, exit.sweetSpot);

      const label = exit.sweetSpot && exit.hitForce01 >= 0.7 ? '💥 ¡PLENO!' : '⚾ ¡BATEADO!';
      this.effects.spawnPopup(t.pos.clone(), label, exit.sweetSpot ? '#fde047' : '#ff6b6b');
      this.lastThrow = {
        speedKmh: Math.round(exit.exitSpeed * 3.6),
        forcePct: Math.round(exit.hitForce01 * 100),
        kind: 'bat-tomato',
        sweetSpot: exit.sweetSpot
      };
      this._emitState();
      return {
        hit: true,
        kind: 'tomato',
        force01: exit.hitForce01,
        sweetSpot: exit.sweetSpot,
        exitSpeed: exit.exitSpeed
      };
    }

    return null;
  }

  setMode(modeId) {
    if (!MODES[modeId]) return;
    this.start(modeId);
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
    // Intersect with a virtual street plane or project 15m along the ray downwards
    let hitPoint;
    if (rayDir.y < -0.05) {
      // Intersect with horizontal plane at current street height (or 4.6m below)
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

    if (!this.running || this.gameOver) return { hit: false };
    if (this.mode === 'tomatoes' || this.mode === 'baseball') return { hit: false };

    sound.playShot();

    // Firing while a police car is actively scanning exposes you immediately!
    const scanningCop = this.vehicles.find((v) => v.spec.isPolice && v.inScanZone && !v.resolved);
    if (scanningCop && (this.mode === 'police-stealth' || this.mode === 'combined')) {
      this._triggerPoliceSpotted(scanningCop, '¡Disparaste frente a la policía!');
      return { hit: true, penalty: true };
    }

    const hits = raycaster.intersectObjects(this.getHitMeshes(), false);
    if (hits.length === 0) {
      if (this.combo > 0) {
        this.combo = 0;
        this._emitState();
      }
      return { hit: false };
    }

    const hitMesh = hits[0].object;
    const idx = this.vehicles.findIndex((v) => v.mesh.hitMesh === hitMesh);
    if (idx === -1) return { hit: false };

    const v = this.vehicles[idx];
    const worldPos = v.mesh.group.position.clone();
    const entityType =
      hitMesh.userData.entityType ||
      (v.spec.isPolice ? 'police' : v.spec.isRed ? 'red-target' : 'civilian');

    // Evaluate hit rules strictly by entity type
    if (entityType === 'police') {
      v.wobble = 0.65;
      if (!v.resolved) {
        this._triggerPoliceSpotted(v, '🚔 ¡Le disparaste a un patrullero!');
      } else {
        sound.playWrong();
        this.effects.spawnPopup(worldPos, '🚔 ¡PATRULLERO!', '#60a5fa');
      }
      return { hit: true, penalty: true };
    }

    if (this.mode === 'red-only' || this.mode === 'combined' || this.mode === 'police-stealth') {
      if (entityType === 'red-target') {
        this.combo += 1;
        const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
        const pts = (this.mode === 'police-stealth' ? 120 : v.spec.points) * mult;
        this._destroyVehicle(idx, worldPos, pts, v.spec.isBonus ? '#fde047' : '#ff6b6b', v.spec.isBonus);
        this._advanceRoundIfNeeded();
        return { hit: true, good: true };
      }

      // Civilian vehicle: NEVER destroy or remove; apply horn + penalty/ignore
      v.wobble = 0.68;
      sound.playCarHorn();
      sound.playWrong();
      this.combo = 0;
      this.effects.spawnPopup(worldPos, '❌ ¡CIVIL!', '#fb7185');
      if (this.mode === 'red-only' || this.mode === 'combined') {
        this.lives = Math.max(0, this.lives - 1);
        this.setBanner('¡Solo autos ROJOS! No dispares a civiles (-1 vida)', 2.4);
        if (this.lives <= 0) this._endGame();
      } else {
        this.setBanner('¡Civil! Solo dispará a objetivos rojos', 1.8);
      }
      this._emitState();
      return { hit: true, penalty: true };
    }

    // Chaos mode: non-police vehicles score!
    this.combo += 1;
    const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 3));
    const pts = v.spec.points * mult;
    this._destroyVehicle(idx, worldPos, pts, '#facc15', v.spec.kind === 'truck');
    this._advanceRoundIfNeeded();
    return { hit: true, good: true };
  }

  _destroyVehicle(idx, pos, pts, color, big) {
    const v = this.vehicles[idx];
    this.score += pts;
    sound.playExplosion(big);
    this.effects.spawnExplosion(pos, v.spec.color, big ? 28 : 18);
    this.effects.spawnPopup(pos, `+${pts}`, color);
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
      const msg =
        this.mode === 'baseball'
          ? `⚾ ¡RONDA ${this.round}! Más tráfico para tus batazos`
          : this.mode === 'tomatoes'
            ? `🍅 ¡RONDA ${this.round}! Tráfico más rápido · ¡Ojo con la policía!`
            : `🔥 ¡RONDA ${this.round}! Más tráfico y patrulleros`;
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
    if (this.lives <= 0) this._endGame();
    this._emitState();
  }

  _endGame() {
    this.gameOver = true;
    this.setBanner(`Fin de la partida · ${this.score} pts`, 99);
    this._emitState();
  }

  _handleHudAction(action) {
    if (!action) return;
    if (action.startsWith('mode:')) {
      this.setMode(action.slice(5));
    } else if (action === 'action:calibrate') {
      this.startCalibration(this.standingY);
    } else if (action === 'action:restart') {
      this.start(this.mode);
    }
  }

  _pickVehicleType() {
    const r = Math.random();
    const policeChance =
      this.mode === 'police-stealth'
        ? Math.min(0.48, 0.30 + this.round * 0.03)
        : this.mode === 'combined'
          ? Math.min(0.32, 0.16 + this.round * 0.025)
          : this.mode === 'tomatoes' || this.mode === 'baseball'
            ? Math.min(0.18, 0.10 + (this.round - 1) * 0.015)
            : this.mode === 'chaos'
              ? 0.08
              : 0;

    if (r < policeChance) return 'police';

    if (this.mode === 'red-only' || this.mode === 'combined') {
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
    const speedBoost = 1 + (this.round - 1) * 0.08;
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
      splatMats: []
    });
  }

  _handleTomatoVehicleHit(info) {
    const { vehicle: v, worldPos, intensity01, travelDist, force01, impactSpeed, isRoofDrop, batted, sweetSpot } = info;
    sound.playTomatoSplat(intensity01, true);

    if (v.spec.isPolice) {
      if (!v.resolved) {
        this._triggerPoliceSpotted(
          v,
          batted ? '🚔 ¡Le bateaste un tomate a la policía!' : '🚔 ¡Le tiraste un tomate a la policía!'
        );
      }
      return;
    }

    v.tomatoHits += 1;
    v.wobble = Math.min(1, (batted ? 0.85 : 0.55) + intensity01 * 0.45);
    if (v.tomatoHits === 1) {
      sound.playCarHorn();
    }

    this.combo += 1;
    const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
    const basePts = v.tomatoHits === 1 ? v.spec.points : 70;
    let bonus = 0;
    let tag = '';

    if (batted) {
      bonus += sweetSpot ? 200 : 120;
      tag = sweetSpot && (travelDist >= 16 || force01 >= 0.72) ? '¡JONRÓN TOMATERO!' : '¡BATEADO!';
    } else if (isRoofDrop) {
      bonus += 60;
      tag = '¡DESDE ARRIBA!';
    } else if (travelDist >= 17.5) {
      bonus += 50;
      tag = '¡LEJOS!';
    } else if (force01 >= 0.74 || impactSpeed >= 18) {
      bonus += 40;
      tag = '¡POTENTE!';
    } else if (v.tomatoHits >= 2) {
      tag = `¡x${v.tomatoHits} SPLAT!`;
    }

    const pts = basePts * mult + bonus;
    this.score += pts;
    const color = batted ? '#fde047' : v.spec.isBonus ? '#fde047' : tag ? '#fb923c' : '#ff6b6b';
    this.effects.spawnPopup(worldPos, tag ? `+${pts} ${tag}` : `+${pts}`, color);

    if (v.tomatoHits === 1) {
      this._advanceRoundIfNeeded();
    }
    this._emitState();
  }

  // Removed _handlePigeonCarHit (pigeons disabled in La Lleca)

  _handleTomatoPedestrianHit({ worldPos }) {
    sound.playTomatoSplat(0.45, false);
    sound.playWrong();
    this.combo = 0;
    this.effects.spawnPopup(worldPos, '¡EY, CUIDADO!', '#fb923c');
    this.setBanner('🍅 ¡Cuidado con los peatones del puente!', 2.2);
    this._emitState();
  }

  _handleTomatoGroundHit({ intensity01 }) {
    sound.playTomatoSplat(intensity01 * 0.75, false);
    if (this.combo > 0) {
      this.combo = 0;
      this._emitState();
    }
  }

  update(dt, headPos, isXR, desktopCrouch, headQuat = null) {
    this.elapsed += dt;
    this.effects.update(dt);
    this._syncCrateVisibility();

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0 && !this.gameOver && this.calStep === 0) {
        this.banner = '';
      }
    }

    // Track real 6DoF crouch in Quest 3 (works standing or seated, never misreads idle as crouched!)
    if (isXR) {
      if (!this.standingCalibrated && headPos.y > 0.5 && headPos.y < 2.25) {
        this.standingY = headPos.y;
        this.standingCalibrated = true;
      } else if (headPos.y > this.standingY && headPos.y < 2.25) {
        this.standingY = THREE.MathUtils.lerp(this.standingY, headPos.y, 0.04);
      }
      this.crouched = this.standingCalibrated && headPos.y > 0.28 && headPos.y < this.standingY - 0.25;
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
      const baseInterval = Math.max(0.55, 1.45 - (this.round - 1) * 0.11);
      this.spawnTimer = baseInterval * (0.7 + Math.random() * 0.6);
    }

    let maxPoliceProx = 0;
    let maxDanger = 0;

    // Same-lane traffic spacing (car-following + hard bumper guard so fast cars never overlap slow ones)
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      let nearestGap = Infinity;
      let leader = null;
      for (let j = 0; j < this.vehicles.length; j++) {
        if (i === j) continue;
        const other = this.vehicles[j];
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
        v.spec.isPolice && Math.abs(v.along) < 14.5 && !v.resolved ? 4.6 : v.desiredSpeed;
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
      this.street.streetToWorld(v.along, v.laneSign, 0, v.mesh.group.position);

      // Spin wheels & decay tomato impact wobble
      const wheelSpin = v.speed * dt * 2.5;
      for (const w of v.mesh.wheels) {
        w.rotation.x += wheelSpin;
      }
      if (v.wobble > 0.001) {
        v.wobble = Math.max(0, v.wobble - dt * 2.8);
        const tilt = Math.sin(this.elapsed * 34) * v.wobble * 0.14;
        v.mesh.group.quaternion.copy(this.street.getHeadingQuaternion(v.travelDir));
        v.mesh.group.rotateZ(tilt);
      }

      // Police cruiser AI (active scan, slowdown, siren alert, and crouch detection)
      if (v.spec.isPolice && v.mesh.policeExtras) {
        const pe = v.mesh.policeExtras;
        const flash = Math.floor(this.elapsed * 9) % 2 === 0;
        pe.redMat.color.setHex(flash ? 0xff1e33 : 0x33050a);
        pe.blueMat.color.setHex(flash ? 0x051a33 : 0x2299ff);

        // Aim searchlight toward the balcony!
        pe.cone.lookAt(headPos);

        const distAlong = Math.abs(v.along);
        const prox = Math.max(0, 1 - distAlong / 26);
        if (prox > maxPoliceProx) maxPoliceProx = prox;

        const nowInScan = distAlong < 14.0;

        if (nowInScan && !v.resolved) {
          v.inScanZone = true;
          maxPoliceProx = Math.max(maxPoliceProx, 0.85);
          if (!v.scanAnnounced) {
            v.scanAnnounced = true;
            sound.playCalibrateBeep(false);
            this.setBanner('🚔 ¡PATRULLERO ESCANEANDO! ¡Agachate ya!', 3.2);
          }

          if (!this.crouched) {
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
            if (this.mode === 'police-stealth') {
              this._advanceRoundIfNeeded();
            }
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

    // Step flying tomatoes & continuous collision with vehicles, pedestrians & street
    this.tomatoes.update(dt, {
      vehicles: this.vehicles,
      pedestrians: this.street.pedestrians?.active ? this.street.pedestrians.pedestrians : [],
      groundY: this.street.origin.y,
      onVehicleHit: (info) => this._handleTomatoVehicleHit(info),
      onPedestrianHit: (info) => this._handleTomatoPedestrianHit(info),
      onGroundHit: (info) => this._handleTomatoGroundHit(info)
    });

    this.policeDanger = THREE.MathUtils.lerp(this.policeDanger, Math.min(1, maxDanger), 0.25);
    if (maxPoliceProx > 0.05) {
      sound.tickSiren(dt, maxPoliceProx);
    }

    this.hud.update(this.getState());
    this._emitState();
  }

  getState() {
    return {
      mode: this.mode,
      modeLabel: MODES[this.mode].label,
      score: this.score,
      combo: this.combo,
      lives: this.lives,
      round: this.round,
      crouched: this.crouched,
      policeDanger: this.policeDanger,
      banner: this.banner,
      gameOver: this.gameOver,
      calStep: this.calStep,
      lastThrow: this.lastThrow
    };
  }

  _emitState() {
    if (this.onStateChange) this.onStateChange(this.getState());
  }
}
