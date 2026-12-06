import * as THREE from 'three';
import { getSharedToonGradientMap, makeToonMat } from './stylized-art.js';

const gradientMap = getSharedToonGradientMap();

const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12);
wheelGeo.rotateZ(Math.PI / 2);
const hubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.3, 8);
hubGeo.rotateZ(Math.PI / 2);
const lampGeo = new THREE.BoxGeometry(0.32, 0.16, 0.08);
const bumperGeo = new THREE.BoxGeometry(1.96, 0.18, 0.18);
const grilleGeo = new THREE.BoxGeometry(1.12, 0.22, 0.06);

const wheelMat = makeToonMat({ gradientMap, color: 0x1b1e24 });
const bumperMat = makeToonMat({ gradientMap, color: 0x2a2f3a });
const hubMat = new THREE.MeshStandardMaterial({ color: 0xc2cbd6, roughness: 0.3, metalness: 0.72 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x1c2c42, roughness: 0.14, metalness: 0.72 });
const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff4c2 });
const taillightMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

const truckCargoMat = makeToonMat({ gradientMap, color: 0xdfe4ee });
const taxiRoofMat = makeToonMat({ gradientMap, color: 0xffd21a });
const policeWhiteMat = makeToonMat({ gradientMap, color: 0xf4f7fb });

function makeTaxiSignMat() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#f8d22e';
  g.fillRect(0, 0, 256, 96);
  g.strokeStyle = '#181a1f';
  g.lineWidth = 8;
  g.strokeRect(4, 4, 248, 88);
  g.fillStyle = '#181a1f';
  g.font = '900 54px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('TAXI', 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex });
}

function makePoliceStripeMat() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f2f6fb';
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#1d4ed8';
  g.fillRect(0, 0, 512, 20);
  g.fillRect(0, 108, 512, 20);
  g.fillStyle = '#14244a';
  g.font = '900 52px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('POLICÍA', 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return makeToonMat({ gradientMap, map: tex, color: 0xffffff });
}

const taxiSignMat = makeTaxiSignMat();
const policeStripeMat = makePoliceStripeMat();

const sharedGeos = {
  sportBase: new THREE.BoxGeometry(1.95, 0.58, 4.3),
  sportCabin: new THREE.BoxGeometry(1.62, 0.48, 1.9),
  sportSpoiler: new THREE.BoxGeometry(1.88, 0.1, 0.35),
  truckCab: new THREE.BoxGeometry(2.2, 1.8, 1.9),
  truckWind: new THREE.BoxGeometry(2.0, 0.75, 0.12),
  truckCargo: new THREE.BoxGeometry(2.3, 2.35, 4.4),
  truckBumper: new THREE.BoxGeometry(2.28, 0.24, 0.22),
  taxiBase: new THREE.BoxGeometry(1.88, 0.72, 4.2),
  taxiCabin: new THREE.BoxGeometry(1.62, 0.62, 2.1),
  taxiRoof: new THREE.BoxGeometry(1.66, 0.14, 1.9),
  taxiSign: new THREE.BoxGeometry(0.56, 0.2, 0.24),
  policeBase: new THREE.BoxGeometry(1.94, 0.74, 4.45),
  policeStripe: new THREE.BoxGeometry(1.98, 0.26, 2.35),
  policeCabin: new THREE.BoxGeometry(1.68, 0.64, 2.15),
  policeRoof: new THREE.BoxGeometry(1.68, 0.1, 1.95),
  policeLight: new THREE.BoxGeometry(0.46, 0.2, 0.26),
  policeCone: new THREE.ConeGeometry(2.6, 18, 16, 1, true).translate(0, -9, 0).rotateX(-Math.PI / 2),
  sedanBase: new THREE.BoxGeometry(1.88, 0.72, 4.2),
  sedanCabin: new THREE.BoxGeometry(1.62, 0.62, 2.1),
  sedanRoof: new THREE.BoxGeometry(1.62, 0.12, 1.9),
  hitSport: new THREE.BoxGeometry(2.2 * 1.18, 1.45 * 1.25, 4.5 * 1.12),
  hitTruck: new THREE.BoxGeometry(2.5 * 1.18, 2.8 * 1.25, 6.6 * 1.12),
  hitPolice: new THREE.BoxGeometry(2.3 * 1.18, 1.9 * 1.25, 4.7 * 1.12),
  hitSedan: new THREE.BoxGeometry(2.1 * 1.18, 1.55 * 1.25, 4.4 * 1.12)
};

