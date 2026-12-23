/**
 * Reader of Assetto Corsa .kn5 models. Own code, written from the layout visible in the AcTools sources
 * (https://github.com/gro-ove/actools, AcTools/Kn5File). The file is untrusted: every length is checked
 * against what is left before anything is allocated. Nothing here decrypts or repairs protected files.
 */

/** The file cannot be read: damaged, protected or not a kn5 at all */
export class Kn5Error extends Error {}

const LIMITS = { string: 1024, textures: 4096, materials: 8192, properties: 256, nodes: 100_000, depth: 100, bones: 1024 };
const NODE = { base: 1, mesh: 2, skinned: 3 };

class Cursor {
  constructor(buf) {
    this.buf = buf;
    this.at = 0;
  }

  /** Moves past `n` bytes and returns where they start */
  take(n, what) {
    if (!(n >= 0) || this.at + n > this.buf.length) throw new Kn5Error(`plik kończy się w środku (${what})`);
    const start = this.at;
    this.at += n;
    return start;
  }

  u8(what) { return this.buf[this.take(1, what)]; }
  i32(what) { return this.buf.readInt32LE(this.take(4, what)); }
  f32(what) { return this.buf.readFloatLE(this.take(4, what)); }

  count(max, what) {
    const n = this.i32(what);
    if (n < 0 || n > max) throw new Kn5Error(`niemożliwa liczba: ${what} = ${n}`);
    return n;
  }

  string(what) {
    const n = this.count(LIMITS.string, `długość nazwy (${what})`);
    const start = this.take(n, what);
    return this.buf.toString('utf8', start, start + n);
  }

  floats(n, what) {
    const start = this.take(n * 4, what);
    return Float32Array.from({ length: n }, (_, i) => this.buf.readFloatLE(start + i * 4));
  }
}

function readVertices(c, stride) {
  const count = c.count(Math.floor((c.buf.length - c.at) / stride), 'wierzchołki');
  const start = c.take(count * stride, 'wierzchołki');
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const o = start + i * stride;
    for (let k = 0; k < 3; k++) {
      pos[i * 3 + k] = c.buf.readFloatLE(o + k * 4);
      nrm[i * 3 + k] = c.buf.readFloatLE(o + 12 + k * 4);
    }
    // Both formats count V from the top of the picture, so UVs go over unchanged
    uv[i * 2] = c.buf.readFloatLE(o + 24);
    uv[i * 2 + 1] = c.buf.readFloatLE(o + 28);
  }
  if (!pos.every((v) => Math.abs(v) < 1e5)) throw new Kn5Error('współrzędne wierzchołków nie są liczbami');
  return { pos, nrm, uv, count };
}

function readIndices(c, vertexCount) {
  const count = c.count(Math.floor((c.buf.length - c.at) / 2), 'indeksy');
  const start = c.take(count * 2, 'indeksy');
  const idx = new Uint32Array(count - (count % 3));
  for (let i = 0; i < idx.length; i++) {
    idx[i] = c.buf.readUInt16LE(start + i * 2);
    if (idx[i] >= vertexCount) throw new Kn5Error('indeks wskazuje poza listę wierzchołków');
  }
  return idx;
}

function readNode(c, state, depth) {
  if (depth > LIMITS.depth || ++state.nodes > LIMITS.nodes) throw new Kn5Error('zbyt rozbudowane drzewo węzłów');
  const type = c.i32('typ węzła');
  if (type < 1 || type > 3) throw new Kn5Error(`nieznany typ węzła ${type}`);
  const name = c.string('węzeł');
  const children = c.count(LIMITS.nodes, 'dzieci węzła');
  const node = { type, name, active: c.u8('węzeł') !== 0, visible: true, children: [] };
  if (type === NODE.base) {
    node.matrix = c.floats(16, 'macierz');
    if (!node.matrix.every(Number.isFinite)) throw new Kn5Error('macierz węzła nie jest liczbą');
  } else {
    c.u8('cień');
    node.visible = c.u8('widoczność') !== 0;
    node.transparent = c.u8('przezroczystość') !== 0;
    if (type === NODE.skinned) {
      const bones = c.count(LIMITS.bones, 'kości');
      for (let i = 0; i < bones; i++) {
        c.string('kość');
        c.take(64, 'kość');
      }
    }
    Object.assign(node, readVertices(c, type === NODE.skinned ? 76 : 44));
    node.idx = readIndices(c, node.count);
    node.material = c.i32('materiał siatki');
    if (node.material < 0 || node.material >= state.materials) throw new Kn5Error('siatka wskazuje nieistniejący materiał');
    c.take(4, 'warstwa');
    node.lodIn = c.f32('LOD');
    c.take(4, 'LOD');
    if (type === NODE.mesh) {
      c.take(16, 'sfera otaczająca');
      node.visible = c.u8('renderowanie') !== 0 && node.visible;
    }
  }
  for (let i = 0; i < children; i++) node.children.push(readNode(c, state, depth + 1));
  return node;
}

