import { isInKrzywa } from '../city/bounds.ts';
import { KRZYWA_ORIGIN } from '../city/krzywaSite.ts';
import { resolveContact, wallContact, type ContactCar } from './carContact.ts';
import type { Point2 } from './smardzowSite';

/**
 * Tor Krzywa, 1:1 (old airfield near Chojnów, 51.309662 N, 15.739495 E): the asphalt serpentine, the skid-pad ring at
 * its west end and the shortcut links, laid over a strip of the old concrete runway. It stands where it really does
 * (city/krzywaSite.ts); the numbers below count from KRZYWA_ORIGIN, everything exported is in world coordinates.
 * Source: OpenStreetMap highway=raceway ways 916375401-916375410, runway outline 586097275 and the roads beside it
 * (© OpenStreetMap contributors), checked against satellite imagery.
 */
const { x: KX, z: KZ } = KRZYWA_ORIGIN;
const placed = (pts: Point2[]): Point2[] => pts.map(([x, z]) => [KX + x, KZ + z]);

export interface RaceTrackLine {
  name: string;
  width: number;
  pts: Point2[];
}

const LINES: RaceTrackLine[] = [
  { name: 'Skrót 1', width: 8.0, pts: [[177.2, -413.2], [180.3, -412.2], [183.5, -410.4], [191.6, -403.0], [193.4, -402.0], [196.9, -401.6], [200.0, -403.0], [201.5, -405.9], [202.7, -419.3], [204.1, -422.1]] },
  { name: 'Skrót 2', width: 8.0, pts: [[183.8, -372.4], [188.1, -372.3], [191.4, -369.9], [198.2, -362.9], [200.5, -361.2], [202.9, -360.2], [205.3, -360.7], [208.0, -363.2], [208.8, -366.0], [206.9, -376.9], [206.8, -380.4], [209.4, -390.4]] },
  { name: 'Skrót 3', width: 8.0, pts: [[187.1, -345.1], [188.5, -338.0], [187.7, -333.8], [176.8, -315.7], [176.4, -312.2], [177.0, -310.2], [178.1, -308.8], [181.7, -307.0], [185.5, -307.2], [188.3, -309.2], [192.0, -312.9], [195.8, -313.4], [199.2, -311.1], [201.6, -307.4]] },
  { name: 'Skrót 4', width: 8.0, pts: [[156.3, -334.0], [168.4, -300.8], [170.6, -297.2], [173.9, -294.2], [178.6, -292.3], [183.6, -292.5], [188.0, -293.4], [192.8, -295.1], [198.2, -297.3], [200.6, -298.8]] },
  { name: 'Skrót 5', width: 8.0, pts: [[158.9, -269.9], [161.9, -272.6], [165.8, -274.7], [169.7, -275.6], [176.8, -275.4], [180.3, -274.1], [185.6, -271.2], [190.6, -265.4], [194.5, -259.3]] },
  { name: 'Skrót 6', width: 8.0, pts: [[168.5, -153.3], [152.8, -179.0], [151.0, -184.0], [150.8, -191.0], [153.3, -204.8], [154.6, -208.0], [159.0, -213.2], [183.4, -227.1], [186.3, -229.6], [190.9, -236.1]] },
  { name: 'Skrót 7', width: 8.0, pts: [[107.6, -3.6], [111.3, 0.5], [118.3, 5.5], [126.7, 9.2], [131.4, 10.5], [136.5, 10.7], [140.9, 10.1], [145.3, 8.1], [148.8, 5.3], [152.0, 1.4], [156.3, -6.5]] },
  { name: 'Skrót 8', width: 8.0, pts: [[147.3, 53.3], [147.1, 49.7], [146.2, 46.2], [144.6, 42.9], [142.4, 40.1], [139.6, 37.7], [136.4, 36.0], [133.0, 35.0], [129.4, 34.8], [125.8, 35.2], [122.4, 36.4], [119.4, 38.3], [116.8, 40.8], [114.7, 43.7], [113.0, 47.0]] },
  { name: 'Skidpad (pierścień)', width: 15.0, pts: [[96.7, 190.2], [89.9, 189.6], [83.2, 190.6], [76.9, 193.0], [71.3, 196.8], [66.6, 201.8], [63.2, 207.7], [61.1, 214.2], [60.6, 221.0], [61.6, 227.8], [64.0, 234.2], [67.8, 239.8], [72.7, 244.5], [78.6, 248.0], [85.0, 250.0], [91.8, 250.6], [98.5, 249.6], [104.8, 247.1], [110.5, 243.3], [115.1, 238.4], [118.5, 232.5], [120.6, 225.9], [121.1, 219.2], [120.2, 212.4], [117.7, 206.0], [113.9, 200.4], [109.0, 195.7], [103.1, 192.2], [96.7, 190.2]] },
  { name: 'Pętla główna', width: 10.0, pts: [[120.6, 225.9], [123.6, 210.0], [127.2, 185.5], [126.9, 180.4], [122.3, 169.7], [121.4, 165.5], [121.5, 162.3], [123.4, 156.4], [125.3, 153.3], [131.5, 146.6], [133.7, 142.3], [134.5, 136.5], [134.3, 134.3], [133.1, 129.8], [130.6, 125.1], [129.0, 119.3], [128.9, 116.1], [129.5, 112.1], [130.7, 108.6], [132.9, 105.1], [137.6, 100.5], [140.1, 96.7], [141.0, 94.2], [157.2, -12.3], [157.3, -15.2], [155.9, -21.1], [154.9, -23.5], [153.2, -26.3], [140.8, -43.0], [139.3, -47.1], [138.7, -50.6], [138.7, -54.0], [139.3, -57.9], [140.9, -61.7], [142.7, -64.7], [145.3, -67.6], [154.2, -74.4], [161.9, -81.4], [167.0, -87.9], [169.5, -93.1], [175.5, -136.5], [174.5, -141.8], [168.5, -153.3], [165.5, -160.4], [165.2, -165.2], [165.9, -170.7], [169.0, -190.5], [170.8, -195.2], [173.7, -198.1], [184.4, -205.4], [186.4, -208.1], [201.3, -303.8], [201.7, -308.6], [201.5, -313.7], [200.9, -318.0], [198.3, -327.0], [194.9, -333.7], [181.3, -354.0], [179.3, -358.4], [178.7, -362.8], [179.3, -366.9], [182.2, -371.1], [189.8, -377.6], [201.0, -384.1], [206.9, -388.1], [210.3, -391.3], [212.9, -395.2], [214.9, -399.4], [216.2, -404.1], [217.5, -412.2], [217.2, -415.8], [216.2, -418.7], [214.6, -420.4], [212.8, -421.6], [210.5, -422.4], [207.7, -422.5], [198.7, -421.1], [192.4, -419.2], [177.2, -413.2], [164.7, -406.8], [159.4, -403.6], [153.5, -398.9], [148.8, -394.2], [146.1, -389.8], [144.1, -384.8], [143.4, -380.4], [143.3, -375.7], [143.9, -370.1], [147.1, -358.0], [156.3, -334.0], [157.9, -327.8], [161.5, -310.5], [162.5, -302.9], [163.1, -289.0], [160.9, -273.7], [158.4, -268.8], [145.9, -251.1], [134.8, -233.7], [131.7, -226.6], [129.4, -220.4], [127.3, -212.1], [126.3, -204.2], [126.3, -198.3], [127.1, -190.6], [128.6, -184.1], [131.0, -176.9], [134.0, -170.4], [142.7, -154.9], [147.1, -144.0], [148.5, -138.1], [149.2, -132.7], [148.9, -121.7], [147.5, -114.8], [145.5, -109.1], [141.4, -101.5], [137.4, -96.8], [132.1, -92.2], [119.6, -84.1], [115.6, -81.9], [107.7, -74.7], [104.8, -71.3], [101.3, -65.6], [99.4, -60.3], [98.3, -55.7], [97.5, -48.2], [97.2, -40.0], [98.5, -26.4], [100.2, -19.4], [102.0, -14.2], [105.7, -6.6], [112.0, 4.2], [114.1, 10.1], [115.3, 15.4], [115.6, 20.9], [115.0, 34.3], [94.0, 170.7], [92.1, 179.2], [88.0, 185.4], [79.7, 191.9]] },
];

