/** Streets, tracks, platforms and station buildings of the OSM extract, in hall coordinates (build- and check-stations.mjs) */
export const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };

export function distanceTo(x, z, s) {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const k = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1e-9)));
  return Math.hypot(x - s.ax - k * dx, z - s.az - k * dz);
}

/** Half widths (m) of the streets anybody may drive on */
const STREETS = { primary: 4.5, secondary: 4, tertiary: 3.5, unclassified: 3, residential: 3, living_street: 2.75, service: 2 };
const RAILS = new Set(['rail', 'light_rail', 'tram']);
const CELL = 100;

function grid() {
  const cells = new Map();
  return {
    add(s) {
      for (let i = Math.floor(Math.min(s.ax, s.bx) / CELL); i <= Math.floor(Math.max(s.ax, s.bx) / CELL); i++) {
        for (let j = Math.floor(Math.min(s.az, s.bz) / CELL); j <= Math.floor(Math.max(s.az, s.bz) / CELL); j++) {
          const k = `${i}_${j}`;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(s);
        }
      }
    },
    near(x0, z0, x1, z1) {
      const out = new Set();
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) for (const s of cells.get(`${i}_${j}`) ?? []) out.add(s);
      return [...out];
    },
  };
}

export function railGeometry(osm, lonLatToHall) {
  const toXZ = (ll) => { const out = []; for (let i = 0; i < ll.length; i += 2) out.push(lonLatToHall(ll[i], ll[i + 1])); return out; };
  const streets = grid(), rails = grid(), platforms = [], buildings = [];
  for (const { tags: t, ll, closed } of osm.ways) {
    const platform = t.railway === 'platform' || (t.public_transport === 'platform' && t.train === 'yes');
    const building = t.building === 'train_station' || (t.building && t.railway === 'station');
    const half = STREETS[t.highway];
    const street = half && !['private', 'no'].includes(t.access) && t.motor_vehicle !== 'no' && !t.bridge && !t.tunnel && !Number(t.layer);
    const rail = RAILS.has(t.railway) && !t.tunnel;
    if (!platform && !building && !street && !rail) continue;
    const points = toXZ(ll);
    if (building) buildings.push(points);
    if (platform) {
      const ring = points.flat();
      const segs = points.slice(1).map((b, i) => ({ ax: points[i][0], az: points[i][1], bx: b[0], bz: b[1] }));
      platforms.push({ points, closed, distance: (x, z) => (closed && inRing(x, z, ring) ? 0 : Math.min(...segs.map((s) => distanceTo(x, z, s)))) });
    }
    if (street || rail) {
      for (let i = 1; i < points.length; i++) {
        const s = { ax: points[i - 1][0], az: points[i - 1][1], bx: points[i][0], bz: points[i][1] };
        if (s.ax === s.bx && s.az === s.bz) continue;
        if (rail) rails.add({ ...s, tram: t.railway === 'tram' }); else streets.add({ ...s, half, name: t.name, kind: t.service ? `${t.highway}/${t.service}` : t.highway });
      }
    }
  }
  return { streets, rails, platforms, buildings, toXZ };
}
