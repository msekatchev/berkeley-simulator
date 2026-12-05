// Ground height for vehicles: the baked terrain and road layers (fast, BVH-indexed) plus the
// hand-built surfaces of Alain's ground modules (creek bridges, paving), which are only tested
// where a vehicle actually is, through a coarse grid of their bounding boxes.
import * as THREE from 'three';

const SURFACE_MODULES = ['creek', 'grounds', 'grounds2', 'streets', 'esplanade', 'tidyground'];
const CELL = 12;
const MAX_STEP = 0.3;     // a vehicle climbs at most this much onto a surface in one lookup (kerbs yes, walls no)

export async function makeGround(B) {
  const base = [B.layers.terrain, B.layers.site];
  const terrainMeshes = new Set();
  B.layers.terrain.traverse((o) => { if (o.isMesh) terrainMeshes.add(o); });
  const grid = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const L of B.landmarks) {
    if (!SURFACE_MODULES.includes(L.id) || !L.variants.day) continue;
    const root = await L.variants.day;
    root.updateMatrixWorld(true);
    root.traverse((m) => {
      // instanced meshes are props (parked cars, benches, bollards), not surfaces, and slow to raycast
      if (!m.isMesh || m.isInstancedMesh) return;
      const box = new THREE.Box3();
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
      if (box.isEmpty()) return;
      const i0 = Math.floor(box.min.x / CELL), i1 = Math.floor(box.max.x / CELL);
      const j0 = Math.floor(box.min.z / CELL), j1 = Math.floor(box.max.z / CELL);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4000) return;   // whole-campus meshes: too coarse to help, skip
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const k = key(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push({ m, box });
      }
    });
  }

  const ray = new THREE.Raycaster(), origin = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
  ray.far = 420;
  const targets = [];
  const nrm = new THREE.Vector3();

  // Height of the drivable surface at (x, z). refY: the vehicle's current height (continuity: it drives onto a
  // bridge deck from its ramp instead of dropping into the ravine, and does not jump onto walls or hedges).
  // Without refY, the top surface no higher than the terrain + 0.5 m.
  function height(x, z, refY) {
    targets.length = 0;
    targets.push(...base);
    const cell = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (cell) for (const c of cell) if (x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z) targets.push(c.m);
    origin.set(x, 300, z);
    ray.set(origin, down);
    const hits = ray.intersectObjects(targets, true);
    if (!hits.length) return refY ?? 50;
    let terrainY = null;
    for (const h of hits) if (terrainMeshes.has(h.object)) { terrainY = h.point.y; break; }
    if (terrainY === null) terrainY = hits[hits.length - 1].point.y;
    const limit = (refY ?? terrainY + 0.2) + MAX_STEP;
    for (const h of hits) {   // sorted top-down: the first acceptable surface wins
      if (h.point.y > limit) continue;
      if (h.face) { nrm.copy(h.face.normal).transformDirection(h.object.matrixWorld); if (nrm.y < 0.6) continue; }
      return h.point.y;
    }
    return terrainY;
  }
  return { height };
}
