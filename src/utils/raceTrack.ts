import type { Point2 } from './smardzowSite';

/**
 * Race track on the field across Mikołaja Reja from the estate, modelled 1:1 on Tor Krzywa
 * (old Krzywa airfield runway near Chojnów, 51.309662 N, 15.739495 E): the asphalt serpentine,
 * the skid-pad ring at its west end and the shortcut links, laid over a strip of the old concrete runway.
 * Source: OpenStreetMap highway=raceway ways 916375401-916375410 + runway outline 586097275, checked
 * against satellite imagery. The real layout keeps its handedness and is only rotated to run parallel
 * to the road (its long axis follows the road, ~25-40 m south of it) and translated so its western
 * skid-pad sits short of the railway and the main straight is opposite the estate gate.
 */

export interface RaceTrackLine {
  name: string;
  width: number;
  pts: Point2[];
}

export const RACE_TRACK_LINES: RaceTrackLine[] = [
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

/** Strip of the old concrete runway the track is laid on (trimmed to the track's extent, incl. paddock apron) */
export const RACE_TRACK_RUNWAY: Point2[] = [[133.2, 283.5], [227.4, -435.1], [182.4, -440.7], [74.4, 276.2]];

/** Asphalt link from Mikołaja Reja, straight across from the estate gate, to the main straight */
export const RACE_TRACK_ACCESS: Point2[] = [[42.2, 100.5], [104.2, 108.2]];
export const RACE_TRACK_ACCESS_WIDTH = 9.0;

/** Roundabout (rondo / skidpad) geometry derived from Skidpad (pierścień) */
export const TOR_KRZYWA_RONDO = {
  cx: 90.86,
  cz: 220.09,
  meanR: 30.39,
  innerR: 22.89,
  outerR: 37.89,
} as const;

/**
 * Red-white cone-lined entry chute leading from the paddock (between the organizer building
 * and the flagpoles) onto the roundabout apron. Driving into this zone triggers the lap-timer prompt.
 */
export const TOR_KRZYWA_ENTRY_CHUTE = {
  xCenter: 94.5,
  zNearRondo: 259.5,
  zPaddock: 277.5,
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

/** Organizer 2-storey pavilion building beside the track entry chute */
export const TOR_KRZYWA_BUILDING = {
  x: 79.2,
  z: 268.2,
  width: 11.4,
  depth: 5.4,
  height: 5.4,
} as const;

/** Solid collision boxes for Tor Krzywa organizer building and paddock barriers (entry chute stays open!) */
export const TOR_KRZYWA_OBSTACLES = [
  {
    xMin: TOR_KRZYWA_BUILDING.x - TOR_KRZYWA_BUILDING.width / 2,
    xMax: TOR_KRZYWA_BUILDING.x + TOR_KRZYWA_BUILDING.width / 2,
    zMin: TOR_KRZYWA_BUILDING.z - TOR_KRZYWA_BUILDING.depth / 2,
    zMax: TOR_KRZYWA_BUILDING.z + TOR_KRZYWA_BUILDING.depth / 2,
    name: 'Tor Krzywa — Budynek organizacyjny',
  },
  // Left paddock tire/concrete barrier between building and entry chute
  { xMin: 85.1, xMax: 90.0, zMin: 264.4, zMax: 266.2, name: 'Tor Krzywa — Banda z opon (wjazd L)' },
  // Right paddock tire/concrete barrier from entry chute to right runway edge
  { xMin: 99.0, xMax: 132.5, zMin: 264.4, zMax: 266.4, name: 'Tor Krzywa — Banda z opon (wjazd P)' },
] as const;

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
 * the 3D beveled kerb renderer in TorKrzywaProps.tsx AND the Surface.Kerb physics/audio raster).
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
