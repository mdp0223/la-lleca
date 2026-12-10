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

// Shared reaction geometries & materials
const wiperGeo = new THREE.BoxGeometry(0.04, 0.36, 0.03);
wiperGeo.translate(0, 0.18, 0);
const wiperMat = makeToonMat({ gradientMap, color: 0x111827 });
const smearGeo = new THREE.PlaneGeometry(1.18, 0.38);
const dripGeo = new THREE.BoxGeometry(0.055, 0.22, 0.045);
const eggShellGeo = new THREE.TetrahedronGeometry(0.085, 0);
const balloonScrapGeo = new THREE.BoxGeometry(0.14, 0.024, 0.11);
const melonChunkGeo = new THREE.DodecahedronGeometry(0.11, 0);

const tomatoDripMat = makeToonMat({ gradientMap, color: 0xdc2626 });
const eggShellMat = makeToonMat({ gradientMap, color: 0xfefce8 });
const eggDripMat = makeToonMat({ gradientMap, color: 0xfacc15 });
const balloonScrapMat = makeToonMat({ gradientMap, color: 0x38bdf8 });
const melonRindMat = makeToonMat({ gradientMap, color: 0x16a34a });
const melonPulpMat = makeToonMat({ gradientMap, color: 0xf43f5e });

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

function addLightsAndBumpers(bodyGroup, halfWidth, y, zFront, zRear) {
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(lampGeo, headlightMat);
    hl.position.set(s * (halfWidth - 0.28), y, zFront);
    bodyGroup.add(hl);

    const tl = new THREE.Mesh(lampGeo, taillightMat);
    tl.position.set(s * (halfWidth - 0.28), y, zRear);
    bodyGroup.add(tl);
  }

  const bF = new THREE.Mesh(bumperGeo, bumperMat);
  bF.position.set(0, 0.38, zFront - 0.02);
  const bR = new THREE.Mesh(bumperGeo, bumperMat);
  bR.position.set(0, 0.38, zRear + 0.02);
  const gr = new THREE.Mesh(grilleGeo, bumperMat);
  gr.position.set(0, y - 0.04, zFront + 0.01);
  bodyGroup.add(bF, bR, gr);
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
    isRed: true,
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
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);
  const bodyMat = getBodyMat(typeKey, spec);

  let hitBoxSize = [2.1, 1.55, 4.4];
  let hitGeo = sharedGeos.hitSedan;
  let wheels = [];
  let policeExtras = null;
  let cabinMesh = null;
  let roofMesh = null;
  let windshieldPos = [0, 1.38, 0.97];
  let hoodPos = [0, 1.09, 1.55];
  let roofPos = [0, 1.74, -0.1];
  let originalCabinY = 1.35;
  let originalRoofY = 1.67;

  if (spec.kind === 'sport') {
    const base = new THREE.Mesh(sharedGeos.sportBase, bodyMat);
    base.position.y = 0.62;
    base.castShadow = true;
    bodyGroup.add(base);

    const cabin = new THREE.Mesh(sharedGeos.sportCabin, glassMat);
    cabin.position.set(0, 1.12, -0.15);
    cabin.castShadow = true;
    bodyGroup.add(cabin);
    cabinMesh = cabin;
    originalCabinY = 1.12;
    originalRoofY = 1.38;
    windshieldPos = [0, 1.18, 0.82];
    hoodPos = [0, 0.94, 1.45];
    roofPos = [0, 1.38, -0.15];

    const spoiler = new THREE.Mesh(sharedGeos.sportSpoiler, bodyMat);
    spoiler.position.set(0, 1.06, -1.95);
    bodyGroup.add(spoiler);

    wheels = addWheels(group, 0.96, 1.32, -1.32);
    addLightsAndBumpers(bodyGroup, 0.97, 0.65, 2.16, -2.16);
    hitBoxSize = [2.2, 1.45, 4.5];
    hitGeo = sharedGeos.hitSport;
  } else if (spec.kind === 'truck') {
    const cab = new THREE.Mesh(sharedGeos.truckCab, bodyMat);
    cab.position.set(0, 1.32, 1.95);
    cab.castShadow = true;
    bodyGroup.add(cab);
    cabinMesh = cab;
    originalCabinY = 1.32;

    const wind = new THREE.Mesh(sharedGeos.truckWind, glassMat);
    wind.position.set(0, 1.65, 2.91);
    bodyGroup.add(wind);

    const cargo = new THREE.Mesh(sharedGeos.truckCargo, truckCargoMat);
    cargo.position.set(0, 1.65, -1.25);
    cargo.castShadow = true;
    bodyGroup.add(cargo);
    roofMesh = cargo;
    originalRoofY = 1.65;
    windshieldPos = [0, 1.65, 2.98];
    hoodPos = [0, 1.35, 2.95];
    roofPos = [0, 2.84, -1.0];

    const tBumper = new THREE.Mesh(sharedGeos.truckBumper, bumperMat);
    tBumper.position.set(0, 0.44, 2.92);
    bodyGroup.add(tBumper);

    wheels = addWheels(group, 1.12, 2.0, -2.1);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(lampGeo, headlightMat);
      hl.position.set(s * 0.8, 0.85, 2.92);
      const tl = new THREE.Mesh(lampGeo, taillightMat);
      tl.position.set(s * 0.8, 0.85, -3.46);
      bodyGroup.add(hl, tl);
    }
    hitBoxSize = [2.5, 2.8, 6.6];
    hitGeo = sharedGeos.hitTruck;
  } else if (spec.kind === 'taxi') {
    const base = new THREE.Mesh(sharedGeos.taxiBase, bodyMat);
    base.position.y = 0.72;
    base.castShadow = true;
    bodyGroup.add(base);

    const cabin = new THREE.Mesh(sharedGeos.taxiCabin, glassMat);
    cabin.position.set(0, 1.35, -0.1);
    bodyGroup.add(cabin);
    cabinMesh = cabin;
    originalCabinY = 1.35;

    const roof = new THREE.Mesh(sharedGeos.taxiRoof, taxiRoofMat);
    roof.position.set(0, 1.68, -0.1);
    roof.castShadow = true;
    bodyGroup.add(roof);
    roofMesh = roof;
    originalRoofY = 1.68;

    const sign = new THREE.Mesh(sharedGeos.taxiSign, taxiSignMat);
    sign.position.set(0, 1.84, 0.1);
    bodyGroup.add(sign);

    wheels = addWheels(group, 0.94, 1.3, -1.3);
    addLightsAndBumpers(bodyGroup, 0.94, 0.75, 2.11, -2.11);
  } else if (spec.kind === 'police') {
    const base = new THREE.Mesh(sharedGeos.policeBase, bodyMat);
    base.position.y = 0.72;
    base.castShadow = true;
    bodyGroup.add(base);

    const stripe = new THREE.Mesh(sharedGeos.policeStripe, policeStripeMat);
    stripe.position.set(0, 0.76, 0);
    bodyGroup.add(stripe);

    const cabin = new THREE.Mesh(sharedGeos.policeCabin, glassMat);
    cabin.position.set(0, 1.36, -0.05);
    bodyGroup.add(cabin);
    cabinMesh = cabin;
    originalCabinY = 1.36;

    const roof = new THREE.Mesh(sharedGeos.policeRoof, policeWhiteMat);
    roof.position.set(0, 1.69, -0.05);
    roof.castShadow = true;
    bodyGroup.add(roof);
    roofMesh = roof;
    originalRoofY = 1.69;

    // Flashing red/blue siren bar (per-instance materials because game.js animates them!)
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
    const blueMat = new THREE.MeshBasicMaterial({ color: 0x2288ff });
    const lightRed = new THREE.Mesh(sharedGeos.policeLight, redMat);
    lightRed.position.set(-0.34, 1.84, 0.05);
    const lightBlue = new THREE.Mesh(sharedGeos.policeLight, blueMat);
    lightBlue.position.set(0.34, 1.84, 0.05);
    bodyGroup.add(lightRed, lightBlue);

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
    bodyGroup.add(cone);

    wheels = addWheels(group, 0.96, 1.36, -1.36);
    addLightsAndBumpers(bodyGroup, 0.96, 0.76, 2.24, -2.24);
    hitBoxSize = [2.3, 1.9, 4.7];
    hitGeo = sharedGeos.hitPolice;
    policeExtras = { lightRed, lightBlue, redMat, blueMat, cone, coneMat };
  } else {
    // Standard sedan
    const base = new THREE.Mesh(sharedGeos.sedanBase, bodyMat);
    base.position.y = 0.72;
    base.castShadow = true;
    bodyGroup.add(base);

    const cabin = new THREE.Mesh(sharedGeos.sedanCabin, glassMat);
    cabin.position.set(0, 1.35, -0.1);
    bodyGroup.add(cabin);
    cabinMesh = cabin;
    originalCabinY = 1.35;

    const roof = new THREE.Mesh(sharedGeos.sedanRoof, bodyMat);
    roof.position.set(0, 1.67, -0.1);
    roof.castShadow = true;
    bodyGroup.add(roof);
    roofMesh = roof;
    originalRoofY = 1.67;

    wheels = addWheels(group, 0.94, 1.3, -1.3);
    addLightsAndBumpers(bodyGroup, 0.94, 0.75, 2.11, -2.11);
  }

  // Invisible slightly forgiving hitbox for comfortable Quest 3 aiming
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.y = hitBoxSize[1] * 0.55;
  hitMesh.userData.entityType = spec.isPolice ? 'police' : spec.isRed ? 'red-target' : 'civilian';
  group.add(hitMesh);

  return {
    group,
    bodyGroup,
    hitMesh,
    wheels,
    spec,
    policeExtras,
    cabinMesh,
    roofMesh,
    windshieldPos,
    hoodPos,
    roofPos,
    originalCabinY,
    originalRoofY
  };
}

