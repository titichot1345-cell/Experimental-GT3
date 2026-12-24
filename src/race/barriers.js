import { Vector3 } from 'three';
import { clamp } from './course.js';

// The same wall can be approached from the circuit or from the pit lane.
// Index vertical faces by their horizontal footprint, independent of lap distance.
export function buildBarriers(track) {
  const cells = new Map();
  const cell = x => Math.floor(x / 12);
  const key = (x, z) => x * 65536 + z;
  track.updateMatrixWorld(true);
  track.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh ||
        !/grdrl|guardrail|barrier|twall|objwall|pitwall|fence|armco|bldnbbldnb/i.test(o.material.name)) return;
    const { index, attributes: { position } } = o.geometry;
    const vertex = i => new Vector3().fromBufferAttribute(position, index ? index.getX(i) : i)
      .applyMatrix4(o.matrixWorld);
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const points = [vertex(i), vertex(i + 1), vertex(i + 2)];
      const [a,b,c] = points;
      const normal = new Vector3().subVectors(b,a).cross(new Vector3().subVectors(c,a)).normalize();
      if (Math.abs(normal.y) > .65) continue;
      let length = 0, edge;
      for (const [p,q] of [[a,b],[b,c],[c,a]]) {
        const dx = q.x - p.x, dz = q.z - p.z, d = dx * dx + dz * dz;
        if (d <= length) continue;
        length = d;
        edge = { x: p.x, z: p.z, dx, dz, length: d,
          low: Math.min(a.y,b.y,c.y), high: Math.max(a.y,b.y,c.y) };
      }
      if (length < .01 || length > 250 ** 2 || edge.high - edge.low < .15) continue;
      for (let x = cell(Math.min(a.x,b.x,c.x) - 3); x <= cell(Math.max(a.x,b.x,c.x) + 3); x++) {
        for (let z = cell(Math.min(a.z,b.z,c.z) - 3); z <= cell(Math.max(a.z,b.z,c.z) + 3); z++) {
          const id = key(x,z);
          if (!cells.has(id)) cells.set(id, []);
          cells.get(id).push(edge);
        }
      }
    }
  });
  if (!cells.size) return null;
  return function resolve(state, height) {
    const edges = cells.get(key(cell(state.x),cell(state.z)));
    if (!edges) return null;
    const sin = Math.sin(state.heading), cos = Math.cos(state.heading);
    let impact = null;
    // Overlapping circles cover the nose, cabin and tail. The fixed physics
    // step moves less than a radius at the supported cars' racing speeds.
    for (const along of [0, 1.25, -1.25]) {
      for (const e of edges) {
        if (height + 1.1 < e.low || height - .25 > e.high) continue;
        const x = state.x + along * sin - e.x, z = state.z - along * cos - e.z;
        const t = clamp((x * e.dx + z * e.dz) / e.length, 0, 1);
        const dx = x - t * e.dx, dz = z - t * e.dz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= 1) continue;
        const d = Math.sqrt(d2);
        const nx = d ? dx / d : -e.dz / Math.sqrt(e.length);
        const nz = d ? dz / d : e.dx / Math.sqrt(e.length);
        state.x += (1.012 - d) * nx;
        state.z += (1.012 - d) * nz;
        const speed = Math.max(0, -state.vx * nx - state.vz * nz);
        state.vx += 1.18 * speed * nx;
        state.vz += 1.18 * speed * nz;
        impact = Math.max(impact ?? 0, speed);
      }
    }
    return impact;
  };
}
