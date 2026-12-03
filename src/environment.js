import * as THREE from 'three';
import { PedestrianSystem } from './pedestrians.js';

const STORAGE_KEY = 'la-lleca-street-cal-v1';

export const MAPS = {
  balcony: {
    id: 'balcony',
    label: 'Balcón Urbano',
    shortDesc: 'Tu balcón clásico frente a una avenida nocturna.',
    bounds: { minX: -3.2, maxX: 3.2, minZ: -0.82, maxZ: 0.95 },
    canLook360: false,
    skyColor: 0x0f172a
  },
  'puente-illia': {
    id: 'puente-illia',
    label: 'Puente Dr. Arturo Illia (MdP)',
    shortDesc: 'Parte superior del puente peatonal sobre Av. Peralta Ramos. Mirá para ambos lados mientras cruza gente.',
    bounds: { minX: -9.5, maxX: 9.5, minZ: -1.18, maxZ: 1.18 },
    canLook360: true,
    skyColor: 0x16243d
  }
};

export class StreetSystem {
  constructor(scene) {
    this.scene = scene;
    this.mapId = 'balcony';
    this.isMR = false;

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
  }

  getMapConfig() {
    return MAPS[this.mapId] || MAPS.balcony;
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
  }

  update(dt, playerPos) {
    if (this.mapId === 'puente-illia' && !this.isMR) {
      this.pedestrians.update(dt, playerPos);

      // Gentle Atlantic ocean wave shimmer
      const t = performance.now() * 0.001;
      for (const w of this.oceanWaves) {
        w.mesh.position.x = w.baseX + Math.sin(t * w.speed + w.phase) * 0.9;
        w.mesh.material.opacity = 0.22 + 0.16 * (0.5 + 0.5 * Math.sin(t * w.speed * 1.3 + w.phase));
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
    this.right.crossVectors(new THREE.Vector3(0, 1, 0), this.direction).normalize();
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

  _buildBalconyEnvironment() {
    // Player balcony (walkable wide terrace: x in [-3.2, 3.2], z in [-0.82, 0.95])
    const balcony = new THREE.Group();
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x3a3d46, roughness: 0.9 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.2, 2.8), floorMat);
    floor.position.set(0, -0.1, 0.1);
    balcony.add(floor);

    // Subtle balcony tile dividers so walking feels super grounded
    const tileLineMat = new THREE.MeshBasicMaterial({ color: 0x262932 });
    for (let x = -3.0; x <= 3.0; x += 1.0) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 2.7).rotateX(-Math.PI / 2), tileLineMat);
      strip.position.set(x, 0.005, 0.1);
      balcony.add(strip);
    }

    // Waist-high front low wall + railing (visually shows where to crouch behind!)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x4b4f5c, roughness: 0.8 });
    const lowWall = new THREE.Mesh(new THREE.BoxGeometry(7.6, 1.02, 0.16), wallMat);
    lowWall.position.set(0, 0.51, -1.22);
    balcony.add(lowWall);

    const railMat = new THREE.MeshStandardMaterial({ color: 0x1e222b, metalness: 0.6, roughness: 0.35 });
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(7.7, 0.07, 0.22), railMat);
    topRail.position.set(0, 1.06, -1.22);
    balcony.add(topRail);

    // Side walls & side railings
    for (const s of [-1, 1]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.05, 2.8), wallMat);
      sideWall.position.set(s * 3.75, 0.52, 0.1);
      balcony.add(sideWall);

      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 2.85), railMat);
      sideRail.position.set(s * 3.75, 1.06, 0.1);
      balcony.add(sideRail);

      // Corner planter pots for spatial reference while walking left/right
      const pot = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.45, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x8a4b38, roughness: 0.85 })
      );
      pot.position.set(s * 3.35, 0.225, -0.85);
      balcony.add(pot);

      const bush = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x2f7d4a, roughness: 0.85 })
      );
      bush.position.set(s * 3.35, 0.58, -0.85);
      balcony.add(bush);
    }

    // Back apartment wall & glass balcony door behind the player
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(7.6, 3.0, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x333845, roughness: 0.9 })
    );
    backWall.position.set(0, 1.5, 1.55);
    balcony.add(backWall);

    const doorGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x1e2a3a, roughness: 0.2, metalness: 0.5 })
    );
    doorGlass.position.set(0, 1.15, 1.45);
    doorGlass.rotation.y = Math.PI;
    balcony.add(doorGlass);

    this.balconyMapGroup.add(balcony);

    // Virtual street group aligned with calibration
    this.streetVisual = new THREE.Group();

    const asphalt = new THREE.Mesh(
      new THREE.PlaneGeometry(110, 9.5).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x22252d, roughness: 0.92 })
    );
    this.streetVisual.add(asphalt);

    // Sidewalks
    const swMat = new THREE.MeshStandardMaterial({ color: 0x4c515e, roughness: 0.88 });
    for (const s of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(110, 0.18, 3.8), swMat);
      sw.position.set(0, 0.09, s * 6.6);
      this.streetVisual.add(sw);
    }

    // Dashed yellow center line
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xf4c430 });
    for (let x = -48; x <= 48; x += 5) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.18).rotateX(-Math.PI / 2), dashMat);
      dash.position.set(x, 0.02, 0);
      this.streetVisual.add(dash);
    }

    // Buildings across the street
    const bColors = [0x2b3242, 0x353142, 0x2a3a40, 0x3b3438, 0x262c3a];
    const winLitMat = new THREE.MeshBasicMaterial({ color: 0xffdf8e });
    const winDarkMat = new THREE.MeshStandardMaterial({ color: 0x161a24, roughness: 0.5 });

    for (let i = -4; i <= 4; i++) {
      const w = 9.5;
      const h = 12 + ((Math.abs(i * 7) % 4) * 3.5);
      const bMat = new THREE.MeshStandardMaterial({
        color: bColors[Math.abs(i) % bColors.length],
        roughness: 0.85
      });
      const bldg = new THREE.Mesh(new THREE.BoxGeometry(w, h, 8), bMat);
      bldg.position.set(i * 10.6, h / 2, -13.2);
      this.streetVisual.add(bldg);

      // Stylized apartment windows
      for (let row = 1; row < Math.floor(h / 3); row++) {
        for (let col = -1; col <= 1; col++) {
          const lit = ((i * 13 + row * 7 + col * 3) & 3) === 0;
          const win = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.3), lit ? winLitMat : winDarkMat);
          win.position.set(i * 10.6 + col * 2.6, row * 2.8 + 0.8, -9.18);
          this.streetVisual.add(win);
        }
      }
    }

    // Streetlamps
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1c2028, metalness: 0.5 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe8a3 });
    for (let x = -36; x <= 36; x += 18) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.8, 8), poleMat);
      pole.position.set(x, 2.9, -5.2);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), bulbMat);
      bulb.position.set(x, 5.85, -4.6);
      this.streetVisual.add(pole, bulb);
    }

    this.balconyMapGroup.add(this.streetVisual);
  }

  _buildPuenteIlliaEnvironment() {
    const g = this.puenteMapGroup;
    const roadY = -5.4;

    // Materials inspired by Puente Peatonal Dr. Arturo Illia (Punta Iglesia, Mar del Plata)
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8b93a0, roughness: 0.88 });
    const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.92 });
    const mdpStoneMat = new THREE.MeshStandardMaterial({ color: 0x9c8e79, roughness: 0.92 });
    const woodMatA = new THREE.MeshStandardMaterial({ color: 0x7a563b, roughness: 0.86 });
    const woodMatB = new THREE.MeshStandardMaterial({ color: 0x694830, roughness: 0.88 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 });
    const cableMat = new THREE.MeshStandardMaterial({ color: 0xb8c4d4, metalness: 0.8, roughness: 0.25 });
    const handrailWoodMat = new THREE.MeshStandardMaterial({ color: 0x8c6244, roughness: 0.72 });

    // === 1. UPPER BRIDGE DECK (X from -18 to +18, width 3.6m in Z) ===
    const deckGroup = new THREE.Group();

    // Concrete main structural slab + twin prestressed concrete arch beams underneath
    const slab = new THREE.Mesh(new THREE.BoxGeometry(36, 0.28, 3.6), concreteMat);
    slab.position.set(0, -0.22, 0);
    deckGroup.add(slab);

    // Hardwood timber deck planks (tarimas de madera dura)
    for (let x = -17.6; x <= 17.6; x += 0.52) {
      const archY = Math.max(0, 0.22 * (1 - (x / 16) * (x / 16))) - 0.22;
      const plank = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.08, 3.45),
        Math.round(x * 2) % 2 === 0 ? woodMatA : woodMatB
      );
      plank.position.set(x, archY - 0.04, 0);
      deckGroup.add(plank);
    }

    // Twin prestressed concrete arch ribs & side fascias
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

        const seg = new THREE.Mesh(new THREE.BoxGeometry(len, thickness, 0.36), concreteMat);
        seg.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 - thickness * 0.4, sideZ);
        seg.rotation.z = Math.atan2(dy, dx);
        deckGroup.add(seg);
      }
    }

    // Concrete abutments / piers on both sides of Av. Peralta Ramos
    for (const sideX of [-11.8, 11.8]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 5.4, 4.4), darkConcreteMat);
      pier.position.set(sideX, roadY + 2.6, 0);
      deckGroup.add(pier);
    }

    // Railings on BOTH sides (North z = -1.72 & South z = +1.72)
    // Open steel-cable design so player sees cars clearly on BOTH sides, plus low concrete curb
    const padlockColors = [0xef4444, 0xf59e0b, 0x3b82f6, 0xec4899, 0x22c55e, 0xeab308];
    for (const sideZ of [-1.72, 1.72]) {
      // Low concrete curb
      const curb = new THREE.Mesh(new THREE.BoxGeometry(36, 0.24, 0.16), concreteMat);
      curb.position.set(0, 0.08, sideZ);
      deckGroup.add(curb);

      // Top handrail (wood & steel)
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(36.2, 0.08, 0.14), handrailWoodMat);
      topRail.position.set(0, 1.06, sideZ);
      deckGroup.add(topRail);

      // 4 horizontal steel tension cables (tensores de acero)
      for (const h of [0.34, 0.52, 0.70, 0.88]) {
        const cable = new THREE.Mesh(new THREE.BoxGeometry(36, 0.022, 0.022), cableMat);
        cable.position.set(0, h, sideZ);
        deckGroup.add(cable);
      }

      // Vertical galvanized steel posts
      for (let x = -17; x <= 17; x += 2.0) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.08, 0.08), steelMat);
        post.position.set(x, 0.54, sideZ);
        deckGroup.add(post);

        // Occasional "Puente de los Enamorados" colorful padlocks on the cables!
        if (Math.abs(x) < 10 && ((Math.abs(x * 3) + (sideZ > 0 ? 1 : 0)) % 3 === 0)) {
          for (let k = 0; k < 2; k++) {
            const lock = new THREE.Mesh(
              new THREE.BoxGeometry(0.055, 0.07, 0.03),
              new THREE.MeshStandardMaterial({
                color: padlockColors[Math.abs(Math.round(x * 7 + k * 5)) % padlockColors.length],
                metalness: 0.6,
                roughness: 0.35
              })
            );
            lock.position.set(x + 0.45 + k * 0.18, 0.70 - k * 0.18, sideZ);
            deckGroup.add(lock);
          }
        }
      }
    }

    // East Balcón-Mirador platform (+X overlooking the Atlantic Ocean)
    const mirador = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.4, 6.2), mdpStoneMat);
    mirador.position.set(18.5, -0.35, 0);
    deckGroup.add(mirador);

    // Mirador front railing facing the sea
    const seaRailTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 6.2), handrailWoodMat);
    seaRailTop.position.set(21.65, 0.9, 0);
    deckGroup.add(seaRailTop);
    for (let z = -2.8; z <= 2.8; z += 1.4) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.08), steelMat);
      post.position.set(21.65, 0.38, z);
      deckGroup.add(post);
    }

    // Wooden coastal bench on the mirador
    const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 2.2), handrailWoodMat);
    benchSeat.position.set(17.4, 0.34, 2.2);
    const benchLegs = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.44, 1.9), steelMat);
    benchLegs.position.set(17.4, 0.1, 2.2);
    deckGroup.add(benchSeat, benchLegs);

    // West Paseo Alfonsina Storni / Plaza de las Américas landing (-X)
    const westPlaza = new THREE.Mesh(new THREE.BoxGeometry(10, 0.5, 10), mdpStoneMat);
    westPlaza.position.set(-20.5, -0.42, 0);
    deckGroup.add(westPlaza);

    g.add(deckGroup);

    // === 2. AVENIDA PATRICIO PERALTA RAMOS (Running North-South along Z below the bridge) ===
    const aveGroup = new THREE.Group();
    aveGroup.position.set(0, roadY, 0);

    // Wide 4-lane coastal asphalt
    const asphalt = new THREE.Mesh(
      new THREE.PlaneGeometry(13.8, 160).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x20242d, roughness: 0.92 })
    );
    aveGroup.add(asphalt);

    // Central boulevard median curb
    const median = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.22, 160),
      new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.88 })
    );
    median.position.y = 0.11;
    aveGroup.add(median);

    // Yellow curb borders & dashed white lane lines
    const whiteDashMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xf4c430 });
    for (const s of [-1, 1]) {
      const curbLine = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 156).rotateX(-Math.PI / 2), yellowLineMat);
      curbLine.position.set(s * 0.62, 0.02, 0);
      aveGroup.add(curbLine);

      for (let z = -72; z <= 72; z += 6) {
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 2.6).rotateX(-Math.PI / 2), whiteDashMat);
        dash.position.set(s * 3.5, 0.02, z);
        aveGroup.add(dash);
      }
    }

    // Coastal sidewalks (veredas)
    const swMat = new THREE.MeshStandardMaterial({ color: 0x7e7a72, roughness: 0.9 });
    for (const s of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.22, 160), swMat);
      sw.position.set(s * 9.1, 0.11, 0);
      aveGroup.add(sw);
    }

    // Coastal boulevard streetlamps along both sides of the avenue
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.55, roughness: 0.4 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffdf99 });
    for (let z = -64; z <= 64; z += 16) {
      if (Math.abs(z) < 5) continue; // Keep clear of bridge span
      for (const s of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6.8, 8), poleMat);
        pole.position.set(s * 7.6, 3.4, z);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.08), poleMat);
        arm.position.set(s * 7.0, 6.75, z);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), bulbMat);
        bulb.position.set(s * 6.35, 6.62, z);
        aveGroup.add(pole, arm, bulb);
      }
    }

    // === 3. EAST SIDE (+X): MURALLÓN DE PIEDRA, PLAYA & ATLANTIC OCEAN ===
    // Mar del Plata coastal stone wall (murallón)
    const murallon = new THREE.Mesh(new THREE.BoxGeometry(5.5, 3.2, 160), mdpStoneMat);
    murallon.position.set(14.0, -1.2, 0);
    aveGroup.add(murallon);

    // Sand / rocky Punta Iglesia shoreline
    const sand = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 170).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x7a6c57, roughness: 0.96 })
    );
    sand.position.set(22.5, -2.5, 0);
    aveGroup.add(sand);

    // Coastal boulders / escollera rocks
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x4b4640, roughness: 0.95 });
    for (let z = -66; z <= 66; z += 7.5) {
      const rx = 20.5 + ((Math.abs(z * 13) % 7) * 0.9);
      const rSize = 1.2 + ((Math.abs(z * 5) % 4) * 0.45);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rSize, 0), rockMat);
      rock.scale.set(1.3, 0.65, 1.1);
      rock.position.set(rx, -2.2, z);
      aveGroup.add(rock);
    }

    // Atlantic Ocean plane
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 220).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x0b2a47,
        roughness: 0.28,
        metalness: 0.35
      })
    );
    ocean.position.set(84, -2.75, 0);
    aveGroup.add(ocean);

    // Animated white foam / wave lines near the shore
    this.oceanWaves = [];
    for (let i = 0; i < 6; i++) {
      const baseX = 27.5 + i * 4.5;
      const waveMat = new THREE.MeshBasicMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.28
      });
      const wave = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 180).rotateX(-Math.PI / 2), waveMat);
      wave.position.set(baseX, -2.7 + i * 0.005, 0);
      aveGroup.add(wave);
      this.oceanWaves.push({ mesh: wave, baseX, speed: 0.8 + i * 0.18, phase: i * 1.1 });
    }

    // === 4. WEST SIDE (-X): BARRANCA DE PUNTA IGLESIA & EDIFICIOS DE MAR DEL PLATA ===
    // Grassy cliff / barranca rising from the avenue up to the city
    const barranca = new THREE.Mesh(
      new THREE.BoxGeometry(16, 6.2, 160),
      new THREE.MeshStandardMaterial({ color: 0x264431, roughness: 0.95 })
    );
    barranca.position.set(-19.5, 2.2, 0);
    aveGroup.add(barranca);

    // Mar del Plata stone retaining wall along the barranca
    const cliffWall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4.8, 160), mdpStoneMat);
    cliffWall.position.set(-11.6, 2.2, 0);
    aveGroup.add(cliffWall);

    // Coastal trees along Paseo Alfonsina Storni
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x1f5c3a, roughness: 0.85 });
    for (let z = -56; z <= 56; z += 14) {
      if (Math.abs(z) < 8) continue;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 2.6, 7), trunkMat);
      trunk.position.set(-14.2, 6.4, z);
      const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(1.7, 0), leafMat);
      canopy.position.set(-14.2, 8.2, z);
      aveGroup.add(trunk, canopy);
    }

    // Tall Mar del Plata coastal apartment buildings behind the barranca
    const bColors = [0x333c4d, 0x423b45, 0x38424a, 0x47413c, 0x2c3545];
    const winLitMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
    const winDarkMat = new THREE.MeshStandardMaterial({ color: 0x141923, roughness: 0.5 });

    for (let i = -5; i <= 5; i++) {
      const w = 10.5;
      const h = 16 + ((Math.abs(i * 5 + 3) % 5) * 4.2);
      const bMat = new THREE.MeshStandardMaterial({
        color: bColors[Math.abs(i) % bColors.length],
        roughness: 0.84
      });
      const bldg = new THREE.Mesh(new THREE.BoxGeometry(9.5, h, w), bMat);
      bldg.position.set(-28.5, 4.8 + h / 2, i * 12.2);
      aveGroup.add(bldg);

      // Lit apartment windows facing the sea (+X face)
      for (let row = 1; row < Math.floor(h / 3.1); row++) {
        for (let col = -1; col <= 1; col++) {
          const lit = ((i * 11 + row * 7 + col * 5) & 3) !== 0;
          const win = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.3), lit ? winLitMat : winDarkMat);
          win.rotation.y = Math.PI / 2;
          win.position.set(-23.72, 5.2 + row * 2.9, i * 12.2 + col * 2.8);
          aveGroup.add(win);
        }
      }
    }

    // Warm sunset/twilight horizon glow strip far to the east over the ocean
    const horizonGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 26),
      new THREE.MeshBasicMaterial({
        color: 0x3b4f78,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide
      })
    );
    horizonGlow.rotation.y = -Math.PI / 2;
    horizonGlow.position.set(130, 8, 0);
    aveGroup.add(horizonGlow);

    g.add(aveGroup);
  }
}
