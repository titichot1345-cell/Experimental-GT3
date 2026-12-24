import { cp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const threeRoot = path.join(root, 'node_modules', 'three');
const metadata = JSON.parse(await readFile(path.join(threeRoot, 'package.json'), 'utf8'));
if (metadata.version !== '0.180.0') throw new Error('Install the pinned dependencies with npm ci.');
const addons = ['loaders/GLTFLoader.js', 'utils/BufferGeometryUtils.js'];
const vendorFiles = [...addons.map(file => 'examples/jsm/' + file), 'build/three.module.min.js', 'build/three.core.min.js', 'LICENSE'];
// Check all prerequisites before removing an existing build.
await Promise.all(vendorFiles.map(file => stat(path.join(threeRoot, file))));
await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, 'vendor'), { recursive: true });
for (const file of ['index.html', 'style.css', 'race.html', 'race.css', 'main.js', 'src']) {
  await cp(path.join(root, file), path.join(dist, file), { recursive: true });
}
for (const file of vendorFiles) {
  const dest = file.startsWith('examples/jsm/') ? file.slice('examples/jsm/'.length) : path.basename(file);
  await cp(path.join(threeRoot, file), path.join(dist, 'vendor', dest));
}
console.log('Built dist/ with local Three.js r180 and MIT license; no CDN required.');
