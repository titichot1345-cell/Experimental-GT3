import { sourceRPM } from './onboard.js';
import { vehicleFor } from '../physics/vehicles.js';
import { torqueAt } from '../physics/powertrain.js';
import { CAR } from '../physics/engine.js';
import { clamp } from '../race/course.js';

const unit = value => clamp(value, 0, 1);
export const defaults = { volume: .78, engine: .92, rivals: .62, effects: .8 };
export function profile(title = '') {
  return vehicleFor(title).sound ?? 'v8';
}
export function spatialVoice(name, speed, forward, side, closing, car = CAR) {
  const distance = Math.hypot(forward, side);
  const doppler = 343 / (343 - clamp(closing, -95, 95));
  const shaft = speed * car.finalDrive * 30 / (Math.PI * car.wheelRadius);
  let g = 0;
  while (g < car.ratios.length - 1 && shaft * car.ratios[g] > car.shiftUpRPM) g++;
  return {
    name, speed, gear: g + 1, load: .48 + .32 * unit(speed / 24),
    rpm: clamp(shaft * car.ratios[g] + 180, car.idleRPM, car.redlineRPM) * doppler,
    gain: .54 * unit((130 - distance) / 32) / (1 + (distance / 10) ** 1.32),
    pan: .84 * side / Math.max(2, distance), brightness: .65 / (1 + distance * .042) * (forward < 0 ? .78 : 1)
  };
}
export function soundFrame(race, pack, models, mix = defaults, far = false) {
  const s = race.physics.state, d = s.powertrain;
  const spec = race.physics.car;
  const voices = [{ name: profile(models[0].title), speed: s.speed, rpm: s.rpm,
    gear: s.gear, load: unit(d.engineTorque / (spec.curve ? torqueAt(spec, s.rpm) : 480)), cut: d.limiter,
    gain: s.stint?.empty ? 0 : far ? .76 : 1, pan: 0, brightness: far ? .38 : .82 }];
  const sn = Math.sin(s.heading), cs = Math.cos(s.heading);
  for (let i = 1; i < race.cars.length; i++) {
    const other = race.cars[i], p = pack.course.at(other.distance, other.offset);
    const x = p.x - s.x, z = p.z - s.z;
    const approaching = ((s.vx - Math.sin(p.heading) * other.speed) * x +
      (s.vz + Math.cos(p.heading) * other.speed) * z) / Math.max(1, Math.hypot(x, z));
    voices.push(spatialVoice(profile(models[i].title), other.speed,
      x * sn - z * cs, x * cs + z * sn, approaching, other.spec));
  }
  for (let i = 0; i < voices.length; i++) {
    const voice = voices[i], car = race.cars[i].spec;
    // Named setups already supply engine RPM directly to their sound profiles.
    voice.sourceRPM = car.sound ? voice.rpm : sourceRPM(voice.rpm);
    if (car.sound) voice.redline = car.redlineRPM;
  }
  let slip = 0, kerb = 0, gravel = 0, grass = 0;
  const moving = unit(s.speed / 9);
  for (const w of s.wheels) {
    const spin = Math.max(0, Math.abs(w.slipRatio) - .092) * 3.4;
    const slide = Math.max(0, Math.abs(w.slipAngle) - .046) * 9;
    slip = Math.max(slip, unit(spin + slide) * unit(Math.max(s.speed, Math.abs(w.omega) * spec.wheelRadius) / 8));
    const x = s.x + sn * w.longitudinal + cs * w.lateral;
    const z = s.z - cs * w.longitudinal + sn * w.lateral;
    // Include the outer shoulder of the tyre where it first crosses a kerb.
    const edge = Math.sign(w.lateral) * .155;
    const material = pack.surface?.(x + cs * edge, z + sn * edge);
    if (material === 'kerb') kerb = moving;
    if (material === 'gravel') gravel = moving;
    if (material === 'grass') grass = moving;
  }
  const location = pack.course.length ? ((race.player.distance % pack.course.length) + pack.course.length) % pack.course.length : race.player.distance;
  const straight = pack.title === 'Spa-1992-Mobile' && (location < 165 || location > pack.course.length - 240);
  return { ...mix, voices, slip, kerb, gravel, grass, echo: straight ? .34 : .102,
    contacts: race.session.contacts, impact: race.session.impact ?? 0 };
}
