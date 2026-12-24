import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CameraMode, HALL } from '../types';
import { HALL_ELEVATION, RAMP_LENGTH, RAMP_SLOPE_RAD, RAMP_Z_MAX, RAMP_Z_MIN, YARD } from '../utils/geometry';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { GOKART_ACCESS, GOKART_PLAZA } from '../utils/kartLine';
import { RACE_TRACK_ACCESS, RACE_TRACK_ACCESS_WIDTH, RACE_TRACK_LINES, RACE_TRACK_RUNWAY } from '../utils/raceTrack';
import { flatPolygon, flatRibbon, mergeFlat } from '../utils/siteGeometry';
import {
  ESTATE_POLYGON,
  RoofStyle,
  SITE_BIKE_PATH,
  SITE_BIKE_PATH_WIDTH,
  SITE_BUILDINGS,
  SITE_FIELD,
  SITE_GATE,
  SITE_GATE_LEAF,
  SITE_GATE_APRON,
  SITE_GATE_ROAD,
  SITE_GATE_ROAD_WIDTH,
  SITE_GREEN,
  SITE_ROAD,
  SITE_ROAD_WIDTH,
  SITE_SILOS,
  SITE_TRACK,
  SITE_TREES,
  SITE_WALL_LINES,
  WALL_HEIGHT,
  WALL_THICKNESS,
} from '../utils/smardzowSite';
import {
  createAsphaltRoadTextures,
  createGrassTextures,
  createPavingStoneTextures,
  createYardConcreteTextures,
  getCorrugatedMetalTextures,
} from '../utils/textures';
import { PaintContainerModel } from './objects/PaintContainer';
import { SpriteLabel } from './ui/SpriteLabel';
import { registerWeatherMaterials } from './WeatherEffects';

interface ExteriorYardProps {
  showLabels: boolean;
  cameraMode: CameraMode;
  onBackgroundClick: () => void;
}

const CROWN_GEOMETRY = new THREE.IcosahedronGeometry(1, 1);
const CROWN_MATERIAL = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 });

/** Side of the squares the crowns are grouped by (m) */
const GROVE = 90;

/**
 * Instanced layered deciduous trees & bushes. The crowns are nearly all of their triangles, so they come in groves:
 * those out of view, or out of the sun's shadow map, are skipped. Trunks and contact shadows are one draw call each.
 */
const InstancedYardTrees: React.FC<{
  trees: Array<{ pos: [number, number, number]; scale: number; shade: string }>;
}> = React.memo(({ trees }) => {
  const shadowRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRefs = useRef<Array<THREE.InstancedMesh | null>>([]);
  const groves = useMemo(() => {
    const byCell = new Map<string, typeof trees>();
    for (const t of trees) {
      const key = `${Math.floor(t.pos[0] / GROVE)},${Math.floor(t.pos[2] / GROVE)}`;
      const list = byCell.get(key);
      if (list) list.push(t);
      else byCell.set(key, [t]);
    }
    return [...byCell.values()];
  }, [trees]);

  useEffect(() => {
    const shadow = shadowRef.current;
    const trunk = trunkRef.current;
    if (!shadow || !trunk) return;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    trees.forEach((t, i) => {
      const [x, y, z] = t.pos;
      const s = t.scale;

      // Contact shadow sits just above the highest ground layer (concrete -0.03, lawns -0.02, track -0.012)
      dummy.position.set(x, y + 0.004, z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      shadow.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, y + 1.35 * s, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunk.setMatrixAt(i, dummy.matrix);
    });

    const plant = (canopy: THREE.InstancedMesh, t: (typeof trees)[number], i: number) => {
      const [x, y, z] = t.pos;
      const s = t.scale;
      const lobes: Array<[number, number, number, number, string]> = [
        [0, 3.65, 0, 1.55, t.shade],
        [0.85, 3.15, 0.5, 1.05, '#4b7b3f'],
        [-0.75, 3.25, -0.45, 1.02, '#31592a'],
        [-0.2, 4.25, 0.15, 0.95, '#568747'],
      ];
      lobes.forEach(([ox, oy, oz, r, hex], li) => {
        dummy.position.set(x + ox * s, y + oy * s, z + oz * s);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(r * s, r * s, r * s);
        dummy.updateMatrix();
        canopy.setMatrixAt(i * 4 + li, dummy.matrix);
        canopy.setColorAt(i * 4 + li, color.set(hex));
      });
    };
    groves.forEach((grove, g) => {
      const canopy = canopyRefs.current[g];
      if (!canopy) return;
      grove.forEach((t, i) => plant(canopy, t, i));
      canopy.instanceMatrix.needsUpdate = true;
      if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
      canopy.computeBoundingSphere();
    });

    shadow.instanceMatrix.needsUpdate = true;
    trunk.instanceMatrix.needsUpdate = true;
  }, [trees, groves]);

  return (
    <group>
      <instancedMesh ref={shadowRef} args={[undefined, undefined, trees.length]}>
        <circleGeometry args={[1.9, 10]} />
        <meshBasicMaterial color="#1a2e16" transparent opacity={0.28} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, trees.length]} castShadow>
        <cylinderGeometry args={[0.15, 0.25, 2.75, 6]} />
        <meshStandardMaterial color="#59422e" roughness={0.95} />
      </instancedMesh>
      {groves.map((grove, g) => (
        <instancedMesh
          key={g}
          ref={(m) => { canopyRefs.current[g] = m; }}
          args={[CROWN_GEOMETRY, CROWN_MATERIAL, grove.length * 4]}
          castShadow
          receiveShadow
        />
      ))}
    </group>
  );
});