function clampImpactPos(vehicle, localHit, localNormal) {
  const spec = vehicle.spec;
  const vb =
    spec.kind === 'truck'
      ? { hx: 1.15, minY: 0.4, maxY: 2.82, hz: 3.18 }
      : spec.kind === 'sport'
        ? { hx: 0.98, minY: 0.36, maxY: 1.36, hz: 2.15 }
        : spec.kind === 'police'
          ? { hx: 0.98, minY: 0.38, maxY: 1.75, hz: 2.23 }
          : { hx: 0.95, minY: 0.38, maxY: 1.73, hz: 2.11 };

  const pos = localHit ? localHit.clone() : new THREE.Vector3(0, vb.maxY, 0);
  const n = localNormal ? localNormal.clone().normalize() : new THREE.Vector3(0, 1, 0);
  if (Math.abs(n.y) > 0.7) {
    pos.x = THREE.MathUtils.clamp(pos.x, -vb.hx * 0.7, vb.hx * 0.7);
    pos.y = n.y > 0 ? vb.maxY + 0.03 : vb.minY + 0.1;
    pos.z = THREE.MathUtils.clamp(pos.z, -vb.hz * 0.7, vb.hz * 0.7);
  } else if (Math.abs(n.x) > 0.7) {
    pos.x = Math.sign(n.x) * (vb.hx + 0.03);
    pos.y = THREE.MathUtils.clamp(pos.y, vb.minY + 0.3, vb.maxY - 0.15);
    pos.z = THREE.MathUtils.clamp(pos.z, -vb.hz * 0.72, vb.hz * 0.72);
  } else {
    pos.x = THREE.MathUtils.clamp(pos.x, -vb.hx * 0.7, vb.hx * 0.7);
    pos.y = THREE.MathUtils.clamp(pos.y, vb.minY + 0.3, vb.maxY - 0.15);
    pos.z = Math.sign(n.z || 1) * (vb.hz + 0.03);
  }
  return pos;
}

