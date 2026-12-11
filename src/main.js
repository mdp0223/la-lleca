import * as THREE from 'three';
import { StreetSystem, MAPS } from './environment.js';
import { XRHud } from './xr-hud.js';
import { LaLlecaGame, MODES, normalizeModeId, resolveMatchOptions } from './game.js';
import {
  ControllerThrowTracker,
  createProjectileMesh,
  MIXED_PROJECTILE_POOL,
  PROJECTILES
} from './tomatoes.js';
import { BaseballBatTracker, createBaseballBatMesh } from './baseball.js';
import { sound } from './audio.js';
import { createCarVision, listVideoDevices, openCameraStream, saveCameraId } from './vision.js';
import { Camera2DGame } from './camera-2d.js';
import { CameraXRGame } from './camera-xr.js';
import {
  analyzeVideoLuminance,
  createLightMonitor,
  estimateLightFromClock,
  getLaLlecaAdvice,
  getSourceLabel,
  loadSharedLightSample,
  measureLightOnce,
  saveSharedLightSample,
  startAmbientLightSensor
} from './light-advisor.js';
import './style.css';

const canvas = document.getElementById('app-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const vrSkyColor = new THREE.Color(0x26304c);
scene.background = vrSkyColor;

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.04, 360);
camera.position.set(0, 1.62, 0.2);

// Player rig allows smooth walking in VR (stick) while keeping 6DoF free in MR!
const playerRig = new THREE.Group();
scene.add(playerRig);
playerRig.add(camera);

const wallFadeMat = new THREE.MeshBasicMaterial({
  color: 0x05070c,
  transparent: true,
  opacity: 0,
  side: THREE.BackSide,
  depthTest: false,
  depthWrite: false
});
const wallFadeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), wallFadeMat);
wallFadeMesh.renderOrder = 9999;
wallFadeMesh.frustumCulled = false;
wallFadeMesh.visible = false;
scene.add(wallFadeMesh);
let currentWallClip01 = 0;
let lastWallWarnMs = 0;

