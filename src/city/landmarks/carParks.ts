import { arc, graded, helix, side, type Block, type CarPark, type Floor, type Gap } from './carPark';
import type { Ring } from '../tileFormat';
import { points } from './plans';

/**
 * The car parks of the shopping centres. Outlines, lanes, ramps, entrances and the number of floors come from
 * OpenStreetMap, the rows on the roofs were checked against the orthophoto of GUGiK. What no source shows is said
 * at each one. Floors below the ground are left out: the world has no room under its terrain.
 */
const box = (x0: number, z0: number, x1: number, z1: number): Ring => [x0, z0, x1, z0, x1, z1, x0, z1];
const TOP = 3.4;

// --- Wroclavia: two one-way round ramps, a covered floor and the open deck in the eastern third of the roof --------
const W = { up: [-7338, 2698], down: [-7249, 2698], low: 14.4, roof: 18.1 } as const;
const wroRoofRing = points('-7352,2710.2 -7364.6,2775.4 -7331.2,2775.4 -7331.2,2745.5 -7305,2743 -7281.5,2745.5 -7281.5,2791 -7210.6,2790 -7217.6,2770.8 -7227.1,2744.4 -7233.9,2727.6 -7235.5,2710.2 -7259,2710.2 -7259,2725.5 -7334.2,2725.5 -7334.2,2710.2');
const wroLevels = [W.low, W.roof];
export const wroclaviaPark: CarPark = {
  x: -7287, z: 2843, ground: -9.8, parapet: '#d6d5cf', accent: '#b08d4c',
  floors: [
    {
      y: 0, ring: box(-7326.4, 2693.3, -7260, 2702.8), edge: 'wall', ceil: 4.4, bare: true,
      lanes: [points('-7298,2690 -7298,2697.5 -7333,2696.5'), points('-7252,2692.5 -7262,2696.5 -7289,2697.5 -7289,2690')],
    },
    {
      y: W.low, ring: points('-7352,2710.2 -7364.8,2776.4 -7281.5,2776.4 -7281.5,2791 -7210.2,2791 -7217.6,2770.8 -7227.1,2744.4 -7233.9,2727.6 -7235.5,2710.2'), edge: 'wall', ceil: TOP,
      lanes: ['-7345.2,2710 -7343,2726 -7345,2766 -7340,2773 -7321,2773 -7320,2741 -7293,2743 -7269,2742 -7267,2780 -7244,2780 -7245,2721 -7241.8,2710', '-7269,2742 -7269,2718 -7330,2720 -7333,2773'].map(points),
    },
    {
      // Clear: the run-up to the stunt ramp (stunts/jumps.ts); the same at the other ones below
      y: W.roof, ring: wroRoofRing, edge: 'rail', half: 2.5, clear: [box(-7270, 2737.3, -7226, 2742.7)],
      blocks: [{ ring: Array.from({ length: 24 }, (_, i) => [-7297 + 12 * Math.cos((i / 12) * Math.PI), 2760 + 9.5 * Math.sin((i / 12) * Math.PI)]).flat(), h: 4.6, color: '#e4e4e0', glass: true }],
      lanes: ['-7345.2,2710 -7342,2717 -7338,2723 -7338,2769 -7353.3,2769 -7353.3,2735 -7349,2728 -7342,2717', '-7338,2740 -7271,2740 -7271,2782 -7240,2782 -7240,2716 -7241.8,2710', '-7271,2740 -7264,2732 -7256,2728 -7256,2782', '-7256,2728 -7250,2716 -7240,2716'].map(points),
    },
  ],
  ramps: [
    { half: 2.6, cap: 'end', pts: helix(W.up[0], W.up[1], 7.2, [[-45, -0.1], [-1260, W.low], [-1320, W.low], [-1620, W.roof], [-1690, W.roof]]) },
    { half: 2.6, cap: 'start', pts: helix(W.down[0], W.down[1], 7.2, [[70, W.roof], [0, W.roof], [-300, W.low], [-360, W.low], [-1560, -0.1]]) },
    ...wroLevels.flatMap((y) => [-7345.2, -7241.8].map((x) => ({ half: 2.7, open: true, pts: [x, 2698, y, x, 2712, y] }))),
  ],
  gaps: [
    { x: -7228.9, z: 2740, r: 2.8, y: W.roof },
    { x: -7298, z: 2693, r: 3.3, y: 0, h: 4 }, { x: -7289, z: 2693, r: 3.3, y: 0, h: 4 },
    { x: -7326.7, z: 2697.7, r: 4.4, y: 0, h: 4.4 }, { x: -7259.7, z: 2697, r: 4.4, y: 0, h: 4.4 },
    { x: -7328.3, z: 2696.5, r: 5, y: 0, h: 4 }, { x: -7258.6, z: 2694.5, r: 5, y: 0, h: 4 },
    ...wroLevels.flatMap((y): Gap[] => [
      { x: -7347, z: 2702.5, r: 3, y }, { x: -7343.5, z: 2706.2, r: 4.2, y }, { x: -7345, z: 2709.4, r: 4, y },
      { x: -7240, z: 2702.5, r: 3, y }, { x: -7243.5, z: 2706.2, r: 4.2, y }, { x: -7242, z: 2709.4, r: 4, y },
    ]),
  ],
  shells: [W.up, W.down].map(([x, z]) => ({ ring: arc(x, z, 10.3, 0, 350, 35), y0: 0, y1: 21.8, slats: true })),
  roofs: [W.up, W.down].map(([x, z]) => ({ ring: arc(x, z, 10.6, 0, 350, 35), y: 21.8, color: '#83868a', posts: false })),
};

