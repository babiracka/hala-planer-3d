import { CATALOG, type SceneObject } from '../types';
import { bogdanRuntime } from './bogdanShuttle';
import { lastCarId } from './lastCar';
import type { MultiplayerPlayer } from './multiplayer';
import { isMarkerHidden } from '../chameleon/disguise';
import { localPlayerPose, POSE_STALE_MS, remotePlayerPosesRef } from './playerPresence';
import type { MapPlace } from './mapLayers';

/** Who and what is where on the map right now. Read a few dozen times a second, never through React state */

export interface MapSources {
  objects: readonly SceneObject[];
  players: readonly MultiplayerPlayer[];
  localPeerId: string | null;
  /** The car we sit in, a passenger too */
  drivingCarId: string | null;
  /** Where a car really is while somebody drives it (`objects` only has its last parked pose) */
  getLiveCarPose: (carId: string) => { x: number; z: number; rotY: number } | null;
}

/** Position plus unit heading in the world */
export interface MapMarker {
  id: string;
  x: number;
  z: number;
  fx: number;
  fz: number;
  color: string;
  name: string;
}

export interface MapPlayer {
  x: number;
  z: number;
  /** Where the player (or their car) faces */
  fx: number;
  fz: number;
  /** Where the camera looks: up on the minimap */
  viewX: number;
  viewZ: number;
  /** m/s */
  speed: number;
}

/** Behind a car the camera trails it: remember how far, so that the dot stays on the car between two samples */
const trail = { carId: null as string | null, x: 0, z: 0 };

/** The local player, or null in the planner (nobody walks around then) */
export function readMapPlayer(src: MapSources): MapPlayer | null {
  const p = localPlayerPose;
  if (!p.valid || p.mode === 'plan') return null;
  const l = Math.hypot(p.fx, p.fz) || 1;
  const me: MapPlayer = { x: p.x, z: p.z, fx: p.fx / l, fz: p.fz / l, viewX: p.fx / l, viewZ: p.fz / l, speed: p.speed };
  const car = src.drivingCarId ? src.getLiveCarPose(src.drivingCarId) : null;
  if (!car) {
    trail.carId = null;
    return me;
  }
  const dx = car.x - p.x;
  const dz = car.z - p.z;
  // Snap after getting in and after a transfer
  const k = trail.carId === src.drivingCarId && Math.hypot(dx - trail.x, dz - trail.z) < 12 ? 0.25 : 1;
  trail.carId = src.drivingCarId;
  trail.x += (dx - trail.x) * k;
  trail.z += (dz - trail.z) * k;
  me.x += trail.x;
  me.z += trail.z;
  // A car model faces +Z at rotation 0
  me.fx = Math.sin(car.rotY);
  me.fz = Math.cos(car.rotY);
  return me;
}

/** One bright colour: body colours can be as dark as our own arrow */
export const OTHER_PLAYER_COLOR = '#38bdf8';

export function readMapPlayers(src: MapSources): MapMarker[] {
  const out: MapMarker[] = [];
  const poses = remotePlayerPosesRef.current;
  if (!poses.size) return out;
  const now = performance.now();
  for (const [id, pose] of poses) {
    if (id === src.localPeerId || isMarkerHidden(id) || pose.mode === 'plan' || now - pose.lastUpdateMs > POSE_STALE_MS) continue;
    const player = src.players.find((p) => p.peerId === id);
    const carId = player?.carId ?? player?.ride?.carId;
    const car = carId ? src.getLiveCarPose(carId) : null;
    out.push({
      id,
      x: car?.x ?? pose.x,
      z: car?.z ?? pose.z,
      // Player poses face -Z at rotation 0, cars +Z
      fx: car ? Math.sin(car.rotY) : -Math.sin(pose.rotY),
      fz: car ? Math.cos(car.rotY) : -Math.cos(pose.rotY),
      color: OTHER_PLAYER_COLOR,
      name: player?.nickname ?? 'Gracz',
    });
  }
  return out;
}

/** Cars nobody sits in */
export function readMapCars(src: MapSources): MapMarker[] {
  const out: MapMarker[] = [];
  for (const o of src.objects) {
    if (CATALOG[o.kind].category !== 'car' || o.id === src.drivingCarId) continue;
    if (src.players.some((p) => p.carId === o.id)) continue;
    out.push(carMarker(src, o));
  }
  return out;
}

function carMarker(src: MapSources, o: SceneObject): MapMarker {
  const b = bogdanRuntime;
  const away = b.bogdanId === o.id && b.phase !== 'idle' && b.phase !== 'prompt';
  const at = away ? { x: b.bx, z: b.bz, rotY: b.bRotY } : (src.getLiveCarPose(o.id) ?? { x: o.x, z: o.z, rotY: o.rotationY });
  return {
    id: o.id,
    x: at.x,
    z: at.z,
    fx: Math.sin(at.rotY),
    fz: Math.cos(at.rotY),
    color: o.color ?? '#e2e8f0',
    name: o.label,
  };
}

