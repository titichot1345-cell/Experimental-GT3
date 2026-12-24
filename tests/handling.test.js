import assert from 'node:assert/strict';
import test from 'node:test';
import { CAR, STEP, createPhysics } from '../src/physics/engine.js';

function launch(kmh) {
  const p = createPhysics();
  for (let i = 0; i < 60 / STEP && p.state.speed * 3.6 < kmh; i++) {
    p.advance(STEP, { throttle: 1 });
  }
  assert.ok(p.state.speed * 3.6 >= kmh, 'Could not reach ' + kmh + ' km/h');
  return p;
}

// Use the actual drivetrain to set up each run. Observe the transient as well
// as the final heading, since a spin can come to rest or wrap through +/- pi.
function pulse(kmh, steer, ticks, coastTicks = 0) {
  const p = launch(kmh);
  const s = p.state;
  for (let i = 0; i < coastTicks; i++) p.advance(STEP);
  let peakYaw = 0, peakSideSpeed = 0, peakHeading = 0;
  const label = kmh + ' km/h, steer ' + steer + ' for ' + ticks + ' ticks';
  for (let i = 0; i < 10 / STEP; i++) {
    p.advance(STEP, { steer: i < ticks ? steer : 0 });
    peakYaw = Math.max(peakYaw, Math.abs(s.yawRate));
    peakSideSpeed = Math.max(peakSideSpeed, Math.abs(s.lateralSpeed));
    peakHeading = Math.max(peakHeading, Math.abs(s.heading));
    assert.ok(s.longitudinalSpeed > 0, label + ' slid backwards');
    if (i >= 4 / STEP) {
      assert.ok(Math.abs(s.yawRate) < .001, label + ' yaw did not settle');
      assert.ok(Math.abs(s.lateralSpeed) < .03, label + ' lateral motion did not settle');
    }
  }
  assert.equal(s.steerAngle, 0);
  assert.ok(peakYaw > 0 && peakSideSpeed > 0 && s.heading * steer > 0, label + ' lost steering response');
  assert.ok(peakHeading < 5 * Math.PI / 180, label + ' excessive heading change');
  return s.heading;
}

test('short steering pulses settle in both directions up to 260 km/h', () => {
  for (const speed of [100, 150, 200, 220, 240, 260]) {
    const right = pulse(speed, 1, 1);
    const left = pulse(speed, -1, 1);
    assert.ok(Math.abs(right + left) < 1e-8);
  }
});

test('small analogue, two-tick and delayed steering pulses recover after lift-off', () => {
  pulse(240, .01, 1);
  pulse(240, 1, 2);
  pulse(240, -1, 1, 120);
});

test('a small lateral disturbance at 240 km/h decays with no steering input', () => {
  const p = launch(240);
  const s = p.state;
  // Inject sideways velocity directly to exercise the tyre balance in
  // isolation, so limiting the steering travel alone cannot pass this test.
  s.vx = s.lateralSpeed = .5;
  s.speed = Math.hypot(s.vx, s.vz);
  for (let i = 0; i < 3 / STEP; i++) {
    p.advance(STEP);
    assert.ok(Math.abs(s.yawRate) < .001);
  }
  assert.ok(Math.abs(s.lateralSpeed) < .005);
});

test('a 200 ms steering press at speed remains controllable on and off the gas', () => {
  for (const target of [100, 150, 200, 240, 280]) {
    for (const throttle of [0, 1]) {
      const p = launch(target);
      const s = p.state;
      for (let i = 0; i < 6 / STEP; i++) {
        p.advance(STEP, { throttle, steer: i < 24 ? 1 : 0 });
        assert.ok(s.longitudinalSpeed > 0 && Math.abs(s.heading) < Math.PI / 4);
      }
      assert.ok(s.heading > .01, 'steering must still turn the car');
      assert.ok(Math.abs(s.yawRate) < .001 && Math.abs(s.lateralSpeed) < .03);
    }
  }
});

test('wheelspin cannot select second at launch or cause gear hunting', () => {
  for (const throttle of [.75, .8, .85, 1]) {
    const p = createPhysics();
    const s = p.state;
    const shifts = [];
    for (let i = 0; i < 12 / STEP; i++) {
      const { speed, gear } = s;
      p.advance(STEP, { throttle });
      assert.ok(s.speed >= speed, 'unexpected loss of speed under constant throttle');
      if (s.gear !== gear) {
        assert.equal(s.gear, gear + 1, 'gear reversal at throttle ' + throttle);
        assert.ok(s.speed * 3.6 > 60, 'premature upshift during wheelspin');
        if (shifts.length) assert.ok((s.steps - shifts.at(-1)) * STEP >= CAR.shiftHoldSeconds);
        shifts.push(s.steps);
      }
    }
    assert.ok(shifts.length >= 3, 'must still upshift after launch');
  }
});

test('full acceleration, braking and re-launch use all six gears in order', () => {
  const p = createPhysics();
  const gears = [1];
  function drive(input, seconds) {
    for (let i = 0; i < seconds / STEP; i++) {
      p.advance(STEP, input);
      const s = p.state;
      if (s.gear !== gears.at(-1)) gears.push(s.gear);
      assert.ok(s.rpm >= CAR.idleRPM && s.rpm <= CAR.redlineRPM);
    }
  }
  drive({ throttle: 1 }, 20);
  assert.ok(p.state.speed * 3.6 > 230);
  drive({ brake: 1 }, 8);
  assert.equal(p.state.speed, 0);
  assert.deepEqual(gears, [1,2,3,4,5,6,5,4,3,2,1]);
  drive({ throttle: 1 }, 1);
  assert.equal(p.state.gear, 1);
  assert.ok(p.state.speed > 0);
});