// --- Galeria Dominikańska: the round ramp behind the hotel, two covered floors and the roof -------------------------
const D = [-8653, 2541] as const;
const domLevels = [8.2, 11.9, 15.6];
const round = (r: number, a: number): [number, number] => [D[0] + r * Math.cos((a * Math.PI) / 180), D[1] + r * Math.sin((a * Math.PI) / 180)];
const domRing: Ring = [...points('-8641.4,2574.4 -8634.4,2572.1 -8609.9,2563.2 -8602.4,2560.6 -8592.5,2557.5 -8596.2,2546.2 -8595.6,2535.4 -8600.8,2512.9 -8595.6,2443.4 -8621.2,2417.2 -8620.2,2410.2 -8647.8,2382.1 -8655.4,2373.7 -8656.7,2375.1 -8666.5,2378 -8668.3,2377.9 -8678.5,2436.9 -8690.3,2441.2 -8696.1,2440 -8673.3,2500.5 -8679.9,2503 -8668.3,2533'), ...arc(D[0], D[1], 16.6, -148, 68, 18)];
const domLanes = [
  '-8665.5,2529 -8668.2,2525 -8673.2,2510 -8673,2506 -8670.5,2501.5 -8664.6,2498.5 -8650,2493 -8666.9,2446.4 -8672.2,2425 -8671.3,2416.6 -8659.3,2410.7 -8649.3,2407.2 -8644.9,2408 -8616.8,2484.3 -8599.2,2532 -8599.4,2549 -8603,2553 -8621.3,2558.5 -8625.6,2557 -8650,2493',
  '-8671.3,2416.6 -8668.5,2394 -8665,2385.5 -8656,2381 -8652.5,2382 -8634.6,2400.5 -8630.5,2404 -8644.9,2408',
  '-8666.9,2446.4 -8679.5,2451.4 -8680.6,2456.6 -8664.6,2498.5',
  '-8616.8,2484.3 -8605.5,2480.4 -8603.5,2476.9 -8603.3,2471 -8630.5,2404',
].map(points);
const atrium = points('-8617.3,2548.5 -8644.5,2477.3 -8632.8,2471.1 -8603.3,2543.2');
const oval: Ring = Array.from({ length: 20 }, (_, i) => { const [a, b] = [13 * Math.cos((i / 10) * Math.PI), 9 * Math.sin((i / 10) * Math.PI)]; return [-8643.7 + 0.305 * a + 0.952 * b, 2453.4 - 0.952 * a + 0.305 * b]; }).flat();
const domStairs: Block[] = ['-8625.6,2540.9 -8628.2,2533.6 -8622,2532.1 -8619.4,2539.4', '-8606,2533.7 -8608.6,2526.4 -8603,2525 -8600.2,2532.3', '-8649.7,2474.7 -8653,2465.8 -8646.8,2464.3 -8643.5,2473.3', '-8632.9,2469.4 -8635.6,2461.5 -8628.8,2460.1 -8625.3,2467.3']
  .map((t) => ({ ring: points(t), h: 3.2, color: '#8c7565' }));
