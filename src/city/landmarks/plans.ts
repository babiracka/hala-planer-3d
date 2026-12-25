import type { Ring } from '../tileFormat';

/** Measures shared by the models and the walls physics feels. No three.js in here */

/** Train shed of the main station: `across` the tracks from the station building, `along` them to the east (m) */
export const shedPoint = (across: number, along: number): [number, number] => [-7535.3 + 0.98823 * across + 0.153 * along, 2737.3 + 0.153 * across - 0.98823 * along];
/** Rows of columns, all 3 m or more off the nearest track */
export const SHED_ROWS = [0, 22.3, 43.1, 64, 85];
export const SHED_LENGTH = 223;
export const SHED_BAY = 223 / 18;

export const square = (x: number, z: number, r: number): Ring => [x - r, z - r, x + r, z - r, x + r, z + r, x - r, z + r];
export function shedColumns(): Ring[] {
  const out: Ring[] = [];
  for (const row of SHED_ROWS) for (let i = 0; i <= 18; i++) { const [x, z] = shedPoint(row, i * SHED_BAY); out.push(square(x, z, 0.3)); }
  return out;
}

export const points = (text: string): Ring => text.trim().split(/[\s,]+/).map(Number);

/** Where a ray from (cx, cz) at angle `a` leaves a ring (the furthest crossing) */
export function rayHit(cx: number, cz: number, a: number, r: Ring): [number, number] {
  const [dx, dz] = [Math.cos(a), Math.sin(a)];
  let best = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [ax, az, ex, ez] = [r[j] - cx, r[j + 1] - cz, r[i] - r[j], r[i + 1] - r[j + 1]];
    const det = dx * ez - dz * ex;
    if (Math.abs(det) < 1e-9) continue;
    const t = (ax * ez - az * ex) / det;
    const s = (ax * dz - az * dx) / det;
    if (s >= 0 && s <= 1 && t > best) best = t;
  }
  return [cx + dx * best, cz + dz * best];
}

/** Strip along a line a-b between the offsets `from` and `to`, to the left of it when positive */
export function strip(ax: number, az: number, bx: number, bz: number, from: number, to: number): Ring {
  const l = Math.hypot(bx - ax, bz - az) || 1;
  const [nx, nz] = [-(bz - az) / l, (bx - ax) / l];
  return [ax + nx * from, az + nz * from, bx + nx * from, bz + nz * from, bx + nx * to, bz + nz * to, ax + nx * to, az + nz * to];
}

