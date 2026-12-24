import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLighting, finishMaterial, lighting, panorama } from '../src/race/lighting.js';
import { presets } from '../src/race/performance.js';

test('the three offline skies are distinct, opaque and deterministic', () => {
  const maps = Object.values(lighting).map(p => panorama(p, 128));
  for (const m of maps) {
    assert.equal(m.image.width, 128);
    assert.equal(m.image.height, 64);
    assert.equal(m.mapping, THREE.EquirectangularReflectionMapping);
    assert.equal(m.colorSpace, THREE.SRGBColorSpace);
    assert.ok(m.image.data.every((v, i) => i % 4 !== 3 || v === 255));
  }
  assert.deepEqual(maps[0].image.data, panorama(lighting.day, 128).image.data);
  assert.notDeepEqual(maps[0].image.data, maps[1].image.data);
  assert.notDeepEqual(maps[0].image.data, maps[2].image.data);
});

test('surface finishes preserve colour, decals and the original texture', () => {
  const map = new THREE.Texture();
  const values = ['EXT_Windows', 'MI_Livery', 'EXT_RIM_0', 'Carbon_Fiber', 'MI_Tyre'].map(name => {
    const material = new THREE.MeshStandardMaterial({ name, color: 0xabcdfe, map });
    finishMaterial(material);
    assert.equal(material.map, map);
    assert.equal(material.color.getHex(), 0xabcdfe);
    return material.roughness;
  });
  assert.deepEqual(values, [...values].sort((a, b) => a - b));
  assert.equal(new Set(values).size, values.length);
  const decal = new THREE.MeshStandardMaterial({ name: 'Windows_Stickers', roughness: .54 });
  finishMaterial(decal);
  assert.equal(decal.roughness, .54);
});

test('adaptive scale preserves the sky and disables expensive passes at low resolution', () => {
  const scene = new THREE.Scene(), renderer = { shadowMap: {} };
  const track = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ color: 0x808080 }));
  const car = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const rig = createLighting(scene, renderer, { track, fleet: [{ car }] });
  const sun = scene.children.find(x => x.isDirectionalLight);
  const shadow = scene.children.find(x => x.material?.isShadowMaterial);
  rig.configure('day', presets.high, 1);
  const sky = scene.background, day = track.material.color.clone();
  assert.equal(scene.environment, sky);
  assert.equal(sun.shadow.mapSize.x, 1024);
  assert.ok(car.castShadow && renderer.shadowMap.enabled && shadow.visible);
  car.position.set(617, 45, -412);
  rig.follow(car);
  assert.deepEqual(sun.target.position, car.position);
  assert.ok(Math.abs(sun.position.distanceTo(car.position) - 14) < 1e-8);
  rig.configure('day', presets.high, .65);
  assert.equal(scene.background, sky);
  assert.equal(scene.environment, null);
  assert.ok(!renderer.shadowMap.enabled && !shadow.visible);
  let disposed = false;
  sky.addEventListener('dispose', () => { disposed = true; });
  rig.configure('sunset', presets.low, .6);
  assert.ok(disposed);
  assert.ok(!track.material.color.equals(day));
  rig.configure('day', presets.medium, .8);
  assert.equal(sun.shadow.mapSize.x, 512);
  assert.ok(track.material.color.equals(day));
  assert.ok(renderer.shadowMap.enabled && shadow.visible);
  rig.dispose();
  scene.background.dispose();
});
