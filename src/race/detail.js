import * as THREE from 'three';

function forTriangles(geometry, fn) {
  const a = geometry.attributes.position;
  const f = geometry.index?.array;
  for (let i = 0; i < (f ? f.length : a.count); i += 3) {
    fn(f ? f[i] : i, f ? f[i + 1] : i + 1, f ? f[i + 2] : i + 2);
  }
}

// Project the drivable surface onto the horizontal plane. Store each
// triangle in the cells it touches so wheel lookups avoid a full mesh scan.
export function buildSurface(track) {
  const cells = new Map();
  const key = (x, z) => x * 65536 + z;
  track.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  track.traverse(o => {
    if (!o.isMesh) return;
    const name = o.userData.surface || o.material.name;
    const kind = /rmbl|kerb/i.test(name) ? 'kerb' : /grvl|gravel/i.test(name) ? 'gravel' :
      /grass/i.test(name) && !/grassxroad/i.test(name) ? 'grass' : /road/i.test(name) ? 'road' : null;
    if (!kind || o.isInstancedMesh) return;
    const a = o.geometry.attributes.position;
    const x = new Float32Array(a.count), y = new Float32Array(a.count), z = new Float32Array(a.count);
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld);
      x[i] = v.x;
      y[i] = v.y;
      z[i] = v.z;
    }
    forTriangles(o.geometry, (i, j, k) => {
      const ax = x[i], az = z[i], bx = x[j] - ax, bz = z[j] - az, cx = x[k] - ax, cz = z[k] - az;
      const det = bx * cz - bz * cx;
      if (Math.abs(det) < 1e-5) return;
      const entry = { ax, az, u: cz / det, v: -cx / det, w: -bz / det, t: bx / det, y: y[i], dy: y[j] - y[i], ey: y[k] - y[i], kind };
      const x0 = Math.floor(Math.min(ax, x[j], x[k]) / 12), x1 = Math.floor(Math.max(ax, x[j], x[k]) / 12);
      const z0 = Math.floor(Math.min(az, z[j], z[k]) / 12), z1 = Math.floor(Math.max(az, z[j], z[k]) / 12);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 1024) return;
      for (let a = x0; a <= x1; a++) {
        for (let b = z0; b <= z1; b++) {
          const id = key(a, b);
          if (!cells.has(id)) cells.set(id, []);
          cells.get(id).push(entry);
        }
      }
    });
  });
  function sample(x, z, reference) {
    const batch = cells.get(key(Math.floor(x / 12), Math.floor(z / 12)));
    let hit, height;
    if (batch) for (const e of batch) {
      const dx = x - e.ax, dz = z - e.az;
      const u = dx * e.u + dz * e.v, v = dx * e.w + dz * e.t;
      if (u < 0 || v < 0 || u + v > 1) continue;
      if (reference !== undefined) {
        const h = e.y + u * e.dy + v * e.ey;
        if (height === undefined || Math.abs(h - reference) < Math.abs(height - reference)) height = h;
        continue;
      }
      if (e.kind === 'kerb') return 'kerb';
      if (!hit || e.kind === 'road' || (hit === 'grass' && e.kind === 'gravel')) hit = e.kind;
    }
    return reference === undefined ? hit : height ?? reference;
  }
  return sample;
}

// Keep the original attribute buffers. Split only the index list so Three.js
// can cull distant terrain, road and scenery cells against the camera frustum.
export function splitTrack(track) {
  const meshes = [];
  track.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position.count > 480) meshes.push(o); });
  for (const mesh of meshes) {
    const geo = mesh.geometry, a = geo.attributes.position;
    const cells = new Map();
    forTriangles(geo, (i, j, k) => {
      const x = (a.getX(i) + a.getX(j) + a.getX(k)) / 3;
      const z = (a.getZ(i) + a.getZ(j) + a.getZ(k)) / 3;
      const id = Math.floor(x / 360) * 65536 + Math.floor(z / 360);
      if (!cells.has(id)) cells.set(id, []);
      cells.get(id).push(i, j, k);
    });
    if (cells.size < 2) continue;
    const v = new THREE.Vector3();
    for (const indices of cells.values()) {
      const part = new THREE.BufferGeometry();
      for (const [k, attr] of Object.entries(geo.attributes)) part.setAttribute(k, attr);
      part.setIndex(indices);
      const box = new THREE.Box3();
      for (const i of indices) box.expandByPoint(v.fromBufferAttribute(a, i));
      part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const chunk = new THREE.Mesh(part, mesh.material);
      chunk.applyMatrix4(mesh.matrix);
      mesh.parent.add(chunk);
    }
    mesh.removeFromParent();
    geo.dispose();
  }
}

// Cache a small colour lookup per map for distant, single-draw car meshes.
function palette(map, cache) {
  if (!map?.image) return null;
  if (!cache.has(map)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(map.image, 0, 0, 128, 128);
    cache.set(map, ctx.getImageData(0, 0, 128, 128).data);
  }
  return cache.get(map);
}
export function carLevels(car) {
  const cache = new Map(), parts = [], v = new THREE.Vector3(), color = new THREE.Color();
  car.updateMatrixWorld(true);
  car.traverseVisible(o => {
    if (!o.isMesh || o.material.transparent) return;
    const g = o.geometry, { position, uv } = g.attributes;
    const map = palette(o.material.map, cache);
    const coords = new Float32Array(position.count * 3), colors = new Float32Array(coords.length);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld).toArray(coords, 3 * i);
      color.copy(o.material.color);
      if (map && uv) {
        const x = Math.floor(uv.getX(i) * 128) & 127, y = Math.floor(uv.getY(i) * 128) & 127;
        const j = 4 * (x + y * 128);
        color.setRGB(map[j] / 255, map[j + 1] / 255, map[j + 2] / 255, THREE.SRGBColorSpace);
      }
      color.toArray(colors, 3 * i);
    }
    parts.push({ coords, colors, g });
  });
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  return [.046, .11, .239, .456].map(cell => {
    const positions = [], tints = [], indices = [], vertices = new Map();
    for (const { coords, colors, g } of parts) {
      const remap = new Uint32Array(coords.length / 3);
      for (let i = 0; i < coords.length; i += 3) {
        const id = Math.round(coords[i] / cell) * 1048576 + Math.round(coords[i + 1] / cell) * 1024 +
          Math.round(coords[i + 2] / cell);
        if (!vertices.has(id)) {
          vertices.set(id, positions.length / 3);
          positions.push(coords[i], coords[i + 1], coords[i + 2]);
          tints.push(colors[i], colors[i + 1], colors[i + 2]);
        }
        remap[i / 3] = vertices.get(id);
      }
      forTriangles(g, (i, j, k) => {
        const a = remap[i], b = remap[j], c = remap[k];
        if (a !== b && b !== c && a !== c) indices.push(a, b, c);
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.visible = false;
    return mesh;
  });
}

export function textureManager(scene) {
  const originals = new Map();
  scene.traverse(o => {
    const texture = o.material?.map;
    if (texture?.image && !texture.isCanvasTexture) originals.set(texture, texture.image);
  });
  let current;
  return max => {
    if (current === max) return;
    current = max;
    for (const [map, image] of originals) {
      const scale = max / Math.max(image.width, image.height);
      if (scale < 1) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(scale * image.width));
        canvas.height = Math.max(1, Math.round(scale * image.height));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        map.image = canvas;
      } else map.image = image;
      if (map.anisotropy > 1) map.anisotropy = max === 2048 ? 4 : 2;
      map.needsUpdate = true;
    }
  };
}