const domPlant = points('-8659.5,2525.5 -8665,2507.5 -8654.5,2500.5 -8645.6,2523.6');
const domGate: Gap = { x: -8637.9, z: 2574.2, r: 3.9, y: 0, h: 4.2 };
export const dominikanskaPark: CarPark = {
  x: -8645, z: 2500, ground: -9.77, parapet: '#b9b4ab', accent: '#a65f45',
  floors: [
    { y: 0, ring: arc(D[0], D[1], 16.2, 0, 350, 35), edge: 'none', bare: true, lanes: [[...round(12, 59), ...round(12, 50), ...round(12, 38)]] },
    { y: 0, ring: points('-8634.6,2572.3 -8641,2553.6 -8648,2556.6 -8641.9,2574.7'), edge: 'wall', ceil: 4.4, bare: true, lanes: [points('-8638,2574.3 -8646.7,2551.4')] },
    // The covered floors are not on any map: laid out like the roof
    ...domLevels.map((y): Floor => (y < 15 ? {
      y, ring: domRing, edge: 'wall', ceil: TOP, lanes: domLanes,
      blocks: [{ ring: atrium, h: TOP, color: '#c9c4b8' }, { ring: domPlant, h: TOP, color: '#c9c4b8' }, ...domStairs.map((s) => ({ ...s, h: TOP }))],
    } : {
      y, ring: domRing, edge: 'rail', lanes: domLanes,
      blocks: [{ ring: atrium, h: 2, color: '#c9cdcf', glass: true }, { ring: oval, h: 3, color: '#a9a79f', glass: true }, { ring: domPlant, h: 3.9, color: '#8f7a68' },
        { ring: points('-8669.5,2475.5 -8674.6,2461.5 -8669.2,2459.3 -8663.8,2473.2'), h: 3, color: '#9d8f80' },
        // Without the stairs that stand in the run-up of the stunt ramp
        ...domStairs.filter((_, i) => i !== 1)],
      clear: [points('-8606,2520 -8600,2518 -8590,2546 -8597,2550')],
    })),
  ],
  ramps: [
    { half: 3.9, cap: 'end', pts: helix(D[0], D[1], 12, [[40, -0.1], [-497, 8.2], [-857, 11.9], [-1217, 15.6], [-1240, 15.6]], 12) },
    ...domLevels.map((y) => ({ half: 4.4, open: true, pts: [...round(12, -137), y, ...round(19, -137), y] })),
  ],
  gaps: [domGate, { x: -8595.9, z: 2541, r: 7, y: 15.6 }, { x: round(16.25, 59)[0], z: round(16.25, 59)[1], r: 4.3, y: 0, h: 4.2 }, ...domLevels.map((y) => ({ x: round(16.3, -137)[0], z: round(16.3, -137)[1], r: 4.9, y }))],
  shells: [{ ring: arc(D[0], D[1], 16.25, 0, 350, 35), y0: 0, y1: 15.6, slats: false }],
  roofs: [
    { ring: arc(D[0], D[1], 16.6, 0, 350, 35), hole: arc(D[0], D[1], 7, 0, 330, 11), y: 19.4, color: '#5d6066', posts: true },
    { ring: points('-8661.6,2403.8 -8664.3,2394.5 -8643.6,2387.2 -8640,2396.8'), y: 18.6, color: '#a9b0b5', posts: true },
  ],
};

