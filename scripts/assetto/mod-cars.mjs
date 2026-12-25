/**
 * Drivable cars out of single Assetto Corsa mods: public/models/mods/<kind>.glb and src/data/modCars.ts, from which
 * the game's per-car tables take their values together with the 2real pack (src/data/packCar.ts).
 *
 *   node scripts/assetto/mod-cars.mjs <folder with the unpacked mods> [kind ...]
 *
 * With kinds given it converts only those. Most of these mods keep their driving data packed, so the figures below are
 * the makers', rounded. TABLE_ONLY=1 only writes the table again from what is in out/. Kinds are stored in saves and rooms: never rename one.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { convert } from './convert.mjs';

/** `fix` = corrections for the converter (README.md), `lights` replaces what it measured, `drawn` = the lamps are only painted on the body, `mirror` = box around the left door mirror, `dials` = [x, y, z, lean, radius] of the instruments */
const CARS = {
  nissan_laurel_c33: {
    folder: 'wdts_nissan_laurel_c33', name: 'Nissan Laurel C33 Drift', short: 'Laurel C33', hp: 360, kg: 1340, drive: 'RWD', kmh: 250, gears: 5, engine: 'i6t', rpm: 7500, tyre: [235, 40, 17], color: '#e9e9e6',
    fix: { materials: { body: 'lakier', rol_cage: 'wnetrze' } },
    lights: { reverse: undefined },
  },
  subaru_impreza_gg: {
    folder: 'subaru_impreza_wrx_2002', name: 'Subaru Impreza WRX kombi (GG)', short: 'Impreza GG', hp: 227, kg: 1403, drive: 'AWD', kmh: 230, gears: 5, engine: 'b4t', rpm: 7000, tyre: [205, 55, 16], color: '#1f3f8f',
    fix: { materials: { Material: 'lakier', Material_Udder: 'lakier' } },
    lights: { head: [[0.465, 0.775, 0.5, 0.778, 1.741, 2.058]] },
  },
  honda_prelude_88: {
    folder: 'honda_prelude_88', name: 'Honda Prelude 2.0Si 4WS 1988', short: 'Prelude', hp: 135, kg: 1209, drive: 'FWD', kmh: 200, gears: 5, engine: 'i4', rpm: 6800, tyre: [195, 60, 14], color: '#a3161c',
    fix: { materials: { 'Material #1486': 'lakier' }, nodes: { 'HeadlightDoorL*': 'inne', 'ext_headlightwell*': 'inne' } },
    lights: { stop: undefined },
  },
  toyota_sera: {
    folder: 'a3dr_toyota_sera', name: 'Toyota Sera', short: 'Sera', hp: 105, kg: 930, drive: 'FWD', kmh: 180, gears: 5, engine: 'i4', rpm: 7200, tyre: [185, 60, 14], color: '#1f7f86',
    fix: { materials: { 'INT_*Light': 'wnetrze', INT_Door_Lights: 'wnetrze' } },
    lights: { head: [[0.347, 0.836, 0.5, 0.704, 1.5, 1.851]] },
  },
  peugeot_106_rallye: {
    folder: 'dj_peugeot_106_rallye_s2_1996', name: 'Peugeot 106 Rallye S2', short: '106 Rallye', hp: 104, kg: 868, drive: 'FWD', kmh: 195, gears: 5, engine: 'i4', rpm: 7000, tyre: [175, 60, 14], color: '#e9e9e6',
    // The bonnet is filed under the damaged parts
    fix: { materials: { BODY: 'lakier', CRYSTALS: 'szyba' }, nodes: { ext_body_001: 'lakier', EXT_OBJ_001: 'inne' } },
    lights: { head: [[0.36, 0.796, 0.492, 0.679, 1.3, 1.8]] },
  },
  bmw_e46_sedan: {
    folder: 'oneweek_bmw_e46_sedan', name: 'BMW 325i Sedan (E46)', short: 'E46 sedan', hp: 192, kg: 1463, drive: 'RWD', kmh: 240, gears: 5, engine: 'i6', rpm: 6500, tyre: [205, 50, 17], color: '#8d949c',
    drawn: true, fix: { materials: { Material: 'lakier' } }, lights: { tail: [[0.5, 0.87, 0.7, 0.92, -2.3, -1.88]] },
  },
  corvette_c6: {
    folder: 'corvette_c6_coupe', name: 'Chevrolet Corvette C6', short: 'Corvette C6', hp: 437, kg: 1451, drive: 'RWD', kmh: 306, gears: 6, engine: 'v8', rpm: 6600, tyre: [245, 40, 18], color: '#e0b81c',
    fix: {
      materials: { c6body: 'lakier', c6detail: 'inne', c6tlights0a: 'lampa_czerwona' },
      nodes: { 'c6-window-*': 'szyba', 'c6-headlight-*': 'lampa_biala', 'c6-mufflers-a': 'inne', 'c6-engine': 'inne', 'c6-susp-*': 'zawieszenie' },
    },
  },
  ferrari_512tr: {
    folder: 'a3dr_ferrari_512tr', name: 'Ferrari 512 TR', short: '512 TR', hp: 428, kg: 1517, drive: 'RWD', kmh: 314, gears: 5, engine: 'v12', rpm: 7200, tyre: [235, 40, 18], color: '#b3120f', frontWeight: 0.41,
    fix: { materials: { int_leather_light: 'wnetrze' } },
    lights: { tail: [[0.14, 0.9, 0.53, 0.625, -2.13, -1.95]] },
  },
  lamborghini_diablo_vt: {
    folder: 'a3dr_lambo_diablo_vt', name: 'Lamborghini Diablo VT', short: 'Diablo VT', hp: 492, kg: 1625, drive: 'AWD', kmh: 325, gears: 5, engine: 'v12', rpm: 7500, tyre: [235, 40, 17], color: '#5a2652', frontWeight: 0.41,
    fix: {
      materials: { EXT_TailsGlass_RED: 'klosz_tyl', EXT_TailsGlass_ORANGE: 'lampa_pomaranczowa', EXT_TailsRed: 'lampa_czerwona', EXT_Hedlights_GLOW: 'pomin' },
      nodes: { LIGHT_BRK_glow: 'pomin', LIGHT_AUX_glow: 'pomin' },
    },
    lights: { tail: [[0.176, 0.72, 0.68, 0.87, -2.2, -2]], stop: [[-0.23, 0.23, 1.02, 1.08, -0.65, -0.5]] },
    // Smaller than measured: the hood over the instruments hides the top
    dials: { speed: [0.4, 0.721, 0.9, 0, 0.036], rpm: [0.3, 0.721, 0.9, 0, 0.036] },
  },
  porsche_911_singer: {
    folder: 'bo_singer', name: 'Porsche 911 4.0 Singer', short: '911 Singer', hp: 390, kg: 1254, drive: 'RWD', kmh: 290, gears: 6, engine: 'b6', rpm: 8000, tyre: [225, 45, 17], color: '#d9742b', frontWeight: 0.39,
    fix: { materials: { metal_ext_ao: 'inne' }, nodes: { mirror_left: 'lusterko', mirror_right: 'lusterko', mirror_center: 'lusterko' } },
    lights: { tail: [[0.1, 0.76, 0.38, 0.56, -2.1, -1.7]] },
    // No wider than the wings, so the converter does not see it
    mirror: [0.67, 0.79, 0.823, 0.95, 0.2, 0.38],
  },
  mazda_mx5_rf: {
    folder: 'ks_mazda_mx5_rf', name: 'Mazda MX-5 RF (ND)', short: 'MX-5 RF', hp: 184, kg: 1090, drive: 'RWD', kmh: 220, gears: 6, engine: 'i4', rpm: 7500, tyre: [205, 45, 17], color: '#8f1a24',
    lights: { head: [[0.395, 0.76, 0.52, 0.654, 1.3, 1.81]], tail: [[0.36, 0.7, 0.65, 0.81, -1.84, -1.3]] },
  },
  mazda_rx8_r3: {
    folder: 'paris_mazda_rx8_r3', name: 'Mazda RX-8 R3', short: 'RX-8 R3', hp: 231, kg: 1350, drive: 'RWD', kmh: 235, gears: 6, engine: 'r2', rpm: 9000, tyre: [225, 40, 19], color: '#1f4fa3',
    // The bonnet has a material of its own
    fix: { materials: { body: 'lakier', body_2: 'lakier' } },
  },
  mazda3_bp: {
    folder: 'blz_mazda3_bp', name: 'Mazda 3 2.5 Turbo AWD (BP)', short: 'Mazda 3 BP', hp: 250, kg: 1534, drive: 'AWD', kmh: 230, gears: 6, engine: 'i4t', rpm: 6300, tyre: [215, 45, 18], color: '#6f7378',
    lights: { head: [[0.49, 0.871, 0.605, 0.78, 1.4, 2.07]], tail: [[0.3, 0.765, 0.85, 1.01, -2.12, -1.6]] },
  },
  mazdaspeed3_bl: {
    folder: 'blz_mazdaspeed3_bl', name: 'Mazda 3 MPS 2010 (BL)', short: 'Mazda 3 MPS', hp: 260, kg: 1385, drive: 'FWD', kmh: 250, gears: 6, engine: 'i4t', rpm: 6700, tyre: [225, 40, 18], color: '#b3161c',
    lights: { head: [[0.434, 0.83, 0.59, 0.81, 1.2, 2.07]], tail: [[0.35, 0.82, 0.75, 0.975, -2.18, -1.62]], reverse: undefined },
  },
  mazda_rx7_fc_infini: {
    folder: 'rx7_fc3s_infini-III_tuned', name: 'Mazda RX-7 FC Infini III', short: 'RX-7 FC Infini', hp: 340, kg: 1200, drive: 'RWD', kmh: 250, gears: 5, engine: 'r2t', rpm: 8000, tyre: [235, 45, 17], color: '#e9e9e6',
    lights: { tail: [[0.299, 0.77, 0.55, 0.74, -2.1, -1.7]], reverse: [[0.3, 0.37, 0.6, 0.73, -2.06, -1.94]] },
    // Every bolt of the rims is modelled: without them there are triangles left for the body and the cabin
    fix: { materials: { work_bolts: 'pomin', work_bolts_color: 'pomin', wipers: 'pomin', undercarriage: 'zawieszenie' } },
  },
};
const r3 = (v) => Math.round(v * 1000) / 1000;

