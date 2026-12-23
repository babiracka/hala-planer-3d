/**
 * Assetto Corsa car mod -> light GLB for the game, a JSON with data and a report in Polish.
 * Run: node scripts/assetto/convert.mjs <mod folder> <output folder> [options]; see README.md next to this file.
 * Works on local files only, runs nothing from the mod and does not open protected files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { Kn5Error, readKn5 } from './lib/kn5.mjs';
import { openMod } from './lib/mod.mjs';
import { CATEGORIES, classifyAll, collectMeshes, lampNodes, readOverrides } from './lib/parts.mjs';
import { bake, boundsOf, mergeAndWeld, orientation, placeNodes, simplifyAll, translate } from './lib/geometry.mjs';
import { Textures } from './lib/textures.mjs';
import { encodeParts, writeGlb } from './lib/glb.mjs';
import { bodyWidth, measureExhaust, measureLamps, measureSteering, measureWheels } from './lib/measure.mjs';
import { readDrive, toGame } from './lib/drive.mjs';
import { writeReport } from './lib/report.mjs';

const MB = 1024 * 1024;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Look of every category: colour without a texture (sRGB), share of the thinning error, texture kept or not */
const LOOKS = {
  lakier: { color: [150, 155, 162], rough: 0.38, metal: 0.2, tolerance: 0.7, texture: false }, // painted by the game
  szyba: { color: [28, 34, 38], alpha: 0.42, rough: 0.12, metal: 0.1, texture: false },
  klosz_przod: { color: [236, 240, 243], alpha: 0.3, rough: 0.12, metal: 0.1, texture: false },
  klosz_tyl: { color: [178, 34, 30], alpha: 0.5, rough: 0.12, metal: 0.1, texture: false },
  opona: { color: [24, 24, 25], rough: 0.9, metal: 0 },
  felga: { color: [168, 172, 177], rough: 0.35, metal: 0.45 },
  tarcza: { color: [120, 122, 125], rough: 0.45, metal: 0.45 },
  zacisk: { color: [80, 83, 87], rough: 0.5, metal: 0.3 },
  zawieszenie: { color: [40, 41, 43], rough: 0.7, metal: 0.3, tolerance: 2 },
  lampa_biala: { color: [240, 242, 244], rough: 0.3, metal: 0.1 },
  lampa_czerwona: { color: [170, 22, 20], rough: 0.3, metal: 0.1 },
  lampa_pomaranczowa: { color: [222, 120, 24], rough: 0.3, metal: 0.1 },
  lusterko: { color: [190, 197, 204], rough: 0.35, metal: 0.45, texture: false },
  kierownica: { color: [30, 30, 32], rough: 0.7, metal: 0.05, half: true },
  wnetrze: { color: [38, 39, 42], rough: 0.8, metal: 0.05, tolerance: 2, half: true },
  inne: { color: [52, 54, 57], rough: 0.6, metal: 0.15 },
};

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'auto';

