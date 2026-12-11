import * as THREE from 'three';

export class XRHud {
  constructor(scene) {
    this.group = new THREE.Group();
    // Positioned slightly above the balcony rail so you always see it without blocking the street
    this.group.position.set(0, 1.92, -1.65);
    this.group.rotation.x = 0.08;
    scene.add(this.group);

    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;

    const panelGeo = new THREE.PlaneGeometry(1.52, 0.36);
    const panelMat = new THREE.MeshBasicMaterial({
      map: this.tex,
      transparent: true,
      depthTest: false
    });
    this.panel = new THREE.Mesh(panelGeo, panelMat);
    this.panel.renderOrder = 20;
    this.group.add(this.panel);

    // Interactive 3D buttons along the bottom of the HUD (for Quest 3 laser clicking)
    this.buttons = [];
    this.buttonGroup = new THREE.Group();
    this.buttonGroup.position.set(0, -0.25, 0.02);
    this.group.add(this.buttonGroup);

    const modeDefs = [
      { id: 'mode:classic', label: '🍅 Clásico', color: '#dc2626' },
      { id: 'mode:chaos', label: '💥 Caos', color: '#f59e0b' },
      { id: 'mode:red-only', label: '🎯 Rojos', color: '#e63946' },
      { id: 'mode:baseball', label: '⚾ Bate', color: '#d97706' }
    ];
    const actionDefs = [
      { id: 'opt:police', label: '🚔 Pol: SÍ', color: '#2563eb' },
      { id: 'opt:arsenal', label: '🍅 Tomates', color: '#dc2626' },
      { id: 'action:calibrate', label: '📏 Calibrar', color: '#10b981' },
      { id: 'action:restart', label: '🔄 Reiniciar', color: '#475569' },
      { id: 'action:hide-hud', label: '👁️ Ocultar', color: '#334155' },
      { id: 'action:exit', label: '🚪 Salir', color: '#b91c1c' }
    ];

    const addRow = (defs, btnW, btnH, gap, yPos) => {
      const totalW = defs.length * btnW + (defs.length - 1) * gap;
      defs.forEach((def, idx) => {
        const mesh = this._createButtonMesh(def.label, def.color, btnW, btnH);
        mesh.position.set(-totalW / 2 + btnW / 2 + idx * (btnW + gap), yPos, 0);
        mesh.userData = { ...mesh.userData, hudAction: def.id, baseColor: def.color, label: def.label, isActive: false };
        mesh.renderOrder = 21;
        this.buttonGroup.add(mesh);
        this.buttons.push(mesh);
      });
    };

    addRow(modeDefs, 0.35, 0.085, 0.02, 0);
    addRow(actionDefs, 0.235, 0.082, 0.015, -0.102);

    this._lastSig = '';
    this._lastBtnSig = '';
    this.sessionActive = false;
    this.userHidden = false;
    this.setVisible(false);
  }

