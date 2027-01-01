/**
 * Turns a plain GLB (Sketchfab download, no compression) into a mod folder the converter reads:
 *   node scripts/assetto/glb-to-mod.mjs <model.glb> <mod folder> [wheels.json]
 * wheels.json: { "LF": ["node", ...], "RF": [...], "LR": [...], "RR": [...], "skip": ["material or node", ...] }.
 * The author and licence written in the file go to readme.txt.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
const f32 = (...v) => Buffer.from(Float32Array.from(v).buffer);
const str = (s) => Buffer.concat([i32(Buffer.byteLength(s)), Buffer.from(s)]);
const MAX_VERTICES = 65_535;

const [file, dir, wheelFile] = process.argv.slice(2);
if (!file || !dir) throw new Error('Użycie: node scripts/assetto/glb-to-mod.mjs <model.glb> <folder moda> [kola.json]');
const { skip = [], ...wheels } = wheelFile ? JSON.parse(fs.readFileSync(wheelFile, 'utf8')) : {};

const glb = fs.readFileSync(file);
const jsonSize = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.toString('utf8', 20, 20 + jsonSize));
const bin = glb.subarray(28 + jsonSize);
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const READ = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] };

function accessor(index) {
  const a = gltf.accessors[index];
  const view = gltf.bufferViews[a.bufferView];
  const n = SIZE[a.type];
  const [bytes, read] = READ[a.componentType];
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const stride = view.byteStride ?? n * bytes;
  const out = new Float64Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = bin[read](start + i * stride + k * bytes);
  return out;
}

/** kn5 indices have 16 bits: bigger meshes go out in pieces */
function meshes(name, p) {
  const [pos, nrm] = [accessor(p.attributes.POSITION), accessor(p.attributes.NORMAL)];
  const uv = p.attributes.TEXCOORD_0 === undefined ? null : accessor(p.attributes.TEXCOORD_0);
  const idx = accessor(p.indices);
  const out = [];
  let [remap, rows, tris] = [new Map(), [], []];
  const flush = () => {
    if (tris.length) {
      out.push(Buffer.concat([
        i32(2), str(name), i32(0), Buffer.from([1, 1, 1, 0]), i32(remap.size), Buffer.from(Float32Array.from(rows).buffer),
        i32(tris.length), Buffer.from(Uint16Array.from(tris).buffer), i32(p.material), i32(0), f32(0, 0, 0, 0, 0, 1), Buffer.from([1]),
      ]));
    }
    [remap, rows, tris] = [new Map(), [], []];
  };
  for (let t = 0; t < idx.length; t += 3) {
    if (remap.size > MAX_VERTICES - 3) flush();
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k];
      if (!remap.has(v)) {
        remap.set(v, remap.size);
        rows.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2], uv ? uv[v * 2] : 0, uv ? uv[v * 2 + 1] : 0, 1, 0, 0);
      }
      tris.push(remap.get(v));
    }
  }
  flush();
  return out;
}

const node = (name, children, matrix = new THREE.Matrix4()) => Buffer.concat([i32(1), str(name), i32(children.length), Buffer.from([1]), f32(...matrix.elements), ...children]);
const groups = { BODY: [], ...Object.fromEntries(Object.keys(wheels).map((id) => [`WHEEL_${id}`, []])) };

(function walk(index, parent, names) {
  const n = gltf.nodes[index];
  const local = new THREE.Matrix4();
  if (n.matrix) local.fromArray(n.matrix);
  else local.compose(new THREE.Vector3(...(n.translation ?? [0, 0, 0])), new THREE.Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(n.scale ?? [1, 1, 1])));
  const world = parent.clone().multiply(local);
  const path_ = [...names, n.name];
  const wheel = Object.keys(wheels).find((id) => wheels[id].some((w) => path_.includes(w)));
  for (const p of n.mesh === undefined ? [] : gltf.meshes[n.mesh].primitives) {
    if (skip.some((s) => s === gltf.materials[p.material].name || path_.includes(s))) continue;
    groups[wheel ? `WHEEL_${wheel}` : 'BODY'].push(node(n.name, meshes(n.name, p), world));
  }
  for (const c of n.children ?? []) walk(c, world, path_);
})(gltf.scenes[gltf.scene ?? 0].nodes[0], new THREE.Matrix4(), []);

const textures = (gltf.images ?? []).map((im, i) => {
  const v = gltf.bufferViews[im.bufferView];
  return [`${i}.${im.mimeType.split('/')[1]}`, bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)];
});
const materials = gltf.materials.map((m) => {
  const pbr = m.pbrMetallicRoughness ?? {};
  const map = pbr.baseColorTexture && textures[gltf.textures[pbr.baseColorTexture.index].source][0];
  const [r, g, b] = new THREE.Color().setRGB(...(pbr.baseColorFactor ?? [1, 1, 1]).slice(0, 3)).convertLinearToSRGB().toArray();
  return Buffer.concat([
    str(m.name), str('ksPerPixel'), Buffer.from([m.alphaMode === 'BLEND' ? 1 : 0, 0]), i32(0),
    i32(1), str('ksDiffuse'), f32(0.4, 0, 0, r, g, b, 0, 0, 0, 0),
    i32(map ? 1 : 0), ...(map ? [str('txDiffuse'), i32(0), str(map)] : []),
  ]);
});
const kn5 = Buffer.concat([
  Buffer.from('sc6969'), i32(6), i32(0),
  i32(textures.length), ...textures.flatMap(([n, d]) => [i32(1), str(n), i32(d.length), d]),
  i32(materials.length), ...materials,
  node('model', Object.entries(groups).map(([name, children]) => node(name, children))),
]);
fs.mkdirSync(path.join(dir, 'ui'), { recursive: true });
fs.writeFileSync(path.join(dir, 'model.kn5'), kn5);
const { title = path.basename(file), author = '', license = '', source = '' } = gltf.asset.extras ?? {};
fs.writeFileSync(path.join(dir, 'readme.txt'), `${title}\nAutor: ${author}\nLicencja: ${license}\n${source}\n`);
fs.writeFileSync(path.join(dir, 'ui/ui_car.json'), JSON.stringify({ name: title, author }));
console.log(`${title}: ${(kn5.length / 1024 / 1024).toFixed(1)} MB → ${dir}`);