// --- Tarczyński Arena ---
export const ARENA = {
  x: -11962, z: 9411,
  /** The ground outside and the pitch, the esplanade around the stadium, the top of the membrane */
  ground: -13.9, deck: -8.2, top: 25.6,
  /** From the service road through esplanade and stands to a corner of the pitch */
  gate: { half: 3.4, height: 4.7, pts: [-11842.5, 9506.3, -11911, 9442.6] },
  outline: points('-12092.5,9444.6 -12083.5,9464.7 -12069.7,9483.3 -12047.6,9501.7 -12021.6,9514.5 -11999.1,9520.6 -11973.5,9522.9 -11950.9,9522.2 -11921,9517.1 -11895.3,9507 -11872.2,9492.9 -11853.7,9475 -11839.4,9455.8 -11831.5,9439.6 -11826.5,9418.5 -11826.5,9396.9 -11829.8,9380.8 -11836.5,9363.4 -11845.9,9348.5 -11861.9,9332 -11882.3,9318.1 -11908.2,9306.8 -11932.5,9300.6 -11956.7,9299.2 -11981.8,9301.4 -12007,9307 -12033.4,9318.4 -12053.6,9332.5 -12068.7,9346.2 -12084.5,9367.1 -12092.2,9384.9 -12096.6,9406.4 -12096.7,9425'),
  /** Foot of the stands */
  inner: points('-12027.2,9433.9 -12025.1,9445.9 -12021.6,9455.7 -12014.8,9460.5 -12010,9462.2 -11996.8,9462.2 -11978.7,9461.9 -11959.7,9460.4 -11940,9457.9 -11921,9454.4 -11909.7,9452.1 -11904.2,9449.5 -11899.1,9443.3 -11897.8,9438 -11897.6,9432.9 -11898.3,9416.3 -11899.5,9402.9 -11902.7,9381.9 -11906.4,9372.1 -11912.6,9367 -11917.9,9365.6 -11937.1,9365.7 -11961.8,9367.2 -11986.8,9370.1 -12014.3,9374.6 -12023.7,9378.1 -12029.8,9387 -12030.4,9394.5 -12029.7,9412.2 -12028.4,9425.5'),
  esplanade: points('-11893.4,9289.2 -11894.3,9291.5 -11908.6,9286.6 -11907.7,9284.1 -11938.4,9272.7 -11939.5,9275.3 -11953.6,9269.7 -11952.7,9267.2 -12004.1,9245.5 -12041.1,9228.2 -12042.4,9230.7 -12055.9,9223.9 -12054.8,9221.5 -12084.6,9206 -12086,9208.4 -12098.2,9201.7 -12096.9,9199.3 -12102.9,9196 -12141.6,9294.7 -12139.7,9302.5 -12137,9315.9 -12135.9,9325.1 -12135.1,9337 -12132.4,9336.9 -12131.9,9349.3 -12134.6,9349.6 -12134.5,9368.5 -12134,9379.6 -12132.5,9394.3 -12132.4,9396.9 -12131.1,9405.8 -12129,9417.4 -12126.3,9416.8 -12122.6,9433.2 -12125.1,9434 -12122.4,9443.9 -12119.7,9443.1 -12114,9459.2 -12116.7,9460.1 -12115.2,9464 -12111,9471.4 -12108.8,9469.9 -12099.5,9484.3 -12101.8,9485.8 -12100.2,9488.1 -12097.8,9491 -12090.2,9499.5 -12084,9505.2 -12076.1,9511.4 -12069.5,9516.2 -12063.1,9520.3 -12061.9,9517.8 -12046.9,9525.7 -12048,9528.2 -12037.7,9532.6 -12028,9536 -12027.5,9533.4 -12011,9538.3 -12011.6,9540.8 -12000.1,9543.1 -11999.7,9540.5 -11983,9542.6 -11983.2,9545.2 -11970.3,9545.5 -11958.8,9545.1 -11946.7,9544 -11935.6,9542.2 -11923.6,9539.2 -11924.4,9536.8 -11908.3,9531.5 -11907.2,9534 -11900.9,9531.3 -11902.1,9528.9 -11887,9521.7 -11885.5,9524 -11879.9,9521.2 -11881.3,9518.7 -11866.5,9510.4 -11865.2,9512.7 -11854,9505.8 -11840.4,9496.7 -11841.9,9494.5 -11828.2,9484.5 -11826.7,9486.4 -11809.4,9472.2 -11796.2,9460.9 -11797.8,9458.7 -11784.3,9448.4 -11782.7,9450.6 -11766.8,9440.4 -11754.8,9434.1 -11745.7,9429.9 -11746.6,9427.2 -11734.8,9422.6 -11736.8,9415.9 -11705.4,9337.9 -11734.7,9332.2 -11735.2,9334.8 -11750.1,9331.7 -11749.5,9329 -11784,9321.1 -11794.2,9318.6 -11794.8,9321.1 -11812.8,9316.3 -11812.2,9313.8 -11855.3,9301.4 -11856.1,9304.1 -11870.6,9299.4 -11869.8,9296.9'),
  /** Round openings in the esplanade: x, z, radius */
  wells: [[-12026, 9266.7, 10.5], [-12090.5, 9245.2, 15], [-12083.6, 9304, 21.9], [-11802.8, 9419.7, 15.3], [-11799, 9355.2, 19.8], [-11746.4, 9376.2, 10.5]],
  /** Round pavilions on it: x, z, radius */
  pavilions: [[-11805.5, 9392.5, 7.5], [-11763, 9407.5, 6], [-11840.5, 9324, 5.8], [-11745.5, 9343.5, 5.6], [-12103, 9335, 6], [-12111.5, 9278, 5.8], [-12065.5, 9261, 7.8], [-11999.5, 9276, 5.8]],
};