export const RACE_TRACK_LINES: RaceTrackLine[] = LINES.map((l) => ({ ...l, pts: placed(l.pts) }));

/** Strip of the old concrete runway the track is laid on (trimmed to the track's extent, incl. enlarged paddock apron) */
export const RACE_TRACK_RUNWAY: Point2[] = placed([[137.0, 306.0], [227.4, -435.1], [182.4, -440.7], [70.0, 298.0]]);

/** The way in from the edge of the track's ground, where the road from the motorway ends, to the paddock */
export const RACE_TRACK_ACCESS: Point2[] = placed([[99.9, 308], [100, 298], [97, 283], [99, 274]]);
export const RACE_TRACK_ACCESS_WIDTH = 6.0;

/** Concrete roads of the airfield beside the track; the tiles carry on with them at the edges of its ground */
export const RACE_TRACK_ROADS: Point2[][] = [
  placed([[127.4, 308], [137.5, 262], [159, 102], [202, -221], [233, -436], [234.4, -446]]),
  placed([[202, -221], [246, -214.4]]),
];
export const RACE_TRACK_ROAD_WIDTH = 5.0;

/** Roundabout (rondo / skidpad) geometry derived from Skidpad (pierścień) */
export const TOR_KRZYWA_RONDO = {
  cx: KX + 90.86,
  cz: KZ + 220.09,
  meanR: 30.39,
  innerR: 22.89,
  outerR: 37.89,
} as const;

