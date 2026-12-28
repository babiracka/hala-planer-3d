import * as THREE from 'three';
import { ENV } from './envState';

/**
 * Soft contact shadows ("blob shadows") for everything that does not bring its own (cars carry one in
 * CarModel, traffic and parked cars in their instanced meshes): furniture, racks, people and other props.
 *
 * A component registers an entry with <SoftShadow> (components/SoftShadows.tsx); <SoftShadows> draws all of
 * them as one instanced mesh of soft ellipses lying on the ground, so the cost does not grow with the number
 * of objects. An entry either follows a scene object in the world (`target`) or sits at a fixed pose.
 */
export interface SoftShadowEntry {
  /** Scene object whose world pose the shadow follows; null = the fixed pose below */
  target: THREE.Object3D | null;
  /** Ref to the object, for components that only have it after the first render */
  targetRef: { readonly current: THREE.Object3D | null } | null;
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Half-axes of the ellipse on the ground (m): rx along the object's local X, rz along its local Z */
  rx: number;
  rz: number;
  /** Darkening in the middle (0..1) */
  opacity: number;
  /** False hides the shadow (object picked up, on a lift, flat on the floor…) */
  enabled: boolean;
}

const entries = new Set<SoftShadowEntry>();

export function addSoftShadow(entry: SoftShadowEntry): () => void {
  entries.add(entry);
  return () => {
    entries.delete(entry);
  };
}

export function softShadowEntries(): ReadonlySet<SoftShadowEntry> {
  return entries;
}

/**
 * How dark the shadows are right now: contact shading comes from the sky, so it softens after dusk
 * when the lamps take over.
 */
export function softShadowStrength(): number {
  const daylight = Math.min(1, Math.max(0, ENV.palette.daylight));
  return 0.55 + 0.45 * daylight;
}