function addWheels(group, xOffset, zFront, zRear) {
  const wheels = [];
  const positions = [
    [-xOffset, 0.36, zFront],
    [xOffset, 0.36, zFront],
    [-xOffset, 0.36, zRear],
    [xOffset, 0.36, zRear]
  ];
  for (const [x, y, z] of positions) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.position.set(x, y, z);
    const hub = new THREE.Mesh(hubGeo, hubMat);
    w.add(hub);
    group.add(w);
    wheels.push(w);
  }
  return wheels;
}

function addLightsAndBumpers(group, halfWidth, y, zFront, zRear) {
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(lampGeo, headlightMat);
    hl.position.set(s * (halfWidth - 0.28), y, zFront);
    group.add(hl);

    const tl = new THREE.Mesh(lampGeo, taillightMat);
    tl.position.set(s * (halfWidth - 0.28), y, zRear);
    group.add(tl);
  }

  const bF = new THREE.Mesh(bumperGeo, bumperMat);
  bF.position.set(0, 0.38, zFront - 0.02);
  const bR = new THREE.Mesh(bumperGeo, bumperMat);
  bR.position.set(0, 0.38, zRear + 0.02);
  const gr = new THREE.Mesh(grilleGeo, bumperMat);
  gr.position.set(0, y - 0.04, zFront + 0.01);
  group.add(bF, bR, gr);
}

export const VEHICLE_CATALOG = {
  redSedan: {
    kind: 'sedan',
    label: 'Auto rojo',
    color: 0xe62626,
    isRed: true,
    isPolice: false,
    points: 100,
    speedRange: [9.5, 13.5]
  },
  redSport: {
    kind: 'sport',
    label: 'Deportivo rojo',
    color: 0xff1e27,
    isRed: true,
    isPolice: false,
    points: 180,
    speedRange: [14.5, 19.5]
  },
  goldBonus: {
    kind: 'sport',
    label: 'Deportivo dorado',
    color: 0xffc42e,
    isRed: true, // valid bonus target in red/combined modes!
    isBonus: true,
    isPolice: false,
    points: 300,
    speedRange: [16.5, 21.0]
  },
  blueSedan: {
    kind: 'sedan',
    label: 'Auto azul',
    color: 0x2c6ce5,
    isRed: false,
    isPolice: false,
    points: 80,
    speedRange: [8.5, 13.0]
  },
  whiteSedan: {
    kind: 'sedan',
    label: 'Auto blanco',
    color: 0xe4e8f0,
    isRed: false,
    isPolice: false,
    points: 80,
    speedRange: [8.5, 12.5]
  },
  greenSedan: {
    kind: 'sedan',
    label: 'Auto verde',
    color: 0x2ca869,
    isRed: false,
    isPolice: false,
    points: 90,
    speedRange: [9.0, 13.0]
  },
  taxi: {
    kind: 'taxi',
    label: 'Taxi',
    color: 0x1a1c20,
    isRed: false,
    isPolice: false,
    points: 140,
    speedRange: [10.0, 14.5]
  },
  truck: {
    kind: 'truck',
    label: 'Camión',
    color: 0x5c728a,
    isRed: false,
    isPolice: false,
    points: 160,
    speedRange: [6.8, 9.5]
  },
  police: {
    kind: 'police',
    label: 'Patrullero',
    color: 0x162447,
    isRed: false,
    isPolice: true,
    points: 0,
    speedRange: [8.2, 11.2]
  }
};

