import * as THREE from 'three';
import { createLighting } from './lighting.js';
import { carLevels, textureManager } from './detail.js';
import { trackGap } from './timing.js';
import { cameraModes } from './camera.js';
export {cameraModes};

function addStripe(scene, course) {
  const p = course.at(0);
  const blocks = new THREE.InstancedMesh(new THREE.PlaneGeometry(p.width / 12, .46),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 48);
  for (let i = 0; i < 48; i++) {
    const row = Math.floor(i / 24);
    blocks.setMatrixAt(i, new THREE.Matrix4().makeRotationX(-Math.PI / 2)
      .setPosition((i % 24 - 11.5) * p.width / 12, .04, (row - .5) * .46));
    blocks.setColorAt(i, new THREE.Color((i + row) % 2 ? 0xffffff : 0x171717));
  }
  blocks.position.set(p.x, p.y, p.z);
  blocks.rotation.set(p.pitch, -p.heading, p.roll, 'YXZ');
  scene.add(blocks);
}

// Draw one static contact texture per car, including each real wheel pivot.
// The dynamic sun shadow is a separate pass on medium and high settings.
function contactPad(model) {
  const canvas = document.createElement('canvas');
  const width = 3.7, length = model.title?.includes('Formula') ? 7.5 : 6.85;
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.translate(64, 128);
  ctx.scale(128 / width, 256 / length);
  function patch(x, z, rx, rz, opacity) {
    ctx.save();
    ctx.translate(x, z);
    ctx.scale(rx, rz);
    const gradient = ctx.createRadialGradient(0, 0, .29, 0, 0, 1);
    gradient.addColorStop(0, 'rgba(3,6,10,' + opacity + ')');
    gradient.addColorStop(1, 'rgba(3,6,10,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  patch(0, 0, 1.54, length * .46, .82);
  for (const { pivot } of Object.values(model.wheelVisuals)) {
    patch(pivot.position.x, pivot.position.z, .42, .58, .91);
  }
  return new THREE.Mesh(new THREE.PlaneGeometry(width, length),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }));
}

