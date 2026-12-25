import { placeInHalina } from '../utils/halina';
import { HALL_ELEVATION } from '../utils/geometry';
import { GOKART_PARKING } from '../utils/kartLine';
import { KART_SITES } from '../utils/kartTracks';
import { CATALOG, HALL, SceneObject } from '../types';

/**
 * Generates editable bay rubber floor mats + rear-wall furniture row for every bay (5.40 m wide):
 *   Wykładzina gumowa (5.34 × 5.68 m)
 *   Regał na części (Najemca A, 1.60 m) – Wspólny stół warsztatowy (2.00 m) – Regał na części (Najemca B, 1.60 m)
 */
function createBayRearFurniture(): SceneObject[] {
  const items: SceneObject[] = [];

  HALL.BAYS.forEach((bay, index) => {
    const bayNum = index + 1;
    const isTop = bay.zMin === 0;
    const rotY = isTop ? 0 : Math.PI;
    const rackZ = isTop ? 0.32 : HALL.WIDTH - 0.32;
    const benchZ = isTop ? 0.42 : HALL.WIDTH - 0.42;

    const rackAX = bay.xMin + 0.85;
    const benchX = (bay.xMin + bay.xMax) / 2;
    const rackBX = bay.xMax - 0.85;
    const matZ = (bay.zMin + bay.zMax) / 2;

    items.push(
      {
        id: `bay-${bayNum}-mat`,
        kind: 'rubber_mat',
        label: `Boks ${bayNum} – Wykładzina gumowa`,
        x: Math.round(benchX * 100) / 100,
        z: Math.round(matZ * 100) / 100,
        rotationY: 0,
      },
      {
        id: `bay-${bayNum}-rack-a`,
        kind: 'parts_rack_bay',
        label: `Boks ${bayNum} – Regał (Najemca A)`,
        x: Math.round(rackAX * 100) / 100,
        z: Math.round(rackZ * 100) / 100,
        rotationY: rotY,
      },
      {
        id: `bay-${bayNum}-bench`,
        kind: 'workbench',
        label: `Boks ${bayNum} – Stół wspólny`,
        x: Math.round(benchX * 100) / 100,
        z: Math.round(benchZ * 100) / 100,
        rotationY: rotY,
      },
      {
        id: `bay-${bayNum}-rack-b`,
        kind: 'parts_rack_bay',
        label: `Boks ${bayNum} – Regał (Najemca B)`,
        x: Math.round(rackBX * 100) / 100,
        z: Math.round(rackZ * 100) / 100,
        rotationY: rotY,
      }
    );
  });

  return items;
}

