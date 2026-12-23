/**
 * Decoders for block-compressed textures (BC1-BC5, BC7) and the DDS container around them.
 *
 * The block decoders and the BC7 partition tables are ported to JavaScript from bcdec by Sergii "iOrange"
 * Kudlai (https://github.com/iOrange/bcdec), dual-licensed MIT / Unlicense; used here under the Unlicense.
 */

/** BC7: which subset every pixel belongs to. a / b / c = subset 0 / 1 / 2, stored with one index bit less */
const PARTITIONS = [
  'a01100110011001ba00100010001000ba11101110111011ba00100110011011ba00000010001001ba01101110111111ba00100110111111ba00000010011011b' +
  'a00000000001001ba01101111111111ba00000010111111ba00000000001011ba00101111111111ba00000001111111ba00011111111111ba00000000000111b' +
  'a00010001110111ba1b1000100000000a0000000b0001110a1b1001100010000a0b1000100000000a0001000b1001110a0000000b0001100a11100110011000b' +
  'a0b1000100010000a0001000b0001100a1b0011001100110a0b1011001101100a0010111b1101000a0001111b1110000a1b1000110001110a0b1100110011100' +
  'a10101010101010ba00011110000111ba10110b001011010a0110011b1001100a0b1110000111100a1010101b0101010a11010010110100ba10110101010010b' +
  'a1b1001111001110a0010011b1001000a0b1001001001100a0b1101111011100a1b0100110010110a01111001100001ba11001101001100ba00001b001100000' +
  'a10011b001000000a0b0011100100000a00000b001110010a0000100b1100100a11011001001001ba01101101100100ba1b0001110011100a0b1100111000110' +
  'a11011001100100ba11000110011100ba11111101000000ba00110001110011ba00011110011001ba0b1001111110000a0b0001011101110a10001000111011b',
  'a01b00110221222ca00b0011c2112221a0002001c211221ba22c00220011011ba0000000b122112ca01b00110022002ca02c00221111111ba0110011c211221b' +
  'a0000000b111222ca0001111b111222ca00011b12222222ca01200b20012001ca11201b20112011ca1220b220122012ca01b01121122122ca01b2001c2002220' +
  'a00b00110112112ca11b0011c0012200a0001122b122112ca02c00220022111ba11b01110222022ca00b0001c2212221a00000b10122012ca0001100c2b02210' +
  'a12c0b2200110000a0120012b122222ca11012c1b2210110a00001b012c11221a0221102b102002ca1100b102002222ca011012201c2001ba0002000c211222b' +
  'a0000002b122122ca22c00220012001ba01b00120022022ca1200b2001c00120a00011b122c20000a1201201c0b20120a1202012bc010120a011220011c2001b' +
  'a01111c22200001ba10b01012222222ca0000000c121212ba0221b220022112ca02c00110022001ba22012c10220122ba10122c22222010ba0002121c121212b' +
  'a10b01010101222ca22c01110222011ba0021b120002111ca0002b122112211ca2220b110111022ca0021112b112000ca1100b100110222ca000000021b2211c' +
  'a1100b102222222ca022001100b1002ca0221122b122002ca000000000002b1ca00c00010002000ba22212220222b22ca10b22222222222ca11b2011c2012220',
];
const WEIGHTS = {
  2: [0, 21, 43, 64],
  3: [0, 9, 18, 27, 37, 46, 55, 64],
  4: [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64],
};
const COLOR_BITS = [4, 6, 5, 7, 5, 7, 7, 5];
const ALPHA_BITS = [0, 0, 0, 0, 6, 8, 7, 5];