/** The car we drove last, also when somebody else has taken it since. Null while we sit in it */
export function readLastCar(src: MapSources): MapMarker | null {
  const id = lastCarId();
  if (!id || id === src.drivingCarId) return null;
  const car = src.objects.find((o) => o.id === id && CATALOG[o.kind].category === 'car');
  return car ? carMarker(src, car) : null;
}

// --- Symbols, shared by both maps (own drawings) ------------------------------------------------

const INK = '#14161b';

/** Black disc with a white arrowhead; `angle` clockwise from up */
export function drawArrow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, disc: string = INK): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = disc;
  ctx.fill();
  ctx.lineWidth = r * 0.16;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.stroke();
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.62);
  ctx.lineTo(r * 0.5, r * 0.46);
  ctx.lineTo(0, r * 0.2);
  ctx.lineTo(-r * 0.5, r * 0.46);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}

export function drawNorth(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${r * 1.3}px Barlow, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', x, y + r * 0.08);
}

/** Small car seen from above in its own colour */
export function drawCar(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, angle: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.roundRect(-len * 0.26, -len / 2, len * 0.52, len, len * 0.16);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1, len * 0.09);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.stroke();
  ctx.fillStyle = 'rgba(15, 18, 24, 0.75)';
  ctx.fillRect(-len * 0.17, -len * 0.2, len * 0.34, len * 0.15);
  ctx.restore();
}

/** Our last car: its front on a yellow disc */
export function drawLastCar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, r);
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fillStyle = '#ffc72e';
  ctx.fill();
  ctx.lineWidth = 0.14;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.beginPath();
  // Cabin with its windscreen cut out, body, wheels
  ctx.moveTo(-0.36, -0.48);
  ctx.lineTo(0.36, -0.48);
  ctx.lineTo(0.52, -0.06);
  ctx.lineTo(-0.52, -0.06);
  ctx.closePath();
  ctx.moveTo(-0.27, -0.36);
  ctx.lineTo(-0.37, -0.08);
  ctx.lineTo(0.37, -0.08);
  ctx.lineTo(0.27, -0.36);
  ctx.closePath();
  ctx.rect(-0.6, -0.06, 1.2, 0.38);
  ctx.rect(-0.54, 0.32, 0.24, 0.18);
  ctx.rect(0.3, 0.32, 0.24, 0.18);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-0.38, 0.12, 0.1, 0, Math.PI * 2);
  ctx.arc(0.38, 0.12, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** How far above the car the middle of its sign hangs, in radii: a place right beside it (the hall) stays readable */
export const LAST_CAR_LIFT = 2.1;

/** The same sign on a stem whose tip points at the car */
export function drawLastCarPin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - r * 0.55, y - r * (LAST_CAR_LIFT - 0.8));
  ctx.lineTo(x + r * 0.55, y - r * (LAST_CAR_LIFT - 0.8));
  ctx.closePath();
  ctx.fillStyle = INK;
  ctx.fill();
  drawLastCar(ctx, x, y - r * LAST_CAR_LIFT, r);
}