/** Flights of stairs in the notches of the esplanade's edge: outer foot a-b and how deep they are */
export function arenaStairs(): Ring[] {
  const r = ARENA.esplanade;
  const n = r.length / 2;
  const p = (i: number): [number, number] => [r[((i + n) % n) * 2], r[((i + n) % n) * 2 + 1]];
  const out: Ring[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    const [u, v, w] = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(d[0] - c[0], d[1] - c[1]), Math.hypot(c[0] - b[0], c[1] - b[1])];
    if (u > 2 && u < 3.1 && v > 2 && v < 3.1 && w > 10 && w < 22) out.push([...a, ...b, ...c, ...d]);
  }
  return out;
}

const circle = (x: number, z: number, r: number, n: number): Ring => Array.from({ length: n * 2 }, (_, i) => (i % 2 ? z + Math.sin(((i - 1) / n) * Math.PI) * r : x + Math.cos((i / n) * Math.PI) * r));
export const arenaWells = (): Ring[] => ARENA.wells.map(([x, z, r]) => circle(x, z, r, 20));

/** Markings of a field given by its corners: every item a thin strip. `u`, `v` = 0..1 along the long and the short side */
function field(c: Ring, w: number): { line: (u0: number, v0: number, u1: number, v1: number) => Ring; band: (u0: number, u1: number) => Ring } {
  const at = (u: number, v: number): [number, number] => [c[0] + (c[2] - c[0]) * u + (c[6] - c[0]) * v, c[1] + (c[3] - c[1]) * u + (c[7] - c[1]) * v];
  return {
    line: (u0, v0, u1, v1) => { const [a, b] = [at(u0, v0), at(u1, v1)]; return strip(a[0], a[1], b[0], b[1], -w / 2, w / 2); },
    band: (u0, u1) => [...at(u0, 0), ...at(u1, 0), ...at(u1, 1), ...at(u0, 1)],
  };
}

export interface Ground { kind: number; ring: Ring; color?: number }
const [PITCH, PLAZA] = [9, 11]; // AREA of tileFormat

/** Football pitch 105 x 68 m with its lines, on a dark surround */
export function arenaGrounds(): Ground[] {
  // Corners so that u runs north to south
  const c = [-12021, 9384, -11916.6, 9373.3, -11909.6, 9441.6, -12014.1, 9452.4];
  const f = field(c, 0.18);
  const out: Ground[] = [{ kind: PLAZA, ring: ARENA.inner, color: 0x6d7468 }];
  for (let i = 0; i < 14; i++) out.push({ kind: PITCH, ring: f.band(i / 14, (i + 1) / 14), color: i % 2 ? 0x548a3c : 0x64a046 });
  const line = (u0: number, v0: number, u1: number, v1: number) => out.push({ kind: PITCH, ring: f.line(u0, v0, u1, v1), color: 0xf2f4ee });
  line(0, 0, 1, 0); line(0, 1, 1, 1); line(0, 0, 0, 1); line(1, 0, 1, 1); line(0.5, 0, 0.5, 1);
  for (const [d, h] of [[16.5 / 105, 20.16 / 68], [5.5 / 105, 9.16 / 68]]) for (const s of [0, 1]) {
    const u = s ? 1 - d : d;
    line(s, 0.5 - h, u, 0.5 - h); line(s, 0.5 + h, u, 0.5 + h); line(u, 0.5 - h, u, 0.5 + h);
  }
  for (let i = 0; i < 24; i++) { const p = (k: number): [number, number] => [0.5 + (Math.cos((k / 12) * Math.PI) * 9.15) / 105, 0.5 + (Math.sin((k / 12) * Math.PI) * 9.15) / 68]; const [a, b] = [p(i), p(i + 1)]; line(a[0], a[1], b[0], b[1]); }
  return out;
}

