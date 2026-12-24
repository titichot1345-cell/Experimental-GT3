import * as THREE from 'three';

// Draw two reusable pine silhouettes. The existing instanced tree cards
// still face the camera and add no new geometry.
function pine(second) {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  function paint(path, fill, stroke = false) {
    const shape = new Path2D(path);
    ctx.fillStyle = fill;
    ctx.fill(shape);
    if (stroke) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#133948';
      ctx.lineWidth = 6;
      ctx.stroke(shape);
    }
  }
  paint('M85 382 L91 235 H104 L110 382 Z', '#864734', true);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(96, 180 - 58*i);
    ctx.scale(1 - .13*i, 1);
    paint('M0 0 Q39 92 91 135 Q64 145 37 142 L45 151 Q-16 160 -91 135 Q-38 91 0 0Z',
      second ? '#197460' : '#166356', true);
    paint('M0 7 Q15 82 56 112 L22 107 L33 123 L-12 114 L-24 124 L-73 125 Q-28 77 0 7Z',
      second ? '#57b952' : '#32a964');
    paint('M-4 23 L-18 87 L-28 78 L-53 105 Z', second ? '#b3dc54' : '#88db67');
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = true;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Reduce photographic detail once during import. Keep the original UVs,
// cutouts, road markings and signs. No extra full-screen pass on mobile.
export function cartoonTrack(track) {
  const painted = new Map();
  track.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material, name = m.name.toLowerCase(), map = m.map;
    if (o.userData.billboard && /pine/.test(name)) {
      o.userData.tree = true;
      m.map = pine(name.includes('pine02'));
      m.alphaTest = .45;
      return;
    }
    if (!map?.image) return;
    if (painted.has(map)) {
      m.map = painted.get(map);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = map.image.width;
    canvas.height = map.image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(map.image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    const forest = /pine|segwide|hill/.test(name);
    const grass = /grass/.test(name) && !/road/.test(name);
    const gravel = /grvl|gbrmbx/.test(name);
    const road = /road/.test(name) && !/rmbl/.test(name);
    const rail = /grdrl|fence|twall/.test(name);
    const greens = forest ? [0x133e49,0x166153,0x22825c,0x3ca762,0x81ce64] :
      [0x388d4f,0x5aad43,0x79c83f,0x98d84a,0xbadf56];
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i+1], b = data[i+2], v = .25*r + .6*g + .15*b;
      let color;
      if (forest) color = greens[Math.min(4, Math.floor(v / 32))];
      else if (grass) color = greens[v < 60 ? 1 : v < 155 ? 2 : 3];
      else if (gravel) color = v < 90 ? 0xba805b : v < 155 ? 0xedb670 : 0xffda93;
      else if (road && Math.max(r,g,b) - Math.min(r,g,b) < 50)
        color = v > 172 ? 0xfff9dc : v > 135 ? 0x8693ac : v > 72 ? 0x555f78 : v > 45 ? 0x485169 : 0x343c56;
      else if (rail && Math.max(r,g,b) - Math.min(r,g,b) < 45)
        color = v < 66 ? 0x192d48 : v < 105 ? 0x476385 : v < 151 ? 0x91b3ca : 0xe5f5fc;
      if (color !== undefined) {
        data[i] = color >> 16;
        data[i+1] = color >> 8 & 255;
        data[i+2] = color & 255;
      } else {
        for (let j = 0; j < 3; j++) data[i+j] = 32 * Math.round((v*1.13 + (data[i+j]-v)*1.65)/32);
      }
    }
    ctx.putImageData(pixels, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = false;
    texture.wrapS = map.wrapS;
    texture.wrapT = map.wrapT;
    texture.colorSpace = THREE.SRGBColorSpace;
    painted.set(map, texture);
    m.map = texture;
  });
}
