import * as THREE from 'three';
import { CAR } from '../physics/engine.js';
import { SUSPENSION } from '../physics/suspension.js';
import { createVehicle } from './vehicle.js';

export const VIEWS = Object.freeze(['Right', 'Rear', 'Left']);

// A tiled surface stays visible at the shallow angles of the side views.
function createGrid() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 256;
  const ctx = tile.getContext('2d');
  ctx.fillStyle = '#283540';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i === 0 ? '#506271' : '#34434f';
    const offset = Math.round(i * 256 / 5);
    ctx.fillRect(offset, 0, i === 0 ? 2 : 1, 256);
    ctx.fillRect(0, offset, 256, i === 0 ? 2 : 1);
  }
  const map = new THREE.CanvasTexture(tile);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(80, 80);
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ map }));
  grid.rotation.x = -Math.PI / 2;
  return grid;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('webgl2', { antialias: true });
  if (!context) throw new Error('WebGL 2 required');
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x17202a);
  scene.fog = new THREE.Fog(0x17202a, 12, 60);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  const grid = createGrid();
  scene.add(grid);
  const light = new THREE.DirectionalLight(0xffffff, 2);
  light.position.set(-6, 10, 4);
  scene.add(light, new THREE.HemisphereLight(0xffffff, 0x444444, 2));
  const { car, body, wheelVisuals } = createVehicle();
  scene.add(car);
  let width = 0, height = 0;
  return { draw(state, view = VIEWS[0]) {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    if (w !== width || h !== height) {
      width = w; height = h; renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    car.position.set(state.x, 0, state.z);
    car.rotation.y = -state.heading;
    body.position.y = SUSPENSION.cgHeight - state.suspension.heave;
    body.rotation.set(state.suspension.pitch, 0, state.suspension.roll);
    for (const wheel of state.wheels) {
      const visual = wheelVisuals[wheel.id];
      visual.pivot.position.y = CAR.wheelRadius + wheel.padHeight;
      visual.pad.visible = wheel.padHeight > 0;
      visual.pad.position.y = wheel.padHeight / 2;
      visual.pad.scale.y = wheel.padHeight;
      visual.pivot.rotation.y = -wheel.steerAngle;
      visual.roll.rotation.x = -wheel.angle;
    }
    grid.position.set(Math.floor(state.x / 5) * 5, 0, Math.floor(state.z / 5) * 5);
    const sin = Math.sin(state.heading), cos = Math.cos(state.heading);
    if (view === 'Rear') {
      camera.position.set(state.x - sin * 8, 4.5, state.z + cos * 8);
      camera.lookAt(state.x + sin * 4, .9, state.z - cos * 4);
    } else {
      // Frame the two near-side wheels even in a narrow portrait viewport.
      const scale = Math.max(1, .82 / camera.aspect);
      const side = (view === 'Right' ? 4.15 : -4.15) * scale;
      const back = 4.85 * scale;
      camera.position.set(state.x + cos * side - sin * back, .6 + 1.7 * scale,
        state.z + sin * side + cos * back);
      camera.lookAt(state.x, .6 + .72 * scale, state.z);
    }
    renderer.render(scene, camera);
  } };
}
