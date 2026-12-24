import test from 'node:test';
import assert from 'node:assert/strict';
import { createMixer } from '../src/audio/mixer.js';
import { profile, soundFrame, spatialVoice } from '../src/audio/telemetry.js';
import { createRace } from '../src/race/race.js';
import { practiceCourse } from '../src/race/course.js';
import { createMonitor } from '../src/race/performance.js';
import { carLevels, buildSurface, splitTrack } from '../src/race/detail.js';
import * as THREE from 'three';

const pack = { course: practiceCourse() };
const models = ['AMG-GT3', 'Porsche-2024', 'Porsche-992', 'Formula-2020'].map(title => ({ title }));
const single = () => soundFrame(createRace(pack.course, 1), pack, models);
const rms = samples => Math.sqrt(samples.reduce((a, x) => a + x * x, 0) / samples.length);
function render(mixer, frame, size = 4096) {
  mixer.set(frame);
  const l = new Float32Array(size), r = new Float32Array(size);
  mixer.render(l, r);
  return [l, r];
}

test('select the three distinct engines for four imported cars and four practice cars', () => {
  const expected = ['v8', 'flat6', 'flat6', 'hybrid'];
  assert.deepEqual(models.map(m => profile(m.title)), expected);
  assert.deepEqual(models.map((_, i) => profile('GT3  /  0' + (i + 1))), expected);
  const voices = expected.map(name => {
    const f = single();
    f.voices[0].name = name;
    return render(createMixer(48000), f)[0];
  });
  assert.deepEqual(voices[1], voices[2]);
  assert.notDeepEqual(voices[0], voices[1]);
  assert.notDeepEqual(voices[2], voices[3]);
});

test('sample-by-sample DSP is independent of output block size', () => {
  const f = single(), mixer = createMixer(48000);
  const expected = render(mixer, f, 1024)[0], split = createMixer(48000);
  split.set(f);
  const output = new Float32Array(1024);
  for (let j = 0; j < 1024; j += 128) split.render(output.subarray(j, j + 128), new Float32Array(128));
  assert.deepEqual(output, expected);
});

test('stereo is bounded through gear changes, contact, cut and mute at common rates', () => {
  for (const hz of [44100, 48000, 96000]) {
    const race = createRace(pack.course);
    const mixer = createMixer(hz);
    const f = soundFrame(race, pack, models);
    Object.assign(f, { volume: 1, effects: 1, rivals: 1, engine: 1, kerb: 1, grass: 1, gravel: 1, slip: 1, impact: 1 });
    for (const gear of [1, 2, 3, 2, 1]) {
      for (const v of f.voices) Object.assign(v, { rpm: 7700, speed: 68, gear, cut: gear === 3, load: 1 });
      f.contacts++;
      const [l, r] = render(mixer, f);
      assert.notDeepEqual(l, r);
      for (const channel of [l, r]) {
        assert.ok(rms(channel) > .01 && channel.every(x => Math.abs(x) <= .96));
      }
    }
    f.volume = 0;
    const [muted] = render(mixer, f, hz);
    assert.ok(rms(muted.slice(-2048)) < .00001);
  }
});

test('Doppler, attenuation, occlusion behind the listener and left/right pan', () => {
  const a = spatialVoice('v8', 38, 4, -3, 23);
  const b = spatialVoice('v8', 38, -4, 3, -23);
  assert.ok(a.rpm > b.rpm && a.pan < 0 && b.pan > 0 && b.brightness < a.brightness);
  assert.equal(a.gain, b.gain);
  assert.equal(spatialVoice('v8', 38, 140, 0, 0).gain, 0);
  assert.equal(spatialVoice('v8', 0, 0, 0, 0).pan, 0);
});

test('load, slip, shoulder material and camera distance feed the mix', () => {
  const race = createRace(pack.course);
  const s = race.physics.state;
  s.speed = 33;
  s.wheels[0].slipAngle = .22;
  s.powertrain.engineTorque = 460;
  for (const kind of ['kerb', 'grass', 'gravel']) {
    const f = soundFrame(race, { ...pack, surface: () => kind }, models);
    assert.equal(f[kind], 1);
    assert.ok(f.slip > .9 && f.voices[0].load > .9);
    assert.ok(f.voices[0].gain > soundFrame(race, pack, models, undefined, true).voices[0].gain);
  }
});

test('sample layer loops safely and only changes its own engine around matching RPM', () => {
  const f = single(), baseline = render(createMixer(48000), f, 96000)[0];
  const data = Float32Array.from({ length: 24000 }, (_, i) => Math.sin(i * .05) * .22);
  for (const [name, rpm] of [['v8', 1000], ['flat6', 1000], ['v8', 4500]]) {
    const mixer = createMixer(48000);
    mixer.setSamples([{ name, rpm, data }]);
    const a = render(mixer, f, baseline.length)[0];
    assert.ok(a.every(Number.isFinite));
    if (name === 'v8' && rpm === 1000) assert.notDeepEqual(a, baseline);
    else assert.deepEqual(a, baseline);
  }
});

test('adaptive scale has hysteresis, bounded range and respects fixed settings', () => {
  const m = createMonitor(true);
  assert.equal(m.configure('auto', 12).scale, .8);
  function windowAt(dt, auto = true) {
    for (let i = 0; i < 200; i++) {
      const value = m.sample(dt, auto);
      if (value) return value;
    }
  }
  assert.equal(windowAt(.05).resize, false);
  assert.equal(windowAt(.05).resize, true);
  for (let i = 0; i < 12; i++) windowAt(.05);
  assert.equal(windowAt(.05).scale, .55);
  for (let i = 0; i < 60; i++) windowAt(1 / 60);
  // Mobile auto quality must recover only to its configured medium ceiling.
  assert.equal(windowAt(1 / 60).scale, .8);
  const desktop = createMonitor(false);
  desktop.configure('auto');
  let desktopSample;
  for (let i = 0; i < 300; i++) desktopSample = desktop.sample(1 / 60, true) || desktopSample;
  assert.equal(desktopSample.scale, 1);
  m.configure('medium');
  for (let i = 0; i < 6; i++) assert.equal(windowAt(.1, false).scale, .8);
});

test('surface lookup resolves kerb over road and chunking preserves triangle count', () => {
  const track = new THREE.Group();
  for (const [name, width] of [['road', 900], ['kerb', 2]]) {
    const geo = new THREE.PlaneGeometry(width, 10, 120, 6).rotateX(-Math.PI / 2);
    track.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ name })));
  }
  const sample = buildSurface(track);
  assert.equal(sample(0, 0), 'kerb');
  assert.equal(sample(30, 1), 'road');
  assert.equal(sample(10, 14), undefined);
  const count = () => track.children.reduce((n, part) => n + part.geometry.index.count, 0);
  const before = count();
  splitTrack(track);
  assert.ok(track.children.length > 2);
  assert.equal(count(), before);
});

test('simplified cars have decreasing triangle counts without altering source geometry', () => {
  const car = new THREE.Mesh(new THREE.SphereGeometry(1, 100, 75), new THREE.MeshBasicMaterial());
  const baseline = car.geometry.index.count;
  let last = baseline;
  for (const level of carLevels(car)) {
    assert.ok(level.geometry.index.count < last && level.geometry.index.count > 0);
    last = level.geometry.index.count;
  }
  assert.equal(car.geometry.index.count, baseline);
});
