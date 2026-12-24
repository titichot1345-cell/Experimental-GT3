import test from 'node:test';
import assert from 'node:assert/strict';
import { contactPatch, integrateWheel, TYRE } from '../src/physics/tyre.js';
const base = { longitudinalSpeed: 20, lateralSpeed: 0, radius: .33, omega: 20/.33, normalLoad: 3000, grip: 1.35 };
test('pure rolling has no slip or contact force', () => {
  const c = contactPatch(base);
  assert.ok(Math.abs(c.slipRatio) < 1e-12 && Math.abs(c.fx) < 1e-8 && c.fy === 0);
});
test('positive and negative longitudinal slip give restoring directions', () => {
  assert.ok(contactPatch({ ...base, omega: base.omega * 1.1 }).fx > 0);
  assert.ok(contactPatch({ ...base, omega: base.omega * .9 }).fx < 0);
});
test('lateral slip force opposes lateral velocity and mirrors sign', () => {
  const r = contactPatch({ ...base, lateralSpeed: 4 });
  const l = contactPatch({ ...base, lateralSpeed: -4 });
  assert.ok(r.slipAngle > 0 && r.fy < 0);
  assert.equal(r.slipAngle, -l.slipAngle);
  assert.equal(r.fy, -l.fy);
});
test('axle stiffness changes the linear slope but cannot raise the grip limit', () => {
  for (const scale of [.9, 1.1]) {
    const wheel = { ...base, corneringStiffness: scale * TYRE.corneringStiffness };
    const linear = contactPatch({ ...wheel, lateralSpeed: .5 });
    assert.ok(Math.abs(linear.fy + wheel.corneringStiffness * linear.slipAngle) < 1e-8);
    const saturated = contactPatch({ ...wheel, lateralSpeed: 12 });
    assert.ok(Math.abs(saturated.fy + base.grip * base.normalLoad) < 1e-8);
  }
});
test('combined slip respects grip limit and reduces available longitudinal force', () => {
  const straight = contactPatch({ ...base, omega: base.omega * 1.3 });
  const mixed = contactPatch({ ...base, omega: base.omega * 1.3, lateralSpeed: 12 });
  assert.ok(Math.hypot(mixed.fx, mixed.fy) <= mixed.gripLimit + 1e-8);
  assert.ok(mixed.fx < straight.fx && mixed.utilization <= 1);
});
test('unloaded tyre produces no force and remains finite near zero speed', () => {
  const c = contactPatch({ ...base, longitudinalSpeed: 0, lateralSpeed: 0, omega: 0, normalLoad: 0 });
  assert.equal(c.fx, 0); assert.equal(Math.abs(c.fy), 0); assert.equal(c.utilization, 0);
  const c2 = contactPatch({ ...base, longitudinalSpeed: 0, lateralSpeed: 1e-7, omega: 0 });
  assert.ok(Object.values(c2).every(Number.isFinite));
  assert.equal(contactPatch({ ...base, omega: base.omega * 2, normalLoad: 0 }).fx, 0);
});
test('wheel torque integration obeys inertia, opposing road torque and passive brake', () => {
  const dt = .001;
  const drive = integrateWheel(0, 100, 0, 0, .33, dt);
  assert.ok(Math.abs(drive.omega - 100 / TYRE.inertia * dt) < 1e-12);
  const reaction = integrateWheel(10, 0, 0, 500, .33, dt);
  assert.ok(reaction.omega < 10);
  const brake = integrateWheel(.01, 0, 1000, 0, .33, dt);
  assert.equal(brake.omega, 0);
  assert.ok(brake.brakeTorqueApplied < 1000);
  const parked = integrateWheel(0, 0, 1000, 0, .33, dt);
  assert.equal(parked.omega, 0); assert.equal(parked.brakeTorqueApplied, 0);
});
