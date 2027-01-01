/**
 * Rally stages over the passes of Góry Sowie (stages.json comes from scripts/city/build-region.mjs;
 * © OpenStreetMap contributors). Each is there both ways; the `-back` ones run against the sections of the road.
 */
import data from './stages.json';
import { type Trail, trailFacts, TRAILS } from '../offroad/trails';
import type { RaceRoute } from './types';

export interface RallyStage {
  id: string;
  name: string;
  pass: string;
  /** Metres */
  length: number;
  climb: number;
  back: boolean;
  route: RaceRoute;
  /** An off-road trail, listed on its own */
  trail?: Trail;
}

export const STAGES: readonly RallyStage[] = data.map(({ points, ...s }) => ({
  ...s,
  back: s.id.endsWith('-back'),
  route: { mode: 'sprint', name: s.name, laps: 1, points: Array.from({ length: points.length / 2 }, (_, i) => ({ x: points[i * 2], z: points[i * 2 + 1] })) },
}));

export const TRAIL_STAGES: readonly RallyStage[] = TRAILS.map((t) => ({ id: t.id, name: t.name, pass: t.place, length: t.length, climb: t.climb, back: false, route: t.route, trail: t }));

export const stageFacts = (s: RallyStage): string => s.trail ? trailFacts(s.trail) : `${(s.length / 1000).toFixed(1).replace('.', ',')} km, ${s.climb} m w górę`;