/** Groups meshes that end up with the same material, and works out how each group looks */
async function buildParts(meshes, textures, side) {
  const groups = new Map();
  let paintColor = null;
  for (const m of meshes) {
    const look = LOOKS[m.category];
    const { maps, blend, alphaTested, props } = m.material;
    const file = maps.get('txDiffuse');
    const cutOut = alphaTested || blend === 2;
    const wanted = look.half ? side / 2 : side;
    const picture = file && look.texture !== false ? await textures.get(file, wanted, cutOut) : null;
    if (m.category === 'lakier' && !paintColor && file) {
      const base = await textures.get(file, 128, false);
      const detail = props.get('useDetail')?.value > 0 && maps.get('txDetail') ? await textures.get(maps.get('txDetail'), 128, false) : null;
      if (base) paintColor = base.mean.map((v, k) => Math.round(detail ? (v * detail.mean[k]) / 255 : v));
    }
    const textured = picture && !picture.flat;
    // Plain colours that nearly match become one material: fewer draw calls
    const color = textured ? [255, 255, 255] : picture ? picture.mean.map((v) => Math.min(255, Math.round(v / 12) * 12)) : look.color;
    const key = `${m.category}|${textured ? picture.key : color}`;
    if (!groups.has(key)) groups.set(key, { category: m.category, look, color, picture: textured ? picture : null, side: wanted, meshes: [] });
    groups.get(key).meshes.push(m);
  }
  const counts = {};
  const colors = new Set();
  const parts = [...groups.values()].map((g) => {
    const n = (counts[g.category] = (counts[g.category] ?? 0) + 1);
    // The game merges materials that look the same and keeps one name, so every one needs its own colour
    const color = [...g.color];
    for (let i = 0; colors.has(String(color)); i++) color[2 - (i % 3)] += color[2 - (i % 3)] > 127 ? -1 : 1;
    colors.add(String(color));
    const name = CATEGORIES[g.category] + (n > 1 ? `_${n}` : '');
    return {
      ...mergeAndWeld(g.meshes.map((m) => m.geometry), Boolean(g.picture)),
      name, color, category: g.category, picture: g.picture, side: g.side, sources: [...new Set(g.meshes.map((m) => m.material.name))],
      alpha: g.look.alpha ?? 1, rough: g.look.rough, metal: g.look.metal, tolerance: g.look.tolerance ?? 1,
    };
  }).filter((p) => p.idx.length);
  return { parts, paintColor };
}

/** Shrinks textures until the file fits the target size */
async function pack(parts, targetBytes) {
  const encoded = await encodeParts(parts);
  let glb;
  let side;
  for (let divide = 1; divide <= 8; divide *= 2) {
    side = 0;
    for (const p of encoded) {
      if (!p.picture) continue;
      const limit = Math.max(64, Math.round(p.side / divide));
      side = Math.max(side, limit);
      p.image = { key: `${p.picture.key}|${limit}`, data: await p.picture.jpeg(limit) };
    }
    glb = writeGlb(encoded);
    if (glb.length <= targetBytes || !side) break;
  }
  return { glb, side };
}

