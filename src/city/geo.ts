/**
 * WGS84 -> hall coordinates (1 unit = 1 m, scale 1:1), shared by the tile builder and the game.
 *
 * Transverse Mercator centred on the hall (k0 = 1; 25 km away it is off by < 0.2 m), then the rigid
 * transform into the hall frame. The hall axes are NOT exactly north/west: `smardzowSite.ts` follows the
 * estate grid, which is turned 2.7° from true north. Rotation and offset are a least-squares fit of 26
 * buildings of that map to their OpenStreetMap footprints (mean error 0.3 m).
 */
export const HALL_LAT = 51.02976;
export const HALL_LON = 17.069983;
const ROT = (-2.70664 * Math.PI) / 180;
const COS = Math.cos(ROT);
const SIN = Math.sin(ROT);
const OFF_X = 6.54;
const OFF_Z = 5.27;

const RAD = Math.PI / 180;
const A = 6378137;
const E2 = 0.00669437999014;
const EP2 = E2 / (1 - E2);

function meridian(phi: number): number {
  const e4 = E2 * E2;
  const e6 = e4 * E2;
  return (
    A *
    ((1 - E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * E2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi))
  );
}
const M0 = meridian(HALL_LAT * RAD);

export function lonLatToHall(lon: number, lat: number): [number, number] {
  const phi = lat * RAD;
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  const n = A / Math.sqrt(1 - E2 * s * s);
  const t = (s / c) ** 2;
  const k = EP2 * c * c;
  const a = (lon - HALL_LON) * RAD * c;
  const east = n * (a + ((1 - t + k) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * k - 58 * EP2) * a ** 5) / 120);
  const north =
    meridian(phi) - M0 + n * (s / c) * ((a * a) / 2 + ((5 - t + 9 * k + 4 * k * k) * a ** 4) / 24);
  // -X = north, -Z = east, then the estate grid's turn
  return [COS * -north - SIN * -east + OFF_X, SIN * -north + COS * -east + OFF_Z];
}