// Comfort-safe radial crimson damage vignette attached to camera (no VR camera shake!)
const damageVignetteUniforms = {
  uIntensity: { value: 0 },
  uInner: { value: 0.42 },
  uOuter: { value: 0.92 }
};
const damageVignetteMat = new THREE.ShaderMaterial({
  uniforms: damageVignetteUniforms,
  transparent: true,
  depthTest: false,
  depthWrite: false,
  side: THREE.DoubleSide,
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform float uIntensity;
    uniform float uInner;
    uniform float uOuter;
    varying vec2 vUv;
    void main() {
      float d = length((vUv - 0.5) * 2.0);
      float mask = smoothstep(uInner, uOuter, d);
      gl_FragColor = vec4(0.85, 0.06, 0.12, mask * uIntensity);
    }
  `
});
const damageVignetteMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), damageVignetteMat);
damageVignetteMesh.position.set(0, 0, -0.24);
damageVignetteMesh.renderOrder = 997;
damageVignetteMesh.frustumCulled = false;
damageVignetteMesh.visible = false;
camera.add(damageVignetteMesh);

// Lighting (1 HemisphereLight + 1 DirectionalLight with 1024x1024 shadows)
const hemiLight = new THREE.HemisphereLight(0xaac4f0, 0x3b3545, 1.2);
scene.add(hemiLight);
const sun = new THREE.DirectionalLight(0xffcf96, 1.85);
sun.position.set(16, 26, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -26;
sun.shadow.camera.right = 26;
sun.shadow.camera.top = 26;
sun.shadow.camera.bottom = -26;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 95;
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.03;
scene.add(sun);

const street = new StreetSystem(scene, { renderer, hemiLight, sun });
const hud = new XRHud(scene);
const game = new LaLlecaGame(scene, street, hud);
let xrKit = null;
let desktopPunchShake = 0;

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
let xrLightProbe = null;
const mrLightMonitor = createLightMonitor({ intervalMs: 2000, confirmCount: 2 });
let mrLightWarnedLevel = null;

// Desktop / XR state
let currentSession = null;
let isMRSession = false;
let xrFloorWarned = false;
let xrFramesSeen = 0;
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
let desktopThrowCharge = null;
let desktopBatCharge = null;
let desktopBatSwing = null; // { t, duration, charge01, hitDone, aimDir }
let batHand = 'right'; // 'right' | 'left' (swappable with A/B/X/Y on Quest 3)
const tempThrowPos = new THREE.Vector3();
const tempThrowQuat = new THREE.Quaternion();
const tempThrowDir = new THREE.Vector3();
const tempBatHandle = new THREE.Vector3();
const tempBatTip = new THREE.Vector3();
const tempHeadFwd = new THREE.Vector3();

// First-person 3D baseball bat attached to camera for PC / Mobile 3D baseball mode
const desktopBatPivot = new THREE.Group();
desktopBatPivot.position.set(0.42, -0.34, -0.58);
desktopBatPivot.visible = false;
const desktopBatMesh = createBaseballBatMesh({ alignGrip: false });
desktopBatPivot.add(desktopBatMesh);
camera.add(desktopBatPivot);
const desktopBatTracker = new BaseballBatTracker();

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
const lightCard = document.getElementById('light-advisor');
const lightBadge = document.getElementById('light-badge');
const lightSource = document.getElementById('light-source');
const lightMeter = document.getElementById('light-meter');
const lightScore = document.getElementById('light-score');
const lightHeadline = document.getElementById('light-headline');
const lightTips = document.getElementById('light-tips');
const btnMeasureLight = document.getElementById('btn-measure-light');
const btnLightCta = document.getElementById('btn-light-cta');

let selectedMode = 'classic';
let selectedOptions = { ...MODES.classic.defaults };
let currentLightReport = loadSharedLightSample() || estimateLightFromClock();
let currentLightCta = null;

function syncMenuOptionButtons() {
  document.querySelectorAll('.mode-card').forEach((c) => {
    c.classList.toggle('active', c.dataset.mode === selectedMode);
  });
  document.querySelectorAll('[data-police]').forEach((b) => {
    b.classList.toggle('active', b.dataset.police === String(selectedOptions.police));
  });
  document.querySelectorAll('[data-arsenal]').forEach((b) => {
    b.classList.toggle('active', b.dataset.arsenal === selectedOptions.arsenal);
  });
}

function renderLightAdvisor(report = currentLightReport) {
  currentLightReport = report;
  const advice = getLaLlecaAdvice(report, {
    vrSupported: aiState.vrSupported,
    arSupported: aiState.arSupported,
    mode: selectedMode
  });
  lightCard.className = `light-card tone-${advice.meta.tone}`;
  lightBadge.textContent = `${advice.meta.icon} ${advice.meta.label}`;
  lightSource.textContent =
    report.lux != null ? `${getSourceLabel(report.source)} · ${report.lux} lx` : getSourceLabel(report.source);
  lightMeter.value = report.score;
  lightScore.textContent = `${report.score}%`;
  lightHeadline.textContent = advice.headline;
  lightTips.replaceChildren(
    ...advice.tips.map((t) => {
      const li = document.createElement('li');
      li.textContent = t;
      return li;
    })
  );

  currentLightCta = advice.primaryAction;
  if (currentLightCta) {
    btnLightCta.hidden = false;
    btnLightCta.textContent = currentLightCta.label;
  } else {
    btnLightCta.hidden = true;
  }

  btnAi2D.classList.toggle('is-recommended', advice.badgeTarget === 'ai');
  btnMR.classList.toggle('is-recommended', advice.badgeTarget === 'mr' && !btnMR.disabled);
  btnVR.classList.toggle('is-recommended', advice.badgeTarget === 'vr' && !btnVR.disabled);
  btnDesktop.classList.toggle('is-recommended', advice.badgeTarget === 'vr' && btnVR.disabled);
}

btnMeasureLight.addEventListener('click', async () => {
  btnMeasureLight.disabled = true;
  btnMeasureLight.textContent = '⏳ Midiendo…';
  try {
    let report = null;
    if (aiState.videoEl && aiState.stream && aiState.videoEl.readyState >= 2) {
      const track = aiState.stream.getVideoTracks?.()[0] || null;
      report = analyzeVideoLuminance(aiState.videoEl, track, 'camera');
      if (report) saveSharedLightSample(report);
    }
    if (!report) {
      report = await measureLightOnce(() => openCameraStream());
    }
    renderLightAdvisor(report);
  } catch (err) {
    lightHeadline.textContent =
      err?.name === 'NotAllowedError'
        ? 'Permiso de cámara denegado: no se pudo medir la luz real (podés habilitar "Cámaras del visor" o usar VR).'
        : `No se pudo medir con cámara: ${err?.message || err}`;
  } finally {
    btnMeasureLight.disabled = false;
    btnMeasureLight.textContent = '🔄 Re-medir luz';
  }
});

btnLightCta.addEventListener('click', () => {
  if (!currentLightCta) return;
  if (currentLightCta.id === 'vr') startXR('immersive-vr', 'virtual');
  else if (currentLightCta.id === 'mr') startXR('immersive-ar', 'virtual');
  else if (currentLightCta.id === 'ai-2d') launchCameraAI('2d');
  else if (currentLightCta.id === 'desktop') btnDesktop.click();
});

renderLightAdvisor(currentLightReport);
startAmbientLightSensor((reading) => {
  if (currentLightReport.source !== 'camera' && currentLightReport.source !== 'camera-live') {
    renderLightAdvisor(reading);
  }
});

document.querySelectorAll('.mode-card').forEach((card) => {
  card.addEventListener('click', () => {
    selectedMode = normalizeModeId(card.dataset.mode);
    selectedOptions = { ...MODES[selectedMode].defaults };
    syncMenuOptionButtons();
    renderLightAdvisor(currentLightReport);
  });
});

document.querySelectorAll('[data-police]').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedOptions = resolveMatchOptions(selectedMode, {
      ...selectedOptions,
      police: btn.dataset.police === 'true'
    });
    syncMenuOptionButtons();
  });
});

document.querySelectorAll('[data-arsenal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedOptions = resolveMatchOptions(selectedMode, {
      ...selectedOptions,
      arsenal: btn.dataset.arsenal
    });
    syncMenuOptionButtons();
  });
});
syncMenuOptionButtons();

let selectedMap = 'balcony';
const dFlipBtn = document.getElementById('d-flip-view');
function syncMapLaunchButtons() {
  const isBridge = selectedMap === 'puente-illia';
  btnMR.disabled = !aiState.arSupported || isBridge;
  btnMR.textContent = isBridge
    ? '🪟 MR solo en tu balcón real (usá 🥽 VR para el Puente Illia)'
    : '🪟 Realidad Mixta 3D (Autos 3D sobre tu balcón real)';
}

document.querySelectorAll('.map-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.map-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    selectedMap = card.dataset.map;
    syncMapLaunchButtons();
  });
});

function applySelectedMap(isMR = false) {
  const isCustomShared = !isMR && selectedMap !== 'balcony' && selectedMap !== 'puente-illia';
  const mapId = isCustomShared ? 'balcony' : (isMR ? 'balcony' : selectedMap);
  street.setMap(mapId);
  const cfg = MAPS[mapId] || MAPS.balcony;
  vrSkyColor.setHex(cfg.skyColor);
  street.applyAtmosphere({ isMR, isSharedMap: isCustomShared });
  dFlipBtn.classList.toggle('hidden', !cfg.canLook360);

  if (sharedMapApi) {
    if (isCustomShared) {
      sharedMapApi.loadSharedMap(scene, selectedMap, {
        renderer,
        camera,
        THREE,
        defaultObjects: [street.vrGroup]
      }).then((loaded) => {
        activeSharedMap = loaded;
        if (loaded?.spawnPoint && !renderer.xr.isPresenting) {
          camera.position.set(loaded.spawnPoint[0], (loaded.spawnPoint[1] || 0) + 1.62, loaded.spawnPoint[2] + 0.2);
        }
      }).catch((err) => {
        console.warn('[la-lleca] Error cargando mapa escaneado:', err);
      });
    } else {
      activeSharedMap = null;
      sharedMapApi.unloadSharedMap(scene);
    }
  }
  game.syncLivesForEnvironment();
}

function flipBridgeView() {
  if (!street.getMapConfig().canLook360) return;
  viewBaseYaw += Math.PI;
  desktopYaw += Math.PI;
}

// Initialize Camera XR and Camera 2D engines
const cameraXR = new CameraXRGame(scene, hud, {
  onFallback2D: (mode, options) => {
    pendingFallback2DMode = {
      mode: normalizeModeId(mode),
      options: resolveMatchOptions(mode, options)
    };
    if (currentSession) currentSession.end().catch(() => {});
  },
  onLightUpdate: (report) => renderLightAdvisor(report)
});

const camera2D = new Camera2DGame(camera2DRoot, {
  xrSupported: false,
  vrSupported: false,
  onExit: () => {
    stopCameraStream();
    overlay.classList.remove('hidden');
  },
  onSwitchXR: (mode, options) => {
    selectedMode = normalizeModeId(mode);
    selectedOptions = resolveMatchOptions(selectedMode, options);
    syncMenuOptionButtons();
    launchCameraAI('xr');
  },
  onSwitchVR: (mode, options) => {
    selectedMode = normalizeModeId(mode);
    selectedOptions = resolveMatchOptions(selectedMode, options);
    syncMenuOptionButtons();
    stopCameraStream();
    startXR('immersive-vr', 'virtual');
  },
  onSwitchDesktop: (mode, options) => {
    selectedMode = normalizeModeId(mode);
    selectedOptions = resolveMatchOptions(selectedMode, options);
    syncMenuOptionButtons();
    stopCameraStream();
    btnDesktop.click();
  },
  onSwitchCamera: () => cycleCameraDevice(),
  onPickVideoFile: () => videoFileInput.click(),
  onLightUpdate: (report) => renderLightAdvisor(report)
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
      camera2D.setXRSupported(aiState.arSupported, aiState.vrSupported);
      camera2D.start({ vision, stream, mode: selectedMode, options: { ...selectedOptions } });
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
    camera2D.start({ vision, fileUrl: aiState.fileUrl, mode: selectedMode, options: { ...selectedOptions } });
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

// Quest 3 Controllers + Grip spaces (for realistic tomato throwing & baseball bat) + laser beams
const controllers = [];

function getActiveXREngine() {
  return xrModeKind === 'camera-ai' ? cameraXR : game;
}

function isXRTomatoModeActive() {
  if (xrModeKind === 'camera-ai') {
    return cameraXR.active && cameraXR.isThrowMode();
  }
  return game.running && game.isThrowMode() && game.calStep === 0;
}

function isXRBaseballModeActive() {
  if (xrModeKind === 'camera-ai') {
    return cameraXR.active && cameraXR.isBaseballMode();
  }
  return game.running && game.isBaseballMode() && game.calStep === 0;
}

function isBatController(ctrl) {
  if (!isXRBaseballModeActive()) return false;
  const ud = ctrl.userData;
  if (!ud.connected) return false;
  const connectedCount = controllers.filter((c) => c.userData.connected).length;
  if (connectedCount <= 1) return true;
  const hand = ud.handedness || (ud.index === 0 ? 'left' : 'right');
  return hand === batHand;
}

function isTomatoHandController(ctrl) {
  if (isXRTomatoModeActive()) return true;
  if (isXRBaseballModeActive()) return !isBatController(ctrl);
  return false;
}

function getDesktopChargeVelocity(charge01, targetRayDir = null) {
  const dir = targetRayDir
    ? targetRayDir.clone().normalize()
    : new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
  // Slight upward lob compensation unless looking sharply downward (e.g., off Puente Illia)
  if (dir.y > -0.55) {
    dir.y += 0.14 + charge01 * 0.12;
    dir.normalize();
  }
  const speed = 7.2 + charge01 * 18.8;
  return dir.multiplyScalar(speed);
}

function getDesktopThrowOrigin() {
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  return camera.position.clone().addScaledVector(right, 0.24).addScaledVector(up, -0.18).addScaledVector(fwd, 0.45);
}

function resetAllControllerTrackers() {
  for (const ctrl of controllers) {
    ctrl.userData.tracker.reset();
    ctrl.userData.batTracker.reset();
    ctrl.userData.heldType = 'tomato';
    for (const m of Object.values(ctrl.userData.heldMeshes)) m.visible = false;
    for (const m of Object.values(ctrl.userData.readyMeshes)) m.visible = false;
    ctrl.userData.batMesh.visible = false;
  }
}

function buildController(index) {
  const ctrl = renderer.xr.getController(index);
  playerRig.add(ctrl);

  const grip = renderer.xr.getControllerGrip(index);
  playerRig.add(grip);

  const gripGeo = new THREE.BoxGeometry(0.046, 0.056, 0.165);
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x263142, roughness: 0.34, metalness: 0.72 });
  const barrel = new THREE.Mesh(gripGeo, gripMat);
  barrel.position.set(0, 0, -0.06);
  const accentStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.048, 0.01, 0.135),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  accentStrip.position.set(0, 0.029, -0.01);
  barrel.add(accentStrip);
  ctrl.add(barrel);

  const lineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -40)
  ]);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 });
  const laser = new THREE.Line(lineGeo, lineMat);
  ctrl.add(laser);

  // Projectile holder sits on the physical grip palm (falls back to ctrl for hand-tracking pinch)
  const tomatoHolder = new THREE.Group();
  tomatoHolder.position.set(0, 0.025, -0.055);
  grip.add(tomatoHolder);

  const heldMeshes = {};
  const readyMeshes = {};
  for (const pType of MIXED_PROJECTILE_POOL) {
    const hm = createProjectileMesh(pType, { scale: 1.02 });
    hm.visible = false;
    tomatoHolder.add(hm);
    heldMeshes[pType] = hm;

    const rm = createProjectileMesh(pType, { ghost: true, scale: 0.74 });
    rm.visible = false;
    tomatoHolder.add(rm);
    readyMeshes[pType] = rm;
  }

  // Baseball bat holder sits on physical grip palm (reparented alongside tomatoHolder)
  const batHolder = new THREE.Group();
  grip.add(batHolder);
  const batMesh = createBaseballBatMesh({ alignGrip: true });
  batMesh.visible = false;
  batHolder.add(batMesh);

  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.12, 0.2, 20),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, depthTest: false })
  );
  reticle.visible = false;
  scene.add(reticle);

  const tracker = new ControllerThrowTracker();
  const batTracker = new BaseballBatTracker();

  ctrl.userData = {
    index,
    grip,
    barrel,
    laser,
    lineMat,
    reticle,
    tomatoHolder,
    heldMeshes,
    readyMeshes,
    heldType: 'tomato',
    batHolder,
    batMesh,
    tracker,
    batTracker,
    connected: false,
    hasGrip: false,
    gamepad: null,
    handedness: null,
    lastWindupHapticMs: 0,
    swapBtnLatch: false,
    menuBtnLatch: false
  };

  function pulseHaptic(intensity, durationMs) {
    const actuator = ctrl.userData.gamepad?.hapticActuators?.[0];
    if (actuator?.pulse) {
      actuator.pulse(THREE.MathUtils.clamp(intensity, 0.05, 1), durationMs);
    }
  }

  function hideHeldAndReadyMeshes() {
    for (const m of Object.values(heldMeshes)) m.visible = false;
    for (const m of Object.values(readyMeshes)) m.visible = false;
  }

  function tryGrabTomato(source) {
    if (!isTomatoHandController(ctrl)) return false;
    const eng = getActiveXREngine();
    if (eng.gameOver || tracker.holding) return false;

    const grabbedType = eng.consumeNextProjectile();
    ctrl.userData.heldType = grabbedType;
    tracker.beginHold(source, performance.now() * 0.001);
    hideHeldAndReadyMeshes();
    if (heldMeshes[grabbedType]) heldMeshes[grabbedType].visible = true;
    sound.playTomatoGrab();
    pulseHaptic(0.3, 30);
    return true;
  }

  function tryReleaseTomato(source) {
    if (!tracker.holding || tracker.holdSource !== source) return;
    tracker.holding = false;
    tracker.holdSource = null;
    for (const m of Object.values(heldMeshes)) m.visible = false;

    if (!isTomatoHandController(ctrl)) return;

    ctrl.updateWorldMatrix(true, false);
    tempMatrix.identity().extractRotation(ctrl.matrixWorld);
    tempThrowDir.set(0, 0, -1).applyMatrix4(tempMatrix).normalize();

    const rel = tracker.computeRelease(performance.now() * 0.001, tempThrowDir);
    const heldType = ctrl.userData.heldType || 'tomato';

    // In Baseball mode, a quick tap on the tomato hand pops a clean vertical self-toss right in front of your bat!
    if (isXRBaseballModeActive() && (rel.wasQuickTap || (rel.holdDuration < 0.36 && rel.rawSpeed < 1.35))) {
      const side = batHand === 'right' ? -1 : 1;
      const ok =
        xrModeKind === 'camera-ai'
          ? cameraXR.popTomatoForBat(headWorldPos, headWorldQuat, side, rel.origin)
          : game.popTomatoForBat(headWorldPos, headWorldQuat, side, rel.origin);
      if (ok) pulseHaptic(0.28, 35);
      return;
    }

    const res =
      xrModeKind === 'camera-ai'
        ? cameraXR.throwTomato(rel.origin, rel.velocity, rel.angularVelocity, { ...rel, projectileType: heldType })
        : game.throwTomato(rel.origin, rel.velocity, rel.angularVelocity, { ...rel, projectileType: heldType });

    if (res?.thrown) {
      pulseHaptic(0.32 + rel.force01 * 0.64, Math.round(40 + rel.force01 * 70));
    }
  }

  ctrl.addEventListener('connected', (e) => {
    ctrl.userData.connected = true;
    ctrl.userData.gamepad = e.data.gamepad || null;
    ctrl.userData.handedness = e.data.handedness || null;
    ctrl.userData.isHand = Boolean(e.data.hand);
    ctrl.userData.hasGrip = Boolean(e.data.gripSpace && !e.data.hand);
    tracker.reset();
    batTracker.reset();

    if (ctrl.userData.isHand) {
      barrel.visible = false;
      laser.visible = false;
      reticle.visible = false;
      hideHeldAndReadyMeshes();
      batMesh.visible = false;
    }

    if (ctrl.userData.hasGrip) {
      grip.add(tomatoHolder);
      tomatoHolder.position.set(0, 0.025, -0.055);
      grip.add(batHolder);
    } else {
      ctrl.add(tomatoHolder);
      tomatoHolder.position.set(0, 0, -0.075);
      ctrl.add(batHolder);
    }
  });

  ctrl.addEventListener('disconnected', () => {
    ctrl.userData.connected = false;
    ctrl.userData.gamepad = null;
    ctrl.userData.handedness = null;
    ctrl.userData.isHand = false;
    ctrl.userData.hasGrip = false;
    tracker.reset();
    batTracker.reset();
    hideHeldAndReadyMeshes();
    batMesh.visible = false;
    reticle.visible = false;
  });

  ctrl.addEventListener('squeezestart', () => {
    if (xrKit?.menu?.isOpen) return;
    if (isBatController(ctrl)) {
      // Quick self-toss option if holding bat with grip too
      const side = batHand === 'right' ? -1 : 1;
      const ok =
        xrModeKind === 'camera-ai'
          ? cameraXR.popTomatoForBat(headWorldPos, headWorldQuat, side)
          : game.popTomatoForBat(headWorldPos, headWorldQuat, side);
      if (ok) pulseHaptic(0.26, 30);
      return;
    }
    tryGrabTomato('squeeze');
  });

  ctrl.addEventListener('squeezeend', () => {
    tryReleaseTomato('squeeze');
  });

  ctrl.addEventListener('selectstart', () => {
    if (xrKit?.menu?.isOpen) return;
    tempMatrix.identity().extractRotation(ctrl.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

    // Always allow 3D HUD clicking and MR street calibration with trigger
    const uiHits = raycaster.intersectObjects(hud.getInteractiveMeshes(), false);
    if (uiHits.length > 0 || (xrModeKind === 'virtual' && game.calStep > 0)) {
      if (uiHits.length > 0 && uiHits[0].object.userData.hudAction === 'action:hide-hud') {
        hud.setUserHidden(true);
        pulseHaptic(0.25, 35);
        return;
      }
      if (uiHits.length > 0 && uiHits[0].object.userData.hudAction === 'action:exit') {
        pulseHaptic(0.35, 50);
        if (currentSession) currentSession.end().catch(() => {});
        return;
      }
      if (uiHits.length > 0 && uiHits[0].object.userData.hudAction === 'action:calibrate' && xrModeKind === 'virtual') {
        game.startCalibration(headWorldPos.y);
        pulseHaptic(0.35, 45);
        return;
      }
      const res = xrModeKind === 'camera-ai' ? cameraXR.handleShot(raycaster) : game.handleShot(raycaster);
      if (res.ui) {
        const eng = getActiveXREngine();
        selectedMode = eng.mode;
        selectedOptions = { ...eng.options };
        syncMenuOptionButtons();
      }
      pulseHaptic(res.calibrated ? 0.35 : 0.3, 45);
      lineMat.color.setHex(res.calibrated ? 0x4ade80 : 0xffffff);
      setTimeout(() => lineMat.color.setHex(0x38bdf8), 90);
      return;
    }

    // In Baseball mode, pressing trigger on the BAT hand pops a tomato straight up into your strike zone!
    if (isBatController(ctrl)) {
      const side = batHand === 'right' ? -1 : 1;
      const ok =
        xrModeKind === 'camera-ai'
          ? cameraXR.popTomatoForBat(headWorldPos, headWorldQuat, side)
          : game.popTomatoForBat(headWorldPos, headWorldQuat, side);
      if (ok) pulseHaptic(0.28, 35);
      return;
    }

    // In Tomato mode (or free hand in Baseball mode), holding trigger grabs a tomato; releasing throws it!
    if (isTomatoHandController(ctrl)) {
      tryGrabTomato('select');
      return;
    }

    const res = xrModeKind === 'camera-ai' ? cameraXR.handleShot(raycaster) : game.handleShot(raycaster);
    pulseHaptic(res.penalty ? 0.9 : res.good ? 0.65 : 0.3, res.penalty ? 180 : 65);

    lineMat.color.setHex(res.penalty ? 0xff3b5c : res.good ? 0xfacc15 : 0xffffff);
    setTimeout(() => lineMat.color.setHex(0x38bdf8), 90);
  });

  ctrl.addEventListener('selectend', () => {
    tryReleaseTomato('select');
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
  btnAiXR.disabled = !arOk;
  btnVR.disabled = !vrOk;
  syncMapLaunchButtons();
  camera2D.setXRSupported(arOk, vrOk);
  renderLightAdvisor(currentLightReport);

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
    const sessionInit = xrKit?.buildXRSessionInit
      ? xrKit.buildXRSessionInit(sessionMode)
      : {
          optionalFeatures:
            sessionMode === 'immersive-ar'
              ? ['local-floor', 'bounded-floor', 'hand-tracking', 'light-estimation', 'plane-detection', 'depth-sensing', 'layers']
              : ['local-floor', 'bounded-floor', 'hand-tracking', 'layers']
        };
    const session = await navigator.xr.requestSession(sessionMode, sessionInit);
    currentSession = session;
    xrLightProbe = null;
    mrLightMonitor.reset();
    mrLightWarnedLevel = null;
    if (sessionMode === 'immersive-ar' && typeof session.requestLightProbe === 'function') {
      session.requestLightProbe().then((probe) => {
        if (currentSession === session) xrLightProbe = probe;
      }).catch(() => {});
    }
    xrModeKind = kind;
    isMRSession = sessionMode === 'immersive-ar';
    desktopPlaying = false;
    desktopBatPivot.visible = false;
    desktopBatCharge = null;
    desktopBatSwing = null;
    desktopThrowCharge = null;
    game.tomatoes.hideArcPreview();
    playerRig.position.set(0, 0, 0);
    playerRig.rotation.set(0, 0, 0);
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    game.standingCalibrated = false;
    xrFloorWarned = false;
    xrFramesSeen = 0;

    applySelectedMap(isMRSession);
    renderer.setClearAlpha(isMRSession ? 0 : 1);
    street.setMRMode(isMRSession);
    hud.setUserHidden(false);
    hud.setVisible(true);

    if (kind === 'camera-ai') {
      game.clearVehicles();
      game.running = false;
      hud.setActionLabel('action:calibrate', '📷 Vista 2D', '#f59e0b');
    } else {
      cameraXR.stop();
      hud.setActionLabel('action:calibrate', isMRSession ? '📏 Calibrar' : '📏 Altura', '#10b981');
    }

    overlay.classList.add('hidden');
    desktopHud.classList.add('hidden');
    camera2DRoot.classList.add('hidden');

    session.addEventListener('end', () => {
      currentSession = null;
      xrLightProbe = null;
      isMRSession = false;
      resetAllControllerTrackers();
      renderer.setClearAlpha(1);
      street.setMRMode(false);
      applySelectedMap(false);
      hud.setVisible(false);
      cameraXR.stop();
      xrKit?.onSessionEnd?.();

      if (pendingFallback2DMode) {
        const nextPending = pendingFallback2DMode;
        pendingFallback2DMode = null;
        selectedMode = normalizeModeId(nextPending.mode);
        selectedOptions = resolveMatchOptions(selectedMode, nextPending.options);
        syncMenuOptionButtons();
        launchCameraAI('2d');
      } else {
        stopCameraStream();
        overlay.classList.remove('hidden');
      }
    });

    await renderer.xr.setSession(session);
    if (typeof renderer.xr.setFoveation === 'function') {
      renderer.xr.setFoveation(1);
    }
    await xrKit?.onSessionStart?.(session, isMRSession);

    if (kind === 'camera-ai') {
      cameraXR.start({
        vision: aiState.vision,
        videoEl: aiState.videoEl,
        mode: selectedMode,
        options: { ...selectedOptions }
      });
    } else {
      game.start(selectedMode, { ...selectedOptions });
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
  game.start(selectedMode, { ...selectedOptions });
  if (isBridge) {
    game.setBanner('🌉 Puente Dr. Arturo Illia · Tocá "Otro lado" (o Q) / arrastrá para mirar ambos lados', 5);
  }
});

// Desktop / Mobile 3D HUD buttons & controls
document.getElementById('d-menu').addEventListener('click', () => {
  desktopPlaying = false;
  desktopThrowCharge = null;
  desktopBatCharge = null;
  desktopBatSwing = null;
  desktopBatPivot.visible = false;
  touchDrag = null;
  game.tomatoes.hideArcPreview();
  desktopHud.classList.add('hidden');
  overlay.classList.remove('hidden');
});
document.getElementById('d-restart').addEventListener('click', () => {
  desktopThrowCharge = null;
  desktopBatCharge = null;
  desktopBatSwing = null;
  touchDrag = null;
  game.tomatoes.hideArcPreview();
  game.start(game.mode);
});
dFlipBtn.addEventListener('click', () => flipBridgeView());

document.querySelectorAll('#desktop-hud .d-mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    desktopThrowCharge = null;
    desktopBatCharge = null;
    desktopBatSwing = null;
    game.tomatoes.hideArcPreview();
    game.setMode(btn.dataset.mode);
  });
});

const dTogglePolice = document.getElementById('d-toggle-police');
const dToggleArsenal = document.getElementById('d-toggle-arsenal');
dTogglePolice?.addEventListener('click', () => {
  game.setOptions({ police: !game.options.police });
});
dToggleArsenal?.addEventListener('click', () => {
  game.setOptions({ arsenal: game.options.arsenal === 'mixed' ? 'tomatoes' : 'mixed' });
});

const dTossBtn = document.getElementById('d-toss-btn');
if (dTossBtn) {
  dTossBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (desktopPlaying && game.isBaseballMode() && !game.gameOver) {
      game.popTomatoForBat(camera.position, camera.quaternion, 0);
    }
  });
}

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

canvas.addEventListener('contextmenu', (e) => {
  if (desktopPlaying && game.isBaseballMode()) {
    e.preventDefault();
  }
});

function startDesktopBatSwing(charge01) {
  const aimDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
  desktopBatSwing = {
    t: 0,
    duration: 0.22,
    charge01: THREE.MathUtils.clamp(charge01, 0.18, 1),
    hitDone: false,
    aimDir
  };
  desktopBatTracker.reset();
  sound.playBatSwing(desktopBatSwing.charge01);
}

canvas.addEventListener('pointerdown', (e) => {
  if (!desktopPlaying) return;
  if (e.pointerType === 'mouse') {
    // Right-click in Baseball mode pops a tomato straight up for batting!
    if (e.button === 2 && game.isBaseballMode()) {
      game.popTomatoForBat(camera.position, camera.quaternion, 0);
      return;
    }
    if (e.button !== 0) return;
    mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    if (game.isBaseballMode()) {
      if (game.gameOver || desktopBatSwing) return;
      desktopBatCharge = { pointerId: e.pointerId, startMs: performance.now() };
      return;
    }
    if (game.gameOver) return;
    desktopThrowCharge = {
      pointerId: e.pointerId,
      startMs: performance.now(),
      lastX: e.clientX,
      lastY: e.clientY,
      isTouch: false
    };
    sound.playTomatoGrab();
    return;
  }
  // Touch: track drag to look around, or quick tap / hold-release to shoot, throw tomato, or swing bat
  touchDrag = {
    id: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    moved: 0,
    t0: performance.now(),
    chargingTomato: false,
    chargingBat: false
  };
});

canvas.addEventListener('pointermove', (e) => {
  if (!desktopPlaying) return;
  if (desktopThrowCharge && !desktopThrowCharge.isTouch && e.pointerId === desktopThrowCharge.pointerId) {
    desktopThrowCharge.lastX = e.clientX;
    desktopThrowCharge.lastY = e.clientY;
    return;
  }
  if (!touchDrag || e.pointerId !== touchDrag.id) return;
  const dx = e.clientX - touchDrag.lastX;
  const dy = e.clientY - touchDrag.lastY;
  touchDrag.lastX = e.clientX;
  touchDrag.lastY = e.clientY;
  touchDrag.moved += Math.hypot(dx, dy);
  if (touchDrag.chargingTomato || touchDrag.chargingBat) return;
  if (street.getMapConfig().canLook360) {
    desktopYaw -= dx * 0.0052;
    viewBaseYaw = desktopYaw;
  } else {
    desktopYaw = THREE.MathUtils.clamp(desktopYaw - dx * 0.0045, -1.2, 1.2);
  }
  desktopPitch = THREE.MathUtils.clamp(desktopPitch - dy * 0.0038, -0.92, 0.3);
});

function releaseDesktopTomato(clientX, clientY, holdMs) {
  mouseNdc.x = (clientX / window.innerWidth) * 2 - 1;
  mouseNdc.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouseNdc, camera);
  const charge01 = holdMs < 180 ? 0.56 : THREE.MathUtils.clamp((holdMs - 80) / 780, 0.35, 1);
  const origin = getDesktopThrowOrigin();
  const velocity = getDesktopChargeVelocity(charge01, raycaster.ray.direction);
  const spin = new THREE.Vector3(6 + charge01 * 9, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6);
  game.throwTomato(origin, velocity, spin, { force01: charge01 });
  game.tomatoes.hideArcPreview();
}

window.addEventListener('pointerup', (e) => {
  if (!desktopPlaying) return;
  if (desktopBatCharge && e.pointerId === desktopBatCharge.pointerId) {
    const holdMs = performance.now() - desktopBatCharge.startMs;
    desktopBatCharge = null;
    if (game.isBaseballMode() && !game.gameOver) {
      const charge01 = THREE.MathUtils.clamp((holdMs - 40) / 620, 0.25, 1);
      startDesktopBatSwing(charge01);
    }
    return;
  }
  if (desktopThrowCharge && !desktopThrowCharge.isTouch && e.pointerId === desktopThrowCharge.pointerId) {
    const holdMs = performance.now() - desktopThrowCharge.startMs;
    desktopThrowCharge = null;
    if (game.isThrowMode() && !game.gameOver) {
      releaseDesktopTomato(e.clientX, e.clientY, holdMs);
    } else {
      game.tomatoes.hideArcPreview();
    }
    return;
  }
  if (!touchDrag || e.pointerId !== touchDrag.id) return;
  const dtMs = performance.now() - touchDrag.t0;
  const wasChargingTomato = touchDrag.chargingTomato;
  const wasChargingBat = touchDrag.chargingBat;
  const isTap = touchDrag.moved < 18 && dtMs < 350;
  touchDrag = null;
  if (game.isBaseballMode()) {
    if (wasChargingBat || isTap) {
      const charge01 = wasChargingBat ? THREE.MathUtils.clamp((dtMs - 60) / 620, 0.35, 1) : 0.65;
      startDesktopBatSwing(charge01);
    }
    return;
  }
  if (wasChargingTomato || isTap) {
    releaseDesktopTomato(e.clientX, e.clientY, wasChargingTomato ? dtMs : 120);
  } else {
    game.tomatoes.hideArcPreview();
  }
});

canvas.addEventListener('pointercancel', () => {
  touchDrag = null;
  desktopThrowCharge = null;
  desktopBatCharge = null;
  game.tomatoes.hideArcPreview();
});

window.addEventListener('keydown', (e) => {
  if (!desktopPlaying) return;
  if (e.code === 'KeyC' || e.code === 'ControlLeft') desktopCrouch = true;
  if (e.code === 'Space') {
    if (game.isBaseballMode()) {
      e.preventDefault();
      if (!e.repeat) game.popTomatoForBat(camera.position, camera.quaternion, 0);
    } else {
      desktopCrouch = true;
    }
  }
  if (e.code === 'KeyF' && game.isBaseballMode() && !e.repeat) {
    game.popTomatoForBat(camera.position, camera.quaternion, 0);
  }
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') moveState.left = true;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') moveState.right = true;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') moveState.fwd = true;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') moveState.back = true;
  if (e.code === 'KeyQ' || e.code === 'KeyE') flipBridgeView();
  if (e.key === '1') game.setMode('classic');
  if (e.key === '2') game.setMode('chaos');
  if (e.key === '3') game.setMode('red-only');
  if (e.key === '4') game.setMode('baseball');
  if (e.key === 'p' || e.key === 'P') game.setOptions({ police: !game.options.police });
  if (e.key === 't' || e.key === 'T') game.setOptions({ arsenal: game.options.arsenal === 'mixed' ? 'tomatoes' : 'mixed' });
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
const dNextItem = document.getElementById('d-next-item');
const dCrouch = document.getElementById('d-crouch');
const dBanner = document.getElementById('d-banner');
const dDanger = document.getElementById('d-danger-fill');
const dDangerWrap = document.getElementById('d-danger-wrap');

game.onStateChange = (s) => {
  if (!desktopPlaying) return;
  const nextSpec = s.nextProjectileSpec || PROJECTILES.tomato;
  const policeOn = Boolean(s.options?.police);
  dScore.textContent = `${s.score} pts`;
  dCombo.textContent = s.combo > 1 ? `x${s.combo}` : '';
  dLives.textContent = s.hasLives
    ? '♥'.repeat(Math.max(0, s.lives)) + '♡'.repeat(Math.max(0, 3 - s.lives))
    : '∞ Libre';
  dRound.textContent = `Ronda ${s.round}`;
  dMode.textContent = MODES[s.mode].label;
  if (dNextItem) dNextItem.textContent = `${nextSpec.icon} ${nextSpec.label} (${nextSpec.weightLabel || '180g'})`;
  if (dTossBtn) {
    dTossBtn.classList.toggle('hidden', s.mode !== 'baseball');
    dTossBtn.textContent = `${nextSpec.icon} Elevar`;
  }
  dCrouchBtn.classList.toggle('hidden', !policeOn);
  const showThreatBar = policeOn || (s.pedestrianThreat || 0) > 0.05;
  if (dDangerWrap) dDangerWrap.classList.toggle('hidden', !showThreatBar);

  document.querySelectorAll('#desktop-hud .d-mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === s.mode);
  });
  if (dTogglePolice) {
    dTogglePolice.textContent = policeOn ? '🚔 Policía: SÍ' : '🕊️ Policía: NO';
    dTogglePolice.classList.toggle('is-on', policeOn);
  }
  if (dToggleArsenal) {
    const isMixed = s.options?.arsenal === 'mixed';
    dToggleArsenal.textContent = isMixed ? '🎒 Variado' : '🍅 Solo Tomates';
    dToggleArsenal.classList.toggle('is-on', isMixed);
  }

  if (policeOn && s.policeDanger > 0.35 && !s.crouched) {
    dCrouch.textContent = '🚔 ¡AGACHATE! (C / Espacio)';
    dCrouch.className = 'pill danger';
  } else if ((s.pedestrianThreat || 0) > 0.05) {
    dCrouch.textContent = '😠 ¡PEATÓN ENOJADO! Tirale cosas para noquearlo';
    dCrouch.className = 'pill danger';
  } else if (policeOn && s.policeDanger > 0.05 && !s.crouched) {
    dCrouch.textContent = '🚔 ¡AGACHATE! (C / Espacio)';
    dCrouch.className = 'pill danger';
  } else if (policeOn && s.crouched) {
    dCrouch.textContent = `🛡️ AGACHADO · Sigue: ${nextSpec.icon} ${nextSpec.label}`;
    dCrouch.className = 'pill ok';
  } else if (s.mode === 'baseball') {
    if (desktopBatCharge || touchDrag?.chargingBat) {
      const startMs = desktopBatCharge ? desktopBatCharge.startMs : touchDrag.t0;
      const pct = Math.round(THREE.MathUtils.clamp((performance.now() - startMs - 40) / 620, 0.25, 1) * 100);
      dCrouch.textContent = `⚾ Cargando batazo: ${pct}% · Soltá para golpear`;
      dCrouch.className = 'pill ok';
    } else if (s.lastThrow && s.lastThrow.kind === 'bat-tomato') {
      const sev = s.lastThrow.sweetSpot ? ' · ¡Pleno!' : '';
      const icon = s.lastThrow.projectileIcon || '🍅';
      dCrouch.textContent = `⚾ ${icon} ${s.lastThrow.speedKmh} km/h (${s.lastThrow.forcePct}%)${sev} · Espacio/Click der: elevar`;
      dCrouch.className = 'pill accent';
    } else {
      dCrouch.textContent = `⚾ Click izq: batear · Espacio / Click der: elevar (${nextSpec.icon})`;
      dCrouch.className = 'pill';
    }
  } else if (desktopThrowCharge || touchDrag?.chargingTomato) {
    const startMs = desktopThrowCharge ? desktopThrowCharge.startMs : touchDrag.t0;
    const holdMs = performance.now() - startMs;
    const c01 = holdMs < 180 ? 0.56 : THREE.MathUtils.clamp((holdMs - 80) / 780, 0.35, 1);
    const pct = Math.round(c01 * 100);
    dCrouch.textContent = `${nextSpec.icon} Fuerza ${pct}% · Soltá para arrojar`;
    dCrouch.className = 'pill ok';
  } else if (s.lastThrow) {
    const icon = s.lastThrow.projectileIcon || '🍅';
    dCrouch.textContent = `${icon} ${s.lastThrow.speedKmh} km/h (${s.lastThrow.forcePct}%) · Sigue: ${nextSpec.icon} ${nextSpec.label}`;
    dCrouch.className = 'pill accent';
  } else {
    dCrouch.textContent = policeOn
      ? `${nextSpec.icon} Click/mantener: arrojar · C/Espacio: agacharte`
      : `${nextSpec.icon} Click rápido o mantené para apuntar con arco`;
    dCrouch.className = 'pill';
  }
  dBanner.textContent = s.banner || '';
  const dangerPct = Math.round(Math.max(policeOn ? s.policeDanger : 0, s.pedestrianThreat || 0) * 100);
  dDanger.style.width = `${dangerPct}%`;
};

game.onPlayerDamaged = () => {
  if (renderer.xr.isPresenting) {
    for (const c of controllers) {
      const act = c.userData?.gamepad?.hapticActuators?.[0];
      if (act?.pulse) act.pulse(0.95, 140);
    }
  } else {
    desktopPunchShake = 0.24;
  }
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Main loop
const clock = new THREE.Clock();
// Dedicated Hand-Tracking Gameplay Rig (visible held projectiles + hand-held baseball bat + HUD poke)
const handBatHolder = new THREE.Group();
scene.add(handBatHolder);
const handBatMesh = createBaseballBatMesh({ alignGrip: true });
handBatMesh.visible = false;
handBatHolder.add(handBatMesh);
const handBatTracker = new BaseballBatTracker();
const handBatHandlePos = new THREE.Vector3();
const handBatTipPos = new THREE.Vector3();
const handHeldState = {
  left: { holding: false, type: 'tomato', holder: null, meshes: {} },
  right: { holding: false, type: 'tomato', holder: null, meshes: {} }
};
const handHudPokeLatch = { left: null, right: null };
const handTmpLocal = new THREE.Vector3();
const handTmpFwd = new THREE.Vector3(0, 0, -1);

for (const side of ['left', 'right']) {
  const grp = new THREE.Group();
  scene.add(grp);
  handHeldState[side].holder = grp;
  for (const pType of MIXED_PROJECTILE_POOL) {
    const pm = createProjectileMesh(pType, { scale: 1.0 });
    pm.visible = false;
    grp.add(pm);
    handHeldState[side].meshes[pType] = pm;
  }
}

function triggerHudMeshAction(btnMesh) {
  if (!btnMesh) return false;
  const act = btnMesh.userData?.hudAction;
  if (act === 'action:hide-hud') {
    hud.setUserHidden(true);
    xrKit?.audio?.playUi?.('close', btnMesh.position);
    return true;
  }
  if (act === 'action:exit') {
    xrKit?.audio?.playUi?.('close', btnMesh.position);
    if (currentSession) currentSession.end().catch(() => {});
    return true;
  }
  if (act === 'action:calibrate' && xrModeKind === 'virtual') {
    game.startCalibration(headWorldPos.y);
    xrKit?.audio?.playUi?.('confirm', btnMesh.position);
    return true;
  }
  const fakeRay = new THREE.Raycaster();
  btnMesh.getWorldPosition(fakeRay.ray.origin);
  fakeRay.ray.origin.z += 0.25;
  fakeRay.ray.direction.set(0, 0, -1);
  const res = xrModeKind === 'camera-ai' ? cameraXR.handleShot(fakeRay) : game.handleShot(fakeRay);
  if (res.ui) {
    const eng = getActiveXREngine();
    selectedMode = eng.mode;
    selectedOptions = { ...eng.options };
    syncMenuOptionButtons();
  }
  xrKit?.audio?.playUi?.('poke', btnMesh.position);
  return true;
}

function updateHandGameplay(hands, dt, nowSec, hitMeshes) {
  if (!hands) return null;
  let hovered = null;
  const tomatoMode = isXRTomatoModeActive();
  const baseballMode = isXRBaseballModeActive();
  const eng = getActiveXREngine();
  const uiMeshes = hud.group.visible ? hud.getInteractiveMeshes() : [];

  let batControlledByHand = false;
  const domSide = hands[batHand]?.active ? batHand : (hands.right.active ? 'right' : hands.left.active ? 'left' : null);

  for (const side of ['left', 'right']) {
    const h = hands[side];
    const hState = handHeldState[side];
    if (!h?.active) {
      if (hState.holding) {
        hState.holding = false;
        for (const m of Object.values(hState.meshes)) m.visible = false;
      }
      handHudPokeLatch[side] = null;
      continue;
    }

    // 1. Direct index-finger poke on XRHud buttons
    let pokedBtn = null;
    for (const btn of uiMeshes) {
      handTmpLocal.copy(h.indexTipPos);
      btn.worldToLocal(handTmpLocal);
      const halfW = (btn.geometry.parameters?.width || 0.24) * 0.52;
      const halfH = (btn.geometry.parameters?.height || 0.085) * 0.56;
      if (Math.abs(handTmpLocal.x) <= halfW && Math.abs(handTmpLocal.y) <= halfH) {
        if (handTmpLocal.z > -0.04 && handTmpLocal.z < 0.14) {
          hands.setPokeProximity(side, 1 - Math.max(0, handTmpLocal.z) / 0.14);
        }
        if (handTmpLocal.z > -0.028 && handTmpLocal.z < 0.025) {
          pokedBtn = btn;
          hovered = btn;
          if (handHudPokeLatch[side] !== btn) {
            handHudPokeLatch[side] = btn;
            triggerHudMeshAction(btn);
          }
          break;
        }
      }
    }
    if (!pokedBtn) handHudPokeLatch[side] = null;

    // 2. Pinch-ray hover & click on XRHud buttons
    let hoveringHud = Boolean(pokedBtn);
    if (!hoveringHud && uiMeshes.length && !h.gripping) {
      raycaster.ray.copy(h.aimRay);
      const uiHits = raycaster.intersectObjects(uiMeshes, false);
      if (uiHits.length > 0) {
        hoveringHud = true;
        hovered = uiHits[0].object;
        hands.setRayHit(side, uiHits[0].distance, uiHits[0].point);
        if (h.pinchJustStarted) {
          triggerHudMeshAction(uiHits[0].object);
          continue;
        }
      }
    }

    // 3. Baseball bat hand
    if (baseballMode && side === domSide) {
      batControlledByHand = true;
      handBatMesh.visible = true;
      handBatHolder.position.copy(h.palmPos);
      handBatHolder.quaternion.copy(h.wristQuat);
      handBatHolder.updateMatrixWorld(true);
      handBatMesh.userData.handleMarker.getWorldPosition(handBatHandlePos);
      handBatMesh.userData.tipMarker.getWorldPosition(handBatTipPos);
      handBatTracker.sample(handBatHandlePos, handBatTipPos, nowSec);
      if (handBatTracker.liveTipSpeed > 5.8) {
        xrKit?.audio?.playWhoosh?.(handBatTipPos, 1.4);
      }
      if (xrModeKind === 'camera-ai') cameraXR.processBatSwing(handBatTracker, tempHeadFwd);
      else game.processBatSwing(handBatTracker, tempHeadFwd);
      continue;
    }

    // 4. Tomato / Projectile throw hand (grip fist or pinch grab, release to throw with real velocity)
    const isTomatoHand = tomatoMode || (baseballMode && side !== domSide);
    if (isTomatoHand && !hoveringHud) {
      const grabbing = h.gripping || h.pinching;
      if (grabbing && !hState.holding && !eng.gameOver) {
        const grabbedType = eng.consumeNextProjectile();
        hState.holding = true;
        hState.type = grabbedType;
        for (const [k, m] of Object.entries(hState.meshes)) m.visible = k === grabbedType;
        xrKit?.audio?.playUi?.('click', h.palmPos);
      } else if (!grabbing && hState.holding) {
        hState.holding = false;
        for (const m of Object.values(hState.meshes)) m.visible = false;
        const vel = h.getThrowVelocity();
        const speed = vel.length();
        const isQuick = speed < 1.35;
        if (baseballMode && isQuick) {
          const offsetSide = batHand === 'right' ? -1 : 1;
          if (xrModeKind === 'camera-ai') cameraXR.popTomatoForBat(headWorldPos, headWorldQuat, offsetSide, h.palmPos);
          else game.popTomatoForBat(headWorldPos, headWorldQuat, offsetSide, h.palmPos);
        } else {
          if (speed < 1.2) {
            handTmpFwd.set(0, 0.2, -1).applyQuaternion(headWorldQuat).normalize().multiplyScalar(8.5);
            vel.copy(handTmpFwd);
          }
          const meta = {
            projectileType: hState.type,
            force01: THREE.MathUtils.clamp((vel.length() - 2) / 14, 0.15, 1),
            wasQuickTap: isQuick
          };
          if (xrModeKind === 'camera-ai') cameraXR.throwTomato(h.palmPos.clone(), vel, h.angularVelocity.clone(), meta);
          else game.throwTomato(h.palmPos.clone(), vel, h.angularVelocity.clone(), meta);
        }
      }
      if (hState.holding) {
        hState.holder.position.copy(h.palmPos);
        hState.holder.quaternion.copy(h.palmQuat);
      }
      continue;
    }

    // 5. Fallback / Shoot or Calibration ray via finger-gun or pinch
    if (!hoveringHud && (h.pinchJustStarted || h.fingerGunFire)) {
      raycaster.ray.copy(h.aimRay);
      const carHits = raycaster.intersectObjects(hitMeshes, false);
      if (carHits.length > 0) hands.setRayHit(side, carHits[0].distance, carHits[0].point);
      if (xrModeKind === 'camera-ai') cameraXR.handleShot(raycaster);
      else game.handleShot(raycaster);
    }
  }

  if (!batControlledByHand) {
    handBatMesh.visible = false;
    handBatTracker.reset();
  }
  return hovered;
}

renderer.setAnimationLoop((_t, xrFrame) => {
  const dt = Math.min(0.05, clock.getDelta());
  const isXR = renderer.xr.isPresenting;

  if (isXR) {
    const xrCam = renderer.xr.getCamera();
    const refSpace = renderer.xr.getReferenceSpace();
    const xrState = xrKit?.update?.(xrFrame, refSpace, dt, controllers);

    if (sharedMapApi?.updateSharedMapCalibrationVR(currentSession, dt, { camera: xrCam })) {
      renderer.render(scene, camera);
      return;
    }
    xrCam.matrixWorld.decompose(headWorldPos, headWorldQuat, headWorldScale);

    let hoveredHudBtn = null;
    const hitMeshes = xrModeKind === 'camera-ai' ? cameraXR.getHitMeshes() : game.getHitMeshes();
    const tomatoMode = isXRTomatoModeActive();
    const baseballMode = isXRBaseballModeActive();
    const nowMs = performance.now();
    const nowSec = nowMs * 0.001;
    tempHeadFwd.set(0, 0, -1).applyQuaternion(headWorldQuat).normalize();
    let locoMotion01 = 0;

    if (!xrState?.menuState?.open) {
      hoveredHudBtn = updateHandGameplay(xrKit?.hands, dt, nowSec, hitMeshes);
    }

    for (const ctrl of controllers) {
      const ud = ctrl.userData;
      if (ud.isHand || xrState?.menuState?.open) continue;
      const gp = ud.gamepad;
      const isLeftHand = ud.handedness === 'left' || (!ud.handedness && ud.index === 0);
      const isBatHand = baseballMode && isBatController(ctrl);
      const isTomatoHand = tomatoMode || (baseballMode && !isBatHand);

      // Left X button (buttons[4]) always toggles VR HUD visibility cleanly!
      if (isLeftHand && gp?.buttons) {
        const menuPressed = Boolean(gp.buttons[4]?.pressed);
        if (menuPressed && !ud.menuBtnLatch) {
          const hidden = hud.toggleUserHidden();
          pulseHaptic(0.24, 30);
          sound.playTomatoGrab();
          const msg = hidden ? '👁️ Menú oculto (X izq. para mostrar)' : '👁️ Menú visible';
          if (xrModeKind === 'camera-ai') cameraXR.setBanner(msg, 2.2);
          else game.setBanner(msg, 2.2);
        }
        ud.menuBtnLatch = menuPressed;
      } else {
        ud.menuBtnLatch = false;
      }

      // Swap bat hand (Right <-> Left) with Right A/B or Left Y (never colliding with Left X menu toggle)
      if (baseballMode && gp?.buttons) {
        const swapPressed = isLeftHand
          ? Boolean(gp.buttons[5]?.pressed)
          : Boolean(gp.buttons[4]?.pressed || gp.buttons[5]?.pressed);
        if (swapPressed && !ud.swapBtnLatch) {
          batHand = batHand === 'right' ? 'left' : 'right';
          sound.playTomatoGrab();
          const msg = `⚾ Bate en mano ${batHand === 'right' ? 'DERECHA' : 'IZQUIERDA'} · Otra mano: tomates`;
          if (xrModeKind === 'camera-ai') cameraXR.setBanner(msg, 3.0);
          else game.setBanner(msg, 3.0);
        }
        ud.swapBtnLatch = swapPressed;
      } else {
        ud.swapBtnLatch = false;
      }

      // Sample 6DoF world motion of each controller for realistic velocity & swing-force throwing / batting
      if (ud.connected) {
        const poseNode = ud.hasGrip && ud.grip.position.lengthSq() > 0.0001 ? ud.grip : ctrl;
        if (ud.tomatoHolder.parent !== poseNode) {
          poseNode.add(ud.tomatoHolder);
          if (poseNode === ud.grip) ud.tomatoHolder.position.set(0, 0.025, -0.055);
          else ud.tomatoHolder.position.set(0, 0, -0.075);
        }
        if (ud.batHolder.parent !== poseNode) {
          poseNode.add(ud.batHolder);
        }
        ud.tomatoHolder.getWorldPosition(tempThrowPos);
        poseNode.getWorldQuaternion(tempThrowQuat);
        ud.tracker.sample(tempThrowPos, tempThrowQuat, nowSec);

        // Subtle windup haptic & projectile squash/pulse when whipping your arm fast!
        if (ud.tracker.holding) {
          const heldType = ud.heldType || 'tomato';
          const pSpec = PROJECTILES[heldType] || PROJECTILES.tomato;
          const hm = ud.heldMeshes[heldType];
          if (hm) hm.scale.setScalar(1.0 + ud.tracker.liveForce01 * 0.14);
          if (ud.tracker.liveForce01 > 0.35 && nowMs - ud.lastWindupHapticMs > 48) {
            ud.lastWindupHapticMs = nowMs;
            const massBump = THREE.MathUtils.clamp(Math.log10(pSpec.massKg / 0.18 + 1) * 0.12, -0.04, 0.18);
            gp?.hapticActuators?.[0]?.pulse?.(
              THREE.MathUtils.clamp(0.08 + ud.tracker.liveForce01 * 0.22 + massBump, 0.05, 0.55),
              22
            );
          }
        }

        // Bat barrel kinematics + swept collision against tomatoes & passing pigeons!
        if (isBatHand) {
          ud.batMesh.userData.handleMarker.getWorldPosition(tempBatHandle);
          ud.batMesh.userData.tipMarker.getWorldPosition(tempBatTip);
          ud.batTracker.sample(tempBatHandle, tempBatTip, nowSec);

          if (ud.batTracker.liveTipSpeed > 5.8 && nowMs - ud.batTracker.lastWhooshMs > 280) {
            ud.batTracker.lastWhooshMs = nowMs;
            sound.playBatSwing(ud.batTracker.liveForce01);
          }

          const batRes =
            xrModeKind === 'camera-ai'
              ? cameraXR.processBatSwing(ud.batTracker, tempHeadFwd)
              : game.processBatSwing(ud.batTracker, tempHeadFwd);
          if (batRes?.hit) {
            gp?.hapticActuators?.[0]?.pulse?.(
              THREE.MathUtils.clamp(0.48 + batRes.force01 * 0.52, 0.35, 1),
              batRes.sweetSpot ? 125 : 75
            );
          }
        } else {
          ud.batTracker.reset();
        }
      }

      if (gp && gp.axes && gp.axes.length >= 4) {
        const axX = gp.axes[2] || 0;
        const axY = gp.axes[3] || 0;
        const isLeft = ud.handedness === 'left' || (!ud.handedness && ud.index === 0);

        if (xrModeKind === 'camera-ai') {
          if (isLeft) cameraXR.nudgeCalibration(axX, axY, dt);
        } else if (!isMRSession && isLeft) {
          // VR virtual balcony / bridge smooth locomotion via left thumbstick (radial deadzone + curve, head-relative!)
          const rawLen = Math.hypot(axX, axY);
          const dz = 0.14;
          if (rawLen > dz) {
            const u = Math.min(1, (rawLen - dz) / (1 - dz));
            const mag = 0.5 * u + 0.5 * u * u;
            const nx = axX / rawLen;
            const ny = axY / rawLen;
            const bounds = street.getMapConfig().bounds;
            const moveMult = xrKit?.getXRPrefs?.()?.moveSpeed || 1.0;
            const speed = 2.8 * moveMult * mag;
            const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(headWorldQuat);
            fwd.y = 0;
            if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);
            fwd.normalize();
            const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
            const localHeadX = headWorldPos.x - playerRig.position.x;
            const localHeadZ = headWorldPos.z - playerRig.position.z;
            const prevRigX = playerRig.position.x;
            const prevRigZ = playerRig.position.z;
            playerRig.position.x = THREE.MathUtils.clamp(
              playerRig.position.x + (right.x * nx - fwd.x * ny) * speed * dt,
              bounds.minX - localHeadX,
              bounds.maxX - localHeadX
            );
            playerRig.position.z = THREE.MathUtils.clamp(
              playerRig.position.z + (right.z * nx - fwd.z * ny) * speed * dt,
              bounds.minZ - localHeadZ,
              bounds.maxZ - localHeadZ
            );
            headWorldPos.x += playerRig.position.x - prevRigX;
            headWorldPos.z += playerRig.position.z - prevRigZ;
            locoMotion01 = Math.max(locoMotion01, mag);
          }
        } else if (!isMRSession && !isLeft && street.getMapConfig().canLook360) {
          // Right thumbstick smooth turn on 360° bridge map
          if (Math.abs(axX) > 0.22) {
            playerRig.rotation.y -= axX * 1.9 * dt;
            locoMotion01 = Math.max(locoMotion01, Math.min(1, Math.abs(axX) * 0.85));
          }
        } else if (isMRSession && game.calStep > 0 && (Math.abs(axX) > 0.35 || Math.abs(axY) > 0.35)) {
          // MR street alignment nudge only during active calibration so stick bumps never shift the world!
          street.nudge(axY * -5 * dt, 0);
          if (isLeft) street.nudge(0, -axY * 3 * dt);
        }
      }

      tempMatrix.identity().extractRotation(ctrl.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

      const uiHits = raycaster.intersectObjects(hud.getInteractiveMeshes(), false);
      const hoveringHud = uiHits.length > 0;

      if (isBatHand) {
        ud.barrel.visible = false;
        ud.batMesh.visible = true;
        ud.laser.visible = hoveringHud || (xrModeKind === 'virtual' && game.calStep > 0);
        ud.reticle.visible = false;
        for (const m of Object.values(ud.heldMeshes)) m.visible = false;
        for (const m of Object.values(ud.readyMeshes)) m.visible = false;
        if (ud.tracker.holding) ud.tracker.reset();
        if (hoveringHud) hoveredHudBtn = uiHits[0].object;
      } else if (isTomatoHand) {
        ud.barrel.visible = false;
        ud.batMesh.visible = false;
        ud.laser.visible = hoveringHud || (xrModeKind === 'virtual' && game.calStep > 0);
        ud.reticle.visible = false;
        const eng = getActiveXREngine();
        const queuedType = eng.nextProjectile || 'tomato';
        const showHeld = ud.connected && ud.tracker.holding;
        const showReady = ud.connected && !ud.tracker.holding && !hoveringHud;
        for (const [pType, m] of Object.entries(ud.heldMeshes)) {
          m.visible = showHeld && pType === (ud.heldType || 'tomato');
        }
        for (const [pType, m] of Object.entries(ud.readyMeshes)) {
          const vis = showReady && pType === queuedType;
          m.visible = vis;
          if (vis) m.rotation.y += dt * 1.4;
        }
        if (hoveringHud) hoveredHudBtn = uiHits[0].object;
      } else {
        ud.barrel.visible = true;
        ud.batMesh.visible = false;
        ud.laser.visible = true;
        for (const m of Object.values(ud.heldMeshes)) m.visible = false;
        for (const m of Object.values(ud.readyMeshes)) m.visible = false;
        if (ud.tracker.holding) ud.tracker.reset();

        if (hoveringHud) {
          hoveredHudBtn = uiHits[0].object;
          ud.reticle.visible = false;
        } else {
          const carHits = raycaster.intersectObjects(hitMeshes, false);
          if (carHits.length > 0) {
            ud.reticle.visible = true;
            ud.reticle.position.copy(carHits[0].point);
            ud.reticle.lookAt(headWorldPos);
            ud.reticle.material.color.setHex(0xfacc15);
          } else {
            ud.reticle.visible = false;
          }
        }
      }
    }
    // Keep playerRig anchored to real floor Y=0 at all times
    playerRig.position.y = 0;
    if (!isMRSession && !activeSharedMap && xrModeKind !== 'camera-ai') {
      playerRig.updateMatrixWorld(true);
      xrCam.matrixWorld.decompose(headWorldPos, headWorldQuat, headWorldScale);
      const wallRes = street.resolveHeadWallCollision(headWorldPos, playerRig);
      if (wallRes.clamped) {
        playerRig.updateMatrixWorld(true);
      }
      const fadeRate = wallRes.wallClip01 > currentWallClip01 ? 16 : 10;
      currentWallClip01 = THREE.MathUtils.lerp(currentWallClip01, wallRes.wallClip01, Math.min(1, dt * fadeRate));
      wallFadeMesh.position.copy(headWorldPos);
      wallFadeMat.opacity = currentWallClip01 * 0.90;
      wallFadeMesh.visible = wallFadeMat.opacity > 0.015;
      if (wallRes.wallClip01 > 0.55 && nowMs - lastWallWarnMs > 2500) {
        lastWallWarnMs = nowMs;
        game.setBanner('🧱 Pared del balcón · Retrocedé un poco', 1.8);
      }
    } else {
      currentWallClip01 = 0;
      wallFadeMesh.visible = false;
    }
    xrKit?.vignette?.update?.(dt, locoMotion01);
    xrFramesSeen += 1;
    if (xrFramesSeen === 45 && !xrFloorWarned && headWorldPos.y < 0.35 && xrModeKind === 'virtual') {
      xrFloorWarned = true;
      game.setBanner('⚠️ Tracking de piso reducido (poca luz): prendé una luz suave para fijar el piso 6DoF', 7);
    }

    if (xrModeKind === 'camera-ai') {
      if (cameraXR.gameOver && hud.userHidden) hud.setUserHidden(false);
    } else if ((game.gameOver || game.calStep > 0) && hud.userHidden) {
      hud.setUserHidden(false);
    }

    hud.highlightButton(hoveredHudBtn);
    hud.followPlayer(headWorldPos, headWorldQuat, dt, isMRSession, street.getMapConfig().canLook360, game.standingY);

    if (xrModeKind === 'camera-ai') {
      cameraXR.update(dt, xrCam);
    } else {
      if (isMRSession && xrLightProbe && xrFrame?.getLightEstimate) {
        try {
          const est = xrFrame.getLightEstimate(xrLightProbe);
          const lRes = mrLightMonitor.sampleXR(est, performance.now());
          if (lRes.changed && lRes.state) {
            renderLightAdvisor(lRes.state);
            const adv = getLaLlecaAdvice(lRes.state, { vrSupported: aiState.vrSupported, arSupported: aiState.arSupported });
            if (adv.meta.poorForMR && mrLightWarnedLevel !== lRes.state.level) {
              mrLightWarnedLevel = lRes.state.level;
              game.setBanner(adv.xrShortTip || '🌆 Poca luz para MR · Probá VR virtual o más luz', 6);
            }
          }
        } catch {}
      }
      street.update(dt, headWorldPos);
      game.update(dt, headWorldPos, true, false, headWorldQuat);
    }
  } else if (!camera2D.active) {
    currentWallClip01 = 0;
    wallFadeMesh.visible = false;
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
    if (desktopPunchShake > 0) {
      desktopPunchShake = Math.max(0, desktopPunchShake - dt);
      const k = desktopPunchShake / 0.24;
      camera.rotation.z = Math.sin(desktopPunchShake * 55) * 0.045 * k;
      camera.rotation.x += Math.cos(desktopPunchShake * 45) * 0.03 * k;
    } else {
      camera.rotation.z = 0;
    }
    headWorldPos.copy(camera.position);

    // Desktop / Mobile 3D first-person Baseball Bat animation & swept hit detection
    const showDesktopBat = desktopPlaying && game.isBaseballMode();
    desktopBatPivot.visible = showDesktopBat;
    if (showDesktopBat && !game.gameOver) {
      if (touchDrag && !touchDrag.chargingBat && touchDrag.moved < 18 && performance.now() - touchDrag.t0 > 180) {
        touchDrag.chargingBat = true;
      }
      if (desktopBatSwing) {
        desktopBatSwing.t += dt;
        const p = Math.min(1, desktopBatSwing.t / desktopBatSwing.duration);
        // Snappy right-to-left horizontal smash arc across the player's strike zone!
        const swingAngle = THREE.MathUtils.lerp(-1.25, 1.55, Math.sin(p * Math.PI * 0.5));
        desktopBatPivot.position.set(0.42 - p * 0.55, -0.32 + Math.sin(p * Math.PI) * 0.12, -0.58 - Math.sin(p * Math.PI) * 0.16);
        desktopBatPivot.rotation.set(0.55 + Math.sin(p * Math.PI) * 0.55, swingAngle, -0.85 - Math.sin(p * Math.PI) * 0.35);

        camera.updateMatrixWorld(true);
        desktopBatMesh.userData.handleMarker.getWorldPosition(tempBatHandle);
        desktopBatMesh.userData.tipMarker.getWorldPosition(tempBatTip);
        desktopBatTracker.sample(tempBatHandle, tempBatTip, performance.now() * 0.001);

        // Active impact window: synthesize realistic bat velocity scaled by charge01 along aimDir
        if (!desktopBatSwing.hitDone && p >= 0.12 && p <= 0.78) {
          const fakeSpeed = 3.2 + desktopBatSwing.charge01 * 10.2;
          const strikeDir = desktopBatSwing.aimDir;
          const strikeCenter = camera.position.clone().addScaledVector(strikeDir, 0.82);
          const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
          const fakeTracker = {
            testSweptHit(targetPos, targetRadius) {
              const dist = targetPos.distanceTo(strikeCenter);
              if (dist > 0.72 + targetRadius) return null;
              const sweetSpot = desktopBatSwing.charge01 >= 0.55 && dist < 0.52 + targetRadius;
              return {
                hit: true,
                s: sweetSpot ? 0.8 : 0.52,
                sweetSpot,
                contactPoint: targetPos.clone(),
                batVelocity: strikeDir.clone().addScaledVector(rightVec, -0.06).normalize().multiplyScalar(fakeSpeed),
                batSpeed: fakeSpeed,
                force01: desktopBatSwing.charge01
              };
            }
          };
          const res = game.processBatSwing(fakeTracker, strikeDir, 1.0);
          if (res?.hit) desktopBatSwing.hitDone = true;
        }

        if (p >= 1) desktopBatSwing = null;
      } else if (desktopBatCharge || touchDrag?.chargingBat) {
        const startMs = desktopBatCharge ? desktopBatCharge.startMs : touchDrag.t0;
        const c01 = THREE.MathUtils.clamp((performance.now() - startMs - 40) / 620, 0.25, 1);
        desktopBatPivot.position.set(0.48 + c01 * 0.1, -0.3 + c01 * 0.08, -0.52 + c01 * 0.08);
        desktopBatPivot.rotation.set(0.15 - c01 * 0.35, -0.45 - c01 * 0.75, -0.25 - c01 * 0.45);
      } else {
        const idle = Math.sin(performance.now() * 0.0028) * 0.025;
        desktopBatPivot.position.set(0.42, -0.34 + idle, -0.58);
        desktopBatPivot.rotation.set(0.22, -0.32, -0.22);
      }
    }

    // Desktop / Mobile 3D projectile throw charge preview arc
    if (desktopPlaying && game.isThrowMode() && !game.gameOver) {
      if (touchDrag && !touchDrag.chargingTomato && touchDrag.moved < 18 && performance.now() - touchDrag.t0 > 220) {
        touchDrag.chargingTomato = true;
        sound.playTomatoGrab();
      }
      const activeCharge = desktopThrowCharge || (touchDrag?.chargingTomato ? { startMs: touchDrag.t0, lastX: touchDrag.lastX, lastY: touchDrag.lastY } : null);
      if (activeCharge) {
        const holdMs = performance.now() - activeCharge.startMs;
        const charge01 = holdMs < 180 ? 0.56 : THREE.MathUtils.clamp((holdMs - 80) / 780, 0.35, 1);
        mouseNdc.x = (activeCharge.lastX / window.innerWidth) * 2 - 1;
        mouseNdc.y = -(activeCharge.lastY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouseNdc, camera);
        const origin = getDesktopThrowOrigin();
        const vel = getDesktopChargeVelocity(charge01, raycaster.ray.direction);
        game.tomatoes.showArcPreview(origin, vel, street.origin.y, game.nextProjectile, charge01);
      } else {
        game.tomatoes.hideArcPreview();
      }
    } else {
      game.tomatoes.hideArcPreview();
    }

    street.update(dt, headWorldPos);
    game.update(dt, headWorldPos, false, crouchedNow, camera.quaternion);
  }

  if (!camera2D.active) {
    const dmgVis = Math.min(0.68, (game.damageFlash || 0) * 0.68);
    damageVignetteUniforms.uIntensity.value = dmgVis;
    damageVignetteMesh.visible = dmgVis > 0.005;
    renderer.render(scene, camera);
  }
});

let sharedMapApi = null;
let activeSharedMap = null;
(async () => {
  try {
    sharedMapApi = await import(/* @vite-ignore */ '/shared/map-loader.js');
    sharedMapApi.mountSharedMapHud({
      onClear: () => {
        selectedMap = 'balcony';
        document.querySelectorAll('.map-card').forEach((c) => c.classList.toggle('active', c.dataset.map === 'balcony'));
        applySelectedMap(false);
        syncMapLaunchButtons();
      }
    });
    const manifest = await sharedMapApi.fetchSharedMapsManifest();
    const mapsGrid = document.querySelector('.maps-grid');
    const preselected = sharedMapApi.getSelectedMapFromUrlOrStorage();
    const entries = [...manifest.maps];
    if (preselected === sharedMapApi.LOCAL_FILE_MAP_ID) {
      entries.push({ id: sharedMapApi.LOCAL_FILE_MAP_ID, name: 'Archivo local de prueba', type: 'glb' });
    }
    if (mapsGrid && entries.length) {
      for (const m of entries) {
        const btn = document.createElement('button');
        btn.className = 'map-card';
        btn.dataset.map = m.id;
        btn.type = 'button';
        btn.innerHTML = `<span class="m-ico">🗺️</span><span class="m-txt"><strong>${m.name}</strong><small>Escaneo real (${m.type === 'splat' ? 'Splat' : 'GLB'}).</small></span>`;
        btn.addEventListener('click', () => {
          document.querySelectorAll('.map-card').forEach((c) => c.classList.remove('active'));
          btn.classList.add('active');
          selectedMap = m.id;
          sharedMapApi.setSelectedMapInStorage(m.id);
          syncMapLaunchButtons();
        });
        mapsGrid.appendChild(btn);
      }
    }
    if (preselected && entries.some((m) => m.id === preselected)) {
      selectedMap = preselected;
      document.querySelectorAll('.map-card').forEach((c) => c.classList.toggle('active', c.dataset.map === preselected));
      syncMapLaunchButtons();
    }
  } catch (err) {
    console.warn('[la-lleca] Sin mapas compartidos:', err?.message || err);
  }

  try {
    const permMod = await import(/* @vite-ignore */ '/shared/xr-permissions.js');
    permMod.mountPermissionsButton({
      gameId: 'la-lleca',
      gameTitle: 'La Lleca',
      anchorSelector: '#menu-overlay a.back-hub'
    });
  } catch (err) {
    console.warn('[la-lleca] Sin panel de permisos:', err?.message || err);
  }

  try {
    const kitMod = await import(/* @vite-ignore */ '/shared/xr-kit.js');
    xrKit = kitMod.createSharedXRExperience(THREE, {
      renderer,
      scene,
      camera,
      playerRig,
      gameId: 'la-lleca',
      gameTitle: 'La Lleca',
      environment: 'street',
      handTheme: 'tactical',
      directionalLight: sun,
      hemisphereLight: hemiLight,
      floorY: 0,
      enableLocomotion: false,
      mapLoader: sharedMapApi,
      onboardingSteps: [
        {
          id: 'shoot',
          title: 'Apuntá y dispará',
          body: 'Apretá el gatillo del mando o hacé pellizco con la mano.',
          check: (c) => c.anyTriggerPressed || c.anyPinch
        },
        {
          id: 'duck',
          title: 'Agachate ante el patrullero',
          body: 'Cuando suene la sirena, agachate físicamente para cubrirte y sumar +150 pts.',
          check: (c) => c.headMovedDown
        },
        {
          id: 'menu',
          title: 'Menú Universal y modos',
          body: 'Botón Y izquierdo o palma izquierda hacia vos abre Menú, Confort y Mapas.'
        }
      ],
      extraMenuActions: [
        {
          id: 'toggle-street-map',
          label: '🌉 Balcón ↔ Puente Illia',
          onClick: () => {
            selectedMap = selectedMap === 'puente-illia' ? 'balcony' : 'puente-illia';
            sharedMapApi?.setSelectedMapInStorage?.('');
            applySelectedMap(isMRSession);
            syncMapLaunchButtons();
          }
        },
        {
          id: 'cycle-mode',
          label: '🎮 Cambiar Modo',
          onClick: () => {
            const ids = Object.keys(MODES);
            const nextId = ids[(ids.indexOf(game.mode) + 1) % ids.length];
            selectedMode = nextId;
            selectedOptions = resolveMatchOptions(nextId, selectedOptions);
            game.start(nextId, { ...selectedOptions });
            syncMenuOptionButtons();
          }
        },
        {
          id: 'toggle-hud',
          label: '👁️ Mostrar / Ocultar HUD',
          onClick: () => {
            hud.toggleUserHidden();
          }
        }
      ],
      onRestart: () => {
        if (xrModeKind === 'camera-ai') {
          cameraXR.start({
            vision: aiState.vision,
            videoEl: aiState.videoEl,
            mode: selectedMode,
            options: { ...selectedOptions }
          });
        } else {
          game.start(selectedMode, { ...selectedOptions });
        }
      },
      onMapChange: (nextMapId) => {
        selectedMap = nextMapId || 'balcony';
        applySelectedMap(isMRSession);
        syncMapLaunchButtons();
      }
    });
    game.setSpatialAudio(xrKit.audio);
    if (currentSession) {
      xrKit.onSessionStart(currentSession, isMRSession);
    }
  } catch (err) {
    console.warn('[la-lleca] Sin XR Kit compartido:', err?.message || err);
  }
})();

if (typeof window !== 'undefined') {
  window.__laLlecaDebug = () => ({
    headPos: { x: headWorldPos.x, y: headWorldPos.y, z: headWorldPos.z },
    rigPos: { x: playerRig.position.x, y: playerRig.position.y, z: playerRig.position.z },
    crouched: game.crouched,
    inCover: game.inCover,
    wallClip01: currentWallClip01,
    policeDanger: game.policeDanger,
    lives: game.lives,
    mapId: street.mapId,
    isXR: Boolean(renderer.xr.isPresenting),
    game,
    street
  });
}