/** Options: triangles, texture (longest side), targetMb, id, overrides (parsed JSON), yaw, scale, mirror */
export async function convert(modDir, outDir, options = {}) {
  const { triangles = 120_000, texture = 1024, targetMb = 5 } = options;
  const mod = openMod(modDir);
  const out = path.resolve(outDir);
  const inside = path.relative(fs.realpathSync(mod.dir), fs.existsSync(out) ? fs.realpathSync(out) : out);
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) throw new Error('Katalog wyjściowy nie może leżeć w folderze moda.');

  let kn5;
  try {
    kn5 = readKn5(fs.readFileSync(mod.model.file));
  } catch (e) {
    if (!(e instanceof Kn5Error)) throw e;
    throw new Error(`Nie da się odczytać modelu ${mod.model.name}: ${e.message}.\nPlik jest uszkodzony lub zabezpieczony przez autora. Narzędzie nie obchodzi zabezpieczeń.`);
  }
  const warnings = [];
  if (kn5.version < 5 || kn5.version > 6) warnings.push(`Nietypowa wersja kn5 (${kn5.version}): sprawdź wynik dokładniej.`);
  if (kn5.trailingBytes) warnings.push(`Za modelem jest w pliku ${kn5.trailingBytes} nieznanych bajtów. Możliwe zabezpieczenie: jeśli model wygląda źle, nie da się go użyć.`);

  placeNodes(kn5.root);
  const overrides = readOverrides(options.overrides);
  const orient = orientation(kn5.root, options);
  warnings.push(...orient.notes);
  const blurred = new Set([...mod.ini('blurred_objects.ini').values()].filter((s) => parseFloat(s.get('MIN_SPEED')) > 0).map((s) => s.get('NAME')?.toUpperCase()));
  const { meshes, skipped } = collectMeshes(kn5.root, blurred);
  for (const m of [...meshes, ...skipped]) m.material = kn5.materials[m.node.material];
  for (const m of meshes) m.geometry = bake(m, orient.matrix);

  const sorted = classifyAll(meshes, {
    lamps: lampNodes(mod.ini('lights.ini')),
    overrides,
    wheelOf: (m) => m.path.findIndex((n) => /^WHEEL_/i.test(n.name)),
  });
  const { kept } = sorted;
  if (!kept.length) throw new Error('W modelu nie ma żadnej widocznej siatki.');
  for (const name of overrides.unused()) warnings.push(`Plik poprawek: nic nie pasuje do "${name}".`);

  // The same normalisation the game does on load: middle at zero, lowest point on the ground
  const raw = boundsOf(kept.map((m) => m.geometry));
  const middle = raw.getCenter(new THREE.Vector3());
  const shift = [-middle.x, -raw.min.y, -middle.z];
  for (const m of kept) {
    translate(m.geometry, shift);
    m.geometry.center = m.geometry.center.map((v, k) => v + shift[k]);
  }
  const size = raw.getSize(new THREE.Vector3());
  if (size.z < 2 || size.z > 8) warnings.push(`Auto ma ${r3(size.z)} m długości: popraw skalę opcją --skala.`);

  const byCategory = (c) => kept.filter((m) => m.category === c);
  const wheels = measureWheels(byCategory('opona'), byCategory('felga'));
  if (!wheels || wheels.wheels.some((w) => !w.ok)) warnings.push('Gra nie znajdzie czterech kół (nie będą się kręcić). Wskaż materiał opon w pliku poprawek.');
  else if (Math.max(...wheels.wheels.map((w) => w.dol)) > 0.03) warnings.push('Coś wystaje poniżej opon, więc auto będzie wisieć nad ziemią. Pomiń tę część w pliku poprawek.');
  if (sorted.paintShare < 0.15) warnings.push('Lakier zajmuje mało powierzchni nadwozia: pewnie wybrany jest zły materiał.');

  const textures = new Textures(kn5.textures);
  const { parts, paintColor } = await buildParts(kept, textures, texture);
  const thinned = await simplifyAll(parts, triangles);
  if (thinned.after > triangles) warnings.push(`Nie udało się zejść do ${triangles} trójkątów bez psucia kształtu (jest ${thinned.after}).`);
  const { glb, side } = await pack(parts.filter((p) => p.idx.length), targetMb * MB);
  if (glb.length > targetMb * MB) warnings.push(`Plik jest większy niż ${targetMb} MB. Zmniejsz --trojkaty.`);

  const drive = readDrive(mod);
  const game = toGame(drive, mod.ui, { wheelbase: wheels?.wheelbase, tyre: wheels?.tyre });
  const steering = measureSteering(byCategory('kierownica'));
  if (steering && steering[0] < -0.05) warnings.push('Kierownica jest po prawej stronie. Gra sadza kierowcę po lewej.');
  const lamps = measureLamps(byCategory);
  const exhaust = measureExhaust(kept);
  // With the mirrors in the model the game keeps proportions only up to 1.24 of the catalogue width
  const width = Math.max(bodyWidth(kept, size.y), size.x / 1.23);
  const id = options.id ?? slug(mod.folder);
  const eye = drive.raw.oczyKierowcy && new THREE.Vector3(...drive.raw.oczyKierowcy).applyMatrix4(orient.matrix).toArray().map((v, k) => r3(v + shift[k]));
  const hip = steering ? [steering[0], r3(steering[1] - 0.36), r3(steering[2] - 0.55)] : eye ? [eye[0], r3(eye[1] - 0.64), r3(eye[2] + 0.09)] : null;

  const { ENGINE_SPECS, CAR_DRIFT_SPECS, STOCK_POWER_HP, STOCK_TIRES, CAR_TURN_RADIUS } = game;
  const data = {
    id,
    zrodlo: { folder: mod.folder, model: mod.model.name, wersjaKn5: kn5.version, daneJazdy: mod.hasData ? 'data/' : mod.hasAcd ? 'data.acd (spakowane, nieczytane)' : 'brak' },
    model: {
      wymiaryM: { szerokoscZLusterkami: r3(size.x), szerokosc: r3(width), wysokosc: r3(size.y), dlugosc: r3(size.z) },
      rozstawOsiM: wheels?.wheelbase ?? null,
      kola: wheels?.wheels.map(({ ok, dol, ...w }) => w) ?? null, // right rear, left rear, right front, left front
      kierownica: steering,
      oczyKierowcy: eye ?? null,
      materialy: Object.fromEntries(parts.map((p) => [p.name, p.sources])),
    },
    zModa: drive.raw,
    skadDane: drive.source,
    propozycja: {
      CATALOG: {
        width: r3(width), length: r3(size.z), height: r3(size.y),
        defaultColor: `#${(paintColor ?? LOOKS.lakier.color).map((v) => v.toString(16).padStart(2, '0')).join('')}`,
      },
      GLB_CAR_CONFIGS: { url: `/models/${id}.glb`, yawOffset: 0, paintKeywords: ['carpaint'], keepMirrorWidth: true },
      CAR_DRIFT_SPECS,
      ENGINE_SPECS,
      STOCK_POWER_HP,
      STOCK_TIRES,
      CAR_TURN_RADIUS,
      CAR_LIGHTS: { ...lamps, material: '/^(lamp_(white|red)|glass_(headlight|taillight))(_\\d+)?$/' },
      CARS_carSeats: hip && { driver: { hip, scale: 0.8, recline: 0.12, ...(steering ? { wheel: steering } : {}) } },
      EXHAUST_TIPS: exhaust.length ? exhaust : null,
    },
  };

  const report = writeReport({
    mod, kn5, data, drive, sorted, skipped: [...skipped, ...sorted.skipped], kept, parts, textures, warnings, thinned, glbSize: glb.length, side, engineGuessed: game.engineGuessed,
  });
  fs.mkdirSync(out, { recursive: true });
  const files = { glb: path.join(out, `${id}.glb`), json: path.join(out, `${id}.json`), report: path.join(out, `${id}-raport.txt`) };
  fs.writeFileSync(files.glb, glb);
  fs.writeFileSync(files.json, `${JSON.stringify(data, null, 2)}\n`);
  fs.writeFileSync(files.report, report);
  return { files, data, report, warnings };
}