function findMod(root, folder) {
  const hit = fs.readdirSync(root, { recursive: true, withFileTypes: true }).find((e) => e.isDirectory() && e.name === folder);
  if (!hit) throw new Error(`Nie ma folderu ${folder} w ${root}`);
  return path.join(hit.parentPath, hit.name);
}

function row({ model, propozycja: p }, car) {
  const { name, short, hp, gears, engine, rpm, tyre: [widthMm, profile, rimIn], color, frontWeight, lights } = car;
  const { width, length, height } = p.CATALOG;
  const { head, headParts, tail, stop, reverse } = p.CAR_LIGHTS;
  if (!model.kierownica) throw new Error('Nie znaleziono kierownicy: wskaż ją w "fix"');
  return {
    name, short, width, length, height, color, hp, gears, engine, rpm,
    tyre: { widthMm, profile, rimIn }, turnRadius: p.CAR_TURN_RADIUS,
    drift: { ...p.CAR_DRIFT_SPECS, ...(frontWeight ? { frontWeight } : {}) },
    lights: { head, headParts, tail: tail ?? [], stop, reverse, ...lights },
    cockpit: [0, 0, 0], mirror: car.mirror ?? model.lusterko, wheel: [...model.kierownica, r3(model.pochylenieKierownicy)], livery: false, dials: { ...model.zegary, ...car.dials },
    lampsOnBody: car.drawn, popup: p.GLB_CAR_CONFIGS.popup, exhaust: p.EXHAUST_TIPS ?? undefined, ...(car.exhaust ? { exhaust: car.exhaust } : {}),
  };
}

