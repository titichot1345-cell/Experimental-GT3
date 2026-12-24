import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR, STEP, SUBSTEPS, createPhysics } from '../src/physics/engine.js';
import { SUSPENSION, advanceBody, solveLoads } from '../src/physics/suspension.js';

const weight = CAR.mass * CAR.gravity;
const dt = STEP / SUBSTEPS;
function near(actual, expected, tolerance = 1e-7) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' vs ' + expected);
}
function drive(p, ticks, input) {
  for (let i = 0; i < ticks; i++) p.advance(STEP, input);
  return p.state;
}
function checkForces(s) {
  near(s.wheels.reduce((sum, w) => sum + w.normalLoad, 0), weight + s.downforce);
  for (const w of s.wheels) {
    near(w.damperForce, w.damping * w.compressionRate);
    near(w.normalLoad, Math.max(0, w.springForce + w.damperForce));
    assert.equal(w.inContact, w.normalLoad > 0);
    near(w.gripLimit, CAR.grip * w.normalLoad);
    assert.ok(Math.hypot(w.fx, w.fy) <= w.gripLimit + 1e-7);
  }
}

test('static preload supports the car without drift or artificial damping forces', () => {
  const s = drive(createPhysics(), 1200);
  checkForces(s);
  for (const v of Object.values(s.suspension)) near(v, 0);
  for (const w of s.wheels) {
    near(w.normalLoad, weight * (w.front ? 1 - CAR.rearLoadFraction : CAR.rearLoadFraction) / 2);
    near(w.compression, 0);
    near(w.damperForce, 0);
  }
});

test('steady forces transfer exactly the ground moment over wheelbase and track, including aero', () => {
  const { suspension: body, wheels } = createPhysics().state;
  const forward = 7500, right = -7200, aero = 3300;
  for (let i = 0; i < 4 / dt; i++) {
    solveLoads(body, wheels, weight + aero);
    advanceBody(body, wheels, forward, right, aero, CAR.aeroFrontFraction, dt);
  }
  const [fl, fr, rl, rr] = wheels.map(w => w.normalLoad);
  near(fl + fr, weight * (1 - CAR.rearLoadFraction) + aero * CAR.aeroFrontFraction
    - forward * SUSPENSION.cgHeight / CAR.wheelbase);
  near(rl + rr, weight * CAR.rearLoadFraction + aero * (1 - CAR.aeroFrontFraction)
    + forward * SUSPENSION.cgHeight / CAR.wheelbase);
  near(fl + rl, (weight + aero) / 2 + right * SUSPENSION.cgHeight / CAR.frontTrack);
  near(fr + rr, (weight + aero) / 2 - right * SUSPENSION.cgHeight / CAR.rearTrack);
  assert.ok(body.pitch > 0 && body.roll < 0 && body.heave > 0);
  for (const w of wheels) near(w.damperForce, 0);
});

test('spring travel reaches the progressive stop and damper force changes sign with velocity', () => {
  const { suspension: body, wheels } = createPhysics().state;
  const fl = wheels[0];
  fl.padHeight = SUSPENSION.bumpStart + .005;
  solveLoads(body, wheels, weight);
  near(fl.springForce, fl.preload + fl.springRate * fl.padHeight + SUSPENSION.bumpRate * .005);
  fl.padHeight = 0;
  body.rollRate = .1;
  solveLoads(body, wheels, weight);
  const first = fl.damperForce;
  assert.ok(first > 0);
  body.rollRate = -.1;
  solveLoads(body, wheels, weight);
  near(fl.damperForce, -first);
  for (const w of wheels) near(w.springForce, w.preload);
});

test('unloaded tyres cannot pull on the road, produce grip or stay detached after settling', () => {
  const p = createPhysics();
  p.state.suspension.roll = .055;
  p.advance(STEP, { throttle: 1 });
  checkForces(p.state);
  for (const w of p.state.wheels.filter(w => w.lateral > 0)) {
    assert.equal(w.inContact, false);
    assert.equal(w.gripLimit, 0);
    assert.equal(Math.hypot(w.fx, w.fy), 0);
  }
  const s = drive(p, 360, { brake: 1 });
  checkForces(s);
  assert.ok(s.wheels.every(w => w.inContact));
  near(s.suspension.roll, 0);
});

