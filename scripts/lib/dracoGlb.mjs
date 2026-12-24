/**
 * Draco-compresses the triangle meshes of a finished GLB. Nodes, names, materials and pictures stay as they are,
 * so the game finds the same parts in it. Meshes that already are compressed are left alone.
 */
import draco3d from 'draco3d';

const EXT = 'KHR_draco_mesh_compression';
const BITS = { POSITION: 14, NORMAL: 10, TEX_COORD: 12, COLOR: 8, GENERIC: 12 };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const FLOAT = 5126;

const pad4 = (buf, fill = 0) => Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4, fill)]);
const semantic = (name) => (name === 'POSITION' || name === 'NORMAL' ? name : name.startsWith('TEXCOORD') ? 'TEX_COORD' : name.startsWith('COLOR') ? 'COLOR' : 'GENERIC');

export async function compressGlb(glb) {
  const jsonSize = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonSize).toString());
  const bin = glb.subarray(28 + jsonSize);
  const lib = await draco3d.createEncoderModule({});

  const read = (accessor) => {
    const view = json.bufferViews[accessor.bufferView];
    const n = SIZE[accessor.type];
    const bytes = { 5121: 1, 5123: 2, 5125: 4, [FLOAT]: 4 }[accessor.componentType];
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const stride = view.byteStride ?? n * bytes;
    const out = accessor.componentType === FLOAT ? new Float32Array(accessor.count * n) : new Uint32Array(accessor.count * n);
    for (let i = 0; i < accessor.count; i++) {
      for (let k = 0; k < n; k++) {
        const at = start + i * stride + k * bytes;
        out[i * n + k] = accessor.componentType === FLOAT ? bin.readFloatLE(at) : bin.readUIntLE(at, bytes);
      }
    }
    return out;
  };

  const extra = [];
  for (const p of json.meshes.flatMap((m) => m.primitives)) {
    const used = Object.entries(p.attributes);
    if (p.extensions?.[EXT] || p.targets || p.indices === undefined || (p.mode ?? 4) !== 4) continue;
    if (used.some(([, a]) => json.accessors[a].componentType !== FLOAT)) continue;
    const encoder = new lib.Encoder();
    const builder = new lib.MeshBuilder();
    const mesh = new lib.Mesh();
    const out = new lib.DracoInt8Array();
    try {
      const idx = read(json.accessors[p.indices]);
      builder.AddFacesToMesh(mesh, idx.length / 3, idx);
      const attributes = {};
      for (const [name, a] of used) {
        const accessor = json.accessors[a];
        attributes[name] = builder.AddFloatAttributeToMesh(mesh, lib[semantic(name)], accessor.count, SIZE[accessor.type], read(accessor));
      }
      for (const [name, bits] of Object.entries(BITS)) encoder.SetAttributeQuantization(lib[name], bits);
      encoder.SetSpeedOptions(3, 3);
      encoder.SetEncodingMethod(lib.MESH_EDGEBREAKER_ENCODING);
      encoder.SetTrackEncodedProperties(true);
      const size = encoder.EncodeMeshToDracoBuffer(mesh, out);
      if (size <= 0) throw new Error('Draco could not encode a mesh');
      const data = Buffer.alloc(size);
      for (let i = 0; i < size; i++) data[i] = out.GetValue(i);
      const bufferView = json.bufferViews.push({ data: extra.push(data) - 1 }) - 1;
      // Accessors of its own: the encoder may change the number of points
      const own = (a, count) => {
        const { bufferView: _view, byteOffset: _offset, ...rest } = json.accessors[a];
        return json.accessors.push({ ...rest, count }) - 1;
      };
      for (const [name, a] of used) p.attributes[name] = own(a, encoder.GetNumberOfEncodedPoints());
      p.indices = own(p.indices, encoder.GetNumberOfEncodedFaces() * 3);
      p.extensions = { ...p.extensions, [EXT]: { bufferView, attributes } };
    } finally {
      for (const o of [out, mesh, builder, encoder]) lib.destroy(o);
    }
  }
  if (!extra.length) return glb;

  // Drop the accessors and views nothing points to any more
  const prune = (list, refs) => {
    const map = new Map();
    const kept = [];
    for (const [holder, key] of refs) {
      const from = holder[key];
      if (!map.has(from)) map.set(from, kept.push(list[from]) - 1);
      holder[key] = map.get(from);
    }
    return kept;
  };
  const prims = json.meshes.flatMap((m) => m.primitives);
  const samplers = (json.animations ?? []).flatMap((a) => a.samplers);
  json.accessors = prune(json.accessors, [
    ...prims.flatMap((p) => [...Object.keys(p.attributes).map((k) => [p.attributes, k]), ...(p.indices === undefined ? [] : [[p, 'indices']]), ...(p.targets ?? []).flatMap((t) => Object.keys(t).map((k) => [t, k]))]),
    ...samplers.flatMap((s) => [[s, 'input'], [s, 'output']]),
    ...(json.skins ?? []).filter((s) => s.inverseBindMatrices !== undefined).map((s) => [s, 'inverseBindMatrices']),
  ]);
  json.bufferViews = prune(json.bufferViews, [
    ...json.accessors.filter((a) => a.bufferView !== undefined).map((a) => [a, 'bufferView']),
    ...(json.images ?? []).filter((i) => i.bufferView !== undefined).map((i) => [i, 'bufferView']),
    ...prims.filter((p) => p.extensions?.[EXT]).map((p) => [p.extensions[EXT], 'bufferView']),
  ]);
  const chunks = [];
  let bytes = 0;
  json.bufferViews = json.bufferViews.map(({ data, ...view }) => {
    const part = data === undefined ? bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength) : extra[data];
    const next = { ...view, buffer: 0, byteOffset: bytes, byteLength: part.length };
    chunks.push(pad4(part));
    bytes += chunks.at(-1).length;
    return next;
  });
  json.buffers = [{ byteLength: bytes }];
  for (const k of ['extensionsUsed', 'extensionsRequired']) json[k] = [...new Set([...(json[k] ?? []), EXT])];

  const text = pad4(Buffer.from(JSON.stringify(json)), 0x20);
  const head = Buffer.alloc(20);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + text.length + bytes, 8);
  head.writeUInt32LE(text.length, 12);
  head.write('JSON', 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(bytes, 0);
  binHead.write('BIN\0', 4, 'latin1');
  return Buffer.concat([head, text, binHead, ...chunks]);
}