export function drawPlace(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, icon: MapPlace['icon'] | 'radar' | 'scrap' | 'zone' | 'jump' | 'crash'): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.scale(r, r);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  if (icon === 'home') {
    ctx.moveTo(0, -0.58);
    ctx.lineTo(0.6, -0.02);
    ctx.lineTo(0.4, -0.02);
    ctx.lineTo(0.4, 0.5);
    ctx.lineTo(-0.4, 0.5);
    ctx.lineTo(-0.4, -0.02);
    ctx.lineTo(-0.6, -0.02);
  } else if (icon === 'flag') {
    ctx.rect(-0.42, -0.6, 0.13, 1.2);
    ctx.rect(-0.29, -0.55, 0.38, 0.3);
    ctx.rect(0.09, -0.25, 0.38, 0.3);
  } else if (icon === 'paint') {
    ctx.moveTo(0, -0.62);
    ctx.quadraticCurveTo(0.45, -0.02, 0.4, 0.2);
    ctx.arc(0, 0.18, 0.4, 0, Math.PI);
    ctx.quadraticCurveTo(-0.45, -0.02, 0, -0.62);
  } else if (icon === 'fuel') {
    // A pump with its display, and the hose
    ctx.rect(-0.45, -0.55, 0.6, 0.12);
    ctx.rect(-0.45, -0.43, 0.12, 0.32);
    ctx.rect(0.03, -0.43, 0.12, 0.32);
    ctx.rect(-0.45, -0.11, 0.6, 0.61);
    ctx.rect(0.15, 0.2, 0.2, 0.12);
    ctx.rect(0.33, -0.3, 0.12, 0.62);
  } else if (icon === 'casino') {
    // A spade
    ctx.moveTo(0, -0.62);
    ctx.bezierCurveTo(0.15, -0.3, 0.55, -0.12, 0.55, 0.15);
    ctx.bezierCurveTo(0.55, 0.42, 0.2, 0.46, 0.07, 0.2);
    ctx.lineTo(0.2, 0.58);
    ctx.lineTo(-0.2, 0.58);
    ctx.lineTo(-0.07, 0.2);
    ctx.bezierCurveTo(-0.2, 0.46, -0.55, 0.42, -0.55, 0.15);
    ctx.bezierCurveTo(-0.55, -0.12, -0.15, -0.3, 0, -0.62);
  } else if (icon === 'bar') {
    // A mug of beer
    ctx.rect(-0.45, -0.18, 0.62, 0.72);
    for (const x of [-0.34, -0.14, 0.06]) { ctx.moveTo(x + 0.17, -0.3); ctx.arc(x, -0.3, 0.17, 0, Math.PI * 2); }
    ctx.rect(0.17, -0.08, 0.32, 0.12);
    ctx.rect(0.37, 0.04, 0.12, 0.28);
    ctx.rect(0.17, 0.32, 0.32, 0.12);
  } else if (icon === 'police') {
    // A shield with a star cut out of it
    ctx.moveTo(0, -0.64);
    ctx.quadraticCurveTo(0.28, -0.46, 0.52, -0.44);
    ctx.quadraticCurveTo(0.56, 0.34, 0, 0.66);
    ctx.quadraticCurveTo(-0.56, 0.34, -0.52, -0.44);
    ctx.quadraticCurveTo(-0.28, -0.46, 0, -0.64);
    for (let i = 0; i <= 10; i++) {
      const [a, d] = [-Math.PI / 2 - (i * Math.PI) / 5, i % 2 ? 0.14 : 0.33];
      if (i) ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d - 0.04);
      else ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d - 0.04);
    }
  } else if (icon === 'hospital') {
    ctx.rect(-0.17, -0.55, 0.34, 1.1);
    ctx.rect(-0.55, -0.17, 0.38, 0.34);
    ctx.rect(0.17, -0.17, 0.38, 0.34);
  } else if (icon === 'exam') {
    // The L of a learner
    ctx.rect(-0.3, -0.55, 0.22, 1.1);
    ctx.rect(-0.08, 0.33, 0.44, 0.22);
  } else if (icon === 'cars') {
    // A price tag
    ctx.moveTo(-0.6, 0);
    ctx.lineTo(-0.22, -0.4);
    ctx.lineTo(0.58, -0.4);
    ctx.lineTo(0.58, 0.4);
    ctx.lineTo(-0.22, 0.4);
    ctx.closePath();
    ctx.moveTo(-0.1, 0);
    ctx.arc(-0.2, 0, 0.1, 0, Math.PI * 2, true);
  } else if (icon === 'scrap') {
    // A magnet over a heap
    ctx.arc(0, -0.12, 0.42, Math.PI, 0);
    ctx.rect(-0.42, -0.12, 0.24, 0.3);
    ctx.rect(0.18, -0.12, 0.24, 0.3);
    ctx.rect(-0.5, 0.34, 1, 0.18);
  } else if (icon === 'zone') {
    // From one line to another
    ctx.rect(-0.55, -0.5, 0.14, 1);
    ctx.rect(0.41, -0.5, 0.14, 1);
    ctx.moveTo(-0.27, -0.09);
    ctx.lineTo(0, -0.09);
    ctx.lineTo(0, -0.32);
    ctx.lineTo(0.3, 0);
    ctx.lineTo(0, 0.32);
    ctx.lineTo(0, 0.09);
    ctx.lineTo(-0.27, 0.09);
  } else if (icon === 'jump') {
    // A ramp and the way off it
    ctx.moveTo(-0.62, 0.45);
    ctx.lineTo(0.12, -0.05);
    ctx.lineTo(0.12, 0.45);
    ctx.closePath();
    ctx.moveTo(0.2, -0.24);
    ctx.lineTo(0.06, -0.44);
    ctx.lineTo(0.6, -0.5);
    ctx.lineTo(0.42, 0);
    ctx.lineTo(0.31, -0.16);
  } else if (icon === 'crash') {
    // A warning triangle
    ctx.moveTo(0, -0.66);
    ctx.lineTo(0.64, 0.46);
    ctx.lineTo(-0.64, 0.46);
    ctx.closePath();
    ctx.moveTo(-0.09, -0.3);
    ctx.lineTo(-0.06, 0.12);
    ctx.lineTo(0.06, 0.12);
    ctx.lineTo(0.09, -0.3);
    ctx.closePath();
    ctx.moveTo(0.08, 0.28);
    ctx.arc(0, 0.28, 0.08, 0, Math.PI * 2, true);
  } else if (icon === 'radar') {
    // A camera on its post
    ctx.rect(-0.45, -0.5, 0.9, 0.56);
    ctx.rect(-0.09, 0.06, 0.18, 0.5);
    ctx.moveTo(0.2, -0.22);
    ctx.arc(0, -0.22, 0.2, 0, Math.PI * 2, true);
  } else {
    ctx.arc(0, 0, 0.36, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}
