import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Point2 } from './smardzowSite';

/**
 * Flat ground-cover geometry builders for the Smardzów site. Every part gets world-space UVs
 * (1 UV unit = `tile` metres) and a vertex colour, so many polygons/strips sharing a material
 * collapse into a single draw call without texture stretching.
 */

const _col = new THREE.Color();

function finalize(
  geom: THREE.BufferGeometry,
  y: number,
  tile: number,
  colorHex: string,
  stripUv?: number[]
): THREE.BufferGeometry {
  const g = geom.index ? geom.toNonIndexed() : geom;
  if (g !== geom) geom.dispose();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const count = pos.count;
  const uv = new Float32Array(count * 2);
  const normal = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  _col.set(colorHex);
  for (let i = 0; i < count; i++) {
    pos.setY(i, y);
    uv[i * 2] = stripUv ? stripUv[i * 2] : pos.getX(i) / tile;
    uv[i * 2 + 1] = stripUv ? stripUv[i * 2 + 1] : pos.getZ(i) / tile;
    normal[i * 3 + 1] = 1;
    color[i * 3] = _col.r;
    color[i * 3 + 1] = _col.g;
    color[i * 3 + 2] = _col.b;
  }
  pos.needsUpdate = true;
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}

/** Horizontal polygon in the XZ plane (any winding), facing +Y */
export function flatPolygon(pts: Point2[], y: number, tile: number, colorHex = '#ffffff'): THREE.BufferGeometry {
  const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
  const faces = THREE.ShapeUtils.triangulateShape(contour, []);
  const positions = new Float32Array(faces.length * 9);
  let o = 0;
  for (const f of faces) {
    // Order each triangle counter-clockwise when seen from above (+Y)
    const [a, b, c] = f;
    const cross = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
    const tri = cross < 0 ? [a, b, c] : [a, c, b];
    for (const idx of tri) {
      positions[o++] = pts[idx][0];
      positions[o++] = y;
      positions[o++] = pts[idx][1];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return finalize(g, y, tile, colorHex);
}

/**
 * Constant-width strip along a polyline (mitred joins), e.g. a road or path.
 * `strip` UVs run U along the centreline (1 unit = `tile` m) and V 0..1 across the width,
 * matching road textures that paint edge lines across V; `plain` keeps the same U but samples only the
 * unmarked asphalt band (V 0.1..0.4, between the edge line and the centre dash); otherwise UVs are world-space.
 */
export function flatRibbon(
  line: Point2[],
  width: number,
  y: number,
  tile: number,
  colorHex = '#ffffff',
  uvMode: 'world' | 'strip' | 'plain' = 'world'
): THREE.BufferGeometry {
  const half = width / 2;
  const left: Point2[] = [];
  const right: Point2[] = [];
  for (let i = 0; i < line.length; i++) {
    const prev = line[Math.max(0, i - 1)];
    const cur = line[i];
    const next = line[Math.min(line.length - 1, i + 1)];
    // Normalise incoming and outgoing directions separately so long/short segment pairs don't skew the joint
    const inLen = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    const outLen = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    const inX = inLen > 0 ? (cur[0] - prev[0]) / inLen : 0;
    const inZ = inLen > 0 ? (cur[1] - prev[1]) / inLen : 0;
    const outX = outLen > 0 ? (next[0] - cur[0]) / outLen : inX;
    const outZ = outLen > 0 ? (next[1] - cur[1]) / outLen : inZ;
    const startX = inLen > 0 ? inX : outX;
    const startZ = inLen > 0 ? inZ : outZ;
    let dx = startX + outX;
    let dz = startZ + outZ;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    // Mitre: offset grows by 1/cos(half turn angle) so both edges keep the full width
    const scale = 1 / Math.max(0.5, dx * startX + dz * startZ);
    const nx = -dz * half * scale;
    const nz = dx * half * scale;
    left.push([line[i][0] + nx, line[i][1] + nz]);
    right.push([line[i][0] - nx, line[i][1] - nz]);
  }
  const positions: number[] = [];
  const uvs: number[] = [];
  let dist = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const segLen = Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
    const u0 = dist / tile;
    const u1 = (dist + segLen) / tile;
    dist += segLen;
    const quad: Point2[] = [left[i], right[i], right[i + 1], left[i + 1]];
    const [v0, v1] = uvMode === 'plain' ? [0.1, 0.4] : [0, 1];
    const quadUv: Point2[] = [[u0, v0], [u0, v1], [u1, v1], [u1, v0]];
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
      const cross = (quad[b][0] - quad[a][0]) * (quad[c][1] - quad[a][1]) - (quad[b][1] - quad[a][1]) * (quad[c][0] - quad[a][0]);
      const tri = cross < 0 ? [a, b, c] : [a, c, b];
      for (const idx of tri) {
        positions.push(quad[idx][0], y, quad[idx][1]);
        uvs.push(quadUv[idx][0], quadUv[idx][1]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return finalize(g, y, tile, colorHex, uvMode === 'world' ? undefined : uvs);
}

export function mergeFlat(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 0) return new THREE.BufferGeometry();
  const merged = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
  for (const p of parts) p.dispose();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
