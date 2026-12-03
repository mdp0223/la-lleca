import * as THREE from 'three';
import { StreetSystem, MAPS } from './environment.js';
import { XRHud } from './xr-hud.js';
import { LaLlecaGame, MODES } from './game.js';
import { createCarVision, listVideoDevices, openCameraStream, saveCameraId } from './vision.js';
import { Camera2DGame } from './camera-2d.js';
import { CameraXRGame } from './camera-xr.js';
import './style.css';

const canvas = document.getElementById('app-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
const vrSkyColor = new THREE.Color(0x0f172a);
scene.background = vrSkyColor;

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 220);
camera.position.set(0, 1.62, 0.2);

// Player rig allows smooth walking in VR (stick) while keeping 6DoF free in MR!
const playerRig = new THREE.Group();
scene.add(playerRig);
playerRig.add(camera);

// Lighting
scene.add(new THREE.HemisphereLight(0xcbd5e1, 0x334155, 1.1));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.35);
sun.position.set(12, 24, 14);
scene.add(sun);

const street = new StreetSystem(scene);
const hud = new XRHud(scene);
const game = new LaLlecaGame(scene, street, hud);

// Shared Camera AI state
const aiState = {
  vision: null,
  stream: null,
  videoEl: null, // hidden live video used by CameraXRGame
  devices: [],
  deviceIdx: 0,
  fileUrl: null,
  arSupported: false,
  vrSupported: false
};

let xrModeKind = 'virtual'; // 'virtual' | 'camera-ai'
let pendingFallback2DMode = null;

// Desktop / XR state
let currentSession = null;
let isMRSession = false;
let desktopPlaying = false;
let desktopCrouch = false;
let viewBaseYaw = 0;
let desktopYaw = 0;
let desktopPitch = -0.26;
const mouseNdc = new THREE.Vector2(0, 0);
const raycaster = new THREE.Raycaster();
const tempMatrix = new THREE.Matrix4();
const headWorldPos = new THREE.Vector3();
const headWorldQuat = new THREE.Quaternion();
const headWorldScale = new THREE.Vector3();

// PC / Mobile balcony movement & touch aim state
const moveState = { left: false, right: false, fwd: false, back: false };
let mobileCrouchToggle = false;
let touchDrag = null;

// DOM UI wiring
const overlay = document.getElementById('menu-overlay');
const desktopHud = document.getElementById('desktop-hud');
const camera2DRoot = document.getElementById('camera-2d-root');
const videoFileInput = document.getElementById('video-file-input');

const btnMR = document.getElementById('btn-mr');
const btnVR = document.getElementById('btn-vr');
const btnDesktop = document.getElementById('btn-desktop');
const btnAi2D = document.getElementById('btn-ai-2d');
const btnAiXR = document.getElementById('btn-ai-xr');
const btnAiVideo = document.getElementById('btn-ai-video');
const xrNote = document.getElementById('xr-note');
const aiStatus = document.getElementById('ai-status');
const aiNote = document.getElementById('ai-note');

let selectedMode = 'combined';
document.querySelectorAll('.mode-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.mode-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    selectedMode = card.dataset.mode;
  });
});

let selectedMap = 'balcony';
const dFlipBtn = document.getElementById('d-flip-view');
document.querySelectorAll('.map-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.map-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    selectedMap = card.dataset.map;
  });
});

function applySelectedMap(isMR = false) {
  const mapId = isMR ? 'balcony' : selectedMap;
  street.setMap(mapId);
  const cfg = MAPS[mapId] || MAPS.balcony;
  vrSkyColor.setHex(cfg.skyColor);
  scene.background = isMR ? null : vrSkyColor;
  dFlipBtn.classList.toggle('hidden', !cfg.canLook360);
}

function flipBridgeView() {
  if (!street.getMapConfig().canLook360) return;
  viewBaseYaw += Math.PI;
  desktopYaw += Math.PI;
}

