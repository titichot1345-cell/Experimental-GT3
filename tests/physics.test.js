import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR, STEP, SUBSTEPS, WHEEL_LAYOUT, createPhysics } from '../src/physics/engine.js';

function run(p, seconds, input, hz = 120) {
  for (let i = 0; i < hz * seconds; i++) p.advance(1 / hz, input);
  return p.state;
}
function approx(a, b, tol = 1e-6) { assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`); }
function invariants(s) {
  assert.ok(Object.entries(s).filter(([k,v]) => typeof v === 'number').every(([,v]) => Number.isFinite(v)));
  assert.ok(s.speed >= 0 && s.gear >= 1 && s.gear <= 6 && s.rpm >= CAR.idleRPM && s.rpm <= CAR.redlineRPM);
  approx(s.speed, Math.hypot(s.vx, s.vz), 1e-8);
  assert.equal(s.wheels.length, 4);
  approx(s.wheels.reduce((sum, w) => sum + w.normalLoad, 0), CAR.mass * CAR.gravity + s.downforce, 1e-7);
  for (const w of s.wheels) {
    assert.ok(Object.values(w).filter(v => typeof v === 'number').every(Number.isFinite));
    assert.ok(w.normalLoad >= 0 && Math.hypot(w.fx, w.fy) <= w.gripLimit + 1e-7);
    assert.ok(w.utilization >= 0 && w.utilization <= 1);
    assert.ok(w.brakeTorqueApplied >= 0 && w.brakeTorqueApplied <= w.brakeTorqueRequested + 1e-8);
    assert.ok(!w.front || w.driveTorque === 0);
    assert.ok(w.front || w.steerAngle === 0);
  }
}
test('four unique wheels use Phase 1 fixed clock and balanced static loads', () => {
  const p = createPhysics();
  assert.equal(STEP, 1/120);
  assert.equal(SUBSTEPS, 8);
  assert.deepEqual(p.state.wheels.map(w => w.id), ['FL','FR','RL','RR']);
  assert.equal(new Set(p.state.wheels).size, 4);
  approx(WHEEL_LAYOUT[0].longitudinal - WHEEL_LAYOUT[2].longitudinal, CAR.wheelbase);
  approx(p.state.wheels[0].normalLoad + p.state.wheels[1].normalLoad,
    CAR.mass * CAR.gravity * (1 - CAR.rearLoadFraction));
  invariants(p.state);
});
test('stationary braking without drive does not move or apply road force', () => {
  const p = createPhysics();
  const s = run(p, 2, { brake: 1, throttle: 1 });
  assert.equal(s.speed, 0); assert.equal(s.distance, 0);
  assert.equal(s.brakeRequest, CAR.maxBrakeForce); assert.equal(s.brakeForce, 0);
  for (const w of s.wheels) { assert.equal(w.omega, 0); assert.equal(w.driveTorque, 0); assert.equal(w.brakeTorqueApplied, 0); }
});
test('rear-wheel drive accelerates, shifts, and spins all four wheels', () => {
  const p = createPhysics();
  const s = run(p, 12, { throttle: 1 });
  assert.ok(s.speed * 3.6 > 100 && s.gear > 1 && s.z < 0);
  assert.ok(s.downforce > 0 && s.drag > 0);
  for (const w of s.wheels) assert.ok(w.omega > 0);
  assert.equal(s.wheels[0].driveTorque, 0);
  assert.equal(s.wheels[1].driveTorque, 0);
  assert.ok(s.wheels[2].driveTorque > 0);
  assert.equal(s.wheels[2].driveTorque, s.wheels[3].driveTorque);
  approx(s.wheels[0].omega, s.wheels[1].omega);
  approx(s.wheels[2].omega, s.wheels[3].omega);
  invariants(s);
});
test('brake torque bias is front-heavy and car settles without reverse propulsion', () => {
  const p = createPhysics();
  run(p, 6, { throttle: 1 });
  p.advance(STEP, { brake: 1, throttle: 1 });
  assert.ok(p.state.wheels[0].brakeTorqueRequested > p.state.wheels[2].brakeTorqueRequested);
  assert.ok(p.state.brakeForce > 0);
  assert.equal(p.state.wheels[2].driveTorque, 0);
  run(p, 12, { brake: 1 });
  assert.equal(p.state.speed, 0); assert.equal(p.state.gear, 1);
  assert.ok(p.state.wheels.every(w => w.omega === 0));
});
test('coasting slows down on straight path', () => {
  const p = createPhysics();
  run(p, 5, { throttle: 1 }); const speed = p.state.speed;
  run(p, 4, {}); assert.ok(p.state.speed < speed && p.state.speed > 0);
});
test('right and left inputs mirror world coordinates, yaw and tyre contacts', () => {
  const right = createPhysics(), left = createPhysics();
  run(right, 3, { throttle: 1 }); run(left, 3, { throttle: 1 });
  run(right, 1, { throttle: .5, steer: 1 }); run(left, 1, { throttle: .5, steer: -1 });
  assert.ok(right.state.x > 0 && left.state.x < 0);
  assert.ok(right.state.heading > 0 && left.state.heading < 0);
  approx(right.state.x, -left.state.x); approx(right.state.z, left.state.z);
  approx(right.state.yawRate, -left.state.yawRate);
  approx(right.state.wheels[0].omega, left.state.wheels[1].omega);
  approx(right.state.wheels[0].fy, -left.state.wheels[1].fy);
  assert.ok(Math.abs(right.state.wheels[0].omega - right.state.wheels[1].omega) > .01);
  assert.ok(Math.abs(right.state.wheels[0].slipAngle - right.state.wheels[2].slipAngle) > .01);
});
test('aero raises summed normal load while retaining static axle distribution at rest', () => {
  const p = createPhysics(); const initial = p.state.wheels[0].normalLoad;
  run(p, 10, { throttle: 1 });
  assert.ok(p.state.wheels[0].normalLoad > initial);
  invariants(p.state);
});
test('integrated force equals world momentum change except explicit stop settlement', () => {
  const p = createPhysics();
  for (let i = 0; i < 1200; i++) {
    const { vx, vz } = p.state;
    p.advance(STEP, { throttle: i < 800 ? .7 : 0, steer: .2, brake: i >= 800 ? .4 : 0 });
    if (!p.state.stopCorrection) {
      approx((p.state.vx - vx) * CAR.mass / STEP, p.state.netForceX, 1e-6);
      approx((p.state.vz - vz) * CAR.mass / STEP, p.state.netForceZ, 1e-6);
    }
  }
});
test('four-wheel mixed-input timeline is identical at 30/60/120 FPS', () => {
  const stages = [{throttle: 1},{throttle: .4,steer: .6},{brake: .8,steer: -.4},{},{throttle: 1,steer: -.8}];
  const states = [30,60,120].map(hz => {
    const p = createPhysics();
    for (const stage of stages) run(p, 5, stage, hz);
    assert.equal(p.state.steps, 3000);
    return structuredClone(p.state);
  });
  assert.deepEqual(states[0], states[1]); assert.deepEqual(states[1], states[2]);
});
test('invalid inputs and long frames are bounded; reset restores separate wheel states', () => {
  const p = createPhysics();
  p.advance(NaN, null); p.advance(-10, { throttle: 1 });
  assert.equal(p.state.steps, 0);
  p.advance(99, { throttle: Infinity, steer: -99, brake: NaN });
  assert.equal(p.state.steps, 30);
  p.advance(STEP, null);
  invariants(p.state);
  run(p, 3, { throttle: 1, steer: .9 });
  p.advance(STEP / 2);
  p.reset();
  assert.deepEqual(p.state, createPhysics().state);
  p.advance(STEP / 2);
  assert.equal(p.state.steps, 0);
});
test('randomized ten-minute 72,000-step four-wheel stress test', () => {
  let seed = 20261223;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  const p = createPhysics(); let input = {};
  for (let i = 0; i < 72000; i++) {
    if (i % 60 === 0) input = { throttle: rand(), brake: rand() < .3 ? rand() : 0, steer: rand() * 2 - 1 };
    p.advance(STEP, input);
    invariants(p.state);
  }
  assert.equal(p.state.steps, 72000);
});
test('two-minute full throttle then max steering remains finite', () => {
  const p = createPhysics();
  for (let i = 0; i < 14400; i++) {
    p.advance(STEP, { throttle: 1, steer: i >= 7200 ? 1 : 0 });
    invariants(p.state);
  }
  assert.equal(p.state.steps, 14400);
});
