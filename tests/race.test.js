import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourse, practiceCourse, angle } from '../src/race/course.js';
import { createRace } from '../src/race/race.js';
import { STEP } from '../src/physics/engine.js';

const gas = { throttle: 1, brake: 0, steer: 0 };
const course = practiceCourse();

test('reject invalid route samples, zero-length segments and missing closure', () => {
  assert.throws(() => createCourse([]));
  const inputs = course.points.map(p => [...p]);
  inputs[1][1] = NaN;
  assert.throws(() => createCourse(inputs));
  assert.throws(() => createCourse([...course.points, course.points[0]]));
  assert.throws(() => createCourse(course.points.slice(0, -20)));
});

test('route projection preserves signed distance across the seam in either direction', () => {
  for (const previous of [-3, 0, 3, course.length - 1, course.length + 1]) {
    for (const step of [-.3, .3]) {
      const sample = course.at(previous + step, 1.5);
      const p = course.project(sample.x, sample.z, previous);
      assert.ok(Math.abs(p.distance - previous - step) < .05);
      assert.ok(Math.abs(p.offset - 1.5) < .01);
    }
  }
  assert.ok(Math.abs(angle(course.at(-.02).heading - course.at(.02).heading)) < .01);
});

test('elevation, banking and tangent follow the supplied samples', () => {
  const hill = createCourse(course.points.map(([x, , z, w]) => [x, z * .05, z, w, .06]));
  const center = hill.at(20);
  assert.ok(Math.abs(hill.at(20, 2).y - center.y - .12) < .001);
  assert.ok(center.pitch < 0 && center.roll > 0);
  assert.ok(hill.speedAt(0) > 0);
});

test('a race starts behind the stripe, resolves contact and recovers without giving free distance', () => {
  const race = createRace(course);
  const [p, rival] = race.cars;
  assert.equal(race.session.position, 4);
  assert.ok(p.distance < 0);
  rival.distance = p.distance + 4;
  rival.offset = p.offset;
  race.tick(gas);
  assert.ok(rival.distance - p.distance >= 4.8);
  assert.equal(race.session.contacts, 1);
  const d = p.distance;
  race.recover();
  assert.equal(p.distance, d);
  assert.equal(race.physics.state.speed, 0);
  assert.equal(race.session.time, STEP);
});

test('a manual wall impact keeps the chassis inside the course and removes outward velocity', () => {
  const race = createRace(course, 1);
  const p = course.at(race.player.distance, course.wallOffset - .5);
  const s = race.physics.state;
  race.session.assist = false;
  Object.assign(s, { x: p.x, z: p.z, vx: 7, vz: 0 });
  race.tick(gas);
  assert.ok(race.player.offset < course.wallOffset - 1);
  assert.equal(race.session.contacts, 1);
  assert.ok(s.vx < 0);
});

test('a sprint runs a complete lap against three opponents and freezes the result', () => {
  const race = createRace(course);
  let crossed = false;
  for (let i = 0; i < 100 / STEP && race.player.finish === null; i++) {
    race.tick(gas);
    if (!crossed && race.player.distance >= 0) {
      crossed = true;
      assert.equal(race.player.finish, null);
    }
    assert.ok(race.session.position >= 1 && race.session.position <= 4);
    assert.ok(race.cars.every(c => Number.isFinite(c.distance)));
  }
  assert.ok(crossed && race.player.finish > 20 && race.player.distance >= course.length);
  const final = { ...race.session };
  race.tick(gas);
  assert.deepEqual(race.session, final);
  assert.equal(final.time, race.player.finish);
});