/** { version, textures: Map(name -> bytes), materials: [...], root, trailingBytes } */
export function readKn5(buf) {
  const c = new Cursor(buf);
  if (buf.length < 10 || buf.toString('latin1', 0, 6) !== 'sc6969') throw new Kn5Error('brak nagłówka kn5');
  c.take(6, 'nagłówek');
  const version = c.i32('wersja');
  if (version < 1 || version > 20) throw new Kn5Error(`nieznana wersja kn5 (${version})`);
  if (version > 5) c.take(4, 'nagłówek');

  const textures = new Map();
  for (let n = c.count(LIMITS.textures, 'tekstury'); n > 0; n--) {
    c.take(4, 'tekstura');
    const name = c.string('tekstura');
    const size = c.count(buf.length, 'rozmiar tekstury');
    const start = c.take(size, 'tekstura');
    textures.set(name.toLowerCase(), buf.subarray(start, start + size));
  }

  const materials = [];
  for (let n = c.count(LIMITS.materials, 'materiały'); n > 0; n--) {
    const mat = { name: c.string('materiał'), shader: c.string('shader') };
    mat.blend = c.u8('materiał'); // 0 opaque, 1 alpha blend, 2 alpha to coverage
    mat.alphaTested = c.u8('materiał') !== 0;
    c.take(4, 'materiał');
    mat.props = new Map();
    for (let p = c.count(LIMITS.properties, 'właściwości materiału'); p > 0; p--) {
      const key = c.string('właściwość');
      const v = c.floats(10, 'właściwość');
      mat.props.set(key, { value: v[0], color: [...v.slice(3, 6)] });
    }
    mat.maps = new Map();
    for (let p = c.count(LIMITS.properties, 'tekstury materiału'); p > 0; p--) {
      const slot = c.string('slot tekstury');
      c.take(4, 'slot tekstury');
      mat.maps.set(slot, c.string('nazwa tekstury'));
    }
    materials.push(mat);
  }
  const root = readNode(c, { nodes: 0, materials: materials.length }, 0);
  return { version, textures, materials, root, trailingBytes: buf.length - c.at };
}

/** Animation file (.ksanim): Map(node name in capitals -> way between its first and last frame, rad). Damaged file: empty */
export function readTurns(buf) {
  const turns = new Map();
  try {
    const c = new Cursor(buf);
    const version = c.i32('wersja animacji');
    if (version !== 1 && version !== 2) return turns;
    for (let n = c.count(LIMITS.nodes, 'węzły animacji'); n > 0; n--) {
      const name = c.string('węzeł animacji');
      const stride = version === 1 ? 16 : 10; // matrix, or quaternion + position + scale
      const frames = c.count(Math.floor((buf.length - c.at) / (stride * 4)), 'klatki');
      if (!frames) continue;
      const all = c.floats(frames * stride, 'klatki');
      const [a, b] = [all.slice(0, stride), all.slice(-stride)];
      const dot = (n0) => a.slice(0, n0).reduce((sum, v, i) => sum + v * b[i], 0);
      // Trace of A^T * B for matrices (3x3 part), quaternion product otherwise
      const turn = version === 1
        ? Math.acos(Math.min(1, Math.max(-1, ([0, 1, 2, 4, 5, 6, 8, 9, 10].reduce((sum, k) => sum + a[k] * b[k], 0) - 1) / 2)))
        : 2 * Math.acos(Math.min(1, Math.abs(dot(4))));
      if (Number.isFinite(turn)) turns.set(name.toUpperCase(), turn);
    }
  } catch (e) {
    if (!(e instanceof Kn5Error)) throw e;
    turns.clear();
  }
  return turns;
}
