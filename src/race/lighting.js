import * as THREE from 'three';

// Direction points from ground to sun. Sky, paint and shadow share this frame.
export const lighting = Object.freeze({
  day: {
    direction: [-.74, 1.09, -.97], sun: 0xfff0d6, power: 2.36, fill: 0xd3e7ff,
    zenith: 0x0582ed, horizon: 0x9eeaff, cloud: 0xffffff, haze: 0xaddef4,
    ground: 0xf3f6ff, coverage: .49, shadow: .47, density: 1.78
  },
  sunset: {
    direction: [-.875, .155, .49], sun: 0xffb25c, power: 3.3, fill: 0xffddcd,
    zenith: 0x374e88, horizon: 0xffb578, cloud: 0xffdcbb, haze: 0xf8bf97,
    ground: 0xffc5a0, coverage: .44, shadow: .53, density: 2.07
  },
  overcast: {
    direction: [.65, 1, .34], sun: 0xd5e6fa, power: .85, fill: 0xe2edff,
    zenith: 0x536783, horizon: 0xc4cbd3, cloud: 0xebf1f6, haze: 0xbfcadb,
    ground: 0xb5c2d5, coverage: .25, shadow: .19, density: 2.55
  }
});

function noiseField() {
  const grid = new Float32Array(65536);
  let seed = 2381;
  for (let i = 0; i < grid.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
    grid[i] = seed / 4294967296;
  }
  const at = (x, y) => grid[(x & 255) + ((y & 255) << 8)];
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y);
    let a = x - i, b = y - j;
    a *= a * (3 - 2 * a);
    b *= b * (3 - 2 * b);
    return (1 - b) * ((1 - a) * at(i, j) + a * at(i + 1, j)) +
      b * ((1 - a) * at(i, j + 1) + a * at(i + 1, j + 1));
  };
}
const unit = x => Math.max(0, Math.min(1, x));
const rgb = hex => [hex >> 16, (hex >> 8) & 255, hex & 255];

