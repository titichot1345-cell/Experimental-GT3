import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameLimiter, createMonitor } from '../src/race/performance.js';
for (const hz of [60,90,120]) for (const limit of [30,60]) {
  test(hz + ' Hz display / ' + limit + ' FPS', () => {
    const limiter = createFrameLimiter();
    let count = 0;
    for (let i=0;i<hz*10;i++) if (limiter.sample(i*1000/hz,limit)!==null) count++;
    assert.ok(Math.abs(count-limit*10)<=1, String(count));
  });
}
test('reset and change limit render immediately', () => {
  const l = createFrameLimiter();
  assert.equal(l.sample(0,30),0);
  assert.equal(l.sample(10,30),null);
  assert.equal(l.sample(11,60),0);
  l.reset();
  assert.equal(l.sample(10000,60),0);
});
test('30 FPS cap does not trigger false auto downscale', () => {
  const m = createMonitor(true); m.configure('auto');
  let sample;
  for(let i=0;i<100;i++) sample=m.sample(1/30,true,30)||sample;
  assert.equal(sample.scale,.8);
});

test('changing the FPS cap starts a clean measurement window', () => {
  const monitor = createMonitor(true);
  monitor.configure('auto', 250);
  for (let i = 0; i < 21; i++) assert.equal(monitor.sample(1/30, true, 30), null);
  let result;
  for (let i = 0; i < 46; i++) {
    const sample = monitor.sample(1/60, true, 60);
    if (sample) {
      assert.ok(i >= 44);
      result = sample;
    }
  }
  assert.ok(Math.abs(result.fps - 60) < .01);
  assert.equal(result.loadTime, 250);
});

test('switching from unlimited to capped FPS clears prior slowdown evidence without resetting scale', () => {
  const monitor = createMonitor(true);
  monitor.configure('auto');
  function windowAt20(limit) {
    let result;
    for (let i = 0; i < 15; i++) result = monitor.sample(.05, true, limit) || result;
    return result;
  }
  windowAt20(0);
  const down = windowAt20(0);
  assert.ok(down.scale < .8);
  windowAt20(0);
  const first = windowAt20(30);
  assert.equal(first.scale, down.scale);
  assert.equal(first.resize, false);
  assert.ok(windowAt20(30).scale < first.scale);
});

test('resume at the same cap discards the partial FPS window and slow streak', () => {
  const monitor = createMonitor(true);
  monitor.configure('auto', 120);
  // One full slow window and part of another before the driver pauses.
  for (let i = 0; i < 29; i++) monitor.sample(.05, true, 30);
  monitor.resetSamples();
  for (let i = 0; i < 14; i++) assert.equal(monitor.sample(.05, true, 30), null);
  const first = monitor.sample(.05, true, 30);
  assert.equal(first.loadTime, 120);
  assert.equal(first.resize, false);
  for (let i = 0; i < 14; i++) monitor.sample(.05, true, 30);
  const second = monitor.sample(.05, true, 30);
  assert.ok(second.scale < first.scale);
  monitor.resetSamples();
  let sample;
  for (let i = 0; i < 23; i++) sample = monitor.sample(1/30, true, 30) || sample;
  assert.equal(sample.scale, second.scale);
});

for (const [hz, limit] of [[30, 30], [60, 60], [60, 30], [120, 60], [120, 30]]) {
  test('small time jitter preserves the ' + hz + ' Hz / ' + limit + ' FPS cadence', () => {
    const limiter = createFrameLimiter();
    let rendered = 0;
    for (let i = 0; i < 10 * hz; i++) {
      // The initial timestamp may start on the late side of the jitter.
      const now = i * 1000 / hz + 1.1 * Math.cos(2 * Math.PI * i / 7);
      const elapsed = limiter.sample(now, limit);
      if (elapsed === null) continue;
      if (rendered) assert.ok(Math.abs(elapsed * 1000 - 1000 / limit) <= 2.21);
      rendered++;
    }
    assert.equal(rendered, 10 * limit);
  });
}

test('a long stall skips missed deadlines, then unlimited mode renders every frame', () => {
  const limiter = createFrameLimiter();
  assert.equal(limiter.sample(0, 60), 0);
  assert.equal(limiter.sample(1000, 60), 1);
  assert.equal(limiter.sample(1001, 60), null);
  assert.equal(limiter.sample(1002, 0), 0);
  assert.equal(limiter.sample(1003, 0), 0.001);
  assert.equal(limiter.sample(1004, 30), 0);
  assert.equal(limiter.sample(1005, 30), null);
});

test('59.94 Hz at 60 FPS keeps every refresh across accumulated drift and jitter', () => {
  const limiter = createFrameLimiter();
  const interval = 1001 / 60;
  let count = 0;
  for (let i = 0; i < 3596; i++) {
    const now = i * interval + 1.1 * Math.sin(2 * Math.PI * i / 7);
    if (limiter.sample(now, 60) !== null) count++;
  }
  assert.equal(count, 3596);
});

test('144 Hz cap switches keep fractional cadence without carrying elapsed time', () => {
  const limiter = createFrameLimiter();
  let tick = 0;
  for (const limit of [60, 30, 0, 30, 60]) {
    const gaps = [];
    for (let i = 0; i < 1440; i++, tick++) {
      const elapsed = limiter.sample(tick * 1000 / 144, limit);
      if (!i) assert.equal(elapsed, 0);
      else if (elapsed !== null) gaps.push(Math.round(elapsed * 144));
    }
    assert.equal(1 + gaps.length, 10 * (limit || 144));
    const period = 144 / (limit || 144);
    assert.equal(Math.min(...gaps), Math.floor(period));
    assert.equal(Math.max(...gaps), Math.ceil(period));
  }
});

test('a late draw near the next deadline does not cause a catch-up burst', () => {
  const limiter = createFrameLimiter();
  limiter.sample(0, 60);
  assert.equal(limiter.sample(32, 60), .032);
  assert.equal(limiter.sample(33, 60), null);
  limiter.reset();
  limiter.sample(0, 60);
  assert.equal(limiter.sample(999, 60), .999);
  assert.equal(limiter.sample(1000, 60), null);
  assert.equal(limiter.sample(1003, 60), null);
  assert.equal(limiter.sample(1016, 60), .017);
});

for (const [hz, cap] of [[60, 30], [120, 60], [120, 30]]) {
  test(hz + '/1.001 Hz keeps evenly spaced refreshes at ' + cap + ' FPS', () => {
    const limiter = createFrameLimiter();
    const stride = hz / cap;
    for (let i = 0; i < hz * 60; i++) {
      const now = i * 1001 / hz + 1.1 * Math.sin(2 * Math.PI * i / 7);
      const drawn = limiter.sample(now, cap) !== null;
      assert.equal(drawn, i % stride === 0, 'refresh ' + i);
    }
  });
}

test('a display just above 60 Hz does not keep moving the cap forward', () => {
  for (const hz of [60.06, 61, 62, 65]) {
    const limiter = createFrameLimiter();
    let count = 0;
    for (let i = 0; i < Math.round(hz * 60); i++) {
      const now = i * 1000 / hz + 1.1 * Math.sin(2 * Math.PI * i / 7);
      if (limiter.sample(now, 60) !== null) count++;
    }
    assert.ok(Math.abs(count - 3600) <= 1, hz + ' Hz produced ' + count + ' frames');
  }
});