function attachWipers(vehicle, smearColorHex, smearOpacity = 0.65) {
  if (!vehicle.wipers) {
    const wp = vehicle.mesh.windshieldPos || [0, 1.38, 0.97];
    const wiperRoot = new THREE.Group();
    wiperRoot.position.set(wp[0], wp[1] - 0.12, wp[2]);
    wiperRoot.rotation.x = -0.35;

    const leftPivot = new THREE.Group();
    leftPivot.position.set(-0.34, 0, 0.03);
    const leftBlade = new THREE.Mesh(wiperGeo, wiperMat);
    leftPivot.add(leftBlade);

    const rightPivot = new THREE.Group();
    rightPivot.position.set(0.24, 0, 0.03);
    const rightBlade = new THREE.Mesh(wiperGeo, wiperMat);
    rightPivot.add(rightBlade);

    const smearMat = new THREE.MeshBasicMaterial({
      color: smearColorHex,
      transparent: true,
      opacity: smearOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      side: THREE.DoubleSide
    });
    const smearMesh = new THREE.Mesh(smearGeo, smearMat);
    smearMesh.position.set(0, 0.18, 0.015);

    wiperRoot.add(leftPivot, rightPivot, smearMesh);
    vehicle.mesh.bodyGroup.add(wiperRoot);

    if (!vehicle.splatMats) vehicle.splatMats = [];
    vehicle.splatMats.push(smearMat);

    vehicle.wipers = { root: wiperRoot, left: leftPivot, right: rightPivot, smearMat };
  } else {
    vehicle.wipers.smearMat.color.setHex(smearColorHex);
    vehicle.wipers.smearMat.opacity = Math.min(0.88, Math.max(vehicle.wipers.smearMat.opacity, smearOpacity));
  }
}