/**
 * Red-white cone-lined entry chute leading from the paddock (between the organizer building
 * and the flagpoles) onto the roundabout apron. Driving into this zone triggers the lap-timer prompt.
 */
export const TOR_KRZYWA_ENTRY_CHUTE = {
  xCenter: KX + 94.5,
  zNearRondo: KZ + 259.5,
  zPaddock: KZ + 277.5,
  halfWidth: 4.2,
} as const;

/**
 * Start / Finish line across the roundabout (the red line in the aerial reference photo):
 * halfway across the roundabout roughly aligned with the organizer building & first flagpole.
 */
export const TOR_KRZYWA_FINISH_LINE = {
  // Angle from rondo center toward paddock (+Z, slightly toward the building / entry chute)
  angleRad: 1.50,
  x1: TOR_KRZYWA_RONDO.cx + Math.cos(1.50) * (TOR_KRZYWA_RONDO.innerR - 0.5),
  z1: TOR_KRZYWA_RONDO.cz + Math.sin(1.50) * (TOR_KRZYWA_RONDO.innerR - 0.5),
  x2: TOR_KRZYWA_RONDO.cx + Math.cos(1.50) * (TOR_KRZYWA_RONDO.outerR + 0.5),
  z2: TOR_KRZYWA_RONDO.cz + Math.sin(1.50) * (TOR_KRZYWA_RONDO.outerR + 0.5),
} as const;

export interface KrzywaProjection {
  /** Distance along the lap from the finish line (m); NaN when nowhere near the track */
  s: number;
  /** Distance from the centreline (m) */
  d: number;
}

/** Further from the centreline than this is not on the lap (the two legs run about 30 m apart) */
const KRZYWA_LAP_REACH = 14;

/** The lap in the driving direction, from the finish line back to it */
export const krzywaLapLine = (): readonly Point2[] => KRZYWA_LAP.pts;

/**
 * Centreline of a whole lap in the driving direction: finish line, round the rondo to the start of the main
 * loop, the loop, and round the rondo back to the finish line.
 */
const KRZYWA_LAP = (() => {
  const { cx, cz, meanR } = TOR_KRZYWA_RONDO;
  const loop = RACE_TRACK_LINES.find((l) => l.name === 'Pętla główna')!.pts;
  const angleOf = ([x, z]: Point2) => Math.atan2(z - cz, x - cx);
  /** Traffic on the rondo runs towards smaller angles */
  const arc = (from: number, to: number): Point2[] => {
    const turn = (from - to + Math.PI * 4) % (Math.PI * 2);
    const n = Math.ceil(turn / 0.15);
    return Array.from({ length: n + 1 }, (_, i): Point2 => {
      const a = from - (turn * i) / n;
      return [cx + Math.cos(a) * meanR, cz + Math.sin(a) * meanR];
    });
  };
  const line = TOR_KRZYWA_FINISH_LINE.angleRad;
  const pts = [...arc(line, angleOf(loop[0])), ...loop, ...arc(angleOf(loop[loop.length - 1]), line)];
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, at };
})();

