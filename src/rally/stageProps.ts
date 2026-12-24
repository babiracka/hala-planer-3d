import { F_RAIL_L, F_RAIL_R, F_VILLAGE, type MountainRoad } from '../city/mountainRoad';
import type { RaceRoute } from '../race/types';
import { splitGates } from '../race/engine';
import { nearestOn, type Note } from './notes';
import type { StageRoad } from './stageRoad';

/**
 * What stands along a rally stage: spectators behind tape, straw bales and arrow boards at the bends the co-driver
 * calls. Worked out from the road alone, so every player sees the same without a word over the network. Only drawn:
 * nothing here can be hit, so all of it keeps clear of the asphalt.
 */
export interface Prop {
  x: number;
  z: number;
  yaw: number;
  /** 0..1, the same for everybody */
  seed: number;
}
/** From one stake to the next */
export interface Tape { x: number; z: number; x1: number; z1: number }
export interface Board { x: number; z: number; yaw: number; text: string }
export interface StageProps {
  fans: Prop[];
  marshals: Prop[];
  bales: Prop[];
  /** Boards pointing left, and right */
  arrows: [Prop[], Prop[]];
  tapes: Tape[];
  boards: Board[];
  start: Arch;
  finish: Arch;
}
export interface Arch { x: number; z: number; yaw: number; half: number }

/** Spectators at a bend, by its grade (0 = hairpin); gentler ones are left alone */
const CROWD = [28, 22, 16, 11, 5];
/** From the edge of the asphalt (m): over the ditch, or closer among houses, where there is none */
const TAPE = 3;
const BALE = 2.55;
const VILLAGE_NEARER = 1.2;
const ARROW = 1.5;

/** Repeatable noise from two numbers */
const noise = (a: number, b: number): number => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export function layOutStage({ road, path, notes }: StageRoad, route: RaceRoute): StageProps {
  const { step, from } = path;
  const last = Math.abs(path.to - from);
  /** Sections are ~3 m apart */
  const sectionOf = (metres: number) => Math.max(0, Math.min(last, Math.round((metres / path.length) * last)));
  /** `side`: 1 = right of somebody driving the stage */
  const place = (k: number, side: number, out: number): { x: number; z: number } => {
    const i = Math.max(0, Math.min(road.n - 1, from + step * k));
    const d = side * step * (road.half[i] + out);
    return { x: road.xz[i * 2] - road.dir[i * 2 + 1] * d, z: road.xz[i * 2 + 1] + road.dir[i * 2] * d };
  };
  const flags = (k: number) => road.flags[Math.max(0, Math.min(road.n - 1, from + step * k))];
  const railed = (k: number, side: number) => (flags(k) & (side * step > 0 ? F_RAIL_R : F_RAIL_L)) !== 0;
  const nearer = (k: number) => (flags(k) & F_VILLAGE ? VILLAGE_NEARER : 0);
  /** Where one looks when driving */
  const ahead = (k: number) => heading(road, from + step * k, step);

  const out: StageProps = {
    fans: [], marshals: [], bales: [], arrows: [[], []], tapes: [], boards: [],
    start: arch(road, from, step), finish: arch(road, path.to, step),
  };
  const crowd = (a: number, b: number, side: number, count: number) => {
    for (let n = 0; n < count; n++) {
      const seed = noise(a + n * 7, side + from);
      const k = Math.round(a + (b - a) * ((n + 0.5 + (seed - 0.5) * 0.8) / count));
      if (railed(k, side)) continue;
      const p = place(k, side, TAPE - nearer(k) + 0.7 + noise(n, a) * 2.4);
      out.fans.push({ ...p, yaw: ahead(k) + side * (Math.PI / 2) + (seed - 0.5) * 0.9, seed });
    }
    for (let k = a; k < b; k++) {
      if (railed(k, side) || railed(k + 1, side)) continue;
      const [p, q] = [place(k, side, TAPE - nearer(k)), place(k + 1, side, TAPE - nearer(k + 1))];
      out.tapes.push({ ...p, x1: q.x, z1: q.z });
    }
  };

  for (const n of notes) if (n.dir && n.grade < CROWD.length) bend(n);
  function bend(n: Note): void {
    const [a, b] = [sectionOf(n.at), sectionOf(n.end)];
    const mid = (a + b) >> 1;
    const outer = -n.dir;
    // Behind a crash barrier the ground falls away: then they stand on the inside, up the slope
    const side = !railed(mid, outer) ? outer : !railed(mid, -outer) ? -outer : 0;
    if (side) crowd(Math.max(0, a - 3), Math.min(last, b + 3), side, CROWD[n.grade]);
    if (n.grade > 3) return;
    for (const t of [0.25, 0.55, 0.85]) {
      const k = Math.round(a + (b - a) * t);
      out.arrows[n.dir > 0 ? 1 : 0].push({ ...place(k, outer, ARROW), yaw: ahead(k) + Math.PI, seed: 0 });
    }
    if (n.grade > 2) return;
    for (let k = a; k <= b; k++) {
      if (railed(k, outer)) continue;
      const seed = noise(k, from);
      out.bales.push({ ...place(k, outer, BALE - nearer(k)), yaw: ahead(k) + Math.PI / 2 + (seed - 0.5) * 0.3, seed });
    }
  }

  for (const side of [-1, 1]) {
    crowd(-9, 7, side, 20);
    crowd(last - 13, last - 1, side, 20);
  }
  splitGates(route).forEach((gate, n) => {
    const k = Math.abs(nearestOn(road, route.points[gate], Math.min(from, path.to), Math.max(from, path.to)).i - from);
    out.boards.push({ ...place(k, 1, ARROW), yaw: ahead(k) + Math.PI, text: `MIĘDZYCZAS ${n + 1}` });
    out.marshals.push({ ...place(k + 1, 1, TAPE - nearer(k)), yaw: ahead(k) + Math.PI * 0.75, seed: 0.5 });
  });
  out.marshals.push({ ...place(0, -1, 1.6), yaw: ahead(0) + Math.PI * 1.25, seed: 0.3 }, { ...place(last, -1, 1.6), yaw: ahead(last) + Math.PI * 1.25, seed: 0.7 });
  return out;
}

const heading = ({ dir, n }: MountainRoad, i: number, step: number): number => {
  const k = Math.max(0, Math.min(n - 1, i)) * 2;
  return Math.atan2(dir[k] * step, dir[k + 1] * step);
};

const arch = (road: MountainRoad, i: number, step: number): Arch =>
  ({ x: road.xz[i * 2], z: road.xz[i * 2 + 1], yaw: heading(road, i, step) + Math.PI, half: road.half[i] });
