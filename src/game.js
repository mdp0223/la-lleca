import * as THREE from 'three';
import { createVehicleMesh, EffectsManager } from './vehicles.js';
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
  }
};

export class LaLlecaGame {
  constructor(scene, street, hud) {
    this.scene = scene;
    this.street = street;
    this.hud = hud;
    this.effects = new EffectsManager(scene);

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

    this.standingY = 1.62;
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
    this.street.setCalibrating(false);
    this.setBanner(MODES[this.mode].shortDesc, 4.5);
    this._emitState();
  }

  setMode(modeId) {
    if (!MODES[modeId]) return;
    this.start(modeId);
  }

  startCalibration(currentHeadY) {
    if (currentHeadY > 0.6) {
      this.standingY = currentHeadY;
    }
    this.calStep = 1;
    this.calPointA = null;
    this.street.setCalibrating(true, null);
    this.setBanner('CALIBRAR 1/2: Apuntá al extremo IZQUIERDO de tu calle y dispará', 15);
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

  clearVehicles() {
    for (const v of this.vehicles) {
      this.vehiclesGroup.remove(v.mesh.group);
    }
    this.vehicles = [];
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

    // Evaluate hit rules per mode
    if (v.spec.isPolice) {
      if (this.mode === 'chaos') {
        this._destroyVehicle(idx, worldPos, 250, '#60a5fa', true);
      } else {
        this._triggerPoliceSpotted(v, '¡Le disparaste a un patrullero!');
        return { hit: true, penalty: true };
      }
      return { hit: true, good: true };
    }

    if (this.mode === 'red-only' || this.mode === 'combined') {
      if (v.spec.isRed) {
        this.combo += 1;
        const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
        const pts = v.spec.points * mult;
        this._destroyVehicle(idx, worldPos, pts, v.spec.isBonus ? '#fde047' : '#ff6b6b', v.spec.isBonus);
        this._advanceRoundIfNeeded();
        return { hit: true, good: true };
      } else {
        // Wrong color!
        this.combo = 0;
        this.lives = Math.max(0, this.lives - 1);
        sound.playWrong();
        this.effects.spawnExplosion(worldPos, v.spec.color, 10);
        this.effects.spawnPopup(worldPos, '¡INOCENTE!', '#fb7185');
        this.vehiclesGroup.remove(v.mesh.group);
        this.vehicles.splice(idx, 1);
        this.setBanner('¡Solo autos ROJOS! Perdiste una vida', 2.2);
        if (this.lives <= 0) this._endGame();
        this._emitState();
        return { hit: true, penalty: true };
      }
    }

    if (this.mode === 'police-stealth') {
      // Bonus points for shooting red cars between patrols
      this.combo += 1;
      const pts = v.spec.isRed ? 120 : 50;
      this._destroyVehicle(idx, worldPos, pts, '#67e8f9', false);
      return { hit: true, good: true };
    }

    // Chaos mode: everything scores!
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
      this.setBanner(`🔥 ¡RONDA ${this.round}! Más tráfico y patrulleros`, 3.0);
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

    // Avoid spawning overlapping a car in the same lane
    const startAlong = -travelDir * this.street.halfLength;
    const crowded = this.vehicles.some(
      (v) => v.laneSign === laneSign && Math.abs(v.along - startAlong) < 9.5
    );
    if (crowded) return;

    const mesh = createVehicleMesh(typeKey);
    const [minS, maxS] = mesh.spec.speedRange;
    const speedBoost = 1 + (this.round - 1) * 0.08;
    const speed = (minS + Math.random() * (maxS - minS)) * speedBoost;

    mesh.group.quaternion.copy(this.street.getHeadingQuaternion(travelDir));
    this.street.streetToWorld(startAlong, laneSign, 0, mesh.group.position);
    this.vehiclesGroup.add(mesh.group);

    this.vehicles.push({
      mesh,
      spec: mesh.spec,
      along: startAlong,
      travelDir,
      laneSign,
      speed,
      inScanZone: false,
      exposure: 0,
      resolved: false
    });
  }

  update(dt, headPos, isXR, desktopCrouch) {
    this.elapsed += dt;
    this.effects.update(dt);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0 && !this.gameOver && this.calStep === 0) {
        this.banner = '';
      }
    }

    // Track real 6DoF crouch in Quest 3 (or key press on desktop)
    if (isXR) {
      // Smoothly update standing baseline if player stands slightly taller
      if (headPos.y > this.standingY && headPos.y < 2.2) {
        this.standingY = THREE.MathUtils.lerp(this.standingY, headPos.y, 0.03);
      }
      this.crouched = headPos.y < this.standingY - 0.28;
    } else {
      this.crouched = desktopCrouch;
    }

    if (!this.running || this.gameOver) {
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

    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      v.along += v.travelDir * v.speed * dt;
      this.street.streetToWorld(v.along, v.laneSign, 0, v.mesh.group.position);

      // Spin wheels
      const wheelSpin = v.speed * dt * 2.5;
      for (const w of v.mesh.wheels) {
        w.rotation.x += wheelSpin;
      }

      // Police cruiser logic (flashing lights + spotlight + crouch check)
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

        const isStealthMode = this.mode === 'police-stealth' || this.mode === 'combined';
        const nowInScan = distAlong < 10.5 && isStealthMode;

        if (nowInScan && !v.resolved) {
          v.inScanZone = true;
          pe.coneMat.opacity = this.crouched ? 0.14 : 0.36;
          pe.coneMat.color.setHex(this.crouched ? 0x4ade80 : 0xff4d6d);

          if (!this.crouched) {
            v.exposure += dt * (0.72 + this.round * 0.06);
            if (v.exposure > maxDanger) maxDanger = v.exposure;
            if (v.exposure >= 1.0) {
              this._triggerPoliceSpotted(v, '🚔 ¡Te vio el patrullero! Agachate más rápido');
            }
          } else {
            v.exposure = Math.max(0, v.exposure - dt * 0.9);
            if (v.exposure > maxDanger) maxDanger = v.exposure;
          }
        } else {
          // Passed scan zone safely while crouched!
          if (v.inScanZone && !v.resolved && isStealthMode) {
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
          pe.coneMat.opacity = 0.14;
          pe.coneMat.color.setHex(0x7ab8ff);
        }
      }

      // Remove vehicles that left the block
      if (Math.abs(v.along) > this.street.halfLength + 4) {
        this.vehiclesGroup.remove(v.mesh.group);
        this.vehicles.splice(i, 1);
      }
    }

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
      calStep: this.calStep
    };
  }

  _emitState() {
    if (this.onStateChange) this.onStateChange(this.getState());
  }
}
