import type * as THREE from 'three';
import { HOLE_PITCH, PALLET, planOf, UPRIGHT, type PalletRack } from '../../planner/palletRack';
import { MergedGeometryBuilder } from '../../utils/meshMerge';

const FRAME = '#1f4f96';
const BRACE = '#3f6fb3';
const HOLE = '#0b1a30';
const BEAM = '#e8590c';
const GUARD = '#f5c400';
const STEEL = '#8d97a3';
const WOOD = ['#c29a62', '#b58c55'];
const BOX = ['#b98a55', '#c59a66', '#a97b48', '#8fa3b5'];

/** Depth of an upright, thickness of a beam and a brace (m): estimates, only for the looks */
const POST = 0.07;
const BEAM_THICK = 0.04;
const BRACE_THICK = 0.03;

/** The EUR pallet, its long side along Z unless `turned`: 5 boards on top, 3 across, 9 blocks, 3 below */
function addPallet(m: MergedGeometryBuilder, x: number, y: number, z: number, turned: boolean, shade: number): void {
  const [w, l] = [PALLET.width / 1000, PALLET.length / 1000];
  const box = (sx: number, sy: number, sz: number, px: number, py: number, pz: number, color: string) =>
    turned ? m.addBox(sz, sy, sx, x + pz, y + py, z + px, color) : m.addBox(sx, sy, sz, x + px, y + py, z + pz, color);
  const [a, b] = [WOOD[shade % 2], WOOD[(shade + 1) % 2]];
  for (const [i, width] of [0.145, 0.1, 0.145, 0.1, 0.145].entries()) box(width, 0.022, l, (i - 2) * ((w - 0.145) / 4), 0.133, 0, a);
  for (const i of [-1, 0, 1]) {
    box(w, 0.022, 0.145, 0, 0.111, i * (l - 0.145) / 2, b);
    const width = i ? 0.1 : 0.145;
    box(width, 0.022, l, i * (w - 0.1) / 2, 0.011, 0, a);
    for (const j of [-1, 0, 1]) box(width, 0.078, 0.145, i * (w - 0.1) / 2, 0.061, j * (l - 0.145) / 2, b);
  }
}

/** Cartons in two halves, not all of the same height; the first pallet is always full, objectSize counts with it */
function addGoods(m: MergedGeometryBuilder, x: number, y: number, z: number, w: number, l: number, h: number, seed: number): void {
  const half = l > w ? [w - 0.04, l / 2 - 0.03] : [w / 2 - 0.03, l - 0.04];
  for (const i of [0, 1]) {
    const height = h * (seed === 0 ? 1 : [1, 0.75, 0.55, 0.85][(seed * 3 + i * (1 + (seed % 2))) % 4]);
    const side = (i ? 1 : -1) * ((l > w ? l : w) / 4);
    m.addBox(half[0], height, half[1], x + (l > w ? 0 : side), y + height / 2, z + (l > w ? side : 0), BOX[(seed + i) % 4]);
  }
}

/** The whole rack in one geometry, with its middle on the floor at 0, 0 */
export function buildPalletRack(rack: PalletRack): THREE.BufferGeometry {
  const m = new MergedGeometryBuilder();
  const plan = planOf(rack);
  const [W, H, D] = [plan.width / 1000, rack.height / 1000, rack.depth / 1000];
  const [post, beam, beamH] = [UPRIGHT / 1000, rack.beam / 1000, plan.beamHeight / 1000];
  const postZ = D / 2 - POST / 2;

  for (let f = 0; f <= rack.bays; f++) {
    const x = -W / 2 + post / 2 + f * (beam + post);
    for (const s of [-1, 1]) {
      m.addBox(post, H, POST, x, H / 2, s * postZ, FRAME);
      m.addBox(0.13, 0.008, 0.13, x, 0.004, s * (postZ - 0.02), STEEL);
      // Two rows of holes towards the aisle
      for (let y = HOLE_PITCH / 1000; y < H - 0.02; y += HOLE_PITCH / 1000) {
        for (const dx of [-0.02, 0.02]) m.addPlane(0.012, 0.022, x + dx, y, s * (D / 2 + 0.002), HOLE, 0, s < 0 ? Math.PI : 0, 0);
      }
      // The frames at the ends get a guard round the upright
      if (f === 0 || f === rack.bays) {
        m.addBox(post + 0.04, 0.4, 0.012, x, 0.2, s * (D / 2 + 0.016), GUARD);
        for (const side of [-1, 1]) m.addBox(0.012, 0.4, 0.1, x + side * (post / 2 + 0.014), 0.2, s * (D / 2 - 0.03), GUARD);
      }
    }
    // Zigzag of braces between a flat one at the bottom and one at the top
    const inside = D - 2 * POST;
    const steps = Math.max(2, Math.round((H - 0.35) / 0.6));
    const rise = (H - 0.35) / steps;
    for (const y of [0.15, H - 0.2]) m.addBox(BRACE_THICK, 0.04, inside, x, y, 0, BRACE);
    for (let i = 0; i < steps; i++) {
      m.addBox(BRACE_THICK, 0.04, Math.hypot(inside, rise), x, 0.15 + (i + 0.5) * rise, 0, BRACE, (i % 2 ? 1 : -1) * Math.atan2(rise, inside));
    }
  }

  const turned = plan.along === PALLET.length;
  const [w, l] = (turned ? [PALLET.length, PALLET.width] : [PALLET.width, PALLET.length]).map((v) => v / 1000);
  const gap = (beam - plan.perLevel * w) / (plan.perLevel + 1);
  let seed = 0;
  for (let b = 0; b < rack.bays; b++) {
    const left = -W / 2 + post + b * (beam + post);
    for (let level = rack.levels; level >= 0; level--) {
      const y = (level * plan.pitch) / 1000;
      if (level) {
        for (const s of [-1, 1]) {
          m.addBox(beam, beamH, BEAM_THICK, left + beam / 2, y - beamH / 2, s * (D / 2 - BEAM_THICK / 2 - 0.004), BEAM);
          // The hooks of the beam on the upright
          for (const end of [0.004, beam - 0.004]) m.addBox(0.012, beamH + 0.08, 0.06, left + end, y - beamH / 2, s * (D / 2 - 0.032), BEAM);
        }
      }
      for (let p = 0; p < plan.perLevel; p++) {
        const x = left + gap + w / 2 + p * (w + gap);
        // Pallets put in sideways need supports from beam to beam
        if (level && turned) for (const i of [-1, 1]) m.addBox(0.05, 0.03, D - 0.09, x + i * 0.4, y - 0.015, 0, STEEL);
        if (!rack.pallets) continue;
        const n = seed++;
        // Some places stay free
        if (n % 7 === 4) continue;
        addPallet(m, x, y, 0, turned, n);
        addGoods(m, x, y + PALLET.height / 1000, 0, w, l, (level === rack.levels ? plan.topGoods : plan.goods) / 1000, n);
      }
    }
  }
  return m.build();
}