// --- Pasaż Grunwaldzki: inside the building, no cars on the roof. Entrances and driveway from the map; the floors, ---
// --- which nobody has mapped, are a guess: the ground and two above it in the western wing ---------------------------
const P0 = [-9188.3, 1262] as const;
const pas = (t: number, o: number): [number, number] => [P0[0] - 0.92 * t - 0.392 * o, P0[1] - 0.392 * t + 0.92 * o];
const PAS = { up: 11.15, down: 16.65, t0: 10, t1: 50, levels: [0, 3.7, 7.4] };
const pasHole: Ring = [...pas(PAS.t0, 8.4), ...pas(PAS.t1, 8.4), ...pas(PAS.t1, 19.4), ...pas(PAS.t0, 19.4)];
/** Where the stunt ramp on the top floor leads out through the wall */
export const PASAZ_EXIT = [-9202.2, 1295.5] as const;
/** The ground floor with its two driveways */
export const pasazRoom = points('-9142.6,1261.2 -9173.2,1248.6 -9195.6,1298.3 -9260.4,1270.5 -9263.4,1219 -9262.9,1206 -9264.7,1198 -9266.3,1181.6 -9258.5,1182.5 -9248.5,1194 -9247.5,1209 -9222,1220 -9186,1236.4 -9172,1238.8 -9138.9,1252.8');
const pasLanes = (ground: boolean): Ring[] => [
  points(`${ground ? '-9139,1259.2 -9173.2,1244.4 -9178.2,1243.9 ' : ''}-9181.7,1246.3 -9194.8,1277.7 -9197,1283.3 -9200.1,1285.7 -9204,1285.5 -9244.2,1269.3 -9249.6,1266.4 -9252.5,1260.9 -9252.4,1250.4 -9253.8,1215${ground ? ' -9253.8,1204.5 -9256.8,1196.2 -9266.1,1186.4' : ''}`),
  points('-9188.3,1262 -9252.4,1234.7'), points('-9182.1,1247.5 -9252.9,1217.4'),
  [...pas(1, PAS.up), ...pas(PAS.t0, PAS.up)], [...pas(PAS.t1, PAS.up), ...pas(64, PAS.up)],
  [...pas(PAS.t0, PAS.down), ...pas(1, PAS.down)], [...pas(64, PAS.down), ...pas(PAS.t1, PAS.down)],
];
export const pasazPark: CarPark = {
  x: -9169, z: 1181, ground: -11.75, parapet: '#c9c8c2', accent: '#5f7d76',
  floors: PAS.levels.map((y, i): Floor => ({
    y, edge: 'wall', ceil: TOP, half: 2.75, lanes: pasLanes(!i), holes: i ? [pasHole] : undefined, clear: i === 2 ? [pasHole, points('-9191.5,1278 -9198,1275.5 -9206.5,1296 -9199.5,1299')] : [pasHole], above: i < 2 ? [pasHole] : undefined,
    ring: i ? points('-9174,1250 -9195.6,1298.3 -9260.4,1270.5 -9263.2,1222 -9262.6,1208.5 -9247.5,1209.5 -9222,1220.5 -9186,1236.8 -9175,1240.5') : pasazRoom,
  })),
  ramps: [0, 1].flatMap((i) => {
    const [y0, y1] = [PAS.levels[i] - (i ? 0 : 0.05), PAS.levels[i + 1]];
    return [
      { half: 2.6, pts: [...pas(PAS.t0, PAS.up), y0, ...pas(PAS.t1, PAS.up), y1] },
      { half: 2.6, pts: [...pas(PAS.t0, PAS.down), y1, ...pas(PAS.t1, PAS.down), y0] },
    ];
  }),
  gaps: [
    { x: PASAZ_EXIT[0], z: PASAZ_EXIT[1], r: 2.8, y: 7.4 },
    { x: -9140.7, z: 1257, r: 3.9, y: 0, h: 4 }, { x: -9266, z: 1187, r: 4, y: 0, h: 4 },
    ...PAS.levels.flatMap((y, i): Gap[] => [
      ...(i ? [pas(PAS.t1, PAS.up), pas(PAS.t0, PAS.down)] : []), ...(i < 2 ? [pas(PAS.t0, PAS.up), pas(PAS.t1, PAS.down)] : []),
    ].map(([x, z]) => ({ x, z, r: 2.7, y }))),
  ],
};

