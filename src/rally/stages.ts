import { type MountainRoad } from '../city/mountainRoad.ts';
import type { RacePoint, RaceRoute } from '../race/types.ts';
import { sectionAt } from './notes.ts';

/**
 * Special stages on the road over Przełęcz Walimska. A stage travels as an ordinary route of gates, so the referee
 * needs no road; every game finds the stretch again from the first and the last gate.
 */
export interface Stage {
  id: string;
  name: string;
  back: string;
  /** Metres along the road. Straight there, with room behind for a queue and for braking */
  from: number;
  to: number;
}

export const STAGES: readonly Stage[] = [
  { id: 'walim', name: 'Walim – Przełęcz', back: 'Przełęcz – Walim', from: 1040, to: 5300 },
  { id: 'rosciszow', name: 'Przełęcz – Rościszów', back: 'Rościszów – Przełęcz', from: 5300, to: 10060 },
  { id: 'calosc', name: 'Walim – Rościszów', back: 'Rościszów – Walim', from: 1040, to: 10060 },
];

/** The first gate is straight ahead of the start, the last but one straight ahead of the finish: they give both lines */
const FIRST = 60;
const SPACING = 330;

export function stageRoute(road: MountainRoad, stage: Stage, back: boolean): RaceRoute {
  const [a, b] = back ? [stage.to, stage.from] : [stage.from, stage.to];
  const sign = Math.sign(b - a);
  const inner = Math.abs(b - a) - 2 * FIRST;
  const n = Math.ceil(inner / SPACING);
  const ways = [a, ...Array.from({ length: n + 1 }, (_, i) => a + sign * (FIRST + (inner * i) / n)), b];
  const points = ways.map((way): RacePoint => {
    const i = sectionAt(road, way);
    return { x: road.xz[i * 2], z: road.xz[i * 2 + 1] };
  });
  return { name: back ? stage.back : stage.name, mode: 'rally', points, laps: 1 };
}

/** The same stage in the same direction, whoever made it. Crews have records of their own */
export const stageKey = ({ points, mode }: RaceRoute): string =>
  (mode === 'pilot' ? 'pilot:' : '') + [points[0], points[points.length - 1]].map((p) => `${Math.round(p.x / 10)},${Math.round(p.z / 10)}`).join('>');
