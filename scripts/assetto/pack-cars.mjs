/**
 * Drivable cars out of the TrafficTool pack: public/models/pack/<kind>.glb and src/data/packCars.ts, from which
 * all the game's per-car tables take their values.
 *
 *   node scripts/assetto/pack-cars.mjs <TrafficTool/data folder> [kind ...]
 *
 * With kinds given it converts only those and leaves packCars.ts alone. The pack has no driving data: the figures
 * below are the makers', rounded. Kinds are stored in saves and rooms: never rename one.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { convert } from './convert.mjs';

const LIVERY = { '*nopaint*': 'inne' };
/** [folder, name, short, real length, KM, kg, drive, km/h, gears, engine, rev limit, tyre, colour, options] */
const CARS = {
  vw_golf_8: ['vw_golf_2024', 'VW Golf 8 1.5 TSI', 'Golf 8', 4.28, 150, 1380, 'FWD', 224, 6, 'i4t', 6500, [225, 45, 17], '#d9dce0'],
  smart_fortwo: ['smart_fortwo', 'Smart Fortwo 0.9T', 'Smart', 2.7, 90, 920, 'RWD', 155, 5, 'i3t', 6300, [185, 55, 15], '#7d1f22', { forward: 0.22 }],
  toyota_corolla: ['toyota_corolla', 'Toyota Corolla Sedan 1.8', 'Corolla', 4.63, 140, 1370, 'FWD', 200, 6, 'i4', 6700, [205, 55, 16], '#24406e'],
  audi_a6_c8: ['audi_a6_2021', 'Audi A6 C8 55 TFSI', 'A6 C8', 4.94, 340, 1760, 'AWD', 250, 7, 'v6t', 6700, [245, 45, 19], '#8d949c'],
  audi_s4_avant: ['audi_s4', 'Audi S4 Avant', 'S4 Avant', 4.72, 333, 1700, 'AWD', 250, 8, 'v6t', 7000, [245, 40, 18], '#3f5a4a'],
  audi_a4_2019: ['audi_a4_2019_np', 'Audi A4 B9 2.0 TFSI', 'A4 B9', 4.73, 190, 1430, 'FWD', 238, 7, 'i4t', 6500, [225, 50, 17], '#4b525b'],
  audi_q5: ['audi_q5_suv', 'Audi Q5 45 TFSI', 'Q5', 4.68, 245, 1770, 'AWD', 237, 7, 'i4t', 6500, [235, 60, 18], '#e9e9e6'],
  audi_r8: ['audi_r8', 'Audi R8 V10', 'R8 V10', 4.43, 570, 1590, 'AWD', 324, 7, 'v10', 8700, [245, 30, 20], '#d9a514', { frontWeight: 0.42 }],
  mercedes_e63: ['mercedes_e63', 'Mercedes E63 AMG (W212)', 'E63 AMG', 4.89, 525, 1770, 'RWD', 250, 7, 'v8t', 6500, [255, 40, 18], '#d9dce0'],
  mercedes_s_w223: ['mercedes_w223', 'Mercedes S500 (W223)', 'S500', 5.18, 435, 1990, 'AWD', 250, 9, 'i6t', 6300, [255, 45, 19], '#363b43', { solid: true }],
  mercedes_g63: ['mercedes_g63', 'Mercedes G63 AMG', 'G63', 4.87, 585, 2485, 'AWD', 220, 9, 'v8t', 6500, [275, 50, 20], '#363b43', { solid: true }],
  porsche_panamera: ['porsche_panamera', 'Porsche Panamera 4S', 'Panamera', 5.05, 440, 1870, 'AWD', 289, 8, 'v6t', 6800, [275, 40, 20], '#24406e', { forward: 0.1 }],
  porsche_911_targa: ['porsche_targa', 'Porsche 911 Targa 4S', '911 Targa', 4.52, 450, 1675, 'AWD', 304, 8, 'b6t', 7500, [245, 35, 20], '#8d949c', { frontWeight: 0.4 }],
  tesla_model_y: ['tesla_model_y_2021', 'Tesla Model Y Long Range', 'Model Y', 4.75, 514, 1980, 'AWD', 217, 6, 'ev', 9000, [255, 45, 19], '#7d1f22'],
  tesla_model_s: ['tesla_model_s_2018', 'Tesla Model S 100D', 'Model S', 4.98, 525, 2100, 'AWD', 250, 6, 'ev', 9000, [245, 45, 19], '#7d1f22', { solid: true }],
  toyota_land_cruiser_200: ['toyota_cruiser_j200', 'Toyota Land Cruiser 200 4.5 D-4D', 'LC 200', 4.95, 272, 2650, 'AWD', 210, 6, 'v8d', 4500, [285, 60, 18], '#d9dce0'],
  toyota_supra: ['toyota_supra', 'Toyota GR Supra 3.0', 'GR Supra', 4.38, 340, 1495, 'RWD', 250, 8, 'i6t', 7000, [255, 35, 19], '#e0b81c'],
  toyota_avalon: ['toyota_avalon', 'Toyota Avalon 3.5 V6', 'Avalon', 4.98, 301, 1620, 'FWD', 210, 8, 'v6', 6600, [235, 45, 18], '#24406e'],
  hyundai_elantra: ['hyundai_elantra_np', 'Hyundai Elantra 1.6', 'Elantra', 4.55, 132, 1240, 'FWD', 200, 6, 'i4', 6700, [205, 55, 16], '#9b8f7a'],
  fiat_toro: ['fiat_toro', 'Fiat Toro 2.0 Multijet', 'Toro', 4.92, 170, 1870, 'AWD', 190, 9, 'i4d', 4700, [225, 60, 18], '#7d1f22'],
  fiat_ducato: ['fiat_ducato', 'Fiat Ducato 2.3 Multijet', 'Ducato', 5.41, 140, 1980, 'FWD', 155, 6, 'i4d', 4500, [225, 70, 15], '#e9e9e6', { forward: 0.42, up: 0.46 }],
  audi_rs6_policja: ['audi_police', 'Audi RS6 Avant (Polizei)', 'RS6 Polizei', 4.99, 600, 2075, 'AWD', 280, 8, 'v8t', 6800, [285, 35, 20], '#d9dce0', { materials: LIVERY }],
  mercedes_sprinter_policja: ['mercedes_police', 'Mercedes Sprinter (policja)', 'Sprinter policja', 5.93, 190, 2600, 'RWD', 160, 7, 'v6d', 4600, [235, 65, 16], '#d9dce0', { materials: LIVERY, tailLamps: [[0.855, 1, 0.76, 1.29, -3, -2.75]] }],
  dodge_charger_policja: ['dodge_charger_us_police_np', 'Dodge Charger Pursuit (police)', 'Charger police', 5.08, 370, 1960, 'RWD', 240, 5, 'v8', 6200, [245, 55, 18], '#363b43', { materials: LIVERY }],
};
/** The compact E46, whose cockpit the cars without a cabin of their own borrow: front axle and roof (m) */
const E46 = { axle: 1.36, roof: 1.41, half: 0.87 };
const DRAWN = 'drawn';
const r3 = (v) => Math.round(v * 1000) / 1000;