// Initialize Camera XR and Camera 2D engines
const cameraXR = new CameraXRGame(scene, hud, {
  onFallback2D: (mode) => {
    pendingFallback2DMode = mode;
    if (currentSession) currentSession.end().catch(() => {});
  }
});

const camera2D = new Camera2DGame(camera2DRoot, {
  xrSupported: false,
  onExit: () => {
    stopCameraStream();
    overlay.classList.remove('hidden');
  },
  onSwitchXR: (mode) => {
    selectedMode = mode;
    launchCameraAI('xr');
  },
  onSwitchCamera: () => cycleCameraDevice(),
  onPickVideoFile: () => videoFileInput.click()
});

function stopCameraStream() {
  if (aiState.stream) {
    for (const track of aiState.stream.getTracks()) track.stop();
    aiState.stream = null;
  }
  if (aiState.videoEl) {
    aiState.videoEl.srcObject = null;
  }
}

async function ensureVisionReady() {
  if (aiState.vision) return aiState.vision;
  aiStatus.textContent = '⏳ Cargando modelo IA…';
  aiNote.textContent = 'Cargando detector de vehículos (EfficientDet-Lite0, ~14 MB la primera vez)…';
  aiState.vision = await createCarVision('./vision/', { threshold: 0.32 });
  aiStatus.textContent = '✅ IA lista';
  return aiState.vision;
}

async function ensureCameraStream(deviceId = null) {
  if (aiState.stream && !deviceId) return aiState.stream;
  stopCameraStream();
  aiStatus.textContent = '📷 Pidiendo cámara…';
  const stream = await openCameraStream(deviceId);
  aiState.stream = stream;
  aiState.devices = await listVideoDevices();
  const activeId = stream.getVideoTracks()[0]?.getSettings?.().deviceId;
  const activeIdx = aiState.devices.findIndex((d) => d.deviceId === activeId);
  if (activeIdx >= 0) aiState.deviceIdx = activeIdx;

  if (!aiState.videoEl) {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.autoplay = true;
    aiState.videoEl = v;
  }
  aiState.videoEl.srcObject = stream;
  await aiState.videoEl.play().catch(() => {});
  for (let i = 0; i < 40 && !aiState.videoEl.videoWidth; i++) {
    await new Promise((r) => setTimeout(r, 80));
  }
  const activeLabel = aiState.devices[aiState.deviceIdx]?.label || '';
  const suffix = activeLabel ? ` · ${activeLabel}` : '';
  aiStatus.textContent = `✅ Cámara ${aiState.videoEl.videoWidth}×${aiState.videoEl.videoHeight}${suffix}`;
  return stream;
}

