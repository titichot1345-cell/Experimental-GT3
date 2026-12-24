import { createAlbertTrack } from './albert.js';
import { cartoonTrack } from './cartoon.js';
import { buildBarriers } from './barriers.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCourse, practiceCourse, racingLine } from './course.js';
import { buildSurface, splitTrack } from './detail.js';
import { createVehicle } from '../renderer/vehicle.js';

function practiceTrack(course) {
  const group = new THREE.Group();
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800),
    new THREE.MeshBasicMaterial({ color: 0x78c94a }));
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -.02;
  group.add(grass);
  function strip(left, right, color, alternate, vertical = false) {
    const vertices = [], colors = [];
    for (let i = 0; i < course.points.length; i++) {
      const tint = new THREE.Color(alternate && i % 2 ? alternate : color);
      for (const k of [i, i + 1, i + 1, i, i + 1, i]) {
        const upper = [0, 0, 1, 0, 1, 1][(vertices.length / 3) % 6];
        const side = upper && !vertical ? right : left;
        const [x, , z] = course.points[k % course.points.length];
        const [px, , pz] = course.points[(k + course.points.length - 1) % course.points.length];
        const [nx, , nz] = course.points[(k + 1) % course.points.length];
        const a = Math.atan2(nx - px, pz - nz);
        vertices.push(x + Math.cos(a) * side, vertical && upper ? right : 0, z + Math.sin(a) * side);
        colors.push(tint.r, tint.g, tint.b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }
  strip(-6, 6, 0x49546d);
  strip(-6.75, -6, 0xffffff, 0xe44433);
  strip(6, 6.75, 0xffffff, 0xe44433);
  for (const side of [-1, 1]) {
    strip(side * course.wallOffset, 1, 0x1977bb, 0xfff5d3, true);
    strip(side * course.wallOffset, side * course.wallOffset + side * .25, 0x172b46);
  }
  return group;
}

export function practicePack(circuit = 'club') {
  const course = practiceCourse();
  const fleet = [0xe23423, 0x258ae9, 0xffc012, 0x169475].map((color, i) => {
    const { car, body, wheelVisuals } = createVehicle();
    car.traverse(o => {
      if (o.material?.color.getHex() === 0xdb2335) o.material.color.setHex(color);
    });
    return { car, body, wheelVisuals, title: 'GT3  /  0' + (i + 1) };
  });
  if(circuit==='albert')return {...createAlbertTrack(),fleet};
  const track = practiceTrack(course);
  for (let i = 1; i <= 3; i++) track.children[i].userData.surface = i === 1 ? 'road' : 'kerb';
  const sample = buildSurface(track);
  course.ground = (x, z, y) => y ?? sample(x, z) ?? 'grass';
  return { title: 'Club Circuit', course, track, fleet, surface: (x, z) => sample(x, z) || 'grass' };
}

function importedVehicle(car) {
  const wheelVisuals = {};
  for (const name of ['FL', 'FR', 'RL', 'RR']) {
    const roll = car.getObjectByName(name);
    if (!roll) throw new Error('Missing wheel ' + name);
    const pivot = new THREE.Group();
    pivot.position.copy(roll.position);
    roll.position.set(0, 0, 0);
    pivot.add(roll);
    car.add(pivot);
    wheelVisuals[name] = { pivot, roll };
  }
  const body = car.getObjectByName('Body');
  if (!body) throw new Error('Missing vehicle body');
  const title = car.userData.name;
  return { car, body, wheelVisuals, title };
}

// The track stores four vertices per upright card. Reuse one quad for all
// cards in each batch and rotate its horizontal axis towards the camera.
export function prepareTrack(track) {
  const cards = [];
  track.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.map) m.map.anisotropy = 4;
    o.material = new THREE.MeshBasicMaterial({ map: m.map, color: m.color, side: THREE.DoubleSide,
      alphaTest: m.alphaTest, transparent: m.transparent });
    if (o.userData.billboard) cards.push(o);
  });
  for (const o of cards) {
    const a = o.geometry.attributes.position;
    if (a.count % 4) throw new Error('Invalid tree geometry');
    const geo = new THREE.PlaneGeometry(1, 1);
    const batches = new Map();
    const mat = new THREE.Matrix4();
    for (let i = 0; i < a.count; i += 4) {
      const height = a.getY(i + 2) - a.getY(i);
      const scale = o.userData.tree ? Math.min(.8, 22 / height) : 1;
      mat.makeScale((a.getX(i + 1) - a.getX(i)) * scale, height * scale, 1);
      mat.setPosition((a.getX(i) + a.getX(i + 1)) / 2, a.getY(i) + height * scale / 2, a.getZ(i));
      const id = Math.floor(mat.elements[12] / 360) * 65536 + Math.floor(mat.elements[14] / 360);
      if (!batches.has(id)) batches.set(id, []);
      batches.get(id).push(mat.clone());
    }
    o.material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
        vec3 center = instanceMatrix[3].xyz;
        vec2 delta = cameraPosition.xz - center.xz;
        vec2 right = normalize(vec2(delta.y, -delta.x) + vec2(0.00001, 0.0));
        vec3 vertex = center + vec3(right.x,0.,right.y) * transformed.x * instanceMatrix[0].x;
        vertex.y += transformed.y * instanceMatrix[1].y;
        vec4 mvPosition = modelViewMatrix * vec4(vertex,1.);
        gl_Position = projectionMatrix * mvPosition;
      `);
    };
    for (const batch of batches.values()) {
      const planes = new THREE.InstancedMesh(geo, o.material, batch.length);
      batch.forEach((matrix, i) => planes.setMatrixAt(i, matrix));
      o.parent.add(planes);
    }
    o.removeFromParent();
    o.geometry.dispose();
  }
}

export async function localPack(files, circuit = 'imported') {
  if (files.length < 2 || files.length > 5) throw new Error('เลือกไฟล์สนาม 1 ไฟล์และรถ 1–4 ไฟล์');
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => {
    if (!url.startsWith('blob:')) throw new Error('Only embedded textures are supported');
    return url;
  });
  const loader = new GLTFLoader(manager);
  const fleet = [];
  let track;
  for (const file of files) {
    const { scene } = await loader.parseAsync(await file.arrayBuffer(), '');
    if (scene.userData.kind === 'track' && !track) track = scene;
    else if (scene.userData.kind === 'vehicle') fleet.push(importedVehicle(scene));
    else throw new Error('รูปแบบไฟล์ไม่ตรงกับชุดสนามและรถ GT3');
  }
  if (!track || !fleet.length) throw new Error('เลือกทั้งสนามและรถ');
  if(circuit==='albert'||circuit==='club'){
    track.traverse(o=>{
      o.geometry?.dispose();
      o.material?.map?.dispose();
      o.material?.dispose();
    });
    if(circuit==='albert')return {...createAlbertTrack(),fleet};
    const course=practiceCourse(), club=practiceTrack(course);
    for(let i=1;i<=3;i++)club.children[i].userData.surface=i===1?'road':'kerb';
    const sample=buildSurface(club);
    course.ground=(x,z,y)=>y??sample(x,z)??'grass';
    return {title:'Club Circuit',course,track:club,fleet,surface:(x,z)=>sample(x,z)??'grass'};
  }
  const surface = buildSurface(track);
  const course = createCourse(racingLine(track.userData.name, track.userData.route, surface));
  course.resolveWall = buildBarriers(track);
  course.ground = surface;
  cartoonTrack(track);
  prepareTrack(track);
  splitTrack(track);
  return { course, track, fleet, surface, title: track.userData.name };
}