async function one(root, out, kind) {
  const [folder, , , length, hp, kg, drive, kmh, , , rpm, , , { solid, materials, tailLamps } = {}] = CARS[kind];
  const dir = path.join(root, '2real_cars_new', `traffic_${folder}`);
  const options = {
    id: kind, targetMb: 0.9, tailLamps, traffic: solid || materials ? 'plain' : DRAWN,
    overrides: { materials: { ...materials, '*damage*': 'pomin' }, dane: { masaKg: kg, mocKM: hp, predkoscMaxKmh: kmh, obrotyLimit: rpm, naped: drive } },
  };
  // Twice: the first run tells how long the model is, the second brings it to the real length
  const first = await convert(dir, out, options);
  const { data, warnings } = await convert(dir, out, { ...options, scale: length / first.data.model.wymiaryM.dlugosc });
  return { data, warnings: warnings.filter((w) => !/nic nie pasuje/.test(w)) };
}

function row(kind, { model, propozycja: p }) {
  const [, name, short, , hp, , , , gears, engine, rpm, [widthMm, profile, rimIn], color, { forward = 0, up, frontWeight, materials } = {}] = CARS[kind];
  const { width, length, height } = p.CATALOG;
  const axle = model.kola[3].srodek[2];
  const shift = [r3(Math.max(-0.02, Math.min(0.12, width / 2 - E46.half))), up ?? r3(height - E46.roof), r3(axle - E46.axle + forward)];
  const { head, tail, stop, reverse } = p.CAR_LIGHTS;
  return {
    name, short, width, length, height, color, hp, gears, engine, rpm,
    tyre: { widthMm, profile, rimIn }, turnRadius: p.CAR_TURN_RADIUS,
    drift: { ...p.CAR_DRIFT_SPECS, ...(frontWeight ? { frontWeight } : {}) },
    lights: { head, tail: tail ?? [], stop, reverse }, cockpit: shift, mirror: model.lusterko, wheel: model.kierownica && [...model.kierownica, model.pochylenieKierownicy], livery: Boolean(materials),
  };
}