export const KRZYWA_LAP_LENGTH = KRZYWA_LAP.at[KRZYWA_LAP.at.length - 1];

/** Nearest point of the lap, written into `out` (no allocation) */
export function projectKrzywaLap(x: number, z: number, out: KrzywaProjection): KrzywaProjection {
  const { pts, at } = KRZYWA_LAP;
  let best = KRZYWA_LAP_REACH * KRZYWA_LAP_REACH;
  out.s = NaN;
  out.d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0];
    const az = pts[i][1];
    const dx = pts[i + 1][0] - ax;
    const dz = pts[i + 1][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
    const ex = x - ax - dx * t;
    const ez = z - az - dz * t;
    const dsq = ex * ex + ez * ez;
    if (dsq < best) {
      best = dsq;
      out.s = at[i] + (at[i + 1] - at[i]) * t;
      out.d = Math.sqrt(dsq);
    }
  }
  return out;
}

/** Organizer 2-storey pavilion building beside the track entry chute */
export const TOR_KRZYWA_BUILDING = {
  x: KX + 79.2,
  z: KZ + 268.2,
  width: 11.4,
  depth: 5.4,
  height: 5.4,
} as const;

/** Solid collision boxes for Tor Krzywa organizer building and paddock barriers (entry chute stays open!) */
export const TOR_KRZYWA_OBSTACLES: ReadonlyArray<{ xMin: number; xMax: number; zMin: number; zMax: number; name: string }> = [
  {
    xMin: TOR_KRZYWA_BUILDING.x - TOR_KRZYWA_BUILDING.width / 2,
    xMax: TOR_KRZYWA_BUILDING.x + TOR_KRZYWA_BUILDING.width / 2,
    zMin: TOR_KRZYWA_BUILDING.z - TOR_KRZYWA_BUILDING.depth / 2,
    zMax: TOR_KRZYWA_BUILDING.z + TOR_KRZYWA_BUILDING.depth / 2,
    name: 'Tor Krzywa — Budynek organizacyjny',
  },
  // Left paddock tire/concrete barrier between building and entry chute
  { xMin: KX + 85.1, xMax: KX + 90.0, zMin: KZ + 264.4, zMax: KZ + 266.2, name: 'Tor Krzywa — Banda z opon (wjazd L)' },
  // Right paddock tire/concrete barrier (X = 119..129 stays open as the paddock's service exit)
  { xMin: KX + 99.0, xMax: KX + 119.0, zMin: KZ + 264.4, zMax: KZ + 266.4, name: 'Tor Krzywa — Banda z opon (wjazd P)' },
];

export interface TorKrzywaKerbStrip {
  pts: Point2[];
  /** Unit normal pointing away from track asphalt (into the kerb shoulder) */
  width: number;
}

