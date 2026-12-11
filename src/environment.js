import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PedestrianSystem } from './pedestrians.js';
import {
  createGeometryBatcher,
  createIllustratedSkyDome,
  createLaLlecaMaterialLibrary,
  getSharedToonGradientMap,
  makeToonMat,
  MAP_ATMOSPHERES
} from './stylized-art.js';

const STORAGE_KEY = 'la-lleca-street-cal-v1';

export const MAPS = {
  balcony: {
    id: 'balcony',
    label: 'Balcón Urbano',
    shortDesc: 'Tu balcón clásico frente a una avenida nocturna.',
    bounds: { minX: -3.40, maxX: 3.40, minZ: -0.88, maxZ: 1.15 },
    walls: { minX: -3.67, maxX: 3.67, minZ: -1.14, maxZ: 1.41, frontWallZ: -1.22, frontWallTopY: 1.08, sideWallTopY: 1.07, halfWidth: 3.86 },
    canLook360: false,
    skyColor: 0x26304c
  },
  'puente-illia': {
    id: 'puente-illia',
    label: 'Puente Dr. Arturo Illia (MdP)',
    shortDesc: 'Parte superior del puente peatonal sobre Av. Peralta Ramos. Mirá para ambos lados mientras cruza gente.',
    bounds: { minX: -9.5, maxX: 9.5, minZ: -1.36, maxZ: 1.36 },
    walls: { minX: -10.2, maxX: 10.2, minZ: -1.64, maxZ: 1.64, deckEdgeZ: 1.72, deckCurbTopY: 0.24, halfWidth: 18.0 },
    canLook360: true,
    skyColor: 0x5c6c84
  }
};

export class StreetSystem {
  constructor(scene, { renderer = null, hemiLight = null, sun = null } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.hemiLight = hemiLight;
    this.sun = sun;
    this.mapId = 'balcony';
    this.isMR = false;
    this.isSharedMap = false;

    const aniso = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 4;
    this.gradientMap = getSharedToonGradientMap();
    this.mats = createLaLlecaMaterialLibrary(aniso, this.gradientMap);

    // Default street: 14m ahead, 4.6m below player (classic 1st/2nd floor balcony!)
    this.origin = new THREE.Vector3(0, -4.6, -14.5);
    this.direction = new THREE.Vector3(1, 0, 0); // Left -> Right along street
    this.right = new THREE.Vector3(0, 0, 1);     // Perpendicular toward balcony
    this.halfLength = 42;
    this.laneOffset = 2.0;

    this.loadCalibration();

    // Group for VR virtual world (hidden in MR passthrough!)
    this.vrGroup = new THREE.Group();
    this.scene.add(this.vrGroup);

    this.skyDome = createIllustratedSkyDome(aniso);
    this.vrGroup.add(this.skyDome.mesh);

    this.balconyMapGroup = new THREE.Group();
    this.vrGroup.add(this.balconyMapGroup);
    this._buildBalconyEnvironment();

    this.puenteMapGroup = new THREE.Group();
    this.puenteMapGroup.visible = false;
    this.vrGroup.add(this.puenteMapGroup);
    this.oceanWaves = [];
    this._buildPuenteIlliaEnvironment();
    this.pedestrians = new PedestrianSystem(this.puenteMapGroup);
    this.pedestrians.setActive(false);

    // Subtle calibration guide (shown only while calibrating in MR)
    this.calGroup = new THREE.Group();
    this.calGroup.visible = false;
    this.scene.add(this.calGroup);
    this._buildCalibrationGuides();

    this.syncTransforms();
    this.studioEnvTex = null;
    this.applyAtmosphere({ isMR: false, isSharedMap: false });
  }

