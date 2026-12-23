/**
 * Quick check of the converter on a made-up mod: node scripts/assetto/check.mjs
 * The finished GLB goes through the game's own wheel finder; broken model files have to be refused.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import draco3d from 'draco3d';
import { build } from 'esbuild'; // comes with Vite
import * as THREE from 'three';
import { convert } from './convert.mjs';
import { Kn5Error, readKn5 } from './lib/kn5.mjs';
import { makeTestMod } from './make-test-mod.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
// Inside node_modules, so that the bundled game code finds `three`
const tmp = fs.mkdtempSync(path.join(fs.existsSync(path.join(root, 'node_modules')) ? path.join(root, 'node_modules') : os.tmpdir(), '.assetto-check-'));
try {
  const modDir = path.join(tmp, 'mod');
  await makeTestMod(modDir);
  const { files, data, warnings } = await convert(modDir, path.join(tmp, 'out'), { id: 'test_gt', triangles: 20_000 });

  // Same scene the game's loader would make
  const glb = fs.readFileSync(files.glb);
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength));
  const bin = glb.subarray(28 + jsonLength);
  const draco = await draco3d.createDecoderModule({});
  const scene = new THREE.Group();
  for (const { mesh } of json.nodes) {
    const { name, primitives: [p] } = json.meshes[mesh];
    const { bufferView, attributes } = p.extensions.KHR_draco_mesh_compression;
    const { byteOffset, byteLength } = json.bufferViews[bufferView];
    const decoder = new draco.Decoder();
    const model = new draco.Mesh();
    assert(decoder.DecodeArrayToMesh(new Int8Array(bin.subarray(byteOffset, byteOffset + byteLength)), byteLength, model).ok(), name);
    assert.equal(model.num_points(), json.accessors[p.attributes.POSITION].count);
    assert.equal(model.num_faces() * 3, json.accessors[p.indices].count);
    const values = new draco.DracoFloat32Array();
    decoder.GetAttributeFloatForAllPoints(model, decoder.GetAttributeByUniqueId(model, attributes.POSITION), values);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: values.size() }, (_, i) => values.GetValue(i)), 3));
    const out = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ name: json.materials[p.material].name }));
    out.name = name;
    scene.add(out);
  }

  const bundle = path.join(tmp, 'wheelRig.mjs');
  await build({ entryPoints: [path.join(root, 'src/utils/wheelRig.ts')], bundle: true, format: 'esm', external: ['three'], outfile: bundle, logLevel: 'error' });
  const { findWheelZones } = await import(pathToFileURL(bundle));
  const zones = findWheelZones(scene);
  assert.equal(zones.length, 4, 'gra nie znajduje czterech kół');
  zones.forEach((z, i) => [z.cx, z.cy, z.cz].forEach((v, k) => assert(Math.abs(v - data.model.kola[i].srodek[k]) < 0.01)));

  // Turned to face +Z: driver on the left, lamps where they belong
  assert(data.model.kierownica[0] > 0.3 && data.model.kierownica[2] > 0.3);
  assert(data.propozycja.CAR_LIGHTS.head[0][4] > 1.9 && data.propozycja.CAR_LIGHTS.tail[0][5] < -1.9);
  assert.deepEqual(warnings, ['Model obrócony o 180°, żeby przód był z przodu.']);
  assert(!json.materials.some((m) => /trim|sticker/i.test(m.name)));

  // Damaged files: always a clear refusal, never a crash or a huge allocation
  const good = fs.readFileSync(path.join(modDir, 'test.kn5'));
  let refused = 0;
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 300; i++) {
    const bad = Buffer.from(good.subarray(0, i % 2 ? good.length : random(good.length)));
    for (let k = 0; i % 2 && k < 20; k++) bad[random(k < 10 ? 9000 : bad.length)] = random(256);
    try {
      readKn5(bad);
    } catch (e) {
      assert(e instanceof Kn5Error, e.stack);
      refused++;
    }
  }
  assert(refused > 200);
  fs.rmSync(path.join(modDir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(modDir, 'data.acd'), 'x');
  const packed = await convert(modDir, path.join(tmp, 'out'), { id: 'test_gt' });
  assert(packed.report.includes('spakowane w data.acd') && packed.data.zModa.mocKM === 240);
  fs.writeFileSync(path.join(modDir, 'test.kn5'), 'encrypted');
  await assert.rejects(convert(modDir, path.join(tmp, 'out')), /zabezpieczony przez autora/);
  console.log(`OK: koła znalezione przez kod gry, GLB ${Math.round(glb.length / 1024)} kB, odrzucone uszkodzone pliki: ${refused}/300`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
