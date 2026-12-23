/** GLB file: one mesh per material, Draco-compressed like the bigger models in public/models */
import draco3d from 'draco3d';
import * as THREE from 'three';

const BITS = { POSITION: 14, NORMAL: 10, TEX_COORD: 12 };

async function dracoEncoder() {
  const lib = await draco3d.createEncoderModule({});
  return (part) => {
    const encoder = new lib.Encoder();
    const builder = new lib.MeshBuilder();
    const mesh = new lib.Mesh();
    const out = new lib.DracoInt8Array();
    try {
      const points = part.pos.length / 3;
      builder.AddFacesToMesh(mesh, part.idx.length / 3, part.idx);
      const attributes = {
        POSITION: builder.AddFloatAttributeToMesh(mesh, lib.POSITION, points, 3, part.pos),
        NORMAL: builder.AddFloatAttributeToMesh(mesh, lib.NORMAL, points, 3, part.nrm),
      };
      if (part.uv) attributes.TEXCOORD_0 = builder.AddFloatAttributeToMesh(mesh, lib.TEX_COORD, points, 2, part.uv);
      for (const [name, bits] of Object.entries(BITS)) encoder.SetAttributeQuantization(lib[name], bits);
      encoder.SetSpeedOptions(3, 3);
      encoder.SetEncodingMethod(lib.MESH_EDGEBREAKER_ENCODING);
      encoder.SetTrackEncodedProperties(true);
      const size = encoder.EncodeMeshToDracoBuffer(mesh, out);
      if (size <= 0) throw new Error(`Draco nie zakodował siatki ${part.name}`);
      const data = Buffer.alloc(size);
      for (let i = 0; i < size; i++) data[i] = out.GetValue(i);
      return { data, attributes, points: encoder.GetNumberOfEncodedPoints(), indices: encoder.GetNumberOfEncodedFaces() * 3 };
    } finally {
      for (const o of [out, mesh, builder, encoder]) lib.destroy(o);
    }
  };
}

const linear = (rgb) => new THREE.Color().setRGB(...rgb.map((v) => v / 255), THREE.SRGBColorSpace).toArray();

/** parts: { name, pos, nrm, uv, idx, color: [r, g, b] 0-255, alpha, rough, metal, image?: { key, data } } */
export async function encodeParts(parts) {
  const encode = await dracoEncoder();
  return parts.map((p) => ({ ...p, draco: encode(p) }));
}

export function writeGlb(parts) {
  const chunks = [];
  let bytes = 0;
  const json = {
    asset: { version: '2.0', generator: 'hala-planer-3d/scripts/assetto' },
    extensionsUsed: ['KHR_draco_mesh_compression'],
    extensionsRequired: ['KHR_draco_mesh_compression'],
    scene: 0,
    scenes: [{ nodes: parts.map((_, i) => i) }],
    nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [],
  };
  const view = (data) => {
    json.bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: data.length });
    const pad = (4 - (data.length % 4)) % 4;
    chunks.push(data, Buffer.alloc(pad));
    bytes += data.length + pad;
    return json.bufferViews.length - 1;
  };
  const images = new Map();
  const texture = ({ key, data }) => {
    if (!images.has(key)) {
      json.images ??= [];
      json.textures ??= [];
      json.samplers ??= [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
      json.images.push({ bufferView: view(data), mimeType: 'image/jpeg' });
      images.set(key, json.textures.push({ sampler: 0, source: json.images.length - 1 }) - 1);
    }
    return images.get(key);
  };
  for (const p of parts) {
    const accessor = (type, count, componentType, more) => json.accessors.push({ componentType, count, type, ...more }) - 1;
    const box = new THREE.Box3().setFromArray(p.pos);
    const attributes = {
      POSITION: accessor('VEC3', p.draco.points, 5126, { min: box.min.toArray(), max: box.max.toArray() }),
      NORMAL: accessor('VEC3', p.draco.points, 5126),
    };
    if (p.uv) attributes.TEXCOORD_0 = accessor('VEC2', p.draco.points, 5126);
    const indices = accessor('SCALAR', p.draco.indices, 5125);
    const pbr = { baseColorFactor: [...linear(p.color), p.alpha], roughnessFactor: p.rough, metallicFactor: p.metal };
    if (p.image) pbr.baseColorTexture = { index: texture(p.image) };
    const material = json.materials.push({ name: p.name, pbrMetallicRoughness: pbr, ...(p.alpha < 1 ? { alphaMode: 'BLEND' } : {}) }) - 1;
    const extensions = { KHR_draco_mesh_compression: { bufferView: view(p.draco.data), attributes: p.draco.attributes } };
    const mesh = json.meshes.push({ name: p.mesh ?? p.name, primitives: [{ attributes, indices, material, extensions }] }) - 1;
    json.nodes.push({ name: p.mesh ?? p.name, mesh });
  }
  json.buffers = [{ byteLength: bytes }];
  const text = Buffer.from(JSON.stringify(json));
  const jsonChunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(chunks);
  const head = (len, type) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(len, 0);
    h.write(type, 4, 'latin1');
    return h;
  };
  const file = Buffer.alloc(12);
  file.write('glTF', 0);
  file.writeUInt32LE(2, 4);
  file.writeUInt32LE(28 + jsonChunk.length + bin.length, 8);
  return Buffer.concat([file, head(jsonChunk.length, 'JSON'), jsonChunk, head(bin.length, 'BIN\0'), bin]);
}