// --- Centrum Korona: a building of its own beside the hypermarket, four floors and the roof --------------------------
const K = { storey: 3.5, n: 4, north: -12632.6, south: -12554.5, half: 2.55 };
const korRing = points('-12563.3,-797.9 -12554,-797.8 -12554,-792.4 -12563.5,-792.3 -12563.6,-788.7 -12632.1,-790.1 -12632,-793.5 -12635.7,-793.4 -12635.4,-836.4 -12631,-841.8 -12625.8,-844.6 -12617,-849.5 -12600.2,-852.1 -12554.9,-851.3 -12554.9,-846.2 -12551,-846.2 -12551.1,-843.2 -12551.7,-806.8 -12553,-806.9 -12553,-799.6 -12563.3,-799.6');
// Down along the north side from the east end, up along the south side to the east end
const korDown = [-833, -803] as const;
const korUp = [-814, -841] as const;
const korHoles = [box(K.north - K.half, korDown[0], K.north + K.half, korDown[1]), box(K.south - K.half, korUp[1], K.south + K.half, korUp[0])];
const korLanes = [
  '-12554.5,-841 -12556.5,-845 -12562,-845 -12570,-843.2 -12605.8,-843.4 -12616.5,-842.4 -12625.5,-837.3 -12627.4,-834 -12627.4,-798.6',
  '-12625.5,-837.3 -12632.6,-834', '-12612,-843 -12612,-798.6', '-12596.4,-843 -12596.4,-798.6', '-12580.7,-843 -12580.7,-798.6', '-12564.9,-843 -12564.9,-805',
].map(points);
const korWays = ['-12632.6,-803 -12632.6,-798.6 -12564.9,-798.6 -12564.9,-806 -12560,-809.5 -12554.5,-814', '-12627.4,-798.6 -12635.6,-799'].map(points);
export const koronaPark: CarPark = {
  x: -12594, z: -821, ground: -9.2, signs: [{ from: [-12550.9, -846], to: [-12550.9, -839.5], y: 4, text: 'PARKING' }], parapet: '#a8a49c', accent: '#7cc4bd',
  floors: Array.from({ length: K.n + 1 }, (_, i): Floor => ({
    y: i * K.storey, ring: korRing, edge: 'rail', lanes: korLanes, ways: korWays, clear: [box(-12632, -796, -12554, -788), box(-12562.5, -839, -12557, -830), ...korHoles, ...(i === K.n ? [box(-12632, -846.5, -12617, -840.5)] : [])],
    holes: i ? korHoles : undefined, ceil: i < K.n ? K.storey - 0.3 : undefined, above: i < K.n ? korHoles : undefined,
    blocks: [{ ring: box(-12626.5, -795.2, -12605.5, -790.6), h: i < K.n ? K.storey - 0.3 : 2.8, color: '#7cc4bd' }],
  })),
  ramps: Array.from({ length: K.n }, (_, i) => [
    { half: K.half, pts: [K.north, korDown[0], (i + 1) * K.storey, K.north, korDown[1], i * K.storey - (i ? 0 : 0.05)] },
    { half: K.half, pts: [K.south, korUp[0], i * K.storey - (i ? 0 : 0.05), K.south, korUp[1], (i + 1) * K.storey] },
  ]).flat(),
  gaps: [
    { x: -12627.8, z: -843.5, r: 4, y: K.n * K.storey },
    { x: -12551.1, z: -843.7, r: 2.8, y: 0 }, { x: -12635.6, z: -799, r: 2.9, y: 0 },
    ...Array.from({ length: K.n + 1 }, (_, i): Gap[] => [
      ...(i ? [[K.north, korDown[0]], [K.south, korUp[1]]] : []), ...(i < K.n ? [[K.north, korDown[1]], [K.south, korUp[0]]] : []),
    ].map(([x, z]) => ({ x, z, r: 2.65, y: i * K.storey }))).flat(),
  ],
  roofs: [box(-12635.9, -834, -12629.9, -793.5), box(-12557.3, -847.4, -12551.2, -807.9)].map((ring) => ({ ring, y: K.n * K.storey + 3.2, color: '#7cc4bd', posts: true })),
};

