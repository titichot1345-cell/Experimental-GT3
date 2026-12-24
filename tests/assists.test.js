import assert from 'node:assert/strict';
import test from 'node:test';
import { CAR, STEP, createPhysics } from '../src/physics/engine.js';
import { contactPatch, TYRE } from '../src/physics/tyre.js';
import { SURFACES } from '../src/physics/assists.js';

function launch(surface, tc = true, kmh = 100) {
  const p = createPhysics(), s = p.state;
  p.configure({ surface, tc });
  let peak = 0, cut = 0, transfer = 0;
  while (s.speed * 3.6 < kmh && s.steps < 6000) {
    p.advance(STEP, { throttle: 1 });
    peak = Math.max(peak, s.wheels[2].slipRatio, s.wheels[3].slipRatio);
    transfer = Math.max(transfer, Math.abs(s.powertrain.transferTorque));
    cut = Math.max(cut, s.aids.tcCut);
  }
  assert.ok(s.speed * 3.6 >= kmh);
  return { p, peak, cut, transfer, time: s.steps * STEP };
}

function stop(initial, abs) {
  const p = createPhysics(), s = p.state;
  Object.assign(s, structuredClone(initial));
  p.configure({ abs });
  let locked = 0, peak = 0, difference = 0;
  for (let i = 0; s.speed > 0 && i < 1200; i++) {
    p.advance(STEP, { brake: 1 });
    for (const w of s.wheels) {
      assert.ok(w.brakeTorqueApplied <= w.brakeTorqueCommand + 1e-8);
      assert.ok(w.brakeTorqueCommand <= w.brakeTorqueRequested);
      if (!abs || Math.abs(w.longitudinalSpeed) <= 2.5) assert.equal(w.absCut, 0);
    }
    if (s.speed > 3) {
      if (s.wheels.some(w => w.omega === 0)) locked++;
      peak = Math.max(peak, s.aids.absCut);
      difference = Math.max(difference, s.wheels[0].absCut - s.wheels[1].absCut);
    }
  }
  assert.equal(s.speed, 0);
  assert.equal(s.aids.absCut, 0);
  return { distance: s.distance - initial.distance, locked, peak, difference };
}

test('tyre curve has a linear onset, rounded shoulder and post-peak loss on lock-up', () => {
  const limit = 4000;
  const force = slip => -contactPatch({ longitudinalSpeed: 20, lateralSpeed: 0, radius: 1,
    omega: 20 * (1 - slip), normalLoad: limit, grip: 1 }).fx;
  const k = limit / TYRE.longitudinalStiffness;
  assert.ok(Math.abs(force(.5 * k) - .5 * limit) < 1e-7);
  assert.ok(force(k) < limit && force(k) > .9 * limit);
  assert.ok(Math.abs(force(1.25 * k) - limit) < 1e-7);
  assert.ok(force(1) < .9 * limit && force(1) > .8 * limit);
});

for (const surface of ['dry', 'wet']) {
  test(surface + ' start with TC limits wheelspin without delaying the launch', () => {
    const on = launch(surface), off = launch(surface, false);
    assert.ok(on.cut > 0 && on.cut <= 1);
    assert.equal(off.cut, 0);
    assert.ok(on.peak < .25 && on.peak < off.peak / 2);
    assert.ok(on.time < off.time);
  });

  test(surface + ' straight stop from identical 100 km/h samples with ABS on and off', () => {
    const { p } = launch(surface);
    const on = stop(p.state, true), off = stop(p.state, false);
    assert.equal(on.locked, 0);
    assert.ok(off.locked > 0 && on.peak > 0 && off.peak === 0);
    assert.ok(on.distance < off.distance);
  });
}

test('split grip changes wheel limits, differential torque and each brake independently', () => {
  const { p, transfer } = launch('split');
  assert.ok(transfer > 0);
  for (const w of p.state.wheels) {
    const scale = w.lateral < 0 ? .55 : 1;
    assert.ok(Math.abs(w.gripLimit - w.normalLoad * CAR.grip * scale) < 1e-7);
  }
  const on = stop(p.state, true);
  assert.ok(on.difference > .2);
  assert.equal(on.locked, 0);
});

