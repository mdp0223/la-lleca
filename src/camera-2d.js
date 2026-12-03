import { MODES } from './game.js';
import { sound } from './audio.js';
import { CarTracker } from './vision.js';

const ZOOM_STEPS = [1, 2, 4];

export class Camera2DGame {
  constructor(rootEl, { onExit, onSwitchXR, onSwitchCamera, onPickVideoFile, xrSupported }) {
    this.rootEl = rootEl;
    this.onExit = onExit;
    this.onSwitchXR = onSwitchXR;
    this.onSwitchCamera = onSwitchCamera;
    this.onPickVideoFile = onPickVideoFile;
    this.xrSupported = xrSupported;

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
      </div>

      <div class="cam2d-right-controls">
        <button id="cam2d-fire" class="cam2d-fire-btn" type="button" hidden>🎯<br>DISPARAR</button>
        <button id="cam2d-zoom" class="cam2d-action-btn" type="button">🔭 Mira ×1</button>
        <button id="cam2d-crouch" class="cam2d-action-btn" type="button">🛡️ Agacharse</button>
      </div>

      <div class="cam2d-bottom">
        <button class="d-mode-btn" data-mode="red-only" type="button">🎯 Rojos</button>
        <button class="d-mode-btn" data-mode="police-stealth" type="button">🚔 Policía</button>
        <button class="d-mode-btn" data-mode="chaos" type="button">💥 Caos</button>
        <button class="d-mode-btn" data-mode="combined" type="button">🔥 Rondas</button>
      </div>
    `;

    this.videoEl = this.rootEl.querySelector('#cam2d-video');
    this.canvas = this.rootEl.querySelector('#cam2d-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.elMode = this.rootEl.querySelector('#cam2d-mode');
    this.elScore = this.rootEl.querySelector('#cam2d-score');
    this.elCombo = this.rootEl.querySelector('#cam2d-combo');
    this.elAi = this.rootEl.querySelector('#cam2d-ai');
    this.elLives = this.rootEl.querySelector('#cam2d-lives');
    this.elDangerWrap = this.rootEl.querySelector('#cam2d-danger-wrap');
    this.elDangerFill = this.rootEl.querySelector('#cam2d-danger-fill');
    this.elBanner = this.rootEl.querySelector('#cam2d-banner');
    this.btnZoom = this.rootEl.querySelector('#cam2d-zoom');
    this.btnFire = this.rootEl.querySelector('#cam2d-fire');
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

    this.rootEl.querySelectorAll('.d-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.resetMatch(btn.dataset.mode));
    });

    this.btnZoom.addEventListener('click', () => {
      const next = ZOOM_STEPS[(ZOOM_STEPS.indexOf(this.zoom) + 1) % ZOOM_STEPS.length];
      this.setZoom(next);
    });

    this.btnFire.addEventListener('click', () => {
      if (!this.active || this.gameOver) return;
      this._shootAtCanvasPoint(this.canvas.width / 2, this.canvas.height / 2);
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
      this._shootAtCanvasPoint(e.offsetX * dpr, e.offsetY * dpr);
    });

    this._onKeyDown = (e) => {
      if (!this.active) return;
      if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'Space') {
        this.crouched = true;
        this._syncCrouchBtn();
      }
      if (e.key === '1') this.resetMatch('red-only');
      if (e.key === '2') this.resetMatch('police-stealth');
      if (e.key === '3') this.resetMatch('chaos');
      if (e.key === '4') this.resetMatch('combined');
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

  setXRSupported(supported) {
    this.xrSupported = supported;
    this.btnGoXR.hidden = !supported;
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
    this._syncCrouchBtn();
    this.setBanner(`Cámara IA · ${MODES[this.mode].shortDesc}`, 4.5);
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