const USAGE = `Użycie: node scripts/assetto/convert.mjs <folder moda> <katalog wyjściowy> [opcje]

  --id nazwa          nazwa plików i auta (małe litery, cyfry, _)
  --trojkaty 120000   limit trójkątów
  --tekstura 1024     najdłuższy bok tekstury w pikselach
  --cel-mb 5          docelowy rozmiar GLB; tekstury zmniejszą się same
  --poprawki plik     JSON z poprawkami rozpoznanych części
  --obrot 180         obrót auta w stopniach, gdy przód jest z tyłu
  --skala 1           mnożnik rozmiaru
  --lustro            zamiana lewej strony z prawą`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      id: { type: 'string' }, trojkaty: { type: 'string' }, tekstura: { type: 'string' }, 'cel-mb': { type: 'string' },
      poprawki: { type: 'string' }, obrot: { type: 'string' }, skala: { type: 'string' }, lustro: { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
  if (values.help || positionals.length !== 2) {
    console.log(USAGE);
    process.exitCode = values.help ? 0 : 1;
    return;
  }
  const number = (key, lo, hi) => {
    if (values[key] === undefined) return undefined;
    const n = Number(values[key]);
    if (!(n >= lo && n <= hi)) throw new Error(`--${key}: podaj liczbę od ${lo} do ${hi}.`);
    return n;
  };
  if (values.id !== undefined && !/^[a-z][a-z0-9_]{0,39}$/.test(values.id)) throw new Error('--id: małe litery, cyfry i _, na początku litera.');
  const { files, report } = await convert(positionals[0], positionals[1], {
    id: values.id,
    triangles: number('trojkaty', 1000, 1_000_000),
    texture: number('tekstura', 64, 4096),
    targetMb: number('cel-mb', 0.2, 100),
    yaw: number('obrot', -360, 360),
    scale: number('skala', 0.0001, 10000),
    mirror: values.lustro,
    overrides: values.poprawki ? JSON.parse(fs.readFileSync(values.poprawki, 'utf8')) : undefined,
  });
  console.log(report);
  console.log(`Zapisano:\n  ${files.glb}\n  ${files.json}\n  ${files.report}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  main().catch((e) => {
    console.error(`Błąd: ${e.message}`);
    process.exitCode = 1;
  });
}
