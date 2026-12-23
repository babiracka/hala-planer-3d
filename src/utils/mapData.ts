import { WORLD_AREAS } from '../city/bounds';
import { requestTripTo } from '../travel/regionTrip';
import { lonLatToHall } from '../city/geo';
import { HALL } from '../types';
import { RAMP_Z_MAX, RAMP_Z_MIN } from './geometry';
import { HALINA } from './halina';
import { registerMapLayer, registerMapPlace, type MapArea, type MapBuilding, type MapLine, type MapPoint } from './mapLayers';
import { PAINT_CONTAINER, PAINT_PAD_RECT } from './paintContainer';
import {
  POZNAN_ACCESS,
  POZNAN_ACCESS_HALF_WIDTH,
  POZNAN_BOUNDS,
  POZNAN_GRAVEL,
  POZNAN_GRAVEL_FROM,
  POZNAN_HALF_WIDTH,
  POZNAN_LINE,
  POZNAN_N,
  POZNAN_PADDOCK,
  POZNAN_PIT_BUILDING,
  POZNAN_PIT_LANE,
  POZNAN_PIT_WIDTH,
  POZNAN_STAND,
  POZNAN_START,
  POZNAN_TOWER,
  poznanOffset,
} from './poznanTrack';
import {
  RACE_TRACK_ACCESS,
  RACE_TRACK_ACCESS_WIDTH,
  RACE_TRACK_LINES,
  RACE_TRACK_RUNWAY,
  TOR_KRZYWA_BUILDING,
  TOR_KRZYWA_RONDO,
} from './raceTrack';
import { S67, S67_LINKS, s67Offset, s67Section } from './s67';
import {
  ESTATE_POLYGON,
  SITE_BIKE_PATH,
  SITE_BIKE_PATH_WIDTH,
  SITE_BUILDINGS,
  SITE_FIELD,
  SITE_GATE_APRON,
  SITE_GATE_ROAD,
  SITE_GATE_ROAD_WIDTH,
  SITE_GREEN,
  SITE_ROAD,
  SITE_ROAD_WIDTH,
  SITE_SILOS,
  SITE_TRACK,
  SITE_WALL_LINES,
  WALL_THICKNESS,
} from './smardzowSite';

/** Map layers of the regions that exist today, derived from the same data the 3D world is built from */

interface Box {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}
const rect = (b: Box): MapPoint[] => [[b.xMin, b.zMin], [b.xMax, b.zMin], [b.xMax, b.zMax], [b.xMin, b.zMax]];
const circle = (x: number, z: number, r: number): MapPoint[] =>
  Array.from({ length: 12 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 6), z + r * Math.sin((i * Math.PI) / 6)] as const);

function registerSmardzow(): void {
  const bay = { xMin: -0.25, xMax: 24.25 };
  registerMapLayer({
    id: 'smardzow',
    features: {
      areas: [
        { kind: 'field', pts: SITE_FIELD },
        { kind: 'yard', pts: ESTATE_POLYGON },
        ...SITE_GREEN.map((g): MapArea => ({ kind: g.kind, pts: g.pts })),
        { kind: 'paved', pts: SITE_GATE_APRON },
        { kind: 'paved', pts: rect(PAINT_PAD_RECT) },
        {
          kind: 'gravel',
          pts: rect({ xMin: HALINA.GRAVEL_X_MIN, xMax: HALINA.GRAVEL_X_MAX, zMin: HALINA.GRAVEL_Z_MIN, zMax: HALINA.GRAVEL_Z_MAX }),
        },
      ],
      lines: [
        ...SITE_WALL_LINES.map((pts): MapLine => ({ kind: 'wall', width: WALL_THICKNESS, pts })),
        { kind: 'path', width: SITE_BIKE_PATH_WIDTH, pts: SITE_BIKE_PATH },
        { kind: 'dirt', width: 3.5, pts: SITE_TRACK },
        { kind: 'road', width: SITE_GATE_ROAD_WIDTH, pts: SITE_GATE_ROAD },
        { kind: 'road', width: SITE_ROAD_WIDTH, pts: SITE_ROAD },
      ],
      buildings: [
        ...SITE_BUILDINGS.map((b): MapBuilding => ({ pts: rect(b), height: b.wallHeight + b.ridgeHeight / 2 })),
        ...SITE_SILOS.map((s): MapBuilding => ({ pts: circle(s.x, s.z, s.r), height: s.h })),
        // Our hall and the rest of the long building it is a part of
        { pts: rect({ ...bay, zMin: RAMP_Z_MIN, zMax: 0 }), height: 6 },
        { pts: rect({ ...bay, zMin: HALL.WIDTH, zMax: RAMP_Z_MAX }), height: 6 },
        { pts: rect({ ...bay, zMin: 0, zMax: HALL.WIDTH }), height: 6.5, style: 'home' },
        {
          pts: rect({ xMin: HALINA.X_MIN, xMax: HALINA.X_MAX, zMin: HALINA.Z_MIN, zMax: HALINA.Z_MAX }),
          height: HALINA.HEIGHT,
          style: 'special',
        },
        {
          pts: rect({ ...PAINT_PAD_RECT, xMax: PAINT_CONTAINER.mouthX }),
          height: PAINT_CONTAINER.height,
          style: 'special',
        },
      ],
    },
  });
}

