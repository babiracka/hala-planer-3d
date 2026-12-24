import { HALINA_CENTRE } from '../../utils/halina';
import { AREA, B_GABLE, B_HIDDEN, B_SHELL, BUILDING, HEIGHT_N, HEIGHT_STEP, LINE, PAVE, TILE_SIZE, type CityTile, type Ring, type TileBuilding } from '../tileFormat';
import { terrainAt } from '../tileMesh';
import { inside, rgb565 } from './footprints';

/**
 * The grounds of Karmelkowa 66, a yard of workshops 300 m across with the old hall Halina at its far end. The map
 * knows its buildings and lanes only; here are its surfaces, verges, trees, storage lots and unevenness, placed by eye
 * after the aerial photo of 2025. All of it goes into the one tile it lies in, in the tile worker: nothing to download.
 *
 * The bumps and mounds are made up: the open height model shows only the lie of the land, which is kept.
 * Coordinates are those of the hall's map.
 */
const [IX, IZ] = [-9, 14];
const [OX, OZ] = [(IX + 0.5) * TILE_SIZE, (IZ + 0.5) * TILE_SIZE];
const HALF = TILE_SIZE / 2;
/** Terrain grid here (m); has to divide the usual 20 m, so that the edges meet those of the neighbours */
const STEP = 4;

const COMPOUND: Ring = [
  -4341, 7234.5, -4239.6, 7275.7, -4148.6, 7319.5, -4142, 7316.8, -4053.4, 7194.1, -4000.4, 7121.7, -4005.2, 7117.4,
  -4102.5, 7046.5, -4216.9, 7000, -4331, 7000, -4359.2, 7083.5, -4396.5, 7071, -4423.7, 7146.9, -4396.6, 7168.2, -4326.2, 7197.6,
];

/** Lanes instead of the narrow ones of the map: width, material, points */
const LANES: ReadonlyArray<readonly [number, number, Ring]> = [
  [3, PAVE.gravel, [-4289.7, 7264.5, -4284.5, 7252.1, -4243.6, 7269.6]],
  [3.2, PAVE.gravel, [-4236.1, 7247.2, -4255, 7240, -4263.5, 7229, -4264.8, 7214, -4261.5, 7204, -4266.5, 7195]],
  [4, PAVE.gravel, [-4309.6, 7165.2, -4328.3, 7218.3]],
  [4.4, PAVE.gravel, [-4311.6, 7171.1, -4288.7, 7181.1, -4306.8, 7232.6]],
  [4, PAVE.gravel, [-4140.5, 7181.3, -4153, 7172.3, -4171.8, 7199.4, -4182.3, 7206.4]],
  [4.6, PAVE.concrete, [-4247.5, 7281, -4236.1, 7247.2, -4219.5, 7202.7, -4219, 7199, -4219.2, 7195.3, -4219.9, 7192, -4221.8, 7188.9, -4224.1, 7186.7, -4227, 7184.8, -4259.8, 7169, -4273, 7170.9, -4292, 7162.2]],
  [4.8, PAVE.concrete, [-4228, 7157.1, -4212.3, 7118.5, -4197.4, 7076.4, -4181.7, 7034.3, -4133, 7052.3]],
  [4.8, PAVE.concrete, [-4265.8, 7138.3, -4236.3, 7063.5, -4197.4, 7076.4, -4190, 7077.2, -4161.4, 7090.9]],
  [4.2, PAVE.concrete, [-4169, 7221, -4140.5, 7181.3, -4102.6, 7132.8, -4066.4, 7160, -4110.2, 7219.7, -4121.6, 7215.1]],
  [4.8, PAVE.concrete, [-4387.5, 7095.2, -4396, 7120.6, -4372.9, 7128.3, -4377.1, 7141.1, -4309.6, 7165.2, -4296.5, 7126.2]],
  [3.6, PAVE.asphalt, [-4033.1, 7162.9, -4038.4, 7159.1, -4048.1, 7171.9, -4061.6, 7162.1, -4066.4, 7160]],
  [4, PAVE.asphalt, [-4048.1, 7171.9, -4111.9, 7260, -4119.8, 7267.7, -4149.4, 7308.2]],
  [5, PAVE.asphalt, [-4212, 7163.9, -4205.6, 7153.1, -4161.4, 7090.9, -4137.3, 7059.1, -4120.2, 7031.7]],
  [6.5, PAVE.asphalt, [-4212, 7163.9, -4228, 7157.1, -4265.8, 7138.3, -4285.6, 7130.5, -4325.1, 7115.9, -4356.1, 7105, -4387.5, 7095.2]],
  [6, PAVE.asphalt, [-4169, 7221, -4176.6, 7214.8, -4194.1, 7188.8, -4205.8, 7170.1, -4212, 7163.9]],
  [8.5, PAVE.asphalt, [-4097.4, 7269.7, -4116.2, 7257.1, -4151, 7233.1, -4169, 7221]],
];