async function cycleCameraDevice() {
  try {
    const devices = await listVideoDevices();
    aiState.devices = devices;
    if (devices.length <= 1) {
      camera2D.setBanner('Solo se detectó 1 cámara en este dispositivo', 2.2);
      return;
    }
    const activeId = aiState.stream?.getVideoTracks?.()[0]?.getSettings?.().deviceId;
    const currentIdx = devices.findIndex((d) => d.deviceId === activeId);
    aiState.deviceIdx = ((currentIdx >= 0 ? currentIdx : aiState.deviceIdx) + 1) % devices.length;
    const chosen = devices[aiState.deviceIdx];
    saveCameraId(chosen.deviceId);
    const stream = await ensureCameraStream(chosen.deviceId);
    camera2D.setVideoSource({ stream });
    const dims = aiState.videoEl?.videoWidth ? ` (${aiState.videoEl.videoWidth}×${aiState.videoEl.videoHeight})` : '';
    camera2D.setBanner(`Cámara ${aiState.deviceIdx + 1}/${devices.length}: ${chosen.label || `#${aiState.deviceIdx + 1}`}${dims}`, 2.6);
  } catch (err) {
    camera2D.setBanner(`No se pudo cambiar cámara: ${err.message}`, 3);
  }
}

async function launchCameraAI(viewKind) {
  btnAi2D.disabled = true;
  btnAiXR.disabled = true;
  try {
    const [vision, stream] = await Promise.all([ensureVisionReady(), ensureCameraStream()]);
    aiNote.textContent = 'Detector IA y cámara listos.';

    if (viewKind === '2d') {
      overlay.classList.add('hidden');
      desktopHud.classList.add('hidden');
      camera2D.setXRSupported(aiState.arSupported);
      camera2D.start({ vision, stream, mode: selectedMode });
    } else {
      await startXR('immersive-ar', 'camera-ai');
    }
  } catch (err) {
    aiStatus.textContent = '⚠️ Error cámara/IA';
    const isPerm = err?.name === 'NotAllowedError';
    aiNote.textContent = isPerm
      ? 'Permiso de cámara denegado. En Meta Quest 3: abrí permisos del sitio y activá "Cámaras del visor".'
      : `No se pudo iniciar la cámara IA: ${err?.message || err}`;
  } finally {
    btnAi2D.disabled = false;
    btnAiXR.disabled = !aiState.arSupported;
  }
}

videoFileInput.addEventListener('change', async () => {
  const file = videoFileInput.files?.[0];
  videoFileInput.value = '';
  if (!file) return;

  btnAiVideo.disabled = true;
  try {
    const vision = await ensureVisionReady();
    if (aiState.fileUrl) URL.revokeObjectURL(aiState.fileUrl);
    aiState.fileUrl = URL.createObjectURL(file);
    stopCameraStream();
    overlay.classList.add('hidden');
    desktopHud.classList.add('hidden');
    camera2D.setXRSupported(false);
    camera2D.start({ vision, fileUrl: aiState.fileUrl, mode: selectedMode });
  } catch (err) {
    aiStatus.textContent = '⚠️ Error IA';
    aiNote.textContent = `No se pudo cargar el video: ${err?.message || err}`;
  } finally {
    btnAiVideo.disabled = false;
  }
});

btnAi2D.addEventListener('click', () => launchCameraAI('2d'));
btnAiXR.addEventListener('click', () => launchCameraAI('xr'));
btnAiVideo.addEventListener('click', () => videoFileInput.click());

// Quest 3 Controllers + laser beams
const controllers = [];
function buildController(index) {
  const ctrl = renderer.xr.getController(index);
  playerRig.add(ctrl);

  const gripGeo = new THREE.BoxGeometry(0.045, 0.055, 0.16);
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.5 });
  const barrel = new THREE.Mesh(gripGeo, gripMat);
  barrel.position.set(0, 0, -0.06);
  ctrl.add(barrel);

  const lineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -40)
  ]);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 });
  const laser = new THREE.Line(lineGeo, lineMat);
  ctrl.add(laser);

  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.12, 0.2, 20),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, depthTest: false })
  );
  reticle.visible = false;
  scene.add(reticle);

  ctrl.userData = { index, laser, lineMat, reticle, gamepad: null, handedness: null };

  ctrl.addEventListener('connected', (e) => {
    ctrl.userData.gamepad = e.data.gamepad || null;
    ctrl.userData.handedness = e.data.handedness || null;
  });
  ctrl.addEventListener('disconnected', () => {
    ctrl.userData.gamepad = null;
    ctrl.userData.handedness = null;
    reticle.visible = false;
  });

  ctrl.addEventListener('selectstart', () => {
    tempMatrix.identity().extractRotation(ctrl.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

    const res = xrModeKind === 'camera-ai' ? cameraXR.handleShot(raycaster) : game.handleShot(raycaster);
    const gp = ctrl.userData.gamepad;
    const actuator = gp?.hapticActuators?.[0];
    if (actuator?.pulse) {
      actuator.pulse(res.penalty ? 0.9 : res.good ? 0.65 : 0.3, res.penalty ? 180 : 65);
    }

    lineMat.color.setHex(res.penalty ? 0xff3b5c : res.good ? 0xfacc15 : 0xffffff);
    setTimeout(() => lineMat.color.setHex(0x38bdf8), 90);
  });

  controllers.push(ctrl);
}
buildController(0);
buildController(1);

