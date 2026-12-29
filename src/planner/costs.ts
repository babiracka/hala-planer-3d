/** Cost estimate of the hall: quantities from the plan times prices the player can correct */
import { countFittings, fittingType, isHole, FITTINGS } from '../installations/fitting';
import { billOf, RUN_TYPES, type RunLayer } from '../installations/run';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';

export type CostGroupId = RunLayer | 'holes' | 'gear';

export const COST_GROUPS: ReadonlyArray<{ id: CostGroupId; title: string }> = [
  { id: 'vent', title: 'Wentylacja' },
  { id: 'cable', title: 'Przewody i elektryka' },
  { id: 'air', title: 'Sprężone powietrze' },
  { id: 'holes', title: 'Otwory w ścianach' },
  { id: 'gear', title: 'Wyposażenie' },
];

// Rough Polish retail prices (zł), in the order of RUN_TYPES and their sizes. A missing one is 0
const PER_METRE: number[][] = [
  [25, 30, 40, 50, 65, 90, 120],
  [60, 80, 90, 110, 140, 170],
  [10, 15, 20, 25],
  [4, 6, 10],
  [12, 18, 25, 45],
  [3],
  [25, 40, 55],
  [20, 30, 45],
];
/** Per bend, for the kinds that need an elbow to turn: cables and flexible duct just bend */
const PER_BEND: Array<number[] | undefined> = [
  [20, 25, 30, 40, 55, 80, 120],
  [70, 90, 100, 130, 170, 220],
  undefined,
  undefined,
  undefined,
  undefined,
  [20, 30, 40],
  [10, 15, 25],
];
/** In the order of FITTINGS */
const PER_FITTING = [80, 60, 150, 250, 350, 500, 25, 40, 40, 120, 180, 260, 150, 300];
export const PER_PIECE: Partial<Record<ObjectKind, number>> = {
  ravaglioli_kps32: 12000, workbench: 1500, tool_cabinet: 1800, tire_rack: 600, tire_rack_tv: 900, parts_rack_bay: 500,
  // One bay: a set of three costs about 3900 zł (mag-complex.pl, December 2026)
  pallet_rack: 1300,
  compressor: 2500, rubber_mat: 400, office_desk: 600, sofa: 2000, armchair: 600, wheel_coffee_table: 300, engine_crane: 900,
  engine_stand: 400, workshop_heater: 2000, halina_tv_station: 1500, wheel_wall_display: 500, halina_banner: 100,
  bhp_lockers: 700, milling_machine: 40000, jdm_poster: 80, potted_plant: 100, corner_led_lamp: 150, wall_tv: 1500,
};

export interface CostRow {
  /** Stable: places in the saved lists and kinds, never names */
  key: string;
  group: CostGroupId;
  name: string;
  quantity: number;
  unit: 'm' | 'szt.';
  usualPrice: number;
}

export function costRows(objects: readonly SceneObject[]): CostRow[] {
  const rows: CostRow[] = [];
  for (const bill of billOf(objects)) {
    const [type, size] = bill.key.split(':').map(Number);
    const group = RUN_TYPES[type]?.layer ?? 'vent';
    // As long as the panel of routes shows it, so that quantity × price adds up
    rows.push({ key: `run:${bill.key}`, group, name: bill.name, quantity: Math.round(bill.length * 10) / 10, unit: 'm', usualPrice: PER_METRE[type]?.[size] ?? 0 });
    const bend = PER_BEND[type];
    if (bend && bill.bends) {
      rows.push({ key: `bend:${bill.key}`, group, name: `Kolano: ${bill.name}`, quantity: bill.bends, unit: 'szt.', usualPrice: bend[size] ?? 0 });
    }
  }
  for (const f of countFittings(objects)) {
    const group = isHole(f) ? 'holes' : fittingType(f).layer;
    rows.push({ key: `fit:${f.type}`, group, name: FITTINGS[f.type].name, quantity: f.count, unit: 'szt.', usualPrice: PER_FITTING[f.type] ?? 0 });
  }
  // Equipment and lifts: cars are not bought for the hall, and the rent round is only a game
  const counts = new Map<ObjectKind, number>();
  for (const { kind, rack } of objects) {
    if (kind === 'installation' || kind === 'rent' || CATALOG[kind].category === 'car') continue;
    counts.set(kind, (counts.get(kind) ?? 0) + (rack?.bays ?? 1));
  }
  for (const kind of Object.keys(CATALOG) as ObjectKind[]) {
    const quantity = counts.get(kind);
    if (quantity) rows.push({ key: `kind:${kind}`, group: 'gear', name: kind === 'pallet_rack' ? 'Regał paletowy, pole' : CATALOG[kind].name, quantity, unit: 'szt.', usualPrice: PER_PIECE[kind] ?? 0 });
  }
  return rows;
}

export interface CostSettings {
  /** Prices the player has set, by the key of the row */
  prices: Record<string, number>;
  /** Whether a group counts in the total */
  counted: Record<CostGroupId, boolean>;
}

const KEY = 'planer_hali_costs_v1';
export const MAX_PRICE = 1_000_000;

const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_PRICE;

export function loadCostSettings(): CostSettings {
  // The equipment may well be owned already
  const settings: CostSettings = { prices: {}, counted: { vent: true, cable: true, air: true, holes: true, gear: false } };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const [key, price] of Object.entries(raw?.prices ?? {})) {
      if (/^(run|bend|fit|kind):[a-z0-9_:]{1,40}$/.test(key) && isPrice(price)) settings.prices[key] = price;
    }
    for (const { id } of COST_GROUPS) {
      if (typeof raw?.counted?.[id] === 'boolean') settings.counted[id] = raw.counted[id];
    }
  } catch {
    // A broken entry or no storage: the usual prices
  }
  return settings;
}

export function saveCostSettings(settings: CostSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Full or blocked storage: the prices last until the page is closed
  }
}

export const priceOf = (row: CostRow, settings: CostSettings): number => settings.prices[row.key] ?? row.usualPrice;
/** To the grosz */
export const valueOf = (row: CostRow, settings: CostSettings): number => Math.round(row.quantity * priceOf(row, settings) * 100) / 100;

/** "1 234 zł"; `grosze` keeps them for a small price of one, as "4,50 zł" */
export function zl(amount: number, grosze = false): string {
  const digits = grosze && amount < 100 && !Number.isInteger(amount) ? 2 : 0;
  const [whole, rest] = amount.toFixed(digits).split('.');
  return `${whole.replace(/\B(?=(\d{3})+$)/g, '\u00a0')}${rest ? `,${rest}` : ''}\u00a0zł`;
}

const csvNumber = (v: number): string => String(Math.round(v * 100) / 100).replace('.', ',');
/** A spreadsheet must not read a name as a formula */
const csvText = (text: string): string => {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The rows of the counted groups and their total, for a Polish Excel */
export function costCsv(rows: readonly CostRow[], settings: CostSettings): string {
  const counted = rows.filter((r) => settings.counted[r.group]);
  const lines = [
    ['Nazwa', 'Ilość', 'Jednostka', 'Cena', 'Wartość'],
    ...counted.map((r) => [csvText(r.name), csvNumber(r.quantity), r.unit, csvNumber(priceOf(r, settings)), csvNumber(valueOf(r, settings))]),
    ['Razem', '', '', '', csvNumber(counted.reduce((sum, r) => sum + valueOf(r, settings), 0))],
  ];
  return `\ufeff${lines.map((l) => l.join(';')).join('\r\n')}\r\n`;
}
