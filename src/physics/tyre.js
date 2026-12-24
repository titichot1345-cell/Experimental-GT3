// Original, simplified tyre model in SI units. Not a calibrated tyre data set.
export const TYRE = Object.freeze({
  longitudinalStiffness: 65000, // N per unit slip ratio, per tyre
  corneringStiffness: 45000,    // N per radian, nominal tyre at the mean static load
  slipReferenceSpeed: 3.5,      // m/s; avoids a singularity near zero speed
  inertia: 2.2                 // kg m^2, nominal wheel + rotating assembly
});
const finite = v => Number.isFinite(v) ? v : 0;

export function contactPatch({ longitudinalSpeed, lateralSpeed, omega, radius, normalLoad, grip,
  corneringStiffness = TYRE.corneringStiffness }) {
  const u = finite(longitudinalSpeed), v = finite(lateralSpeed);
  const wheelSpeed = finite(omega) * Math.max(0, finite(radius));
  const load = Math.max(0, finite(normalLoad));
  const limit = Math.max(0, finite(grip)) * load;
  const slipRatio = (wheelSpeed - u) / Math.max(TYRE.slipReferenceSpeed, Math.abs(u), Math.abs(wheelSpeed));
  const slipAngle = Math.atan2(v, Math.max(TYRE.slipReferenceSpeed, Math.abs(u)));

  // The force has a restoring sign in the lateral direction. Limit the
  // combined longitudinal/lateral demand to an isotropic friction circle.
  const demandX = TYRE.longitudinalStiffness * slipRatio;
  const demandY = -Math.max(0, finite(corneringStiffness)) * slipAngle;
  const demand = Math.hypot(demandX, demandY);
  // A quadratic shoulder connects the linear range to peak grip. A locked
  // or spinning tyre loses up to 20% of its peak with increasing wheel slip.
  let scale = 1;
  if (demand > .75 * limit) {
    const x = limit > 0 ? demand / limit : Infinity;
    const peak = x < 1.25 ? 1 - (1.25 - x) ** 2 : 1;
    const excess = Math.max(0, Math.abs(slipRatio) - 1.25 * limit / TYRE.longitudinalStiffness);
    const sliding = 1 - .2 * excess / (.16 + excess);
    scale = peak * sliding * limit / demand;
  }
  const fx = demandX * scale, fy = demandY * scale;
  return { slipRatio, slipAngle, fx, fy, gripLimit: limit,
    utilization: limit > 0 ? Math.min(1, Math.hypot(fx, fy) / limit) : 0 };
}

// Apply drive and contact torque first; a passive brake can remove angular
// momentum but never drive the wheel through zero in the opposite direction.
export function integrateWheel(omega, driveTorque, brakeTorque, contactForce, radius, dt) {
  const free = omega + (driveTorque - contactForce * radius) * dt / TYRE.inertia;
  const stoppingTorque = Math.abs(free) * TYRE.inertia / dt;
  const applied = Math.min(Math.max(0, brakeTorque), stoppingTorque);
  const next = applied >= stoppingTorque ? 0 : Math.sign(free) * (Math.abs(free) - applied * dt / TYRE.inertia);
  return { omega: next, brakeTorqueApplied: applied };
}
