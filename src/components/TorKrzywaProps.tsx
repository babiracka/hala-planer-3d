import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { MergedGeometryBuilder } from '../utils/meshMerge';
import { HALL_ELEVATION } from '../utils/geometry';
import {
  getTorKrzywaKerbStrips,
  isClearOfTorKrzywaAsphalt,
  RACE_TRACK_LINES,
  TOR_KRZYWA_BUILDING,
  TOR_KRZYWA_ENTRY_CHUTE,
  TOR_KRZYWA_FINISH_LINE,
} from '../utils/raceTrack';

/**
 * Adds a crisp red-white striped traffic cone (black rubber base + alternating red/white frustums).
 */
function addCone(b: MergedGeometryBuilder, x: number, y0: number, z: number): void {
  b.addBox(0.36, 0.04, 0.36, x, y0 + 0.02, z, '#18181b');
  b.addCylinder(0.11, 0.145, 0.17, 7, x, y0 + 0.125, z, '#ef4444');
  b.addCylinder(0.075, 0.11, 0.15, 7, x, y0 + 0.285, z, '#f8fafc');
  b.addCylinder(0.035, 0.075, 0.18, 7, x, y0 + 0.45, z, '#ef4444');
}

/**
 * Adds a 200L motorsport plastic/steel barrel (beczka) with white/red high-vis band,
 * matching the barrels lining Tor Krzywa's corners and closed shortcut mouths.
 */
function addBarrel(
  b: MergedGeometryBuilder,
  x: number,
  y0: number,
  z: number,
  color: '#1d4ed8' | '#dc2626' | '#e2e8f0' = '#1d4ed8'
): void {
  b.addCylinder(0.3, 0.3, 0.88, 10, x, y0 + 0.44, z, color);
  // Reflective center band & top/bottom rolling hoops
  b.addCylinder(0.312, 0.312, 0.14, 10, x, y0 + 0.46, z, color === '#e2e8f0' ? '#dc2626' : '#f8fafc');
  b.addCylinder(0.308, 0.308, 0.045, 10, x, y0 + 0.86, z, '#111827');
  b.addCylinder(0.308, 0.308, 0.045, 10, x, y0 + 0.03, z, '#111827');
}

/**
 * Adds a stacked pair of black motorsport tires at (x, y0, z).
 */
function addTireStack(b: MergedGeometryBuilder, x: number, y0: number, z: number, stacks = 2): void {
  for (let s = 0; s < stacks; s++) {
    const cy = y0 + 0.16 + s * 0.31;
    b.addCylinder(0.36, 0.36, 0.29, 8, x, cy, z, s % 2 === 0 ? '#181b20' : '#22262e');
  }
}

/**
 * Adds a realistic stepped/beveled FIA-style raised kerb block (tarka):
 * - Low sloped apron on the asphalt side (y + 0.035 m)
 * - Raised main rumble crown (y + 0.095 m, visibly elevated above the track surface)
 * - Subtle dark groove divider between alternating red & white blocks
 */
function addRealisticKerbBlock(
  b: MergedGeometryBuilder,
  cx: number,
  y0: number,
  cz: number,
  width: number,
  length: number,
  rotY: number,
  isRed: boolean
): void {
  const mainCol = isRed ? '#d92626' : '#f1f5f9';
  const bevelCol = isRed ? '#b91c1c' : '#cbd5e1';
  // Main raised concrete kerb body (protrudes ~9 cm above track asphalt)
  b.addBox(width * 0.72, 0.092, length * 0.94, cx, y0 + 0.046, cz, mainCol, 0, rotY, 0);
  // Wider base skirt giving a beveled/sloped ramp edge on both sides
  b.addBox(width * 1.04, 0.042, length * 0.98, cx, y0 + 0.021, cz, bevelCol, 0, rotY, 0);
  // Tactile sawtooth rib crest on top of each block
  b.addBox(width * 0.52, 0.024, length * 0.42, cx, y0 + 0.102, cz, mainCol, 0, rotY, 0);
}

/**
 * Adds a continuous segmented tire-wall barrier along a 2D line from (x0, z0) to (x1, z1).
 */
