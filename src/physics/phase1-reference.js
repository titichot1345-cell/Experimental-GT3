// SI units: metres, seconds, kilograms, radians, newtons.
// Original generic GT3-inspired prototype parameters, not homologated vehicle data.
export const CAR = Object.freeze({
  mass: 1320,
  wheelbase: 2.8,
  wheelRadius: 0.33,
  gravity: 9.81,
  airDensity: 1.225,
  dragArea: 0.92,
  liftArea: 2.4,
  rollingCoefficient: 0.015,
  grip: 1.35,
  rearLoadFraction: 0.55,
  maxBrakeForce: 20000,
  maxSteer: 0.47,
  steeringRate: 2.2,
  ratios: Object.freeze([3.05, 2.15, 1.65, 1.32, 1.09, 0.91]),
  finalDrive: 3.65,
  efficiency: 0.88,
  idleRPM: 1000,
  redlineRPM: 7800,
  shiftUpRPM: 7300,
  shiftDownRPM: 4200
});
export const STEP = 1 / 120;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
function initialState() {
  return { x: 0, z: 0, vx: 0, vz: 0, heading: 0, speed: 0,
    gear: 1, rpm: CAR.idleRPM, steerAngle: 0, accel: 0, lateralAccel: 0,
    drag: 0, downforce: 0, driveForce: 0, brakeRequest: 0, brakeForce: 0,
    rollingResistance: 0, distance: 0, steps: 0 };
}
function wheelRPM(speed, gear) {
  return speed / CAR.wheelRadius * 60 / (2 * Math.PI) * CAR.ratios[gear - 1] * CAR.finalDrive;
}
function torque(rpm) {
  // Smooth, broad nominal 500 Nm torque curve, reduced near redline.
  const normalized = (rpm - 4900) / 3900;
  return Math.max(250, 525 - 180 * normalized * normalized);
}
export function createPhysics() {
  const state = initialState();
  let accumulator = 0;
  function tick(input) {
    const throttle = clamp(input.throttle, 0, 1);
    const brake = clamp(input.brake, 0, 1);
    const steer = clamp(input.steer, -1, 1);
    const v = state.speed;
    if (wheelRPM(v, state.gear) > CAR.shiftUpRPM && state.gear < CAR.ratios.length) {
      state.gear++;
    } else if (state.gear > 1 && wheelRPM(v, state.gear) < CAR.shiftDownRPM &&
        wheelRPM(v, state.gear - 1) < CAR.shiftUpRPM - 300) {
      state.gear--;
    }
    state.rpm = clamp(Math.max(CAR.idleRPM + throttle * 1400, wheelRPM(v, state.gear)),
      CAR.idleRPM, CAR.redlineRPM);
    const steerTarget = steer * CAR.maxSteer;
    state.steerAngle += clamp(steerTarget - state.steerAngle, -CAR.steeringRate * STEP, CAR.steeringRate * STEP);
    const dynamicPressure = 0.5 * CAR.airDensity * v * v;
    state.drag = CAR.dragArea * dynamicPressure;
    state.downforce = CAR.liftArea * dynamicPressure;
    const normalForce = CAR.mass * CAR.gravity + state.downforce;
    const frictionCapacity = CAR.grip * normalForce;
    const targetCurvature = Math.tan(state.steerAngle) / CAR.wheelbase;
    // Kinematic bicycle with a deliberately conservative lateral grip cap.
    const lateralDemand = CAR.mass * v * v * targetCurvature;
    const lateralForce = clamp(lateralDemand, -frictionCapacity * 0.85, frictionCapacity * 0.85);
    const longitudinalCapacity = Math.sqrt(Math.max(0, frictionCapacity ** 2 - lateralForce ** 2));
    const limiter = wheelRPM(v, state.gear) >= CAR.redlineRPM ? 0 : 1;
    const requestedDrive = brake > 0 ? 0 : throttle * limiter * torque(state.rpm) *
      CAR.ratios[state.gear - 1] * CAR.finalDrive * CAR.efficiency / CAR.wheelRadius;
    state.driveForce = Math.min(requestedDrive, longitudinalCapacity, CAR.grip * normalForce * CAR.rearLoadFraction);
    state.brakeRequest = brake * CAR.maxBrakeForce;
    // A forward-only model must not apply more opposing force than the
    // available forward momentum plus the drive impulse. Report applied force
    // rather than pedal demand at zero speed or during the final stopping step.
    const availableForce = CAR.mass * v / STEP + state.driveForce;
    state.drag = Math.min(state.drag, availableForce);
    state.rollingResistance = Math.min(CAR.rollingCoefficient * CAR.mass * CAR.gravity,
      Math.max(0, availableForce - state.drag));
    state.brakeForce = Math.min(state.brakeRequest, longitudinalCapacity,
      Math.max(0, availableForce - state.drag - state.rollingResistance));
    const force = state.driveForce - state.brakeForce - state.drag - state.rollingResistance;
    const nextSpeed = Math.max(0, v + force / CAR.mass * STEP);
    const averageSpeed = (v + nextSpeed) / 2;
    const curvature = v > 0.01
      ? lateralForce / (CAR.mass * v * v)
      : targetCurvature;
    const yawDelta = averageSpeed * curvature * STEP;
    const middleHeading = state.heading + yawDelta / 2;
    state.x += Math.sin(middleHeading) * averageSpeed * STEP;
    state.z -= Math.cos(middleHeading) * averageSpeed * STEP;
    state.heading = Math.atan2(Math.sin(state.heading + yawDelta), Math.cos(state.heading + yawDelta));
    state.speed = nextSpeed;
    state.vx = Math.sin(state.heading) * nextSpeed;
    state.vz = -Math.cos(state.heading) * nextSpeed;
    state.accel = (nextSpeed - v) / STEP;
    state.lateralAccel = lateralForce / CAR.mass;
    state.distance += averageSpeed * STEP;
    state.steps++;
  }
  return {
    state,
    reset() { Object.assign(state, initialState()); accumulator = 0; },
    advance(seconds, input = {}) {
      // Bound catch-up after tab suspension; fixed-step physics does not depend on rendering FPS.
      const controls = input !== null && typeof input === "object" ? input : {};
      accumulator += clamp(seconds, 0, 0.25);
      while (accumulator + 1e-10 >= STEP) {
        tick(controls);
        accumulator = Math.max(0, accumulator - STEP);
      }
    }
  };
}