const [DRY, LAWN, THICKET] = [0x8b8258, 0x6f7a4a, 0x5f6640];
/** Verges, thickets and strips nobody mows */
const GREEN: ReadonlyArray<readonly [number, number, Ring]> = [
  [AREA.grass, DRY, [-4341, 7229, -4330, 7232, -4311, 7238, -4298, 7243, -4288, 7252, -4288, 7258, -4300, 7253, -4322, 7245, -4341, 7238]],
  [AREA.scrub, THICKET, [-4282, 7257, -4272, 7255, -4258, 7261, -4247, 7269, -4247, 7274, -4252, 7273, -4270, 7265, -4283, 7260]],
  [AREA.grass, DRY, [-4240, 7270, -4228, 7274, -4212, 7281, -4211, 7285, -4214, 7288, -4226, 7283, -4240, 7276]],
  [AREA.grass, DRY, [-4259, 7199, -4256, 7198, -4253, 7203, -4253, 7212, -4257, 7217, -4261, 7215, -4262, 7210]],
  [AREA.grass, DRY, [-4274.5, 7196, -4269.5, 7198, -4268, 7212, -4268, 7231, -4277, 7229, -4272, 7216, -4277, 7205]],
  [AREA.scrub, THICKET, [-4255.5, 7050, -4263, 7048, -4272, 7062, -4275, 7080, -4288, 7088, -4299, 7095, -4306, 7104, -4301, 7109, -4290, 7112, -4279, 7112, -4267, 7081]],
  [AREA.scrub, THICKET, [-4275, 7139, -4262, 7144.5, -4245, 7153, -4231, 7160, -4222, 7164, -4231, 7165, -4262, 7150.5, -4277, 7141]],
  [AREA.scrub, THICKET, [-4230, 7168, -4221, 7166.5, -4211, 7169.5, -4205, 7178, -4199, 7190, -4207, 7190, -4213, 7188, -4217, 7190, -4221, 7185, -4229, 7179]],
  [AREA.grass, LAWN, [-4036, 7171, -4099, 7255, -4097.5, 7256.5, -4034.5, 7172]],
  [AREA.grass, LAWN, [-4115, 7272, -4139, 7304, -4137, 7305, -4112, 7273]],
  [AREA.grass, DRY, [-4178, 7297.5, -4166, 7302, -4154, 7309, -4147, 7310, -4150, 7314, -4163, 7309, -4180, 7301]],
  [AREA.grass, LAWN, [-4145, 7110, -4141, 7113, -4174.5, 7160, -4180, 7159, -4179, 7154]],
  [AREA.grass, LAWN, [-4128, 7078, -4120, 7075, -4111, 7083, -4118, 7097, -4130, 7091]],
];

/** Car parks: the tile worker fills them with cars */
const PARKING: readonly Ring[] = [
  [-4104, 7251, -4042, 7166, -4037, 7170, -4100, 7254], [-4143, 7300, -4119, 7269, -4115, 7271.5, -4139, 7303],
  [-4297.6, 7137.4, -4305.6, 7161.3, -4300.6, 7163, -4292.6, 7139.1],
  [-4366.2, 7142.3, -4317.2, 7159.8, -4315.3, 7154.6, -4364.3, 7137.1], [-4355.8, 7151.4, -4322.8, 7163.2, -4324.6, 7168.3, -4357.6, 7156.5],
  [-4153.5, 7238.5, -4144, 7246, -4162, 7270, -4173, 7262],
];

