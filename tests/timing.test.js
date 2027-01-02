import test from 'node:test';
import assert from 'node:assert/strict';
import { lapCount, newTiming, recordCrossings, orderedCars, trackGap } from '../src/race/timing.js';
import { practiceCourse } from '../src/race/course.js';
import { createRace } from '../src/race/race.js';
import { STEP } from '../src/physics/engine.js';

test('choose a fixed race length and ignore invalid options', () => {
  for (const n of [1, 3, 5]) assert.equal(lapCount(n), n);
  for (const n of [NaN, 0, -1, 6, 1.5, '3']) assert.equal(lapCount(n), 1);
});

test('start stripe and all three sectors are crossed in order, including after reversing', () => {
  const car = { distance: -6, finish: null, timing: newTiming() };
  const move = (distance, time) => {
    const previous = car.distance;
    car.distance = distance;
    recordCrossings(car, previous, time, 300, 3);
  };
  move(1, 2);
  assert.equal(car.timing.lapStart, 2);
  move(-1, 3);
  move(1, 4);
  assert.equal(car.timing.lapStart, 2);
  move(101, 10);
  move(99, 11);
  move(101, 12);
  assert.deepEqual(car.timing.sectors, [8]);
  move(201, 20);
  move(301, 32);
  assert.equal(car.finish, null);
  assert.deepEqual(car.timing.laps, [{ time: 30, sectors: [8, 10, 12] }]);
  move(401, 40);
  move(501, 52);
  move(601, 60);
  assert.equal(car.timing.best, 28);
  move(701, 70);
  move(801, 79);
  move(901, 91);
  assert.equal(car.finish, 91);
  assert.equal(car.timing.last, 31);
  assert.equal(car.timing.best, 28);
  move(1201, 130);
  assert.equal(car.timing.laps.length, 3);
});

test('physical separation wraps across every finish stripe, classification does not', () => {
  const length = 1209.23;
  assert.equal(trackGap(11, 11, length), 0);
  assert.ok(Math.abs(trackGap(length + 3, -1, length) - 4) < 1e-6);
  assert.ok(Math.abs(trackGap(3, length + 7, length) + 4) < 1e-6);
  const finishedFirst = { finish: 40, distance: 1300 };
  const finishedSecond = { finish: 41, distance: 1320 };
  const runningAhead = { finish: null, distance: 1000 };
  const runningBehind = { finish: null, distance: 10 };
  assert.deepEqual(orderedCars([runningBehind, finishedSecond, runningAhead, finishedFirst]),
    [finishedFirst, finishedSecond, runningAhead, runningBehind]);
});

test('a lapped car can make physical contact without transferring lap distances', () => {
  const course = practiceCourse(), race = createRace(course, 2, [], 3);
  const [player, rival] = race.cars;
  const p = course.at(12, player.offset);
  player.distance = 12;
  Object.assign(race.physics.state, { x: p.x, z: p.z, heading: p.heading });
  rival.distance = course.length + 16;
  rival.offset = player.offset;
  rival.lane = rival.offset;
  race.tick({ steer: 0, throttle: 0, brake: 0 });
  assert.equal(race.session.contacts, 1);
  assert.ok(player.distance < 20);
  assert.ok(rival.distance > course.length);
  assert.ok(race.session.position === 2);
});

test('an assisted three-lap race records complete sectors, freezes on the final lap, and recovers without resetting the clock', () => {
  const course = practiceCourse(), race = createRace(course, 4, [], 3);
  const gas = { throttle: 1, brake: 0, steer: 0 };
  let recovered = false;
  for (let i = 0; i < 220 / STEP && race.player.finish === null; i++) {
    race.tick(gas);
    if (race.player.timing.laps.length === 1 && !recovered) {
      const prior = race.player.distance, time = race.session.time;
      race.recover();
      assert.equal(race.player.distance, prior);
      assert.equal(race.session.time, time);
      assert.equal(race.player.timing.laps.length, 1);
      recovered = true;
    }
  }
  assert.ok(recovered);
  assert.equal(race.player.timing.laps.length, 3);
  assert.ok(race.player.distance >= course.length * 3);
  const { laps, best } = race.player.timing;
  assert.equal(best, Math.min(...laps.map(l => l.time)));
  for (const lap of laps) {
    assert.equal(lap.sectors.length, 3);
    assert.ok(lap.sectors.every(t => t > 0));
    assert.ok(Math.abs(lap.time - lap.sectors.reduce((a,b) => a+b, 0)) < 1e-9);
  }
  assert.equal(race.session.position, race.standings().indexOf(race.player) + 1);
  const time = race.session.time;
  race.tick(gas);
  assert.equal(race.session.time, time);
  const retry = createRace(course, 4, [], 3);
  assert.equal(retry.player.timing.laps.length, 0);
  assert.equal(retry.session.time, 0);
});

test('finish is measured inside the physics step', () => {
  const car = {distance:100.08,finish:null,timing:newTiming()};
  Object.assign(car.timing,{nextGate:3,lapStart:0,sectorStart:7});
  recordCrossings(car,99.98,10,100,1,1/120);
  assert.ok(Math.abs(car.finish - (10 - 0.8/120)) < 1e-9);
});