interface NeighborHallDef {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  wallHeight: number;
  ridgeHeight: number;
  ridgeAlong: 'x' | 'z';
  roof?: RoofStyle;
  wallColor: string;
  roofColor: string;
  /** Base Y elevation (0 for elevated southern building pad, -HALL_ELEVATION for yard level) */
  baseY: number;
  flushZMin?: boolean;
  flushZMax?: boolean;
}

/**
 * Our own long building's neighbouring bays (elevated +80 cm with our hall) followed by every real
 * Smardzów estate building from OSM (compass: -X = North, +X = South, -Z = East, +Z = West).
 * Our hall (X: 0..24.0, Z: 0..14.5) is the 2nd bay from the western end of the 91 m long building.
 */
const NEIGHBOR_HALLS: NeighborHallDef[] = [
  // 1a. Western end bay of our own 24 m deep dark-grey hall (elevated +80 cm with our hall)
  { xMin: -0.25, xMax: 24.25, zMin: 14.78, zMax: RAMP_Z_MAX, wallHeight: HALL.HEIGHT, ridgeHeight: 2.0, ridgeAlong: 'z', baseY: 0, flushZMin: true, wallColor: '#cfd5dc', roofColor: '#4d535c' },
  // 1b. Eastern continuation of our own 24 m deep dark-grey hall (elevated +80 cm with our hall)
  { xMin: -0.25, xMax: 24.25, zMin: RAMP_Z_MIN, zMax: -0.28, wallHeight: HALL.HEIGHT, ridgeHeight: 2.0, ridgeAlong: 'z', baseY: 0, flushZMax: true, wallColor: '#cfd5dc', roofColor: '#4d535c' },
  // 2. All other estate buildings at yard level
  ...SITE_BUILDINGS.map((b) => ({ ...b, baseY: -HALL_ELEVATION })),
];

/** Clear width of the concrete lane between the foot of our ramp and the NE hall's south facade */
const ACCESS_LANE_WIDTH =
  -RAMP_LENGTH - Math.max(...SITE_BUILDINGS.filter((b) => b.name.startsWith('Hala NE')).map((b) => b.xMax));

