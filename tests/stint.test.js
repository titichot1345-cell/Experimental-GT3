import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR, STEP, createPhysics } from '../src/physics/engine.js';
import { createStint, advanceStint, tyreGrip } from '../src/physics/stint.js';
import { createRace } from '../src/race/race.js';
import { practiceCourse } from '../src/race/course.js';
import { soundFrame } from '../src/audio/telemetry.js';

test('weather and compound choice affect grip, including slippery wet kerbs', () => {
  const dry = createStint(CAR, {weather:'dry'});
  const wet = createStint(CAR, {weather:'wet'});
  const wrong = createStint(CAR, {weather:'wet',compound:'slick'});
  assert.equal(wet.compound, 'wet');
  assert.ok(tyreGrip(dry,0) > tyreGrip(wet,0));
  assert.ok(tyreGrip(wet,0) > tyreGrip(wrong,0));
  assert.ok(tyreGrip(wet,0,'kerb') < tyreGrip(wet,0));
  dry.tyres[0].wear = 1;
  assert.ok(tyreGrip(dry,0) < tyreGrip(dry,1));
});

test('slip, off-track abrasion and cooling evolve independently per tyre', () => {
  const s = createPhysics(CAR).state;
  const stint = createStint(CAR, {});
  Object.assign(s.wheels[0], {fx:2500, fy:1200, omega:55, longitudinalSpeed:12,
    lateralSpeed:3, surfaceKind:'gravel'});
  Object.assign(s.wheels[1], {fx:2500, fy:1200, omega:55, longitudinalSpeed:12,lateralSpeed:3});
  for (let i=0;i<120*30;i++) advanceStint(stint, CAR, s, STEP);
  assert.ok(stint.tyres[0].temperature > stint.tyres[2].temperature);
  assert.ok(stint.tyres[0].wear > stint.tyres[1].wear);
  assert.equal(stint.tyres[2].wear, 0);
  assert.ok(stint.tyres.every(t=>t.temperature>=stint.ambient && t.temperature<=150));
});

test('fuel burn reduces mass and full tanks add weight to wheel load', () => {
  const light = createPhysics(CAR, {fuel:'light'}), full = createPhysics(CAR, {fuel:'full'});
  assert.ok(full.state.mass > light.state.mass);
  for (let i=0;i<1200;i++) {
    light.advance(STEP,{throttle:1}); full.advance(STEP,{throttle:1});
  }
  assert.ok(light.state.stint.litres < 12);
  assert.ok(light.state.mass < CAR.mass + .74*(12-30));
  assert.ok(full.state.wheels.reduce((s,w)=>s+w.preload,0) > light.state.wheels.reduce((s,w)=>s+w.preload,0));
  assert.equal(light.state.stint.consumed,12-light.state.stint.litres);
});

test('running out of fuel cuts drive and player engine audio; reset can conserve stint', () => {
  const course = practiceCourse();
  const fleet = [{title:'Porsche-992'}];
  const race = createRace(course,1,fleet,1,{fuel:'light'});
  const s = race.physics.state, original = s.stint;
  original.litres = .000001;
  race.tick({throttle:1});
  race.tick({throttle:1});
  assert.ok(original.empty);
  assert.equal(s.rpm,0);
  assert.equal(s.powertrain.axleTorque,0);
  assert.equal(soundFrame(race,{course},fleet).voices[0].gain,0);
  original.tyres[0].wear = .3;
  race.recover();
  assert.equal(s.stint,original);
  assert.equal(s.stint.litres,0);
  assert.equal(s.stint.tyres[0].wear,.3);
  race.tick({throttle:1});
  assert.equal(s.powertrain.axleTorque,0);
  const retry = createRace(course,1,fleet,1,{fuel:'light'});
  assert.equal(retry.physics.state.stint.litres,12);
  assert.equal(retry.physics.state.stint.tyres[0].wear,0);
});

test('assisted dry and wet three-lap stints complete with auto fuel and no pit reset', () => {
  const course=practiceCourse();
  const times=[];
  for (const weather of ['dry','wet']) {
    const r=createRace(course,1,[{title:'AMG-GT3'}],3,{weather});
    for(let i=0;i<360/STEP && r.player.finish===null;i++) r.tick({throttle:1});
    assert.ok(r.player.finish>0,weather);
    assert.equal(r.player.timing.laps.length,3);
    assert.ok(r.physics.state.stint.litres>0);
    assert.ok(r.physics.state.stint.consumed>0);
    assert.ok(r.physics.state.stint.tyres.every(t=>t.wear>0));
    times.push(r.player.finish);
  }
  assert.ok(times[1]>times[0]);
});
