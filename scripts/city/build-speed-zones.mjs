/**
 * Average speed checks (odcinkowy pomiar prędkości) -> src/speedzone/zones.json (read by src/speedzone/zones.ts).
 *
 *   node scripts/city/build-speed-zones.mjs        (after build-traffic.mjs)
 *
 * The real ones: both ends are where the cameras hang, the way between them is the lane of the game's own road.
 * Records belong to a zone's number: only add new ones at the end of ZONES, never move or remove one.
 * Those already in the file stay as they are, or records would be of a slightly different way; --all does them anew too.
 * Places: naodcinku.pl, odcinkowypomiarpredkosci.pl, odcinkowy.pl (December 2026).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lonLatToHall } from '../../src/city/geo.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** `metres`: the real length, to check the way found. `stars`: average km/h for one, two and three */
const ZONES = [
  { name: 'AOW, kierunek Kudowa', road: 'A8', limit: 120, metres: 8336, stars: [130, 170, 210], from: [51.167922, 17.002533], to: [51.117722, 16.932247], on: 'city' },
  { name: 'AOW, kierunek Łódź', road: 'A8', limit: 120, metres: 8290, stars: [130, 170, 210], from: [51.119458, 16.932317], to: [51.167669, 17.005186], on: 'city' },
  { name: 'Al. Jana III Sobieskiego', road: 'DW372', limit: 70, metres: 2620, stars: [75, 105, 135], from: [51.142778, 17.097361], to: [51.153722, 17.129444], on: 'city' },
  { name: 'Chomęcice, kierunek Poznań', road: 'S5', limit: 120, metres: 9029, stars: [130, 170, 210], from: [52.277586, 16.669211], to: [52.341425, 16.749406], on: 'there' },
  { name: 'Chomęcice, kierunek Wrocław', road: 'S5', limit: 120, metres: 9042, stars: [130, 170, 210], from: [52.341425, 16.749406], to: [52.277586, 16.669211], on: 'back' },
  { name: 'Pietrzykowice – Kąty Wrocławskie', road: 'A4', limit: 110, metres: 7662, stars: [120, 160, 200], from: [51.036806, 16.880111], to: [51.023111, 16.776944], on: 'a4there' },
  { name: 'Kąty Wrocławskie – Pietrzykowice', road: 'A4', limit: 110, metres: 7661, stars: [120, 160, 200], from: [51.023111, 16.776944], to: [51.036806, 16.880111], on: 'a4back' },
  { name: 'Kąty Wrocławskie – Kostomłoty', road: 'A4', limit: 110, metres: 8091, stars: [120, 160, 200], from: [51.019625, 16.732558], to: [51.035444, 16.621556], on: 'a4there' },
  { name: 'Kostomłoty – Kąty Wrocławskie', road: 'A4', limit: 110, metres: 8095, stars: [120, 160, 200], from: [51.035444, 16.621556], to: [51.019625, 16.732558], on: 'a4back' },
];
/** An end may be this far from the lane: its coordinates are now and then those of the other carriageway */
const REACH = 32;

const file = fs.readFileSync(path.join(root, 'public/traffic-city.bin'));
const d = new DataView(file.buffer, file.byteOffset, file.length);
let o = 4;
const city = Array.from({ length: d.getUint32(0, true) }, () => {
  const n = d.getUint32(o, true);
  let [x, z] = [d.getInt32(o + 4, true), d.getInt32(o + 8, true)];
  o += 12;
  const pts = Array.from({ length: n }, () => {
    x += d.getInt16(o, true); z += d.getInt16(o + 2, true); o += 8;
    return [x / 100, z / 100];
  });
  return [...pts, pts[0]];
});
const [trasa, a4] = ['trasa', 'trasa-krzywa'].map((name) => JSON.parse(fs.readFileSync(path.join(root, `scripts/city/${name}-line.json`), 'utf8')));
const lineOf = ({ pts }) => Array.from({ length: pts.length / 2 }, (_, i) => [pts[i * 2] / 10, pts[i * 2 + 1] / 10]);
const lines = { city, there: [lineOf(trasa.there)], back: [lineOf(trasa.back)], a4there: [lineOf(a4.there)], a4back: [lineOf(a4.back)] };

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const length = (pts) => pts.slice(1).reduce((sum, p, i) => sum + dist(p, pts[i]), 0);
/** Every time a line goes past a point: after which of its points, and where exactly */
function passes(line, p) {
  const out = [];
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const at = [a[0] + dx * t, a[1] + dz * t];
    const off = dist(at, p);
    if (off > REACH) continue;
    const last = out.at(-1);
    if (last && i - last.i < 4) { if (off < last.off) out[out.length - 1] = { i, at, off }; } else out.push({ i, at, off });
  }
  return out;
}
/** Fewer points, none more than `tol` off the line */
function thin(pts, tol) {
  const [a, b] = [pts[0], pts.at(-1)];
  const l = dist(a, b) || 1;
  let far = 0, k = 0;
  pts.forEach((p, i) => {
    const off = Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l;
    if (off > far) { far = off; k = i; }
  });
  return far <= tol ? [a, b] : [...thin(pts.slice(0, k + 1), tol).slice(0, -1), ...thin(pts.slice(k), tol)];
}

const json = path.join(root, 'src/speedzone/zones.json');
const old = process.argv.includes('--all') ? [] : JSON.parse(fs.readFileSync(json, 'utf8'));
const rows = ZONES.map((zone, id) => {
  if (old[id]) return old[id];
  const [from, to] = [zone.from, zone.to].map(([lat, lon]) => lonLatToHall(lon, lat));
  const ways = lines[zone.on].flatMap((line) => passes(line, from).flatMap((a) => passes(line, to).filter((b) => b.i > a.i)
    .map((b) => ({ off: a.off + b.off, pts: [a.at, ...line.slice(a.i + 1, b.i + 1), b.at] }))));
  const best = ways.map((w) => ({ ...w, wrong: Math.abs(length(w.pts) - zone.metres) })).filter((w) => w.wrong < zone.metres * 0.03).sort((a, b) => a.off - b.off)[0];
  if (!best) throw new Error(`${zone.name}: no such way`);
  const pts = thin(best.pts, 0.5);
  console.log(`${zone.road} ${zone.name}: ${length(pts).toFixed(0)} m (really ${zone.metres}), ends ${best.off.toFixed(0)} m off, ${pts.length} points`);
  return [zone.name, zone.road, zone.limit, zone.stars, pts.flat().map((v) => Math.round(v * 10) / 10)];
});
fs.writeFileSync(json, `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
