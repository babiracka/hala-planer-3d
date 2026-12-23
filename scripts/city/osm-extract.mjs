/**
 * Cuts the Wrocław area out of a Geofabrik .osm.pbf extract (no dependencies, runs on up to 8 cores; JOBS=4 for fewer).
 *
 *   curl -L -o dolnoslaskie.osm.pbf https://download.geofabrik.de/europe/poland/dolnoslaskie-latest.osm.pbf
 *   node scripts/city/osm-extract.mjs dolnoslaskie.osm.pbf wroclaw.v8     (or another box: west,south,east,north)
 *
 * Output (v8.serialize): { trees: Float64Array[lon, lat, ...], calming: [[lon, lat, traffic_calming]], stops: [[lon, lat, tags]], points: [[lon, lat, tags]] (street lamps, traffic lights, crossings), furniture: [[lon, lat, tags]] (benches, bins), ways: [{ id, tags, ll: Float64Array[lon, lat, ...] , closed }], rels: [{ id, tags, members }] }
 * Data © OpenStreetMap contributors, ODbL. Neither the input nor this output belongs in the repository.
 */
import fs from 'node:fs';
import os from 'node:os';
import v8 from 'node:v8';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

/** Wrocław, or another box as the third argument: west,south,east,north */
const [west, south, east, north] = (process.argv[4] ?? workerData?.box ?? '16.76,50.99,17.24,51.24').split(',').map(Number);
const BBOX = { w: west, s: south, e: east, n: north };

// --- protobuf ---------------------------------------------------------------
let b, p;
const varint = () => {
  let r = 0, m = 1, c;
  do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c & 128);
  return r;
};
const zig = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);
const skip = (t) => {
  if (t === 0) varint();
  else if (t === 2) { const n = varint(); p += n; }
  else if (t === 1) p += 8;
  else if (t === 5) p += 4;
};
/** Calls fn(field, wireType, end) for every field in [p, end) ; for length-delimited fields `end` is the field's end */
function fields(end, fn) {
  while (p < end) {
    const k = varint(), f = k >>> 3, t = k & 7;
    if (t === 2) { const n = varint(), e = p + n; fn(f, t, e); p = e; }
    else { const at = p; if (fn(f, t, 0) !== true) { p = at; skip(t); } }
  }
}
const packed = (end, signed) => { const out = []; while (p < end) out.push(signed ? zig(varint()) : varint()); return out; };

function listBlobs(fd) {
  const out = [], head = Buffer.alloc(4);
  let at = 0;
  while (fs.readSync(fd, head, 0, 4, at) === 4) {
    const n = head.readUInt32BE(0), h = Buffer.alloc(n);
    fs.readSync(fd, h, 0, n, at + 4);
    let type = '', size = 0;
    b = h; p = 0;
    fields(n, (f, t, e) => { if (f === 1) type = h.toString('utf8', p, e); else if (f === 3) { size = varint(); return true; } });
    if (type === 'OSMData') out.push([at + 4 + n, size]);
    at += 4 + n + size;
  }
  return out;
}

function readBlock(fd, [at, size], onGroup) {
  const raw = Buffer.alloc(size);
  fs.readSync(fd, raw, 0, size, at);
  let data = null;
  b = raw; p = 0;
  fields(size, (f, t, e) => { if (f === 3) data = zlib.inflateSync(raw.subarray(p, e)); else if (f === 1) data = raw.subarray(p, e); });
  const strs = [], groups = [];
  let gran = 100, lat0 = 0, lon0 = 0;
  b = data; p = 0;
  fields(data.length, (f, t, e) => {
    if (f === 1) fields(e, (g, u, x) => { if (g === 1) strs.push(data.toString('utf8', p, x)); });
    else if (f === 2) groups.push([p, e]);
    else if (f === 17) { gran = varint(); return true; }
    else if (f === 19) { lat0 = varint(); return true; }
    else if (f === 20) { lon0 = varint(); return true; }
  });
  for (const [s, e] of groups) { b = data; p = s; onGroup(e, strs, { gran, lat0, lon0 }); }
}

// --- workers ----------------------------------------------------------------
/** Bus and tram stops, for build-stops.mjs */
const isStop = (k, v) => (k === 'highway' && v === 'bus_stop') || (k === 'railway' && (v === 'tram_stop' || v === 'platform')) || (k === 'public_transport' && v === 'platform');
/** Street lamps, traffic lights and crossings, for build-lamps.mjs */
const POINTS = new Set(['street_lamp', 'traffic_signals', 'crossing']);
/** Benches and bins, for build-furniture.mjs */
const FURNITURE = new Set(['bench', 'waste_basket']);
const tagsOf = (strs, T, from, to) => { const tags = {}; for (let i = from; i < to; i += 2) tags[strs[T[i]]] = strs[T[i + 1]]; return tags; };

