import * as THREE from 'three';
import { EffectsManager } from './vehicles.js';
import { MODES } from './game.js';
import { sound } from './audio.js';
import { CarTracker, createCameraWatchdog } from './vision.js';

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
  constructor(scene, hud, { onFallback2D }) {
    this.scene = scene;
    this.hud = hud;
    this.onFallback2D = onFallback2D;
    this.effects = new EffectsManager(scene);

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
    this.resetMatch(mode);
  }

  stop() {
    this.active = false;
    this.root.visible = false;
    this._clearMarkers();
    this.tracker.clear();
  }

  resetMatch(modeId = this.mode) {
    if (MODES[modeId]) this.mode = modeId;
    this._clearMarkers();
    this.tracker.clear();
    this.score = 0;
    this.combo = 0;
    this.lives = 3;
    this.round = 1;
    this.targetsInRound = 0;
    this.gameOver = false;
    this.policeDanger = 0;
    this.virtualPatrolTimer = 13 + Math.random() * 6;
    this.virtualPatrolActive = 0;
    this.virtualPatrolResolved = false;
    this.setBanner('Cámara IA en MR · Mirá la calle · Stick izq: alinear miras', 5);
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

    if (this.gameOver) return { hit: false };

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

    this.tracker.addCooldown(tr.cx, tr.cy, Math.max(7 * DEG, tr.w), 2600);
    this.tracker.remove(tr);
    this._removeMarker(trackId);

    if (kind === 'police') {
      if (this.mode === 'chaos') {
        this._award(worldPos, 250, '#60a5fa', 0x3b82f6, true);
        return { hit: true, good: true };
      }
      this._triggerSpotted('🚔 ¡Le disparaste a un patrullero!');
      return { hit: true, penalty: true };
    }

    if (this.mode === 'red-only' || this.mode === 'combined') {
      if (kind === 'red' || kind === 'gold') {
        this.combo += 1;
        const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
        const pts = (kind === 'gold' ? 220 : 120) * mult;
        this._award(worldPos, pts, kind === 'gold' ? '#fde047' : '#ff6b6b', kind === 'gold' ? 0xfacc15 : 0xff3b5c, kind === 'gold');
        this._advanceRound();
        return { hit: true, good: true };
      }
      this.combo = 0;
      this.lives = Math.max(0, this.lives - 1);
      sound.playWrong();
      this.effects.spawnExplosion(worldPos, 0x94a3b8, 12);
      this.effects.spawnPopup(worldPos, '¡INOCENTE!', '#fb7185');
      this.setBanner('¡Solo autos ROJOS! Perdiste una vida', 2.4);
      if (this.lives <= 0) this._endGame();
      return { hit: true, penalty: true };
    }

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
      gameOver: this.gameOver
    });
  }
}