// --- Magnolia Park: the roof of the Castorama towards Legnicka street, two ramps up and one down along the mall -------
/** Height of the store on the map */
const M = 7;
const magRing = points('-9601.6,6296.8 -9595.5,6289.3 -9590.7,6293 -9573.5,6271.6 -9535.7,6301.3 -9529.6,6294.2 -9523.7,6298.7 -9493.6,6261.2 -9488.3,6265.1 -9406.4,6328.5 -9430.7,6358.3 -9433.5,6355.9 -9441.5,6365.7 -9438.6,6368 -9441.6,6370.1 -9444.8,6370.1 -9451.8,6365.1 -9463.8,6382 -9492.1,6359.6 -9504.8,6376 -9597.6,6302.3 -9597.5,6300.2');
const magLanes = [
  '-9599,6298.9 -9595.8,6296.5 -9591,6297.9 -9580.2,6305.8 -9506.7,6365.1 -9496.2,6350.8 -9533.9,6321.4 -9581,6285.1 -9591,6297.9', '-9521.4,6305.5 -9532.7,6297.4',
  '-9533.9,6321.4 -9497,6274.2 -9493.4,6272.7 -9490.1,6274.1 -9422.6,6326.6 -9420.3,6329.8 -9420.7,6333.8 -9436.9,6353.7 -9439.8,6354.6 -9442.6,6353.5 -9448.1,6349.2 -9514.2,6296.4',
  '-9453.6,6367.4 -9457.7,6361.2 -9523.8,6308.6', '-9448.1,6349.2 -9467.5,6373.5 -9496.2,6350.8', '-9504.5,6283.9 -9428.6,6343.4',
  '-9581,6285.1 -9572.2,6274.6', '-9572.6,6291.6 -9563,6279.1', '-9560.1,6301.2 -9550.5,6289', '-9547.1,6311.2 -9537.6,6299.3',
].map(points);
const magBlocks: Block[] = ['-9469.2,6363.2 -9473.5,6359.9 -9469.5,6356.4 -9465.2,6360.1', '-9436.5,6327 -9440.8,6324 -9437.4,6320.3 -9433.2,6323.6', '-9461.1,6293.5 -9469.2,6286.2 -9467.5,6283.7 -9458.9,6291'].map((t) => ({ ring: points(t), h: 1.6, color: '#d6d4cd' }));
/** Walls of the store: the deck without the corner that the ramp down passes under */
export const castoramaRing: Ring = [...points('-9593,6299 -9590.7,6293'), ...magRing.slice(6, -4), ...points('-9593.5,6305.5')];
export const magnoliaPark: CarPark = {
  x: -9505, z: 6321, ground: -11.75, signs: [{ from: [-9504.8, 6376], to: [-9515, 6367.9], y: M - 1.35, text: 'PARKING' }], parapet: '#c9c7c0', accent: '#6e2f38',
  floors: [
    { y: M, ring: magRing, edge: 'rail', blocks: magBlocks, lanes: magLanes, clear: [points('-9468.6,6369.7 -9472.6,6374.7 -9462,6383 -9457.5,6377')] },
  ],
  ramps: [
    { half: 2.6, pts: graded(points('-9529,6375 -9532,6367 -9535.5,6360.5 -9546.3,6350.5 -9599.1,6309 -9600.8,6306.2 -9600.9,6303 -9599.6,6299.8 -9596.4,6297'), -0.1, M, 18, 14) },
    { half: 2.6, pts: graded(points('-9396,6320 -9401,6326 -9419,6349 -9436,6370 -9438.6,6372.2 -9441.4,6373.4 -9444.4,6373.4 -9447.4,6372 -9453.4,6367'), -0.1, M, 4, 6) },
    { half: 2.4, pts: graded(points('-9526,6302.2 -9532.7,6297.4 -9563.9,6272.6 -9568.9,6268.7 -9571.3,6268 -9574.1,6268.6 -9576.4,6270.1 -9579.1,6273.4 -9593.7,6292.7 -9598,6299 -9600.5,6302 -9605,6302.6'), M, -0.1, 11, 10) },
  ],
  gaps: [{ x: -9461.2, z: 6378.4, r: 2.8, y: M }, { x: -9598.5, z: 6300, r: 6.5, y: 0 }, { x: -9598.8, z: 6299.6, r: 4.2, y: M }, { x: -9450, z: 6367.4, r: 4.6, y: M }, { x: -9532, z: 6298, r: 3.8, y: M }],
  roofs: [{ ring: points('-9601,6296 -9595.5,6289.3 -9590.7,6293 -9573.5,6271.6 -9535.7,6301.3 -9530.2,6293.8 -9547.5,6277.4 -9551.4,6274.2 -9546.4,6267.9 -9559.6,6257.6 -9564.6,6263.8 -9572,6257.8 -9591.9,6282.8 -9596.8,6278.8 -9601.5,6285'), y: M + 3.9, color: '#6f7276', posts: true }],
};

/** Ground under the ramps outside of the outline: bare of lamps, parked cars and the bridges of the map */
export const rampRings = (p: CarPark): Ring[] => p.ramps.filter((r) => !r.open && r.pts.length < 60)
  .map((r) => { const [a, b] = [side(r.pts, r.half + 1.2), side(r.pts, -r.half - 1.2)]; const back: Ring = []; for (let i = b.length - 2; i >= 0; i -= 2) back.push(b[i], b[i + 1]); return [...a, ...back]; });