/** Minimum 2D distance from point (px, pz) to a polyline */
export function distPointToPolyline(px: number, pz: number, pts: readonly Point2[]): number {
  let minSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
    const ex = px - (ax + t * dx);
    const ez = pz - (az + t * dz);
    const dSq = ex * ex + ez * ez;
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

/**
 * Checks whether world point (x, z) is safely clear of the main Tor Krzywa driving surface
 * (`Pętla główna` + `Skidpad (pierścień)`), so no cone, barrel or tire stack ever sits on the track!
 */
export function isClearOfTorKrzywaAsphalt(x: number, z: number, extraMargin = 1.0): boolean {
  const mainLoop = RACE_TRACK_LINES.find((l) => l.name === 'Pętla główna');
  if (mainLoop && distPointToPolyline(x, z, mainLoop.pts) < mainLoop.width * 0.5 + extraMargin) {
    return false;
  }
  const rRondo = Math.hypot(x - TOR_KRZYWA_RONDO.cx, z - TOR_KRZYWA_RONDO.cz);
  if (
    rRondo > TOR_KRZYWA_RONDO.innerR - extraMargin &&
    rRondo < TOR_KRZYWA_RONDO.outerR + extraMargin
  ) {
    return false;
  }
  return true;
}

let cachedKerbStrips: TorKrzywaKerbStrip[] | null = null;

/**
 * Computes the single-source-of-truth kerb strips for Tor Krzywa (used by BOTH
 * the 3D beveled kerb renderer in TorKrzywa.tsx AND the Surface.Kerb physics/audio raster).
 */
export function getTorKrzywaKerbStrips(): readonly TorKrzywaKerbStrip[] {
  if (cachedKerbStrips) return cachedKerbStrips;
  const strips: TorKrzywaKerbStrip[] = [];

  // 1. Full inner kerb ring of the roundabout (rondo)
  const rondoPts: Point2[] = [];
  const segs = 64;
  const kerbR = TOR_KRZYWA_RONDO.innerR - 0.12;
  for (let i = 0; i <= segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    rondoPts.push([
      TOR_KRZYWA_RONDO.cx + Math.cos(ang) * kerbR,
      TOR_KRZYWA_RONDO.cz + Math.sin(ang) * kerbR,
    ]);
  }
  strips.push({ pts: rondoPts, width: 1.15 });

  // 2. Continuous apex kerb strips along every curve of Pętla główna
  const mainLoop = RACE_TRACK_LINES.find((l) => l.name === 'Pętla główna');
  if (mainLoop) {
    const pts = mainLoop.pts;
    const halfW = mainLoop.width * 0.5;
    let activeRun: Point2[] = [];
    let activeSign = 0;

    const flushRun = () => {
      if (activeRun.length >= 2) {
        strips.push({ pts: activeRun, width: 1.1 });
      }
      activeRun = [];
      activeSign = 0;
    };

    for (let i = 1; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i - 1];
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const v1x = x1 - x0;
      const v1z = z1 - z0;
      const v2x = x2 - x1;
      const v2z = z2 - z1;
      const l1 = Math.hypot(v1x, v1z);
      const l2 = Math.hypot(v2x, v2z);
      if (l1 < 0.5 || l2 < 0.5) {
        flushRun();
        continue;
      }
      const cross = (v1x * v2z - v1z * v2x) / (l1 * l2);
      const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
      const turnDeg = Math.atan2(cross, dot) * (180 / Math.PI);

      if (Math.abs(turnDeg) < 5.0) {
        flushRun();
        continue;
      }

      const sign = turnDeg > 0 ? 1 : -1;
      if (activeSign !== 0 && sign !== activeSign) {
        flushRun();
      }
      activeSign = sign;

      const tx = v1x / l1 + v2x / l2;
      const tz = v1z / l1 + v2z / l2;
      const tLen = Math.hypot(tx, tz) || 1;
      const ux = tx / tLen;
      const uz = tz / tLen;
      // Offset right on the inner edge of the asphalt (halfW + 0.25)
      const nx = -uz * sign;
      const nz = ux * sign;
      activeRun.push([x1 + nx * (halfW + 0.25), z1 + nz * (halfW + 0.25)]);
    }
    flushRun();
  }

  cachedKerbStrips = strips;
  return strips;
}

/** The top of the kerb blocks above the ground the wheels feel, as drawn in TorKrzywa.tsx (m) */
const KRZYWA_KERB_RISE = 0.055;
/** Their sides, with the width of a tyre: it climbs them over this distance (m) */
const KRZYWA_KERB_SIDE = 0.3;
let kerbBoxes: { strip: TorKrzywaKerbStrip; x0: number; x1: number; z0: number; z1: number }[] | null = null;

/** How high the kerb of Tor Krzywa under a point is (m) */
export function torKrzywaKerbLift(x: number, z: number): number {
  kerbBoxes ??= getTorKrzywaKerbStrips().map((strip) => {
    const xs = strip.pts.map((p) => p[0]);
    const zs = strip.pts.map((p) => p[1]);
    return { strip, x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, z0: Math.min(...zs) - 1, z1: Math.max(...zs) + 1 };
  });
  let lift = 0;
  for (const { strip, x0, x1, z0, z1 } of kerbBoxes) {
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    const past = strip.width * 0.52 + 0.1 - distPointToPolyline(x, z, strip.pts);
    lift = Math.max(lift, KRZYWA_KERB_RISE * Math.max(0, Math.min(1, past / KRZYWA_KERB_SIDE)));
  }
  return lift;
}

