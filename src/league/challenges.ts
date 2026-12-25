import { STAGES } from '../rally/stages';
import { avgText, ZONES } from '../speedzone/zones';
import { JUMPS } from '../stunts/jumps';
import { metresText } from '../stunts/stuntStore';
import type { RaceRoute } from '../race/types';
import { KART_SITES } from '../utils/kartTracks';
import { formatLapTime } from '../utils/trackTimer';
import { splitId, type Kind } from './rules';

export const KIND_NAMES: Record<Kind, string> = { lap: 'Okrążenie', kart: 'Gokarty', jump: 'Skok', zone: 'Odcinkowy pomiar', stage: 'Rajd' };

export function stageOf(key: string): { stage: (typeof STAGES)[number]; back: boolean } | null {
  const back = key.endsWith('-back');
  const stage = STAGES.find((s) => s.id === (back ? key.slice(0, -5) : key));
  return stage ? { stage, back } : null;
}

/** Where it is. An older game may not know a challenge of a newer server: '' then */
export function challengeName(id: string): string {
  const { kind, key } = splitId(id);
  switch (kind) {
    case 'lap': return key === 'krzywa' ? 'Tor Krzywa' : 'Tor Poznań';
    case 'kart': return KART_SITES.find((s) => s.id === key)?.name ?? '';
    case 'jump': return JUMPS[Number(key)]?.name ?? '';
    case 'zone': return ZONES[Number(key)]?.name ?? '';
    case 'stage': { const s = stageOf(key); return s ? (s.back ? s.stage.back : s.stage.name) : ''; }
    default: return '';
  }
}

export function resultText(id: string, value: number): string {
  const { kind } = splitId(id);
  return kind === 'jump' ? `${metresText(value)} m` : kind === 'zone' ? `${avgText(value)} km/h` : formatLapTime(value);
}

/** Lines of a stage lie on the road, a little beside the places they were given by */
const NEAR = 60;
/** The challenge a finished stage counts for; crews, longer rallies and routes drawn by hand count for none */
export function stageChallenge({ mode, legs, points }: RaceRoute): string | null {
  if (mode !== 'rally' || legs) return null;
  const [from, to] = [points[0], points[points.length - 1]];
  const at = (p: { x: number; z: number }, q: { x: number; z: number }): boolean => Math.hypot(p.x - q.x, p.z - q.z) < NEAR;
  for (const s of STAGES) {
    if (at(from, s.a) && at(to, s.b)) return `stage:${s.id}`;
    if (at(from, s.b) && at(to, s.a)) return `stage:${s.id}-back`;
  }
  return null;
}