export function createInitialLayout(): SceneObject[] {
  const mx5Len = CATALOG.mazda_mx5_nb.length;
  const e46CompactLen = CATALOG.bmw_e46_compact.length;
  const foresterLen = CATALOG.subaru_forester_mk2.length;
  const trabantLen = CATALOG.trabant.length;
  const miniLen = CATALOG.mini_cooper_2000.length;

  // Rear furniture (workbench 0.80 m deep) sits against Z = 0 (top bays) and Z = 14.5 (bottom bays).
  const topCarZ = (len: number) => {
    const gap = len > 4.35 ? 0.22 : 0.28;
    return Math.round((0.82 + gap + len / 2) * 100) / 100;
  };
  const bottomCarZ = (len: number) => {
    const gap = len > 4.35 ? 0.22 : 0.28;
    return Math.round((HALL.WIDTH - 0.82 - gap - len / 2) * 100) / 100;
  };

  return [
    // === BOGDAN: CZARNE BMW F11 Z LAWETĄ PRZY WJEŹDZIE DO HALI (transport na Tor Krzywa!) ===
    {
      id: 'car-bogdan-f11',
      kind: 'bmw_f11_laweta',
      label: 'Bogdan',
      x: -9.8,
      z: 16.5,
      rotationY: 0,
      color: '#111318',
    },
    // === STREFA PRZY BRAMIE (lewa strona od wejścia: X 0–6.6, Z 0–5.75) ===
    // Podgrzebacz (w poprzek przy korytarzu): Nissan Cube (stanowisko do doraźnej pracy)
    {
      id: 'car-podgrzebacz-cube',
      kind: 'nissan_cube',
      label: 'Podgrzebacz – Nissan Cube',
      x: 2.85,
      z: 4.65,
      rotationY: Math.PI / 2,
      color: '#f1f4f8',
    },
    // Kanapa narożna obrócona lustrzanie: dłuższy bok (3 m) przy ścianie z oknem (X=0), krótszy (2 m) na górze (Z=0)
    {
      id: 'eq-sofa-1',
      kind: 'sofa',
      label: 'Kanapa (3 × 2 m)',
      x: 1.3,
      z: 1.8,
      rotationY: 0,
    },
    // Drugi regał z zabudowaną ścianką i telewizorem od strony kanapy
    {
      id: 'eq-rack-tv',
      kind: 'tire_rack_tv',
      label: 'Regał ze ścianką TV',
      x: 4.65,
      z: 1.05,
      rotationY: -Math.PI / 2,
    },
    // Regał na opony przy ściance działowej 1 (przy górnej ścianie)
    {
      id: 'eq-rack-opony',
      kind: 'tire_rack',
      label: 'Regał na opony',
      x: 6.28,
      z: 1.05,
      rotationY: -Math.PI / 2,
    },
    // Stół warsztatowy ze ścianką narzędziową oraz szafka przy ściance działowej 1 (ze screena)
    {
      id: 'eq-bench-podgrzebacz',
      kind: 'workbench',
      label: 'Stół warsztatowy',
      x: 6.18,
      z: 3.25,
      rotationY: -Math.PI / 2,
    },
    {
      id: 'eq-cabinet-podgrzebacz',
      kind: 'tool_cabinet',
      label: 'Szafka narzędziowa',
      x: 6.3,
      z: 4.75,
      rotationY: -Math.PI / 2,
    },

    // === BIURO (18 m², X: 0–4.5, Z: 10.65–14.5) — 3 edytowalne biurka ===
    {
      id: 'office-desk-1',
      kind: 'office_desk',
      label: 'Biurko #1',
      x: 1.45,
      z: 11.1,
      rotationY: 0,
    },
    {
      id: 'office-desk-2',
      kind: 'office_desk',
      label: 'Biurko #2',
      x: 1.15,
      z: 14.05,
      rotationY: Math.PI,
    },
    {
      id: 'office-desk-3',
      kind: 'office_desk',
      label: 'Biurko #3',
      x: 3.25,
      z: 14.05,
      rotationY: Math.PI,
    },

    // === CIĄG SZAFEK BHP W PRZEJŚCIU DO WC (przy ściance działowej 1, X: 6.08–6.58, Z: 8.95–12.20) ===
    {
      id: 'eq-bhp-lockers-1',
      kind: 'bhp_lockers',
      label: 'Szafki BHP #1',
      x: 6.33,
      z: 9.75,
      rotationY: -Math.PI / 2,
    },
    {
      id: 'eq-bhp-lockers-2',
      kind: 'bhp_lockers',
      label: 'Szafki BHP #2',
      x: 6.33,
      z: 11.4,
      rotationY: -Math.PI / 2,
    },

    // === WYKŁADZINY GUMOWE + REGAŁ A – WSPÓLNY STÓŁ – REGAŁ B W KAŻDYM Z 6 BOKSÓW ===
    ...createBayRearFurniture(),

    // === BOKS 1 (góra / lewa strona od bramy, X: 7.0–12.4, Z: 0–5.75) — Maks + Dominik ===
    {
      id: 'car-maks',
      kind: 'mini_cooper_2000',
      label: 'Maks',
      x: 8.45,
      z: topCarZ(miniLen),
      rotationY: 0,
      color: '#16181d',
    },
    {
      id: 'car-dominik',
      kind: 'bmw_e46_compact',
      label: 'Dominik',
      x: 10.95,
      z: topCarZ(e46CompactLen),
      rotationY: 0,
      color: '#1e5296',
    },

    // === BOKS 2 (góra / środek, X: 12.8–18.2, Z: 0–5.75) — STREFY WARSZTATOWE + PODNOŚNIK + FREZARKA ===
    {
      id: 'lift-1',
      kind: 'ravaglioli_kps32',
      liftHeight: 0,
      label: 'Ravaglioli KPS32',
      x: 15.5,
      z: 3.3,
      rotationY: 0,
      color: '#1d5fa7',
    },
    {
      id: 'eq-milling-1',
      kind: 'milling_machine',
      label: 'Frezarka CNC (2×1×2 m)',
      x: 1.0,
      z: 10.0,
      rotationY: Math.PI,
    },
    {
      id: 'eq-cabinet-ws',
      kind: 'tool_cabinet',
      label: 'Szafka narzędziowa',
      x: 17.85,
      z: 2.25,
      rotationY: -Math.PI / 2,
    },
    {
      id: 'eq-compressor-ws',
      kind: 'compressor',
      label: 'Kompresor',
      x: 13.45,
      z: 1.35,
      rotationY: 0,
    },

    // === BOKS 3 (góra / koniec hali, X: 18.6–24.0, Z: 0–5.75) — Karol + Borys ===
    {
      id: 'car-karol',
      kind: 'subaru_forester_mk2',
      label: 'Karol',
      x: 20.05,
      z: topCarZ(foresterLen),
      rotationY: 0,
      color: '#c2cad2',
    },
    {
      id: 'car-borys',
      kind: 'mazda_mx5_nb',
      label: 'Borys',
      x: 22.55,
      z: topCarZ(mx5Len),
      rotationY: 0,
      color: '#c4ccd4',
    },

    // === BOKS 4 (dół / prawa strona od bramy, X: 7.0–12.4, Z: 8.75–14.5) — Grzesiek 1 + Grzesiek 2 ===
    {
      id: 'car-grzesiek-1',
      kind: 'bmw_e46_compact',
      label: 'Grzesiek 1',
      x: 8.45,
      z: bottomCarZ(e46CompactLen),
      rotationY: Math.PI,
      color: '#3a2b7c',
    },
    {
      id: 'car-grzesiek-2',
      kind: 'mazda_mx5_nb',
      label: 'Grzesiek 2',
      x: 10.95,
      z: bottomCarZ(mx5Len),
      rotationY: Math.PI,
      color: '#2b7047',
    },

    // === BOKS 5 (dół / środek, X: 12.8–18.2, Z: 8.75–14.5) — Maciek + Julek ===
    {
      id: 'car-maciek',
      kind: 'mazda_mx5_nb',
      label: 'Maciek',
      x: 14.25,
      z: bottomCarZ(mx5Len),
      rotationY: Math.PI,
      color: '#181a1f',
    },
    {
      id: 'car-julek',
      kind: 'trabant',
      label: 'Julek',
      x: 16.75,
      z: bottomCarZ(trabantLen),
      rotationY: Math.PI,
      color: '#8cd17d',
    },

    // === BOKS 6 (dół / koniec hali, X: 18.6–24.0, Z: 8.75–14.5) — Krzysiek + Wąski ===
    {
      id: 'car-krzysiek',
      kind: 'bmw_e46_compact',
      label: 'Krzysiek',
      x: 20.05,
      z: bottomCarZ(e46CompactLen),
      rotationY: Math.PI,
      color: '#1e5296',
    },
    {
      id: 'car-waski',
      kind: 'subaru_forester_mk2',
      label: 'Wąski',
      x: 22.55,
      z: bottomCarZ(foresterLen),
      rotationY: Math.PI,
      color: '#bac3cc',
    },

    // === PLAC PRZED HALĄ (beton, obok rampy, z dala od pasa przed bramą Z 5,75–8,75) ===
    // Druga fura Wąskiego: srebrna Miata, gwint tylko w dół (LOWER_ONLY_CAR_IDS w utils/carTuning)
    {
      id: 'car-waski-miata',
      kind: 'mazda_mx5_nb',
      label: 'Wąski – Miata',
      x: -6.5,
      z: 1.6,
      rotationY: 0,
      color: '#c0c6cc',
    },
    // Terenówka na miejscu parkingowym za Miatą, przodem na plac: przejazd i pas przed bramą zostają wolne
    {
      id: 'car-p38',
      kind: 'range_rover_p38',
      label: 'Range Rover',
      x: -5.55,
      z: -3.5,
      rotationY: -Math.PI / 2,
      color: '#17465f',
    },
    // Obok Range Rovera, na następnym miejscu
    {
      id: 'car-is200',
      kind: 'lexus_is200',
      label: 'Lexus IS200',
      x: -5.7,
      z: -6.5,
      rotationY: -Math.PI / 2,
      color: '#a9b0b7',
    },

    // === DEKORACJE I KLIMAT (COZY) ===
    {
      id: 'jdm_poster-1',
      kind: 'jdm_poster',
      label: 'Plakat JDM #1',
      x: 1.0,
      z: 0.1,
      rotationY: 0,
      color: '#ef4444',
    },
    {
      id: 'potted_plant-1',
      kind: 'potted_plant',
      label: 'Roślina #1',
      x: 2.66,
      z: 0.33,
      rotationY: Math.PI / 2,
      color: '#2d6a4f',
    },
    {
      id: 'potted_plant-2',
      kind: 'potted_plant',
      label: 'Roślina #2',
      x: 0.42,
      z: 3.65,
      rotationY: Math.PI / 2,
      color: '#2d6a4f',
    },
    {
      id: 'corner_led_lamp-1',
      kind: 'corner_led_lamp',
      label: 'Lampa LED #1',
      x: 0.24,
      z: 0.3,
      rotationY: Math.PI / 2,
      color: '#ff6b35',
    },
    {
      id: 'corner_led_lamp-2',
      kind: 'corner_led_lamp',
      label: 'Lampa LED #2',
      x: 13.7,
      z: 3.39,
      rotationY: (3 * Math.PI) / 2,
      color: '#ff6b35',
    },
    {
      id: 'corner_led_lamp-3',
      kind: 'corner_led_lamp',
      label: 'Lampa LED #3',
      x: 17.29,
      z: 3.22,
      rotationY: Math.PI / 2,
      color: '#ff2e97',
    },

    // === DRUGA HALA: STARA HALA „HALINA”, pod swoim adresem we Wrocławiu ===
    ...createHalinaInitialObjects(),
    ...createKartObjects(),
    ...createTrackKarts(),
  ];
}

