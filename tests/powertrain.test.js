import assert from 'node:assert/strict';
import test from 'node:test';
import { CAR, STEP, SUBSTEPS, createPhysics } from '../src/physics/engine.js';
import { DRIVE, advancePowertrain, splitTorque } from '../src/physics/powertrain.js';

function near(a, b, tol = 1e-7) { assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b); }
function run(p, ticks, input) {
  for (let i = 0; i < ticks; i++) p.advance(STEP, input);
  return p.state;
}

test('free crank accelerates by net torque over inertia, independent of wheel speed', () => {
  const s = createPhysics().state, d = s.powertrain;
  const before = d.omega, dt = STEP / SUBSTEPS;
  advancePowertrain(s, CAR, { throttle: 1, brake: 0, clutch: 1 }, dt);
  assert.ok(d.omega > before && s.rpm < 1100);
  near((d.omega - before) * DRIVE.inertia, dt * d.engineTorque);
  near(d.clutchTorque, 0);
  near(d.axleTorque, 0);
});

test('disengaged free revs reach the limiter without creeping, then spin down', () => {
  const p = createPhysics(), s = p.state;
  let limited = false;
  for (let i = 0; i < 240; i++) {
    p.advance(STEP, { throttle: 1, clutch: 1 });
    limited ||= s.powertrain.limiter;
    assert.ok(s.rpm <= CAR.redlineRPM);
    assert.equal(s.distance, 0);
  }
  assert.ok(limited && s.rpm > 7500);
  run(p, 240);
  assert.ok(s.rpm < 3000 && s.rpm >= CAR.idleRPM);
  assert.equal(s.distance, 0);
});

test('automatic launch slips, synchronises the input shaft, then shifts with a torque handover', () => {
  const p = createPhysics(), s = run(p, 30, { throttle: 1 }), d = s.powertrain;
  assert.ok(d.clutch > 0 && d.clutch < 1 && d.shaftRPM < s.rpm);
  run(p, 150, { throttle: 1 });
  const g = CAR.ratios[0] * CAR.finalDrive;
  near(d.clutch, 1);
  near(d.omega, (s.wheels[2].omega + s.wheels[3].omega) / 2 * g);
  near(d.axleTorque, d.clutchTorque * g * CAR.efficiency);
  for (let i = 0; s.gear === 1 && i < 240; i++) p.advance(STEP, { throttle: 1 });
  assert.equal(s.gear, 2);
  assert.ok(d.shiftTime > 0 && d.clutch < 1 && d.engineTorque < 200);
  run(p, 36, { throttle: 1 });
  near(d.shiftTime, 0);
  near(d.clutch, 1);
  near(d.omega, s.wheels[2].omega * CAR.ratios[1] * CAR.finalDrive);
});

test('limited slip transfers bounded torque to the slower hub without adding axle power', () => {
  for (const axle of [0, 1200, -300]) {
    for (const speed of [-90, -1, 0, 1, 90]) {
      const l = { omega: 100 }, r = { omega: 100 + speed };
      const transfer = splitTorque(axle, l, r);
      near(l.driveTorque + r.driveTorque, axle);
      assert.ok(Math.abs(transfer) <= DRIVE.maxBias * Math.abs(axle));
      assert.ok(transfer * (l.omega - r.omega) <= 0);
      if (speed && axle) assert.equal(Math.sign(transfer), Math.sign(speed));
      else near(transfer, 0);
    }
  }
});

test('engine drag slows a coupled car more than coasting with the clutch open', () => {
  const coupled = createPhysics(), open = createPhysics();
  for (const p of [coupled, open]) run(p, 480, { throttle: .8 });
  run(coupled, 60);
  run(open, 60, { clutch: 1 });
  assert.ok(coupled.state.powertrain.axleTorque < 0);
  near(open.state.powertrain.axleTorque, 0);
  assert.ok(coupled.state.speed < open.state.speed);
});

test('braking overrides throttle and releasing both pedals cannot propel the car', () => {
  const p = createPhysics(), s = p.state;
  for (let i = 0; i < 600 && s.speed * 3.6 < 60; i++) p.advance(STEP, { throttle: 1 });
  assert.ok(s.speed * 3.6 >= 60);
  run(p, 100, { brake: 1, throttle: 1 });
  near(s.powertrain.axleTorque, 0);
  assert.ok(s.speed > 1 && s.rpm > s.powertrain.shaftRPM);
  const before = s.speed;
  for (let i = 0; i < 120; i++) {
    p.advance(STEP);
    assert.ok(s.powertrain.axleTorque <= 0);
    assert.ok(s.speed <= before);
  }
});
