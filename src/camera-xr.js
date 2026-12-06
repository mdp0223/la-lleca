import * as THREE from 'three';
import { EffectsManager } from './vehicles.js';
import { TomatoSystem } from './tomatoes.js';
import { computeBatExitVelocity } from './baseball.js';
import { MODES } from './game.js';
import { sound } from './audio.js';
import { CarTracker, createCameraWatchdog } from './vision.js';
import { createLightMonitor, getLaLlecaAdvice } from './light-advisor.js';

const DEG = Math.PI / 180;
const CAL_KEY = 'la-lleca-camxr-cal-v1';

function loadCamCal() {
  try {
    const raw = localStorage.getItem(CAL_KEY);
    if (raw) return { fov: 72, yaw: 0, pitch: 0, ...JSON.parse(raw) };
  } catch {}
  return { fov: 72, yaw: 0, pitch: 0 };
}

function saveCamCal(cal) {
  try {
    localStorage.setItem(CAL_KEY, JSON.stringify(cal));
  } catch {}
}

// Project a normalized (u, v) camera coordinate to a 3D world unit ray
function cameraUvToWorldDir(u, v, aspect, cal, headQuat) {
  const tanHalfH = Math.tan((cal.fov / 2) * DEG);
  const tanHalfV = tanHalfH / Math.max(0.5, aspect);
  const dir = new THREE.Vector3((2 * u - 1) * tanHalfH, -(2 * v - 1) * tanHalfV, -1).normalize();
  dir.applyEuler(new THREE.Euler(cal.pitch * DEG, cal.yaw * DEG, 0, 'YXZ'));
  dir.applyQuaternion(headQuat);
  return dir;
}

function dirToAngles(dir) {
  return {
    az: Math.atan2(dir.x, -dir.z),
    el: Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1))
  };
}

function createLabelSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.beginPath();
  ctx.roundRect(6, 6, 372, 84, 18);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.font = '900 38px system-ui, sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 192, 50, 344);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.28), mat);
  mesh.renderOrder = 16;
  return { mesh, tex, mat };
}