export interface TorKrzywaWallSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  radius: number;
  kind: 'tire_wall' | 'ad_wall';
  withConcreteFront?: boolean;
}

export interface TorKrzywaBarrel {
  x: number;
  z: number;
  radius: number;
  color: '#1d4ed8' | '#dc2626' | '#e2e8f0';
}

export interface TorKrzywaTireStack {
  x: number;
  z: number;
  radius: number;
  stacks: number;
}

export interface TorKrzywaCone {
  x: number;
  z: number;
}

export interface TorKrzywaPropsLayout {
  walls: TorKrzywaWallSegment[];
  barrels: TorKrzywaBarrel[];
  tireStacks: TorKrzywaTireStack[];
  cones: TorKrzywaCone[];
}

let cachedPropsLayout: TorKrzywaPropsLayout | null = null;

/**
 * Single source of truth for all Tor Krzywa tire walls, ad walls,
 * barrels, tire stacks, and knockable cones — shared between 3D rendering and bouncy collision physics.
 */
export function getTorKrzywaPropsLayout(): TorKrzywaPropsLayout {
  if (cachedPropsLayout) return cachedPropsLayout;

  const walls = ([
    // Right-side runway tire wall
    { x0: 131.5, z0: 265.0, x1: 224.2, z1: -432.0, radius: 0.55, kind: 'tire_wall' },
    // Far hairpin outer tire wall
    { x0: 221.0, z0: -427.0, x1: 192.0, z1: -428.5, radius: 0.55, kind: 'tire_wall' },
    // Paddock front barriers (entry chute X = 90..99 and the service exit X = 119..129 stay open)
    { x0: 85.4, z0: 265.2, x1: 89.8, z1: 265.2, radius: 0.65, kind: 'tire_wall', withConcreteFront: true },
    { x0: 99.2, z0: 265.2, x1: 118.8, z1: 265.2, radius: 0.65, kind: 'tire_wall', withConcreteFront: true },
    // Left-side ad-board wall
    { x0: 49.0, z0: 248.0, x1: 68.0, z1: 118.0, radius: 0.35, kind: 'ad_wall' },
    { x0: 68.0, z0: 118.0, x1: 83.0, z1: 15.0, radius: 0.35, kind: 'ad_wall' },
  ] satisfies TorKrzywaWallSegment[]).map((w): TorKrzywaWallSegment => ({ ...w, x0: KX + w.x0, x1: KX + w.x1, z0: KZ + w.z0, z1: KZ + w.z1 }));

  const barrels: TorKrzywaBarrel[] = [];
  const tireStacks: TorKrzywaTireStack[] = [];
  const cones: TorKrzywaCone[] = [];

  // 1. Corner barrels, apex cones & outer tire stacks along Pętla główna (strictly off asphalt)
  const mainLoop = RACE_TRACK_LINES.find((l) => l.name === 'Pętla główna');
  if (mainLoop) {
    const pts = mainLoop.pts;
    const halfW = mainLoop.width * 0.5;
    let barrelIdx = 0;

    for (let i = 1; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i - 1];
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const v1x = x1 - x0;
      const v1z = z1 - z0;
      const v2x = x2 - x1;
      const v2z = z2 - z1;
      const l1 = Math.hypot(v1x, v1z);
      const l2 = Math.hypot(v2x, v2z);
      if (l1 < 0.5 || l2 < 0.5) continue;

      const cross = (v1x * v2z - v1z * v2x) / (l1 * l2);
      const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
      const turnDeg = Math.atan2(cross, dot) * (180 / Math.PI);
      if (Math.abs(turnDeg) < 12.5) continue;

      const tx = v1x / l1 + v2x / l2;
      const tz = v1z / l1 + v2z / l2;
      const tLen = Math.hypot(tx, tz) || 1;
      const ux = tx / tLen;
      const uz = tz / tLen;
      const sign = turnDeg > 0 ? 1 : -1;
      const nx = -uz * sign;
      const nz = ux * sign;

      const coneX = x1 + nx * (halfW + 1.55);
      const coneZ = z1 + nz * (halfW + 1.55);
      if (isClearOfTorKrzywaAsphalt(coneX, coneZ, 1.1)) {
        cones.push({ x: coneX, z: coneZ });
      }

      const outerBarrelX = x1 - nx * (halfW + 2.3);
      const outerBarrelZ = z1 - nz * (halfW + 2.3);
      if (isClearOfTorKrzywaAsphalt(outerBarrelX, outerBarrelZ, 1.5)) {
        barrels.push({
          x: outerBarrelX,
          z: outerBarrelZ,
          radius: 0.34,
          color: barrelIdx++ % 2 === 0 ? '#1d4ed8' : '#dc2626',
        });
      }

      if (Math.abs(turnDeg) > 17.0) {
        const bx = x1 - nx * (halfW + 3.4);
        const bz = z1 - nz * (halfW + 3.4);
        for (const along of [-1.2, 0, 1.2]) {
          const txPos = bx + ux * along;
          const tzPos = bz + uz * along;
          if (isClearOfTorKrzywaAsphalt(txPos, tzPos, 2.0)) {
            tireStacks.push({ x: txPos, z: tzPos, radius: 0.42, stacks: 2 });
          }
        }
      }
    }
  }

  // 2. Shortcut mouth gates (barrels + knockable cones safely outside main loop asphalt)
  for (const line of RACE_TRACK_LINES) {
    if (!line.name.startsWith('Skrót')) continue;
    const pts = line.pts;
    if (pts.length < 4) continue;

    const placeShortcutGate = (orderedPts: readonly [number, number][]) => {
      for (let i = 0; i < orderedPts.length - 1; i++) {
        const [ax, az] = orderedPts[i];
        const [bx, bz] = orderedPts[i + 1];
        const segLen = Math.hypot(bx - ax, bz - az);
        const steps = Math.max(1, Math.ceil(segLen / 1.5));
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const px = ax + (bx - ax) * t;
          const pz = az + (bz - az) * t;
          if (!isClearOfTorKrzywaAsphalt(px, pz, 2.6)) continue;

          const dx = bx - ax;
          const dz = bz - az;
          const len = Math.hypot(dx, dz) || 1;
          const nx = -dz / len;
          const nz = dx / len;

          const leftBx = px - nx * 2.4;
          const leftBz = pz - nz * 2.4;
          const rightBx = px + nx * 2.4;
          const rightBz = pz + nz * 2.4;
          if (isClearOfTorKrzywaAsphalt(leftBx, leftBz, 1.8)) {
            barrels.push({ x: leftBx, z: leftBz, radius: 0.34, color: '#1d4ed8' });
          }
          if (isClearOfTorKrzywaAsphalt(rightBx, rightBz, 1.8)) {
            barrels.push({ x: rightBx, z: rightBz, radius: 0.34, color: '#dc2626' });
          }
          for (const off of [-1.0, 0, 1.0]) {
            const cxPos = px + nx * off;
            const czPos = pz + nz * off;
            if (isClearOfTorKrzywaAsphalt(cxPos, czPos, 1.8)) {
              cones.push({ x: cxPos, z: czPos });
            }
          }
          return;
        }
      }
    };

    placeShortcutGate(pts);
    placeShortcutGate([...pts].reverse());
  }

  // 3. Right paddock curved tire chicane accent (kept left of the X=119..129 service exit)
  for (let i = 0; i < 9; i++) {
    tireStacks.push({ x: KX + 103.0 + i * 0.95, z: KZ + 256.5 + Math.sin(i * 0.3) * 0.5, radius: 0.42, stacks: 1 });
  }

  // 4. Red-white cone entry chute leading from paddock to roundabout
  const chute = TOR_KRZYWA_ENTRY_CHUTE;
  const coneRows = 7;
  for (let i = 0; i < coneRows; i++) {
    const t = i / (coneRows - 1);
    const czPos = chute.zNearRondo + (chute.zPaddock - chute.zNearRondo) * t;
    const lx = chute.xCenter - chute.halfWidth;
    const rx = chute.xCenter + chute.halfWidth;
    if (isClearOfTorKrzywaAsphalt(lx, czPos, 0.5)) cones.push({ x: lx, z: czPos });
    if (isClearOfTorKrzywaAsphalt(rx, czPos, 0.5)) cones.push({ x: rx, z: czPos });
  }

  cachedPropsLayout = { walls, barrels, tireStacks, cones };
  return cachedPropsLayout;
}