// --- Stadion Olimpijski ---
/** Moves an open line sideways, to its left when positive */
export function shift(r: Ring, d: number): Ring {
  const n = r.length / 2;
  const out: Ring = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
    const [dx, dz] = [r[b * 2] - r[a * 2], r[b * 2 + 1] - r[a * 2 + 1]];
    const l = Math.hypot(dx, dz) || 1;
    out.push(r[i * 2] - (dz / l) * d, r[i * 2 + 1] + (dx / l) * d);
  }
  return out;
}
export const back = (r: Ring): Ring => { const out: Ring = []; for (let i = r.length - 2; i >= 0; i -= 2) out.push(r[i], r[i + 1]); return out; };
/** Band between two lines that run the same way */
export const between = (a: Ring, b: Ring): Ring => [...a, ...back(b)];

export const OLYMPIC = {
  x: -10060, z: -1389,
  ground: -11.8, field: -12.8,
  track: points('-10133.8,-1380.3 -10131.4,-1369.6 -10128.8,-1364.2 -10118.5,-1352.2 -10108.2,-1345.6 -10095.8,-1342.1 -10087.3,-1341.4 -10023.2,-1348.9 -10009.9,-1352.4 -10003.1,-1356.4 -9997.7,-1360.9 -9989.8,-1371.9 -9985.6,-1383.3 -9984.4,-1390.8 -9984.5,-1399.8 -9986.3,-1408.2 -9990.2,-1416.6 -9996.4,-1423.7 -10003.1,-1429.6 -10011.9,-1433.9 -10027.5,-1437.2 -10095.8,-1428.7 -10109.2,-1424.2 -10121.4,-1414.8 -10126.9,-1407.3 -10130.5,-1399.9 -10133.6,-1388'),
  /** Covered stand in the west and the open one in the east: foot and back */
  west: [points('-10138,-1352 -10132,-1344 -10118,-1334.6 -10106,-1330 -10087,-1327.5 -10066,-1330 -10046,-1332 -10025,-1335 -10007,-1339.6 -9989,-1348.6 -9975,-1359'), points('-10156,-1338 -10148,-1328 -10128,-1313.7 -10109,-1309 -10086,-1309 -10064,-1310.5 -10043,-1313.4 -10022,-1317 -10001,-1322 -9979,-1329.5 -9960,-1341')],
  east: [points('-9992,-1434 -10008,-1440 -10027,-1443 -10060,-1439.5 -10100,-1433.5 -10118,-1424'), points('-9976,-1455 -9998,-1461 -10022,-1462.5 -10050,-1461.5 -10077,-1458.5 -10113,-1451 -10132,-1443')],
  roof: [points('-10161.6,-1337.8 -10156.9,-1331.1 -10148.9,-1323.5 -10138.4,-1316.1 -10129.5,-1311.1 -10114.9,-1306.1 -10103.2,-1304.8 -10079.2,-1305.2 -10047.5,-1308.7 -10016.5,-1313.1 -9999.9,-1317 -9987.2,-1322.5 -9974.5,-1330.7 -9966.2,-1340 -9958.4,-1350.2 -9952.5,-1364'), points('-10136.4,-1355.1 -10132.6,-1350 -10126.3,-1344 -10117.1,-1338.1 -10112.3,-1335.5 -10101,-1332.4 -10092.3,-1331.2 -10085,-1331.7 -10021.2,-1339.9 -10007.8,-1342.9 -9993.6,-1350.1 -9989.3,-1353.6 -9979.3,-1365.9 -9974.9,-1374.8')],
  /** Brick wall around, in pieces between the gates; the street is on its right, the gallery on its left */
  walls: [
    back(points('-10192.3,-1361.8 -10187.7,-1349.4 -10181.1,-1338.3 -10176.5,-1332.7')),
    back(points('-10171.5,-1327.2 -10163.8,-1320.8 -10153.6,-1314.2 -10138.8,-1308.1 -10130.6,-1305.9 -10106.1,-1303.4 -10085.8,-1303.1 -10073.5,-1303.7')),
    back(points('-10073.8,-1307.8 -10027.6,-1313.8')),
    back(points('-10027.1,-1309.6 -10005.7,-1314.1 -9986.1,-1319.6 -9967,-1327.2 -9950,-1338.5 -9935.7,-1355.6')),
    back(points('-9946.6,-1452.5 -9953,-1457.8 -9964.7,-1465 -9973.8,-1469.2 -9984.7,-1472.4 -9995.6,-1474 -10021.1,-1475.5 -10043.2,-1475 -10061.6,-1473.4')),
    back(points('-10076.4,-1471.6 -10089.4,-1469.5 -10110.9,-1464.8 -10143.3,-1454.4 -10157.1,-1447.2 -10167.1,-1439.7 -10176.1,-1430.9 -10183,-1421.8 -10189.4,-1409.5 -10192.9,-1399 -10194.3,-1390.1 -10194.6,-1381.5')),
  ],
  tower: points('-10067.1,-1474.8 -10066.5,-1470 -10071.9,-1469.4 -10072.5,-1474.2'),
  towerBase: points('-10060.7,-1469.5 -10060.5,-1465.2 -10076.2,-1463.4 -10076.8,-1467.3'),
  northGate: points('-10193.8,-1375 -10191.2,-1367.6 -10200.8,-1366.9 -10201.3,-1374.2'),
  gateSides: [points('-10201.3,-1367.6 -10191.2,-1367.6 -10191.8,-1361.6 -10200.4,-1360.9'), points('-10201.7,-1374.2 -10202.2,-1381.5 -10194.4,-1382 -10193.8,-1375')],
  /** South front: middle block, ticket halls under the canopies, canopies */
  middle: points('-9921.7,-1412.4 -9920.3,-1401.4 -9934.7,-1399.6 -9936.1,-1410.5'),
  halls: [points('-9928.5,-1364.5 -9935.2,-1369 -9933.2,-1373.6 -9930.4,-1382.9 -9923.8,-1383.8 -9920,-1377.5 -9913.4,-1370.7 -9912.9,-1366.5'), points('-9936,-1428.4 -9939,-1433.7 -9944.3,-1440.9 -9939.2,-1446.7 -9924.5,-1448.6 -9922.6,-1444.8 -9925.8,-1439.9 -9927.9,-1435.5 -9930,-1429.1')],
  canopies: [
    points('-9937.8,-1376.5 -9934.9,-1387.4 -9934,-1399.6 -9924.4,-1400.9 -9922.1,-1393.4 -9915.5,-1381.4 -9910,-1375.6 -9905,-1371.9 -9903.9,-1362.4 -9920.8,-1360.3 -9926.9,-1355.1 -9941.4,-1361.3 -9943,-1365.2'),
    points('-9950,-1444.6 -9947.3,-1451 -9940,-1455.7 -9932.7,-1452 -9918.9,-1453.8 -9914.3,-1444.7 -9917.5,-1441.1 -9920.9,-1435.7 -9923.6,-1429.8 -9925.9,-1418.7 -9926,-1411.9 -9935.4,-1410.7 -9937.6,-1418.1 -9942.1,-1427.9 -9946.9,-1434.9 -9952.8,-1441.6'),
  ],
  /** Colonnade around the forecourt: inner and outer line of its columns */
  colonnade: [
    [points('-9923,-1400.6 -9919,-1390 -9912,-1379.5 -9904.5,-1373.4 -9896,-1370.4 -9887,-1370'), points('-9876.7,-1371.6 -9870.5,-1375.6 -9865,-1381.6 -9860.6,-1389.6 -9857.5,-1398 -9856.3,-1410.8')],
    [points('-9923.8,-1412.6 -9923.2,-1424 -9919,-1435.4 -9911.6,-1444.6 -9903,-1449.8 -9893,-1452.6'), points('-9887,-1452.6 -9879.5,-1450.8 -9870.5,-1445 -9863.5,-1436.6 -9859,-1427.6 -9857,-1420')],
  ],
  /** Drive through the middle block, from the forecourt to the track */
  gate: { half: 2.9, height: 4.3, pts: [-9916, -1407.6, -9940, -1404.5] },
  /** Hut of the bookmaker (speedway/), inside the south gate: middle of its front, local +Z looks away from it */
  betting: { x: -9962, z: -1420, rotY: 0.3 },
  masts: [[-9963, -1316], [-10137, -1293], [-9986, -1486], [-10158, -1464]] as Array<[number, number]>,
};