// Detect WebXR capabilities (Quest 3 browser)
async function checkXR() {
  if (!navigator.xr) {
    xrNote.textContent = 'WebXR no detectado en este navegador. Podés usar Cámara IA en Vista 2D o Modo PC 3D.';
    btnMR.disabled = true;
    btnVR.disabled = true;
    btnAiXR.disabled = true;
    return;
  }
  const [arOk, vrOk] = await Promise.all([
    navigator.xr.isSessionSupported('immersive-ar').catch(() => false),
    navigator.xr.isSessionSupported('immersive-vr').catch(() => false)
  ]);
  aiState.arSupported = arOk;
  aiState.vrSupported = vrOk;
  btnMR.disabled = !arOk;
  btnAiXR.disabled = !arOk;
  btnVR.disabled = !vrOk;
  camera2D.setXRSupported(arOk);

  if (arOk && vrOk) {
    xrNote.textContent = '✅ Meta Quest detectado: podés probar Cámara IA en 2D o en Realidad Mixta Inmersiva.';
  } else if (vrOk) {
    xrNote.textContent = '✅ Visor VR detectado (Realidad Virtual + Cámara IA 2D listos).';
  } else {
    xrNote.textContent = 'Navegador sin sesión inmersiva: usá Cámara IA Vista 2D o Modo PC 3D.';
  }
}
checkXR();

async function startXR(sessionMode, kind = 'virtual') {
  if (!navigator.xr) return;
  try {
    const session = await navigator.xr.requestSession(sessionMode, {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
    });
    currentSession = session;
    xrModeKind = kind;
    isMRSession = sessionMode === 'immersive-ar';
    desktopPlaying = false;
    playerRig.position.set(0, 0, 0);
    playerRig.rotation.set(0, 0, 0);

    applySelectedMap(isMRSession);
    renderer.setClearAlpha(isMRSession ? 0 : 1);
    street.setMRMode(isMRSession);
    hud.setVisible(true);

    if (kind === 'camera-ai') {
      game.clearVehicles();
      game.running = false;
      hud.setActionLabel('action:calibrate', '📷 Vista 2D', '#f59e0b');
    } else {
      cameraXR.stop();
      hud.setActionLabel('action:calibrate', '📏 Calibrar', '#10b981');
    }

    overlay.classList.add('hidden');
    desktopHud.classList.add('hidden');
    camera2DRoot.classList.add('hidden');

    session.addEventListener('end', () => {
      currentSession = null;
      isMRSession = false;
      scene.background = vrSkyColor;
      renderer.setClearAlpha(1);
      street.setMRMode(false);
      hud.setVisible(false);
      cameraXR.stop();

      if (pendingFallback2DMode) {
        const modeToOpen = pendingFallback2DMode;
        pendingFallback2DMode = null;
        selectedMode = modeToOpen;
        launchCameraAI('2d');
      } else {
        stopCameraStream();
        overlay.classList.remove('hidden');
      }
    });

    await renderer.xr.setSession(session);

    if (kind === 'camera-ai') {
      cameraXR.start({ vision: aiState.vision, videoEl: aiState.videoEl, mode: selectedMode });
    } else {
      game.start(selectedMode);
      if (isMRSession) {
        game.setBanner('MR listo · Tocá "Calibrar" en el panel para alinear con tu calle real', 5);
      }
    }
  } catch (err) {
    xrNote.textContent = `No se pudo abrir ${sessionMode}: ${err.message}`;
  }
}

btnMR.addEventListener('click', () => startXR('immersive-ar', 'virtual'));
btnVR.addEventListener('click', () => startXR('immersive-vr', 'virtual'));