/**
 * Elastic rubber/plastic collision resolver against all Tor Krzywa tire walls, barrels & tire stacks.
 * Tests 3 circles along the car's body so corners never clip through barriers and the car bounces
 * realistically off tire walls and barrels with rubber restitution & angular spin kick.
 */
export function resolveTorKrzywaBarrierBounce(
  car: ContactCar,
  carWidth: number,
  carLength: number
): boolean {
  if (!isInKrzywa(car.x, car.z)) return false;

  const layout = getTorKrzywaPropsLayout();
  const sinR = Math.sin(car.rotY);
  const cosR = Math.cos(car.rotY);
  const carR = carWidth * 0.46;
  const halfSpan = Math.max(0.2, carLength * 0.5 - carR * 0.9);
  const probes: Array<[number, number, number]> = [
    [car.x + sinR * halfSpan, car.z + cosR * halfSpan, halfSpan], // Front
    [car.x, car.z, 0], // Center
    [car.x - sinR * halfSpan, car.z - cosR * halfSpan, -halfSpan], // Rear
  ];

  let deepestPen = 0;
  let bestNx = 0;
  let bestNz = 0;
  let bestLever = 0;
  let bestRestitution = 0.46;
  let bestKind: 'tire' | 'barrel' | 'concrete' = 'tire';

  const testCircle = (
    cx: number,
    cz: number,
    obsR: number,
    restitution: number,
    kind: 'tire' | 'barrel' | 'concrete'
  ) => {
    for (let p = 0; p < 3; p++) {
      const px = probes[p][0];
      const pz = probes[p][1];
      const dx = px - cx;
      const dz = pz - cz;
      const minD = carR + obsR;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 1e-8) {
        const d = Math.sqrt(dSq);
        const pen = minD - d;
        if (pen > deepestPen) {
          deepestPen = pen;
          bestNx = dx / d;
          bestNz = dz / d;
          bestLever = probes[p][2];
          bestRestitution = restitution;
          bestKind = kind;
        }
      }
    }
  };

  for (const w of layout.walls) {
    const abx = w.x1 - w.x0;
    const abz = w.z1 - w.z0;
    const abLenSq = abx * abx + abz * abz || 1;
    const rest = w.kind === 'tire_wall' ? 0.52 : 0.25;
    const wKind: 'tire' | 'concrete' = w.kind === 'tire_wall' ? 'tire' : 'concrete';
    for (let p = 0; p < 3; p++) {
      const px = probes[p][0];
      const pz = probes[p][1];
      const t = Math.max(0, Math.min(1, ((px - w.x0) * abx + (pz - w.z0) * abz) / abLenSq));
      const cx = w.x0 + abx * t;
      const cz = w.z0 + abz * t;
      const dx = px - cx;
      const dz = pz - cz;
      const minD = carR + w.radius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 1e-8) {
        const d = Math.sqrt(dSq);
        const pen = minD - d;
        if (pen > deepestPen) {
          deepestPen = pen;
          bestNx = dx / d;
          bestNz = dz / d;
          bestLever = probes[p][2];
          bestRestitution = rest;
          bestKind = wKind;
        }
      }
    }
  }

  for (const b of layout.barrels) {
    if (Math.abs(car.x - b.x) > 5 || Math.abs(car.z - b.z) > 5) continue;
    testCircle(b.x, b.z, b.radius, 0.42, 'barrel');
  }

  for (const s of layout.tireStacks) {
    if (Math.abs(car.x - s.x) > 5 || Math.abs(car.z - s.z) > 5) continue;
    testCircle(s.x, s.z, s.radius, 0.54, 'tire');
  }

  if (deepestPen <= 0) return false;

  resolveContact(car, {
    ...wallContact(bestNx, bestNz, deepestPen, car.x + sinR * bestLever - bestNx * carR, car.z + cosR * bestLever - bestNz * carR),
    bounce: bestRestitution,
    // Tyre walls absorb energy
    hardness: 0.7,
    kind: bestKind,
  }, carWidth, carLength);
  return true;
}
