import { averageGrip, COMPOUNDS } from '../physics/stint.js';
import { createPhysics, CAR, STEP } from '../physics/engine.js';
import { vehicleFor } from '../physics/vehicles.js';
import { angle, clamp } from './course.js';
import { roadContact } from './road-contact.js';
import { lapCount, newTiming, recordCrossings, orderedCars, trackGap } from './timing.js';

function assistedInput(course, player, state, input, cars) {
  const spec = player.spec;
  const speed = state.speed;
  const target = course.at(player.distance + 6 + speed * .45, player.lane);
  const dx = target.x - state.x, dz = target.z - state.z;
  const error = angle(Math.atan2(dx, -dz) - state.heading);
  const curvature = 2 * Math.sin(error) / Math.max(2, Math.hypot(dx, dz));
  const lock = Math.min(spec.maxSteer, Math.atan2(spec.wheelbase * spec.grip *
    (spec.gravity + state.downforce / state.mass), speed ** 2));
  const steer = Math.atan(spec.wheelbase * curvature) / lock;
  let targetSpeed = player.speedAt(player.distance + 5 + .12 * speed) * Math.sqrt(averageGrip(state.stint));
  for (const car of cars) {
    if (car === player) continue;
    const gap = trackGap(car.distance, player.distance, course.length);
    if (gap <= 0 || gap > 40) continue;
    if (gap < 4.8 && Math.abs(car.offset - player.offset) >= 2.06) continue;
    // Anticipate rivals crossing the requested line before they enter it.
    const travel = clamp(car.lane - car.offset, -2.6, 2.6);
    const clearance = offset => Math.abs(offset - car.offset - clamp(offset - car.offset,
      Math.min(0, travel), Math.max(0, travel)));
    if (Math.min(clearance(player.offset), clearance(player.lane)) > 2.65) continue;
    targetSpeed = Math.min(targetSpeed, Math.max(0, car.speed + (gap - 10.5) * .85));
  }
  const excess = speed - targetSpeed;
  return { steer: clamp(steer, -1, 1), throttle: input.throttle * clamp(.6 - excess, 0, 1),
    brake: Math.max(input.brake, clamp(.24 * excess, 0, .92)) };
}

