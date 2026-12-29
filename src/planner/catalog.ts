import { MOD_CAR_KINDS } from '../data/modCars';
import { PACK_CAR_KINDS } from '../data/packCars';
import { STREET_CAR_KINDS } from '../data/streetCars';
import { CATALOG, HALL, shownLabel, type ObjectKind, type SceneObject } from '../types';
import { isNearHalina } from '../utils/halina';
import { plain } from '../travel/stops';

export type GroupIcon = 'car' | 'kart' | 'classic' | 'pack' | 'workshop' | 'furniture' | 'decor';

export const CATALOG_GROUPS: ReadonlyArray<{ title: string; icon: GroupIcon; kinds: readonly ObjectKind[] }> = [
  {
    title: 'Samochody',
    icon: 'car',
    kinds: [
      'mazda_mx5_nb', 'mazda_mx5_na_stock', 'mazda_mx5_na', 'bmw_e46_coupe', 'bmw_e46_compact', 'subaru_forester_mk2', 'nissan_cube', 'bmw_f11_laweta',
      'trabant', 'mini_cooper_2000', 'range_rover_p38', 'mazda_rx7_fc', 'nissan_300zx', 'mazda_929_hb', 'lexus_is200', 'honda_nsx',
    ],
  },
  { title: 'Klasyki i sportowe', icon: 'classic', kinds: [...MOD_CAR_KINDS, ...STREET_CAR_KINDS] },
  { title: 'Auta z paczki 2real', icon: 'pack', kinds: PACK_CAR_KINDS },
  { title: 'Gokarty', icon: 'kart', kinds: ['gokart_rental', 'gokart_racing'] },
  {
    title: 'Warsztat',
    icon: 'workshop',
    kinds: [
      'ravaglioli_kps32', 'workbench', 'tool_cabinet', 'tire_rack', 'tire_rack_tv', 'parts_rack_bay', 'pallet_rack', 'compressor', 'milling_machine',
      'engine_crane', 'engine_stand', 'workshop_heater', 'rubber_mat',
    ],
  },
  { title: 'Meble i biuro', icon: 'furniture', kinds: ['wall_tv', 'halina_tv_station', 'sofa', 'armchair', 'wheel_coffee_table', 'office_desk', 'bhp_lockers'] },
  { title: 'Dekoracje', icon: 'decor', kinds: ['jdm_poster', 'halina_banner', 'wheel_wall_display', 'potted_plant', 'corner_led_lamp'] },
];

/** Every word of the question somewhere in the texts, whatever the case and the Polish letters */
export function matches(query: string, ...texts: string[]): boolean {
  const all = plain(texts.join(' '));
  return plain(query).split(/\s+/).every((word) => all.includes(word));
}

const inBox = (o: SceneObject, xMin: number, xMax: number, zMin: number, zMax: number): boolean => o.x >= xMin && o.x <= xMax && o.z >= zMin && o.z <= zMax;

function placeOf(o: SceneObject): string {
  const bay = HALL.BAYS.find((b) => inBox(o, b.xMin - 0.2, b.xMax + 0.2, b.zMin, b.zMax));
  if (bay) return bay.id.replace('BOKS', 'Boks');
  if (inBox(o, 0, HALL.LENGTH, 0, HALL.WIDTH)) {
    if (o.x < HALL.OFFICE_X_MAX && o.z > HALL.OFFICE_Z_MIN) return 'Biuro';
    return o.z < HALL.GATE_Z_MIN && o.x < HALL.BAYS[0].xMin ? 'Chillzone' : 'Przejazd';
  }
  return isNearHalina(o.x, o.z) ? 'Halina' : 'Na zewnątrz';
}

const PLACES = ['Chillzone', ...HALL.BAYS.map((b) => b.id.replace('BOKS', 'Boks')), 'Biuro', 'Przejazd', 'Halina', 'Na zewnątrz'];

const groupOf = (o: SceneObject): string =>
  o.kind === 'installation' ? 'Instalacje' : CATALOG_GROUPS.find((g) => g.kinds.includes(o.kind))?.title ?? (CATALOG[o.kind].category === 'car' ? 'Samochody' : 'Inne');

const TITLES = [...CATALOG_GROUPS.map((g) => g.title), 'Instalacje', 'Inne'];

export type ListOrder = 'kind' | 'place' | 'name';

/** "Regał 2" before "Regał 10" */
const byLabel = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });

/** The objects under headings; by name there is just one, without a title */
export function listObjects(objects: readonly SceneObject[], query: string, order: ListOrder): Array<{ title: string; items: SceneObject[] }> {
  const headings = order === 'kind' ? TITLES : order === 'place' ? PLACES : [''];
  const heading = order === 'kind' ? groupOf : order === 'place' ? placeOf : () => '';
  const groups = new Map(headings.map((title) => [title, [] as SceneObject[]]));
  for (const o of objects) {
    if (matches(query, shownLabel(o), CATALOG[o.kind].name, groupOf(o), placeOf(o))) groups.get(heading(o))?.push(o);
  }
  return [...groups]
    .filter(([, items]) => items.length > 0)
    .map(([title, items]) => ({ title, items: items.sort((a, b) => byLabel.compare(a.label, b.label)) }));
}