function addTireWallLine(
  b: MergedGeometryBuilder,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y0: number,
  withConcreteFront = false
): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const rotY = Math.atan2(dx, dz);
  const mx = (x0 + x1) * 0.5;
  const mz = (z0 + z1) * 0.5;

  b.addBox(0.72, 0.36, len, mx, y0 + 0.18, mz, '#171a1f', 0, rotY, 0);
  b.addBox(0.68, 0.36, len, mx, y0 + 0.54, mz, '#20242c', 0, rotY, 0);

  const steps = Math.max(2, Math.floor(len / 2.2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x0 + dx * t;
    const pz = z0 + dz * t;
    b.addCylinder(0.36, 0.36, 0.14, 7, px, y0 + 0.78, pz, '#15181d');
    if (withConcreteFront) {
      const nx = -dz / len;
      const nz = dx / len;
      b.addBox(0.55, 0.72, 0.85, px + nx * 0.72, y0 + 0.36, pz + nz * 0.72, '#8b929a', 0, rotY, 0);
    }
  }
}

/**
 * Tor Krzywa track infrastructure & props:
 * - Raised 3D beveled FIA kerbs (tarki) synced 1:1 with Surface.Kerb physics & rumble audio
 * - Motorsport barrels (beczki) & red-white cones (pachołki) strictly OFF the driving asphalt
 * - Continuous right-side runway tire wall, paddock tire/concrete barriers & outer corner tire stacks
 * - 2-storey black organizer building with checkered roof terrace + 5 tall Tor Krzywa flagpoles
 * - White slip plate (płyta poślizgowa) & red Start/Finish timing stripe across the roundabout
 */