  _drawButtonCanvas(c, ctx, label, bgColor, isActive = false) {
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(4, 4, 248, 88, 20);
    ctx.fill();
    ctx.lineWidth = isActive ? 8 : 5;
    ctx.strokeStyle = isActive ? '#fde047' : 'rgba(255,255,255,0.45)';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 32px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 50, 232);
  }

  _createButtonMesh(label, bgColor, w, h) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d');
    this._drawButtonCanvas(c, ctx, label, bgColor, false);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.userData._canvas = c;
    mesh.userData._ctx = ctx;
    mesh.userData._tex = tex;
    mesh.userData._bg = bgColor;
    return mesh;
  }

  setActionLabel(actionId, label, bgColor = null, isActive = false) {
    const btn = this.buttons.find((b) => b.userData.hudAction === actionId);
    if (!btn) return;
    const { _canvas: c, _ctx: ctx, _tex: tex } = btn.userData;
    const bg = bgColor || btn.userData._bg;
    btn.userData.label = label;
    btn.userData._bg = bg;
    btn.userData.isActive = isActive;
    this._drawButtonCanvas(c, ctx, label, bg, isActive);
    tex.needsUpdate = true;
  }

  _syncButtonStates(state) {
    const policeOn = Boolean(state.options?.police);
    const mixedOn = state.options?.arsenal === 'mixed';
    const btnSig = `${state.mode}|${policeOn ? 1 : 0}|${mixedOn ? 1 : 0}`;
    if (btnSig === this._lastBtnSig) return;
    this._lastBtnSig = btnSig;

    for (const btn of this.buttons) {
      const act = btn.userData.hudAction;
      if (act.startsWith('mode:')) {
        const modeId = act.slice(5);
        this.setActionLabel(act, btn.userData.label, btn.userData.baseColor, modeId === state.mode);
      }
    }

    this.setActionLabel('opt:police', policeOn ? '🚔 Pol: SÍ' : '🕊️ Pol: NO', policeOn ? '#2563eb' : '#475569', policeOn);
    this.setActionLabel('opt:arsenal', mixedOn ? '🎒 Variado' : '🍅 Tomates', mixedOn ? '#ea580c' : '#dc2626', mixedOn);
  }

  setVisible(v) {
    this.sessionActive = Boolean(v);
    this.group.visible = this.sessionActive && !this.userHidden;
  }

  setUserHidden(hidden) {
    this.userHidden = Boolean(hidden);
    this.group.visible = this.sessionActive && !this.userHidden;
  }

  toggleUserHidden() {
    this.setUserHidden(!this.userHidden);
    return this.userHidden;
  }

  // Gently follow player horizontally while staying vertically anchored to standing height
  // (never sinks down with the player when physically crouching behind the balcony railing!)
  followPlayer(headPos, headQuat, dt, isMR, canLook360 = false, standingY = 1.62) {
    if (!this.group.visible) return;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(headQuat);
    forward.y = 0;
    if (forward.lengthSq() < 0.01) forward.set(0, 0, -1);
    forward.normalize();

    const anchorY = Math.max(1.58, (standingY > 0.8 ? standingY : 1.62) + 0.3);
    const followLook = isMR || canLook360;
    const target = followLook
      ? new THREE.Vector3(headPos.x + forward.x * 1.65, anchorY, headPos.z + forward.z * 1.65)
      : new THREE.Vector3(headPos.x, Math.max(1.88, anchorY), headPos.z - 1.65);

    // Only slide smoothly when player walks or turns far enough so UI doesn't jitter while aiming
    const horizDist = Math.hypot(this.group.position.x - target.x, this.group.position.z - target.z);
    if (horizDist > (followLook ? 0.55 : 0.15) || Math.abs(this.group.position.y - target.y) > 0.25) {
      const alpha = Math.min(1, dt * 3.5);
      this.group.position.lerp(target, alpha);
    }
    this.group.lookAt(headPos.x, this.group.position.y - 0.18, headPos.z);
  }

  getInteractiveMeshes() {
    return this.group.visible ? this.buttons : [];
  }

  highlightButton(meshOrNull) {
    for (const b of this.buttons) {
      b.scale.setScalar(b === meshOrNull ? 1.1 : 1.0);
    }
  }

  update(state) {
    this._syncButtonStates(state);

    const policeOn = Boolean(state.options?.police);
    const arsenal = state.options?.arsenal || 'tomatoes';
    const nextSpec = state.nextProjectileSpec;
    const sig = [
      state.mode,
      state.modeLabel,
      policeOn ? 1 : 0,
      arsenal,
      state.nextProjectile || 'tomato',
      state.hasLives ? 1 : 0,
      state.score,
      state.combo,
      state.lives,
      state.round,
      state.crouched ? 1 : 0,
      Math.round(state.policeDanger * 20),
      Math.round((state.pedestrianThreat || 0) * 15),
      (state.damageFlash || 0) > 0.08 ? 1 : 0,
      state.banner,
      state.gameOver ? 1 : 0,
      state.gameOverReason || '',
      state.lastThrow
        ? `${state.lastThrow.kind || ''}:${state.lastThrow.projectileType || ''}:${state.lastThrow.speedKmh}:${state.lastThrow.forcePct}:${state.lastThrow.sweetSpot ? 1 : 0}`
        : ''
    ].join('|');

    if (sig === this._lastSig) return;
    this._lastSig = sig;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, 1024, 256);

    const isAlert =
      (state.damageFlash || 0) > 0.08 ||
      state.policeDanger > 0.35 ||
      (state.pedestrianThreat || 0) > 0.55;

    // Background
    ctx.fillStyle = isAlert
      ? 'rgba(130, 18, 28, 0.86)'
      : 'rgba(15, 20, 30, 0.82)';
    ctx.beginPath();
    ctx.roundRect(8, 8, 1008, 240, 28);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = isAlert ? '#ff4d6d' : 'rgba(111, 155, 255, 0.55)';
    ctx.stroke();

    // Top row: Mode | Options | Round | Lives
    const optTag = `${policeOn ? '🚔 Pol' : '🕊️ Libre'} · ${arsenal === 'mixed' ? '🎒 Variado' : '🍅 Tomates'}`;
    ctx.fillStyle = '#93c5fd';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LA LLECA · ${state.modeLabel.toUpperCase()} · ${optTag}`, 36, 58, 690);

    ctx.textAlign = 'right';
    ctx.fillStyle = state.hasLives ? '#fb7185' : '#4ade80';
    const hearts = state.hasLives
      ? '♥'.repeat(Math.max(0, state.lives)) + '♡'.repeat(Math.max(0, 3 - state.lives))
      : '∞ Libre';
    ctx.fillText(`Ronda ${state.round}   ${hearts}`, 988, 58);

    // Middle row: Score + Combo + Telemetry
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 58px system-ui, sans-serif';
    ctx.fillText(`${state.score} pts`, 36, 134);

    if (state.combo > 1) {
      ctx.fillStyle = '#facc15';
      ctx.font = '900 44px system-ui, sans-serif';
      ctx.fillText(`x${state.combo}`, 350, 130);
    }

    const nextText = nextSpec ? `${nextSpec.icon} ${nextSpec.label} ${nextSpec.weightLabel || ''}`.trim() : '🍅 Tomate';
    ctx.textAlign = 'right';
    if (policeOn && state.policeDanger > 0.35 && !state.crouched) {
      ctx.fillStyle = '#fde047';
      ctx.font = '900 36px system-ui, sans-serif';
      ctx.fillText('🚔 ¡AGACHATE YA!', 988, 128, 540);
    } else if ((state.pedestrianThreat || 0) > 0.08) {
      ctx.fillStyle = '#fb923c';
      ctx.font = '900 34px system-ui, sans-serif';
      ctx.fillText('😠 ¡PEATÓN ENOJADO! ¡Tirale!', 988, 128, 540);
    } else if (policeOn && state.policeDanger > 0.05 && !state.crouched) {
      ctx.fillStyle = '#fde047';
      ctx.font = '900 36px system-ui, sans-serif';
      ctx.fillText('🚔 ¡AGACHATE YA!', 988, 128, 540);
    } else if (policeOn && state.crouched) {
      ctx.fillStyle = '#4ade80';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillText(`🛡️ AGACHADO · ${nextText}`, 988, 128, 540);
    } else if (state.mode === 'baseball') {
      if (state.lastThrow) {
        const icon = state.lastThrow.projectileIcon || '🍅';
        const tag = state.lastThrow.sweetSpot ? ' · ¡Pleno!' : '';
        ctx.fillStyle = state.lastThrow.forcePct >= 70 ? '#fde047' : '#fb923c';
        ctx.font = '800 32px system-ui, sans-serif';
        ctx.fillText(`⚾ ${icon} ${state.lastThrow.speedKmh} km/h (${state.lastThrow.forcePct}%)${tag}`, 988, 128, 560);
      } else {
        ctx.fillStyle = '#fde68a';
        ctx.font = '800 30px system-ui, sans-serif';
        ctx.fillText(`⚾ Sigue: ${nextText} · A/B/Y: mano`, 988, 128, 560);
      }
    } else if (state.lastThrow) {
      const icon = state.lastThrow.projectileIcon || '🍅';
      ctx.fillStyle = state.lastThrow.forcePct >= 75 ? '#facc15' : '#fb923c';
      ctx.font = '800 32px system-ui, sans-serif';
      ctx.fillText(`${icon} ${state.lastThrow.speedKmh} km/h (${state.lastThrow.forcePct}%) · Sigue: ${nextText}`, 988, 128, 560);
    } else {
      ctx.fillStyle = '#fca5a5';
      ctx.font = '800 31px system-ui, sans-serif';
      ctx.fillText(`En mano: ${nextText} · Agarrá y lanzá`, 988, 128, 560);
    }

    // Bottom banner / Danger bar
    if (policeOn && state.policeDanger > 0.02) {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.roundRect(36, 174, 952, 22, 11);
      ctx.fill();
      ctx.fillStyle = state.policeDanger > 0.6 ? '#ff2b4a' : '#facc15';
      ctx.beginPath();
      ctx.roundRect(36, 174, Math.min(952, 952 * state.policeDanger), 22, 11);
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = state.gameOver ? '#fda4af' : '#e2e8f0';
    ctx.font = '700 30px system-ui, sans-serif';
    const defaultHint =
      state.mode === 'baseball'
        ? 'Toque rápido eleva y batealo hacia los autos · X (izq): ocultar menú'
        : 'Mantené agarre o gatillo, mové el brazo y soltá · X (izq): ocultar menú';
    const msg = state.gameOver
      ? `${state.gameOverReason || 'FIN DE LA PARTIDA'} — ${state.score} pts · Apuntá a "Reiniciar"`
      : state.banner || defaultHint;
    ctx.fillText(msg, 512, 226, 956);

    this.tex.needsUpdate = true;
  }
}