/** Storage lots: colour of the ground, heading of the rows, metres from row to row, outline, colours of what lies there */
interface Lot { ground: number; kind: number; turn: number; gap: number; ring: Ring; goods: readonly number[] }
const LOTS: readonly Lot[] = [
  { ground: 0x9a958b, kind: AREA.sand, turn: 0.36, gap: 3.4, goods: [0x8f8f92, 0xa8593f, 0x77797d, 0xb9b4a8], ring: [-4193.5, 7082, -4186, 7083, -4177, 7088, -4174, 7101, -4188, 7123, -4208, 7150, -4213, 7156, -4218, 7150, -4214, 7138, -4207, 7116, -4201, 7098] },
  { ground: 0x9f9b94, kind: AREA.built, turn: 0.55, gap: 4.2, goods: [0xdfe4e6, 0x9fb7c9, 0xc9c2b8, 0x8d8f94], ring: [-4187, 7048, -4160, 7048, -4146, 7053, -4152, 7066, -4160, 7077, -4166, 7083, -4178, 7078, -4189, 7071, -4191, 7060] },
  { ground: 0xa5a29b, kind: AREA.built, turn: 0.6, gap: 4.6, goods: [0x8fc6cf, 0xe4e7e6, 0x6fa9c4, 0xc7ccc9], ring: [-4103, 7138.5, -4073, 7161, -4108, 7208, -4124, 7196, -4126, 7181, -4133, 7177] },
  { ground: 0x7f766a, kind: AREA.sand, turn: 0.75, gap: 5, goods: [0x8a4f35, 0x6b5a4c, 0xb48a3c, 0x55585c], ring: [-4186, 7167, -4172, 7168, -4161, 7178, -4174, 7197, -4183, 7202, -4192, 7186, -4186.5, 7173.5] },
  { ground: 0xa3a19b, kind: AREA.built, turn: 0.33, gap: 7, goods: [0xc3c7c8, 0x4f7fa8, 0x9da39a], ring: [-4229, 7250, -4212, 7246, -4204, 7250, -4207, 7264, -4211, 7279, -4230, 7272, -4235, 7266] },
];

/** Containers, vans' bodies and the tarpaulin over the lot in the middle: middle, heading of the long side, length, width, height, colour */
const BOXES: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
  [-4102.8, 7161.5, -0.61, 25, 6.6, 3.2, 0x5b9c96], [-4110, 7156.4, -0.61, 13, 2.6, 2.7, 0xe2e2de],
  [-4121, 7185, -0.7, 6, 2.4, 2.6, 0xd8d5cc], [-4114.5, 7193, -0.7, 7, 2.4, 2.6, 0xe6e6e4],
  [-4219.5, 7257, 1.05, 8, 2.4, 2.5, 0xc9cfd0], [-4210.5, 7260.5, 1.05, 8, 2.4, 2.5, 0x9fae9c],
  [-4181, 7174.5, 0, 6, 2.4, 2.5, 0xd9d6cc],
];

const FENCES: readonly Ring[] = [
  [-4279.6, 7189.5, -4257, 7174.3, -4233, 7186.2, -4228.5, 7189.2, -4225, 7195], [-4287, 7177.5, -4303, 7169.3, -4296.3, 7148.4],
  [-4237, 7263.5, -4231, 7249.5],
];

const TREES: Ring = [
  -4317.5, 7096, -4303.7, 7098.7, -4295, 7100, -4285, 7100, -4280.5, 7105, -4267.5, 7071, -4270, 7080, -4273, 7089, -4291, 7107, -4262, 7056,
  -4272, 7142, -4262.5, 7146.5, -4247, 7153.6, -4240, 7157.4, -4227.5, 7165, -4220, 7168.5, -4207.5, 7176, -4229, 7176, -4224, 7172.5, -4206, 7185, -4213, 7175,
  -4330, 7234, -4312.5, 7241.5, -4324, 7241, -4256.5, 7203, -4271, 7204, -4271.5, 7226,
  -4279, 7259, -4272, 7261, -4265, 7264.5, -4259, 7267, -4254, 7269.5, -4226, 7276.5, -4217.5, 7282.5,
  -4125, 7081, -4118.7, 7090, -4146, 7114.5, -4163, 7139, -4170, 7148, -4175, 7156, -4171, 7300.5, -4160, 7306.5,
];

/** Heaps and hollows: middle, radius, height (m) */
const MOUNDS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-4257, 7207, 9, 0.8], [-4320, 7240, 9, 0.4], [-4303, 7248, 8, 0.4], [-4264, 7264, 9, 0.5], [-4226, 7278, 9, 0.4], [-4290, 7101, 12, 0.6], [-4270, 7078, 9, 0.45],
  [-4214, 7177, 10, 0.55], [-4177, 7186, 9, 0.35], [-4164, 7305, 7, 0.3], [-4247, 7156, 8, 0.35],
  // Where water gathers
  [-4197, 7112, 8, -0.14], [-4164, 7064, 9, -0.13], [-4236, 7240, 8, -0.12], [-4300, 7190, 9, -0.1], [-4160, 7196, 8, -0.12], [-4090, 7175, 9, -0.12], [-4245, 7100, 8, -0.1], [-4330, 7159, 9, -0.1],
];

