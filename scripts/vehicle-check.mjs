// Repeatable straight-line comparison. No track, opponents, or driver steering.
import { createPhysics, STEP } from '../src/physics/engine.js';
import { PORSCHE, AMG, FORMULA } from '../src/physics/vehicles.js';
import { torqueAt } from '../src/physics/powertrain.js';

for (const car of [PORSCHE, AMG, FORMULA]) {
  const sim = createPhysics(car), s = sim.state;
  const shifts = [];
  let sprint, double, brake, cuts = 0, peak = 0;
  for (let rpm = car.idleRPM; rpm <= car.redlineRPM; rpm++) {
    peak = Math.max(peak, torqueAt(car, rpm) * rpm * Math.PI / 30000);
  }
  for (let i = 0; i < 45 / STEP; i++) {
    const prev = s.gear;
    sim.advance(STEP, { throttle: 1 });
    if (s.powertrain.limiter && s.gear < car.ratios.length) cuts++;
    if (s.gear > prev) shifts.push(Math.round(s.speed * 3.6));
    if (s.speed * 3.6 >= 100) sprint ??= s.steps * STEP;
    if (s.speed * 3.6 >= 200) double ??= s.steps * STEP;
  }
  const speed = s.speed * 3.6;
  for (let i = 0; i < 20 / STEP && s.speed > 0; i++) {
    const before = s.speed, d = s.distance;
    sim.advance(STEP, { brake: 1 });
    if (before > 100 / 3.6 && s.speed <= 100 / 3.6) {
      brake = d + (s.distance - d) * (before - 100 / 3.6) / (before - s.speed);
    }
  }
  if (!sprint || !double || !brake || s.speed !== 0) throw new Error('Incomplete run for ' + car.id);
  console.log(car.id, {
    peakKW: peak.toFixed(1), secondsTo100: sprint.toFixed(2), secondsTo200: double.toFixed(2),
    kmhAfter45s: speed.toFixed(1), metres100ToStop: (s.distance - brake).toFixed(1),
    shiftKmh: shifts, limiterTicksBeforeTopGear: cuts
  });
}