/** Points every `step` metres along an open line */
export function stations(r: Ring, step: number): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  let total = 0;
  for (let i = 2; i < r.length; i += 2) total += Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]);
  const n = Math.max(1, Math.round(total / step));
  let i = 2;
  let from = 0;
  for (let k = 0; k <= n; k++) {
    const s = (total * k) / n;
    let l = Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]);
    while (from + l < s - 1e-6 && i + 2 < r.length) { from += l; i += 2; l = Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]); }
    const t = (s - from) / l;
    out.push([r[i - 2] + (r[i] - r[i - 2]) * t, r[i - 1] + (r[i + 1] - r[i - 1]) * t, (r[i] - r[i - 2]) / l, (r[i + 1] - r[i - 1]) / l]);
  }
  return out;
}

/** Every column that a car may hit */
export function olympicColumns(): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const w of OLYMPIC.walls) for (const [x, z] of stations(shift(w, 6.5), 5.5)) out.push([x, z]);
  for (const c of OLYMPIC.colonnade) for (const l of c) for (const [x, z] of stations(l, 5)) out.push([x, z]);
  return out;
}

/** Boards around the speedway track, open towards the forecourt */
export function olympicFence(): Ring[] {
  const t = OLYMPIC.track;
  const p = stations([...t, t[0], t[1]], 5);
  const runs: Ring[] = [[]];
  for (const [x, z] of p) { if (x > -9992 && Math.abs(z + 1391) < 7) { if (runs[runs.length - 1].length) runs.push([]); continue; } runs[runs.length - 1].push(x, z); }
  return runs.filter((r) => r.length >= 4);
}