export function applyVehicleImpactVisual(vehicle, projectileType, localHit, localNormal, intensity01 = 0.6) {
  const bodyGroup = vehicle.mesh.bodyGroup || vehicle.mesh.group;
  const impactPos = clampImpactPos(vehicle, localHit, localNormal);
  vehicle.lastHitType = projectileType;
  if (!vehicle.drips) vehicle.drips = [];

  if (projectileType === 'tomato') {
    attachWipers(vehicle, 0xdc2626, 0.56);
    vehicle.wiperTimer = Math.max(vehicle.wiperTimer || 0, 4.0);
    const count = Math.min(3, Math.max(0, 10 - vehicle.drips.length));
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(dripGeo, tomatoDripMat);
      const startY = impactPos.y - 0.05;
      m.position.set(
        impactPos.x + (Math.random() - 0.5) * 0.34,
        startY,
        impactPos.z + (Math.random() - 0.5) * 0.34
      );
      bodyGroup.add(m);
      vehicle.drips.push({ mesh: m, startY, progress: 0 });
    }
  } else if (projectileType === 'egg') {
    attachWipers(vehicle, 0xfacc15, 0.85);
    vehicle.wiperTimer = Math.max(vehicle.wiperTimer || 0, 4.8);
    for (let i = 0; i < 3; i++) {
      const shard = new THREE.Mesh(eggShellGeo, eggShellMat);
      shard.position.set(
        impactPos.x + (Math.random() - 0.5) * 0.36,
        impactPos.y + 0.04,
        impactPos.z + (Math.random() - 0.5) * 0.36
      );
      shard.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      bodyGroup.add(shard);
    }
    const count = Math.min(2, Math.max(0, 10 - vehicle.drips.length));
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(dripGeo, eggDripMat);
      const startY = impactPos.y - 0.05;
      m.position.set(
        impactPos.x + (Math.random() - 0.5) * 0.28,
        startY,
        impactPos.z + (Math.random() - 0.5) * 0.28
      );
      bodyGroup.add(m);
      vehicle.drips.push({ mesh: m, startY, progress: 0 });
    }
  } else if (projectileType === 'balloon') {
    attachWipers(vehicle, 0x38bdf8, 0.45);
    vehicle.wiperTimer = Math.max(vehicle.wiperTimer || 0, 3.8);
    const rp = vehicle.mesh.roofPos || [0, 1.74, -0.1];
    for (let i = 0; i < 2; i++) {
      const scrap = new THREE.Mesh(balloonScrapGeo, balloonScrapMat);
      scrap.position.set(
        rp[0] + (Math.random() - 0.5) * 0.45,
        rp[1] + 0.03,
        rp[2] + (Math.random() - 0.5) * 0.45
      );
      scrap.rotation.set(0.1 * (Math.random() - 0.5), Math.random() * Math.PI, 0.1 * (Math.random() - 0.5));
      bodyGroup.add(scrap);
    }
    vehicle.wetTimer = Math.max(vehicle.wetTimer || 0, 4.2);
    vehicle.suspVel = (vehicle.suspVel || 0) - (2.4 + intensity01 * 1.0);
  } else if (projectileType === 'watermelon') {
    const { cabinMesh, roofMesh, originalCabinY, originalRoofY, roofPos } = vehicle.mesh;
    if (cabinMesh) {
      cabinMesh.scale.y = Math.max(0.72, cabinMesh.scale.y * 0.84);
      cabinMesh.position.y = originalCabinY - (1 - cabinMesh.scale.y) * 0.35;
    }
    if (roofMesh) {
      roofMesh.position.y = Math.max(originalRoofY - 0.16, roofMesh.position.y - 0.11);
      roofMesh.rotation.z = (Math.random() < 0.5 ? 1 : -1) * 0.06;
    }
    vehicle.dentRoll = THREE.MathUtils.clamp(
      (vehicle.dentRoll || 0) + (Math.random() < 0.5 ? 1 : -1) * 0.06,
      -0.11,
      0.11
    );
    const rp = roofPos || [0, 1.74, -0.1];
    for (let i = 0; i < 4; i++) {
      const chunk = new THREE.Mesh(melonChunkGeo, i % 2 === 0 ? melonRindMat : melonPulpMat);
      chunk.position.set(
        THREE.MathUtils.lerp(impactPos.x, rp[0], 0.5) + (Math.random() - 0.5) * 0.48,
        Math.max(impactPos.y, rp[1] - 0.05) + 0.04,
        THREE.MathUtils.lerp(impactPos.z, rp[2], 0.5) + (Math.random() - 0.5) * 0.48
      );
      chunk.scale.set(0.8 + Math.random() * 0.5, 0.55 + Math.random() * 0.4, 0.8 + Math.random() * 0.5);
      chunk.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      bodyGroup.add(chunk);
    }
    vehicle.suspVel = (vehicle.suspVel || 0) - 5.0;
    vehicle.speed *= 0.62;
    vehicle.smokeTimer = Math.max(vehicle.smokeTimer || 0, 4.5);
  }
}