/** Always the same number in 0..1 for the same pair */
const hash = (a: number, b: number): number => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;
const local = (r: Ring): Ring => r.map((v, i) => v - (i % 2 ? OZ : OX));
const smooth = (t: number): number => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** From a point to the outline (m) */
function edgeDistance(x: number, z: number, r: Ring): number {
  let best = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [dx, dz] = [r[i] - r[j], r[i + 1] - r[j + 1]];
    const t = Math.max(0, Math.min(1, ((x - r[j]) * dx + (z - r[j + 1]) * dz) / (dx * dx + dz * dz || 1e-9)));
    best = Math.min(best, Math.hypot(x - r[j] - dx * t, z - r[j + 1] - dz * t));
  }
  return best;
}

/** What is added to the smooth ground (m): nothing outside the yard and under Halina, whose floor lies just above it */
function relief(x: number, z: number): number {
  if (!inside(x, z, COMPOUND)) return 0;
  const k = smooth(edgeDistance(x, z, COMPOUND) / 7) * smooth((Math.hypot(x - HALINA_CENTRE.x, z - HALINA_CENTRE.z) - 13) / 9);
  let h = 0.035 * (Math.sin(x * 0.42 + Math.sin(z * 0.19) * 2) + Math.sin(z * 0.37 + Math.sin(x * 0.16) * 2));
  for (const [mx, mz, r, up] of MOUNDS) h += up * smooth(1 - Math.hypot(x - mx, z - mz) / r);
  return h * k;
}

/** Four corners of a box, `turn` = heading of its long side from +Z towards +X */
function corners(x: number, z: number, turn: number, long: number, wide: number): Ring {
  const [s, c] = [Math.sin(turn), Math.cos(turn)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([a, b]) => [x + (c * a * wide + s * b * long) / 2, z + (-s * a * wide + c * b * long) / 2]);
}

/** Uneven round patch */
const blob = (x: number, z: number, r: number, seed: number): Ring => Array.from({ length: 9 }, (_, i) => {
  const [a, d] = [(i * Math.PI * 2) / 9, r * (0.6 + 0.6 * hash(seed, i))];
  return [x + Math.cos(a) * d, z + Math.sin(a) * d * 0.75];
}).flat();

/** Not workshops, going by their shadows on the photo: the offices and the tall flat hall in the north */
const TALL: ReadonlyArray<readonly [number, number]> = [[-4262, 7017], [-4305, 7046]];

/** The outline without the corners that hardly matter: four are left if the building is nearly a rectangle */
function plainest(ring: Ring): Ring {
  const size = (r: Ring): number => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a) / 2; };
  let r = ring;
  while (r.length > 8) {
    const less = Array.from({ length: r.length / 2 }, (_, i) => r.filter((_v, k) => k >> 1 !== i));
    r = less.reduce((a, b) => (Math.abs(size(b) - size(r)) < Math.abs(size(a) - size(r)) ? b : a));
  }
  return Math.abs(size(r) - size(ring)) < size(ring) * 0.04 ? r : ring;
}

/**
 * The map knows neither storeys nor roofs here and takes the halls for blocks of flats and tall warehouses. On the
 * photo they are low workshops, nearly all under a shallow gable; the widest ones under two, side by side.
 */
function workshops(b: TileBuilding): TileBuilding[] {
  const ring = plainest(b.rings[0]);
  const side = (i: number): number => Math.hypot(ring[(i + 2) % 8] - ring[i], ring[(i + 3) % 8] - ring[i + 1]);
  const box = ring.length === 8 && b.rings.length === 1;
  // Turned so that the first side is a long one
  const r = box && side(0) < side(2) ? [...ring.slice(2), ...ring.slice(0, 2)] : ring;
  const wide = box ? Math.min(side(0), side(2)) : 0;
  const old = Math.hypot(b.rings[0][0] + OX - HALINA_CENTRE.x, b.rings[0][1] + OZ - HALINA_CENTRE.z) < 14;
  // The rest of the building that Halina is a part of is as low as she is
  const height = old ? 3.6 : wide && wide < 4 ? 2.9 : wide && wide < 9 ? 3.5 : 4.2 + (b.variant % 4) * 0.25;
  const make = (outline: Ring, across: number): TileBuilding => ({
    ...b, kind: BUILDING.workshop, height, rings: [outline, ...b.rings.slice(1)],
    flags: across > 4 ? b.flags | B_GABLE : b.flags & ~B_GABLE, roofHeight: across > 4 ? Math.min(2.6, across * 0.14) : 0,
  });
  if (wide <= 20) return [make(r, wide)];
  const [px, pz, qx, qz] = [(r[0] + r[6]) / 2, (r[1] + r[7]) / 2, (r[2] + r[4]) / 2, (r[3] + r[5]) / 2];
  return [make([r[0], r[1], r[2], r[3], qx, qz, px, pz], wide / 2), make([px, pz, qx, qz, r[4], r[5], r[6], r[7]], wide / 2)];
}