test('steering under full braking stays bounded and stops on dry and wet profiles', () => {
  for (const surface of ['dry', 'wet']) {
    for (const speed of [80, 160, 240]) {
      const { p } = launch(surface, true, speed);
      for (let i = 0; i < 1440 && p.state.speed; i++) {
        p.advance(STEP, { brake: 1, steer: i < 36 ? 1 : 0 });
        assert.ok(p.state.longitudinalSpeed >= -.01);
        assert.ok(Math.abs(p.state.heading) < Math.PI / 6);
      }
      assert.equal(p.state.speed, 0);
      assert.ok(p.state.heading > 0);
    }
  }
});

test('disable clears stored intervention, reset keeps only setup and rejects invalid choices', () => {
  const p = createPhysics();
  p.configure({ surface: 'wet' });
  p.advance(.25, { throttle: 1 });
  assert.ok(p.state.aids.tcCut > 0);
  p.configure({ abs: false, tc: false });
  p.advance(STEP, { throttle: 1 });
  assert.equal(p.state.aids.tcIntegral, 0);
  assert.equal(p.state.aids.tcCut, 0);
  p.configure({ surface: 'unknown', abs: 1, tc: 'on' });
  p.configure(null);
  p.reset();
  assert.deepEqual(p.state.setup, { abs: false, tc: false, surface: 'wet' });
  assert.equal(p.state.rpm, CAR.idleRPM);
  assert.equal(p.state.powertrain.clutch, 0);
  assert.equal(p.state.steps, 0);
});

test('grip changes, clutch, aid switches and independent bumps reproduce at 30/60/120 FPS', () => {
  const states = [30, 60, 120].map(hz => {
    const p = createPhysics();
    for (const surface of SURFACES) {
      p.configure({ surface, abs: surface !== 'dry', tc: surface !== 'split' });
      p.bump('RL');
      for (const input of [{ throttle: 1, clutch: 1 }, { throttle: 1 }, { throttle: .7, steer: -.25 }, { brake: 1 }]) {
        for (let i = 0; i < hz; i++) p.advance(1 / hz, input);
      }
    }
    return p.state;
  });
  assert.deepEqual(states[0], states[1]);
  assert.deepEqual(states[1], states[2]);
});

test('mixed clutch, grip and driver aid changes keep torque and slip controllers bounded', () => {
  let seed = 94513;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  const p = createPhysics(), s = p.state;
  let input;
  for (let i = 0; i < 24000; i++) {
    if (i % 240 === 0) {
      p.configure({ surface: SURFACES[Math.floor(rand() * 3)], abs: rand() > .25, tc: rand() > .25 });
      p.bump(s.wheels[Math.floor(rand() * 4)].id);
    }
    if (i % 60 === 0) input = { throttle: rand(), brake: rand() < .2 ? rand() : 0,
      clutch: rand() < .2 ? rand() : 0, steer: rand() * 2 - 1 };
    p.advance(STEP, input);
    const d = s.powertrain;
    assert.ok(Object.values(d).every(v => typeof v === 'boolean' || Number.isFinite(v)));
    assert.ok(d.clutch >= 0 && d.clutch <= 1 - input.clutch);
    assert.ok(Math.abs(s.wheels[2].driveTorque + s.wheels[3].driveTorque - d.axleTorque) < 1e-7);
    assert.ok(Object.values(s.aids).every(v => v >= 0 && v <= 1));
    if (input.brake) assert.equal(Math.abs(d.axleTorque), 0);
    for (const w of s.wheels) {
      assert.ok(w.absIntegral >= 0 && w.absIntegral <= 1 && w.absCut >= 0 && w.absCut <= 1);
      assert.ok(Math.hypot(w.fx, w.fy) <= w.gripLimit + 1e-7);
    }
  }
});
