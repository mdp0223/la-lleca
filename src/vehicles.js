import * as THREE from 'three';

const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12);
wheelGeo.rotateZ(Math.PI / 2);

const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.85 });
const hubMat = new THREE.MeshStandardMaterial({ color: 0xb8c0cc, roughness: 0.35, metalness: 0.6 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x1d2c42, roughness: 0.15, metalness: 0.65 });
const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff4c2 });
const taillightMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b });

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
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.3, 8).rotateZ(Math.PI / 2), hubMat);
    w.add(hub);
    group.add(w);
    wheels.push(w);
  }
  return wheels;
}

function addLights(group, halfWidth, y, zFront, zRear) {
  const lampGeo = new THREE.BoxGeometry(0.32, 0.16, 0.08);
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(lampGeo, headlightMat);
    hl.position.set(s * (halfWidth - 0.28), y, zFront);
    group.add(hl);

    const tl = new THREE.Mesh(lampGeo, taillightMat);
    tl.position.set(s * (halfWidth - 0.28), y, zRear);
    group.add(tl);
  }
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

export function createVehicleMesh(typeKey) {
  const spec = VEHICLE_CATALOG[typeKey] || VEHICLE_CATALOG.redSedan;
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: spec.color,
    roughness: spec.isBonus ? 0.22 : 0.4,
    metalness: spec.isBonus ? 0.72 : 0.25,
    emissive: spec.isRed ? new THREE.Color(spec.isBonus ? 0x3b2600 : 0x2a0404) : new THREE.Color(0x000000)
  });

  let hitBoxSize = [2.1, 1.55, 4.4];
  let wheels = [];
  let policeExtras = null;

  if (spec.kind === 'sport') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.58, 4.3), bodyMat);
    base.position.y = 0.62;
    group.add(base);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.48, 1.9), glassMat);
    cabin.position.set(0, 1.12, -0.15);
    group.add(cabin);

    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.1, 0.35), bodyMat);
    spoiler.position.set(0, 1.06, -1.95);
    group.add(spoiler);

    wheels = addWheels(group, 0.96, 1.32, -1.32);
    addLights(group, 0.97, 0.65, 2.16, -2.16);
    hitBoxSize = [2.2, 1.45, 4.5];
  } else if (spec.kind === 'truck') {
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 1.9), bodyMat);
    cab.position.set(0, 1.32, 1.95);
    group.add(cab);

    const wind = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.75, 0.12), glassMat);
    wind.position.set(0, 1.65, 2.91);
    group.add(wind);

    const cargoMat = new THREE.MeshStandardMaterial({ color: 0xd8dee9, roughness: 0.7 });
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.35, 4.4), cargoMat);
    cargo.position.set(0, 1.65, -1.25);
    group.add(cargo);

    wheels = addWheels(group, 1.12, 2.0, -2.1);
    addLights(group, 1.08, 0.85, 2.92, -3.46);
    hitBoxSize = [2.5, 2.8, 6.6];
  } else if (spec.kind === 'taxi') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.72, 4.2), bodyMat);
    base.position.y = 0.72;
    group.add(base);

    const roofMat = new THREE.MeshStandardMaterial({ color: 0xffd000, roughness: 0.35 });
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 2.1), glassMat);
    cabin.position.set(0, 1.35, -0.1);
    group.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.14, 1.9), roofMat);
    roof.position.set(0, 1.68, -0.1);
    group.add(roof);

    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.24), new THREE.MeshBasicMaterial({ color: 0xffe659 }));
    sign.position.set(0, 1.82, 0.1);
    group.add(sign);

    wheels = addWheels(group, 0.94, 1.3, -1.3);
    addLights(group, 0.94, 0.75, 2.11, -2.11);
  } else if (spec.kind === 'police') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.74, 4.45), bodyMat);
    base.position.y = 0.72;
    group.add(base);

    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(1.98, 0.24, 2.3),
      new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.4 })
    );
    stripe.position.set(0, 0.76, 0);
    group.add(stripe);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.64, 2.15), glassMat);
    cabin.position.set(0, 1.36, -0.05);
    group.add(cabin);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(1.68, 0.1, 1.95),
      new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.4 })
    );
    roof.position.set(0, 1.69, -0.05);
    group.add(roof);

    // Flashing red/blue siren bar
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff2233 });
    const blueMat = new THREE.MeshBasicMaterial({ color: 0x2288ff });
    const lightRed = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.26), redMat);
    lightRed.position.set(-0.34, 1.84, 0.05);
    const lightBlue = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.26), blueMat);
    lightBlue.position.set(0.34, 1.84, 0.05);
    group.add(lightRed, lightBlue);

    // Searchlight cone that sweeps toward the player's balcony!
    const coneGeo = new THREE.ConeGeometry(2.6, 18, 16, 1, true);
    coneGeo.translate(0, -9, 0);
    coneGeo.rotateX(-Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0x7ab8ff,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(0, 1.85, 0.1);
    group.add(cone);

    wheels = addWheels(group, 0.96, 1.36, -1.36);
    addLights(group, 0.96, 0.76, 2.24, -2.24);
    hitBoxSize = [2.3, 1.9, 4.7];
    policeExtras = { lightRed, lightBlue, redMat, blueMat, cone, coneMat };
  } else {
    // Standard sedan
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.72, 4.2), bodyMat);
    base.position.y = 0.72;
    group.add(base);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 2.1), glassMat);
    cabin.position.set(0, 1.35, -0.1);
    group.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 1.9), bodyMat);
    roof.position.set(0, 1.67, -0.1);
    group.add(roof);

    wheels = addWheels(group, 0.94, 1.3, -1.3);
    addLights(group, 0.94, 0.75, 2.11, -2.11);
  }

  // Invisible slightly forgiving hitbox for comfortable Quest 3 aiming
  const hitMesh = new THREE.Mesh(
    new THREE.BoxGeometry(hitBoxSize[0] * 1.18, hitBoxSize[1] * 1.25, hitBoxSize[2] * 1.12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.position.y = hitBoxSize[1] * 0.55;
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