/** Colour part of BC1-BC3 into `out` (RGBA, 4x4) */
function colorBlock(src, at, out, opaqueOnly) {
  const c0 = src[at] | (src[at + 1] << 8);
  const c1 = src[at + 2] | (src[at + 3] << 8);
  const [r0, g0, b0] = [(c0 >> 11) & 31, (c0 >> 5) & 63, c0 & 31];
  const [r1, g1, b1] = [(c1 >> 11) & 31, (c1 >> 5) & 63, c1 & 31];
  const full = (r, g, b) => [(r * 527 + 23) >> 6, (g * 259 + 33) >> 6, (b * 527 + 23) >> 6, 255];
  const palette = [full(r0, g0, b0), full(r1, g1, b1)];
  if (c0 > c1 || opaqueOnly) {
    const third = (r, g, b) => [(r * 351 + 61) >> 7, (g * 2763 + 1039) >> 11, (b * 351 + 61) >> 7, 255];
    palette.push(third(2 * r0 + r1, 2 * g0 + g1, 2 * b0 + b1), third(r0 + 2 * r1, g0 + 2 * g1, b0 + 2 * b1));
  } else {
    palette.push([((r0 + r1) * 1053 + 125) >> 8, ((g0 + g1) * 4145 + 1019) >> 11, ((b0 + b1) * 1053 + 125) >> 8, 255], [0, 0, 0, 0]);
  }
  for (let i = 0; i < 16; i++) {
    const c = palette[(src[at + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3];
    for (let k = 0; k < 4; k++) out[i * 4 + k] = c[k];
  }
}

/** One interpolated channel (alpha of BC3, both channels of BC4 / BC5) */
function smoothBlock(src, at, out, channel) {
  const a = src[at];
  const b = src[at + 1];
  const v = [a, b];
  if (a > b) for (let i = 1; i < 7; i++) v.push(Math.trunc(((7 - i) * a + i * b) / 7));
  else {
    for (let i = 1; i < 5; i++) v.push(Math.trunc(((5 - i) * a + i * b) / 5));
    v.push(0, 255);
  }
  for (let half = 0; half < 2; half++) {
    const o = at + 2 + half * 3;
    const bits = src[o] | (src[o + 1] << 8) | (src[o + 2] << 16);
    for (let i = 0; i < 8; i++) out[(half * 8 + i) * 4 + channel] = v[(bits >> (i * 3)) & 7];
  }
}

function bc7Block(src, at, out) {
  let bit = 0;
  const read = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v |= ((src[at + (bit >> 3)] >> (bit & 7)) & 1) << i;
    return v;
  };
  let mode = 0;
  while (mode < 8 && !read(1)) mode++;
  if (mode === 8) return void out.fill(0);

  const subsets = mode === 0 || mode === 2 ? 3 : mode === 1 || mode === 3 || mode === 7 ? 2 : 1;
  const partition = subsets > 1 ? read(mode === 0 ? 4 : 6) : 0;
  const rotation = mode === 4 || mode === 5 ? read(2) : 0;
  const swapIndices = mode === 4 && read(1) === 1;
  const ends = Array.from({ length: subsets * 2 }, () => [0, 0, 0, 0]);
  for (let c = 0; c < 3; c++) for (const e of ends) e[c] = read(COLOR_BITS[mode]);
  if (ALPHA_BITS[mode]) for (const e of ends) e[3] = read(ALPHA_BITS[mode]);

  const pBit = mode === 0 || mode === 1 || mode === 3 || mode === 6 || mode === 7 ? 1 : 0;
  if (pBit) {
    const shared = mode === 1 ? [read(1), read(1)] : null;
    ends.forEach((e, i) => {
      const p = shared ? shared[i >> 1] : read(1);
      for (let c = 0; c < 4; c++) e[c] = (e[c] << 1) | p;
    });
  }
  const widen = (v, bits) => (v << (8 - bits)) | ((v << (8 - bits)) >> bits);
  for (const e of ends) {
    for (let c = 0; c < 3; c++) e[c] = widen(e[c], COLOR_BITS[mode] + pBit);
    e[3] = ALPHA_BITS[mode] ? widen(e[3], ALPHA_BITS[mode] + pBit) : 255;
  }

  const bits = mode === 0 || mode === 1 ? 3 : mode === 6 ? 4 : 2;
  const bits2 = mode === 4 ? 3 : mode === 5 ? 2 : 0;
  const table = subsets > 1 ? PARTITIONS[subsets - 2] : null;
  const first = [];
  for (let i = 0; i < 16; i++) {
    const anchor = table ? table[partition * 16 + i] >= 'a' : i === 0;
    first.push(read(anchor ? bits - 1 : bits));
  }
  const mix = (a, b, w) => (a * (64 - w) + b * w + 32) >> 6;
  for (let i = 0; i < 16; i++) {
    const s = table ? parseInt(table[partition * 16 + i], 16) : 0;
    const subset = s >= 10 ? s - 10 : s;
    const [lo, hi] = [ends[subset * 2], ends[subset * 2 + 1]];
    let color = WEIGHTS[bits][first[i]];
    let alpha = color;
    if (bits2) {
      const second = WEIGHTS[bits2][read(i ? bits2 : bits2 - 1)];
      if (swapIndices) color = second;
      else alpha = second;
    }
    const px = [mix(lo[0], hi[0], color), mix(lo[1], hi[1], color), mix(lo[2], hi[2], color), mix(lo[3], hi[3], alpha)];
    if (rotation) [px[rotation - 1], px[3]] = [px[3], px[rotation - 1]];
    for (let k = 0; k < 4; k++) out[i * 4 + k] = px[k];
  }
}

const greyFrom = (out, channels) => {
  for (let i = 0; i < 64; i += 4) {
    if (channels === 1) out[i + 1] = out[i + 2] = out[i];
    else out[i + 2] = 0;
    out[i + 3] = 255;
  }
};

export const BLOCKS = {
  BC1: { bytes: 8, decode: (s, at, out) => colorBlock(s, at, out, false) },
  BC2: {
    bytes: 16,
    decode: (s, at, out) => {
      colorBlock(s, at + 8, out, true);
      for (let i = 0; i < 16; i++) out[i * 4 + 3] = ((s[at + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17;
    },
  },
  BC3: { bytes: 16, decode: (s, at, out) => { colorBlock(s, at + 8, out, true); smoothBlock(s, at, out, 3); } },
  BC4: { bytes: 8, decode: (s, at, out) => { smoothBlock(s, at, out, 0); greyFrom(out, 1); } },
  BC5: { bytes: 16, decode: (s, at, out) => { smoothBlock(s, at, out, 0); smoothBlock(s, at + 8, out, 1); greyFrom(out, 2); } },
  BC7: { bytes: 16, decode: bc7Block },
};

const FOURCC = { DXT1: 'BC1', DXT2: 'BC2', DXT3: 'BC2', DXT4: 'BC3', DXT5: 'BC3', ATI1: 'BC4', BC4U: 'BC4', ATI2: 'BC5', BC5U: 'BC5' };
const RGBA_MASKS = [0xff, 0xff00, 0xff0000, 0xff000000];
const BGRA_MASKS = [0xff0000, 0xff00, 0xff, 0xff000000];
const DXGI = {
  28: RGBA_MASKS, 29: RGBA_MASKS, 87: BGRA_MASKS, 91: BGRA_MASKS,
  88: [...BGRA_MASKS.slice(0, 3), 0], 93: [...BGRA_MASKS.slice(0, 3), 0],
  71: 'BC1', 72: 'BC1', 74: 'BC2', 75: 'BC2', 77: 'BC3', 78: 'BC3', 80: 'BC4', 83: 'BC5', 98: 'BC7', 99: 'BC7',
};
const MAX_SIDE = 16384;

/** Pixels of the smallest mip level that is still at least `wantedSide` on its longer side */
export function decodeDds(file, wantedSide = Infinity) {
  if (file.length < 128 || file.toString('latin1', 0, 4) !== 'DDS ') throw new Error('to nie jest DDS');
  let height = file.readUInt32LE(12);
  let width = file.readUInt32LE(16);
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) throw new Error(`niemożliwy rozmiar DDS ${width}x${height}`);
  const mips = Math.min(Math.max(1, file.readUInt32LE(28)), 15);
  const flags = file.readUInt32LE(80);
  const fourCC = file.toString('latin1', 84, 88);
  let at = 128;
  let format; // name of a block format, or the channel masks of plain pixels
  let bytesPerPixel = 4;
  if (flags & 4) {
    if (fourCC === 'DX10') {
      if (file.length < 148) throw new Error('ucięty nagłówek DDS');
      const id = file.readUInt32LE(128);
      at = 148;
      format = DXGI[id];
      if (!format) throw new Error(`nieobsługiwany format DDS (DXGI ${id})`);
    } else {
      format = FOURCC[fourCC];
      if (!format) throw new Error('nieobsługiwany format DDS');
    }
  } else {
    const bits = file.readUInt32LE(88);
    if (![8, 16, 24, 32].includes(bits)) throw new Error(`nieobsługiwany format DDS (${bits} bitów)`);
    bytesPerPixel = bits / 8;
    format = [92, 96, 100, 104].map((o) => file.readUInt32LE(o));
    if (!(flags & 1)) format[3] = 0;
    if (flags & 0x20000 || (!format[1] && !format[2])) format[1] = format[2] = format[0]; // luminance
  }
  const block = typeof format === 'string' ? BLOCKS[format] : null;
  const sizeOf = (w, h) => (block ? Math.ceil(w / 4) * Math.ceil(h / 4) * block.bytes : w * h * bytesPerPixel);
  for (let m = 1; m < mips; m++) {
    const [w, h] = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
    const next = at + sizeOf(width, height);
    if (Math.max(w, h) < wantedSide || next + sizeOf(w, h) > file.length) break;
    [width, height, at] = [w, h, next];
  }
  if (at + sizeOf(width, height) > file.length) throw new Error('ucięte dane DDS');

  const data = Buffer.alloc(width * height * 4);
  if (block) {
    const px = new Uint8Array(64);
    for (let y = 0; y < height; y += 4) {
      for (let x = 0; x < width; x += 4, at += block.bytes) {
        block.decode(file, at, px);
        for (let j = 0; j < 4 && y + j < height; j++) {
          for (let i = 0; i < 4 && x + i < width; i++) {
            const o = ((y + j) * width + x + i) * 4;
            for (let k = 0; k < 4; k++) data[o + k] = px[(j * 4 + i) * 4 + k];
          }
        }
      }
    }
  } else {
    const channels = format.map((mask) => {
      if (!mask) return null;
      const shift = 31 - Math.clz32(mask & -mask);
      return { mask, shift, max: mask >>> shift };
    });
    for (let i = 0; i < width * height; i++, at += bytesPerPixel) {
      const v = file.readUIntLE(at, bytesPerPixel);
      channels.forEach((c, k) => { data[i * 4 + k] = c ? Math.round((((v & c.mask) >>> c.shift) * 255) / c.max) : k === 3 ? 255 : 0; });
    }
  }
  return { width, height, data };
}