export function createView(canvas, pack) {
  const mobile = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial());
  const screen = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 5);
  screen.position.z = 1;
  let quality, scale, targetBuffer;
  const camera = new THREE.PerspectiveCamera(57, 1, .18, 1400);
  const scene = new THREE.Scene();
  scene.add(pack.track);
  const lights = createLighting(scene, renderer, pack);
  let lightName, cameraIndex=0, cameraReady=false, lastDraw=0;
  const cameraEye=new THREE.Vector3(), cameraLook=new THREE.Vector3();
  addStripe(scene, pack.course);
  for (const model of pack.fleet) {
    const { car,body,wheelVisuals } = model;
    model.bodyHome=body.position.clone();
    for(const w of Object.values(wheelVisuals))w.home=w.pivot.position.clone();
    model.levels = carLevels(car);
    scene.add(car, ...model.levels);
    if (car.userData.kind === 'vehicle') {
      const pad = contactPad(model);
      model.pad = pad;
      scene.add(pad);
    }
  }
  const textures = textureManager(scene);
  function resize() {
    camera.far = scale < .75 ? 410 : quality.horizon;
    lights.configure(lightName, quality, scale);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < .8 ? 70 : 56;
    cameraReady=false;
    camera.updateProjectionMatrix();
    const ratio = scale * Math.min(devicePixelRatio, mobile ? 1.65 : 1.85,
      Math.sqrt((mobile ? 1500000 : 2150000) / (innerWidth * innerHeight)));
    renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio);
    targetBuffer?.dispose();
    targetBuffer = null;
    if (quality.samples && scale >= .75) {
      targetBuffer = new THREE.WebGLRenderTarget(canvas.width, canvas.height, {
        samples: Math.min(quality.samples, renderer.capabilities.maxSamples),
        colorSpace: THREE.SRGBColorSpace
      });
      quad.material.map = targetBuffer.texture;
    }
  }
  function configure(config, name) {
    lightName = name;
    quality = config;

    textures(config.texture);
    scale = config.scale;
    resize();
  }
  addEventListener('resize', resize);
  const target = new THREE.Vector3();
  function draw(race, models, garage, mode=0) {
    const state = race.physics.state;
    const leader = race.player;
    // Also hide leftover meshes if a solo run follows a full starting grid.
    for (let i = race.cars.length; i < models.length; i++) {
      const { car, levels, pad } = models[i];
      car.visible = false;
      for (const mesh of levels) mesh.visible = false;
      if (pad) pad.visible = false;
    }
    race.cars.forEach((driver, i) => {
      const { car, body, wheelVisuals, levels, pad } = models[i];
      const distance = Math.abs(trackGap(driver.distance,leader.distance,pack.course.length));
      const visible = !i || (!garage && distance < 245);
      const d = distance / (scale < .75 ? .67 : quality.lod);
      const tier = d < (scale < .75 ? 7 : 12) ? -1 : d < 30 ? 0 : d < 80 ? 1 : d < 150 ? 2 : 3;
      car.visible = visible && tier < 0;
      levels.forEach((mesh, k) => { mesh.visible = visible && tier === k; });
      if (pad) pad.visible = visible && d < 92;
      if (!visible) return;
      const p = pack.course.at(driver.distance, driver.offset);
      if (!i && pack.course.ground && Math.abs(driver.offset) > p.width - .9) {
        const height = (x, z) => pack.course.ground(x, z, p.y);
        const a = Math.cos(state.heading), b = Math.sin(state.heading);
        const sample = (dx, dz) => height(state.x + dx, state.z + dz);
        p.y = sample(0, 0);
        p.pitch = Math.atan((sample(b, -a) - sample(-b, a)) / 2);
        p.roll = Math.atan((sample(a, b) - sample(-a, -b)) / 2);
      }
      car.position.set(i ? p.x : state.x, p.y + .025, i ? p.z : state.z);
      car.rotation.set(p.pitch, -(i ? p.heading : state.heading), p.roll, 'YXZ');
      if (pad?.visible) {
        pad.position.copy(car.position);
        pad.position.y += .012;
        pad.quaternion.copy(car.quaternion);
        pad.rotateX(-Math.PI / 2);
      }
      if (tier >= 0) {
        levels[tier].position.copy(car.position);
        levels[tier].quaternion.copy(car.quaternion);
        return;
      }
      if (!i) {
        body.rotation.set(state.suspension.pitch, 0, state.suspension.roll);
        body.position.copy(models[i].bodyHome).y-=state.suspension.heave;
      } else {
        body.position.copy(models[i].bodyHome);
        body.rotation.set(0,0,0);
      }
      for (const wheel of state.wheels) {
        const { pivot, roll, home } = wheelVisuals[wheel.id];
        pivot.position.copy(home);
        if(!i)pivot.position.y+=wheel.roadHeight;
        pivot.rotation.y = i ? 0 : -wheel.steerAngle;
        roll.rotation.x = i ? -driver.spin : -wheel.angle;
      }
    });
    const car = models[0].car;
    lights.follow(car);
    const portrait = camera.aspect < .8;
    const config=cameraModes[mode]??cameraModes[0];
    const fov=garage?(portrait?70:56):Math.min(88,config.fov+(portrait?12:0));
    if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
    if (garage) {
      const zoom = portrait ? Math.max(.96, .63 / camera.aspect) : Math.max(.78, .69 / camera.aspect);
      cameraEye.set(4.3, 1.7, -5.8).multiplyScalar(zoom);
      cameraLook.set(0, portrait ? .52 : .6, 0);
    } else {
      cameraEye.set(...config.eye);
      cameraLook.set(...config.look);
    }
    cameraEye.applyQuaternion(car.quaternion).add(car.position);
    cameraLook.applyQuaternion(car.quaternion).add(car.position);
    const now=performance.now(),dt=Math.min(.15,Math.max(.001,(now-lastDraw)/1000));
    if(!cameraReady||garage||mode!==cameraIndex||camera.position.distanceTo(cameraEye)>25){
      camera.position.copy(cameraEye);target.copy(cameraLook);
    } else {
      const amount=1-Math.exp(-dt*(mode===2||mode===3?22:9));
      camera.position.lerp(cameraEye,amount);target.lerp(cameraLook,amount);
    }
    cameraReady=!garage;cameraIndex=mode;lastDraw=now;
    camera.lookAt(target);
    if(!garage&&mode===3){car.visible=false; if(models[0].pad)models[0].pad.visible=false;}
    renderer.info.reset();
    renderer.setRenderTarget(targetBuffer);
    renderer.render(scene, camera);
    if (targetBuffer) {
      renderer.setRenderTarget(null);
      renderer.render(quad, screen);
    }
    return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      textures: renderer.info.memory.textures, width: canvas.width, height: canvas.height };
  }
  function dispose() {
    removeEventListener('resize', resize);
    scene.traverse(o => {
      if (o.isInstancedMesh) o.dispose();
      o.geometry?.dispose();
      o.material?.map?.dispose();
      o.material?.dispose();
    });
    lights.dispose();
    scene.background.dispose();
    targetBuffer?.dispose();
    quad.geometry.dispose();
    quad.material.dispose();
    renderer.dispose();
  }
  return { draw, dispose, configure, resetCamera(){cameraReady=false;}, rescale(value) { scale = value; resize(); } };
}