/** Adds the yard to its tile; the others stay as they are */
export function withKarmelkowaYard(tile: CityTile, ix: number, iz: number): CityTile {
  if (ix !== IX || iz !== IZ) return tile;
  const n = TILE_SIZE / STEP + 1;
  const fine = new Float32Array(n * n);
  const uneven = new Uint8Array((HEIGHT_N - 1) ** 2);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const [x, z] = [i * STEP - HALF, j * STEP - HALF];
    const up = relief(x + OX, z + OZ);
    fine[i * n + j] = terrainAt(tile.heights, x, z) + up;
    // A node on an edge belongs to the cells on both sides
    if (up) for (const p of [x - 1, x + 1]) for (const q of [z - 1, z + 1]) if (Math.abs(p) < HALF && Math.abs(q) < HALF) uneven[Math.floor((p + HALF) / HEIGHT_STEP) * (HEIGHT_N - 1) + Math.floor((q + HALF) / HEIGHT_STEP)] = 1;
  }
  tile.heights = fine;
  tile.step = STEP;
  tile.uneven = uneven;

  tile.buildings = tile.buildings.flatMap((b) => {
    const r = b.rings[0];
    const [x, z] = [0, 1].map((k) => r.reduce((sum, v, i) => (i % 2 === k ? sum + (v * 2) / r.length : sum), 0));
    return b.kind === BUILDING.garage || b.flags & (B_HIDDEN | B_SHELL) || !inside(x + OX, z + OZ, COMPOUND) || TALL.some(([p, q]) => Math.hypot(x + OX - p, z + OZ - q) < 12) ? [b] : workshops(b);
  });
  const houses = tile.buildings.map((b) => b.rings[0].map((v, i) => v + (i % 2 ? OZ : OX)));
  const near = houses.filter((r) => inside((r[0] + r[4]) / 2, (r[1] + r[5]) / 2, COMPOUND));
  const paint = (kind: number, color: number, ring: Ring): void => { tile.areas.push({ kind, rings: [local(ring)], photo: rgb565(color) }); };

  // Worn spots, damp hollows, bare earth and weeds, wherever they fall; lanes and lots cover them
  for (let i = 0; i < 620; i++) {
    const [x, z, t] = [-4400 + hash(i, 1) * 400, 7004 + hash(i, 2) * 300, hash(i, 3)];
    if (!inside(x, z, COMPOUND) || edgeDistance(x, z, COMPOUND) < 4 || near.some((r) => inside(x, z, r))) continue;
    const r = 1 + hash(i, 4) ** 2 * 4.5;
    if (t < 0.3) paint(AREA.sand, 0x8d8579, blob(x, z, r, i));
    else if (t < 0.5) paint(AREA.built, 0xb0ada6, blob(x, z, r, i));
    else if (t < 0.82) paint(AREA.sand, 0x6a6257, blob(x, z, r, i));
    else paint(AREA.grass, 0x7c7b52, blob(x, z, r * 0.6, i));
  }
  // Weeds along the foot of the walls
  for (const [k, r] of near.entries()) {
    let area = 0;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) area += r[j] * r[i + 1] - r[i] * r[j + 1];
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [ax, az, bx, bz] = [r[j], r[j + 1], r[i], r[i + 1]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 5) continue;
      const [dx, dz, out] = [(bx - ax) / len, (bz - az) / len, area > 0 ? 1 : -1];
      for (let s = hash(k, i) * 4; s < len - 2; s += 5 + hash(k, i + s) * 7) {
        const to = Math.min(len, s + 2 + hash(k + s, i) * 5);
        const at = (d: number, o: number) => [ax + dx * d + dz * o * out, az + dz * d - dx * o * out];
        paint(AREA.grass, 0x747650, [...at(s, 0), ...at(to, 0), ...at(to - 0.5, 0.5 + 0.4 * hash(k, s)), ...at((s + to) / 2, 0.7 + 0.6 * hash(i, s)), ...at(s + 0.4, 0.4)]);
      }
    }
  }
  for (const l of LOTS) paint(l.kind, l.ground, l.ring);
  for (const [kind, color, ring] of GREEN) paint(kind, color, ring);
  for (const r of PARKING) paint(AREA.parking, 0x918d87, r);

  // Lanes go under the streets of the map: lines are painted in the order of their kinds
  const rest = tile.lines.filter((l) => {
    if (l.kind !== LINE.service) return true;
    let within = 0;
    for (let i = 0; i < l.pts.length; i += 2) if (inside(l.pts[i] + OX, l.pts[i + 1] + OZ, COMPOUND)) within++;
    return within * 2 < l.pts.length / 2;
  });
  const lanes = LANES.map(([width, pave, pts]) => ({ kind: LINE.service, pave, flags: 0, width, pts: local(pts) }));
  const at = rest.findIndex((l) => l.kind > LINE.service);
  tile.lines = [...rest.slice(0, at < 0 ? rest.length : at), ...lanes, ...(at < 0 ? [] : rest.slice(at))];

  // Goods, containers and fences are low buildings: drawn, solid and casting shadows like the others
  const block = (ring: Ring, height: number, color: number, ridge = 0): void => {
    const r = local(ring);
    let ground = 0;
    for (let i = 0; i < r.length; i += 2) ground += (terrainAt(fine, r[i], r[i + 1]) * 2) / r.length;
    const b: TileBuilding = { ground, drop: 0.5, kind: BUILDING.plain, flags: ridge ? B_GABLE : 0, variant: 0, height, minHeight: 0, roofHeight: ridge, wall: rgb565(color), roof: 0, photo: rgb565(color), rings: [r] };
    tile.buildings.push(b);
  };
  const boxes = BOXES.map(([x, z, turn, long, wide]) => corners(x, z, turn, long + 1.5, wide + 1.5));
  for (const [k, l] of LOTS.entries()) {
    const [s, c] = [Math.sin(l.turn), Math.cos(l.turn)];
    const [mx, mz] = [l.ring.filter((_, i) => i % 2 === 0), l.ring.filter((_, i) => i % 2)].map((v) => (Math.min(...v) + Math.max(...v)) / 2);
    // Rows of three to five pallets with a way through between them
    for (let row = -14; row <= 14; row++) for (let bay = -8; bay <= 8; bay++) {
      const seed = k * 1000 + row * 40 + bay;
      if (hash(seed, 1) > 0.86) continue;
      const [u, v] = [bay * 7.4, row * l.gap];
      const [x, z, long] = [mx + u * c + v * s, mz - u * s + v * c, 3.6 + hash(seed, 2) * 2.6];
      const ring = corners(x, z, l.turn + Math.PI / 2, long, 1.2);
      const fits = [0, 2, 4, 6].every((i) => inside(ring[i], ring[i + 1], l.ring) && edgeDistance(ring[i], ring[i + 1], l.ring) > 0.5);
      if (!fits || boxes.some((b) => inside(x, z, b) || [0, 2, 4, 6].some((i) => inside(ring[i], ring[i + 1], b))) || houses.some((h) => inside(x, z, h))) continue;
      const count = Math.floor(long / 1.2);
      for (let i = 0; i < count; i++) {
        const o = (i - (count - 1) / 2) * 1.22;
        block(corners(x + o * c, z - o * s, l.turn, 1.05, 1.12), 0.5 + Math.floor(hash(seed, i + 5) * 3) * 0.55, l.goods[Math.floor(hash(seed, i > 1 ? 3 : 4) * l.goods.length)]);
      }
    }
  }
  for (const [x, z, turn, long, wide, height, color] of BOXES) block(corners(x, z, turn, long, wide), height, color, wide > 4 ? 1.5 : 0); // the tarpaulin hangs over a ridge
  for (const f of FENCES) for (let i = 0; i + 3 < f.length; i += 2) {
    const [dx, dz] = [f[i + 2] - f[i], f[i + 3] - f[i + 1]];
    const [len, parts] = [Math.hypot(dx, dz), Math.max(1, Math.round(Math.hypot(dx, dz) / 5))];
    for (let p = 0; p < parts; p++) block(corners(f[i] + (dx * (p + 0.5)) / parts, f[i + 1] + (dz * (p + 0.5)) / parts, Math.atan2(dx, dz), len / parts, 0.1), 1.7, 0x9b978e);
  }

  tile.trees.push(...local(TREES));
  return tile;
}