export class CameraXRGame {
  constructor(scene, hud, { onFallback2D, onLightUpdate = null }) {
    this.scene = scene;
    this.hud = hud;
    this.onFallback2D = onFallback2D;
    this.onLightUpdate = onLightUpdate;
    this.effects = new EffectsManager(scene);
    this.tomatoes = new TomatoSystem(scene);
    this.lightMonitor = createLightMonitor({ intervalMs: 1200, confirmCount: 2 });
    this.lightTip = '';
    this.lastThrow = null;

    this.root = new THREE.Group();
    this.root.visible = false;
    this.scene.add(this.root);

    this.active = false;
    this.vision = null;
    this.videoEl = null;
    this.watchdog = null;
    this.cal = loadCamCal();
    this.calDirtyAt = 0;

    // Angular tracker: cx = azimuth (rad), cy = elevation (rad), w/h = angular size (rad)
    this.tracker = new CarTracker({ maxDist: 7 * DEG, ttlMs: 1100 });
    this.markers = new Map();

    this.mode = 'combined';
    this.score = 0;
    this.combo = 0;
    this.lives = 3;
    this.round = 1;
    this.targetsInRound = 0;
    this.gameOver = false;

    this.standingY = 1.62;
    this.crouched = false;
    this.policeDanger = 0;
    this.virtualPatrolTimer = 14;
    this.virtualPatrolActive = 0;
    this.virtualPatrolResolved = false;

    this.banner = '';
    this.bannerTimer = 0;
    this.startedAt = 0;
    this.freezeWarned = false;

    this._ringGeo = new THREE.TorusGeometry(1, 0.055, 8, 36);
    this._hitGeo = new THREE.SphereGeometry(1, 10, 8);
    this._hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this._ringMats = {
      red: new THREE.MeshBasicMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.92, depthTest: false }),
      gold: new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92, depthTest: false }),
      police: new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.92, depthTest: false }),
      other: new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.78, depthTest: false })
    };

    this._headPos = new THREE.Vector3();
    this._headQuat = new THREE.Quaternion();
    this._headScale = new THREE.Vector3();
  }

  start({ vision, videoEl, mode = 'combined' }) {
    this.vision = vision;
    this.videoEl = videoEl;
    this.watchdog = createCameraWatchdog(videoEl);
    this.active = true;
    this.root.visible = true;
    this.startedAt = performance.now();
    this.freezeWarned = false;
    this.lightMonitor.reset();
    this.lightTip = '';
    this.resetMatch(mode);
  }

  stop() {
    this.active = false;
    this.root.visible = false;
    this._clearMarkers();
    this.tracker.clear();
    this.tomatoes.clear();
  }

  isTomatoMode() {
    return this.mode === 'tomatoes';
  }

  isBaseballMode() {
    return this.mode === 'baseball';
  }

  throwTomato(origin, velocity, angularVelocity, meta = {}) {
    if (!this.active || this.gameOver || (!this.isTomatoMode() && !this.isBaseballMode())) {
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
    return { thrown: true, speed: item.launchSpeed, force01: item.force01 };
  }

  popTomatoForBat(headPos, headQuat, handOffsetSide = 0, handWorldPos = null) {
    if (!this.active || this.gameOver || !this.isBaseballMode()) return false;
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
    if (handWorldPos && handWorldPos.y > headPos.y - 0.85 && handWorldPos.distanceTo(headPos) < 1.1) {
      origin.copy(handWorldPos);
    }

    const horiz = new THREE.Vector3(strikeZone.x - origin.x, 0, strikeZone.z - origin.z);
    if (horiz.length() > 0.42) horiz.setLength(0.42);
    const vel = new THREE.Vector3(horiz.x * 1.1 + fwd.x * 0.12, 3.85, horiz.z * 1.1 + fwd.z * 0.12);
    this.tomatoes.spawnTomato(origin, vel, new THREE.Vector3(3.2, 1.4, -2.2), { isSelfToss: true, force01: 0.22 });
    sound.playTomatoGrab();
    return true;
  }

  processBatSwing(batTracker, fallbackForwardDir, minSpeed = 1.45) {
    if (!this.active || this.gameOver || !this.isBaseballMode()) return null;

    for (const t of this.tomatoes.flying) {
      if (t.batCooldown > 0) continue;
      const hit = batTracker.testSweptHit(t.pos, 0.09, 0.15);
      if (!hit || hit.batSpeed < minSpeed) continue;
      const exit = computeBatExitVelocity(hit, fallbackForwardDir, 10.5, 34.5);
      this.tomatoes.applyBatHit(t, exit.velocity, exit.hitForce01, exit.sweetSpot);
      sound.playBatCrack(exit.hitForce01, exit.sweetSpot);
      this.effects.spawnPopup(t.pos.clone(), exit.sweetSpot ? '💥 ¡PLENO!' : '⚾ ¡BATEADO!', '#fde047');
      this.lastThrow = {
        speedKmh: Math.round(exit.exitSpeed * 3.6),
        forcePct: Math.round(exit.hitForce01 * 100),
        kind: 'bat-tomato',
        sweetSpot: exit.sweetSpot
      };
      return { hit: true, kind: 'tomato', force01: exit.hitForce01, sweetSpot: exit.sweetSpot };
    }
    return null;
  }

  resetMatch(modeId = this.mode) {
    if (MODES[modeId]) this.mode = modeId;
    this._clearMarkers();
    this.tracker.clear();
    this.tomatoes.clear();
    this.score = 0;
    this.combo = 0;
    this.lives = 3;
    this.round = 1;
    this.targetsInRound = 0;
    this.gameOver = false;
    this.policeDanger = 0;
    this.lastThrow = null;
    this.virtualPatrolTimer = 13 + Math.random() * 6;
    this.virtualPatrolActive = 0;
    this.virtualPatrolResolved = false;
    this.setBanner(
      this.mode === 'baseball'
        ? '⚾ Cámara IA en MR · Toque rápido eleva tomate para batear hacia los autos'
        : this.mode === 'tomatoes'
          ? '🍅 Cámara IA en MR · Agarrá con agarre/gatillo y arrojá tomates a los autos reales'
          : 'Cámara IA en MR · Mirá la calle · Stick izq: alinear miras',
      5
    );
  }

  setBanner(text, seconds = 3) {
    this.banner = text;
    this.bannerTimer = seconds;
  }

  getHitMeshes() {
    if (!this.active) return [];
    const list = [];
    for (const m of this.markers.values()) list.push(m.hitMesh);
    return list;
  }

  _clearMarkers() {
    for (const id of [...this.markers.keys()]) {
      this._removeMarker(id);
    }
  }

  _removeMarker(id) {
    const m = this.markers.get(id);
    if (!m) return;
    this.root.remove(m.group);
    if (m.label) {
      m.label.tex.dispose();
      m.label.mat.dispose();
      m.label.mesh.geometry.dispose();
    }
    this.markers.delete(id);
  }

  _syncMarker(tr) {
    const kind = this.tracker.classify(tr);
    let m = this.markers.get(tr.id);
    if (!m) {
      const group = new THREE.Group();
      const ring = new THREE.Mesh(this._ringGeo, this._ringMats[kind] || this._ringMats.other);
      ring.renderOrder = 15;
      group.add(ring);

      const hitMesh = new THREE.Mesh(this._hitGeo, this._hitMat);
      hitMesh.userData = { trackId: tr.id };
      group.add(hitMesh);

      this.root.add(group);
      m = { group, ring, hitMesh, kind: null, label: null };
      this.markers.set(tr.id, m);
    }

    if (m.kind !== kind) {
      m.kind = kind;
      m.ring.material = this._ringMats[kind] || this._ringMats.other;
      if (m.label) {
        m.group.remove(m.label.mesh);
        m.label.tex.dispose();
        m.label.mat.dispose();
        m.label.mesh.geometry.dispose();
      }
      const colorStr =
        kind === 'red' ? '#ff3b5c' : kind === 'gold' ? '#facc15' : kind === 'police' ? '#60a5fa' : '#cbd5e1';
      const txt =
        kind === 'red'
          ? '🎯 AUTO ROJO'
          : kind === 'gold'
            ? '⭐ DORADO'
            : kind === 'police'
              ? '🚔 PATRULLERO'
              : (tr.label || 'AUTO').toUpperCase();
      m.label = createLabelSprite(txt, colorStr);
      m.group.add(m.label.mesh);
    }

    // Estimate rough distance based on apparent angular size (typical car ~3.2m wide)
    const angSize = Math.max(tr.w, tr.h, 0.04);
    const estDist = THREE.MathUtils.clamp(2.2 / angSize, 4.5, 22);
    tr.dist = tr.dist ? tr.dist + (estDist - tr.dist) * 0.25 : estDist;

    const dir = new THREE.Vector3(
      Math.sin(tr.cx) * Math.cos(tr.cy),
      Math.sin(tr.cy),
      -Math.cos(tr.cx) * Math.cos(tr.cy)
    );
    const origin = tr.origin || this._headPos;
    const radius = Math.max(0.45, angSize * 0.55 * tr.dist);

    m.group.position.copy(origin).addScaledVector(dir, tr.dist);
    m.group.lookAt(this._headPos);
    m.ring.scale.setScalar(radius);
    m.hitMesh.scale.setScalar(Math.max(radius * 1.45, tr.dist * Math.tan(4.5 * DEG)));

    const labelScale = tr.dist / 5.5;
    m.label.mesh.scale.setScalar(labelScale);
    m.label.mesh.position.set(0, radius + 0.22 * labelScale, 0.02);
  }

  handleShot(raycaster) {
    if (!this.active) return { hit: false };

    // Check 3D HUD buttons first
    const hudBtns = this.hud.getInteractiveMeshes();
    if (hudBtns.length > 0) {
      const uiHits = raycaster.intersectObjects(hudBtns, false);
      if (uiHits.length > 0) {
        const action = uiHits[0].object.userData.hudAction;
        if (action === 'action:calibrate') {
          // In Camera XR mode, this button jumps cleanly to 2D Camera AI view!
          this.onFallback2D?.(this.mode);
          return { hit: true, ui: true };
        }
        if (action === 'action:restart') {
          this.resetMatch(this.mode);
          return { hit: true, ui: true };
        }
        if (action.startsWith('mode:')) {
          this.resetMatch(action.slice(5));
          return { hit: true, ui: true };
        }
      }
    }

    if (this.gameOver || this.mode === 'tomatoes' || this.mode === 'baseball') return { hit: false };

    sound.playShot();

    const stealthMode = this.mode === 'police-stealth' || this.mode === 'combined';
    if (stealthMode && this.policeDanger > 0.15) {
      this._triggerSpotted('🚔 ¡Disparaste frente al patrullero!');
      return { hit: true, penalty: true };
    }

    const hits = raycaster.intersectObjects(this.getHitMeshes(), false);
    if (hits.length === 0) {
      this.combo = 0;
      return { hit: false };
    }

    const trackId = hits[0].object.userData.trackId;
    const tr = this.tracker.tracks.find((t) => t.id === trackId);
    const marker = this.markers.get(trackId);
    if (!tr || !marker) return { hit: false };

    const worldPos = marker.group.position.clone();
    const kind = this.tracker.classify(tr);

    if (kind === 'police') {
      this._triggerSpotted('🚔 ¡Le disparaste a un patrullero!');
      return { hit: true, penalty: true };
    }

    if (this.mode === 'red-only' || this.mode === 'combined' || this.mode === 'police-stealth') {
      if (kind === 'red' || kind === 'gold') {
        this.tracker.addCooldown(tr.cx, tr.cy, Math.max(7 * DEG, tr.w), 2600);
        this.tracker.remove(tr);
        this._removeMarker(trackId);
        this.combo += 1;
        const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
        const pts = (kind === 'gold' ? 220 : 120) * mult;
        this._award(worldPos, pts, kind === 'gold' ? '#fde047' : '#ff6b6b', kind === 'gold' ? 0xfacc15 : 0xff3b5c, kind === 'gold');
        this._advanceRound();
        return { hit: true, good: true };
      }
      // Civilian car: keep marker active, apply penalty/horn
      this.combo = 0;
      sound.playCarHorn();
      sound.playWrong();
      this.effects.spawnPopup(worldPos, '❌ ¡CIVIL!', '#fb7185');
      if (this.mode === 'red-only' || this.mode === 'combined') {
        this.lives = Math.max(0, this.lives - 1);
        this.setBanner('¡Solo autos ROJOS! Perdiste una vida', 2.4);
        if (this.lives <= 0) this._endGame();
      } else {
        this.setBanner('¡Civil! Solo dispará a autos rojos', 1.8);
      }
      return { hit: true, penalty: true };
    }

    this.tracker.addCooldown(tr.cx, tr.cy, Math.max(7 * DEG, tr.w), 2600);
    this.tracker.remove(tr);
    this._removeMarker(trackId);
    this.combo += 1;
    const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 3));
    const pts = (kind === 'red' ? 140 : 100) * mult;
    this._award(worldPos, pts, '#facc15', 0x38bdf8, false);
    this._advanceRound();
    return { hit: true, good: true };
  }

  _award(pos, pts, textColor, hexColor, big) {
    this.score += pts;
    sound.playExplosion(big);
    this.effects.spawnExplosion(pos, hexColor, big ? 28 : 18);
    this.effects.spawnPopup(pos, `+${pts}`, textColor);
  }

  _advanceRound() {
    this.targetsInRound += 1;
    if (this.targetsInRound >= 4 + this.round * 2) {
      this.targetsInRound = 0;
      this.round += 1;
      sound.playRoundUp();
      this.setBanner(`🔥 ¡RONDA ${this.round}!`, 2.6);
    }
  }

  _triggerSpotted(msg) {
    this.combo = 0;
    this.lives = Math.max(0, this.lives - 1);
    this.policeDanger = 1;
    this.virtualPatrolActive = 0;
    this.virtualPatrolResolved = true;
    sound.playSpotted();
    this.setBanner(msg, 3.0);
    if (this.lives <= 0) this._endGame();
  }

  _endGame() {
    this.gameOver = true;
    this.setBanner(`FIN · ${this.score} pts · Apuntá a "Reiniciar"`, 99);
  }

  nudgeCalibration(axX, axY, dt) {
    if (Math.abs(axX) < 0.2 && Math.abs(axY) < 0.2) return;
    this.cal.yaw -= axX * dt * 10;
    this.cal.pitch -= axY * dt * 10;
    this.calDirtyAt = performance.now();
    this.setBanner(`Alineación cámara: yaw ${this.cal.yaw.toFixed(1)}° · pitch ${this.cal.pitch.toFixed(1)}°`, 1.4);
  }

  update(dt, xrCamera) {
    if (!this.active) return;

    const now = performance.now();
    this.effects.update(dt);

    if (this.calDirtyAt && now - this.calDirtyAt > 800) {
      saveCamCal(this.cal);
      this.calDirtyAt = 0;
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0 && !this.gameOver) this.banner = '';
    }

    xrCamera.matrixWorld.decompose(this._headPos, this._headQuat, this._headScale);

    // Real 6DoF crouch detection
    if (this._headPos.y > this.standingY && this._headPos.y < 2.2) {
      this.standingY = THREE.MathUtils.lerp(this.standingY, this._headPos.y, 0.03);
    }
    this.crouched = this._headPos.y < this.standingY - 0.28;

    // Check if Quest froze getUserMedia inside immersive-ar
    if (this.watchdog) {
      this.watchdog.tick(now);
      if (!this.freezeWarned && now - this.startedAt > 2600 && this.watchdog.isFrozen(now)) {
        this.freezeWarned = true;
        this.setBanner('⚠️ El Quest frenó la cámara en MR · Tocá "📷 Vista 2D" en el panel', 12);
      }
    }

    // Run AI detection on live video stream
    if (this.vision && this.videoEl && this.videoEl.readyState >= 2 && !(this.watchdog && this.watchdog.isFrozen(now))) {
      const track = this.videoEl.srcObject?.getVideoTracks?.()[0] || null;
      const lightRes = this.lightMonitor.sampleVideo(this.videoEl, track, now);
      if (lightRes.changed && lightRes.state) {
        this.onLightUpdate?.(lightRes.state);
        const advice = getLaLlecaAdvice(lightRes.state, { vrSupported: true, arSupported: true, mode: this.mode });
        this.lightTip = advice.xrShortTip || '';
        if (this.lightTip && !this.freezeWarned) {
          this.setBanner(this.lightTip, 6);
        }
      }

      const pending = this.vision.analyze(this.videoEl);
      if (pending) {
        const snapPos = this._headPos.clone();
        const snapQuat = this._headQuat.clone();
        const aspect = (this.videoEl.videoWidth || 1280) / Math.max(1, this.videoEl.videoHeight || 720);
        const tanHalfH = Math.tan((this.cal.fov / 2) * DEG);

        pending.then((autos) => {
          if (!this.active) return;
          const projected = autos.map((a) => {
            const dir = cameraUvToWorldDir(a.x + a.w / 2, a.y + a.h / 2, aspect, this.cal, snapQuat);
            const { az, el } = dirToAngles(dir);
            const angW = 2 * Math.atan(a.w * tanHalfH);
            const angH = 2 * Math.atan((a.h * tanHalfH) / aspect);
            return {
              ...a,
              x: az - angW / 2,
              y: el - angH / 2,
              w: angW,
              h: angH
            };
          });
          this.tracker.update(projected, performance.now());
          for (const tr of this.tracker.tracks) {
            tr.origin = snapPos;
            this._syncMarker(tr);
          }
          for (const id of [...this.markers.keys()]) {
            if (!this.tracker.tracks.some((t) => t.id === id)) {
              this._removeMarker(id);
            }
          }
        });
      }
    }

    // Keep markers facing head
    for (const m of this.markers.values()) {
      m.group.lookAt(this._headPos);
    }

    // Step 3D flying tomatoes in Camera IA MR against tracked real cars!
    const needProjectiles =
      this.mode === 'tomatoes' ||
      this.mode === 'baseball' ||
      this.tomatoes.flying.length > 0 ||
      this.tomatoes.droplets.length > 0;

    if (needProjectiles) {
      const sphereTargets = [];
      for (const tr of this.tracker.tracks) {
        const m = this.markers.get(tr.id);
        if (!m) continue;
        sphereTargets.push({
          trackId: tr.id,
          tr,
          center: m.group.position,
          radius: Math.max(0.95, m.hitMesh.scale.x * 1.15)
        });
      }
      this.tomatoes.update(dt, {
        sphereTargets,
        groundY: this._headPos.y - 5.2,
        onSphereHit: ({ target, worldPos, intensity01, force01, travelDist, batted, sweetSpot }) => {
          const { tr, trackId } = target;
          const kind = this.tracker.classify(tr);
          sound.playTomatoSplat(intensity01, true);
          this.tracker.addCooldown(tr.cx, tr.cy, Math.max(7 * DEG, tr.w), 2400);
          this.tracker.remove(tr);
          this._removeMarker(trackId);

          if (kind === 'police') {
            this._triggerSpotted('🚔 ¡Le tiraste un tomate a un patrullero!');
            return;
          }
          sound.playCarHorn();
          this.combo += 1;
          const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
          const bonus = batted ? (sweetSpot ? 200 : 120) : travelDist >= 15 ? 50 : force01 >= 0.72 ? 40 : 0;
          const pts = (kind === 'gold' ? 220 : 120) * mult + bonus;
          this.score += pts;
          this.effects.spawnPopup(
            worldPos,
            batted ? `⚾🍅 +${pts}!` : bonus ? `🍅 +${pts}!` : `🍅 +${pts}`,
            batted ? '#fde047' : '#ff6b6b'
          );
          this._advanceRound();
        },
        onGroundHit: ({ intensity01 }) => {
          sound.playTomatoSplat(intensity01 * 0.7, false);
          this.combo = 0;
        }
      });
    }

    // Police stealth sweep logic
    const stealthMode = this.mode === 'police-stealth' || this.mode === 'combined';
    if (stealthMode && !this.gameOver) {
      const realCop = this.tracker.tracks.some((t) => this.tracker.classify(t) === 'police');
      if (this.virtualPatrolActive > 0) {
        this.virtualPatrolActive -= dt;
        if (this.virtualPatrolActive <= 0 && !this.virtualPatrolResolved) {
          this.virtualPatrolResolved = true;
          this.score += 150;
          sound.playStealthOk();
          this.setBanner('🛡️ ¡Bien escondido! +150 pts', 2.4);
          if (this.mode === 'police-stealth') this._advanceRound();
        }
      } else if (!realCop) {
        this.virtualPatrolTimer -= dt;
        if (this.virtualPatrolTimer <= 0) {
          this.virtualPatrolActive = 4.6;
          this.virtualPatrolResolved = false;
          this.virtualPatrolTimer = Math.max(9, 16 - this.round) + Math.random() * 5;
          this.setBanner('🚔 ¡PATRULLERO! Agachate detrás del balcón', 4.2);
        }
      }

      if (realCop || this.virtualPatrolActive > 0) {
        sound.tickSiren(dt, 0.85);
        if (this.crouched) {
          this.policeDanger = Math.max(0, this.policeDanger - dt * 0.9);
        } else {
          this.policeDanger = Math.min(1, this.policeDanger + dt * (0.5 + this.round * 0.04));
          if (this.policeDanger >= 1) {
            this._triggerSpotted('🚔 ¡Te vio el patrullero! Agachate más rápido');
          }
        }
      } else {
        this.policeDanger = Math.max(0, this.policeDanger - dt * 1.4);
      }
    } else {
      this.policeDanger = Math.max(0, this.policeDanger - dt * 2);
    }

    const total = this.tracker.tracks.length;
    const defaultMsg = this.freezeWarned
      ? '⚠️ Cámara frenada en MR · Tocá "📷 Vista 2D" abajo'
      : this.lightTip
        ? this.lightTip
        : total > 0
          ? `Cámara IA: ${total} ${total === 1 ? 'auto' : 'autos'} en vista · Stick izq: alinear`
          : 'Cámara IA activa · Mirá la calle desde tu ventana o balcón';

    this.hud.update({
      mode: this.mode,
      modeLabel: `${MODES[this.mode].label} (IA)`,
      score: this.score,
      combo: this.combo,
      lives: this.lives,
      round: this.round,
      crouched: this.crouched,
      policeDanger: this.policeDanger,
      banner: this.banner || defaultMsg,
      gameOver: this.gameOver,
      lastThrow: this.lastThrow
    });
  }
}