function workNodes({ file, blobs }) {
  const fd = fs.openSync(file, 'r'), out = [];
  for (const [i, blob] of blobs) {
    const ids = [], ll = [], trees = [], calming = [], stops = [], points = [], furniture = [];
    readBlock(fd, blob, (end, strs, { gran, lat0, lon0 }) => {
      fields(end, (f, t, e) => {
        if (f !== 2) return;
        let I = [], A = [], O = [], T = [];
        fields(e, (g, u, x) => { if (g === 1) I = packed(x, true); else if (g === 8) A = packed(x, true); else if (g === 9) O = packed(x, true); else if (g === 10) T = packed(x); });
        let id = 0, la = 0, lo = 0, q = 0;
        for (let k = 0; k < I.length; k++) {
          let tree = false, calm = '', stop = false, point = false, seat = false;
          const from = q;
          for (; T.length && T[q] !== 0; q += 2) {
            if (strs[T[q]] === 'natural' && strs[T[q + 1]] === 'tree') tree = true;
            if (strs[T[q]] === 'traffic_calming') calm = strs[T[q + 1]];
            if (isStop(strs[T[q]], strs[T[q + 1]])) stop = true;
            if (strs[T[q]] === 'highway' && POINTS.has(strs[T[q + 1]])) point = true;
            if (strs[T[q]] === 'amenity' && FURNITURE.has(strs[T[q + 1]])) seat = true;
          }
          const tagsEnd = q;
          q++;
          id += I[k]; la += A[k]; lo += O[k];
          const lat = (lat0 + gran * la) * 1e-9, lon = (lon0 + gran * lo) * 1e-9;
          if (lon >= BBOX.w && lon <= BBOX.e && lat >= BBOX.s && lat <= BBOX.n) { ids.push(id); ll.push(lon, lat); if (tree) trees.push(lon, lat); if (calm) calming.push([lon, lat, calm]); if (stop) stops.push([lon, lat, tagsOf(strs, T, from, tagsEnd)]); if (point) points.push([lon, lat, tagsOf(strs, T, from, tagsEnd)]); if (seat) furniture.push([lon, lat, tagsOf(strs, T, from, tagsEnd)]); }
        }
      });
    });
    if (ids.length) out.push([i, Float64Array.from(ids), Float64Array.from(ll), trees, calming, stops, points, furniture]);
  }
  return out;
}

function workWays({ file, blobs, ids, ll }) {
  const fd = fs.openSync(file, 'r'), ways = [], rels = [];
  const find = (id) => {
    let a = 0, z = ids.length - 1;
    while (a <= z) { const m = (a + z) >> 1; if (ids[m] === id) return m; if (ids[m] < id) a = m + 1; else z = m - 1; }
    return -1;
  };
  for (const [, blob] of blobs) {
    readBlock(fd, blob, (end, strs) => {
      fields(end, (f, t, e) => {
        if (f !== 3 && f !== 4) return;
        let id = 0, K = [], V = [], R = [], roles = [], types = [];
        fields(e, (g, u, x) => {
          if (g === 1) { id = varint(); return true; }
          if (g === 2) K = packed(x); else if (g === 3) V = packed(x);
          else if (g === 8) { if (f === 3) R = packed(x, true); else roles = packed(x); }
          else if (g === 9 && f === 4) R = packed(x, true);
          else if (g === 10 && f === 4) types = packed(x);
        });
        const tags = {};
        for (let k = 0; k < K.length; k++) tags[strs[K[k]]] = strs[V[k]];
        let ref = 0;
        if (f === 3) {
          const pts = [];
          let gaps = 0, first = 0;
          for (let k = 0; k < R.length; k++) {
            ref += R[k];
            if (k === 0) first = ref;
            const n = find(ref);
            if (n < 0) gaps++; else pts.push(ll[n * 2], ll[n * 2 + 1]);
          }
          if (pts.length >= 4) ways.push({ id, tags, ll: Float64Array.from(pts), closed: first === ref && R.length > 3 && !gaps });
        } else {
          const members = [];
          for (let k = 0; k < R.length; k++) { ref += R[k]; if (types[k] === 1) members.push([ref, strs[roles[k]]]); }
          if (tags.type === 'multipolygon' || tags.type === 'boundary' || tags.type === 'building') rels.push({ id, tags, members });
        }
      });
    });
  }
  return { ways, rels };
}

if (!isMainThread) {
  parentPort.postMessage(workerData.phase === 1 ? workNodes(workerData) : workWays(workerData));
} else {
  const [, , file, outFile] = process.argv;
  const fd = fs.openSync(file, 'r');
  const blobs = listBlobs(fd).map((x, i) => [i, x]);
  const N = Math.max(2, Math.min(Number(process.env.JOBS) || 8, os.cpus().length - 2));
  const run = (extra) => Promise.all(Array.from({ length: N }, (_, w) => new Promise((ok, bad) => {
    const wk = new Worker(fileURLToPath(import.meta.url), { workerData: { file, box: process.argv[4], blobs: blobs.filter((_, i) => i % N === w), ...extra } });
    wk.once('message', ok); wk.once('error', bad);
  })));
  console.time('nodes');
  const chunks = (await run({ phase: 1 })).flat().sort((x, y) => x[0] - y[0]);
  const total = chunks.reduce((s, c) => s + c[1].length, 0);
  const ids = new Float64Array(new SharedArrayBuffer(total * 8)), ll = new Float64Array(new SharedArrayBuffer(total * 16));
  let o = 0;
  for (const [, i, l] of chunks) { ids.set(i, o); ll.set(l, o * 2); o += i.length; }
  console.timeEnd('nodes');
  console.time('ways');
  const parts = await run({ phase: 2, ids, ll });
  const ways = parts.flatMap((x) => x.ways).sort((x, y) => x.id - y.id);
  const have = new Set(ways.map((w) => w.id));
  const rels = parts.flatMap((x) => x.rels).filter((r) => r.members.some((m) => have.has(m[0]))).sort((x, y) => x.id - y.id);
  console.timeEnd('ways');
  fs.writeFileSync(outFile, v8.serialize({ ways, rels, trees: Float64Array.from(chunks.flatMap((c) => c[3])), calming: chunks.flatMap((c) => c[4]), stops: chunks.flatMap((c) => c[5]), points: chunks.flatMap((c) => c[6]), furniture: chunks.flatMap((c) => c[7]) }));
  console.log(`${total} nodes, ${ways.length} ways, ${rels.length} relations`);
}