test('acceleration loads the rear and braking reverses pitch and axle transfer', () => {
  const p = createPhysics();
  const s = drive(p, 120, { throttle: 1 });
  checkForces(s);
  const [fl, fr, rl, rr] = s.wheels;
  assert.ok(s.suspension.pitch > 0 && fl.compression < 0 && rl.compression > 0);
  assert.ok(fl.normalLoad < fl.preload && rl.normalLoad > rl.preload + s.downforce / 4);
  near(fl.normalLoad, fr.normalLoad);
  near(rl.normalLoad, rr.normalLoad);
  drive(p, 240, { throttle: 1 });
  drive(p, 60, { brake: 1 });
  checkForces(s);
  assert.ok(s.suspension.pitch < 0 && fl.compression > 0 && rl.compression < 0);
  assert.ok(fl.normalLoad > fl.preload + s.downforce / 4 && rl.normalLoad < rl.preload);
  drive(p, 600, { brake: 1 });
  near(s.speed, 0);
  for (const w of s.wheels) near(w.compression, 0);
});

test('mirrored turns load both outside tyres and reduce available inside grip', () => {
  function turn(steer) {
    const p = createPhysics();
    drive(p, 480, { throttle: 1 });
    return drive(p, 90, { steer });
  }
  const right = turn(1), left = turn(-1);
  checkForces(right);
  checkForces(left);
  assert.ok(right.suspension.roll > .005);
  near(right.suspension.roll, -left.suspension.roll);
  for (const i of [0, 2]) {
    const outer = right.wheels[i], inner = right.wheels[i + 1];
    assert.ok(outer.compression > inner.compression);
    assert.ok(outer.gripLimit > inner.gripLimit);
    near(outer.normalLoad, left.wheels[i + 1].normalLoad);
    near(inner.normalLoad, left.wheels[i].normalLoad);
  }
});

test('each bump pad excites just its own hub and the body settles afterwards', () => {
  for (const id of ['FL', 'FR', 'RL', 'RR']) {
    const p = createPhysics();
    assert.equal(p.bump('unknown'), false);
    assert.ok(p.bump(id));
    const s = drive(p, 24);
    assert.equal(p.bump(id), false);
    drive(p, 24);
    checkForces(s);
    for (const w of s.wheels) near(w.padHeight, w.id === id ? SUSPENSION.padHeight : 0);
    assert.ok(s.suspension.pitch * (id[0] === 'F' ? 1 : -1) > 0);
    assert.ok(s.suspension.roll * (id[1] === 'R' ? 1 : -1) > 0);
    drive(p, 48);
    assert.ok(s.wheels.every(w => w.padTime === 0 && w.padHeight === 0));
    drive(p, 264);
    for (const v of Object.values(s.suspension)) near(v, 0);
    near(s.distance, 0);
    for (const w of s.wheels) near(w.normalLoad, w.preload);
  }
});

test('overlapping pad inputs stay deterministic at 30/60/120 FPS and reset cancels them', () => {
  const runs = [30, 60, 120].map(hz => {
    const p = createPhysics();
    for (const id of ['FR', 'FL', 'RL', 'RR']) {
      assert.ok(p.bump(id));
      for (let i = 0; i < hz / 5; i++) {
        p.advance(1 / hz, { throttle: 1, steer: .5 });
        checkForces(p.state);
      }
    }
    const result = structuredClone(p.state);
    p.reset();
    assert.deepEqual(p.state, createPhysics().state);
    return result;
  });
  assert.deepEqual(runs[0], runs[1]);
  assert.deepEqual(runs[1], runs[2]);
});

test('a sustained powered turn at the grip limit keeps forward motion and recovers on lift-off', () => {
  const p = createPhysics();
  drive(p, 360, { throttle: 1 });
  for (let i = 0; i < 480; i++) {
    const s = drive(p, 1, { throttle: .5, steer: 1 });
    assert.ok(s.longitudinalSpeed > 0 && Math.abs(s.lateralSpeed) < 5);
  }
  assert.ok(p.state.heading > .5 && p.state.suspension.roll > 0);
  drive(p, 480);
  near(p.state.yawRate, 0, .001);
  near(p.state.lateralSpeed, 0, .03);
  near(p.state.suspension.roll, 0, .001);
});

test('72,000 steps with overlapping bumps, steering and braking preserve contact balance', () => {
  let seed = 87868231;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  const p = createPhysics(), s = p.state;
  let input, unloaded = 0;
  for (let i = 0; i < 72000; i++) {
    if (i % 1200 === 0) {
      p.reset();
      input = { throttle: 1 };
    }
    if (i % 1200 >= 720 && i % 60 === 0) {
      input = { throttle: random(), brake: random() < .25 ? random() : 0, steer: 2 * random() - 1 };
    }
    if (i % 17 === 0) p.bump(s.wheels[Math.floor(4 * random())].id);
    p.advance(STEP, input);
    checkForces(s);
    assert.ok(Object.values(s.suspension).every(Number.isFinite));
    for (const w of s.wheels) {
      assert.ok(Math.abs(w.compression) < .08, 'excessive travel in the lab manoeuvre');
      if (!w.inContact) unloaded++;
    }
  }
  assert.ok(unloaded > 0, 'exercise the zero-grip path under real driving inputs');
});
