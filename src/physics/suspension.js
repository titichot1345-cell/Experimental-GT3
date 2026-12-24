// Small-angle sprung body on four independent vertical spring/damper units.
// Nominal wheel rates include the motion ratio. SI throughout.
export const SUSPENSION = Object.freeze({
  cgHeight: .34,           // m above the contact plane
  pitchInertia: 1850,      // kg m²
  rollInertia: 580,
  front: Object.freeze({ spring: 135000, damping: 4600 }),
  rear: Object.freeze({ spring: 105000, damping: 5100 }),
  padHeight: .030,         // m of prescribed travel on the test rig
  padDuration: .8,         // s up and back down
  bumpStart: .035,         // m beyond the static ride position
  bumpRate: 260000         // additional N/m in compression
});

export function createSuspension() {
  return { heave: 0, heaveRate: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0 };
}

export function createCorner(front, preload, chassis = SUSPENSION) {
  const { spring, damping } = front ? chassis.front : chassis.rear;
  return { padTime: 0, padHeight: 0, padSpeed: 0, roadHeight: 0, roadSpeed: 0,
    springRate: spring, damping, preload, compression: 0, compressionRate: 0,
    springForce: preload, damperForce: 0, normalLoad: preload, inContact: true };
}

// A raised-cosine pad supplies a repeatable, independent wheel displacement.
// The pad reaches both ends at zero speed, even when other pads are active.
export function advancePad(w, dt) {
  w.padTime = Math.max(0, w.padTime - dt);
  const phase = 2 * Math.PI * w.padTime / SUSPENSION.padDuration;
  w.padHeight = SUSPENSION.padHeight * (1 - Math.cos(phase)) / 2;
  w.padSpeed = w.padTime > 0 ? -SUSPENSION.padHeight * Math.PI * Math.sin(phase) / SUSPENSION.padDuration : 0;
}

// The flat lab constrains net vertical acceleration to zero. Find the common
// heave velocity that balances weight + downforce without pulling on the road.
// Unloaded corners drop out of the solve. Removing a negative reaction can
// only reduce the required velocity, so at most four passes are needed.
export function solveLoads(body, wheels, totalLoad) {
  for (const w of wheels) {
    w.compression = w.padHeight + w.roadHeight + body.heave - w.longitudinal * body.pitch - w.lateral * body.roll;
    w.compressionRate = w.padSpeed + w.roadSpeed - w.longitudinal * body.pitchRate - w.lateral * body.rollRate;
    w.springForce = w.preload + w.springRate * w.compression +
      SUSPENSION.bumpRate * Math.max(0, w.compression - SUSPENSION.bumpStart);
    w.inContact = true;
  }
  let retry;
  do {
    let force = 0, damping = 0;
    for (const w of wheels) {
      if (!w.inContact) continue;
      force += w.springForce + w.damping * w.compressionRate;
      damping += w.damping;
    }
    body.heaveRate = damping > 0 ? (totalLoad - force) / damping : 0;
    retry = false;
    for (const w of wheels) {
      if (!w.inContact) continue;
      const reaction = w.springForce + w.damping * (w.compressionRate + body.heaveRate);
      w.normalLoad = Math.max(0, reaction);
      if (w.normalLoad === 0) {
        w.inContact = false;
        retry = true;
      }
    }
  } while (retry);
  for (const w of wheels) {
    w.compressionRate += body.heaveRate;
    w.damperForce = w.damping * w.compressionRate;
  }
}

// Positive pitch raises the nose. Positive roll raises the right side.
// A contact force at ground level drives the body angles. Spring/damper
// reactions at the actual wheel offsets supply the restoring moments.
export function advanceBody(body, wheels, groundForward, groundRight, downforce, aeroFrontFraction, dt, chassis = SUSPENSION) {
  let pitchMoment = chassis.cgHeight * groundForward;
  let rollMoment = chassis.cgHeight * groundRight;
  for (const w of wheels) {
    const aero = downforce * (w.front ? aeroFrontFraction : 1 - aeroFrontFraction) / 2;
    const excess = w.normalLoad - w.preload - aero;
    pitchMoment += w.longitudinal * excess;
    rollMoment += w.lateral * excess;
  }
  body.pitchRate += pitchMoment / chassis.pitchInertia * dt;
  body.rollRate += rollMoment / chassis.rollInertia * dt;
  body.pitch += body.pitchRate * dt;
  body.roll += body.rollRate * dt;
  body.heave += body.heaveRate * dt;
}
