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