const bodyMatCache = new Map();
function getBodyMat(typeKey, spec) {
  if (!bodyMatCache.has(typeKey)) {
    const mat = spec.isBonus
      ? new THREE.MeshStandardMaterial({
          color: spec.color,
          roughness: 0.2,
          metalness: 0.78,
          emissive: 0x3b2600
        })
      : makeToonMat({
          gradientMap,
          color: spec.color,
          emissive: spec.isRed ? 0x2a0404 : 0x000000
        });
    bodyMatCache.set(typeKey, mat);
  }
  return bodyMatCache.get(typeKey);
}

export function createVehicleMesh(typeKey) {
  const spec = VEHICLE_CATALOG[typeKey] || VEHICLE_CATALOG.redSedan;
  const group = new THREE.Group();
  const bodyMat = getBodyMat(typeKey, spec);

  let hitBoxSize = [2.1, 1.55, 4.4];
  let hitGeo = sharedGeos.hitSedan;
  let wheels = [];
  let policeExtras = null;

  if (spec.kind === 'sport') {
    const base = new THREE.Mesh(sharedGeos.sportBase, bodyMat);
    base.position.y = 0.62;
    base.castShadow = true;
    group.add(base);

    const cabin = new THREE.Mesh(sharedGeos.sportCabin, glassMat);
    cabin.position.set(0, 1.12, -0.15);
    cabin.castShadow = true;
    group.add(cabin);

    const spoiler = new THREE.Mesh(sharedGeos.sportSpoiler, bodyMat);
    spoiler.position.set(0, 1.06, -1.95);
    group.add(spoiler);

    wheels = addWheels(group, 0.96, 1.32, -1.32);
    addLightsAndBumpers(group, 0.97, 0.65, 2.16, -2.16);
    hitBoxSize = [2.2, 1.45, 4.5];
    hitGeo = sharedGeos.hitSport;
  } else if (spec.kind === 'truck') {
    const cab = new THREE.Mesh(sharedGeos.truckCab, bodyMat);
    cab.position.set(0, 1.32, 1.95);
    cab.castShadow = true;
    group.add(cab);

    const wind = new THREE.Mesh(sharedGeos.truckWind, glassMat);
    wind.position.set(0, 1.65, 2.91);
    group.add(wind);

    const cargo = new THREE.Mesh(sharedGeos.truckCargo, truckCargoMat);
    cargo.position.set(0, 1.65, -1.25);
    cargo.castShadow = true;
    group.add(cargo);

    const tBumper = new THREE.Mesh(sharedGeos.truckBumper, bumperMat);
    tBumper.position.set(0, 0.44, 2.92);
    group.add(tBumper);

    wheels = addWheels(group, 1.12, 2.0, -2.1);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(lampGeo, headlightMat);
      hl.position.set(s * 0.8, 0.85, 2.92);
      const tl = new THREE.Mesh(lampGeo, taillightMat);
      tl.position.set(s * 0.8, 0.85, -3.46);
      group.add(hl, tl);
    }
    hitBoxSize = [2.5, 2.8, 6.6];
    hitGeo = sharedGeos.hitTruck;
  } else if (spec.kind === 'taxi') {
    const base = new THREE.Mesh(sharedGeos.taxiBase, bodyMat);
    base.position.y = 0.72;
    base.castShadow = true;
    group.add(base);

    const cabin = new THREE.Mesh(sharedGeos.taxiCabin, glassMat);
    cabin.position.set(0, 1.35, -0.1);
    group.add(cabin);

    const roof = new THREE.Mesh(sharedGeos.taxiRoof, taxiRoofMat);
    roof.position.set(0, 1.68, -0.1);
    roof.castShadow = true;
    group.add(roof);

    const sign = new THREE.Mesh(sharedGeos.taxiSign, taxiSignMat);
    sign.position.set(0, 1.84, 0.1);
    group.add(sign);

    wheels = addWheels(group, 0.94, 1.3, -1.3);
    addLightsAndBumpers(group, 0.94, 0.75, 2.11, -2.11);
  } else if (spec.kind === 'police') {
    const base = new THREE.Mesh(sharedGeos.policeBase, bodyMat);
    base.position.y = 0.72;
    base.castShadow = true;
    group.add(base);

    const stripe = new THREE.Mesh(sharedGeos.policeStripe, policeStripeMat);
    stripe.position.set(0, 0.76, 0);
    group.add(stripe);

    const cabin = new THREE.Mesh(sharedGeos.policeCabin, glassMat);
    cabin.position.set(0, 1.36, -0.05);
    group.add(cabin);

    const roof = new THREE.Mesh(sharedGeos.policeRoof, policeWhiteMat);
    roof.position.set(0, 1.69, -0.05);
    roof.castShadow = true;
    group.add(roof);

    // Flashing red/blue siren bar (per-instance materials because game.js animates them!)
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
    const blueMat = new THREE.MeshBasicMaterial({ color: 0x2288ff });
    const lightRed = new THREE.Mesh(sharedGeos.policeLight, redMat);
    lightRed.position.set(-0.34, 1.84, 0.05);
    const lightBlue = new THREE.Mesh(sharedGeos.policeLight, blueMat);
    lightBlue.position.set(0.34, 1.84, 0.05);
    group.add(lightRed, lightBlue);

    // Searchlight cone that sweeps toward the player's balcony!
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0x7ab8ff,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const cone = new THREE.Mesh(sharedGeos.policeCone, coneMat);
    cone.position.set(0, 1.85, 0.1);
    group.add(cone);

    wheels = addWheels(group, 0.96, 1.36, -1.36);
    addLightsAndBumpers(group, 0.96, 0.76, 2.24, -2.24);
    hitBoxSize = [2.3, 1.9, 4.7];
    hitGeo = sharedGeos.hitPolice;
    policeExtras = { lightRed, lightBlue, redMat, blueMat, cone, coneMat };
  } else {
    // Standard sedan
    const base = new THREE.Mesh(sharedGeos.sedanBase, bodyMat);
    base.position.y = 0.72;
    base.castShadow = true;
    group.add(base);

    const cabin = new THREE.Mesh(sharedGeos.sedanCabin, glassMat);
    cabin.position.set(0, 1.35, -0.1);
    group.add(cabin);

    const roof = new THREE.Mesh(sharedGeos.sedanRoof, bodyMat);
    roof.position.set(0, 1.67, -0.1);
    roof.castShadow = true;
    group.add(roof);

    wheels = addWheels(group, 0.94, 1.3, -1.3);
    addLightsAndBumpers(group, 0.94, 0.75, 2.11, -2.11);
  }

  // Invisible slightly forgiving hitbox for comfortable Quest 3 aiming
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.y = hitBoxSize[1] * 0.55;
  hitMesh.userData.entityType = spec.isPolice ? 'police' : spec.isRed ? 'red-target' : 'civilian';
  group.add(hitMesh);

  return { group, hitMesh, wheels, spec, policeExtras };
}

