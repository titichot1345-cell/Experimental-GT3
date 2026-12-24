import { createStint, advanceStint, tyreGrip } from './stint.js';
import { CAR as FOUNDATION_CAR, STEP } from './phase1-reference.js';
import { createPowertrain, updateGear, advancePowertrain } from './powertrain.js';
import { SURFACES, surfaceFactor, createAssists, updateAssists } from './assists.js';
import { TYRE, contactPatch, integrateWheel } from './tyre.js';
import { SUSPENSION, createCorner, createSuspension, advancePad, solveLoads, advanceBody } from './suspension.js';

// The approved Phase 1 SI parameters and 120 Hz public clock are retained.
// New geometry/inertia/tyre numbers are illustrative assumptions only.
export { STEP };
export const SUBSTEPS = 8;
export const CAR = Object.freeze({
  ...FOUNDATION_CAR,
  frontTrack: 1.62,
  rearTrack: 1.62,
  yawInertia: 2100,       // kg m^2
  aeroFrontFraction: .50,
  brakeFrontFraction: .60,
  shiftHoldSeconds: .25,
  stopSpeed: .045         // m/s; settling threshold, not actual tyre stiction
});
const DT = STEP / SUBSTEPS;
function wheelLayout(car) {
  const front = car.wheelbase * car.rearLoadFraction;
  const rear = front - car.wheelbase;
  return Object.freeze(['FL', 'FR', 'RL', 'RR'].map((id, i) => Object.freeze({
    id, longitudinal: i < 2 ? front : rear,
    lateral: (i % 2 ? .5 : -.5) * (i < 2 ? car.frontTrack : car.rearTrack),
    front: i < 2, driven: i >= 2
  })));
}
export const WHEEL_LAYOUT = wheelLayout(CAR);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : 0));
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const normInput = input => {
  const u = input && typeof input === 'object' ? input : {};
  return { clutch: clamp(u.clutch, 0, 1), throttle: clamp(u.throttle, 0, 1),
    brake: clamp(u.brake, 0, 1), steer: clamp(u.steer, -1, 1) };
};
function bodyVelocity(s) {
  const sin = Math.sin(s.heading), cos = Math.cos(s.heading);
  return { u: sin * s.vx - cos * s.vz, v: cos * s.vx + sin * s.vz, sin, cos };
}
// Planar rigid chassis with individual wheel slip, wheel spin and yaw moment.
// Spring and damper reactions set each tyre's friction budget every substep.
export function createPhysics(car = CAR, stintOptions = null) {
  const layout = car === CAR ? WHEEL_LAYOUT : wheelLayout(car);
  const chassis = car.suspension ?? SUSPENSION;
  function staticAxleShare(wheel) {
    return wheel.front ? 1 - car.rearLoadFraction : car.rearLoadFraction;
  }
  function preload(wheel, mass = car.mass) {
    return mass * car.gravity * staticAxleShare(wheel) / 2;
  }
  function initialState(setup = { abs: true, tc: true, surface: 'dry' }, stint = stintOptions ? createStint(car, stintOptions) : null) {
    return { x: 0, z: 0, vx: 0, vz: 0, heading: 0, yawRate: 0, speed: 0,
      longitudinalSpeed: 0, lateralSpeed: 0, gear: 1, rpm: stint?.empty ? 0 : car.idleRPM, steerAngle: 0,
      accel: 0, lateralAccel: 0, longitudinalAccel: 0, drag: 0, downforce: 0,
      brakeRequest: 0, brakeForce: 0, driveForce: 0, rollingResistance: 0,
      netForceX: 0, netForceZ: 0, tireForceForward: 0, tireForceRight: 0,
      yawMoment: 0, stopCorrection: false, distance: 0, steps: 0, nextShiftStep: 0,
      setup, stint, mass: stint?.mass ?? car.mass, road: null, powertrain: stint?.empty ? {...createPowertrain(car), omega:0} : createPowertrain(car), aids: createAssists(), suspension: createSuspension(),
      wheels: layout.map(w => ({ ...w, ...createCorner(w.front, preload(w, stint?.mass), chassis),
        // Balance the front/rear linear yaw moments for equal small slip angles.
        corneringStiffness: (car.corneringStiffness ?? TYRE.corneringStiffness) * 2 * staticAxleShare(w),
        roadGrip: 1, roadRolling: 1, surfaceKind: 'road', omega: 0, angle: 0, steerAngle: 0, slipRatio: 0, slipAngle: 0, fx: 0, fy: 0,
        gripLimit: car.grip * surfaceFactor(setup.surface, w) * preload(w, stint?.mass), utilization: 0, longitudinalSpeed: 0,
        absIntegral: 0, absCut: 0, brakeTorqueCommand: 0,
        lateralSpeed: 0, driveTorque: 0, brakeTorqueRequested: 0, brakeTorqueApplied: 0 })) };
  }
  const state = initialState();
  let accumulator = 0;
  function substep(input) {
    const { throttle, brake, steer } = input;
    const mass = state.mass;
    const { u, v, sin, cos } = bodyVelocity(state);
    const speed = Math.hypot(state.vx, state.vz);
    const throttleEffective = brake > 0 ? 0 : throttle;
    const pressure = .5 * car.airDensity * speed ** 2;
    state.downforce = car.liftArea * pressure;
    // Sublinear tyre stiffness gain under aero loading.
    const stiffnessScale = car.corneringStiffness ? Math.sqrt(1 + state.downforce / (mass * car.gravity)) : 1;
    // Map digital steering travel to a nominal grip-limited turn radius.
    // Actual motion still comes only from the four contact forces and inertia.
    const lateralBudget = car.grip * (car.gravity + state.downforce / mass);
    const steeringLock = Math.min(car.maxSteer, Math.atan2(car.wheelbase * lateralBudget, speed ** 2));
    const steerTarget = steer * steeringLock;
    state.steerAngle += clamp(steerTarget - state.steerAngle, -car.steeringRate * DT, car.steeringRate * DT);
    state.drag = car.dragArea * pressure;
    const rollingScale = state.wheels.reduce((sum,w)=>sum+w.roadRolling,0)/4;
    state.rollingResistance = car.rollingCoefficient * mass * car.gravity * Math.min(1, speed / .5) * rollingScale;
    state.brakeRequest = brake * car.maxBrakeForce;
    let sumForward = 0, sumRight = 0, yawMoment = 0;
    let driveForce = 0, brakeForce = 0;
    for (const w of state.wheels) {
      if (w.padTime > 0) advancePad(w, DT);
    }
    const groundNormal=state.road ? 1/Math.hypot(1,state.road.gx,state.road.gz) : 1;
    solveLoads(state.suspension, state.wheels, mass * car.gravity * groundNormal + state.downforce);
    for (const [i, w] of state.wheels.entries()) {
      // Ackermann geometry gives the inside front wheel a tighter angle.
      const turn=Math.tan(state.steerAngle);
      w.steerAngle = w.front ? (state.road ? Math.atan2(turn,1-w.lateral*turn/car.wheelbase) : state.steerAngle) : 0;
      const c = Math.cos(w.steerAngle), t = Math.sin(w.steerAngle);
      const pointU = u - state.yawRate * w.lateral;
      const pointV = v + state.yawRate * w.longitudinal;
      w.longitudinalSpeed = c * pointU + t * pointV;
      w.lateralSpeed = -t * pointU + c * pointV;
      Object.assign(w, contactPatch({ longitudinalSpeed: w.longitudinalSpeed, lateralSpeed: w.lateralSpeed,
        omega: w.omega, radius: car.wheelRadius, normalLoad: w.normalLoad,
        grip: car.grip * surfaceFactor(state.setup.surface, w) * w.roadGrip * tyreGrip(state.stint, i, w.surfaceKind),
        corneringStiffness: w.corneringStiffness * stiffnessScale }));
      w.brakeTorqueRequested = state.brakeRequest * car.wheelRadius *
        (w.front ? car.brakeFrontFraction : 1 - car.brakeFrontFraction) / 2;
      const forward = c * w.fx - t * w.fy;
      const right = t * w.fx + c * w.fy;
      sumForward += forward;
      sumRight += right;
      yawMoment += w.longitudinal * right - w.lateral * forward;
      if (w.driven && throttleEffective > 0) driveForce += Math.max(0, forward);
      if (brake > 0) brakeForce += Math.max(0, -w.fx * Math.sign(w.longitudinalSpeed));
    }
    updateAssists(state, input, DT);
    advancePowertrain(state, car, input, DT);
    for (const w of state.wheels) {
      Object.assign(w, integrateWheel(w.omega, w.driveTorque, w.brakeTorqueCommand, w.fx, car.wheelRadius, DT));
      w.angle = wrap(w.angle + w.omega * DT);
    }
    state.tireForceForward = sumForward;
    state.tireForceRight = sumRight;
    state.yawMoment = yawMoment;
    state.driveForce = driveForce;
    state.brakeForce = brakeForce;
    // Rolling resistance acts at the road. Drag acts through the CG.
    const rolling = speed > 0 ? state.rollingResistance / speed : 0;
    advanceBody(state.suspension, state.wheels, sumForward - rolling * u, sumRight - rolling * v,
      state.downforce, car.aeroFrontFraction, DT, chassis);
    const resistance = state.drag + state.rollingResistance;
    const fx = sin * sumForward + cos * sumRight - (speed > 0 ? resistance * state.vx / speed : 0) -
      (state.road ? mass*car.gravity*state.road.gx*groundNormal**2 : 0);
    const fz = -cos * sumForward + sin * sumRight - (speed > 0 ? resistance * state.vz / speed : 0) -
      (state.road ? mass*car.gravity*state.road.gz*groundNormal**2 : 0);
    const beforeX = state.vx, beforeZ = state.vz;
    state.vx += fx / mass * DT;
    state.vz += fz / mass * DT;
    state.yawRate += yawMoment / (car.yawInertia * mass / car.mass) * DT;
    // Numerical settlement near standstill. No reverse gear, but the dynamic
    // chassis can slide backwards during a spin. Keep that signed velocity.
    if (throttleEffective === 0 && Math.hypot(state.vx, state.vz) < car.stopSpeed &&
      Math.abs(state.yawRate) < .04 && state.wheels.every(w => Math.abs(w.omega * car.wheelRadius) < .15)) {
      if (state.vx !== 0 || state.vz !== 0 || state.yawRate !== 0 || state.wheels.some(w => w.omega !== 0)) {
        state.stopCorrection = true;
      }
      state.vx = state.vz = state.yawRate = 0;
      for (const w of state.wheels) w.omega = 0;
    }
    state.heading = wrap(state.heading + state.yawRate * DT);
    const dx = (beforeX + state.vx) / 2 * DT;
    const dz = (beforeZ + state.vz) / 2 * DT;
    state.x += dx; state.z += dz; state.distance += Math.hypot(dx, dz);
    return { fx, fz };
  }
  function tick(input) {
    if (state.stint) {
      state.mass = state.stint.mass;
      for (const w of state.wheels) w.preload = preload(w, state.mass);
      if (state.stint.empty) input = { ...input, throttle: 0, clutch: 1 };
    }
    const oldSpeed = state.speed;
    updateGear(state, car, input.brake, STEP);
    let fx = 0, fz = 0;
    state.stopCorrection = false;
    for (let i = 0; i < SUBSTEPS; i++) {
      const force = substep(input);
      fx += force.fx; fz += force.fz;
    }
    state.netForceX = fx / SUBSTEPS;
    state.netForceZ = fz / SUBSTEPS;
    state.speed = Math.hypot(state.vx, state.vz);
    const { u, v, sin, cos } = bodyVelocity(state);
    state.longitudinalSpeed = u;
    state.lateralSpeed = v;
    state.accel = (state.speed - oldSpeed) / STEP;
    state.longitudinalAccel = (sin * state.netForceX - cos * state.netForceZ) / state.mass;
    state.lateralAccel = (cos * state.netForceX + sin * state.netForceZ) / state.mass;
    if (state.stint) advanceStint(state.stint, car, state, STEP);
    state.steps++;
  }
  return {
    state, car,
    bump(id) {
      const wheel = state.wheels.find(w => w.id === id);
      if (!wheel || wheel.padTime > 0) return false;
      wheel.padTime = SUSPENSION.padDuration;
      return true;
    },
    setRoad(contact) {
      state.road = {gx:clamp(contact.gx,-.35,.35),gz:clamp(contact.gz,-.35,.35)};
      state.wheels.forEach((w,i)=>{
        const s=contact.wheels[i], old=w.roadHeight;
        w.roadHeight += (clamp(s.height,-.09,.09)-old)*.32;
        w.roadSpeed=clamp((w.roadHeight-old)/STEP,-.65,.65);
        w.roadGrip=clamp(s.grip,.2,1.1);
        w.roadRolling=clamp(s.rolling,1,10);
        w.surfaceKind=s.kind;
      });
    },
    configure(options) {
      const { abs, tc, surface } = options ?? {};
      if (typeof abs === 'boolean') state.setup.abs = abs;
      if (typeof tc === 'boolean') state.setup.tc = tc;
      if (SURFACES.includes(surface)) state.setup.surface = surface;
    },
    reset(preserveStint = false) { Object.assign(state, initialState(state.setup, preserveStint ? state.stint : undefined)); accumulator = 0; },
    advance(seconds, input = {}) {
      const controls = normInput(input);
      accumulator += clamp(seconds, 0, .25);
      while (accumulator + 1e-10 >= STEP) {
        tick(controls);
        accumulator = Math.max(0, accumulator - STEP);
      }
    }
  };
}
