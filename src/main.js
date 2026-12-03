import * as THREE from 'three';
import { StreetSystem } from './environment.js';
import { XRHud } from './xr-hud.js';
import { LaLlecaGame, MODES } from './game.js';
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

const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 140);
camera.position.set(0, 1.62, 0.2);

// Lighting
scene.add(new THREE.HemisphereLight(0xcbd5e1, 0x334155, 1.1));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.35);
sun.position.set(12, 24, 14);
scene.add(sun);

const street = new StreetSystem(scene);
const hud = new XRHud(scene);
const game = new LaLlecaGame(scene, street, hud);

// Desktop / XR state
let currentSession = null;
let isMRSession = false;
let desktopPlaying = false;
let desktopCrouch = false;
let desktopYaw = 0;
let desktopPitch = -0.26;
const mouseNdc = new THREE.Vector2(0, 0);
const raycaster = new THREE.Raycaster();
const tempMatrix = new THREE.Matrix4();
const headWorldPos = new THREE.Vector3();

// Quest 3 Controllers + laser beams
const controllers = [];
function buildController(index) {
  const ctrl = renderer.xr.getController(index);
  scene.add(ctrl);

  // Simple pistol/pointer grip + laser line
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

  ctrl.userData = { index, laser, lineMat, reticle, gamepad: null };

  ctrl.addEventListener('connected', (e) => {
    ctrl.userData.gamepad = e.data.gamepad || null;
  });
  ctrl.addEventListener('disconnected', () => {
    ctrl.userData.gamepad = null;
    reticle.visible = false;
  });

  ctrl.addEventListener('selectstart', () => {
    tempMatrix.identity().extractRotation(ctrl.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

    const res = game.handleShot(raycaster);
    // Haptic feedback on Quest 3 controller!
    const gp = ctrl.userData.gamepad;
    const actuator = gp?.hapticActuators?.[0];
    if (actuator?.pulse) {
      actuator.pulse(res.penalty ? 0.9 : res.good ? 0.65 : 0.3, res.penalty ? 180 : 65);
    }

    // Muzzle flash feedback on laser
    lineMat.color.setHex(res.penalty ? 0xff3b5c : res.good ? 0xfacc15 : 0xffffff);
    setTimeout(() => lineMat.color.setHex(0x38bdf8), 90);
  });

  controllers.push(ctrl);
}
buildController(0);
buildController(1);

// DOM UI wiring
const overlay = document.getElementById('menu-overlay');
const desktopHud = document.getElementById('desktop-hud');
const btnMR = document.getElementById('btn-mr');
const btnVR = document.getElementById('btn-vr');
const btnDesktop = document.getElementById('btn-desktop');
const xrNote = document.getElementById('xr-note');

let selectedMode = 'combined';
document.querySelectorAll('.mode-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.mode-card').forEach((c) => c.classList.remove('active'));
    card.classList.add('active');
    selectedMode = card.dataset.mode;
  });
});

// Detect WebXR capabilities (Quest 3 browser)
async function checkXR() {
  if (!navigator.xr) {
    xrNote.textContent = 'WebXR no detectado en este navegador. Podés jugar igual en Modo PC o abrir este link en Meta Quest 3.';
    btnMR.disabled = true;
    btnVR.disabled = true;
    return;
  }
  const [arOk, vrOk] = await Promise.all([
    navigator.xr.isSessionSupported('immersive-ar').catch(() => false),
    navigator.xr.isSessionSupported('immersive-vr').catch(() => false)
  ]);
  btnMR.disabled = !arOk;
  btnVR.disabled = !vrOk;
  if (arOk && vrOk) {
    xrNote.textContent = '✅ Meta Quest detectado: elegí Realidad Mixta (tu calle real) o VR (calle virtual).';
  } else if (vrOk) {
    xrNote.textContent = '✅ Visor VR detectado (Realidad Virtual lista).';
  } else {
    xrNote.textContent = 'Este navegador no soporta sesiones inmersivas. Usá Modo PC o abrí en el Quest 3.';
  }
}
checkXR();