/** Two karts at each of the other tracks, the second one for racing */
export function createTrackKarts(): SceneObject[] {
  const colors = ['#1f5fd0', '#d3202a', '#e8b30c', '#1b1d21', '#e0368f', '#2f9e4f'];
  return KART_SITES.filter((s) => s.id !== 'gokart').flatMap((s, n) => s.parking.map(({ x, z, rotY }, i): SceneObject => ({
    id: `kart-${s.id}-${i + 1}`,
    kind: i ? 'gokart_racing' : 'gokart_rental',
    label: `${i ? 'Gokart wyścigowy' : 'Gokart'} · ${s.name.split(',')[0]}`,
    x: Math.round(x * 100) / 100,
    z: Math.round(z * 100) / 100,
    y: Math.round((s.y - HALL_ELEVATION) * 10) / 10,
    rotationY: rotY,
    color: colors[(n + i * 3) % colors.length],
  })));
}

/**
 * A hall saved before there were these tracks gets their karts once, so that sold or deleted ones stay away.
 * `hall`: the code of its room, or 'solo'. True on the first call for it
 */
export function areTrackKartsDue(hall: string): boolean {
  const key = `planer_hali_kart_tracks_${hall}`;
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, '1');
    return true;
  } catch {
    return false;
  }
}
export const withTrackKarts = (objects: SceneObject[]): SceneObject[] =>
  objects.some((o) => /^kart-/.test(o.id)) ? objects : [...objects, ...createTrackKarts()];

