/**
 * Writes a small made-up mod, to try the converter without anybody's work: node scripts/assetto/make-test-mod.mjs <folder>
 * The model has traps on purpose: front towards -Z, a blurred rim, a damaged window, a sticker, a cut-out grille.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import sharp from 'sharp';

const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
const f32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeFloatLE(x, i * 4)); return b; };
const str = (s) => Buffer.concat([i32(Buffer.byteLength(s)), Buffer.from(s)]);

/** 64x64 BC1 texture: red left top quarter, green right top, blue left bottom, grey right bottom, white dots */
function ddsTexture(hole = false) {
  const head = Buffer.alloc(128);
  head.write('DDS ', 0);
  [[4, 124], [8, 0x1007], [12, 64], [16, 64], [28, 1], [76, 32], [80, 4]].forEach(([o, v]) => head.writeUInt32LE(v, o));
  head.write('DXT1', 84);
  const blocks = [];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const b = Buffer.alloc(8);
      const color = y < 8 ? (x < 8 ? 0xf800 : 0x07e0) : x < 8 ? 0x001f : 0x8410;
      b.writeUInt16LE(hole ? 0 : color, 0);
      b.writeUInt16LE(hole ? 0x4208 : 0xffff, 2);
      // colour 0 <= colour 1: index 3 is a hole
      b.writeUInt32LE(hole ? 0x0ff00ff0 : 0x00000001, 4);
      blocks.push(b);
    }
  }
  return Buffer.concat([head, ...blocks]);
}

function vertexData(g) {
  const [p, n, uv] = ['position', 'normal', 'uv'].map((k) => g.getAttribute(k));
  const rows = [];
  for (let i = 0; i < p.count; i++) rows.push(f32(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), uv.getX(i), 1 - uv.getY(i), 1, 0, 0));
  return Buffer.concat([i32(p.count), ...rows, i32(g.index.count), Buffer.from(Uint16Array.from(g.index.array).buffer)]);
}

const node = (name, children, at = [0, 0, 0]) => Buffer.concat([i32(1), str(name), i32(children.length), Buffer.from([1]), f32(...new THREE.Matrix4().makeTranslation(...at).elements), ...children]);
const mesh = (name, g, material) => Buffer.concat([
  i32(2), str(name), i32(0), Buffer.from([1, 1, 1, 0]), vertexData(g), i32(material), i32(0), f32(0, 0, 0, 0, 0, 1), Buffer.from([1]),
]);
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d, 6, 4, 10).translate(x, y, z);

