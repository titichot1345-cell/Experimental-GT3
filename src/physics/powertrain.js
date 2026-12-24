import { TYRE } from './tyre.js';

export const DRIVE = Object.freeze({
  inertia: .19,             // crank and flywheel, kg m²
  clutchCapacity: 680,      // N m at the crank
  shiftDuration: .105,      // seconds of torque handover
  coupling: 16,             // N m per rad/s across the rear axle
  maxBias: .32              // fraction of input torque transferable between hubs
});
const rpmPerRad = 30 / Math.PI;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ratio = (car, gear) => car.ratios[gear - 1] * car.finalDrive;

export function createPowertrain(car) {
  return { omega: car.idleRPM / rpmPerRad, shaftRPM: 0, clutch: 0, clutchTorque: 0,
    engineTorque: 0, shiftTime: 0, axleTorque: 0, transferTorque: 0, limiter: false };
}

// Road speed schedules the shift. Check rear hub speed as well before downshifting.
export function updateGear(s, car, brake, step) {
  if (s.steps < s.nextShiftStep) return;
  const { gear } = s;
  const road = Math.max(0, s.longitudinalSpeed) / car.wheelRadius;
  const shiftRPM = road * ratio(car, gear) * rpmPerRad;
  const hubs = (Math.max(0, s.wheels[2].omega) + Math.max(0, s.wheels[3].omega)) / 2;
  // The driven tyres run slightly faster than road speed under load.
  // Allow up to 10% slip correction only with a coupled driveline.
  const coupled = car.drive && s.powertrain.clutch > .8;
  const upRPM = coupled ? Math.max(shiftRPM, Math.min(shiftRPM / .9, s.rpm)) : shiftRPM;
  if (!brake && gear < car.ratios.length && upRPM > car.shiftUpRPM) {
    s.gear++;
  } else if (gear > 1 && shiftRPM < car.shiftDownRPM &&
    Math.max(road, hubs) * ratio(car, gear - 1) * rpmPerRad < car.shiftUpRPM - 300) {
    s.gear--;
  }
  if (s.gear !== gear) {
    s.nextShiftStep = s.steps + Math.ceil(car.shiftHoldSeconds / step);
    s.powertrain.shiftTime = (car.drive ?? DRIVE).shiftDuration;
  }
}

// A viscous limited-slip coupling opposes hub speed difference. Equal and
// opposite torques conserve the axle sum and dissipate energy in the coupling.
export function splitTorque(torque, left, right) {
  const cap = DRIVE.maxBias * Math.abs(torque);
  const transfer = clamp(DRIVE.coupling * (right.omega - left.omega), -cap, cap);
  left.driveTorque = torque / 2 + transfer;
  right.driveTorque = torque / 2 - transfer;
  return transfer;
}

// Piecewise-linear full-load torque in N m. Bound interpolated power
// between knots as well, since power is torque times angular velocity.
export function torqueAt(car, rpm) {
  const curve = car.curve;
  if (!curve) return Math.max(250, 525 - 180 * ((rpm - 4900) / 3900) ** 2);
  const r = clamp(rpm, car.idleRPM, car.redlineRPM);
  let i = 1;
  while (i < curve.length - 1 && curve[i][0] < r) i++;
  const a = curve[i - 1], b = curve[i];
  const torque = a[1] + (b[1] - a[1]) * (r - a[0]) / (b[0] - a[0]);
  return Math.min(torque, car.powerKW * 1000 * rpmPerRad / r);
}

// Solve the clutch impulse that would match crank and mean hub speeds at the
// end of this substep. Limit it to the available friction torque. This includes
// the tyre reactions that integrateWheel will apply to the hubs.
export function advancePowertrain(s, car, input, dt) {
  const drive = car.drive ?? DRIVE;
  const d = s.powertrain, left = s.wheels[2], right = s.wheels[3];
  if (s.stint?.empty) {
    Object.assign(d, {omega:0, engineTorque:0, clutch:0, clutchTorque:0, axleTorque:0, transferTorque:0, limiter:false});
    left.driveTorque = right.driveTorque = s.rpm = 0;
    return;
  }
  const g = ratio(car, s.gear);
  const mean = (left.omega + right.omega) / 2;
  d.shaftRPM = mean * g * rpmPerRad;
  const idle = car.idleRPM / rpmPerRad, redline = car.redlineRPM / rpmPerRad;
  const throttle = input.brake > 0 ? 0 : input.throttle;
  const shift = d.shiftTime / drive.shiftDuration;
  d.shiftTime = Math.max(0, d.shiftTime - dt);
  const capacity = 1 - s.aids.tcCut;
  const torque = torqueAt(car, s.rpm);
  d.limiter = d.omega >= redline || (d.limiter && s.rpm > car.redlineRPM - 160);
  const gas = d.limiter ? 0 : throttle * capacity * (1 - .85 * shift);
  const drag = Math.min(85, .15 * (d.omega - idle));
  d.engineTorque = gas * torque - (1 - gas) * drag;
  const freeCrank = d.omega + d.engineTorque * dt / drive.inertia;
  const freeHubs = mean - (left.fx + right.fx) * car.wheelRadius * dt / (2 * TYRE.inertia);
  const slip = freeCrank - g * freeHubs;
  const efficiency = slip >= 0 ? car.efficiency : 1 / car.efficiency;
  const inverseInertia = 1 / drive.inertia + g * g * efficiency / (2 * TYRE.inertia);
  const syncTorque = slip / (dt * inverseInertia);
  // Disengage during service braking and near idle on lift-off. The optional
  // clutch pedal overrides the automatic launch and shift engagement.
  const launch = throttle > 0 ? (s.rpm - car.idleRPM) / (drive.launchRange ?? 1600) : 0;
  const rolling = (d.shaftRPM - car.idleRPM) / 650;
  const automatic = clamp(Math.max(launch, rolling), 0, 1);
  // Keep the clutch open until the crank has spun down after a stop or
  // free rev. Stored flywheel energy must not launch the car on pedal release.
  const open = input.brake > 0 || (throttle === 0 && slip > 0);
  const target = open ? 0 : Math.min(automatic, 1 - input.clutch, 1 - .55 * shift);
  d.clutch = Math.min(target, d.clutch + dt * 10);
  const limit = d.clutch * drive.clutchCapacity;
  const available = (freeCrank - idle) * drive.inertia / dt;
  d.clutchTorque = clamp(syncTorque, -limit, Math.min(limit * capacity, Math.max(0, available)));
  d.omega = clamp(freeCrank - d.clutchTorque * dt / drive.inertia, idle, redline);
  s.rpm = clamp(d.omega * rpmPerRad, car.idleRPM, car.redlineRPM);
  d.axleTorque = d.clutchTorque * g * efficiency;
  d.transferTorque = splitTorque(d.axleTorque, left, right);
}