// One panorama per lighting change. Sampling a horizontal noise plane keeps
// clouds continuous over the longitude seam and the top of the sky.
export function panorama(preset, width = 1024) {
  const height = width / 2, pixels = new Uint8Array(width * height * 4);
  const noise = noiseField();
  const top = rgb(preset.zenith), rim = rgb(preset.horizon), cloud = rgb(preset.cloud);
  const sun = new THREE.Vector3(...preset.direction).normalize();
  const glare = preset.power / 3;
  const dx = [], dz = [], tree = [];
  for (let i = 0; i < width; i++) {
    const a = ((i + .5) / width - .5) * Math.PI * 2;
    dx.push(Math.cos(a));
    dz.push(Math.sin(a));
    tree.push(.012 + .045 * noise(6 * dx[i], 6 * dz[i]) + .033 * noise(115 * dx[i], 115 * dz[i]));
  }
  for (let j = 0; j < height; j++) {
    const elevation = ((j + .5) / height - .5) * Math.PI;
    const y = Math.sin(elevation), horizontal = Math.cos(elevation);
    const blend = Math.sqrt(unit(y * 1.43));
    const sky = top.map((v, k) => rim[k] + (v - rim[k]) * blend);
    for (let i = 0; i < width; i++) {
      const index = (j * width + i) * 4;
      pixels[index + 3] = 255;
      if (y < 0) {
        // Dark pavement, distant treeline and guard rail for reflected rays.
        const road = y > -.045 ? 35 : y > -.068 ? 127 : 48 + 23 * -y;
        pixels[index] = road; pixels[index + 1] = road + 4; pixels[index + 2] = road + 6;
        continue;
      }
      const x = horizontal * dx[i], z = horizontal * dz[i];
      const dot = x * sun.x + y * sun.y + z * sun.z;
      const glow = glare * (Math.pow(Math.max(0, dot), 12) * .34 + Math.exp((dot - 1) * 380));
      const u = 2.2 * x / (y + .095), v = 3 * z / (y + .095);
      const field = .49 * noise(u, v) + .27 * noise(2 * u, 2 * v) +
        .15 * noise(4 * u, 4 * v) + .065 * noise(8 * u, 8 * v) + .025 * noise(16 * u, 16 * v);
      const amount = unit((field - preset.coverage) * 65) * unit(y * 11);
      const shade = field > preset.coverage + .065 ? 1 : .89;
      const ridge = unit((tree[i] - y) * 38) * .25;
      for (let k = 0; k < 3; k++) {
        let c = sky[k] * (1 - amount) + cloud[k] * shade * amount;
        c += glow * (130 - 32 * k);
        if (dot > .99991 && preset.power > 1) c = 255;
        pixels[index + k] = Math.min(255, c * (1 - ridge) + ridge * (31 + k * 9));
      }
    }
  }
  const map = new THREE.DataTexture(pixels, width, height);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function finishMaterial(m) {
  if (!m.isMeshStandardMaterial) return;
  const name = m.name;
  if (/tyre|tire|rubber/i.test(name)) {
    m.roughness = .92; m.metalness = 0;
  } else if (/rim|disc|wheel_hub/i.test(name)) {
    m.roughness = .32; m.metalness = .68;
  } else if (/carbon/i.test(name)) {
    m.roughness = .48; m.metalness = .08;
  } else if (/mirror/i.test(name)) {
    m.roughness = .085; m.metalness = .91;
  } else if (/glass|windows?$/i.test(name)) {
    m.roughness = .105; m.metalness = .33;
  } else if (/paint|livery|car_wing/i.test(name)) {
    m.roughness = .215; m.metalness = .28;
  }
}

export function createLighting(scene, renderer, pack) {
  const sun = new THREE.DirectionalLight();
  const fill = new THREE.HemisphereLight(0xffffff, 0x807e77, 1.01);
  const direction = new THREE.Vector3();
  const receiver = new THREE.Mesh(new THREE.PlaneGeometry(16, 16),
    new THREE.ShadowMaterial({ color: 0x101729, depthWrite: false }));
  receiver.receiveShadow = true;
  scene.add(sun, sun.target, fill, receiver);
  scene.fog = new THREE.FogExp2();
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 32 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .018;
  const surfaces = new Map();
  pack.track.traverse(o => {
    const m = o.material;
    if (m?.isMeshBasicMaterial && !surfaces.has(m)) surfaces.set(m, m.color.clone());
  });
  for (const { car } of pack.fleet) car.traverse(o => {
    if (!o.isMesh || o.material.transparent) return;
    finishMaterial(o.material);
    o.castShadow = true;
  });
  let current;
  function configure(name, quality, scale) {
    const preset = Object.hasOwn(lighting, name) ? lighting[name] : lighting.day;
    if (preset !== current) {
      current = preset;
      direction.set(...preset.direction).normalize().multiplyScalar(14);
      sun.color.setHex(preset.sun);
      sun.intensity = preset.power;
      fill.color.setHex(preset.fill);
      scene.fog.color.setHex(preset.haze);
      const tint = new THREE.Color(preset.ground);
      for (const [mat, original] of surfaces) mat.color.copy(original).multiply(tint);
      scene.background?.dispose();
      scene.background = panorama(preset);
      receiver.material.opacity = preset.shadow;
    }
    const detailed = scale >= .75 && quality.samples > 0;
    scene.environment = detailed ? scene.background : null;
    scene.environmentIntensity = .92;
    fill.intensity = detailed ? 1.05 : 2.12;
    const size = quality.samples >= 4 ? 1024 : 512;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.mapSize.set(size, size);
    }
    renderer.shadowMap.enabled = sun.castShadow = receiver.visible = detailed;
    scene.fog.density = preset.density / (scale < .75 ? 410 : quality.horizon);
  }
  function follow(car) {
    if (!receiver.visible) return;
    sun.target.position.copy(car.position);
    sun.position.copy(car.position).add(direction);
    receiver.position.copy(car.position);
    receiver.position.y += .016;
    receiver.quaternion.copy(car.quaternion);
    receiver.rotateX(-Math.PI / 2);
  }
  return { configure, follow, dispose: () => sun.shadow.dispose() };
}