btnDesktop.addEventListener('click', () => {
  xrModeKind = 'virtual';
  desktopPlaying = true;
  mobileCrouchToggle = false;
  desktopCrouch = false;
  playerRig.position.set(0, 0, 0);
  playerRig.rotation.set(0, 0, 0);
  applySelectedMap(false);
  const isBridge = selectedMap === 'puente-illia';
  camera.position.set(0, 1.62, isBridge ? 0 : 0.2);
  viewBaseYaw = 0;
  desktopYaw = 0;
  desktopPitch = isBridge ? -0.34 : -0.26;
  street.setMRMode(false);
  hud.setVisible(false);
  overlay.classList.add('hidden');
  desktopHud.classList.remove('hidden');
  game.start(selectedMode);
  if (isBridge) {
    game.setBanner('🌉 Puente Dr. Arturo Illia · Tocá "Otro lado" (o Q) / arrastrá para mirar ambos lados', 5);
  }
});

// Desktop / Mobile 3D HUD buttons & controls
document.getElementById('d-menu').addEventListener('click', () => {
  desktopPlaying = false;
  desktopHud.classList.add('hidden');
  overlay.classList.remove('hidden');
});
document.getElementById('d-restart').addEventListener('click', () => game.start(game.mode));
dFlipBtn.addEventListener('click', () => flipBridgeView());

document.querySelectorAll('#desktop-hud .d-mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => game.setMode(btn.dataset.mode));
});

// On-screen balcony movement D-pad (mobile & touch)
document.querySelectorAll('.dpad-btn').forEach((btn) => {
  const dir = btn.dataset.move;
  const setDown = (val) => {
    moveState[dir] = val;
    btn.classList.toggle('pressed', val);
  };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btn.setPointerCapture(e.pointerId);
    setDown(true);
  });
  btn.addEventListener('pointerup', () => setDown(false));
  btn.addEventListener('pointercancel', () => setDown(false));
});

const dCrouchBtn = document.getElementById('d-crouch-btn');
dCrouchBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  mobileCrouchToggle = !mobileCrouchToggle;
  dCrouchBtn.textContent = mobileCrouchToggle ? '🛡️ AGACHADO' : '🛡️ Agacharse';
  dCrouchBtn.classList.toggle('ok', mobileCrouchToggle);
});

window.addEventListener('mousemove', (e) => {
  if (!desktopPlaying) return;
  mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
  const can360 = street.getMapConfig().canLook360;
  desktopYaw = viewBaseYaw - mouseNdc.x * (can360 ? 0.95 : 0.65);
  desktopPitch = (can360 ? -0.34 : -0.26) + mouseNdc.y * 0.36;
});

canvas.addEventListener('pointerdown', (e) => {
  if (!desktopPlaying) return;
  if (e.pointerType === 'mouse') {
    if (e.button !== 0) return;
    mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouseNdc, camera);
    game.handleShot(raycaster);
    return;
  }
  // Touch: track drag to look around, or quick tap to shoot
  touchDrag = {
    id: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    moved: 0,
    t0: performance.now()
  };
});

canvas.addEventListener('pointermove', (e) => {
  if (!desktopPlaying || !touchDrag || e.pointerId !== touchDrag.id) return;
  const dx = e.clientX - touchDrag.lastX;
  const dy = e.clientY - touchDrag.lastY;
  touchDrag.lastX = e.clientX;
  touchDrag.lastY = e.clientY;
  touchDrag.moved += Math.hypot(dx, dy);
  if (street.getMapConfig().canLook360) {
    desktopYaw -= dx * 0.0052;
    viewBaseYaw = desktopYaw;
  } else {
    desktopYaw = THREE.MathUtils.clamp(desktopYaw - dx * 0.0045, -1.2, 1.2);
  }
  desktopPitch = THREE.MathUtils.clamp(desktopPitch - dy * 0.0038, -0.92, 0.3);
});