/** Speedway track, lawn and an American football field, which is what is played there */
export function olympicGrounds(): Ground[] {
  const c = [-10107.6, -1357.8, -10003.2, -1371.6, -10009.6, -1420.2, -10114, -1406.4];
  const f = field(c, 0.16);
  const t = OLYMPIC.track;
  const lawn: Ring = [];
  for (let i = 0; i < t.length; i += 2) { const [dx, dz] = [OLYMPIC.x - t[i], OLYMPIC.z - t[i + 1]]; const l = Math.hypot(dx, dz); lawn.push(t[i] + (dx / l) * 9, t[i + 1] + (dz / l) * 9); }
  const SAND = 8;
  const out: Ground[] = [{ kind: SAND, ring: t, color: 0x8f5f3f }, { kind: PITCH, ring: lawn, color: 0x5b8d41 }];
  const line = (u0: number, v0: number, u1: number, v1: number) => out.push({ kind: PITCH, ring: f.line(u0, v0, u1, v1), color: 0xeef0ea });
  const end = 9.14 / 105.3;
  for (let i = 0; i < 10; i++) out.push({ kind: PITCH, ring: f.band(end + ((1 - 2 * end) * i) / 10, end + ((1 - 2 * end) * (i + 1)) / 10), color: i % 2 ? 0x55863d : 0x639647 });
  for (const u of [0, 1 - end]) out.push({ kind: PITCH, ring: f.band(u, u + end), color: 0x47743a });
  line(0, 0, 1, 0); line(0, 1, 1, 1); line(0, 0, 0, 1); line(1, 0, 1, 1);
  for (let i = 0; i <= 20; i++) { const u = end + ((1 - 2 * end) * i) / 20; line(u, 0, u, 1); }
  return out;
}

/** Feet of the lattice masts: a car passes between them */
export function mastLegs(): Array<[number, number]> {
  return OLYMPIC.masts.flatMap(([x, z]) => {
    const l = Math.hypot(OLYMPIC.x - x, OLYMPIC.z - z);
    const [dx, dz] = [((OLYMPIC.x - x) / l) * 4.5, ((OLYMPIC.z - z) / l) * 4.5];
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]): [number, number] => [x + dx * u - dz * v, z + dz * u + dx * v]);
  });
}

