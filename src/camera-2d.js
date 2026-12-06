import { MODES } from './game.js';
import { sound } from './audio.js';
import { CarTracker } from './vision.js';
import { createLightMonitor, getLaLlecaAdvice } from './light-advisor.js';

const ZOOM_STEPS = [1, 2, 4];

export class Camera2DGame {
  constructor(rootEl, { onExit, onSwitchXR, onSwitchVR, onSwitchDesktop, onSwitchCamera, onPickVideoFile, onLightUpdate, xrSupported, vrSupported = false }) {
    this.rootEl = rootEl;
    this.onExit = onExit;
    this.onSwitchXR = onSwitchXR;
    this.onSwitchVR = onSwitchVR;
    this.onSwitchDesktop = onSwitchDesktop;
    this.onSwitchCamera = onSwitchCamera;
    this.onPickVideoFile = onPickVideoFile;
    this.onLightUpdate = onLightUpdate;
    this.xrSupported = xrSupported;
    this.vrSupported = vrSupported;

    this.lightMonitor = createLightMonitor({ intervalMs: 1000, confirmCount: 2 });
    this.lightReport = null;
    this.dismissedLightLevel = null;
    this.poorLightSec = 0;

    this.active = false;
    this.vision = null;
    this.videoEl = null;
    this.tracker = new CarTracker({ maxDist: 0.13, ttlMs: 850 });

    this.mode = 'combined';
    this.score = 0;
    this.combo = 0;
    this.lives = 3;
    this.round = 1;
    this.targetsInRound = 0;
    this.gameOver = false;

    this.zoom = 1;
    this.crouched = false;
    this.policeDanger = 0;
    this.virtualPatrolTimer = 14;
    this.virtualPatrolActive = 0; // seconds remaining of patrol sweep
    this.virtualPatrolResolved = false;

    this.banner = '';
    this.bannerTimer = 0;
    this.particles = [];
    this.popups = [];
    this.puffs = [];
    this.tomatoes2D = [];
    this.splats2D = [];
    this.pigeons2D = [];
    this.pigeonSpawn2D = 1.2;
    this.batSwing2D = null;
    this.throwDrag = null;

    this.rafId = 0;
    this.lastTime = 0;
    this.lastAiMs = 0;
    this.noCarSeconds = 0;

    this._buildDOM();
    this._bindEvents();
  }