export async function makeTestMod(dir) {
  const png = await sharp({ create: { width: 256, height: 256, channels: 3, background: '#1c1c1e' } }).png().toBuffer();
  const textures = [['body.dds', ddsTexture()], ['grille.dds', ddsTexture(true)], ['tyre.png', png]];
  const MATERIALS = [
    // name, shader, blend, alpha test, diffuse
    ['EXT_Carpaint', 'ksPerPixelMultiMap_damage_dirt', 0, 0, 'body.dds'],
    ['Tyre', 'ksTyres', 0, 0, 'tyre.png'],
    ['Rim_Alloy', 'ksPerPixelMultiMap', 0, 0, 'body.dds'],
    ['EXT_Window', 'ksPerPixelReflection', 1, 0, 'body.dds'],
    ['EXT_Lights', 'ksPerPixelMultiMap', 0, 0, 'body.dds'],
    ['INT_Leather', 'ksPerPixel', 0, 0, 'missing.dds'],
    ['Grille', 'ksPerPixelAT', 0, 1, 'grille.dds'],
    ['Sticker', 'ksPerPixelAlpha', 1, 0, 'body.dds'],
    ['Disc_Steel', 'ksPerPixel', 0, 0, 'tyre.png'],
    ['Door_Trim', 'ksPerPixel', 0, 0, 'body.dds'],
    ['Exhaust', 'ksPerPixel', 0, 0, 'tyre.png'],
  ];
  const mat = (name) => MATERIALS.findIndex((m) => m[0] === name);
  const materials = MATERIALS.map(([name, shader, blend, test, map]) => Buffer.concat([
    str(name), str(shader), Buffer.from([blend, test]), i32(0),
    i32(1), str('ksDiffuse'), f32(0.4, ...Array(9).fill(0)),
    i32(1), str('txDiffuse'), i32(0), str(map),
  ]));

  // Front towards -Z here (a well-made mod has it towards +Z), so left is at -X
  const wheel = (id, x, z) => node(`WHEEL_${id}`, [
    mesh(`tyre_${id}`, new THREE.TorusGeometry(0.26, 0.06, 24, 96).scale(1, 1, 1.7).rotateY(Math.PI / 2), mat('Tyre')),
    node(`RIM_${id}`, [mesh(`rim_${id}`, new THREE.CylinderGeometry(0.2, 0.2, 0.16, 48, 3).rotateZ(Math.PI / 2), mat('Rim_Alloy'))]),
    node(`RIM_BLUR_${id}`, [mesh(`rimblur_${id}`, new THREE.CylinderGeometry(0.21, 0.21, 0.17, 24).rotateZ(Math.PI / 2), mat('Rim_Alloy'))]),
    node(`DISC_${id}`, [mesh(`disc_${id}`, new THREE.CylinderGeometry(0.14, 0.14, 0.03, 32).rotateZ(Math.PI / 2), mat('Disc_Steel'))]),
  ], [x, 0.32, z]);
  const lamps = (y, z) => [0.6, -0.6].map((x) => box(0.3, 0.12, 0.06, x, y, z));
  const root = node('test.fbx', [
    wheel('LF', -0.74, -1.3), wheel('RF', 0.74, -1.3), wheel('LR', -0.74, 1.3), wheel('RR', 0.74, 1.3),
    node('BODY', [
      mesh('shell', new THREE.BoxGeometry(1.7, 0.5, 4.2, 40, 20, 90).translate(0, 0.62, 0), mat('EXT_Carpaint')),
      mesh('roof', new THREE.BoxGeometry(1.3, 0.04, 1.4, 30, 1, 30).translate(0, 1.32, 0.3), mat('EXT_Carpaint')),
      mesh('mirrors', box(2, 0.1, 0.12, 0, 0.95, -0.6), mat('EXT_Carpaint')),
      mesh('glasshouse', box(1.32, 0.42, 1.6, 0, 1.08, 0.3), mat('EXT_Window')),
      node('DAMAGE_GLASS', [mesh('glass_broken', box(1.34, 0.44, 1.62, 0, 1.08, 0.3), mat('EXT_Window'))]),
      mesh('grille', box(0.7, 0.14, 0.03, 0, 0.6, -2.11), mat('Grille')),
      mesh('door_trim', box(1.72, 0.04, 1.6, 0, 0.6, 0), mat('Door_Trim')),
      mesh('sticker', box(0.01, 0.3, 0.6, 0.87, 0.62, 0), mat('Sticker')),
      mesh('pipe', new THREE.CylinderGeometry(0.04, 0.04, 0.3, 16).rotateX(Math.PI / 2).translate(0.5, 0.3, 2.05), mat('Exhaust')),
      ...lamps(0.7, -2.1).map((g, i) => mesh(`front_light_${i}`, g, mat('EXT_Lights'))),
      ...lamps(0.72, 2.1).map((g, i) => mesh(`rear_light_${i}`, g, mat('EXT_Lights'))),
    ]),
    node('COCKPIT_HR', [
      mesh('seats', box(1.1, 0.5, 0.4, 0, 0.75, 0.4), mat('INT_Leather')),
      node('STEER_HR', [mesh('steering', new THREE.TorusGeometry(0.17, 0.015, 10, 32), mat('INT_Leather'))], [-0.36, 0.95, -0.35]),
    ]),
    node('COCKPIT_LR', [mesh('seats_lr', box(1.1, 0.5, 0.4, 0, 0.75, 0.4), mat('INT_Leather'))]),
  ]);
  const kn5 = Buffer.concat([
    Buffer.from('sc6969'), i32(6), i32(0),
    i32(textures.length), ...textures.flatMap(([n, d]) => [i32(1), str(n), i32(d.length), d]),
    i32(materials.length), ...materials, root,
  ]);

  const files = {
    'test.kn5': kn5,
    'collider.kn5': Buffer.from('sc6969'),
    'readme.txt': 'Auto testowe z make-test-mod.mjs.\nLicencja: CC0.\n',
    'ui/ui_car.json': '{ "name": "Test GT", "author": "Halina", "version": "1.0",\n "description": "Rzędowa szóstka,\nstraight 6 z turbo", "specs": { "bhp": "240 bhp", "weight": "1,250 kg", "topspeed": "245 km/h" }, }',
    'data/lods.ini': '[LOD_0]\nFILE=test.kn5\nIN=0\nOUT=1000\n',
    'data/car.ini': '[BASIC]\nTOTALMASS=1325 ; z kierowcą\n[GRAPHICS]\nDRIVEREYES=-0.36,1.1,0.15\n[CONTROLS]\nSTEER_LOCK=450\nSTEER_RATIO=15\n',
    'data/engine.ini': '[HEADER]\nPOWER_CURVE=power.lut\n[ENGINE_DATA]\nMINIMUM=900\nLIMITER=7000\n[TURBO_0]\nMAX_BOOST=0.6\nWASTEGATE=0.5\nREFERENCE_RPM=3000\nGAMMA=2\n',
    'data/power.lut': '0|80\n2000|150\n4000|175\n6000|165\n7000|140\n8000|90\n',
    'data/drivetrain.ini': '[TRACTION]\nTYPE=RWD\n[GEARS]\nCOUNT=6\nGEAR_R=-3.4\nGEAR_1=3.6\nGEAR_2=2.1\nGEAR_3=1.5\nGEAR_4=1.15\nGEAR_5=0.95\nGEAR_6=0.8\nFINAL=3.7\n[DIFFERENTIAL]\nPOWER=0.4\n',
    'data/suspensions.ini': '[BASIC]\nWHEELBASE=2.6\n[FRONT]\nTRACK=1.48\nSPRING_RATE=52000\nDAMP_BUMP=3000\nDAMP_REBOUND=5000\n[REAR]\nTRACK=1.48\nSPRING_RATE=56000\nDAMP_BUMP=3000\nDAMP_REBOUND=5000\n',
    'data/tyres.ini': '[FRONT]\nWIDTH=0.205\nRADIUS=0.32\nRIM_RADIUS=0.2159\n[REAR]\nWIDTH=0.205\nRADIUS=0.32\nRIM_RADIUS=0.2159\n',
  };
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  if (!process.argv[2]) throw new Error('Podaj folder, w którym ma powstać mod testowy.');
  await makeTestMod(path.resolve(process.argv[2]));
  console.log(`Mod testowy: ${path.resolve(process.argv[2])}`);
}