canvas.addEventListener('pointerup', (e) => {
  if (!desktopPlaying || !touchDrag || e.pointerId !== touchDrag.id) return;
  const dtMs = performance.now() - touchDrag.t0;
  const isTap = touchDrag.moved < 16 && dtMs < 320;
  touchDrag = null;
  if (isTap) {
    mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouseNdc, camera);
    game.handleShot(raycaster);
  }
});

canvas.addEventListener('pointercancel', () => {
  touchDrag = null;
});

window.addEventListener('keydown', (e) => {
  if (!desktopPlaying) return;
  if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'Space') desktopCrouch = true;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') moveState.left = true;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') moveState.right = true;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') moveState.fwd = true;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') moveState.back = true;
  if (e.code === 'KeyQ' || e.code === 'KeyE') flipBridgeView();
  if (e.key === '1') game.setMode('red-only');
  if (e.key === '2') game.setMode('police-stealth');
  if (e.key === '3') game.setMode('chaos');
  if (e.key === '4') game.setMode('combined');
  if (e.key === 'r' || e.key === 'R') game.start(game.mode);
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'Space') desktopCrouch = false;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') moveState.left = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') moveState.right = false;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') moveState.fwd = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') moveState.back = false;
});

// Sync desktop HTML HUD
const dScore = document.getElementById('d-score');
const dCombo = document.getElementById('d-combo');
const dLives = document.getElementById('d-lives');
const dRound = document.getElementById('d-round');
const dMode = document.getElementById('d-mode');
const dCrouch = document.getElementById('d-crouch');
const dBanner = document.getElementById('d-banner');
const dDanger = document.getElementById('d-danger-fill');

