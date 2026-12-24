import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR, createPhysics, STEP } from '../src/physics/engine.js';
import { torqueAt, updateGear } from '../src/physics/powertrain.js';
import { PORSCHE, AMG, FORMULA, vehicleFor } from '../src/physics/vehicles.js';
import { createRace } from '../src/race/race.js';
import { practiceCourse } from '../src/race/course.js';
import { soundFrame } from '../src/audio/telemetry.js';

const cars = [PORSCHE, AMG, FORMULA];
const fleet = ['Porsche-2024', 'AMG-GT3', 'Porsche-992', 'Formula-2020'].map(title => ({ title }));
const course = practiceCourse();
const gas = { throttle: 1, steer: 0, brake: 0 };
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' vs ' + expected);

test('sprint profiles follow names rather than file order, preserving lab and unknown models', () => {
  assert.deepEqual(fleet.map(m => vehicleFor(m.title)), [PORSCHE, AMG, PORSCHE, FORMULA]);
  assert.deepEqual([1, 2, 3, 4].map(i => vehicleFor('GT3  /  0' + i)), [AMG, PORSCHE, PORSCHE, FORMULA]);
  assert.equal(vehicleFor('Custom-GT'), CAR);
  assert.equal(createPhysics().car, CAR);
  const race = createRace(course, 2, [fleet[3], fleet[1]]);
  assert.equal(race.physics.car, FORMULA);
  assert.equal(race.cars[1].spec, AMG);
  race.tick(gas);
  race.recover();
  assert.equal(race.physics.state.rpm, FORMULA.idleRPM);
  assert.equal(race.physics.state.gear, 1);
  assert.equal(race.physics.car, FORMULA);
});

test('torque maps span idle to limiter and obey their kW ceiling between knots', () => {
  for (const car of cars) {
    assert.ok(Object.isFrozen(car.ratios) && Object.isFrozen(car.curve[0]));
    assert.equal(car.curve[0][0], car.idleRPM);
    assert.equal(car.curve.at(-1)[0], car.redlineRPM);
    assert.ok(car.ratios.every((r, i) => r > 0 && (!i || r < car.ratios[i - 1])));
    let peak = 0;
    for (let rpm = car.idleRPM; rpm <= car.redlineRPM; rpm += 5) {
      const kw = torqueAt(car, rpm) * rpm * Math.PI / 30000;
      assert.ok(kw > 0 && kw <= car.powerKW + 1e-6);
      peak = Math.max(peak, kw);
    }
    assert.equal(Math.round(peak), car.powerKW);
  }
});

test('a coupled engine can shift slightly ahead of the road threshold but wheelspin cannot skip gears', () => {
  const s = createPhysics(PORSCHE).state;
  s.powertrain.clutch = 1;
  s.rpm = PORSCHE.redlineRPM;
  s.wheels[2].omega = s.wheels[3].omega = 160;
  updateGear(s, PORSCHE, 0, STEP);
  assert.equal(s.gear, 1);
  s.longitudinalSpeed = .95 * PORSCHE.shiftUpRPM * Math.PI * PORSCHE.wheelRadius /
    (30 * PORSCHE.ratios[0] * PORSCHE.finalDrive);
  updateGear(s, PORSCHE, 0, STEP);
  assert.equal(s.gear, 2);
  assert.equal(s.powertrain.shiftTime, PORSCHE.drive.shiftDuration);
  updateGear(s, PORSCHE, 0, STEP);
  assert.equal(s.gear, 2);
});

test('each suspension balances its axle weights, aero load and new wheel geometry without leaking into the lab', () => {
  for (const car of cars) {
    const sim = createPhysics(car), s = sim.state;
    const [fl, fr, rl, rr] = s.wheels;
    close(fl.longitudinal - rl.longitudinal, car.wheelbase);
    close(fr.lateral - fl.lateral, car.frontTrack);
    close(rr.lateral - rl.lateral, car.rearTrack);
    close(rl.preload + rr.preload, car.mass * car.gravity * car.rearLoadFraction);
    assert.equal(fl.springRate, car.suspension.front.spring);
    assert.equal(rr.damping, car.suspension.rear.damping);
    s.vz = -50;
    for (const w of s.wheels) w.omega = 50 / car.wheelRadius;
    sim.advance(STEP);
    close(s.wheels.reduce((total, w) => total + w.normalLoad, 0), car.mass * car.gravity + s.downforce);
    assert.ok(Math.abs(s.downforce - .5 * car.airDensity * 2500 * car.liftArea) < 10);
    sim.reset();
    assert.equal(sim.state.speed, 0);
    assert.equal(sim.car, car);
  }
});

test('all gears engage in sequence and cars brake to rest on dry asphalt', () => {
  const times = [], distances = [];
  for (const car of cars) {
    const sim = createPhysics(car), s = sim.state;
    let next = 2, brake, launch;
    for (let i = 0; i < 32 / STEP; i++) {
      sim.advance(STEP, gas);
      if (s.gear >= next) assert.equal(s.gear, next++);
      assert.ok(s.rpm >= car.idleRPM && s.rpm <= car.redlineRPM);
      if (s.gear < car.ratios.length) assert.equal(s.powertrain.limiter, false);
      if (s.speed >= 100 / 3.6) launch ??= s.steps * STEP;
    }
    assert.ok(launch > 0);
    times.push(launch);
    assert.equal(next, car.ratios.length + 1);
    assert.equal(s.gear, car === FORMULA ? 8 : 6);
    for (let i = 0; i < 12 / STEP && s.speed > 0; i++) {
      if (s.speed <= 100 / 3.6) brake ??= s.distance;
      sim.advance(STEP, { brake: 1 });
    }
    assert.equal(s.speed, 0);
    assert.equal(s.gear, 1);
    distances.push(s.distance - brake);
  }
  assert.equal(times.length, 3);
  assert.ok(times[2] < Math.min(times[0], times[1]));
  assert.ok(distances[2] < Math.min(distances[0], distances[1]));
});

test('Porsche playback follows actual crank speed while Formula rival audio can reach gear eight', () => {
  const race = createRace(course, 2, [fleet[0], fleet[3]]);
  race.physics.state.rpm = 7150;
  race.cars[1].speed = 92;
  const { voices } = soundFrame(race, { course }, [fleet[0], fleet[3]]);
  assert.equal(voices[0].sourceRPM, 7150);
  assert.equal(voices[0].name, 'flat6');
  assert.equal(voices[1].gear, 8);
  assert.equal(voices[1].redline, FORMULA.redlineRPM);
});

test('each setup completes the assisted practice lap without wall contact', () => {
  for (const m of [fleet[0], fleet[1], fleet[3]]) {
    const r = createRace(course, 1, [m]);
    for (let i = 0; i < 70 / STEP && r.player.finish === null; i++) r.tick(gas);
    assert.ok(r.player.finish > 0);
    assert.equal(r.session.contacts, 0);
  }
});