export const TorKrzywaProps: React.FC = React.memo(() => {
  const { solidGeom, flatGeom } = useMemo(() => {
    const b = new MergedGeometryBuilder({ vertexColors: true, keepUv: false });
    const flat = new MergedGeometryBuilder({ vertexColors: true, keepUv: false });
    const y0 = -HALL_ELEVATION - 0.05; // Flush with Tor Krzywa track asphalt level

    // 1. REALISTIC RAISED BEVELED FIA KERBS (TARKI) FROM SHARED SINGLE SOURCE OF TRUTH
    const kerbStrips = getTorKrzywaKerbStrips();
    let stripeCounter = 0;
    const targetBlockLen = 1.55;

    for (const strip of kerbStrips) {
      const pts = strip.pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 0.25) continue;
        const rotY = Math.atan2(dx, dz);
        const count = Math.max(1, Math.round(segLen / targetBlockLen));
        const stepLen = segLen / count;
        for (let k = 0; k < count; k++) {
          const t = (k + 0.5) / count;
          const kx = ax + dx * t;
          const kz = az + dz * t;
          addRealisticKerbBlock(b, kx, y0, kz, strip.width, stepLen, rotY, stripeCounter++ % 2 === 0);
        }
      }
    }

    // 2. CORNER BARRELS (BECZKI), APEX CONES & OUTER TIRE STACKS — STRICTLY OFF THE DRIVING ASPHALT!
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

        // Inside apex marker cone placed well OUTSIDE the kerb (never on asphalt!)
        const coneX = x1 + nx * (halfW + 1.55);
        const coneZ = z1 + nz * (halfW + 1.55);
        if (isClearOfTorKrzywaAsphalt(coneX, coneZ, 1.1)) {
          addCone(b, coneX, y0, coneZ);
        }

        // Outer corner visual barrel + tire barrier (just like PWR Racing Team Tor Krzywa onboard!)
        const outerBarrelX = x1 - nx * (halfW + 2.3);
        const outerBarrelZ = z1 - nz * (halfW + 2.3);
        if (isClearOfTorKrzywaAsphalt(outerBarrelX, outerBarrelZ, 1.5)) {
          const bCol = barrelIdx++ % 2 === 0 ? '#1d4ed8' : '#dc2626';
          addBarrel(b, outerBarrelX, y0, outerBarrelZ, bCol);
        }

        if (Math.abs(turnDeg) > 17.0) {
          const bx = x1 - nx * (halfW + 3.4);
          const bz = z1 - nz * (halfW + 3.4);
          for (const along of [-1.2, 0, 1.2]) {
            const txPos = bx + ux * along;
            const tzPos = bz + uz * along;
            if (isClearOfTorKrzywaAsphalt(txPos, tzPos, 2.0)) {
              addTireStack(b, txPos, y0, tzPos, 2);
            }
          }
        }
      }
    }

    // 3. CLOSE UNUSED SHORTCUT MOUTHS WITH BARRELS & CONES STRICTLY OFF THE MAIN RACING LINE
    for (const line of RACE_TRACK_LINES) {
      if (!line.name.startsWith('Skrót')) continue;
      const pts = line.pts;
      if (pts.length < 4) continue;

      const placeShortcutGate = (orderedPts: readonly [number, number][]) => {
        // Walk along the shortcut until we are at least 2.6 m clear of Pętla główna's asphalt edge!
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

            // Flanking barrels + center cones cleanly blocking the shortcut mouth
            const leftBx = px - nx * 2.4;
            const leftBz = pz - nz * 2.4;
            const rightBx = px + nx * 2.4;
            const rightBz = pz + nz * 2.4;
            if (isClearOfTorKrzywaAsphalt(leftBx, leftBz, 1.8)) {
              addBarrel(b, leftBx, y0, leftBz, '#1d4ed8');
            }
            if (isClearOfTorKrzywaAsphalt(rightBx, rightBz, 1.8)) {
              addBarrel(b, rightBx, y0, rightBz, '#dc2626');
            }
            for (const off of [-1.0, 0, 1.0]) {
              const cxPos = px + nx * off;
              const czPos = pz + nz * off;
              if (isClearOfTorKrzywaAsphalt(cxPos, czPos, 1.8)) {
                addCone(b, cxPos, y0, czPos);
              }
            }
            return;
          }
        }
      };

      placeShortcutGate(pts);
      placeShortcutGate([...pts].reverse());
    }

    // 4. CONTINUOUS RIGHT-SIDE RUNWAY TIRE WALL (matches the long black barrier on the right in Photo 1)
    addTireWallLine(b, 131.5, 265.0, 224.2, -432.0, y0, false);

    // Far hairpin outer tire wall (north/east turnaround at Z ~ -427)
    addTireWallLine(b, 221.0, -427.0, 192.0, -428.5, y0, false);

    // 5. PADDOCK FRONT BARRIER (concrete blocks + tire wall on both sides of the entry chute)
    addTireWallLine(b, 85.4, 265.2, 89.8, 265.2, y0, true);
    addTireWallLine(b, 99.2, 265.2, 131.5, 265.2, y0, true);

    // Small curved tire chicane accent near the right paddock corner (visible in Photo 1)
    for (let i = 0; i < 9; i++) {
      addTireStack(b, 117.0 + i * 0.95, y0, 256.5 + Math.sin(i * 0.3) * 0.5, 1);
    }

    // Left-side low concrete ad-board wall along the grass next to the roundabout & straight (Photo 1)
    const adWallX0 = 49.0;
    const adWallZ0 = 248.0;
    const adWallX1 = 83.0;
    const adWallZ1 = 15.0;
    const adDx = adWallX1 - adWallX0;
    const adDz = adWallZ1 - adWallZ0;
    const adLen = Math.hypot(adDx, adDz);
    const adRotY = Math.atan2(adDx, adDz);
    b.addBox(0.32, 1.35, adLen, (adWallX0 + adWallX1) * 0.5, y0 + 0.68, (adWallZ0 + adWallZ1) * 0.5, '#cbd5e1', 0, adRotY, 0);
    for (let i = 0; i < 16; i++) {
      const t = (i + 0.5) / 16;
      const px = adWallX0 + adDx * t;
      const pz = adWallZ0 + adDz * t;
      const col = i % 3 === 0 ? '#111827' : i % 3 === 1 ? '#dc2626' : '#1e3a5f';
      b.addBox(0.36, 0.95, 7.5, px, y0 + 0.72, pz, col, 0, adRotY, 0);
    }

    // 6. RED-WHITE CONE ENTRY CHUTE (wjazd na tor wyznaczony biało-czerwonymi pachołkami!)
    const chute = TOR_KRZYWA_ENTRY_CHUTE;
    const coneRows = 7;
    for (let i = 0; i < coneRows; i++) {
      const t = i / (coneRows - 1);
      const czPos = chute.zNearRondo + (chute.zPaddock - chute.zNearRondo) * t;
      const lx = chute.xCenter - chute.halfWidth;
      const rx = chute.xCenter + chute.halfWidth;
      if (isClearOfTorKrzywaAsphalt(lx, czPos, 0.5)) addCone(b, lx, y0, czPos);
      if (isClearOfTorKrzywaAsphalt(rx, czPos, 0.5)) addCone(b, rx, y0, czPos);
    }

    // 7. ORGANIZER BUILDING (2-storey black pavilion with checkered roof terrace, bottom-left of Photo 1)
    const bld = TOR_KRZYWA_BUILDING;
    b.addBox(bld.width, 2.7, bld.depth, bld.x, y0 + 1.35, bld.z, '#14171d');
    b.addBox(bld.width + 0.08, 0.34, bld.depth + 0.08, bld.x, y0 + 2.75, bld.z, '#1f242d');
    b.addBox(bld.width * 0.72, 0.65, 0.08, bld.x, y0 + 1.35, bld.z - bld.depth / 2 - 0.03, '#e2e8f0');
    b.addBox(3.4, 0.45, 0.08, bld.x - 3.0, y0 + 4.85, bld.z - bld.depth / 2 - 0.04, '#dc2626');
    const postXs = [-bld.width / 2 + 0.15, -bld.width / 6, bld.width / 6, bld.width / 2 - 0.15];
    const postZs = [-bld.depth / 2 + 0.15, bld.depth / 2 - 0.15];
    for (const px of postXs) {
      for (const pz of postZs) {
        b.addBox(0.16, 2.55, 0.16, bld.x + px, y0 + 4.05, bld.z + pz, '#181c24');
      }
    }
    b.addBox(bld.width, 0.08, 0.08, bld.x, y0 + 3.85, bld.z - bld.depth / 2 + 0.12, '#334155');
    b.addBox(bld.width, 0.08, 0.08, bld.x, y0 + 3.85, bld.z + bld.depth / 2 - 0.12, '#334155');
    b.addBox(0.08, 0.08, bld.depth, bld.x - bld.width / 2 + 0.12, y0 + 3.85, bld.z, '#334155');
    b.addBox(0.08, 0.08, bld.depth, bld.x + bld.width / 2 - 0.12, y0 + 3.85, bld.z, '#334155');
    b.addBox(bld.width + 0.12, 0.18, bld.depth + 0.12, bld.x, y0 + bld.height - 0.09, bld.z, '#111318');
    const cols = 8;
    const rows = 4;
    const tileW = bld.width / cols;
    const tileD = bld.depth / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tx = bld.x - bld.width / 2 + (c + 0.5) * tileW;
        const tz = bld.z - bld.depth / 2 + (r + 0.5) * tileD;
        const isWhite = (r + c) % 2 === 0;
        b.addBox(tileW * 0.98, 0.05, tileD * 0.98, tx, y0 + bld.height + 0.025, tz, isWhite ? '#f8fafc' : '#111827');
      }
    }

    // 8. 5 TALL WHITE FLAGPOLES WITH RACING FLAGS (Photo 1)
    for (let f = 0; f < 5; f++) {
      const fx = 100.5 + f * 7.2;
      const fz = 263.5;
      b.addCylinder(0.06, 0.08, 8.2, 6, fx, y0 + 4.1, fz, '#f1f5f9');
      const isCheckered = f % 2 === 1;
      b.addBox(0.06, 2.8, 0.95, fx, y0 + 6.4, fz - 0.52, isCheckered ? '#e2e8f0' : '#111827');
      if (isCheckered) {
        b.addBox(0.08, 0.9, 0.45, fx, y0 + 6.9, fz - 0.3, '#0f172a');
        b.addBox(0.08, 0.9, 0.45, fx, y0 + 5.9, fz - 0.72, '#0f172a');
      } else {
        b.addBox(0.08, 0.45, 0.75, fx, y0 + 6.8, fz - 0.52, '#dc2626');
      }
    }

    // 9. FLAT GROUND MARKINGS: WHITE SLIP PLATE (płyta poślizgowa) + RED START/FINISH LINE ON ROUNDABOUT
    flat.addBox(6.2, 0.02, 34.0, 111.5, y0 + 0.02, 146.0, '#e5e7eb', 0, 0.13, 0);

    const fl = TOR_KRZYWA_FINISH_LINE;
    const flDx = fl.x2 - fl.x1;
    const flDz = fl.z2 - fl.z1;
    const flLen = Math.hypot(flDx, flDz);
    const flRotY = Math.atan2(flDx, flDz);
    const flMx = (fl.x1 + fl.x2) * 0.5;
    const flMz = (fl.z1 + fl.z2) * 0.5;
    flat.addBox(0.65, 0.025, flLen, flMx, y0 + 0.025, flMz, '#ef4444', 0, flRotY, 0);
    const flNx = -flDz / flLen;
    const flNz = flDx / flLen;
    flat.addBox(0.14, 0.025, flLen, flMx + flNx * 0.42, y0 + 0.024, flMz + flNz * 0.42, '#f8fafc', 0, flRotY, 0);
    flat.addBox(0.14, 0.025, flLen, flMx - flNx * 0.42, y0 + 0.024, flMz - flNz * 0.42, '#f8fafc', 0, flRotY, 0);

    return {
      solidGeom: b.build(),
      flatGeom: flat.build(),
    };
  }, []);

  useEffect(() => {
    return () => {
      solidGeom.dispose();
      flatGeom.dispose();
    };
  }, [solidGeom, flatGeom]);

  return (
    <group>
      <mesh geometry={solidGeom} castShadow receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.78} metalness={0.08} />
      </mesh>
      <mesh geometry={flatGeom} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.45} metalness={0.04} />
      </mesh>
    </group>
  );
});
