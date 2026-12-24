import { type MountainRoad } from '../city/mountainRoad.ts';
import type { RaceLeg, RacePoint, RaceRoute } from '../race/types.ts';
import { nearestOn, sectionAt } from './notes.ts';

/**
 * Special stages on the roads of Góry Sowie. A stage travels as an ordinary route of gates, so the referee needs no
 * road; every game finds the stretch again from the first and the last gate.
 */
export interface Stage {
  id: string;
  name: string;
  back: string;
  /**
   * Both lines, as places in the world: metres along the road change whenever its data is built again. Both on one
   * strip of road, straight there, with over 100 m of it beyond for a queue and for braking
   */
  a: RacePoint;
  b: RacePoint;
}

const WALIM = { x: 38821, z: 42327 };
const PASS = { x: 38810, z: 40216 };
const ROSCISZOW = { x: 37955, z: 36810 };
export const STAGES: readonly Stage[] = [
  { id: 'walim', name: 'Walim – Przełęcz', back: 'Przełęcz – Walim', a: WALIM, b: PASS },
  { id: 'rosciszow', name: 'Przełęcz – Rościszów', back: 'Rościszów – Przełęcz', a: PASS, b: ROSCISZOW },
  { id: 'calosc', name: 'Walim – Rościszów', back: 'Rościszów – Walim', a: WALIM, b: ROSCISZOW },
  { id: 'kamionki', name: 'Kamionki – Jugowska', back: 'Jugowska – Kamionki', a: { x: 39495, z: 34836 }, b: { x: 43020, z: 36580 } },
  { id: 'jugowska', name: 'Jugowska – Sokolec', back: 'Sokolec – Jugowska', a: { x: 43298, z: 36546 }, b: { x: 44372, z: 39478 } },
  { id: 'sokola', name: 'Sokolec – Walim', back: 'Walim – Sokolec', a: { x: 43173, z: 40302 }, b: { x: 40773, z: 42597 } },
  { id: 'jugow', name: 'Jugów – Wolibórz', back: 'Wolibórz – Jugów', a: { x: 47750, z: 36475 }, b: { x: 50472, z: 32781 } },
  { id: 'bielawa', name: 'Bielawa – Wolibórz', back: 'Wolibórz – Bielawa', a: { x: 42470, z: 30990 }, b: { x: 49556, z: 32285 } },
  { id: 'srebrna', name: 'Wolibórz – Srebrna Góra', back: 'Srebrna Góra – Wolibórz', a: { x: 51521, z: 31766 }, b: { x: 51850, z: 26339 } },
];

/** What a rally of several stages meets on its way; as many of them as it has stages */
export const LEGS: readonly RaceLeg[] = [
  { hour: 14, weather: 'clear' },
  { hour: 19, weather: 'rain' },
  { hour: 23, weather: 'fog' },
  { hour: 7, weather: 'snow' },
];

/** Both lines in metres along the road */
export const stageWays = (road: MountainRoad, { a, b }: Stage): [number, number] => [road.way[nearestOn(road, a).i], road.way[nearestOn(road, b).i]];

/** The first gate is straight ahead of the start, the last but one straight ahead of the finish: they give both lines */
const FIRST = 60;
const SPACING = 330;
/** A route has at most 32 points: both ends and these, one more than the stretches between them */
const STRETCHES = 29;

export function stageRoute(road: MountainRoad, stage: Stage, back: boolean): RaceRoute {
  const ways = stageWays(road, stage);
  const [a, b] = back ? ways.reverse() : ways;
  const sign = Math.sign(b - a);
  const inner = Math.abs(b - a) - 2 * FIRST;
  const n = Math.min(STRETCHES, Math.ceil(inner / SPACING));
  const gates = [a, ...Array.from({ length: n + 1 }, (_, i) => a + sign * (FIRST + (inner * i) / n)), b];
  const points = gates.map((way): RacePoint => {
    const i = sectionAt(road, way);
    return { x: road.xz[i * 2], z: road.xz[i * 2 + 1] };
  });
  return { name: back ? stage.back : stage.name, mode: 'rally', points, laps: 1 };
}

/** The same stage in the same direction, whoever made it. Crews and longer rallies have records of their own */
export const stageKey = ({ points, mode, legs }: RaceRoute): string => {
  const ends = [points[0], points[points.length - 1]].map((p) => `${Math.round(p.x / 10)},${Math.round(p.z / 10)}`);
  // A longer rally goes both ways, and turns its route as it goes
  return (mode === 'pilot' ? 'pilot:' : '') + (legs ? `${legs.length}x${ends.sort().join('+')}` : ends.join('>'));
};