export function updateVehicleReactionVisuals(vehicle, dt, elapsed) {
  if (vehicle.wipers) {
    if (vehicle.wiperTimer > 0) {
      vehicle.wiperTimer = Math.max(0, vehicle.wiperTimer - dt);
      const ang = Math.sin(elapsed * 16) * 0.72;
      vehicle.wipers.left.rotation.z = ang;
      vehicle.wipers.right.rotation.z = ang;
      if (vehicle.wiperTimer < 1.2) {
        vehicle.wipers.smearMat.opacity = Math.max(0.08, (vehicle.wiperTimer / 1.2) * 0.65);
      }
    } else {
      vehicle.wipers.left.rotation.z = THREE.MathUtils.lerp(vehicle.wipers.left.rotation.z, -1.1, Math.min(1, dt * 8));
      vehicle.wipers.right.rotation.z = THREE.MathUtils.lerp(vehicle.wipers.right.rotation.z, -1.1, Math.min(1, dt * 8));
      vehicle.wipers.smearMat.opacity = Math.max(0, vehicle.wipers.smearMat.opacity - dt * 0.4);
    }
  }

  if (vehicle.drips && vehicle.drips.length > 0) {
    for (const d of vehicle.drips) {
      if (d.progress >= 1) continue;
      d.progress = Math.min(1, d.progress + dt * 0.36);
      d.mesh.position.y = d.startY - d.progress * 0.48;
      d.mesh.scale.y = 1 + d.progress * 0.9;
    }
  }
}

