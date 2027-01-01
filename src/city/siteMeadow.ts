import type * as THREE from 'three';
import { SITE_RECTS } from './bounds';

/**
 * The hall's own meadow is a level plane reaching far past its map. With the city around it that plane has to
 * end where the terrain takes over (the terrain starts to rise or fall 32 m from the map). It is also let down a
 * little, and the street with it: the ground of the tiles (siteGround.ts) covers both as soon as it is there.
 */
const MARGIN = 28;
const SINK = 0.5;
const STREET = 'site-street';
const [X0, Z0, X1, Z1] = [
  Math.min(...SITE_RECTS.map((r) => r[0])) - MARGIN, Math.min(...SITE_RECTS.map((r) => r[1])) - MARGIN,
  Math.max(...SITE_RECTS.map((r) => r[2])) + MARGIN, Math.max(...SITE_RECTS.map((r) => r[3])) + MARGIN,
];
const saved = new Map<THREE.BufferGeometry, { pos: Float32Array; uv: Float32Array }>();

/** Cuts the meshes of that ground down to the hall's map and sinks them, or puts them back as they were */
export function cropSiteMeadow(scene: THREE.Object3D, crop: boolean): void {
  scene.traverse((o) => {
    if (o.name !== 'site-meadow' && o.name !== STREET) return;
    const mesh = o as THREE.Mesh;
    const g = mesh.geometry;
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    const old = saved.get(g) ?? { pos: Float32Array.from(pos.array), uv: Float32Array.from(uv.array) };
    saved.set(g, old);
    (pos.array as Float32Array).set(old.pos);
    (uv.array as Float32Array).set(old.uv);
    // It ends where the map does, and lies level in its own axes
    if (o.name === STREET) {
      if (crop) for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) - SINK);
      // Pulled forward over the yard as a rule; from afar that would bring it up through the ground of the tiles
      const m = mesh.material as THREE.Material;
      m.polygonOffsetFactor = crop ? 4 : -1;
      m.polygonOffsetUnits = crop ? 8 : -1;
    } else if (crop) {
      mesh.updateWorldMatrix(true, false);
      const p = mesh.position.clone();
      const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, u: [0, 0], v: [0, 0] };
      const n = pos.count;
      for (let i = 0; i < n; i++) {
        mesh.localToWorld(p.fromBufferAttribute(pos, i));
        if (p.x < box.x0) { box.x0 = p.x; box.u[0] = uv.getX(i); }
        if (p.x > box.x1) { box.x1 = p.x; box.u[1] = uv.getX(i); }
        if (p.z < box.z0) { box.z0 = p.z; box.v[0] = uv.getY(i); }
        if (p.z > box.z1) { box.z1 = p.z; box.v[1] = uv.getY(i); }
      }
      for (let i = 0; i < n; i++) {
        mesh.localToWorld(p.fromBufferAttribute(pos, i));
        const x = Math.max(X0, Math.min(X1, p.x));
        const z = Math.max(Z0, Math.min(Z1, p.z));
        uv.setXY(i, box.u[0] + ((x - box.x0) / (box.x1 - box.x0)) * (box.u[1] - box.u[0]), box.v[0] + ((z - box.z0) / (box.z1 - box.z0)) * (box.v[1] - box.v[0]));
        p.x = x;
        p.z = z;
        p.y -= SINK;
        mesh.worldToLocal(p);
        pos.setXYZ(i, p.x, p.y, p.z);
      }
    }
    pos.needsUpdate = true;
    uv.needsUpdate = true;
    g.computeBoundingSphere();
  });
}