async function main() {
  const [root, ...only] = process.argv.slice(2);
  if (!root) throw new Error('Użycie: node scripts/assetto/mod-cars.mjs <folder z rozpakowanymi modami> [auto ...]');
  const repo = path.join(import.meta.dirname, '../..');
  const out = path.join(import.meta.dirname, 'out');
  if (process.env.MOD_CAR) {
    const id = process.env.MOD_CAR;
    const car = CARS[id];
    const dane = { masaKg: car.kg, mocKM: car.hp, predkoscMaxKmh: car.kmh, obrotyLimit: car.rpm, naped: car.drive };
    const { data, warnings } = await convert(findMod(root, car.folder), out, { id, targetMb: 1.5, sharpCabin: true, drawn: car.drawn, overrides: { ...car.fix, dane } });
    fs.writeFileSync(path.join(out, `${id}-row.json`), JSON.stringify(row(data, car)));
    console.log(`${id}: ${Math.round(fs.statSync(path.join(out, `${id}.glb`)).size / 1024)} KB${warnings.map((w) => `\n   ! ${w}`).join('')}`);
    return;
  }
  const kinds = only.length ? only : Object.keys(CARS);
  const queue = process.env.TABLE_ONLY ? [] : [...kinds];
  const failed = [];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let kind = queue.shift(); kind; kind = queue.shift()) {
      const code = await new Promise((done) => spawn(process.execPath, [import.meta.filename, root], { env: { ...process.env, MOD_CAR: kind }, stdio: 'inherit', timeout: 300_000 }).on('exit', done));
      if (code !== 0) failed.push(kind);
    }
  }));
  if (failed.length) throw new Error(`Nie udało się: ${failed.join(', ')}`);
  const models = path.join(repo, 'public/models/mods');
  fs.mkdirSync(models, { recursive: true });
  for (const kind of kinds) fs.copyFileSync(path.join(out, `${kind}.glb`), path.join(models, `${kind}.glb`));
  // Cars not converted now keep the line they have
  const table = path.join(repo, 'src/data/modCars.ts');
  const before = new Map(fs.readFileSync(table, 'utf8').split('\n').flatMap((l) => { const m = /^ {2}(\w+): \{.*\},$/.exec(l); return m ? [[m[1], l]] : []; }));
  const rows = Object.keys(CARS).map((k) => (kinds.includes(k) || !before.has(k) ? `  ${k}: ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(out, `${k}-row.json`), 'utf8')))},` : before.get(k)));
  fs.writeFileSync(table, `/** Written by scripts/assetto/mod-cars.mjs together with public/models/mods: do not edit */
import type { PackCar } from './packCar';

const CARS = {
${rows.join('\n')}
} as const;

export type ModCarKind = keyof typeof CARS;
export const MOD_CARS: Readonly<Record<ModCarKind, PackCar>> = CARS as never;
export const MOD_CAR_KINDS = Object.keys(CARS) as ModCarKind[];
`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
