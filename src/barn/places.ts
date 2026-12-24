import type { SolidBox } from '../fuel/stations';
import type { ObjectKind } from '../types';

/**
 * Barns with a forgotten car in each. They stand at real country roads (© OpenStreetMap contributors), on level ground
 * clear of houses, trees, ditches and water. The barns themselves are made up.
 *
 * The index is saved with every car found, so only ever append. Local axes: the road is at +Z. A leaf module.
 */
export interface BarnPlace {
  village: string;
  x: number;
  z: number;
  rotY: number;
  /** Planks, roof: BarnWorld.tsx */
  style: 0 | 1 | 2;
  kind: ObjectKind;
  /** Upper half of the paint the finished car gets */
  color: string;
  /** Who saw it, and what they say */
  who: string;
  says: string;
}

export const PLACES: readonly BarnPlace[] = [
  { village: 'Święta Katarzyna', x: 228.8, z: -2373, rotY: 4.824, style: 0, kind: 'trabant', color: '#7fb2a8', who: 'Pani Krysia z piekarni',
    says: 'Szwagier trzymał trabanta w stodole pod Świętą Katarzyną, niecałe trzy kilometry na wschód od waszej hali.' },
  { village: 'Wróblowice', x: -12610.3, z: 18645.9, rotY: 1.28, style: 1, kind: 'mazda_929_hb', color: '#7a1f2b', who: 'Listonosz Marian',
    says: 'Za Leśnicą, przed Wróblowicami, stoi przy drodze stodoła, a z niej wystaje japoński nos z lat osiemdziesiątych.' },
  { village: 'Wilczkowice', x: 15980.9, z: 13440.4, rotY: 1.32, style: 2, kind: 'honda_prelude_88', color: '#1d4e6b', who: 'Kierowca tira z CB',
    says: 'Jak się jedzie ósemką w góry, za Jordanowem Śląskim mignęła mi w otwartej stodole stara honda bez maski.' },
  { village: 'Ratajno', x: 27605.7, z: 17668.7, rotY: 0.726, style: 0, kind: 'nissan_laurel_c33', color: '#2f3e63', who: 'Dziadek Staszek',
    says: 'W Ratajnie koło Łagiewnik wnuk sąsiada chciał driftować, a skończyło się na kurach śpiących w laurelu.' },
  { village: 'Borzęcin', x: -44336.1, z: 13730.8, rotY: 6.138, style: 1, kind: 'toyota_sera', color: '#4b2a6b', who: 'Wędkarz znad Baryczy',
    says: 'Przed Żmigrodem, pod Borzęcinem, widziałem w stodole auto z drzwiami jak skrzydła, tylko bez kół.' },
  { village: 'Piskorzów', x: 36882.7, z: 34463.9, rotY: 6.116, style: 2, kind: 'mazda_rx7_fc', color: '#b4481e', who: 'Turystka ze schroniska',
    says: 'Schodziłam z Gór Sowich do Piskorzowa i pod samym lasem ktoś zostawił w stodole mazdę z podnoszonymi lampami.' },
  { village: 'Przygórze', x: 47952, z: 34353.9, rotY: 5.451, style: 0, kind: 'nissan_300zx', color: '#245c45', who: 'Emerytowany górnik',
    says: 'Po drugiej stronie Gór Sowich, w Przygórzu, stoi szeroki nissan, co go właściciel nigdy z zimy nie odebrał.' },
  { village: 'Dębienko', x: -140576.1, z: 31604.6, rotY: 2.959, style: 1, kind: 'honda_nsx', color: '#8c1d18', who: 'Rolnik spod Stęszewa',
    says: 'Prawie w Poznaniu, w Dębienku koło Stęszewa, pod plandeką z siana śpi honda niższa od mojego psa.' },
];

/** Outer size of a barn, height of its walls and of its ridge, width of the open gate */
export const BARN = { w: 7.6, l: 10.4, wall: 3.1, ridge: 5.7, gate: 4.6 } as const;

export function barnPoint(p: BarnPlace, lx: number, lz: number): { x: number; z: number } {
  const [c, s] = [Math.cos(p.rotY), Math.sin(p.rotY)];
  return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c };
}
/** Where the wreck stands, nose to the gate */
export const wreckSpot = (p: BarnPlace): { x: number; z: number; rotY: number } => ({ ...barnPoint(p, 0, -1.4), rotY: p.rotY });

const THICK = 0.3;
const solids = PLACES.map((p): SolidBox[] => {
  const box = (lx: number, lz: number, width: number, length: number): SolidBox => ({ ...barnPoint(p, lx, lz), rotY: p.rotY, width, length });
  const jamb = (BARN.w - BARN.gate) / 2;
  return [
    ...[-1, 1].map((s) => box(s * (BARN.w - THICK) / 2, 0, THICK, BARN.l)),
    ...[-1, 1].map((s) => box(s * (BARN.w - jamb) / 2, (BARN.l - THICK) / 2, jamb, THICK)),
    box(0, -(BARN.l - THICK) / 2, BARN.w, THICK),
  ];
});
const NONE: readonly SolidBox[] = [];
export function barnSolids(x: number, z: number): readonly SolidBox[] {
  const i = PLACES.findIndex((p) => Math.abs(p.x - x) < 20 && Math.abs(p.z - z) < 20);
  return i < 0 ? NONE : solids[i];
}