game.onStateChange = (s) => {
  if (!desktopPlaying) return;
  dScore.textContent = `${s.score} pts`;
  dCombo.textContent = s.combo > 1 ? `x${s.combo}` : '';
  dLives.textContent = '♥'.repeat(Math.max(0, s.lives)) + '♡'.repeat(Math.max(0, 3 - s.lives));
  dRound.textContent = `Ronda ${s.round}`;
  dMode.textContent = MODES[s.mode].label;
  dCrouch.textContent = s.crouched ? '🛡️ AGACHADO' : s.policeDanger > 0.05 ? '🚔 ¡AGACHATE! (C / Espacio)' : 'Parado (C / Espacio para agacharte)';
  dCrouch.className = s.crouched ? 'pill ok' : s.policeDanger > 0.05 ? 'pill danger' : 'pill';
  dBanner.textContent = s.banner || '';
  dDanger.style.width = `${Math.round(s.policeDanger * 100)}%`;
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Main loop
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());
  const isXR = renderer.xr.isPresenting;

  if (isXR) {
    const xrCam = renderer.xr.getCamera();
    xrCam.matrixWorld.decompose(headWorldPos, headWorldQuat, headWorldScale);

    let hoveredHudBtn = null;
    const hitMeshes = xrModeKind === 'camera-ai' ? cameraXR.getHitMeshes() : game.getHitMeshes();

    for (const ctrl of controllers) {
      const gp = ctrl.userData.gamepad;
      if (gp && gp.axes && gp.axes.length >= 4) {
        const axX = gp.axes[2] || 0;
        const axY = gp.axes[3] || 0;
        const isLeft = ctrl.userData.handedness === 'left' || (!ctrl.userData.handedness && ctrl.userData.index === 0);

        if (xrModeKind === 'camera-ai') {
          if (isLeft) cameraXR.nudgeCalibration(axX, axY, dt);
        } else if (!isMRSession && isLeft) {
          // VR virtual balcony / bridge smooth locomotion via left thumbstick (head-relative!)
          if (Math.abs(axX) > 0.18 || Math.abs(axY) > 0.18) {
            const bounds = street.getMapConfig().bounds;
            const speed = 2.8;
            const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(headWorldQuat);
            fwd.y = 0;
            if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);
            fwd.normalize();
            const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
            playerRig.position.x = THREE.MathUtils.clamp(
              playerRig.position.x + (right.x * axX - fwd.x * axY) * speed * dt,
              bounds.minX,
              bounds.maxX
            );
            playerRig.position.z = THREE.MathUtils.clamp(
              playerRig.position.z + (right.z * axX - fwd.z * axY) * speed * dt,
              bounds.minZ,
              bounds.maxZ
            );
          }
        } else if (!isMRSession && !isLeft && street.getMapConfig().canLook360) {
          // Right thumbstick smooth turn on 360° bridge map
          if (Math.abs(axX) > 0.22) {
            playerRig.rotation.y -= axX * 1.9 * dt;
          }
        } else if (isMRSession && (Math.abs(axX) > 0.35 || Math.abs(axY) > 0.35)) {
          // MR virtual cars: fine-tune street alignment with stick while walking physically in 6DoF!
          street.nudge(axY * -5 * dt, 0);
          if (isLeft) street.nudge(0, -axY * 3 * dt);
        }
      }

      tempMatrix.identity().extractRotation(ctrl.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

      const uiHits = raycaster.intersectObjects(hud.getInteractiveMeshes(), false);
      if (uiHits.length > 0) {
        hoveredHudBtn = uiHits[0].object;
        ctrl.userData.reticle.visible = false;
      } else {
        const carHits = raycaster.intersectObjects(hitMeshes, false);
        if (carHits.length > 0) {
          ctrl.userData.reticle.visible = true;
          ctrl.userData.reticle.position.copy(carHits[0].point);
          ctrl.userData.reticle.lookAt(headWorldPos);
          ctrl.userData.reticle.material.color.setHex(0xfacc15);
        } else {
          ctrl.userData.reticle.visible = false;
        }
      }
    }
    hud.highlightButton(hoveredHudBtn);
    hud.followPlayer(headWorldPos, headWorldQuat, dt, isMRSession, street.getMapConfig().canLook360);

    if (xrModeKind === 'camera-ai') {
      cameraXR.update(dt, xrCam);
    } else {
      street.update(dt, headWorldPos);
      game.update(dt, headWorldPos, true, false);
    }
  } else if (!camera2D.active) {
    // PC / Mobile smooth camera-relative walking along balcony or bridge
    const bounds = street.getMapConfig().bounds;
    const walkSpeed = street.mapId === 'puente-illia' ? 3.2 : 2.8;
    const strafe = (moveState.right ? 1 : 0) - (moveState.left ? 1 : 0);
    const forwardInput = (moveState.fwd ? 1 : 0) - (moveState.back ? 1 : 0);
    if (strafe !== 0 || forwardInput !== 0) {
      const yaw = camera.rotation.y;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      camera.position.x = THREE.MathUtils.clamp(
        camera.position.x + (fwdX * forwardInput + rightX * strafe) * walkSpeed * dt,
        bounds.minX,
        bounds.maxX
      );
      camera.position.z = THREE.MathUtils.clamp(
        camera.position.z + (fwdZ * forwardInput + rightZ * strafe) * walkSpeed * dt,
        bounds.minZ,
        bounds.maxZ
      );
    }

    const crouchedNow = desktopCrouch || mobileCrouchToggle;
    const targetY = crouchedNow ? 0.88 : 1.62;
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, 0.2);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = THREE.MathUtils.lerp(camera.rotation.y, desktopYaw, 0.16);
    camera.rotation.x = THREE.MathUtils.lerp(camera.rotation.x, desktopPitch, 0.18);
    headWorldPos.copy(camera.position);
    street.update(dt, headWorldPos);
    game.update(dt, headWorldPos, false, crouchedNow);
  }

  if (!camera2D.active) {
    renderer.render(scene, camera);
  }
});
