import * as THREE from 'three';
import { merged, painted, slab } from './trafficModels';
import { box, DARK, GLASS, GREY, lit, span, wheels, type Geo } from './railShapes';
import { FLEET, isTramPart, TRAM_PARTS, tramCar, tramLength, TRAMS, type TramPart } from './tramModels';
import type { TransitKind } from './transitRoute';

/**
 * Trams (tramModels.ts) and trains out of boxes, one mesh per kind of car. Every car stands with its middle at 0, its front
 * towards +Z and the top of the rails at y = 0; the last car of a train is the first one turned round.
 */
export const PARTS = [...TRAM_PARTS, 'emuCab', 'emuCar', 'loco', 'tank', 'container'] as const;
export type Part = (typeof PARTS)[number];

export interface Section { part: number; length: number; back: boolean }
const of = (part: Part, length: number, back = false): Section => ({ part: PARTS.indexOf(part), length, back });

/** Lamp: height, distance from the middle, how far behind the front (m) */
export interface Train { width: number; sections: Section[]; lamp: [y: number, x: number, back: number] }

/** Cars from the front on; their lengths add up to at most `length` in transitRoute.ts */
const TRAM_TRAINS: Train[] = TRAMS.map(({ cars, lamp }) => ({
  width: 2.4, lamp,
  sections: cars.map((c) => { const back = c.startsWith('-'); const part = (back ? c.slice(1) : c) as TramPart; return of(part, tramLength(part), back); }),
}));
const EMU: Train = { width: 2.85, lamp: [1.55, 1.0, 0], sections: [of('emuCab', 19.3), of('emuCar', 19.3), of('emuCar', 19.3), of('emuCab', 19.3, true)] };
const FREIGHT: Train = { width: 2.9, lamp: [1.6, 1.0, 0], sections: [of('loco', 18.6), ...Array.from({ length: 9 }, (_, i) => of(i % 4 === 1 || i % 4 === 2 ? 'tank' : 'container', 14.6))] };

/** What runs as number `id` on a line: follows from the two alone, so everybody sees the same */
export function trainOf(kind: TransitKind, line: number, id: number): Train {
  return kind === 'tram' ? TRAM_TRAINS[FLEET[(line * 5 + id) % FLEET.length]] : kind === 'emu' ? EMU : FREIGHT;
}
/** Containers and tanks */
export const FREIGHT_COLORS = ['#9a3b2c', '#2f5f86', '#5d6b55', '#b08a3a', '#7c8086', '#3f7a6b'] as const;

const YELLOW = '#f0b81e';

function emu(length: number, cab: boolean): Geo[] {
  const w = 2.85;
  const [f, r] = [length / 2 - (cab ? 0 : 0.25), -length / 2 + 0.25];
  const nose = (d: number): number => (cab ? f - d : f);
  const out = [
    slab([[nose(0.35), 0.55], [nose(0), 1.0], [nose(0.1), 1.95], [r, 1.95], [r, 0.55]], w, '#e9ebec'),
    slab([[nose(0.02), 0.95], [nose(0), 1.2], [r, 1.2], [r, 0.95]], w + 0.02, YELLOW),
    lit(slab([[nose(0.1), 1.95], [nose(1.05), 2.95], [r, 2.95], [r, 1.95]], w - 0.04, GLASS), 1),
    slab([[nose(1.05), 2.95], [nose(1.7), 3.6], [nose(2.3), 3.82], [r, 3.82], [r, 2.95]], w, '#e9ebec'),
    box(w - 0.7, 0.35, length * 0.5, 0, 3.8, -0.6, GREY),
    box(w - 0.5, 3.0, 0.3, 0, 0.7, -length / 2 + 0.13, '#17181a'),
    box(w - 0.5, 0.45, length - 5, 0, 0.3, 0, DARK),
    ...wheels(0.42, 1.6, [length / 2 - 3.1, length / 2 - 5.5, -length / 2 + 2.6, -length / 2 + 5]),
  ];
  if (cab) out.push(slab([[f - 0.12, 0.6], [f + 0.02, 1.0], [f - 0.08, 1.93], [f - 1.7, 1.93], [f - 2.6, 0.6]], w + 0.03, YELLOW), lit(box(1.3, 0.24, 0.06, 0, 3.0, f - 1.08, '#2b2410'), 1.6));
  else out.push(box(w - 0.5, 3.0, 0.3, 0, 0.7, length / 2 - 0.13, '#17181a'));
  for (const z of span(r + 0.1, f - (cab ? 3 : 0.1), 1.9)) out.push(box(w - 0.02, 1.0, 0.3, 0, 1.95, z, '#e9ebec'));
  for (const z of [length * 0.18, -length * 0.22]) out.push(box(w + 0.04, 2.3, 1.45, 0, 0.75, z, YELLOW), lit(box(w + 0.06, 0.95, 0.95, 0, 1.95, z, GLASS), 0.8));
  return out;
}

