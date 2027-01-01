/**
 * public/models/traffic-cars.bin, as src/traffic/trafficPack.ts reads it, and src/traffic/trafficFleet.ts with the
 * sizes in the same order. Gzipped: u32 header length, JSON header (padded to 4 bytes), then the arrays and pictures
 * it points at.
 */
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const repo = path.join(import.meta.dirname, '../../..');
const PACK = path.join(repo, 'public/models/traffic-cars.bin');
const FLEET = path.join(repo, 'src/traffic/trafficFleet.ts');

/** The cars as `writePack` takes them */
export function readPack() {
  const file = gunzipSync(fs.readFileSync(PACK));
  const base = 4 + file.readUInt32LE(0);
  const sizes = [...fs.readFileSync(FLEET, 'utf8').matchAll(/id: '(.+?)', width: ([\d.]+), length: ([\d.]+)/g)];
  return JSON.parse(file.subarray(4, base)).map(({ spans, ...head }, i) => {
    if (sizes[i]?.[1] !== head.id) throw new Error(`trafficFleet.ts nie pasuje do paczki: ${head.id}`);
    return { head: { ...head, width: Number(sizes[i][2]), length: Number(sizes[i][3]) }, data: spans.map(([at, size]) => file.subarray(base + at, base + at + size)) };
  });
}

/** cars: { head: { id, count, indices, width, length }, data: [positions, uvs, indices, normals, marks, picture] } */
export function writePack(cars) {
  const chunks = [];
  let at = 0;
  const heads = cars.map(({ head: { id, count, indices }, data }) => ({
    id, count, indices,
    spans: data.map((d) => {
      const bytes = Buffer.from(d.buffer, d.byteOffset, d.byteLength);
      const pad = (4 - (bytes.length % 4)) % 4;
      chunks.push(bytes, Buffer.alloc(pad));
      const span = [at, bytes.length];
      at += bytes.length + pad;
      return span;
    }),
  }));
  const text = Buffer.from(JSON.stringify(heads));
  const header = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(header.length);
  fs.writeFileSync(PACK, gzipSync(Buffer.concat([size, header, ...chunks]), { level: 9 }));
  const rows = cars.map(({ head }) => `  { id: '${head.id}', width: ${head.width.toFixed(2)}, length: ${head.length.toFixed(2)} },`);
  fs.writeFileSync(FLEET, `/** Written by scripts/assetto/lib/traffic-pack.mjs together with public/models/traffic-cars.bin, in the same order: do not edit */
export const FLEET = [
${rows.join('\n')}
] as const;
`);
  console.log(`${cars.length} aut, ${(fs.statSync(PACK).size / 1e6).toFixed(2)} MB`);
}

/** Marks the texels under a triangle, its rim included */
export function cover(mask, w, h, t, value) {
  const [ax, ay, bx, by, cx, cy] = [t[0] * w, t[1] * h, t[2] * w, t[3] * h, t[4] * w, t[5] * h];
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const edges = [[ax, ay, bx, by], [bx, by, cx, cy], [cx, cy, ax, ay]].map(([x0, y0, x1, y1]) => {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const s = area < 0 ? -1 / l : 1 / l;
    return [(y0 - y1) * s, (x1 - x0) * s, (x0 * y1 - x1 * y0) * s];
  });
  const lo = (...v) => Math.max(0, Math.floor(Math.min(...v) - 0.5));
  for (let y = lo(ay, by, cy); y <= Math.min(h - 1, Math.ceil(Math.max(ay, by, cy))); y++) {
    for (let x = lo(ax, bx, cx); x <= Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx))); x++) {
      if (edges.every(([a, b, c]) => a * (x + 0.5) + b * (y + 0.5) + c > -0.75)) mask[y * w + x] = value;
    }
  }
}

/** Colours of the used texels grow into the unused ones, so that a smaller picture does not mix the background in */
export function spread({ width: w, height: h, data }, mask) {
  let edge = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) edge.push(i);
  for (let round = 0; round < 8; round++) {
    const next = [];
    for (const i of edge) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= w * h || mask[j]) continue;
        mask[j] = 3;
        data.copyWithin(j * 4, i * 4, i * 4 + 3);
        next.push(j);
      }
    }
    edge = next;
  }
}
