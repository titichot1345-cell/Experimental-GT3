import * as THREE from 'three';
import { SUSPENSION } from '../physics/suspension.js';
import { CAR, WHEEL_LAYOUT } from '../physics/engine.js';

// The arches and wheel pivots share the contact model's axle positions.
export function createVehicle() {
  const car = new THREE.Group();
  // Rotate the shell about its centre of mass. Hubs and shadow stay on
  // separate branches so body roll cannot pull the tyres off the surface.
  const body = new THREE.Group(), frame = new THREE.Group();
  body.position.y = SUSPENSION.cgHeight;
  frame.position.y = -SUSPENSION.cgHeight;
  car.add(body);
  body.add(frame);
  const paint = new THREE.MeshStandardMaterial({ name: 'paint', color: 0xdb2335, roughness: .45 });
  const glass = new THREE.MeshStandardMaterial({ name: 'glass', color: 0x213245, roughness: .25 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x20262e });
  const rubber = new THREE.MeshStandardMaterial({ name: 'rubber', color: 0x101217 });
  const metal = new THREE.MeshStandardMaterial({ name: 'rim', color: 0xc0cbd4, metalness: .25 });
  const marker = new THREE.MeshBasicMaterial({ color: 0xffc447 });
  const lamps = new THREE.MeshBasicMaterial({ color: 0xff534a });

  const shadow = document.createElement('canvas');
  shadow.width = shadow.height = 128;
  const ctx = shadow.getContext('2d');
  const shade = ctx.createRadialGradient(64, 64, 28, 64, 64, 64);
  shade.addColorStop(0, 'rgba(0,0,0,.75)');
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 128, 128);
  const contact = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(shadow), transparent: true, depthWrite: false
  });
  mesh(car, new THREE.PlaneGeometry(3.3, 6.1), contact, 0, .008, 0).rotation.x = -Math.PI / 2;

  function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }
  function box(parent, material, x, y, z, w, h, d) {
    return mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  }
  function profile(shape, width, material) {
    // Draw in local (z, y), extrude symmetrically across x.
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width, bevelEnabled: false, curveSegments: 8
    });
    geometry.translate(0, 0, -width / 2).rotateY(-Math.PI / 2);
    mesh(frame, geometry, material);
  }

  const shell = new THREE.Shape();
  shell.moveTo(-2.25, .14);
  shell.lineTo(-2.22, .42);
  shell.lineTo(-1.85, .69);
  shell.lineTo(-1.55, .77);
  shell.lineTo(1.35, .83);
  shell.lineTo(2.16, .75);
  shell.lineTo(2.22, .48);
  shell.lineTo(2.14, .14);
  const r = CAR.wheelRadius, opening = r + .055;
  for (const front of [false, true]) {
    const z = -WHEEL_LAYOUT.find(w => w.front === front).longitudinal;
    shell.lineTo(z + opening, .14);
    shell.lineTo(z + opening, r);
    shell.absarc(z, r, opening, 0, Math.PI, false);
    shell.lineTo(z - opening, .14);
  }
  shell.closePath();
  profile(shell, 1.88, paint);
  box(frame, trim, 0, .42, 0, 1.10, .60, 4.24);
  const cabin = new THREE.Shape();
  cabin.moveTo(-1.08, .75);
  cabin.lineTo(-.34, 1.20);
  cabin.lineTo(.54, 1.20);
  cabin.lineTo(1.34, .79);
  cabin.closePath();
  profile(cabin, 1.49, glass);
  box(frame, paint, 0, 1.215, .1, 1.53, .05, .94);
  box(frame, trim, 0, .16, -.14, 1.93, .085, 1.97);
  box(frame, trim, 0, .31, 2.18, 1.78, .24, .11);
  box(frame, trim, 0, .58, 2.19, 1.80, .13, .08);
  box(frame, trim, 0, 1.13, 1.96, 1.95, .065, .3);
  for (const side of [-1, 1]) {
    box(frame, trim, side * .54, .94, 1.93, .042, .4, .12);
    box(frame, trim, side * .97, 1.13, 1.96, .035, .17, .34);
    box(frame, lamps, side * .61, .59, 2.235, .49, .052, .018);
    box(frame, paint, side * .745, .99, .43, .038, .42, .075);
  }

  const wheelVisuals = {};
  const padMaterial = new THREE.MeshStandardMaterial({ color: 0x33d9c6 });
  const tyre = new THREE.CylinderGeometry(r, r, .28, 32).rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(.222, .222, .29, 24).rotateZ(Math.PI / 2);
  const lip = new THREE.TorusGeometry(.22, .013, 6, 32).rotateY(Math.PI / 2);
  for (const w of WHEEL_LAYOUT) {
    const pivot = new THREE.Group(), roll = new THREE.Group();
    pivot.position.set(w.lateral, r, -w.longitudinal);
    mesh(roll, tyre, rubber);
    mesh(roll, rim, trim);
    const face = Math.sign(w.lateral) * .15;
    mesh(roll, lip, metal, face);
    for (let i = 0; i < 3; i++) {
      box(roll, metal, face, 0, 0, .024, .43, .036).rotation.x = i * Math.PI / 3;
    }
    // One off-centre index per wheel distinguishes spin from spoke symmetry.
    box(roll, marker, face * 1.05, .19, 0, .03, .20, .06);
    pivot.add(roll);
    car.add(pivot);
    const pad = box(car, padMaterial, w.lateral, 0, -w.longitudinal, .48, 1, .68);
    pad.visible = false;
    wheelVisuals[w.id] = { pivot, roll, pad };
  }
  return { car, body, wheelVisuals };
}
