import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createLocalServer } from '../scripts/serve.mjs';

test('build bundles exact local Three.js modules and license; local HTTP works', async () => {
  execFileSync(process.execPath, ['scripts/build.mjs']);
  const html = await readFile('dist/index.html', 'utf8');
  const map = JSON.parse(html.match(/<script type="importmap">([^<]+)<\/script>/)[1]);
  assert.equal(map.imports.three, './vendor/three.module.min.js');
  assert.ok(!html.includes('cdn.jsdelivr.net'));
  for (const file of ['three.module.min.js', 'three.core.min.js']) {
    const installed = await readFile('node_modules/three/build/' + file);
    assert.deepEqual(await readFile('dist/vendor/' + file), installed);
  }
  assert.deepEqual(await readFile('dist/vendor/LICENSE'), await readFile('node_modules/three/LICENSE'));
  const THREE = await import('../dist/vendor/three.module.min.js');
  assert.equal(THREE.REVISION, '180');
  const server = createLocalServer().listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    for (const file of ['/', '/main.js', '/src/physics/engine.js', '/src/physics/tyre.js',
      '/src/physics/powertrain.js', '/src/physics/assists.js',
      '/src/physics/suspension.js', '/src/physics/phase1-reference.js', '/src/renderer/webgl.js', '/src/renderer/vehicle.js',
      '/vendor/three.module.min.js', '/vendor/three.core.min.js']) {
      const res = await fetch(url + file);
      assert.equal(res.status, 200, file); assert.ok((await res.arrayBuffer()).byteLength > 0);
    }
    assert.equal((await fetch(url + '/nonexistent.js')).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