function loco(length: number): Geo[] {
  const w = 2.9;
  const e = length / 2 - 0.4;
  return [
    slab([[e, 1.0], [e, 2.0], [-e, 2.0], [-e, 1.0]], w, '#23603f'),
    slab([[e, 1.55], [e, 1.75], [-e, 1.75], [-e, 1.55]], w + 0.02, YELLOW),
    slab([[e, 2.0], [e - 0.5, 3.05], [e - 0.8, 3.75], [-e + 0.8, 3.75], [-e + 0.5, 3.05], [-e, 2.0]], w - 0.04, '#2c7049'),
    lit(slab([[e + 0.01, 2.08], [e - 0.4, 2.95], [e - 1.6, 2.95], [e - 1.6, 2.08]], w - 0.3, GLASS), 0.4),
    lit(slab([[-e - 0.01, 2.08], [-e + 0.4, 2.95], [-e + 1.6, 2.95], [-e + 1.6, 2.08]], w - 0.3, GLASS), 0.2),
    lit(box(w, 0.7, 0.8, 0, 2.15, e - 1.2, GLASS), 0.4),
    ...span(-e + 3, e - 3, 2.6).map((z) => box(w + 0.01, 0.6, 1.5, 0, 2.3, z, '#1f4a33')),
    box(1.9, 0.3, length * 0.55, 0, 3.72, 0, GREY),
    box(w - 0.4, 0.5, length - 2, 0, 0.55, 0, DARK),
    box(1.6, 0.05, 0.14, 0, 5.2, 4.2, DARK),
    painted(new THREE.BoxGeometry(0.08, 1.7, 0.08).rotateX(0.5).translate(0, 4.45, 3.85), DARK),
    box(2.2, 0.35, 0.4, 0, 0.75, e + 0.15, DARK), box(2.2, 0.35, 0.4, 0, 0.75, -e - 0.15, DARK),
    ...wheels(0.6, 1.6, [e - 2, e - 4.8, -e + 2, -e + 4.8]),
  ];
}

/** White where the instance's colour is to show */
function wagon(length: number, tank: boolean): Geo[] {
  const e = length / 2 - 0.5;
  const frame = [box(2.5, 0.3, length - 1, 0, 0.95, 0, '#4a4c4e'), box(0.4, 0.2, length, 0, 0.95, 0, '#333537'), ...wheels(0.46, 1.6, [e - 1.2, e - 3, -e + 1.2, -e + 3])];
  if (!tank) return [...frame, ...[1, -1].map((s) => box(2.45, 2.55, e - 0.15, 0, 1.25, (s * e) / 2, '#ffffff')), ...[1, -1].flatMap((s) => span(0.5, e - 0.4, 1).map((z) => box(2.49, 2.35, 0.12, 0, 1.35, s * z, '#d8d8d8')))];
  return [...frame, painted(new THREE.CylinderGeometry(1.38, 1.38, length - 2.4, 16).rotateX(Math.PI / 2).translate(0, 2.65, 0), '#ffffff'), box(0.8, 0.3, 0.8, 0, 3.98, 0, '#bbbbbb'), ...[1, -1].map((s) => box(2.3, 0.7, 0.4, 0, 1.2, s * (e - 1.6), '#4a4c4e'))];
}

export function partGeometry(part: Part): THREE.BufferGeometry {
  const parts = isTramPart(part) ? tramCar(part)
    : part === 'emuCab' ? emu(19.3, true) : part === 'emuCar' ? emu(19.3, false) : part === 'loco' ? loco(18.6) : wagon(14.6, part === 'tank');
  return merged(parts.map((g) => (g.getAttribute('glow') ? g : lit(g, 0))), ['position', 'normal', 'color', 'glow']);
}

/** Paint that takes the instance's colour; where `glow` is set the lights inside shine at night */
export function transitMaterial(glow: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGlow = glow;
    s.vertexShader = `attribute float glow;\nvarying float vGlow;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    s.fragmentShader = `uniform float uGlow;\nvarying float vGlow;\n${s.fragmentShader}`.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.82, 0.55) * (vGlow * uGlow);');
  };
  m.customProgramCacheKey = () => 'transit';
  return m;
}