export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.popups = [];
    this.cubeGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
  }

  spawnExplosion(position, colorHex, count = 18) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffb338 : colorHex,
        transparent: true,
        opacity: 1
      });
      const mesh = new THREE.Mesh(this.cubeGeo, mat);
      mesh.position.copy(position);
      mesh.position.y += 0.7;
      const scale = 0.6 + Math.random() * 1.4;
      mesh.scale.setScalar(scale);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 11,
        3.5 + Math.random() * 8,
        (Math.random() - 0.5) * 11
      );
      const rotVel = new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8);
      this.scene.add(mesh);
      this.particles.push({ mesh, vel, rotVel, life: 0.75 + Math.random() * 0.35, maxLife: 1.0 });
    }
  }

  spawnPopup(position, text, color = '#ffe066') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text, 128, 48);
    ctx.fillStyle = color;
    ctx.fillText(text, 128, 48);

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(position);
    sprite.position.y += 2.2;
    sprite.scale.set(3.4, 1.25, 1);
    this.scene.add(sprite);
    this.popups.push({ sprite, tex, life: 0.95 });
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 16 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      if (pop.life <= 0) {
        this.scene.remove(pop.sprite);
        pop.sprite.material.dispose();
        pop.tex.dispose();
        this.popups.splice(i, 1);
        continue;
      }
      pop.sprite.position.y += 2.2 * dt;
      pop.sprite.material.opacity = Math.min(1, pop.life * 1.4);
    }
  }
}