// --- Grunwaldzki Bridge ---
export const BRIDGE = {
  /** The mapped roadway from bank to bank */
  from: [-8819.1, 1591.3], to: [-8774.2, 1696.6],
  deck: -7.3,
  /** Gateways: how far from either end, piers and bands off the middle, the bands' anchors behind them */
  inset: 2, side: 11.2, anchor: 9,
} as const;

/** Anchor blocks behind the gateways, clear of roadway and paths */
export function bridgeAnchors(): Ring[] {
  const { from: [ax, az], to: [bx, bz], inset, side, anchor } = BRIDGE;
  const l = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
  const out: Ring[] = [];
  for (const s of [inset - anchor - 0.8, l - inset + anchor + 0.8]) for (const t of [-side, side]) out.push(strip(ax + ux * (s - 2), az + uz * (s - 2), ax + ux * (s + 2), az + uz * (s + 2), t - 1.3, t + 1.3));
  return out;
}

// --- Centennial Hall ---
export const NEEDLE = { x: -8655.2, z: 33.6, ground: -12.7, height: 96, feet: [[-8661.2, 34.3], [-8650.4, 39.5], [-8651.2, 27.5]] as ReadonlyArray<readonly [number, number]> };

/** The needle's legs as far as they are lower than a car: from the foot a good half of the way in */
export const needleLegs = (): Ring[] => NEEDLE.feet.map(([x, z]) => strip(x, z, x + (NEEDLE.x - x) * 0.58, z + (NEEDLE.z - z) * 0.58, -0.6, 0.6));

export const CATHEDRAL_PORCH: Ring = points('-9290.9,2128.8 -9289.9,2132.4 -9287.6,2131.7 -9288,2130.3 -9281.9,2128.7 -9281.5,2130 -9279.4,2129.5 -9280.4,2126.6 -9282.7,2124.5 -9287.8,2124.1');

// --- Tumski Bridge: trusses between roadway and footways ---
export const TUMSKI = { from: [-9340.3, 2366], to: [-9344.3, 2415.5], deck: -9.3, side: 2.5 } as const;
/** In the steel along either side of these bridges, where the map has a street lamp each */
export const inTruss = (x: number, z: number): boolean => ([[TUMSKI, TUMSKI.side], [BRIDGE, BRIDGE.side - 0.3], [ZWIERZYNIECKI, ZWIERZYNIECKI.side]] as const).some(([{ from: [ax, az], to: [bx, bz] }, side]) => {
  const l = Math.hypot(bx - ax, bz - az);
  const s = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l;
  const t = ((x - ax) * (bz - az) - (z - az) * (bx - ax)) / l;
  return s > 0 && s < l && Math.abs(Math.abs(t) - side) < 0.5;
});

// --- Towers on Plac Grunwaldzki: outline from the first balconies up, and the foot below them ---
export const SEDESOWCE = {
  x: -8985, z: 1372, ground: -11,
  towers: [
    { ground: -9.9, outline: [-8926.9, 1414.6, -8948.3, 1425.6, -8956.4, 1410, -8934.7, 1399], core: [-8947.8, 1422.8, -8954, 1410.4, -8935.7, 1401.2, -8929.7, 1413.3] },
    { ground: -11.79, outline: [-8989.4, 1295.9, -9010.8, 1307.1, -9018.6, 1291.9, -8997.1, 1280.9], core: [-9009.9, 1304.6, -9016.1, 1292.6, -8997.8, 1283.2, -8991.7, 1295.2] },
    { ground: -9.54, outline: [-8918.4, 1483.3, -8939.8, 1494.5, -8947.6, 1479.3, -8926.2, 1468.3], core: [-8939, 1492, -8945.2, 1480, -8926.9, 1470.6, -8920.7, 1482.6] },
    { ground: -11.07, outline: [-8977.8, 1460.1, -8999.1, 1471.3, -9006.9, 1456.2, -8985.5, 1445.1], core: [-8998.3, 1468.9, -9004.5, 1456.9, -8986.2, 1447.5, -8980, 1459.5] },
    { ground: -10.51, outline: [-8967.9, 1394.4, -8989.3, 1405.6, -8997.1, 1390.5, -8975.6, 1379.4], core: [-8988.4, 1403.1, -8994.6, 1391.1, -8976.3, 1381.7, -8970.2, 1393.7] },
    { ground: -12.03, outline: [-9037.1, 1268.7, -9058.5, 1279.9, -9066.3, 1264.8, -9044.8, 1253.7], core: [-9057.6, 1277.5, -9063.8, 1265.5, -9045.5, 1256, -9039.4, 1268] },
  ],
} as const;