export const ExteriorYard: React.FC<ExteriorYardProps> = React.memo(({
  showLabels,
  cameraMode,
  onBackgroundClick,
}) => {
  const yardConcreteWide = useMemo(() => createYardConcreteTextures(4, 18), []);
  const yardConcretePlaza = useMemo(() => createYardConcreteTextures(6, 16), []);
  const yardConcreteStrip = useMemo(() => createYardConcreteTextures(16, 3), []);
  const yardConcreteConnector = useMemo(() => createYardConcreteTextures(2, 8), []);
  const yardConcreteCourtyard = useMemo(() => createYardConcreteTextures(14, 7), []);
  const pavingTex = useMemo(() => createPavingStoneTextures(2, 10), []);
  const grassTex = useMemo(() => createGrassTextures(115, 160), []);
  const neighborWallTex = useMemo(() => getCorrugatedMetalTextures(14, 1), []);
  const neighborRoofTex = useMemo(() => getCorrugatedMetalTextures(18, 4), []);

  const normalScales = useMemo(
    () => ({
      concrete: new THREE.Vector2(0.85, 0.85),
      paving: new THREE.Vector2(1.15, 1.15),
      grass: new THREE.Vector2(0.95, 0.95),
      asphalt: new THREE.Vector2(1.05, 1.05),
      corrugated: new THREE.Vector2(0.95, 0.95),
    }),
    []
  );

  // Shared materials across exterior concrete, paving, and merged neighbor halls
  const materials = useMemo(() => {
    const makeConc = (tex: typeof yardConcreteWide, color = '#e2e5e0', roughness = 0.94) =>
      new THREE.MeshStandardMaterial({
        map: tex.map,
        normalMap: tex.normalMap,
        normalScale: normalScales.concrete,
        roughnessMap: tex.roughnessMap,
        roughness,
        color,
      });

    return {
      concWide: makeConc(yardConcreteWide),
      concPlaza: makeConc(yardConcretePlaza),
      concConnector: makeConc(yardConcreteConnector),
      concStrip: makeConc(yardConcreteStrip),
      concEntrance: makeConc(yardConcreteStrip, '#dcdfda', 0.95),
      concCourtyard: makeConc(yardConcreteCourtyard, '#d6d8d4', 0.96),
      paving: new THREE.MeshStandardMaterial({
        map: pavingTex.map,
        normalMap: pavingTex.normalMap,
        normalScale: normalScales.paving,
        roughnessMap: pavingTex.roughnessMap,
        roughness: 0.96,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      neighborWall: new THREE.MeshStandardMaterial({
        map: neighborWallTex.map,
        normalMap: neighborWallTex.normalMap,
        normalScale: normalScales.corrugated,
        roughnessMap: neighborWallTex.roughnessMap,
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.14,
      }),
      neighborRoof: new THREE.MeshStandardMaterial({
        map: neighborRoofTex.map,
        normalMap: neighborRoofTex.normalMap,
        normalScale: normalScales.corrugated,
        roughnessMap: neighborRoofTex.roughnessMap,
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.85,
        metalness: 0.26,
      }),
      detailsVC: new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.2,
      }),
    };
  }, [
    yardConcreteWide,
    yardConcretePlaza,
    yardConcreteConnector,
    yardConcreteStrip,
    yardConcreteCourtyard,
    pavingTex,
    neighborWallTex,
    neighborRoofTex,
    normalScales,
  ]);

  // Site ground-cover materials: world-space UVs (repeat 1) so one merged mesh per material covers the whole estate
  const siteMats = useMemo(() => {
    const conc = createYardConcreteTextures(1, 1);
    const grass = createGrassTextures(1, 1);
    const asphalt = createAsphaltRoadTextures(1);
    return {
      concrete: new THREE.MeshStandardMaterial({
        map: conc.map,
        normalMap: conc.normalMap,
        normalScale: normalScales.concrete,
        roughnessMap: conc.roughnessMap,
        roughness: 0.95,
        color: '#dfe2dd',
      }),
      green: new THREE.MeshStandardMaterial({
        map: grass.map,
        normalMap: grass.normalMap,
        normalScale: normalScales.grass,
        roughnessMap: grass.roughnessMap,
        roughness: 0.98,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
      asphalt: new THREE.MeshStandardMaterial({
        map: asphalt.map,
        normalMap: asphalt.normalMap,
        normalScale: normalScales.asphalt,
        roughnessMap: asphalt.roughnessMap,
        roughness: 0.96,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    };
  }, [normalScales]);

  // Weather: wet / snowy look for outdoor ground and neighbour roofs (WeatherEffects.tsx)
  useEffect(
    () =>
      registerWeatherMaterials({
        ground: [
          materials.concWide,
          materials.concPlaza,
          materials.concConnector,
          materials.concStrip,
          materials.concEntrance,
          materials.concCourtyard,
          materials.paving,
          siteMats.concrete,
          siteMats.asphalt,
        ],
        grass: [siteMats.green],
        roof: [materials.neighborRoof],
      }),
    [materials, siteMats]
  );

  // Whole-estate ground cover in 3 draw calls: concrete yard, grass/scrub/dirt, asphalt road & paths
  const siteGround = useMemo(() => {
    const concrete = mergeFlat([
      flatPolygon(ESTATE_POLYGON, -0.03, 5),
      flatPolygon(SITE_GATE_APRON, -0.03, 5),
      flatRibbon(SITE_GATE_ROAD, SITE_GATE_ROAD_WIDTH, -0.031, 5),
      // Old airfield runway slab under the race track
      flatPolygon(RACE_TRACK_RUNWAY, -0.13, 5),
    ]);
    const tint = { grass: '#ffffff', scrub: '#c2b083', dirt: '#b39a76' } as const;
    const green = mergeFlat([
      ...SITE_GREEN.map((g) => flatPolygon(g.pts, -0.02, 6, tint[g.kind])),
      flatRibbon(SITE_TRACK, 3.6, -0.012, 6, '#a48e6c'),
    ]);
    const asphalt = mergeFlat([
      flatRibbon(SITE_ROAD, SITE_ROAD_WIDTH, -0.06, 14, '#ffffff', 'strip'),
      flatRibbon(SITE_BIKE_PATH, SITE_BIKE_PATH_WIDTH, -0.065, 10, '#c9c9c9', 'strip'),
      // Race track (Tor Krzywa layout), far from the camera, so layers sit >= 2 cm apart (depth precision
      // at ~200 m is ~2 cm): runway slab -0.13 < skid-pad -0.11 < shortcuts -0.09 < access -0.08 < main loop -0.07
      ...RACE_TRACK_LINES.map((l) =>
        flatRibbon(l.pts, l.width, l.width > 12 ? -0.11 : l.width < 9 ? -0.09 : -0.07, 12, '#e4e4e4', 'plain')
      ),
      // Kart track beside the runway: its plaza and the way there (the track itself is in GokartTrack.tsx)
      flatPolygon(GOKART_PLAZA, -0.11, 12, '#8d8f92'),
      flatRibbon(GOKART_ACCESS, 5, -0.09, 12, '#d6d6d6', 'strip'),
      flatRibbon(RACE_TRACK_ACCESS, RACE_TRACK_ACCESS_WIDTH, -0.08, 12, '#d6d6d6', 'strip'),
    ]);
    const field = flatPolygon(SITE_FIELD, -0.15, 8);
    return { concrete, green, asphalt, field };
  }, []);

  // Collapse all neighbor halls, curbs, dock doors, gate posts, parking lines & floodlight into just 4 draw calls!
  const mergedGeoms = useMemo(() => {
    const walls = new MergedGeometryBuilder({ vertexColors: true, keepUv: true });
    const roofs = new MergedGeometryBuilder({ vertexColors: true, keepUv: true });
    const details = new MergedGeometryBuilder();
    const markings = new MergedGeometryBuilder({ vertexColors: false, keepUv: false });

    for (const h of NEIGHBOR_HALLS) {
      const w = h.xMax - h.xMin;
      const d = h.zMax - h.zMin;
      const cx = (h.xMin + h.xMax) / 2;
      const cz = (h.zMin + h.zMax) / 2;
      const halfSpan = h.ridgeAlong === 'x' ? d / 2 : w / 2;
      const slopeLen = Math.hypot(halfSpan + 0.25, h.ridgeHeight);
      const slopeAngle = Math.atan2(h.ridgeHeight, halfSpan);
      const y0 = h.baseY;
      const roofCenterY = y0 + h.wallHeight + h.ridgeHeight / 2;
      const overZMin = h.flushZMin ? 0 : 0.2;
      const overZMax = h.flushZMax ? 0 : 0.2;
      const roofLenZ = d + overZMin + overZMax;
      const roofOffsetZ = (overZMax - overZMin) / 2;
      const plinthOverZMin = h.flushZMin ? 0 : 0.04;
      const plinthOverZMax = h.flushZMax ? 0 : 0.04;
      const plinthLenZ = d + plinthOverZMin + plinthOverZMax;
      const plinthOffsetZ = (plinthOverZMax - plinthOverZMin) / 2;

      walls.addBox(w, h.wallHeight, d, cx, y0 + h.wallHeight / 2, cz, h.wallColor);
      details.addBox(w + 0.08, 0.28, plinthLenZ, cx, y0 + 0.14, cz + plinthOffsetZ, '#8f969e');

      if (h.roof === 'segmented') {
        // Row of small transverse gables repeating along the long axis (striped roofs on the satellite photo)
        const along = h.ridgeAlong === 'x' ? w : d;
        const across = h.ridgeAlong === 'x' ? d : w;
        const n = Math.max(1, Math.round(along / 4.4));
        const seg = along / n;
        const segSlopeLen = Math.hypot(seg / 2, h.ridgeHeight) + 0.04;
        const segAngle = Math.atan2(h.ridgeHeight, seg / 2);
        const start = (h.ridgeAlong === 'x' ? h.xMin : h.zMin) + seg / 2;
        for (let i = 0; i < n; i++) {
          const c = start + i * seg;
          if (h.ridgeAlong === 'x') {
            roofs.addBox(segSlopeLen, 0.12, across + 0.3, c - seg / 4, roofCenterY, cz, h.roofColor, 0, 0, segAngle);
            roofs.addBox(segSlopeLen, 0.12, across + 0.3, c + seg / 4, roofCenterY, cz, h.roofColor, 0, 0, -segAngle);
          } else {
            roofs.addBox(across + 0.3, 0.12, segSlopeLen, cx, roofCenterY, c - seg / 4, h.roofColor, -segAngle, 0, 0);
            roofs.addBox(across + 0.3, 0.12, segSlopeLen, cx, roofCenterY, c + seg / 4, h.roofColor, segAngle, 0, 0);
          }
        }
      } else if (h.ridgeAlong === 'x') {
        roofs.addBox(w + 0.4, 0.14, slopeLen, cx, roofCenterY, cz - halfSpan / 2, h.roofColor, -slopeAngle, 0, 0);
        roofs.addBox(w + 0.4, 0.14, slopeLen, cx, roofCenterY, cz + halfSpan / 2, h.roofColor, slopeAngle, 0, 0);
        details.addBox(w + 0.44, 0.12, 0.24, cx, y0 + h.wallHeight + h.ridgeHeight + 0.04, cz, '#3c424a');
      } else {
        roofs.addBox(slopeLen, 0.14, roofLenZ, cx - halfSpan / 2, roofCenterY, cz + roofOffsetZ, h.roofColor, 0, 0, slopeAngle);
        roofs.addBox(slopeLen, 0.14, roofLenZ, cx + halfSpan / 2, roofCenterY, cz + roofOffsetZ, h.roofColor, 0, 0, -slopeAngle);
        details.addBox(0.24, 0.12, roofLenZ + 0.04, cx, y0 + h.wallHeight + h.ridgeHeight + 0.04, cz + roofOffsetZ, '#3c424a');
      }
    }

    // Elevated +50 cm concrete foundation pad under the entire southern building (our hall + west & east bays)
    const padZLen = RAMP_Z_MAX - RAMP_Z_MIN;
    const padZCenter = (RAMP_Z_MIN + RAMP_Z_MAX) / 2;
    details.addBox(24.6, HALL_ELEVATION, padZLen + 0.1, 12.0, -HALL_ELEVATION / 2 - 0.01, padZCenter, '#8f969e');

    // Linear drainage channel (odwodnienie liniowe) along the bottom edge of the 5.8 m ramp (X = -5.8)
    details.addBox(0.22, 0.04, padZLen, -RAMP_LENGTH, -HALL_ELEVATION + 0.01, padZCenter, '#475569');

    // Industrial roller doors on north facade of western end bay & eastern continuation (at elevated Y = 0)
    for (const dz of [22.1, -10, -24, -38, -49, -57]) {
      details.addBox(0.08, 3.3, 3.4, -0.28, 1.65, dz, '#6b7280');
    }
    // Industrial dock doors on west facade of the large 40x37 m NE hall (at yard level Y = -0.5)
    for (const dx of [-43, -33, -23]) {
      details.addBox(3.4, 3.5, 0.08, dx, -HALL_ELEVATION + 1.75, -13.46, '#d8dde4');
    }

    // Precast concrete perimeter wall: one panel run per segment + posts every ~2.5 m (yard level)
    const wallY = -HALL_ELEVATION + WALL_HEIGHT / 2;
    for (const line of SITE_WALL_LINES) {
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, az] = line[i];
        const [bx, bz] = line[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const ry = -Math.atan2(bz - az, bx - ax);
        details.addBox(len + 0.1, WALL_HEIGHT, WALL_THICKNESS, (ax + bx) / 2, wallY, (az + bz) / 2, '#a3a8ad', 0, ry, 0);
        const posts = Math.max(1, Math.round(len / 2.5));
        for (let k = 0; k <= posts; k++) {
          const t = k / posts;
          details.addBox(0.3, WALL_HEIGHT + 0.12, WALL_THICKNESS + 0.12, ax + (bx - ax) * t, wallY + 0.06, az + (bz - az) * t, '#8d9298', 0, ry, 0);
        }
      }
    }

    // Main entrance gate: steel posts either side of the opening + open sliding gate leaf parked along the wall
    details.addBox(0.3, 2.6, 0.3, SITE_GATE.x, -HALL_ELEVATION + 1.3, SITE_GATE.zMin, '#334155');
    details.addBox(0.3, 2.6, 0.3, SITE_GATE.x, -HALL_ELEVATION + 1.3, SITE_GATE.zMax, '#334155');
    details.addBox(
      SITE_GATE_LEAF.xMax - SITE_GATE_LEAF.xMin,
      SITE_GATE_LEAF.height,
      SITE_GATE_LEAF.zMax - SITE_GATE_LEAF.zMin,
      (SITE_GATE_LEAF.xMin + SITE_GATE_LEAF.xMax) / 2,
      -HALL_ELEVATION + 0.1 + SITE_GATE_LEAF.height / 2,
      (SITE_GATE_LEAF.zMin + SITE_GATE_LEAF.zMax) / 2,
      '#475569'
    );

    // Silos and round tanks: cylinder body + conical cap
    for (const silo of SITE_SILOS) {
      details.addCylinder(silo.r, silo.r, silo.h, 18, silo.x, -HALL_ELEVATION + silo.h / 2, silo.z, '#c3c8cd');
      details.addCylinder(0.25, silo.r + 0.08, silo.r * 0.45, 18, silo.x, -HALL_ELEVATION + silo.h + silo.r * 0.225, silo.z, '#9aa1a8');
    }

    // Exterior floodlight housing above our gate (hall level)
    details.addBox(0.16, 0.14, 0.36, -0.3, 3.45, 7.25, '#1e293b');

    // White outdoor parking lines on the flat north concrete lane just past the 3.0 m ramp
    const lineMidX = -(RAMP_LENGTH + 2.5);
    const lineMidY = -HALL_ELEVATION + 0.012;
    for (const pz of [-2.0, -5.0, -8.0, -11.0, -14.0]) {
      markings.addPlane(4.6, 0.12, lineMidX, lineMidY, pz, undefined, -Math.PI / 2, 0, 0);
    }

    // Solid wedge geometry for the 5.8 m concrete ramp (podjazd) spanning full building length Z = -55.5..29.5
    const rampShape = new THREE.Shape();
    rampShape.moveTo(-RAMP_LENGTH, -HALL_ELEVATION);
    rampShape.lineTo(0, -0.006);
    rampShape.lineTo(0, -HALL_ELEVATION);
    rampShape.closePath();
    const rampWedgeGeom = new THREE.ExtrudeGeometry(rampShape, {
      depth: padZLen,
      bevelEnabled: false,
    });
    rampWedgeGeom.translate(0, 0, RAMP_Z_MIN);

    return {
      neighborWallsGeom: walls.build(),
      neighborRoofsGeom: roofs.build(),
      detailsGeom: details.build(),
      parkingLinesGeom: markings.build(),
      rampWedgeGeom,
    };
  }, []);

  return (
    <group name="exterior-yard">
      <PaintContainerModel cameraMode={cameraMode} />

      {/* === SURROUNDING YARD AT -50 cm BELOW OUR ELEVATED HALL FLOOR === */}
      <group position={[0, -HALL_ELEVATION, 0]}>
        {/* === BASE MEADOW AROUND THE ESTATE (fields, verges, land beyond the wall) === */}
        <mesh
          name="site-meadow"
          position={[10.0, -0.18, -95.0]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
          onClick={(e) => {
            e.stopPropagation();
            onBackgroundClick();
          }}
        >
          <planeGeometry args={[620, 850]} />
          <meshStandardMaterial
            map={grassTex.map}
            normalMap={grassTex.normalMap}
            normalScale={normalScales.grass}
            roughnessMap={grassTex.roughnessMap}
            roughness={0.98}
            // Pushed back in depth (scales with distance) so field, runway & yard never z-fight with it from far away
            polygonOffset
            polygonOffsetFactor={4}
            polygonOffsetUnits={8}
          />
        </mesh>

        {/* Tilled field south of the road-side tree row */}
        <mesh name="site-meadow" geometry={siteGround.field} receiveShadow>
          <meshStandardMaterial color="#5c5848" roughness={0.97} polygonOffset polygonOffsetFactor={2} polygonOffsetUnits={4} />
        </mesh>

        {/* === WALLED ESTATE GROUND (OSM + satellite): concrete yard, lawns/scrub/dirt track, asphalt road & cycle path === */}
        <mesh geometry={siteGround.concrete} material={siteMats.concrete} receiveShadow />
        <mesh geometry={siteGround.green} material={siteMats.green} receiveShadow />
        <mesh geometry={siteGround.asphalt} material={siteMats.asphalt} receiveShadow />

        {/* Instanced trees (3 draw calls total) */}
        <InstancedYardTrees trees={SITE_TREES} />
      </group>

      {/* === 5.8 m CONCRETE RAMP (PODJAZD +50 cm) ACROSS ENTIRE LENGTH OF SOUTHERN BUILDING === */}
      {/* Solid extruded concrete wedge (closes side cheeks at Z = -55.5 and Z = 29.5 cleanly) */}
      <mesh geometry={mergedGeoms.rampWedgeGeom} castShadow receiveShadow>
        <meshStandardMaterial color="#b9bec4" roughness={0.92} />
      </mesh>
      {/* Textured sloped concrete top deck matching the yard concrete PBR material */}
      <mesh
        position={[-RAMP_LENGTH / 2, -HALL_ELEVATION / 2 + 0.002, (RAMP_Z_MIN + RAMP_Z_MAX) / 2]}
        rotation={[-Math.PI / 2, -RAMP_SLOPE_RAD, 0]}
        material={materials.concWide}
        receiveShadow
      >
        <planeGeometry args={[Math.hypot(RAMP_LENGTH, HALL_ELEVATION), RAMP_Z_MAX - RAMP_Z_MIN]} />
      </mesh>

      {/* Gate concrete threshold strip flush with hall floor (Y = 0) */}
      <mesh position={[-0.25, -0.006, 7.25]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[0.55, 3.3]} />
        <meshStandardMaterial color="#9ea4ab" roughness={0.75} />
      </mesh>

      {/* Merged outdoor parking stall lines on the ramp (1 draw call) */}
      <mesh geometry={mergedGeoms.parkingLinesGeom}>
        <meshBasicMaterial color="#ffffff" transparent opacity={0.72} />
      </mesh>

      {/* === ALL 7 NEIGHBORING HALLS + ELEVATED +50 cm PAD + CURBS + DOORS MERGED INTO 3 DRAW CALLS === */}
      <mesh geometry={mergedGeoms.neighborWallsGeom} material={materials.neighborWall} castShadow receiveShadow />
      <mesh geometry={mergedGeoms.neighborRoofsGeom} material={materials.neighborRoof} castShadow receiveShadow />
      <mesh geometry={mergedGeoms.detailsGeom} material={materials.detailsVC} receiveShadow />

      {/* Exterior LED floodlight emitter */}
      <mesh position={[-0.385, 3.43, 7.25]}>
        <boxGeometry args={[0.02, 0.1, 0.3]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive="#fef9c3"
          emissiveIntensity={1.9}
          toneMapped={false}
        />
      </mesh>

      {/* Our hall's exterior gable roof (visible only in walkthrough, spans seamlessly between west & east neighbor roofs) */}
      {cameraMode === 'walkthrough' && (
        <group position={[HALL.LENGTH / 2, HALL.HEIGHT, HALL.WIDTH / 2]}>
          <mesh
            position={[-HALL.LENGTH / 4, 1.0, 0]}
            rotation={[0, 0, Math.atan2(2.0, HALL.LENGTH / 2)]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[Math.hypot(HALL.LENGTH / 2 + 0.35, 2.0), 0.14, HALL.WIDTH + 0.56]} />
            <meshStandardMaterial
              map={neighborRoofTex.map}
              normalMap={neighborRoofTex.normalMap}
              normalScale={normalScales.corrugated}
              roughnessMap={neighborRoofTex.roughnessMap}
              color="#4d535c"
              roughness={0.82}
              metalness={0.28}
            />
          </mesh>
          <mesh
            position={[HALL.LENGTH / 4, 1.0, 0]}
            rotation={[0, 0, -Math.atan2(2.0, HALL.LENGTH / 2)]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[Math.hypot(HALL.LENGTH / 2 + 0.35, 2.0), 0.14, HALL.WIDTH + 0.56]} />
            <meshStandardMaterial
              map={neighborRoofTex.map}
              normalMap={neighborRoofTex.normalMap}
              normalScale={normalScales.corrugated}
              roughnessMap={neighborRoofTex.roughnessMap}
              color="#4d535c"
              roughness={0.82}
              metalness={0.28}
            />
          </mesh>
          <mesh position={[0, 2.04, 0]}>
            <boxGeometry args={[0.28, 0.14, HALL.WIDTH + 0.58]} />
            <meshStandardMaterial color="#373c44" roughness={0.6} metalness={0.35} />
          </mesh>
        </group>
      )}

      {/* Zero-DOM GPU exterior yard labels */}
      {showLabels && cameraMode !== 'walkthrough' && (
        <group>
          <SpriteLabel
            position={[-1.6, 0.25, 7.25]}
            text="PODJAZD (+80 cm)"
            subtext="dł. 3,0 m • 26,7%"
            variant="zone-yard"
            height={0.55}
          />
          <SpriteLabel
            position={[-7.5, -HALL_ELEVATION + 0.35, 56.5]}
            text="PLAC MANEWROWY"
            subtext={YARD.COORDS_LABEL}
            variant="zone-yard"
            height={0.6}
          />
          <SpriteLabel
            position={[RACE_TRACK_ACCESS[1][0] - 4, -HALL_ELEVATION + 0.4, RACE_TRACK_ACCESS[1][1] + 8]}
            text="TOR"
            subtext="układ jak Tor Krzywa"
            variant="zone-yard"
            height={0.6}
          />
          <SpriteLabel
            position={[SITE_GATE.x + 6, -HALL_ELEVATION + 0.35, (SITE_GATE.zMin + SITE_GATE.zMax) / 2]}
            text="BRAMA WJAZDOWA"
            subtext="ul. Mikołaja Reja"
            variant="zone-yard"
            height={0.55}
          />
          <SpriteLabel
            position={[-8.5, -HALL_ELEVATION + 0.35, -18.0]}
            text="DROGA DOJAZDOWA"
            subtext={`${ACCESS_LANE_WIDTH.toFixed(1).replace('.', ',')} m za podjazdem`}
            variant="zone-yard"
            height={0.55}
          />
        </group>
      )}
    </group>
  );
});