async function main() {
  const [root, ...only] = process.argv.slice(2);
  if (!root) throw new Error('Użycie: node scripts/assetto/pack-cars.mjs <folder TrafficTool/data z rozpakowanej paczki> [auto ...]');
  const repo = path.join(import.meta.dirname, '../..');
  const out = path.join(import.meta.dirname, 'out');
  if (process.env.PACK_CAR) {
    const { data, warnings } = await one(root, out, process.env.PACK_CAR);
    fs.writeFileSync(path.join(out, `${data.id}-row.json`), JSON.stringify(row(data.id, data)));
    const m = data.model;
    console.log(`${data.id}: ${[m.wymiaryM.szerokosc, m.wymiaryM.dlugosc, m.wymiaryM.wysokosc].join(' x ')} m, ${Math.round(fs.statSync(path.join(out, `${data.id}.glb`)).size / 1024)} KB, ${Object.keys(m.materialy).join(' ')}${warnings.map((w) => `\n   ! ${w}`).join('')}`);
    return;
  }
  const kinds = only.length ? only : Object.keys(CARS);
  const queue = [...kinds];
  const failed = [];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2))) }, async () => {
    for (let kind = queue.shift(); kind; kind = queue.shift()) {
      const code = await new Promise((done) => spawn(process.execPath, [import.meta.filename, root], { env: { ...process.env, PACK_CAR: kind }, stdio: 'inherit' }).on('exit', done));
      if (code) failed.push(kind);
    }
  }));
  if (failed.length) throw new Error(`Nie udało się: ${failed.join(', ')}`);
  const models = path.join(repo, 'public/models/pack');
  fs.mkdirSync(models, { recursive: true });
  for (const kind of kinds) fs.copyFileSync(path.join(out, `${kind}.glb`), path.join(models, `${kind}.glb`));
  const all = Object.keys(CARS);
  if (!all.every((k) => fs.existsSync(path.join(out, `${k}-row.json`)))) throw new Error('Brak danych pozostałych aut: uruchom raz bez listy aut');
  const rows = all.map((k) => `  ${k}: ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(out, `${k}-row.json`), 'utf8')))},`);
  fs.writeFileSync(path.join(repo, 'src/data/packCars.ts'), `/** Written by scripts/assetto/pack-cars.mjs together with public/models/pack: do not edit */
import type { PackCar } from './packCar';

const CARS = {
${rows.join('\n')}
} as const;

export type PackCarKind = keyof typeof CARS;
export const PACK_CARS: Readonly<Record<PackCarKind, PackCar>> = CARS as never;
export const PACK_CAR_KINDS = Object.keys(CARS) as PackCarKind[];
`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
