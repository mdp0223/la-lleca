import * as THREE from 'three';

const STORAGE_KEY = 'la-lleca-street-cal-v1';

export class StreetSystem {
  constructor(scene) {
    this.scene = scene;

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
    this._buildVREnvironment();

    // Subtle calibration guide (shown only while calibrating in MR)
    this.calGroup = new THREE.Group();
    this.calGroup.visible = false;
    this.scene.add(this.calGroup);
    this._buildCalibrationGuides();

    this.syncTransforms();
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
    // Vehicles face +Z in local space
    const forward = this.direction.clone().multiplyScalar(travelDir);
    const q = new THREE.Quaternion();
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), forward);
    return q;
  }

  setMRMode(isMR) {
    this.vrGroup.visible = !isMR;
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
    this.streetVisual.position.copy(this.origin);
    this.streetVisual.rotation.y = -yaw;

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

  _buildVREnvironment() {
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

    this.vrGroup.add(balcony);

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

    this.vrGroup.add(this.streetVisual);
  }
}
