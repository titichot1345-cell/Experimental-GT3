import { TYRE } from './tyre.js';

export const SURFACES = Object.freeze(['dry', 'wet', 'split']);
export function surfaceFactor(surface, wheel) {
  return surface === 'wet' || (surface === 'split' && wheel.lateral < 0) ? .55 : 1;
}

const unit = v => Math.min(1, Math.max(0, v));
// Keep slip near the shoulder of the combined-force curve. Read the current
// contact sample before applying drive and brake torques to either rear wheel.
const target = w => Math.min(.15, Math.max(.035, 1.12 * w.gripLimit / TYRE.longitudinalStiffness));

export function createAssists() {
  return { tcIntegral: 0, tcCut: 0, absCut: 0 };
}

export function updateAssists(s, input, dt) {
  const { setup, aids, wheels } = s;
  if (setup.tc && input.throttle > 0 && !input.brake && input.clutch < 1) {
    const error = Math.max(wheels[2].slipRatio - target(wheels[2]), wheels[3].slipRatio - target(wheels[3]));
    aids.tcIntegral = unit(aids.tcIntegral + dt * 60 * error);
    aids.tcCut = unit(aids.tcIntegral + 3 * error);
  } else {
    aids.tcIntegral = aids.tcCut = 0;
  }

  aids.absCut = 0;
  for (const w of wheels) {
    if (setup.abs && input.brake > 0 && Math.abs(w.longitudinalSpeed) > 2.5) {
      const brakingSlip = -Math.sign(w.longitudinalSpeed) * w.slipRatio;
      const error = brakingSlip - target(w);
      w.absIntegral = unit(w.absIntegral + dt * 100 * error);
      w.absCut = unit(w.absIntegral + 5 * error);
      aids.absCut = Math.max(aids.absCut, w.absCut);
    } else {
      w.absIntegral = w.absCut = 0;
    }
    w.brakeTorqueCommand = w.brakeTorqueRequested * (1 - w.absCut);
  }
}