export function createRace(course, count = 4, fleet = [], laps = 1, stintOptions = null) {
  const totalLaps = lapCount(laps);
  const specs = Array.from({ length: count }, (_, i) => vehicleFor(fleet[i]?.title));
  const physics = createPhysics(specs[0], stintOptions && {...stintOptions, distance: course.length * totalLaps}), state = physics.state;
  const cars = Array.from({ length: count }, (_, i) => ({
    spec: specs[i], speedAt: specs[i] === CAR ? course.speedAt : course.speedPlan(specs[i]),
    distance: -6 - (count - i - 1) * 8, offset: i % 2 ? 1.5 : -1.5, lane: 0,
    speed: 0, finish: null, spin: 0, timing: newTiming()
  }));
  const player = cars[0], rivals = cars.slice(1);
  const session = { time: 0, position: count, totalLaps, contacts: 0, flash: 0, assist: true };
  const command={throttle:0,brake:0,steer:0};
  function place() {
    Object.assign(command,{throttle:0,brake:0,steer:0});
    physics.reset(true);
    player.offset = clamp(player.offset, -1.5, 1.5);
    const p = course.at(player.distance, player.offset);
    Object.assign(state, { x: p.x, z: p.z, heading: p.heading });
    player.lane = player.offset;
    player.speed = 0;
  }
  place();

  function contact(relativeSpeed) {
    if (session.flash === 0) {
      session.contacts++;
      session.impact = clamp(.18 + relativeSpeed / 12, .18, 1);
    }
    session.flash = .25;
  }
  function updatePlayer(input) {
    input=input??{};
    // Smooth digital pedal and steering commands independently at 120 Hz.
    for(const key of ['throttle','brake','steer']){
      const tau=key==='throttle'?.095:key==='brake'?.055:.075;
      command[key]+=(clamp(input[key]??0,key==='steer'?-1:0,1)-command[key])*(1-Math.exp(-STEP/tau));
      if(Math.abs(command[key])<.012&&Math.abs(input[key]??0)<.012)command[key]=0;
    }
    input={...command,throttle:input.brake>0?0:command.throttle};
    if(course.ground)physics.setRoad(roadContact(course,state,player));
    const road = course.at(player.distance);
    const limit = course.resolveWall ? Infinity : (course.wallOffset ?? road.width) - 1.05;
    // Assist targets the main road by default. Manual steering can use the
    // runoff or an open pit entrance without an automatic pit stop.
    const steeringRange = course.resolveWall || course.wallOffset ? Math.max(road.width, Math.abs(player.offset)) + 2 : limit - .2;
    player.lane = clamp(player.lane + input.steer * STEP * 4.8, -steeringRange, steeringRange);
    physics.advance(STEP, session.assist ? assistedInput(course, player, state, input, cars) : input);
    const p = course.project(state.x, state.z, player.distance);
    player.distance = p.distance;
    player.offset = p.offset;
    player.speed = state.speed;
    for (const car of rivals) {
      const gap = trackGap(car.distance, player.distance, course.length);
      if (Math.abs(gap) >= 4.8 || Math.abs(car.offset - player.offset) >= 2.06) continue;
      const relativeSpeed = Math.abs(car.speed - state.speed);
      if (Math.abs(gap) > 3.4) {
        if (gap > 0) {
          player.distance += gap - 4.84;
          const factor = Math.min(1, car.speed * .94 / Math.max(.01, state.speed));
          state.vx *= factor;
          state.vz *= factor;
        } else {
          car.distance += -gap - 4.84;
          car.speed = Math.min(car.speed, state.speed * .93);
        }
      } else {
        const side = player.offset > car.offset ? 1 : -1;
        const push = clamp(car.offset + side * 2.12, -limit, limit);
        car.offset = push - side * 2.12;
        player.offset = push;
        player.lane = push;
      }
      contact(relativeSpeed);
    }
    if (Math.abs(player.offset) > limit) {
      const side = Math.sign(player.offset);
      player.offset = side * (limit - .15);
      player.lane = 0;
      const heading = course.at(player.distance).heading;
      const normalX = Math.cos(heading) * side, normalZ = Math.sin(heading) * side;
      const impact = Math.max(0, state.vx * normalX + state.vz * normalZ);
      state.vx = (state.vx - 1.2 * impact * normalX) * .86;
      state.vz = (state.vz - 1.2 * impact * normalZ) * .86;
      state.yawRate *= .4;
      state.heading = heading + .35 * angle(state.heading - heading);
      contact(impact);
    }
    if (player.offset !== p.offset || player.distance !== p.distance) {
      const corrected = course.at(player.distance, player.offset);
      state.x = corrected.x;
      state.z = corrected.z;
    }
    if (course.resolveWall) {
      const y = course.at(player.distance, player.offset).y;
      const impact = course.resolveWall(state, course.ground?.(state.x, state.z, y) ?? y);
      if (impact !== null) {
        Object.assign(player, course.project(state.x, state.z, player.distance));
        player.lane = 0;
        state.yawRate *= .4;
        contact(impact);
      }
    }
  }
  function tick(input) {
    if (player.finish !== null) return;
    const previous = cars.map(car => car.distance);
    session.time += STEP;
    session.flash = Math.max(0, session.flash - STEP);
    for (let i = 1; i < count; i++) {
      const car = cars[i];
      let ahead, aheadGap = 21;
      for (const other of cars) {
        if (other === car) continue;
        const separation = trackGap(other.distance, car.distance, course.length);
        if (separation > 0 && separation < aheadGap &&
            Math.abs(other.offset - car.offset) < 2.2) {
          ahead = other;
          aheadGap = separation;
        }
      }
      if (ahead) car.lane = ahead.offset >= 0 ? -1.8 : 1.8;
      else if (Math.abs(trackGap(car.distance, player.distance, course.length)) > 24) car.lane = Math.sin(car.distance / 92 + i) * 1.45;
      const gap = trackGap(car.distance, player.distance, course.length);
      if (Math.abs(gap) < 10 && Math.abs(car.offset - player.offset) > 2.06) {
        const sign = Math.sign(car.offset - player.offset);
        if (sign * (car.lane - player.offset) < 2.4) {
          const edge = course.at(car.distance).width - 1.15;
          car.lane = clamp(player.offset + sign * 2.4, -edge, edge);
        }
      }
      car.offset += clamp(car.lane - car.offset, -STEP * 2.6, STEP * 2.6);
      for (const other of rivals) {
        if (other === car || Math.abs(trackGap(other.distance, car.distance, course.length)) >= 4.8) continue;
        if (Math.abs(other.offset - car.offset) < 2.1) {
          car.offset = other.offset + (car.offset >= other.offset ? 2.1 : -2.1);
        }
      }
      const spec = car.spec;
      const weatherGrip = state.stint?.weather === "wet" ? COMPOUNDS.wet.wet : 1;
      const target = car.speedAt(car.distance + 6) * (.78 + .045 * i) * Math.sqrt(weatherGrip);
      // Rivals follow a speed plan with a traction and power ceiling.
      // They do not run three extra wheel solvers on the mobile main thread.
      const pressure = .5 * spec.airDensity * car.speed ** 2;
      const grip = weatherGrip * spec.grip * (spec.gravity + pressure * spec.liftArea / spec.mass);
      const accel = spec.powerKW ? .78 * Math.min(grip * spec.rearLoadFraction,
        (1000 * spec.powerKW * spec.efficiency / Math.max(1, car.speed) -
        pressure * spec.dragArea) / spec.mass) : 5.3 - car.speed * .055;
      car.speed += clamp(target - car.speed, -(spec.powerKW ? .85 * grip : 12) * STEP, accel * STEP);
      if (ahead && aheadGap < 5.6) car.speed = Math.min(car.speed, ahead.speed);
      car.distance += car.speed * STEP;
      car.spin += car.speed * STEP / spec.wheelRadius;
    }
    updatePlayer(input);
    for (let i = 0; i < cars.length; i++) {
      recordCrossings(cars[i], previous[i], session.time, course.length, totalLaps, STEP);
    }
    if (player.finish !== null) session.time = player.finish;
    session.position = orderedCars(cars).indexOf(player) + 1;
  }
  return { physics, session, player, cars, tick, recover: place, standings: () => orderedCars(cars) };
}