/** Several rings as one: joined by seams without width, which cancel out in the even-odd test of `inside` */
export function joined(rings: ReadonlyArray<readonly number[]>): Ring {
  const [x, z] = rings[0];
  return rings.flatMap((r) => [x, z, ...r, r[0], r[1]]);
}

/** The ring, moved outwards from its middle by about `d` metres at the corners */
export function grown(r: readonly number[], d: number): Ring {
  const n = r.length / 2;
  let [x, z] = [0, 0];
  for (let i = 0; i < n; i++) { x += r[i * 2] / n; z += r[i * 2 + 1] / n; }
  return Array.from({ length: n }, (_, i) => { const [dx, dz] = [r[i * 2] - x, r[i * 2 + 1] - z]; const f = 1 + d / Math.hypot(dx, dz); return [x + dx * f, z + dz * f]; }).flat();
}

// --- University: the carriage gate and the footway next to it, from the square to the river ---
export const UNI_GATES = {
  carriage: { half: 2.6, top: 5.2, pts: [-9234.1, 2947.7, -9251.6, 2957.7] },
  foot: { half: 1.2, top: 3.8, pts: [-9231.9, 2951.6, -9249.4, 2961.6] },
} as const;

// --- Trzonolinowiec: the hanging floors and the core that holds them, all that reaches the ground ---
export const TRZON = {
  x: -7854.4, z: 2473.1, ground: -11.61,
  core: [-7857.7, 2474.8, -7856, 2469.3, -7850.5, 2471, -7852.3, 2476.5],
  body: [-7859.5, 2463.9, -7845.2, 2468.1, -7849.3, 2482.3, -7863.6, 2478.2],
} as const;
export const pairs = (r: readonly number[]): Array<readonly [number, number]> => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2], r[i * 2 + 1]] as const);

// --- Millennium Bridge: a point between the roadways and their direction, towards the north ---
export const MILENIJNY = {
  x: -11198.5, z: 6061.65, ux: -0.59247, uz: -0.80559, ground: -19.1,
  /** How far along the bridge the pylons stand, and off its middle; clear of the roadways (8.4 m) */
  pylons: [51, 204], side: 9.5, height: 50,
} as const;
export const milenijnyAt = (s: number, t: number): [number, number] => [MILENIJNY.x + MILENIJNY.ux * s + MILENIJNY.uz * t, MILENIJNY.z + MILENIJNY.uz * s - MILENIJNY.ux * t];
export const milenijnyRect = (s0: number, s1: number, t0: number, t1: number): Ring => [...milenijnyAt(s0, t0), ...milenijnyAt(s1, t0), ...milenijnyAt(s1, t1), ...milenijnyAt(s0, t1)];

// --- Zwierzyniecki Bridge: the roadway, trusses beside it, obelisks beyond the footways ---
export const ZWIERZYNIECKI = { from: [-8699.9, 403.2], to: [-8716.3, 459.5], deck: -9.3, side: 7.4, obelisk: 11.4 } as const;
/** Rectangle on it: along it and across */
export const zwierzynieckiRect = (s0: number, s1: number, t0: number, t1: number): Ring => {
  const { from: [ax, az], to: [bx, bz] } = ZWIERZYNIECKI;
  const l = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
  return ([[s0, t0], [s1, t0], [s1, t1], [s0, t1]] as const).flatMap(([s, t]) => [ax + ux * s + uz * t, az + uz * s - ux * t]);
};