  _ensureStudioEnvironment() {
    if (this.studioEnvTex || !this.renderer || typeof THREE.PMREMGenerator !== 'function') return;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x94a8c4);
      const hemi = new THREE.HemisphereLight(0xdcebff, 0x3b332d, 1.3);
      envScene.add(hemi);
      const key = new THREE.DirectionalLight(0xffe7c2, 1.8);
      key.position.set(5, 8, 4);
      envScene.add(key);
      const rim = new THREE.DirectionalLight(0x88b4ff, 0.9);
      rim.position.set(-4, 5, -6);
      envScene.add(rim);
      this.studioEnvTex = pmrem.fromScene(envScene, 0.04).texture;
      pmrem.dispose();
    } catch {}
  }

  getMapConfig() {
    return MAPS[this.mapId] || MAPS.balcony;
  }

  applyAtmosphere({ isMR = this.isMR, isSharedMap = this.isSharedMap } = {}) {
    this.isMR = isMR;
    this.isSharedMap = isSharedMap;
    const atm = MAP_ATMOSPHERES[this.mapId] || MAP_ATMOSPHERES.balcony;

    this.skyDome.updateSky(this.mapId);
    this.skyDome.mesh.visible = !isMR && !isSharedMap;

    if (isMR) {
      this.scene.background = null;
      this.scene.fog = null;
      if (this.scene.environment === this.studioEnvTex) {
        this.scene.environment = null;
      }
    } else if (isSharedMap) {
      this.scene.background = new THREE.Color(atm.bgHex);
      this.scene.fog = null;
    } else {
      this.scene.background = new THREE.Color(atm.bgHex);
      this.scene.fog = new THREE.Fog(atm.fog, atm.fogNear, atm.fogFar);
      this._ensureStudioEnvironment();
      if (!this.scene.environment && this.studioEnvTex) {
        this.scene.environment = this.studioEnvTex;
      }
    }

    if (this.hemiLight) {
      this.hemiLight.color.setHex(atm.hemiSky);
      this.hemiLight.groundColor.setHex(atm.hemiGround);
      this.hemiLight.intensity = atm.hemiIntensity;
    }
    if (this.sun) {
      this.sun.color.setHex(atm.sunColor);
      this.sun.intensity = atm.sunIntensity;
      this.sun.position.set(atm.sunPos[0], atm.sunPos[1], atm.sunPos[2]);
    }
  }

  setMap(mapId) {
    if (!MAPS[mapId]) return;
    this.mapId = mapId;

    if (mapId === 'puente-illia') {
      // Av. Patricio Peralta Ramos passing directly underneath the bridge along Z
      this.origin.set(0, -5.4, 0);
      this.direction.set(0, 0, 1);
      this.halfLength = 64;
      this.laneOffset = 3.1;
      this._recomputeAxes();
      this.balconyMapGroup.visible = false;
      this.puenteMapGroup.visible = !this.isMR;
      this.pedestrians.setActive(!this.isMR);
    } else {
      // Classic balcony street
      this.origin.set(0, -4.6, -14.5);
      this.direction.set(1, 0, 0);
      this.halfLength = 42;
      this.laneOffset = 2.0;
      this._recomputeAxes();
      if (this.isMR) {
        this.loadCalibration();
      }
      this.balconyMapGroup.visible = !this.isMR;
      this.puenteMapGroup.visible = false;
      this.pedestrians.setActive(false);
    }

    this.syncTransforms();
    this.applyAtmosphere({ isMR: this.isMR, isSharedMap: this.isSharedMap });
  }

  update(dt, playerPos) {
    if (this.mapId === 'puente-illia' && !this.isMR) {
      // Gentle Atlantic ocean wave shimmer
      const t = performance.now() * 0.001;
      for (const w of this.oceanWaves) {
        w.mesh.position.x = w.baseX + Math.sin(t * w.speed + w.phase) * 0.9;
        w.mesh.material.opacity = 0.24 + 0.16 * (0.5 + 0.5 * Math.sin(t * w.speed * 1.3 + w.phase));
      }
    }
  }

  loadCalibration() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d?.origin && d?.direction) {
        this.origin.set(d.origin[0], d.origin[1], d.origin[2]);
        this.direction.set(d.direction[0], 0, d.direction[2]).normalize();
        this._recomputeAxes();
      }
    } catch {
      // Ignore storage errors
    }
  }

  saveCalibration() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          origin: [this.origin.x, this.origin.y, this.origin.z],
          direction: [this.direction.x, 0, this.direction.z]
        })
      );
    } catch {
      // Ignore storage errors
    }
  }

  resetCalibration() {
    this.origin.set(0, -4.6, -14.5);
    this.direction.set(1, 0, 0);
    this._recomputeAxes();
    this.syncTransforms();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }

  setFromTwoPoints(p1, p2) {
    const mid = p1.clone().add(p2).multiplyScalar(0.5);
    const dir = p2.clone().sub(p1);
    dir.y = 0;
    if (dir.lengthSq() < 0.25) {
      dir.set(1, 0, 0);
    } else {
      dir.normalize();
    }
    this.origin.copy(mid);
    this.direction.copy(dir);
    this._recomputeAxes();
    this.syncTransforms();
    this.saveCalibration();
  }

  nudge(dxForward, dyUp) {
    // Move street closer/further or up/down from player
    const toStreet = new THREE.Vector3(this.origin.x, 0, this.origin.z);
    if (toStreet.lengthSq() < 0.01) toStreet.set(0, 0, -1);
    toStreet.normalize();
    this.origin.addScaledVector(toStreet, dxForward);
    this.origin.y += dyUp;
    this.syncTransforms();
    this.saveCalibration();
  }

  _recomputeAxes() {
    // Right-handed street basis: right = direction x UP (right-hand side of +direction)
    this.right.crossVectors(this.direction, new THREE.Vector3(0, 1, 0)).normalize();
  }

  // Convert street coordinates to world position
  streetToWorld(along, laneSign, yOffset = 0, target = new THREE.Vector3()) {
    return target
      .copy(this.origin)
      .addScaledVector(this.direction, along)
      .addScaledVector(this.right, laneSign * this.laneOffset)
      .setY(this.origin.y + yOffset);
  }

  getHeadingQuaternion(travelDir) {
    // Vehicles face +Z in local space; compute upright Y-axis rotation cleanly for any direction (including -Z)
    const forward = this.direction.clone().multiplyScalar(travelDir);
    const angle = Math.atan2(forward.x, forward.z);
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  }

  setMRMode(isMR) {
    this.isMR = isMR;
    this.vrGroup.visible = !isMR;
    if (isMR) {
      this.pedestrians.setActive(false);
    } else {
      this.balconyMapGroup.visible = this.mapId === 'balcony';
      this.puenteMapGroup.visible = this.mapId === 'puente-illia';
      this.pedestrians.setActive(this.mapId === 'puente-illia');
    }
    this.applyAtmosphere({ isMR, isSharedMap: this.isSharedMap });
  }

  setCalibrating(active, pointA = null) {
    this.calGroup.visible = active;
    this.markerA.visible = Boolean(active && pointA);
    if (pointA) {
      this.markerA.position.copy(pointA);
    }
  }

  syncTransforms() {
    const yaw = Math.atan2(this.direction.z, this.direction.x);
    if (this.mapId === 'balcony') {
      this.streetVisual.position.copy(this.origin);
      this.streetVisual.rotation.y = -yaw;
    }

    this.calLine.position.copy(this.origin);
    this.calLine.rotation.y = -yaw;
  }

  _buildCalibrationGuides() {
    const stripGeo = new THREE.PlaneGeometry(60, 7.6);
    stripGeo.rotateX(-Math.PI / 2);
    const stripMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide
    });
    this.calLine = new THREE.Mesh(stripGeo, stripMat);

    const centerLine = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 0.22).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe066, side: THREE.DoubleSide })
    );
    centerLine.position.y = 0.02;
    this.calLine.add(centerLine);
    this.calGroup.add(this.calLine);

    this.markerA = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x22ff88 })
    );
    this.markerA.visible = false;
    this.calGroup.add(this.markerA);
  }

  _addInstancedStreetlamps(parent, spots) {
    if (!spots.length) return;
    const poleV = new THREE.BoxGeometry(0.16, 5.6, 0.16);
    poleV.translate(0, 2.8, 0);
    const poleArm = new THREE.BoxGeometry(0.14, 0.14, 1.35);
    poleArm.translate(0, 5.55, 0.58);
    const poleGeo = mergeGeometries([poleV, poleArm], false);
    poleV.dispose();
    poleArm.dispose();

    const bulbGeo = new THREE.BoxGeometry(0.4, 0.16, 0.54);
    bulbGeo.translate(0, 5.45, 1.12);

    const poleInst = new THREE.InstancedMesh(poleGeo, this.mats.steel, spots.length);
    const bulbInst = new THREE.InstancedMesh(bulbGeo, this.mats.lampGlow, spots.length);
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const sc = new THREE.Vector3(1, 1, 1);

    spots.forEach((sp, idx) => {
      euler.set(0, sp.yaw, 0);
      quat.setFromEuler(euler);
      pos.set(sp.x, sp.y, sp.z);
      m4.compose(pos, quat, sc);
      poleInst.setMatrixAt(idx, m4);
      bulbInst.setMatrixAt(idx, m4);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    parent.add(poleInst, bulbInst);
  }

  _addInstancedTrees(parent, spots, dark = false) {
    if (!spots.length) return;
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.5, 6);
    trunkGeo.translate(0, 1.25, 0);
    const c1 = new THREE.IcosahedronGeometry(1.55, 1);
    c1.translate(0, 3.4, 0);
    const c2 = new THREE.IcosahedronGeometry(1.15, 1);
    c2.translate(0.9, 3.0, 0.32);
    const c3 = new THREE.IcosahedronGeometry(1.1, 1);
    c3.translate(-0.8, 2.95, -0.28);
    const crownGeo = mergeGeometries([c1, c2, c3], false);
    c1.dispose();
    c2.dispose();
    c3.dispose();

    const trunkInst = new THREE.InstancedMesh(trunkGeo, this.mats.treeBark, spots.length);
    const crownInst = new THREE.InstancedMesh(crownGeo, dark ? this.mats.treeFoliageDark : this.mats.treeFoliage, spots.length);
    crownInst.castShadow = true;

    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const sc = new THREE.Vector3();
    const col = new THREE.Color();

    spots.forEach((sp, idx) => {
      euler.set(0, sp.yaw ?? (idx * 1.37), 0);
      quat.setFromEuler(euler);
      pos.set(sp.x, sp.y, sp.z);
      sc.setScalar(sp.s ?? 1);
      m4.compose(pos, quat, sc);
      trunkInst.setMatrixAt(idx, m4);
      crownInst.setMatrixAt(idx, m4);
      col.setHSL(0.30 + (idx % 4) * 0.02, 0.42, 0.44 + (idx % 3) * 0.06);
      crownInst.setColorAt(idx, col);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    parent.add(trunkInst, crownInst);
  }

  _buildBalconyEnvironment() {
    const m = this.mats;

    // 1. Player balcony (walkable terrace: x in [-3.2, 3.2], z in [-0.82, 0.95])
    const balcony = new THREE.Group();
    const balBatch = createGeometryBatcher();

    balBatch.pushBox(m.balconyFloor, 7.6, 0.2, 2.8, 0, -0.1, 0.1, { tileU: 0.45, tileV: 0.45 });
    // Waist-high front low wall + railing (crouch cover)
    balBatch.pushBox(m.plasterWarm, 7.6, 1.02, 0.16, 0, 0.51, -1.22, { tileU: 0.35, tileV: 0.35 });
    balBatch.pushBox(m.concreteDark, 7.72, 0.09, 0.24, 0, 1.03, -1.22, { tileU: 0.3, tileV: 0.3 });
    balBatch.pushBox(m.steel, 7.74, 0.06, 0.18, 0, 1.11, -1.22);

    // Side walls, side railings, and corner terracotta planters with stylized bushes
    const bushGeo = new THREE.IcosahedronGeometry(0.28, 1);
    for (const s of [-1, 1]) {
      balBatch.pushBox(m.plasterWarm, 0.16, 1.05, 2.8, s * 3.75, 0.52, 0.1, { tileU: 0.35, tileV: 0.35 });
      balBatch.pushBox(m.steel, 0.2, 0.06, 2.85, s * 3.75, 1.07, 0.1);

      balBatch.pushBox(m.terracotta, 0.44, 0.44, 0.44, s * 3.35, 0.22, -0.85, { shade: 0.95 });
      balBatch.pushBox(m.concreteDark, 0.48, 0.06, 0.48, s * 3.35, 0.45, -0.85);
      balBatch.pushGeo(m.foliage, bushGeo, s * 3.35, 0.62, -0.85, { shade: 1.0 });
      balBatch.pushGeo(m.foliageDark, bushGeo, s * 3.22, 0.55, -0.78, { sx: 0.72, sy: 0.72, sz: 0.72 });

      // Warm balcony wall sconces flanking the sliding door
      balBatch.pushBox(m.steel, 0.12, 0.22, 0.1, s * 1.35, 1.85, 1.43);
      balBatch.pushBox(m.lampGlow, 0.09, 0.14, 0.08, s * 1.35, 1.86, 1.39);
    }
    bushGeo.dispose();

    // Back apartment wall & sliding glass door with warm interior glow behind
    balBatch.pushBox(m.plaster, 7.6, 3.0, 0.18, 0, 1.5, 1.55, { tileU: 0.3, tileV: 0.3 });
    balBatch.pushBox(m.steel, 1.94, 2.32, 0.08, 0, 1.16, 1.44);
    balBatch.pushBox(m.doorWarmInterior, 1.72, 2.12, 0.02, 0, 1.15, 1.46);
    balBatch.pushBox(m.doorGlass, 1.76, 2.16, 0.02, 0, 1.15, 1.42);
    balBatch.pushBox(m.steel, 0.06, 2.18, 0.06, 0, 1.15, 1.41);

    balBatch.flush(balcony, { receiveShadow: true });
    this.balconyMapGroup.add(balcony);

    // 2. Virtual street group aligned with calibration
    this.streetVisual = new THREE.Group();
    const streetBatch = createGeometryBatcher();

    // Illustrated asphalt avenue (2 lanes aligned along X via ry=PI/2) + crosswalks + sidewalks + curbs
    streetBatch.pushBox(m.roadAvenue, 9.6, 0.08, 120, 0, -0.04, 0, { ry: Math.PI / 2, tileU: 1 / 9.6, tileV: 0.08 });
    streetBatch.pushBox(m.roadCrosswalk, 9.4, 0.09, 6.2, -20, -0.035, 0, { ry: Math.PI / 2, tileU: 1 / 9.4, tileV: 1 / 6.2 });
    streetBatch.pushBox(m.roadCrosswalk, 9.4, 0.09, 6.2, 20, -0.035, 0, { ry: Math.PI / 2, tileU: 1 / 9.4, tileV: 1 / 6.2 });

    for (const s of [-1, 1]) {
      streetBatch.pushBox(m.sidewalk, 120, 0.22, 4.4, 0, 0.11, s * 7.0, { tileU: 0.35, tileV: 0.35 });
      streetBatch.pushBox(m.concreteDark, 120, 0.26, 0.32, 0, 0.13, s * 4.85, { tileU: 0.25, tileV: 0.25 });
    }

    // Illustrated facade buildings across the street (batched by facade material!)
    for (let i = -4; i <= 4; i++) {
      const w = 9.8;
      const h = 13 + ((Math.abs(i * 7) % 4) * 3.6);
      const d = 8.4;
      const bx = i * 10.6;
      const bz = -13.4;
      const fMat = m.facades[Math.abs(i) % m.facades.length];

      streetBatch.pushBox(fMat, w, h, d, bx, h / 2, bz, { tileU: 0.095, tileV: 0.095, shade: 0.92 + (i % 2) * 0.06 });
      // Rooftop parapet & AC / water tank silhouettes
      streetBatch.pushBox(m.concreteDark, w + 0.35, 0.45, d + 0.35, bx, h + 0.22, bz, { tileU: 0.25, tileV: 0.25 });
      if (Math.abs(i) % 2 === 0) {
        streetBatch.pushBox(m.plaster, 2.2, 1.3, 2.0, bx - 1.8, h + 1.1, bz + 0.5, { tileU: 0.4, tileV: 0.4 });
      } else {
        streetBatch.pushBox(m.terracotta, 1.6, 1.6, 1.6, bx + 1.6, h + 1.2, bz - 0.8, { shade: 0.9 });
      }
    }

    streetBatch.flush(this.streetVisual, { receiveShadow: true });

    // Instanced streetlamps along both sidewalks (2 draw calls)
    const lampSpots = [];
    for (let x = -38; x <= 38; x += 19) {
      lampSpots.push({ x, y: 0.22, z: -5.2, yaw: 0 });
      lampSpots.push({ x: x + 9.5, y: 0.22, z: 5.2, yaw: Math.PI });
    }
    this._addInstancedStreetlamps(this.streetVisual, lampSpots);

    // Instanced urban trees framing the avenue (2 draw calls)
    const treeSpots = [
      { x: -31, y: 0.22, z: -5.6, s: 0.95 },
      { x: -10.5, y: 0.22, z: -5.6, s: 1.05 },
      { x: 10.5, y: 0.22, z: -5.6, s: 0.92 },
      { x: 31, y: 0.22, z: -5.6, s: 1.0 }
    ];
    this._addInstancedTrees(this.streetVisual, treeSpots, false);

    this.balconyMapGroup.add(this.streetVisual);

    // Distant urban skyline silhouette ring (1 draw call)
    const horizonBatch = createGeometryBatcher();
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      const dist = 148 + (i % 3) * 16;
      const h = 24 + ((i * 11) % 32);
      const bw = 14 + ((i * 5) % 12);
      horizonBatch.pushBox(
        m.concreteDark,
        bw,
        h,
        14,
        Math.sin(ang) * dist,
        -4.6 + h * 0.45,
        -Math.cos(ang) * dist,
        { ry: -ang, shade: 0.58 + (i % 3) * 0.08 }
      );
    }
    horizonBatch.flush(this.balconyMapGroup);
  }

  _buildPuenteIlliaEnvironment() {
    const g = this.puenteMapGroup;
    const m = this.mats;
    const roadY = -5.4;

    // === 1. UPPER BRIDGE DECK (X from -18 to +18, width 3.6m in Z) ===
    const deckBatch = createGeometryBatcher();

    // Concrete main structural slab + twin prestressed concrete arch ribs + piers
    deckBatch.pushBox(m.plaster, 36, 0.28, 3.6, 0, -0.22, 0, { tileU: 0.3, tileV: 0.3 });

    // Hardwood timber deck planks merged into 1 draw call
    for (let x = -17.6; x <= 17.6; x += 0.52) {
      const archY = Math.max(0, 0.22 * (1 - (x / 16) * (x / 16))) - 0.22;
      const shade = Math.round(x * 2) % 2 === 0 ? 1.0 : 0.9;
      deckBatch.pushBox(m.woodDeck, 0.46, 0.08, 3.45, x, archY - 0.04, 0, { tileU: 0.45, tileV: 0.45, shade });
    }

    const archSegments = 14;
    for (const sideZ of [-1.55, 1.55]) {
      for (let i = 0; i < archSegments; i++) {
        const t0 = -1 + (2 * i) / archSegments;
        const t1 = -1 + (2 * (i + 1)) / archSegments;
        const x0 = t0 * 11.2;
        const x1 = t1 * 11.2;
        const y0 = -0.35 - 1.55 * (t0 * t0);
        const y1 = -0.35 - 1.55 * (t1 * t1);
        const dx = x1 - x0;
        const dy = y1 - y0;
        const len = Math.hypot(dx, dy) + 0.08;
        const thickness = 0.28 + 0.32 * Math.abs((t0 + t1) * 0.5);

        deckBatch.pushBox(
          m.plaster,
          len,
          thickness,
          0.36,
          (x0 + x1) * 0.5,
          (y0 + y1) * 0.5 - thickness * 0.4,
          sideZ,
          { rz: Math.atan2(dy, dx), tileU: 0.3, tileV: 0.3 }
        );
      }
    }

    // Concrete abutments / piers on both sides of Av. Peralta Ramos
    for (const sideX of [-11.8, 11.8]) {
      deckBatch.pushBox(m.concreteDark, 3.2, 5.4, 4.4, sideX, roadY + 2.6, 0, { tileU: 0.28, tileV: 0.28 });
    }

    // Railings on BOTH sides (North z = -1.72 & South z = +1.72) + padlocks list
    const padlockPositions = [];
    for (const sideZ of [-1.72, 1.72]) {
      deckBatch.pushBox(m.plaster, 36, 0.24, 0.16, 0, 0.08, sideZ, { tileU: 0.3, tileV: 0.3 });
      deckBatch.pushBox(m.woodLight, 36.2, 0.08, 0.14, 0, 1.06, sideZ, { tileU: 0.45, tileV: 0.45 });

      for (const h of [0.34, 0.52, 0.70, 0.88]) {
        deckBatch.pushBox(m.steelCable, 36, 0.022, 0.022, 0, h, sideZ);
      }

      for (let x = -17; x <= 17; x += 2.0) {
        deckBatch.pushBox(m.steel, 0.06, 1.08, 0.08, x, 0.54, sideZ);
        if (Math.abs(x) < 10 && ((Math.abs(x * 3) + (sideZ > 0 ? 1 : 0)) % 3 === 0)) {
          for (let k = 0; k < 2; k++) {
            padlockPositions.push({ x: x + 0.45 + k * 0.18, y: 0.70 - k * 0.18, z: sideZ });
          }
        }
      }
    }

    // East Balcón-Mirador platform (+X overlooking the Atlantic Ocean) in piedra Mar del Plata
    deckBatch.pushBox(m.mdpStone, 6.5, 0.4, 6.2, 18.5, -0.35, 0, { tileU: 0.35, tileV: 0.35 });
    deckBatch.pushBox(m.woodLight, 0.14, 0.08, 6.2, 21.65, 0.9, 0, { tileU: 0.45, tileV: 0.45 });
    for (let z = -2.8; z <= 2.8; z += 1.4) {
      deckBatch.pushBox(m.steel, 0.08, 1.05, 0.08, 21.65, 0.38, z);
    }

    // Wooden coastal bench on the mirador
    deckBatch.pushBox(m.woodLight, 0.55, 0.08, 2.2, 17.4, 0.34, 2.2, { tileU: 0.5, tileV: 0.5 });
    deckBatch.pushBox(m.steel, 0.45, 0.44, 1.9, 17.4, 0.1, 2.2);

    // West Paseo Alfonsina Storni landing (-X)
    deckBatch.pushBox(m.mdpStone, 10, 0.5, 10, -20.5, -0.42, 0, { tileU: 0.32, tileV: 0.32 });

    deckBatch.flush(g, { receiveShadow: true });

    // Instanced "Puente de los Enamorados" padlocks (1 draw call)
    if (padlockPositions.length) {
      const padlockColors = [0xef4444, 0xf59e0b, 0x3b82f6, 0xec4899, 0x22c55e, 0xeab308];
      const lockGeo = new THREE.BoxGeometry(0.055, 0.07, 0.03);
      const lockMat = makeToonMat({ gradientMap: this.gradientMap, color: 0xffffff });
      const lockInst = new THREE.InstancedMesh(lockGeo, lockMat, padlockPositions.length);
      const m4 = new THREE.Matrix4();
      const col = new THREE.Color();
      padlockPositions.forEach((p, idx) => {
        m4.makeTranslation(p.x, p.y, p.z);
        lockInst.setMatrixAt(idx, m4);
        col.setHex(padlockColors[idx % padlockColors.length]);
        lockInst.setColorAt(idx, col);
      });
      lockInst.instanceMatrix.needsUpdate = true;
      if (lockInst.instanceColor) lockInst.instanceColor.needsUpdate = true;
      g.add(lockInst);
    }

    // === 2. AVENIDA PATRICIO PERALTA RAMOS + COAST + BARRANCA + COASTAL BUILDINGS ===
    const aveGroup = new THREE.Group();
    aveGroup.position.set(0, roadY, 0);
    const aveBatch = createGeometryBatcher();

    // 4-lane coastal asphalt + central boulevard median + coastal sidewalks
    aveBatch.pushBox(m.roadAvenue, 13.8, 0.1, 160, 0, -0.05, 0, { tileU: 0.072, tileV: 0.0625 });
    aveBatch.pushBox(m.concreteDark, 0.9, 0.22, 160, 0, 0.11, 0, { tileU: 0.3, tileV: 0.3 });
    for (const s of [-1, 1]) {
      aveBatch.pushBox(m.sidewalk, 4.4, 0.22, 160, s * 9.1, 0.11, 0, { tileU: 0.35, tileV: 0.35 });
    }

    // East side (+X): Piedra Mar del Plata murallón + Punta Iglesia sand
    aveBatch.pushBox(m.mdpStone, 5.5, 3.2, 160, 14.0, -1.2, 0, { tileU: 0.28, tileV: 0.28 });
    aveBatch.pushBox(m.sand, 15, 0.2, 175, 22.8, -2.6, 0, { tileU: 0.08, tileV: 0.06 });

    // West side (-X): Grassy barranca + Piedra Mar del Plata retaining wall
    aveBatch.pushBox(m.grass, 16, 6.2, 160, -19.5, 2.2, 0, { tileU: 0.08, tileV: 0.05 });
    aveBatch.pushBox(m.mdpStone, 1.2, 4.8, 160, -11.6, 2.2, 0, { tileU: 0.28, tileV: 0.28 });

    // Tall Mar del Plata coastal apartment buildings behind the barranca (batched by facade style)
    for (let i = -5; i <= 5; i++) {
      const w = 10.6;
      const h = 16 + ((Math.abs(i * 5 + 3) % 5) * 4.2);
      const bz = i * 12.2;
      const fMat = m.facades[Math.abs(i + 1) % m.facades.length];

      aveBatch.pushBox(fMat, 9.5, h, w, -28.5, 4.8 + h / 2, bz, { tileU: 0.09, tileV: 0.09, shade: 0.95 });
      aveBatch.pushBox(m.concreteDark, 9.8, 0.45, w + 0.3, -28.5, 4.8 + h + 0.22, bz, { tileU: 0.25, tileV: 0.25 });
      if (i % 2 === 0) {
        aveBatch.pushBox(m.terracotta, 2.4, 1.5, 2.4, -29.0, 4.8 + h + 1.1, bz);
      }
    }

    // Distant Cabo Corrientes headland & coastal mountains on horizon
    const headlandGeo = new THREE.ConeGeometry(42, 48, 6);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const dist = 175 + (i % 3) * 20;
      const px = Math.sin(ang) * dist;
      const pz = -Math.cos(ang) * dist;
      if (px > 35 && Math.abs(pz) < 95) continue; // Keep open Atlantic ocean horizon to the east
      aveBatch.pushGeo(m.rock, headlandGeo, px, 14, pz, {
        ry: i * 0.7,
        sx: 0.8 + (i % 3) * 0.25,
        sy: 0.75 + (i % 4) * 0.2,
        sz: 0.8 + (i % 2) * 0.3,
        shade: 0.68 + (i % 3) * 0.08
      });
    }
    headlandGeo.dispose();

    aveBatch.flush(aveGroup, { receiveShadow: true });

    // Atlantic Ocean plane + animated white foam wave ribbons
    const ocean = new THREE.Mesh(new THREE.PlaneGeometry(140, 240).rotateX(-Math.PI / 2), m.oceanWater);
    ocean.position.set(94, -2.75, 0);
    aveGroup.add(ocean);

    this.oceanWaves = [];
    for (let i = 0; i < 6; i++) {
      const baseX = 27.5 + i * 4.5;
      const waveMat = new THREE.MeshBasicMaterial({
        color: 0xc2e6ff,
        transparent: true,
        opacity: 0.28
      });
      const wave = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 180).rotateX(-Math.PI / 2), waveMat);
      wave.position.set(baseX, -2.7 + i * 0.005, 0);
      aveGroup.add(wave);
      this.oceanWaves.push({ mesh: wave, baseX, speed: 0.8 + i * 0.18, phase: i * 1.1 });
    }

    // Instanced escollera boulders along Punta Iglesia beach (1 draw call)
    const rockSpots = [];
    for (let z = -66; z <= 66; z += 7.5) {
      rockSpots.push({
        x: 20.5 + ((Math.abs(z * 13) % 7) * 0.9),
        y: -2.2,
        z,
        s: 1.2 + ((Math.abs(z * 5) % 4) * 0.45)
      });
    }
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockInst = new THREE.InstancedMesh(rockGeo, m.rockInst, rockSpots.length);
    const rm4 = new THREE.Matrix4();
    const rpos = new THREE.Vector3();
    const rquat = new THREE.Quaternion();
    const reuler = new THREE.Euler();
    const rsc = new THREE.Vector3();
    rockSpots.forEach((sp, idx) => {
      reuler.set(idx * 0.3, idx * 0.9, 0);
      rquat.setFromEuler(reuler);
      rpos.set(sp.x, sp.y, sp.z);
      rsc.set(sp.s * 1.3, sp.s * 0.65, sp.s * 1.1);
      rm4.compose(rpos, rquat, rsc);
      rockInst.setMatrixAt(idx, rm4);
    });
    rockInst.instanceMatrix.needsUpdate = true;
    aveGroup.add(rockInst);

    // Instanced coastal boulevard streetlamps (2 draw calls)
    const aveLamps = [];
    for (let z = -64; z <= 64; z += 16) {
      if (Math.abs(z) < 5) continue;
      aveLamps.push({ x: -7.6, y: 0.22, z, yaw: Math.PI / 2 });
      aveLamps.push({ x: 7.6, y: 0.22, z, yaw: -Math.PI / 2 });
    }
    this._addInstancedStreetlamps(aveGroup, aveLamps);

    // Instanced coastal trees along Paseo Alfonsina Storni (2 draw calls)
    const aveTrees = [];
    for (let z = -56; z <= 56; z += 14) {
      if (Math.abs(z) < 8) continue;
      aveTrees.push({ x: -14.2, y: 5.2, z, s: 1.0 + (Math.abs(z) % 3) * 0.12 });
    }
    this._addInstancedTrees(aveGroup, aveTrees, true);

    g.add(aveGroup);
  }

  isPointHiddenFromPolice(policeWorldPos, headPos) {
    if (!policeWorldPos || !headPos || this.isMR || this.isSharedMap) return false;
    const eyeY = policeWorldPos.y + 1.45;
    const headTopY = headPos.y + 0.12;
    const walls = this.getMapConfig().walls;
    if (!walls) return false;

    if (this.mapId === 'balcony') {
      const zWall = walls.frontWallZ;
      const dz = headPos.z - policeWorldPos.z;
      if (policeWorldPos.z < zWall && headPos.z > zWall && Math.abs(dz) > 1e-4) {
        const t = (zWall - policeWorldPos.z) / dz;
        if (t > 0 && t < 1) {
          const yAt = eyeY + t * (headTopY - eyeY);
          const xAt = policeWorldPos.x + t * (headPos.x - policeWorldPos.x);
          if (Math.abs(xAt) <= walls.halfWidth && yAt <= walls.frontWallTopY) {
            return true;
          }
        }
      }
      const dx = headPos.x - policeWorldPos.x;
      if (Math.abs(dx) > 1e-4) {
        for (const sideX of [-3.75, 3.75]) {
          if ((policeWorldPos.x - sideX) * (headPos.x - sideX) < 0) {
            const t = (sideX - policeWorldPos.x) / dx;
            if (t > 0 && t < 1) {
              const yAt = eyeY + t * (headTopY - eyeY);
              const zAt = policeWorldPos.z + t * (headPos.z - policeWorldPos.z);
              if (zAt >= -1.3 && zAt <= 1.5 && yAt <= walls.sideWallTopY) {
                return true;
              }
            }
          }
        }
      }
      return false;
    }

    if (this.mapId === 'puente-illia') {
      const edgeZ = policeWorldPos.z < 0 ? -walls.deckEdgeZ : walls.deckEdgeZ;
      const dz = headPos.z - policeWorldPos.z;
      if ((policeWorldPos.z - edgeZ) * (headPos.z - edgeZ) < 0 && Math.abs(dz) > 1e-4) {
        const t = (edgeZ - policeWorldPos.z) / dz;
        if (t > 0 && t < 1) {
          const yAt = eyeY + t * (headTopY - eyeY);
          const xAt = policeWorldPos.x + t * (headPos.x - policeWorldPos.x);
          if (Math.abs(xAt) <= walls.halfWidth && yAt <= walls.deckCurbTopY) {
            return true;
          }
        }
      }
    }

    return false;
  }

  resolveHeadWallCollision(headWorldPos, playerRig, { margin = 0.24, hardMargin = 0.14 } = {}) {
    if (!headWorldPos || !playerRig || this.isMR || this.isSharedMap) {
      return { clamped: false, penetration: 0, wallClip01: 0, dx: 0, dz: 0 };
    }
    const walls = this.getMapConfig().walls;
    if (!walls) {
      return { clamped: false, penetration: 0, wallClip01: 0, dx: 0, dz: 0 };
    }

    const hMinX = walls.minX + hardMargin;
    const hMaxX = walls.maxX - hardMargin;
    const hMinZ = walls.minZ + hardMargin;
    const hMaxZ = walls.maxZ - hardMargin;

    const sMinX = walls.minX + margin;
    const sMaxX = walls.maxX - margin;
    const sMinZ = walls.minZ + margin;
    const sMaxZ = walls.maxZ - margin;

    const penSoft = Math.max(
      0,
      sMinX - headWorldPos.x,
      headWorldPos.x - sMaxX,
      sMinZ - headWorldPos.z,
      headWorldPos.z - sMaxZ
    );

    let dx = 0;
    if (headWorldPos.x < hMinX) dx = hMinX - headWorldPos.x;
    else if (headWorldPos.x > hMaxX) dx = hMaxX - headWorldPos.x;

    let dz = 0;
    if (headWorldPos.z < hMinZ) dz = hMinZ - headWorldPos.z;
    else if (headWorldPos.z > hMaxZ) dz = hMaxZ - headWorldPos.z;

    if (dx !== 0 || dz !== 0) {
      playerRig.position.x += dx;
      playerRig.position.z += dz;
      headWorldPos.x += dx;
      headWorldPos.z += dz;
    }

    const wallClip01 = THREE.MathUtils.clamp(
      (penSoft - 0.02) / Math.max(0.04, margin - hardMargin + 0.06),
      0,
      1
    );

    return { clamped: dx !== 0 || dz !== 0, penetration: penSoft, wallClip01, dx, dz };
  }
}