/** Karts waiting at GoKart Poznań: two from the rental, two for racing */
export function createKartObjects(): SceneObject[] {
  const colors = ['#1f5fd0', '#e8b30c', '#d3202a', '#1b1d21'];
  return GOKART_PARKING.map(({ x, z, rotY }, i) => ({
    id: `gokart-${i + 1}`,
    kind: i < 2 ? 'gokart_rental' : 'gokart_racing',
    label: i < 2 ? `Gokart ${i + 1}` : `Gokart wyścigowy ${i + 1}`,
    x: Math.round(x * 100) / 100,
    z: Math.round(z * 100) / 100,
    rotationY: rotY,
    color: colors[i],
  }));
}

/**
 * Default editable interior layout for the old workshop hall "Halina", in the hall's own axes (X: -1..13, Z: 38..50).
 * Exported separately so older localStorage saves also receive Halina automatically on load.
 */
export function createHalinaInitialObjects(): SceneObject[] {
  return ([
    // 1. Strefa chill (po lewej od bramy, na podwyższonym podeście z płytami OSB)
    {
      id: 'halina-eq-sofa',
      kind: 'sofa',
      label: 'Halina – Niebieska kanapa',
      x: 0.45,
      z: 39.8,
      rotationY: 0,
      color: '#2563eb',
    },
    {
      id: 'halina-eq-armchair',
      kind: 'armchair',
      label: 'Halina – Niebieski fotel',
      x: 1.5,
      z: 42.9,
      rotationY: Math.PI,
      color: '#2563eb',
    },
    {
      id: 'halina-eq-coffee-table',
      kind: 'wheel_coffee_table',
      label: 'Halina – Stolik z felg',
      x: 1.75,
      z: 41.2,
      rotationY: 0,
    },
    {
      id: 'halina-eq-wheel-wall',
      kind: 'wheel_wall_display',
      label: 'Halina – Felgi i półka z pucharami',
      x: 1.6,
      z: 38.15,
      rotationY: 0,
    },
    {
      id: 'halina-eq-tv-station',
      kind: 'halina_tv_station',
      label: 'Halina – TV, mikrofalówka i gaśnice',
      x: 3.45,
      z: 39.2,
      rotationY: -Math.PI / 2,
    },
    {
      id: 'halina-eq-chill-rack',
      kind: 'tire_rack',
      label: 'Halina – Regał na opony i zderzaki',
      x: 3.5,
      z: 42.3,
      rotationY: -Math.PI / 2,
    },

    // 2. Główna strefa robocza (na wprost bramy i środek hali)
    {
      id: 'halina-lift',
      kind: 'ravaglioli_kps32',
      liftHeight: 0,
      label: 'Halina – Podnośnik Ravaglioli',
      x: 5.5,
      z: 46.2,
      rotationY: Math.PI / 2,
      color: '#1d5fa7',
    },
    {
      id: 'halina-eq-engine-crane',
      kind: 'engine_crane',
      label: 'Halina – Żuraw hydrauliczny',
      x: 5.4,
      z: 42.6,
      rotationY: Math.PI * 0.35,
    },
    {
      id: 'halina-eq-engine-stand',
      kind: 'engine_stand',
      label: 'Halina – Stojak z silnikiem',
      x: 7.4,
      z: 40.4,
      rotationY: 0,
    },

    // 3. Strefa warsztatowa i magazynowa (lewa/tylna ściana pod oknami)
    {
      id: 'halina-eq-workbench',
      kind: 'workbench',
      label: 'Halina – Długi stół roboczy',
      x: 7.4,
      z: 38.45,
      rotationY: 0,
      customWidth: 3.2,
    },
    {
      id: 'halina-eq-tool-cabinet',
      kind: 'tool_cabinet',
      label: 'Halina – Szafka narzędziowa',
      x: 9.7,
      z: 38.35,
      rotationY: 0,
    },
    {
      id: 'halina-eq-rack-left',
      kind: 'parts_rack_bay',
      label: 'Halina – Regał warsztatowy #1',
      x: 11.4,
      z: 38.35,
      rotationY: 0,
      customHeight: 2.4,
    },
    {
      id: 'halina-eq-rack-back',
      kind: 'tire_rack',
      label: 'Halina – Regał warsztatowy #2',
      x: 12.6,
      z: 40.4,
      rotationY: -Math.PI / 2,
      customHeight: 2.4,
    },
    {
      id: 'halina-eq-compressor',
      kind: 'compressor',
      label: 'Halina – Zielony kompresor',
      x: 12.25,
      z: 42.6,
      rotationY: -Math.PI / 2,
      color: '#1e7e34',
    },

    // 4. Dekoracje JDM (tylna i prawa ściana) + nagrzewnica przy bocznych drzwiach
    {
      id: 'halina-banner-option',
      kind: 'halina_banner',
      label: 'Halina – Flaga Option',
      x: 12.92,
      z: 43.8,
      rotationY: -Math.PI / 2,
      color: '#ef4444',
    },
    {
      id: 'halina-banner-ebisu',
      kind: 'halina_banner',
      label: 'Halina – Flaga Ebisu',
      x: 12.92,
      z: 45.2,
      rotationY: -Math.PI / 2,
      color: '#2563eb',
    },
    {
      id: 'halina-banner-japfest',
      kind: 'halina_banner',
      label: 'Halina – Flaga Japfest',
      x: 12.92,
      z: 46.6,
      rotationY: -Math.PI / 2,
      color: '#f59e0b',
    },
    {
      id: 'halina-banner-hks',
      kind: 'halina_banner',
      label: 'Halina – Flaga HKS',
      x: 12.92,
      z: 48.0,
      rotationY: -Math.PI / 2,
      color: '#a855f7',
    },
    {
      id: 'halina-eq-poster-1',
      kind: 'jdm_poster',
      label: 'Halina – Plakat JDM / AE86 #1',
      x: 2.2,
      z: 49.9,
      rotationY: Math.PI,
      color: '#ef4444',
    },
    {
      id: 'halina-eq-poster-2',
      kind: 'jdm_poster',
      label: 'Halina – Plakat JDM / AE86 #2',
      x: 4.0,
      z: 49.9,
      rotationY: Math.PI,
      color: '#2563eb',
    },
    {
      id: 'halina-eq-heater',
      kind: 'workshop_heater',
      label: 'Halina – Nagrzewnica z kominem',
      x: 6.1,
      z: 49.4,
      rotationY: Math.PI,
    },

    // 5. Samochody w Halinie (w pełni edytowalne i jezdne)
    {
      id: 'halina-car-e46',
      kind: 'bmw_e46_compact',
      label: 'Halina – BMW E46',
      x: 5.5,
      z: 46.2,
      rotationY: Math.PI / 2,
      color: '#1e242b',
    },
    {
      id: 'halina-car-mx5-nb',
      kind: 'mazda_mx5_nb',
      label: 'Halina – Mazda MX-5 NB',
      x: 10.1,
      z: 46.0,
      rotationY: Math.PI / 2,
      color: '#c0c7d0',
    },
    {
      id: 'halina-car-trabant',
      kind: 'trabant',
      label: 'Halina – Trabant',
      x: 10.6,
      z: 48.6,
      rotationY: Math.PI / 2,
      color: '#7fa65a',
    },
    {
      id: 'halina-car-mx5-na',
      kind: 'mazda_mx5_na',
      label: 'Halina – MX-5 NA Aliny',
      x: 9.4,
      z: 43.2,
      rotationY: Math.PI / 2,
      color: '#14161b',
    },
  ] satisfies SceneObject[] as SceneObject[]).map(placeInHalina);
}
