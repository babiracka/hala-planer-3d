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
      id: 'car-discovery',
      kind: 'land_rover_discovery_2',
      label: 'Discovery',
      x: -5.55,
      z: -3.5,
      rotationY: -Math.PI / 2,
      color: '#1f4a3a',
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
  ];
}