export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.popups = [];
    this.smokeParticles = [];
    this.waterDrips = [];
    this.cubeGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    this.smokeGeo = new THREE.SphereGeometry(0.24, 6, 5);
    this.waterDripGeo = new THREE.SphereGeometry(0.055, 5, 4);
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

  spawnSmoke(position, colorHex = 0xdbe2ea, count = 2) {
    for (let i = 0; i < count; i++) {
      if (this.smokeParticles.length >= 48) {
        const old = this.smokeParticles.shift();
        this.scene.remove(old.mesh);
        old.mesh.material.dispose();
      }
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      mesh.position.set(
        position.x + (Math.random() - 0.5) * 0.45,
        position.y + 0.1 + Math.random() * 0.25,
        position.z + (Math.random() - 0.5) * 0.45
      );
      const startScale = 0.65 + Math.random() * 0.45;
      mesh.scale.setScalar(startScale);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 0.9,
        1.4 + Math.random() * 1.3,
        (Math.random() - 0.5) * 0.9
      );
      this.scene.add(mesh);
      this.smokeParticles.push({
        mesh,
        vel,
        startScale,
        life: 0.95 + Math.random() * 0.45,
        maxLife: 1.4
      });
    }
  }

  spawnWaterDrip(position) {
    if (this.waterDrips.length >= 42) {
      const old = this.waterDrips.shift();
      this.scene.remove(old.mesh);
      old.mesh.material.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85
    });
    const mesh = new THREE.Mesh(this.waterDripGeo, mat);
    mesh.position.set(
      position.x + (Math.random() - 0.5) * 1.2,
      position.y + 0.3 + Math.random() * 0.7,
      position.z + (Math.random() - 0.5) * 1.8
    );
    const vel = new THREE.Vector3((Math.random() - 0.5) * 0.8, -0.8 - Math.random() * 1.0, (Math.random() - 0.5) * 0.8);
    this.scene.add(mesh);
    this.waterDrips.push({ mesh, vel, life: 0.55 + Math.random() * 0.2, maxLife: 0.75 });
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

    for (let i = this.smokeParticles.length - 1; i >= 0; i--) {
      const s = this.smokeParticles[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        s.mesh.material.dispose();
        this.smokeParticles.splice(i, 1);
        continue;
      }
      const k = s.life / s.maxLife;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.scale.setScalar(s.startScale * (1 + (1 - k) * 1.4));
      s.mesh.material.opacity = Math.max(0, k * 0.55);
    }

    for (let i = this.waterDrips.length - 1; i >= 0; i--) {
      const w = this.waterDrips[i];
      w.life -= dt;
      if (w.life <= 0) {
        this.scene.remove(w.mesh);
        w.mesh.material.dispose();
        this.waterDrips.splice(i, 1);
        continue;
      }
      w.vel.y -= 9.81 * dt;
      w.mesh.position.addScaledVector(w.vel, dt);
      w.mesh.material.opacity = Math.max(0, (w.life / w.maxLife) * 0.85);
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
