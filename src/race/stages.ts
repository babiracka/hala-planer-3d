/**
 * Rally stages over the passes of Góry Sowie (stages.json comes from scripts/city/build-region.mjs;
 * © OpenStreetMap contributors). Each is there both ways; the `-back` ones run against the sections of the road.
 */
import data from './stages.json';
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
}

export const STAGES: readonly RallyStage[] = data.map(({ points, ...s }) => ({
  ...s,
  back: s.id.endsWith('-back'),
  route: { mode: 'sprint', name: s.name, laps: 1, points: Array.from({ length: points.length / 2 }, (_, i) => ({ x: points[i * 2], z: points[i * 2 + 1] })) },
}));

export const stageFacts = (s: RallyStage): string => `${(s.length / 1000).toFixed(1).replace('.', ',')} km, ${s.climb} m w górę`;