async function startXR(mode) {
  if (!navigator.xr) return;
  try {
    const session = await navigator.xr.requestSession(mode, {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
    });
    currentSession = session;
    isMRSession = mode === 'immersive-ar';
    desktopPlaying = false;

    scene.background = isMRSession ? null : vrSkyColor;
    renderer.setClearAlpha(isMRSession ? 0 : 1);
    street.setMRMode(isMRSession);
    hud.setVisible(true);

    overlay.classList.add('hidden');
    desktopHud.classList.add('hidden');

    session.addEventListener('end', () => {
      currentSession = null;
      isMRSession = false;
      scene.background = vrSkyColor;
      renderer.setClearAlpha(1);
      street.setMRMode(false);
      hud.setVisible(false);
      overlay.classList.remove('hidden');
    });

    await renderer.xr.setSession(session);
    game.start(selectedMode);
    if (isMRSession) {
      game.setBanner('MR listo · Tocá "Calibrar" en el panel para alinear con tu calle real', 5);
    }
  } catch (err) {
    xrNote.textContent = `No se pudo abrir ${mode}: ${err.message}`;
  }
}

btnMR.addEventListener('click', () => startXR('immersive-ar'));
btnVR.addEventListener('click', () => startXR('immersive-vr'));

btnDesktop.addEventListener('click', () => {
  desktopPlaying = true;
  scene.background = vrSkyColor;
  street.setMRMode(false);
  hud.setVisible(false);
  overlay.classList.add('hidden');
  desktopHud.classList.remove('hidden');
  game.start(selectedMode);
});

// Desktop HUD buttons & controls
document.getElementById('d-menu').addEventListener('click', () => {
  desktopPlaying = false;
  desktopHud.classList.add('hidden');
  overlay.classList.remove('hidden');
});
document.getElementById('d-restart').addEventListener('click', () => game.start(game.mode));

document.querySelectorAll('.d-mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => game.setMode(btn.dataset.mode));
});

window.addEventListener('mousemove', (e) => {
  if (!desktopPlaying) return;
  mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
  desktopYaw = -mouseNdc.x * 0.55;
  desktopPitch = -0.26 + mouseNdc.y * 0.28;
});

canvas.addEventListener('pointerdown', (e) => {
  if (!desktopPlaying || e.button !== 0) return;
  mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouseNdc, camera);
  game.handleShot(raycaster);
});

window.addEventListener('keydown', (e) => {
  if (!desktopPlaying) return;
  if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'Space') {
    desktopCrouch = true;
  }
  if (e.key === '1') game.setMode('red-only');
  if (e.key === '2') game.setMode('police-stealth');
  if (e.key === '3') game.setMode('chaos');
  if (e.key === '4') game.setMode('combined');
  if (e.key === 'r' || e.key === 'R') game.start(game.mode);
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyC' || e.code === 'ControlLeft' || e.code === 'Space') {
    desktopCrouch = false;
  }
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
    renderer.xr.getCamera().getWorldPosition(headWorldPos);

    // Controller laser hover & thumbstick street fine-tuning
    let hoveredHudBtn = null;
    for (const ctrl of controllers) {
      const gp = ctrl.userData.gamepad;
      if (gp && gp.axes && gp.axes.length >= 4) {
        const axX = gp.axes[2] || 0;
        const axY = gp.axes[3] || 0;
        if (Math.abs(axX) > 0.35 || Math.abs(axY) > 0.35) {
          // Fine-tune street distance & height in MR
          street.nudge(axY * -5 * dt, axX * 0);
          if (ctrl.userData.index === 0) {
            street.nudge(0, -axY * 3 * dt);
          }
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
        const carHits = raycaster.intersectObjects(game.getHitMeshes(), false);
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
  } else {
    // Smooth desktop crouch camera
    const targetY = desktopCrouch ? 0.88 : 1.62;
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, 0.2);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = THREE.MathUtils.lerp(camera.rotation.y, desktopYaw, 0.18);
    camera.rotation.x = THREE.MathUtils.lerp(camera.rotation.x, desktopPitch, 0.18);
    headWorldPos.copy(camera.position);
  }

  game.update(dt, headWorldPos, isXR, desktopCrouch);
  renderer.render(scene, camera);
});