function registerTorKrzywa(): void {
  const b = TOR_KRZYWA_BUILDING;
  registerMapLayer({
    id: 'tor-krzywa',
    features: {
      areas: [{ kind: 'runway', pts: RACE_TRACK_RUNWAY }],
      lines: [
        { kind: 'road', width: RACE_TRACK_ACCESS_WIDTH, pts: RACE_TRACK_ACCESS },
        ...RACE_TRACK_LINES.map((l): MapLine => ({ kind: 'track', width: l.width, pts: l.pts })),
      ],
      buildings: [
        {
          pts: rect({ xMin: b.x - b.width / 2, xMax: b.x + b.width / 2, zMin: b.z - b.depth / 2, zMax: b.z + b.depth / 2 }),
          height: b.height,
          style: 'special',
        },
      ],
    },
  });
}

/** Gravel traps: a strip between the fixed inner edge and the varying outer one, per run of samples */
function poznanGravel(): MapArea[] {
  const out: MapArea[] = [];
  for (const [reach, side] of [[POZNAN_GRAVEL.right, 1], [POZNAN_GRAVEL.left, -1]] as const) {
    let inner: MapPoint[] = [];
    let outer: MapPoint[] = [];
    for (let i = 0; i <= POZNAN_N; i++) {
      if (i < POZNAN_N && reach[i] > 0) {
        inner.push(poznanOffset(i, side * POZNAN_GRAVEL_FROM));
        outer.push(poznanOffset(i, side * reach[i]));
      } else if (inner.length) {
        if (inner.length > 1) out.push({ kind: 'gravel', pts: [...inner, ...outer.reverse()] });
        inner = [];
        outer = [];
      }
    }
  }
  return out;
}

function registerTorPoznan(): void {
  const b = POZNAN_BOUNDS;
  registerMapLayer({
    id: 'tor-poznan',
    features: {
      areas: [
        { kind: 'grass', pts: rect({ xMin: b.X_MIN, xMax: b.X_MAX, zMin: b.Z_MIN, zMax: b.Z_MAX }) },
        { kind: 'paved', pts: rect(POZNAN_PADDOCK) },
        ...poznanGravel(),
      ],
      lines: [
        { kind: 'road', width: POZNAN_PIT_WIDTH, pts: POZNAN_PIT_LANE },
        { kind: 'road', width: POZNAN_ACCESS_HALF_WIDTH * 2, pts: POZNAN_ACCESS },
        {
          kind: 'track',
          width: POZNAN_HALF_WIDTH * 2,
          closed: true,
          pts: Array.from(POZNAN_LINE.x, (x, i) => [x, POZNAN_LINE.z[i]] as const),
        },
      ],
      buildings: [
        { pts: rect(POZNAN_PIT_BUILDING), height: 7, style: 'special' },
        { pts: rect(POZNAN_TOWER), height: 14, style: 'special' },
        { pts: rect(POZNAN_STAND), height: 8 },
      ],
    },
  });
}

/** Both carriageways plus the slip roads. Near Reja they widen and part, so the lines are cut where the width changes */
function registerS67(): void {
  const lines: MapLine[] = S67_LINKS.map((l) => ({ kind: 'road', width: l.half * 2, pts: l.pts }));
  for (const side of [1, -1]) {
    let run: { width: number; pts: MapPoint[] } | null = null;
    for (let i = 0; i < S67.length; i++) {
      const { inner, outer } = s67Section(i);
      const width = outer - inner;
      const p = s67Offset(i, (side * (inner + outer)) / 2);
      run?.pts.push(p);
      if (!run || Math.abs(run.width - width) > 0.05) {
        run = { width, pts: [p] };
        lines.push({ kind: 'road', ...run });
      }
    }
  }
  registerMapLayer({ id: 's67', features: { lines: lines.filter((l) => l.pts.length > 1) } });
}

let done = false;
export function registerBuiltInMapLayers(): void {
  if (done) return;
  done = true;
  registerSmardzow();
  registerTorKrzywa();
  registerTorPoznan();
  registerS67();
  registerMapPlace({ id: 'hall', name: 'Hala', x: HALL.LENGTH / 2, z: HALL.WIDTH / 2, icon: 'home', pinned: true });
  registerMapPlace({
    id: 'halina', name: 'Halina', x: (HALINA.X_MIN + HALINA.X_MAX) / 2, z: (HALINA.Z_MIN + HALINA.Z_MAX) / 2, icon: 'pin',
  });
  registerMapPlace({
    id: 'paint', name: 'Lakiernia', x: PAINT_CONTAINER.mouthX - PAINT_CONTAINER.length / 2, z: PAINT_CONTAINER.centerZ, icon: 'paint',
  });
  registerMapPlace({ id: 'tor-krzywa', name: 'Tor Krzywa', x: TOR_KRZYWA_RONDO.cx, z: TOR_KRZYWA_RONDO.cz, icon: 'flag' });
  for (const a of WORLD_AREAS) if (a.start) registerMapPlace({ id: a.id, name: a.name, ...a.start, icon: 'flag', travel: () => requestTripTo(a) });
  registerMapPlace({ id: 'tor-poznan', name: 'Tor Poznań', x: POZNAN_START.x, z: POZNAN_START.z, icon: 'flag' });
  const [x, z] = lonLatToHall(17.0322, 51.1097);
  registerMapPlace({ id: 'rynek', name: 'Wrocław, Rynek', x, z, icon: 'pin' });
}