  _buildDOM() {
    this.rootEl.innerHTML = `
      <video id="cam2d-video" playsinline muted autoplay></video>
      <canvas id="cam2d-canvas"></canvas>

      <div class="cam2d-top">
        <div class="cam2d-group">
          <button id="cam2d-menu" class="mini-btn" type="button">← Menú</button>
          <span id="cam2d-mode" class="pill accent">Rondas Combinadas</span>
          <span id="cam2d-score" class="score">0 pts</span>
          <span id="cam2d-combo" class="combo"></span>
        </div>
        <div class="cam2d-group">
          <button id="cam2d-light" class="pill light-pill" type="button" title="Ver recomendación de luminosidad">💡 Luz…</button>
          <span id="cam2d-ai" class="pill">IA: iniciando…</span>
          <span id="cam2d-lives" class="lives">♥♥♥</span>
          <button id="cam2d-switch-cam" class="mini-btn" type="button" title="Cambiar cámara">🔄 Cámara</button>
          <button id="cam2d-test-video" class="mini-btn" type="button" title="Probar con video local">🎬 Video</button>
          <button id="cam2d-go-xr" class="mini-btn" type="button" hidden>🪟 Inmersivo MR</button>
          <button id="cam2d-restart" class="mini-btn" type="button" title="Reiniciar">↺</button>
        </div>
      </div>

      <div class="cam2d-mid">
        <div id="cam2d-danger-wrap" class="danger-bar hidden"><div id="cam2d-danger-fill"></div></div>
        <div id="cam2d-banner" class="banner"></div>
        <div id="cam2d-light-tip" class="cam2d-light-tip" role="status" aria-live="polite" hidden>
          <div id="cam2d-light-tip-text" class="cam2d-light-tip-text"></div>
          <div class="cam2d-light-tip-actions">
            <button id="cam2d-light-vr" class="mini-btn" type="button">🥽 Jugar VR ahora</button>
            <button id="cam2d-light-chaos" class="mini-btn" type="button" hidden>💥 Modo Caos</button>
            <button id="cam2d-light-close" class="mini-btn" type="button">Ocultar</button>
          </div>
        </div>
      </div>

      <div class="cam2d-right-controls">
        <button id="cam2d-fire" class="cam2d-fire-btn" type="button" hidden>🎯<br>DISPARAR</button>
        <button id="cam2d-toss" class="cam2d-action-btn toss-btn" type="button" hidden>🍅 Elevar</button>
        <button id="cam2d-zoom" class="cam2d-action-btn" type="button">🔭 Mira ×1</button>
        <button id="cam2d-crouch" class="cam2d-action-btn" type="button">🛡️ Agacharse</button>
      </div>

      <div class="cam2d-bottom">
        <button class="d-mode-btn" data-mode="red-only" type="button">🎯 Rojos</button>
        <button class="d-mode-btn" data-mode="police-stealth" type="button">🚔 Policía</button>
        <button class="d-mode-btn" data-mode="chaos" type="button">💥 Caos</button>
        <button class="d-mode-btn" data-mode="combined" type="button">🔥 Rondas</button>
        <button class="d-mode-btn" data-mode="tomatoes" type="button">🍅 Tomates</button>
        <button class="d-mode-btn" data-mode="baseball" type="button">⚾ Bate</button>
      </div>
    `;

    this.videoEl = this.rootEl.querySelector('#cam2d-video');
    this.canvas = this.rootEl.querySelector('#cam2d-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.elMode = this.rootEl.querySelector('#cam2d-mode');
    this.elScore = this.rootEl.querySelector('#cam2d-score');
    this.elCombo = this.rootEl.querySelector('#cam2d-combo');
    this.elAi = this.rootEl.querySelector('#cam2d-ai');
    this.elLightBtn = this.rootEl.querySelector('#cam2d-light');
    this.elLightTip = this.rootEl.querySelector('#cam2d-light-tip');
    this.elLightTipText = this.rootEl.querySelector('#cam2d-light-tip-text');
    this.btnLightVR = this.rootEl.querySelector('#cam2d-light-vr');
    this.btnLightChaos = this.rootEl.querySelector('#cam2d-light-chaos');
    this.btnLightClose = this.rootEl.querySelector('#cam2d-light-close');
    this.elLives = this.rootEl.querySelector('#cam2d-lives');
    this.elDangerWrap = this.rootEl.querySelector('#cam2d-danger-wrap');
    this.elDangerFill = this.rootEl.querySelector('#cam2d-danger-fill');
    this.elBanner = this.rootEl.querySelector('#cam2d-banner');
    this.btnZoom = this.rootEl.querySelector('#cam2d-zoom');
    this.btnFire = this.rootEl.querySelector('#cam2d-fire');
    this.btnToss = this.rootEl.querySelector('#cam2d-toss');
    this.btnCrouch = this.rootEl.querySelector('#cam2d-crouch');
    this.btnGoXR = this.rootEl.querySelector('#cam2d-go-xr');
  }

  _bindEvents() {
    this.rootEl.querySelector('#cam2d-menu').addEventListener('click', () => {
      this.stop();
      this.onExit?.();
    });
    this.rootEl.querySelector('#cam2d-restart').addEventListener('click', () => {
      this.resetMatch(this.mode);
    });
    this.rootEl.querySelector('#cam2d-switch-cam').addEventListener('click', () => {
      this.onSwitchCamera?.();
    });
    this.rootEl.querySelector('#cam2d-test-video').addEventListener('click', () => {
      this.onPickVideoFile?.();
    });
    this.btnGoXR.addEventListener('click', () => {
      this.stop();
      this.onSwitchXR?.(this.mode);
    });
    this.elLightBtn.addEventListener('click', () => {
      if (!this.lightReport) return;
      if (this.elLightTip.hidden) {
        this._renderLightTip(true);
      } else {
        this.elLightTip.hidden = true;
        this.dismissedLightLevel = this.lightReport.level;
      }
    });
    this.btnLightVR.addEventListener('click', () => {
      this.stop();
      if (this.vrSupported) this.onSwitchVR?.(this.mode);
      else this.onSwitchDesktop?.(this.mode);
    });
    this.btnLightChaos.addEventListener('click', () => {
      this.elLightTip.hidden = true;
      this.dismissedLightLevel = this.lightReport?.level || null;
      this.resetMatch('chaos');
    });
    this.btnLightClose.addEventListener('click', () => {
      this.elLightTip.hidden = true;
      this.dismissedLightLevel = this.lightReport?.level || null;
    });

    this.rootEl.querySelectorAll('.d-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.resetMatch(btn.dataset.mode));
    });

    this.btnZoom.addEventListener('click', () => {
      const next = ZOOM_STEPS[(ZOOM_STEPS.indexOf(this.zoom) + 1) % ZOOM_STEPS.length];
      this.setZoom(next);
    });

    this.btnFire.addEventListener('click', () => {
      if (!this.active || this.gameOver) return;
      if (this.mode === 'baseball') {
        this._swing2DBat(this.canvas.width / 2, this.canvas.height / 2, 0.78);
      } else if (this.mode === 'tomatoes') {
        this._throw2DTomato(this.canvas.width / 2, this.canvas.height / 2, 0.72);
      } else {
        this._shootAtCanvasPoint(this.canvas.width / 2, this.canvas.height / 2);
      }
    });

    this.btnToss.addEventListener('click', () => {
      if (!this.active || this.gameOver || this.mode !== 'baseball') return;
      this._pop2DTomato();
    });

    // Hold or toggle crouch
    this.btnCrouch.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.crouched = !this.crouched;
      this._syncCrouchBtn();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.active || this.gameOver) return;
      const dpr = this.canvas.width / Math.max(1, this.canvas.clientWidth);
      const px = e.offsetX * dpr;
      const py = e.offsetY * dpr;
      if (this.mode === 'tomatoes' || this.mode === 'baseball') {
        this.throwDrag = { id: e.pointerId, sx: px, sy: py, t0: performance.now() };
        if (this.mode === 'tomatoes') sound.playTomatoGrab();
        return;
      }
      this._shootAtCanvasPoint(px, py);
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.active || this.gameOver || !this.throwDrag || e.pointerId !== this.throwDrag.id) return;
      const dpr = this.canvas.width / Math.max(1, this.canvas.clientWidth);
      const ex = e.offsetX * dpr;
      const ey = e.offsetY * dpr;
      const drag = this.throwDrag;
      this.throwDrag = null;

      const dtSec = Math.max(0.05, (performance.now() - drag.t0) / 1000);
      const dist = Math.hypot(ex - drag.sx, ey - drag.sy);
      let targetX = ex;
      let targetY = ey;
      let force01 = 0.58;
      if (dist > 36 * dpr) {
        const swipeSpeed = dist / (dtSec * Math.max(1, this.canvas.height));
        force01 = Math.max(0.32, Math.min(1, swipeSpeed * 0.78));
        targetX = Math.max(20, Math.min(this.canvas.width - 20, ex + (ex - drag.sx) * 0.35));
        targetY = Math.max(20, Math.min(this.canvas.height - 20, ey + (ey - drag.sy) * 0.35));
      } else {
        force01 = Math.max(0.28, Math.min(1, 0.32 + dtSec * 0.95));
      }
      if (this.mode === 'baseball') {
        this._swing2DBat(targetX, targetY, force01);
      } else {
        this._throw2DTomato(targetX, targetY, force01);
      }
    });

    this.canvas.addEventListener('pointercancel', () => {
      this.throwDrag = null;
    });

    this._onKeyDown = (e) => {
      if (!this.active) return;
      if (e.code === 'KeyC' || e.code === 'ControlLeft') {
        this.crouched = true;
        this._syncCrouchBtn();
      }
      if (e.code === 'Space') {
        if (this.mode === 'baseball') {
          e.preventDefault();
          if (!e.repeat) this._pop2DTomato();
        } else {
          this.crouched = true;
          this._syncCrouchBtn();
        }
      }
      if (e.code === 'KeyF' && this.mode === 'baseball' && !e.repeat) this._pop2DTomato();
      if (e.key === '1') this.resetMatch('red-only');
      if (e.key === '2') this.resetMatch('police-stealth');
      if (e.key === '3') this.resetMatch('chaos');
      if (e.key === '4') this.resetMatch('combined');
      if (e.key === '5') this.resetMatch('tomatoes');
      if (e.key === '6') this.resetMatch('baseball');
      if (e.key === 'r' || e.key === 'R') this.resetMatch(this.mode);
      if (e.key === 'z' || e.key === 'Z') {
        this.setZoom(ZOOM_STEPS[(ZOOM_STEPS.indexOf(this.zoom) + 1) % ZOOM_STEPS.length]);
      }
    };
    this._onKeyUp = (e) => {
      if (!this.active) return;
      if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'Space') {
        this.crouched = false;
        this._syncCrouchBtn();
      }
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  setXRSupported(supported, vrSupported = this.vrSupported) {
    this.xrSupported = supported;
    this.vrSupported = vrSupported;
    this.btnGoXR.hidden = !supported;
    this.btnLightVR.textContent = vrSupported ? '🥽 Jugar VR ahora' : '💻📱 Jugar 3D virtual';
  }

  _renderLightTip(forceShow = false) {
    if (!this.lightReport) return;
    const advice = getLaLlecaAdvice(this.lightReport, {
      vrSupported: this.vrSupported,
      arSupported: this.xrSupported,
      mode: this.mode,
      inCamera2D: true
    });
    this.elLightBtn.textContent = `${advice.meta.icon} ${advice.meta.shortLabel} (${this.lightReport.score}%)`;
    this.elLightBtn.className = `pill light-pill tone-${advice.meta.tone}`;
    this.elLightTip.className = `cam2d-light-tip tone-${advice.meta.tone}`;
    this.elLightTipText.textContent = `${advice.meta.icon} ${advice.headline} ${advice.tips[0] || ''}`;
    this.btnLightVR.textContent = this.vrSupported ? '🥽 Jugar VR ahora' : '💻📱 Jugar 3D virtual';
    this.btnLightChaos.hidden = !(advice.secondaryAction && advice.secondaryAction.id === 'chaos');

    if (forceShow) {
      this.elLightTip.hidden = false;
    } else if (!advice.meta.poorForCamera) {
      this.elLightTip.hidden = true;
    }
  }

  setVideoSource({ stream = null, fileUrl = null }) {
    if (fileUrl) {
      this.videoEl.srcObject = null;
      this.videoEl.src = fileUrl;
      this.videoEl.loop = true;
      this.videoEl.muted = true;
      this.videoEl.play().catch(() => {});
    } else if (stream) {
      this.videoEl.removeAttribute('src');
      this.videoEl.srcObject = stream;
      this.videoEl.play().catch(() => {});
    }
    this.tracker.clear();
  }

  setZoom(z) {
    this.zoom = z;
    this.videoEl.style.transform = `scale(${z})`;
    this.btnZoom.textContent = `🔭 Mira ×${z}`;
    this.btnFire.hidden = z === 1;
  }

  _syncCrouchBtn() {
    this.btnCrouch.textContent = this.crouched ? '🛡️ AGACHADO' : '🛡️ Agacharse';
    this.btnCrouch.classList.toggle('ok', this.crouched);
  }

  setBanner(text, seconds = 2.8) {
    this.banner = text;
    this.bannerTimer = seconds;
    this.elBanner.textContent = text;
  }

  start({ vision, stream = null, fileUrl = null, mode = 'combined' }) {
    this.vision = vision;
    this.active = true;
    this.rootEl.classList.remove('hidden');
    this.btnGoXR.hidden = !this.xrSupported;
    this.lightMonitor.reset();
    this.lightReport = null;
    this.dismissedLightLevel = null;
    this.poorLightSec = 0;
    this.elLightTip.hidden = true;
    this.elLightBtn.textContent = '💡 Luz…';
    this.elLightBtn.className = 'pill light-pill';
    this.setVideoSource({ stream, fileUrl });
    this.setZoom(1);
    this.resetMatch(mode);
    this.lastTime = performance.now();
    this._loop();
  }

  stop() {
    this.active = false;
    cancelAnimationFrame(this.rafId);
    this.rootEl.classList.add('hidden');
    this.tracker.clear();
    this.particles.length = 0;
    this.popups.length = 0;
    this.puffs.length = 0;
    this.tomatoes2D.length = 0;
    this.splats2D.length = 0;
    this.pigeons2D.length = 0;
    this.batSwing2D = null;
    this.throwDrag = null;
  }

  resetMatch(modeId = this.mode) {
    if (MODES[modeId]) this.mode = modeId;
    this.score = 0;
    this.combo = 0;
    this.lives = 3;
    this.round = 1;
    this.targetsInRound = 0;
    this.gameOver = false;
    this.crouched = false;
    this.policeDanger = 0;
    this.virtualPatrolTimer = 11 + Math.random() * 6;
    this.virtualPatrolActive = 0;
    this.virtualPatrolResolved = false;
    this.tracker.clear();
    this.tomatoes2D.length = 0;
    this.splats2D.length = 0;
    this.pigeons2D.length = 0;
    this.pigeonSpawn2D = 1.0;
    this.batSwing2D = null;
    this.throwDrag = null;
    this._syncCrouchBtn();
    this.btnToss.hidden = this.mode !== 'baseball';
    this.btnFire.innerHTML =
      this.mode === 'baseball' ? '⚾<br>BATEAR' : this.mode === 'tomatoes' ? '🍅<br>ARROJAR' : '🎯<br>DISPARAR';
    this.setBanner(
      this.mode === 'baseball'
        ? '⚾ Cámara IA · Tocá "🍅 Elevar" y bateá el tomate, o bateá las palomas hacia los autos'
        : this.mode === 'tomatoes'
          ? '🍅 Cámara IA · Tocá o deslizá rápido hacia un auto real para arrojar un tomate'
          : `Cámara IA · ${MODES[this.mode].shortDesc}`,
      4.5
    );
    this._syncHUD();
  }

  _getVideoRect() {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const vw = this.videoEl.videoWidth || 1280;
    const vh = this.videoEl.videoHeight || 720;
    const scale = Math.min(cw / vw, ch / vh) * this.zoom;
    const w = vw * scale;
    const h = vh * scale;
    return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
  }

  _trackToCanvas(tr, rect) {
    const x = rect.x + tr.cx * rect.w;
    const y = rect.y + tr.cy * rect.h;
    const bw = tr.w * rect.w;
    const bh = tr.h * rect.h;
    const rad = Math.max(bw, bh) * 0.56 + 14;
    return { x, y, bw, bh, rad };
  }

  _pop2DTomato() {
    sound.playTomatoGrab();
    this.tomatoes2D.push({
      isSelfToss: true,
      x: this.canvas.width * (0.45 + Math.random() * 0.1),
      y: this.canvas.height * 0.82,
      vx: (Math.random() - 0.5) * 40,
      vy: -this.canvas.height * 0.92,
      t: 0,
      rot: 0,
      rotVel: 5
    });
  }

  _swing2DBat(tx, ty, force01 = 0.65) {
    sound.playBatSwing(force01);
    this.batSwing2D = { t: 0, duration: 0.22, tx, ty, force01 };

    // 1. Check floating self-tossed tomato ready to bat!
    for (let i = this.tomatoes2D.length - 1; i >= 0; i--) {
      const tm = this.tomatoes2D[i];
      if (!tm.isSelfToss) continue;
      this.tomatoes2D.splice(i, 1);
      const sweet = force01 >= 0.65;
      sound.playBatCrack(force01, sweet);
      this._spawnPopup(tm.x, tm.y - 24, sweet ? '💥 ¡PLENO!' : '⚾ ¡BATEADO!', '#fde047');
      this._throw2DTomato(tx, ty, Math.min(1, force01 + 0.22), true, sweet, tm.x, tm.y);
      return;
    }

    // 2. Check cruising 2D pigeon!
    let bestP = null;
    let bestD = Infinity;
    for (const pg of this.pigeons2D) {
      if (pg.state !== 'cruising') continue;
      const d = Math.hypot(pg.x - tx, pg.y - ty);
      if (d < Math.max(140, this.canvas.width * 0.18) && d < bestD) {
        bestD = d;
        bestP = pg;
      }
    }
    if (bestP) {
      const sweet = force01 >= 0.68;
      const severity = force01 >= 0.72 ? 'ko' : force01 >= 0.36 ? 'stunned' : 'scared';
      sound.playBatCrack(force01, sweet);
      sound.playPigeonHit(severity);
      bestP.state = severity;
      bestP.sx = bestP.x;
      bestP.sy = bestP.y;
      bestP.tx = tx;
      bestP.ty = Math.min(this.canvas.height * 0.86, Math.max(ty, this.canvas.height * 0.45));
      bestP.t = 0;
      bestP.duration = Math.max(0.28, 0.62 - force01 * 0.26);
      bestP.force01 = force01;
      bestP.sweet = sweet;
      this._spawnExplosion(bestP.x, bestP.y, '#cbd5e1', severity === 'ko' ? 22 : 12);
      const lbl = severity === 'ko' ? '⚾ ¡K.O. PALOMA!' : severity === 'stunned' ? '💫 ¡MAREADA!' : '🐦 ¡SUSTO!';
      this._spawnPopup(bestP.x, bestP.y - 24, lbl, severity === 'ko' ? '#fde047' : '#fb923c');
      return;
    }

    // No tomato/pigeon in air yet -> friendly prompt to pop one!
    this.setBanner('🍅 Tocá "Elevar" (o Espacio) para tirar un tomate, o esperá una paloma', 2.4);
  }

  _throw2DTomato(tx, ty, force01 = 0.6, batted = false, sweet = false, startX = null, startY = null) {
    sound.playTomatoWhoosh(force01);
    const sx = startX ?? this.canvas.width * 0.5 + (tx - this.canvas.width * 0.5) * 0.25;
    const sy = startY ?? this.canvas.height + 24;
    const duration = Math.max(0.22, (batted ? 0.44 : 0.56) - force01 * 0.22);
    const arcHeight = (65 + (1 - force01) * 130) * (this.canvas.height / 720);
    this.tomatoes2D.push({
      isSelfToss: false,
      batted,
      sweet,
      sx,
      sy,
      tx,
      ty,
      t: 0,
      duration,
      arcHeight,
      force01,
      rot: Math.random() * Math.PI * 2,
      rotVel: (Math.random() > 0.5 ? 1 : -1) * (10 + force01 * 12)
    });
  }

  _resolve2DTomatoImpact(tx, ty, force01, batted = false, sweet = false) {
    const rect = this._getVideoRect();
    let best = null;
    let bestDist = Infinity;

    for (const tr of this.tracker.tracks) {
      const box = this._trackToCanvas(tr, rect);
      const dist = Math.hypot(box.x - tx, box.y - ty);
      if (dist <= box.rad * 1.15 && dist < bestDist) {
        bestDist = dist;
        best = { tr, box };
      }
    }

    this.splats2D.push({
      x: tx,
      y: ty,
      rad: (24 + force01 * 18) * (this.canvas.width / Math.max(1, this.canvas.clientWidth)),
      t: 0,
      life: 3.8,
      seed: Math.random() * 100
    });
    if (this.splats2D.length > 18) this.splats2D.shift();

    if (!best) {
      sound.playTomatoSplat(force01 * 0.75, false);
      this._spawnExplosion(tx, ty, '#ef4444', 10);
      if (this.combo > 0) {
        this.combo = 0;
        this._syncHUD();
      }
      return;
    }

    const { tr, box } = best;
    const kind = this.tracker.classify(tr);
    sound.playTomatoSplat(force01, true);
    this.tracker.addCooldown(tr.cx, tr.cy, Math.max(0.09, tr.w * 0.8), 2200);
    this.tracker.remove(tr);

    if (kind === 'police') {
      this._triggerSpotted('🚔 ¡Le tiraste un tomate a un patrullero!');
      return;
    }

    sound.playCarHorn();
    this.combo += 1;
    const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
    const bonus = batted ? (sweet ? 200 : 120) : force01 >= 0.78 ? 40 : 0;
    const pts = (kind === 'gold' ? 220 : 120) * mult + bonus;
    this.score += pts;
    this._spawnExplosion(box.x, box.y, '#ef4444', 22);
    const label = batted ? `⚾🍅 +${pts} ¡JONRÓN!` : bonus ? `🍅 +${pts} ¡POTENTE!` : `🍅 +${pts}`;
    this._spawnPopup(box.x, box.y - box.rad * 0.7, label, batted ? '#fde047' : '#ff6b6b');
    this._advanceRoundIfNeeded();
    this._syncHUD();
  }

  _resolve2DPigeonImpact(pg) {
    const rect = this._getVideoRect();
    let best = null;
    let bestDist = Infinity;
    for (const tr of this.tracker.tracks) {
      const box = this._trackToCanvas(tr, rect);
      const dist = Math.hypot(box.x - pg.tx, box.y - pg.ty);
      if (dist <= box.rad * 1.25 && dist < bestDist) {
        bestDist = dist;
        best = { tr, box };
      }
    }
    this._spawnExplosion(pg.tx, pg.ty, '#e2e8f0', pg.state === 'ko' ? 26 : 16);
    if (!best) {
      sound.playPigeonCarBonk(false);
      return;
    }
    const { tr, box } = best;
    const kind = this.tracker.classify(tr);
    sound.playPigeonCarBonk(pg.state === 'ko');
    this.tracker.addCooldown(tr.cx, tr.cy, Math.max(0.09, tr.w * 0.8), 2200);
    this.tracker.remove(tr);

    if (kind === 'police') {
      this._triggerSpotted('🚔 ¡Le bateaste una paloma a un patrullero!');
      return;
    }
    sound.playCarHorn();
    this.combo += 1;
    const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
    const base = pg.state === 'ko' ? 260 : pg.state === 'stunned' ? 190 : 130;
    const pts = base * mult + (pg.sweet ? 80 : 0);
    this.score += pts;
    const lbl = pg.state === 'ko' ? '⚾ ¡JONRÓN PALOMA!' : pg.state === 'stunned' ? '💫 ¡MAREADA!' : '🐦 ¡SUSTO!';
    this._spawnPopup(box.x, box.y - box.rad * 0.7, `+${pts} ${lbl}`, pg.state === 'ko' ? '#fde047' : '#fb923c');
    this._advanceRoundIfNeeded();
    this._syncHUD();
  }

  _shootAtCanvasPoint(px, py) {
    sound.playShot();

    // Firing during active police scan exposes you!
    const stealthMode = this.mode === 'police-stealth' || this.mode === 'combined';
    if (stealthMode && this.policeDanger > 0.15) {
      this._triggerSpotted('🚔 ¡Disparaste con el patrullero mirando!');
      return;
    }

    const rect = this._getVideoRect();
    let best = null;
    let bestDist = Infinity;

    for (const tr of this.tracker.tracks) {
      const box = this._trackToCanvas(tr, rect);
      const dist = Math.hypot(box.x - px, box.y - py);
      if (dist <= box.rad && dist < bestDist) {
        bestDist = dist;
        best = { tr, box };
      }
    }

    if (!best) {
      if (this.combo > 0) {
        this.combo = 0;
        this._syncHUD();
      }
      return;
    }

    const { tr, box } = best;
    const kind = this.tracker.classify(tr);

    // Prevent double-hitting the same physical car
    this.tracker.addCooldown(tr.cx, tr.cy, Math.max(0.09, tr.w * 0.8), 2400);
    this.tracker.remove(tr);

    if (kind === 'police') {
      if (this.mode === 'chaos') {
        this._scoreHit(box, 250, '#60a5fa', true);
      } else {
        this._triggerSpotted('🚔 ¡Le disparaste a un patrullero!');
      }
      return;
    }

    if (this.mode === 'red-only' || this.mode === 'combined') {
      if (kind === 'red' || kind === 'gold') {
        this.combo += 1;
        const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 2));
        const basePts = kind === 'gold' ? 220 : 120;
        this._scoreHit(box, basePts * mult, kind === 'gold' ? '#fde047' : '#ff6b6b', kind === 'gold');
        this._advanceRoundIfNeeded();
      } else {
        this.combo = 0;
        this.lives = Math.max(0, this.lives - 1);
        sound.playWrong();
        this._spawnExplosion(box.x, box.y, tr.colorHex || '#94a3b8', 14);
        this._spawnPopup(box.x, box.y - box.rad, '¡INOCENTE!', '#fb7185');
        this.setBanner(`¡Solo autos ROJOS! Era ${tr.label}`, 2.4);
        if (this.lives <= 0) this._endGame();
        this._syncHUD();
      }
      return;
    }

    if (this.mode === 'police-stealth') {
      this.combo += 1;
      const pts = kind === 'red' ? 140 : 70;
      this._scoreHit(box, pts, '#67e8f9', false);
      return;
    }

    // Chaos mode: every real vehicle counts!
    this.combo += 1;
    const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 3));
    const basePts = tr.category === 'bus' || tr.category === 'truck' ? 180 : tr.category === 'motorcycle' ? 200 : 100;
    this._scoreHit(box, basePts * mult, '#facc15', tr.category === 'bus' || tr.category === 'truck');
    this._advanceRoundIfNeeded();
  }

  _scoreHit(box, pts, color, big) {
    this.score += pts;
    sound.playExplosion(big);
    this._spawnExplosion(box.x, box.y, color, big ? 34 : 22);
    this.puffs.push({ x: box.x, y: box.y, rad: box.rad * 0.85, t: 0 });
    this._spawnPopup(box.x, box.y - box.rad * 0.7, `+${pts}`, color);
    this._syncHUD();
  }

  _advanceRoundIfNeeded() {
    this.targetsInRound += 1;
    const needed = 4 + this.round * 2;
    if (this.targetsInRound >= needed) {
      this.targetsInRound = 0;
      this.round += 1;
      sound.playRoundUp();
      this.setBanner(`🔥 ¡RONDA ${this.round}!`, 2.8);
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
    this._syncHUD();
  }

  _endGame() {
    this.gameOver = true;
    this.setBanner(`Fin de la partida · ${this.score} pts · Tocá ↺ para jugar de nuevo`, 99);
    this._syncHUD();
  }

  _spawnExplosion(x, y, color, count = 22) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 120 + Math.random() * 380;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 90,
        size: 6 + Math.random() * 10,
        color: i % 3 === 0 ? '#fde047' : color,
        t: 0,
        life: 0.55 + Math.random() * 0.45
      });
    }
  }

  _spawnPopup(x, y, text, color) {
    this.popups.push({ x, y, text, color, t: 0, life: 1.0 });
  }

  _syncHUD() {
    this.elMode.textContent = `${MODES[this.mode].label} · R${this.round}`;
    this.elScore.textContent = `${this.score} pts`;
    this.elCombo.textContent = this.combo > 1 ? `x${this.combo}` : '';
    this.elLives.textContent = '♥'.repeat(Math.max(0, this.lives)) + '♡'.repeat(Math.max(0, 3 - this.lives));

    const total = this.tracker.tracks.length;
    const reds = this.tracker.tracks.filter((t) => this.tracker.classify(t) === 'red').length;
    this.elAi.textContent =
      total > 0
        ? `IA: ${total} ${total === 1 ? 'vehículo' : 'vehículos'}${reds ? ` (${reds} 🔴)` : ''} · ${Math.round(this.lastAiMs)}ms`
        : `IA activa · buscando autos (${Math.round(this.lastAiMs)}ms)`;

    this.elDangerWrap.classList.toggle('hidden', this.policeDanger < 0.02);
    this.elDangerFill.style.width = `${Math.round(this.policeDanger * 100)}%`;
  }

  _updateStealth(dt) {
    const stealthMode = this.mode === 'police-stealth' || this.mode === 'combined';
    if (!stealthMode || this.gameOver) {
      this.policeDanger = Math.max(0, this.policeDanger - dt * 2);
      return;
    }

    const realCop = this.tracker.tracks.some((t) => this.tracker.classify(t) === 'police');

    // Periodic patrol siren sweeps so stealth mode is always playable on any real street
    if (this.virtualPatrolActive > 0) {
      this.virtualPatrolActive -= dt;
      if (this.virtualPatrolActive <= 0 && !this.virtualPatrolResolved) {
        this.virtualPatrolResolved = true;
        this.score += 150;
        sound.playStealthOk();
        this.setBanner('🛡️ ¡Pasó el patrullero sin verte! +150 pts', 2.4);
        if (this.mode === 'police-stealth') this._advanceRoundIfNeeded();
      }
    } else if (!realCop) {
      this.virtualPatrolTimer -= dt;
      if (this.virtualPatrolTimer <= 0) {
        this.virtualPatrolActive = 4.6;
        this.virtualPatrolResolved = false;
        this.virtualPatrolTimer = Math.max(9, 16 - this.round * 1.1) + Math.random() * 5;
        this.setBanner('🚔 ¡PATRULLERO EN LA CUADRA! Tocá Agacharse (C / Espacio)', 4.2);
      }
    }

    const threat = realCop || this.virtualPatrolActive > 0;
    if (threat) {
      sound.tickSiren(dt, 0.85);
      if (this.crouched) {
        this.policeDanger = Math.max(0, this.policeDanger - dt * 0.9);
      } else {
        this.policeDanger = Math.min(1, this.policeDanger + dt * (0.48 + this.round * 0.04));
        if (this.policeDanger >= 1) {
          this._triggerSpotted('🚔 ¡Te vio el patrullero! Agachate más rápido');
        }
      }
    } else {
      this.policeDanger = Math.max(0, this.policeDanger - dt * 1.4);
    }
  }

  _loop() {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(() => this._loop());

    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0 && !this.gameOver) {
        this.banner = '';
        this.elBanner.textContent = '';
      }
    }

    // Fire AI worker frame whenever idle
    if (this.vision && this.videoEl.readyState >= 2) {
      const track = this.videoEl.srcObject?.getVideoTracks?.()[0] || null;
      const lightRes = this.lightMonitor.sampleVideo(this.videoEl, track, now);
      if (lightRes.state) {
        const prevLevel = this.lightReport?.level;
        this.lightReport = lightRes.state;
        const advice = getLaLlecaAdvice(this.lightReport, {
          vrSupported: this.vrSupported,
          arSupported: this.xrSupported,
          mode: this.mode,
          inCamera2D: true
        });
        if (lightRes.changed || prevLevel !== this.lightReport.level) {
          this.onLightUpdate?.(this.lightReport);
          this._renderLightTip(false);
        } else {
          this.elLightBtn.textContent = `${advice.meta.icon} ${advice.meta.shortLabel} (${this.lightReport.score}%)`;
        }
        if (advice.meta.poorForCamera) {
          this.poorLightSec += dt;
          if (this.poorLightSec >= 2.8 && this.dismissedLightLevel !== this.lightReport.level && this.elLightTip.hidden) {
            this._renderLightTip(true);
          }
        } else {
          this.poorLightSec = 0;
        }
      }

      const pending = this.vision.analyze(this.videoEl);
      if (pending) {
        pending.then((autos) => {
          if (!this.active) return;
          this.lastAiMs = this.vision.getLastMs();
          this.tracker.update(autos, performance.now());
          if (this.tracker.tracks.length > 0) this.noCarSeconds = 0;
          this._syncHUD();
        });
      }
    }

    this.tracker.predictStep(dt);
    this._updateStealth(dt);

    if (this.tracker.tracks.length === 0) {
      this.noCarSeconds += dt;
    }

    this._render(dt, dpr);
  }

  _render(dt, dpr) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Subtle red/blue alert vignette when police threat is active
    if (this.policeDanger > 0.05) {
      const flash = Math.floor(performance.now() / 180) % 2 === 0;
      ctx.save();
      ctx.strokeStyle = this.crouched
        ? 'rgba(74, 222, 128, 0.5)'
        : flash
          ? `rgba(255, 45, 85, ${0.25 + this.policeDanger * 0.45})`
          : `rgba(59, 130, 246, ${0.25 + this.policeDanger * 0.45})`;
      ctx.lineWidth = 18 * dpr;
      ctx.strokeRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }

    const rect = this._getVideoRect();

    // Draw tracked vehicles
    for (const tr of this.tracker.tracks) {
      const kind = this.tracker.classify(tr);
      const box = this._trackToCanvas(tr, rect);
      const isTarget =
        this.mode === 'chaos' ||
        ((this.mode === 'tomatoes' || this.mode === 'baseball') && kind !== 'police') ||
        (this.mode === 'police-stealth' && kind !== 'police') ||
        ((this.mode === 'red-only' || this.mode === 'combined') && (kind === 'red' || kind === 'gold'));

      const strokeColor =
        kind === 'police'
          ? '#3b82f6'
          : kind === 'red'
            ? '#ff3b5c'
            : kind === 'gold'
              ? '#facc15'
              : isTarget
                ? '#38bdf8'
                : 'rgba(148, 163, 184, 0.85)';

      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = (isTarget ? 4.5 : 2.5) * dpr;

      // Bounding corners + target circle for valid targets
      const left = box.x - box.bw / 2;
      const top = box.y - box.bh / 2;
      ctx.strokeRect(left, top, box.bw, box.bh);

      if (isTarget) {
        ctx.beginPath();
        ctx.arc(box.x, box.y, Math.min(box.bw, box.bh) * 0.34, 0, Math.PI * 2);
        ctx.stroke();
        const ch = 12 * dpr;
        ctx.beginPath();
        ctx.moveTo(box.x - ch, box.y);
        ctx.lineTo(box.x + ch, box.y);
        ctx.moveTo(box.x, box.y - ch);
        ctx.lineTo(box.x, box.y + ch);
        ctx.stroke();
      }

      // Label pill above box
      const tag =
        kind === 'police'
          ? '🚔 PATRULLERO'
          : kind === 'red'
            ? `🎯 ${tr.label.toUpperCase()}`
            : kind === 'gold'
              ? `⭐ ${tr.label.toUpperCase()}`
              : !isTarget && (this.mode === 'red-only' || this.mode === 'combined')
                ? `${tr.label} (NO)`
                : tr.label;

      ctx.font = `800 ${15 * dpr}px system-ui, sans-serif`;
      const tw = ctx.measureText(tag).width + 18 * dpr;
      const th = 26 * dpr;
      const ty = Math.max(8 * dpr, top - th - 6 * dpr);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath();
      ctx.roundRect(box.x - tw / 2, ty, tw, th, 8 * dpr);
      ctx.fill();
      ctx.fillStyle = strokeColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, box.x, ty + th / 2);
      ctx.restore();
    }

    // 2D Tomato splats on canvas
    for (let i = this.splats2D.length - 1; i >= 0; i--) {
      const sp = this.splats2D[i];
      sp.t += dt;
      if (sp.t >= sp.life) {
        this.splats2D.splice(i, 1);
        continue;
      }
      const alpha = sp.t > sp.life - 1.0 ? Math.max(0, (sp.life - sp.t) / 1.0) : 0.92;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(sp.x, sp.y);
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      for (let k = 0; k < 12; k++) {
        const ang = (k / 12) * Math.PI * 2 + sp.seed;
        const r = sp.rad * (k % 2 === 0 ? 1.05 : 0.56);
        const px = Math.cos(ang) * r;
        const py = Math.sin(ang) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      for (let k = 0; k < 5; k++) {
        const ang = k * 1.25 + sp.seed;
        ctx.beginPath();
        ctx.ellipse(Math.cos(ang) * sp.rad * 0.35, Math.sin(ang) * sp.rad * 0.35, 3 * dpr, 1.7 * dpr, ang, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Spawn & render 2D passing urban pigeons in Baseball mode
    if (this.mode === 'baseball' && !this.gameOver) {
      this.pigeonSpawn2D -= dt;
      if (this.pigeonSpawn2D <= 0 && this.pigeons2D.filter((p) => p.state === 'cruising').length < 3) {
        const fromLeft = Math.random() < 0.5;
        this.pigeons2D.push({
          state: 'cruising',
          x: fromLeft ? -40 * dpr : this.canvas.width + 40 * dpr,
          y: this.canvas.height * (0.24 + Math.random() * 0.34),
          vx: (fromLeft ? 1 : -1) * (150 + Math.random() * 110) * dpr,
          phase: Math.random() * Math.PI * 2,
          rot: 0
        });
        sound.playPigeonCoo();
        this.pigeonSpawn2D = 2.0 + Math.random() * 1.8;
      }
    }

    for (let i = this.pigeons2D.length - 1; i >= 0; i--) {
      const pg = this.pigeons2D[i];
      if (pg.state === 'cruising') {
        pg.phase += dt * 11;
        pg.x += pg.vx * dt;
        pg.y += Math.sin(pg.phase * 0.5) * 28 * dpr * dt;
        const sc = 26 * dpr;
        ctx.save();
        ctx.translate(pg.x, pg.y);
        ctx.scale(pg.vx >= 0 ? 1 : -1, 1);
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.ellipse(0, 0, sc, sc * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(sc * 0.68, -sc * 0.25, sc * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.ellipse(-sc * 0.1, -sc * 0.2 + Math.sin(pg.phase) * sc * 0.45, sc * 0.65, sc * 0.24, -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(sc * 0.98, -sc * 0.28);
        ctx.lineTo(sc * 1.32, -sc * 0.18);
        ctx.lineTo(sc * 0.98, -sc * 0.1);
        ctx.fill();
        ctx.restore();
        if (pg.x < -80 * dpr || pg.x > this.canvas.width + 80 * dpr) {
          this.pigeons2D.splice(i, 1);
        }
      } else {
        pg.t += dt;
        const p = Math.min(1, pg.t / pg.duration);
        const x = pg.sx + (pg.tx - pg.sx) * p;
        const y = pg.sy + (pg.ty - pg.sy) * p - Math.sin(p * Math.PI) * 90 * dpr;
        const sc = (28 - p * 15) * dpr;
        pg.rot += (pg.state === 'ko' ? 20 : 9) * dt;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(pg.rot);
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.ellipse(0, 0, sc, sc * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        if (pg.state !== 'scared') {
          ctx.fillStyle = '#fde047';
          ctx.font = `900 ${16 * dpr}px system-ui, sans-serif`;
          ctx.fillText('★', -sc * 0.7, -sc * 0.7);
          ctx.fillText('★', sc * 0.4, -sc * 0.5);
        }
        ctx.restore();
        if (p >= 1) {
          this.pigeons2D.splice(i, 1);
          this._resolve2DPigeonImpact(pg);
        }
      }
    }

    // 2D Bat swing visual arc
    if (this.batSwing2D) {
      this.batSwing2D.t += dt;
      const p = Math.min(1, this.batSwing2D.t / this.batSwing2D.duration);
      ctx.save();
      ctx.strokeStyle = `rgba(250, 204, 21, ${(1 - p) * 0.85})`;
      ctx.lineWidth = (18 * (1 - p * 0.4)) * dpr;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(
        this.canvas.width * 0.55,
        this.canvas.height * 0.85,
        this.canvas.height * 0.48,
        Math.PI * (1.1 + p * 0.65),
        Math.PI * (1.32 + p * 0.65)
      );
      ctx.stroke();
      ctx.restore();
      if (p >= 1) this.batSwing2D = null;
    }

    // Flying parabolic & self-tossed 2D tomatoes
    for (let i = this.tomatoes2D.length - 1; i >= 0; i--) {
      const tm = this.tomatoes2D[i];
      if (tm.isSelfToss) {
        tm.t += dt;
        tm.vy += this.canvas.height * 1.35 * dt;
        tm.x += tm.vx * dt;
        tm.y += tm.vy * dt;
        tm.rot += tm.rotVel * dt;
        const radius = 36 * dpr;
        ctx.save();
        ctx.translate(tm.x, tm.y);
        ctx.rotate(tm.rot);
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.ellipse(0, 0, radius * 1.08, radius * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#16a34a';
        ctx.beginPath();
        ctx.arc(0, -radius * 0.72, radius * 0.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (tm.y > this.canvas.height + 60 * dpr || tm.t > 2.2) {
          this.tomatoes2D.splice(i, 1);
        }
        continue;
      }

      tm.t += dt;
      const p = Math.min(1, tm.t / tm.duration);
      const x = tm.sx + (tm.tx - tm.sx) * p;
      const y = tm.sy + (tm.ty - tm.sy) * p - Math.sin(p * Math.PI) * tm.arcHeight;
      const radius = (34 - p * 21) * dpr;
      tm.rot += tm.rotVel * dt;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(tm.rot);
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 1.08, radius * 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 220, 220, 0.38)';
      ctx.beginPath();
      ctx.ellipse(-radius * 0.32, -radius * 0.25, radius * 0.28, radius * 0.16, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.arc(0, -radius * 0.72, radius * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (p >= 1) {
        this.tomatoes2D.splice(i, 1);
        this._resolve2DTomatoImpact(tm.tx, tm.ty, tm.force01, tm.batted, tm.sweet);
      }
    }

    // Smoke puffs
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const pf = this.puffs[i];
      pf.t += dt;
      const k = pf.t / 1.1;
      if (k >= 1) {
        this.puffs.splice(i, 1);
        continue;
      }
      ctx.fillStyle = `rgba(226, 232, 240, ${0.75 * (1 - k)})`;
      for (let m = 0; m < 5; m++) {
        ctx.beginPath();
        ctx.arc(
          pf.x + Math.cos(m * 1.3) * pf.rad * 0.45,
          pf.y + Math.sin(m * 1.7) * pf.rad * 0.35,
          pf.rad * (0.45 + k * 0.45),
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }

    // Explosion particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += dt;
      if (p.t >= p.life) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 620 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.globalAlpha = 1 - p.t / p.life;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size * dpr, p.size * dpr);
    }
    ctx.globalAlpha = 1;

    // Score popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.t += dt;
      if (pop.t >= pop.life) {
        this.popups.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = 1 - pop.t / pop.life;
      ctx.font = `900 ${32 * dpr}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 6 * dpr;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(pop.text, pop.x, pop.y - pop.t * 60 * dpr);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y - pop.t * 60 * dpr);
      ctx.restore();
    }

    // Sniper scope reticle when zoomed
    if (this.zoom > 1) {
      const cx = this.canvas.width / 2;
      const cy = this.canvas.height / 2;
      const r = Math.min(this.canvas.width, this.canvas.height) * 0.4;
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.lineWidth = 9 * dpr;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 2.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx - 14 * dpr, cy);
      ctx.moveTo(cx + 14 * dpr, cy);
      ctx.lineTo(cx + r, cy);
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy - 14 * dpr);
      ctx.moveTo(cx, cy + 14 * dpr);
      ctx.lineTo(cx, cy + r);
      ctx.stroke();

      ctx.fillStyle = '#ff3b5c';
      ctx.beginPath();
      ctx.arc(cx, cy, 3.5 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
