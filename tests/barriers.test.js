import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildBarriers } from '../src/race/barriers.js';
import { buildSurface } from '../src/race/detail.js';
import { practiceCourse, racingLine } from '../src/race/course.js';
import { createRace } from '../src/race/race.js';

test('the pit divider blocks both directions at road height and leaves an open entrance', () => {
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 1), new THREE.MeshBasicMaterial());
  wall.material.name = 'guardrail';
  wall.rotation.y = Math.PI / 2;
  wall.position.set(10, .5, 0);
  const resolve = buildBarriers(wall);
  for (const sign of [-1, 1]) {
    const car = { x: 10 + sign * .8, z: 0, vx: -sign * 8, vz: 5, heading: 0 };
    assert.equal(resolve(car, 6), null);
    assert.ok(resolve(car, 0) > 7);
    assert.ok((car.x - 10) * sign >= 1);
    assert.ok(car.vx * sign > 0);
    assert.ok(Math.abs(car.vz - 5) < .001);
    car.x = 10;
    car.z = 15;
    assert.equal(resolve(car, 0), null);
  }
});

test('runoff on either side is drivable and recovery returns to the racing surface', () => {
  for (const sign of [-1, 1]) {
    const course = practiceCourse();
    const race = createRace(course, 1);
    const p = course.at(race.player.distance, sign * 9);
    race.session.assist = false;
    Object.assign(race.physics.state, { x: p.x, z: p.z, heading: p.heading });
    race.tick({ throttle: 0, brake: 0, steer: 0 });
    assert.ok(race.player.offset * sign > p.width);
    assert.equal(race.session.contacts, 0);
    race.recover();
    assert.ok(Math.abs(race.player.offset) < p.width);
  }
});

test('grass heights are interpolated and missing triangles fall back to the road plane', () => {
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(10,10), new THREE.MeshBasicMaterial());
  patch.material.name = 'grass';
  patch.rotation.x = -Math.PI / 2;
  patch.position.y = 3;
  const sample = buildSurface(patch);
  assert.equal(sample(0,0), 'grass');
  assert.equal(sample(1,2,1), 3);
  assert.equal(sample(50,50,2), 2);
});

test('the Spa correction keeps the main straight on the racing side of the pit wall', () => {
  const route = Array.from({ length: 240 }, (_, i) => [830.1,40,-399.79 + 4*(i-215),5,0]);
  const ground = () => 40;
  assert.equal(racingLine('Club', route, ground), route);
  const line = racingLine('Spa-1992-Mobile', route, ground);
  assert.ok(line[149][0] > 842 && line[149][0] < 853);
  assert.ok(line[191][0] > 861 && line[191][0] < 871);
  assert.equal(line[230], route[230]);
  assert.equal(route[149][0], 830.1);
});
