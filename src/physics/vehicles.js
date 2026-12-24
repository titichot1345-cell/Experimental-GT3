import { CAR } from './engine.js';
import { SUSPENSION } from './suspension.js';
import { DRIVE } from './powertrain.js';

// SI units. These are sprint setups, with fixed driver/fuel allowances.
// See docs/VEHICLES.md for manufacturer references and tuning assumptions.
function setup(values) {
  const { curve, ratios, suspension, drive } = values;
  const axle = ([spring, damping]) => Object.freeze({ spring, damping });
  return Object.freeze({
    ...CAR, ...values,
    ratios: Object.freeze(ratios),
    curve: Object.freeze(curve.map(Object.freeze)),
    suspension: Object.freeze({ ...SUSPENSION, ...suspension,
      front: axle(suspension.front), rear: axle(suspension.rear) }),
    drive: Object.freeze({ ...DRIVE, ...drive })
  });
}

export const PORSCHE = setup({
  id: '992', sound: 'flat6', engine: 'Flat-6', powerKW: 416,
  mass: 1350, wheelbase: 2.507, wheelRadius: .337, frontTrack: 1.67, rearTrack: 1.65,
  rearLoadFraction: .59, yawInertia: 1900, brakeFrontFraction: .555, maxBrakeForce: 27200,
  dragArea: 1.08, liftArea: 2.62, aeroFrontFraction: .415, grip: 1.43, corneringStiffness: 86000, efficiency: .91,
  idleRPM: 1600, shiftUpRPM: 8850, shiftDownRPM: 5650, redlineRPM: 9250,
  finalDrive: 4.15, ratios: [2.54, 1.97, 1.59, 1.325, 1.14, .995],
  curve: [[1600, 275], [3600, 385], [5100, 455], [6650, 490], [8100, 490], [8700, 455], [9250, 395]],
  drive: { inertia: .162, launchRange: 3950, shiftDuration: .078 },
  suspension: { cgHeight: .325, pitchInertia: 1670, rollInertia: 540,
    front: [121000, 4600], rear: [148000, 5400] }
});

export const AMG = setup({
  id: 'amg', sound: 'v8', engine: 'V8', powerKW: 404,
  mass: 1400, wheelbase: 2.63, wheelRadius: .34, frontTrack: 1.68, rearTrack: 1.65,
  rearLoadFraction: .52, yawInertia: 2260, brakeFrontFraction: .605, maxBrakeForce: 27400,
  dragArea: 1.065, liftArea: 2.48, aeroFrontFraction: .48, grip: 1.415, corneringStiffness: 90000, efficiency: .905,
  idleRPM: 1200, shiftUpRPM: 7380, shiftDownRPM: 4400, redlineRPM: 7800,
  finalDrive: 3.62, ratios: [2.58, 1.94, 1.545, 1.29, 1.105, .955],
  curve: [[1200, 355], [2800, 518], [4200, 617], [5100, 650], [6100, 625], [6800, 568], [7380, 506], [7800, 430]],
  drive: { inertia: .225, launchRange: 3100, clutchCapacity: 810, shiftDuration: .092 },
  suspension: { cgHeight: .347, pitchInertia: 2020, rollInertia: 626,
    front: [144000, 5150], rear: [131000, 4950] }
});

export const FORMULA = setup({
  id: 'formula', sound: 'hybrid', engine: 'V6 Hybrid', powerKW: 745,
  mass: 790, wheelbase: 3.72, wheelRadius: .333, frontTrack: 1.64, rearTrack: 1.60,
  rearLoadFraction: .545, yawInertia: 1530, brakeFrontFraction: .56, maxBrakeForce: 43000,
  dragArea: 1.27, liftArea: 5.65, aeroFrontFraction: .455, grip: 1.70, corneringStiffness: 76500, efficiency: .94,
  idleRPM: 3900, shiftUpRPM: 12000, shiftDownRPM: 8050, redlineRPM: 15000,
  shiftHoldSeconds: .145, finalDrive: 3.5, ratios: [3.86, 2.85, 2.26, 1.9, 1.67, 1.50, 1.36, 1.23],
  // Combined engine and motor torque. No separate energy store is simulated.
  curve: [[3900, 336], [6000, 490], [8100, 596], [10000, 645], [11250, 633],
    [12000, 590], [13000, 495], [15000, 305]],
  drive: { inertia: .103, launchRange: 4200, clutchCapacity: 845, shiftDuration: .035 },
  suspension: { cgHeight: .255, pitchInertia: 1490, rollInertia: 340,
    front: [245000, 5300], rear: [275000, 5800] }
});

export function vehicleFor(title = '') {
  if (/Porsche| 0[23]$/i.test(title)) return PORSCHE;
  if (/Formula|\bF1\b| 04$/i.test(title)) return FORMULA;
  if (/AMG| 01$/i.test(title)) return AMG;
  return CAR;
}
