import { packTable } from '../data/packCar';
import type * as THREE from 'three';
import type { ObjectKind } from '../types';

/**
 * Car lights: where every model has its lamps, and which of them are on.
 *
 * A new car needs one entry in CAR_LIGHTS. The boxes only say where to look: the glowing surface is
 * cut from the model's own lamp triangles (see objects/carLightRig.ts), so it always fits.
 */

/** [x0, x1, y0, y1, z0, z1] in car space: +X left, y up from the ground, +Z front (m) */
export type LampBox = readonly [number, number, number, number, number, number];

export interface CarLightSpec {
  /** Lamps on the left side; the right one is mirrored. A box across the centre line stays single */
  head?: LampBox[];
  /**
   * Pop-up headlights instead of `head`: names of the moving nodes in the car body, [left, right] (one
   * node carrying both lamps: the same name twice). All the lamp glass inside them glows and moves
   * along. Whoever animates the nodes asks arePopupsUp(any object of the car).
   */
  headParts?: readonly [string, string];
  /** The moving nodes' rotation.x with the lamps up and facing +Z */
  headRaised?: number;
  /** Position light at night, brake light when braking */
  tail: LampBox[];
  /** Lit only when braking (third brake light): leave out if the real car has none */
  stop?: LampBox[];
  reverse?: LampBox[];
  /** Names of the model's lamp materials (lowercase); keeps bodywork inside a box dark */
  material: RegExp;
}

const E46: CarLightSpec = {
  head: [[0.33, 0.7, 0.54, 0.71, 1.8, 2.03]],
  tail: [[0.54, 0.82, 0.74, 0.87, -2, -1.74]],
  stop: [[-0.16, 0.16, 1.28, 1.32, -1.4, -1.32]],
  reverse: [[0.54, 0.82, 0.68, 0.74, -2, -1.74]],
  material: /^(glass_head_light|glass_back_light|back_light_stop_light|light|stop)$/,
};

/** The coupe is the same model stretched to its own catalogue size */
function scaled(spec: CarLightSpec, sx: number, sy: number, sz: number): CarLightSpec {
  const f = (list?: LampBox[]) =>
    list?.map((b): LampBox => [b[0] * sx, b[1] * sx, b[2] * sy, b[3] * sy, b[4] * sz, b[5] * sz]);
  return { ...spec, head: f(spec.head), tail: f(spec.tail)!, stop: f(spec.stop), reverse: f(spec.reverse) };
}

export const CAR_LIGHTS: Partial<Record<ObjectKind, CarLightSpec>> = {
  mazda_mx5_nb: {
    head: [[0.34, 0.75, 0.53, 0.71, 1.56, 1.87]],
    tail: [[0.37, 0.76, 0.59, 0.81, -1.9, -1.63]],
    stop: [[-0.1, 0.1, 0.8, 0.87, -1.9, -1.85]],
    reverse: [[0.4, 0.53, 0.62, 0.78, -1.9, -1.82]],
    material: /redglass|clearglass/,
  },
  // Tail boxes leave out the amber indicator and the white reverse lamp in the middle
  mazda_mx5_na: {
    headParts: ['popup_l', 'popup_r'],
    tail: [
      [0.294, 0.706, 0.691, 0.767, -1.912, -1.569],
      [0.294, 0.706, 0.553, 0.616, -1.912, -1.569],
      [0.451, 0.52, 0.616, 0.691, -1.912, -1.569],
      [0.294, 0.373, 0.616, 0.691, -1.912, -1.569],
    ],
    reverse: [[0.373, 0.451, 0.616, 0.691, -1.912, -1.569]],
    stop: [[-0.118, 0.118, 0.729, 0.817, -1.912, -1.716]],
    material: /^(headlight_lens|bulb|lamps)$/,
  },
  mazda_mx5_na_stock: {
    headParts: ['popup_l', 'popup_r'],
    tail: [[0.329, 0.776, 0.422, 0.753, -1.873, -1.479]],
    // `lamp_white` is the black housing round the pop-up lamp here
    material: /^(glass_taillight|headlight_lens)(_\d+)?$/,
  },
  bmw_e46_compact: E46,
  bmw_e46_coupe: scaled(E46, 4.49 / 4.26, 1.37 / 1.41, 4.49 / 4.26),
  subaru_forester_mk2: {
    head: [[0.37, 0.82, 0.69, 0.89, 1.74, 2.14]],
    tail: [
      [0.56, 0.84, 0.72, 0.83, -2.07, -1.84],
      [0.63, 0.76, 0.94, 1.09, -2.03, -1.91],
    ],
    stop: [[-0.2, 0.2, 1.44, 1.51, -1.86, -1.8]],
    reverse: [[0.62, 0.8, 0.83, 0.94, -2.03, -1.91]],
    material: /redglass|clearglass/,
  },
  nissan_cube: {
    head: [[0.33, 0.77, 0.67, 0.88, 1.62, 1.87]],
    tail: [[0.12, 0.7, 0.58, 0.73, -1.94, -1.77]],
    stop: [[-0.17, 0.17, 1.52, 1.64, -1.73, -1.67]],
    reverse: [[0.18, 0.45, 0.6, 0.72, -1.93, -1.86]],
    material: /redglass|clearglass/,
  },
  bmw_f11_laweta: {
    head: [[0.44, 0.89, 0.63, 0.84, 1.9, 2.36]],
    tail: [[0.37, 0.83, 0.78, 1.01, -2.39, -1.98]],
    stop: [[-0.3, 0.3, 1.38, 1.44, -1.96, -1.9]],
    reverse: [[0.4, 0.63, 0.83, 0.88, -2.38, -2.26]],
    material: /redglass|clearglass/,
  },
  trabant: {
    head: [[0.44, 0.7, 0.54, 0.82, 1.55, 1.65]],
    tail: [[0.55, 0.68, 0.53, 0.82, -1.64, -1.52]],
    reverse: [[0.55, 0.69, 0.44, 0.525, -1.57, -1.51]],
    material: /pracovni/,
  },
  mini_cooper_2000: {
    head: [[0.49, 0.73, 0.54, 0.8, 1.46, 1.69]],
    tail: [[0.53, 0.72, 0.67, 0.88, -1.71, -1.55]],
    stop: [[-0.19, 0.19, 1.28, 1.34, -1.41, -1.34]],
    reverse: [[0.53, 0.72, 0.6, 0.67, -1.71, -1.55]],
    material: /matte__6eff1|m_0021_darkred|vehiclelights2|translucent_glass/,
  },
  range_rover_p38: {
    head: [[0.4, 0.8, 0.77, 1.0, 1.9, 2.36]],
    tail: [[0.47, 1.0, 0.78, 0.94, -2.36, -2.1]],
    reverse: [[0.47, 0.66, 0.94, 1.01, -2.36, -2.2]],
    material: /^(glass_headlight|lamp_red|lamp_smoke)$/,
  },
  mazda_rx7_fc: {
    headParts: ['popup_l', 'popup_r'],
    tail: [[0.4, 0.84, 0.74, 0.82, -2.2, -1.8], [0.495, 0.71, 0.66, 0.74, -2.2, -1.8]],
    reverse: [[0.4, 0.5, 0.66, 0.74, -2.2, -1.8]],
    material: /^lamp_(white|red)$/,
  },
  nissan_300zx: {
    head: [[0.38, 0.75, 0.5, 0.8, 1.6, 2.05]],
    tail: [[0.33, 0.88, 0.725, 0.79, -2.2, -1.7], [0.6, 0.88, 0.67, 0.725, -2.2, -1.7]],
    reverse: [[0.25, 0.34, 0.67, 0.73, -2.2, -1.9]],
    material: /^lamp_(white|red|reflector)$/,
  },
  mazda_929_hb: {
    headParts: ['popup_l', 'popup_r'],
    tail: [[0.3, 0.84, 0.735, 0.83, -2.4, -1.9], [0.405, 0.84, 0.64, 0.735, -2.4, -1.9]],
    reverse: [[0.3, 0.405, 0.64, 0.735, -2.4, -1.9]],
    material: /^lamp_(white|red)$/,
  },
  // The inner pair of tail lamps sits in the boot lid, reversing lamps in the lower strip
  lexus_is200: {
    head: [[0.389, 0.797, 0.45, 0.66, 1.75, 2.2]],
    tail: [[0.25, 0.8, 0.568, 0.86, -2.2, -1.8]],
    stop: [[-0.159, 0.159, 0.928, 0.97, -2.215, -2.163]],
    reverse: [[0.48, 0.62, 0.59, 0.66, -2.2, -2.0]],
    material: /^(lamp_(white|red)|glass_(headlight|taillight)|headlight_lens)(_\d+)?$/,
  },
  honda_nsx: {
    headParts: ['popup_l', 'popup_r'],
    tail: [[0.151, 0.767, 0.662, 0.908, -2.115, -2.029]],
    stop: [[-0.148, 0.148, 0.663, 0.908, -2.119, -2.075]],
    material: /^(lamp_(white|red)|glass_taillight|headlight_lens)(_\d+)?$/,
  },
  ...packTable((c): CarLightSpec => ({ ...c.lights, material: c.lampsOnBody ? /^(lamp_white|glass_headlight|part)(_\d+)?$/ : /^(lamp_(white|red)|glass_(headlight|taillight)|headlight_lens)(_\d+)?$/ })),
};

/** Car trailer: red lenses at the back of the frame (its front and side ones are only reflectors) */
export const TRAILER_LIGHTS: CarLightSpec = {
  tail: [[0.4, 1.4, 0.3, 0.8, -2.7, -2.5]],
  material: /lens_red/,
};

/** The trailer model on screen; which car tows it is in utils/trailer.ts */
export const trailerLights: { model: THREE.Object3D | null; spec: CarLightSpec; back: number } = { model: null, spec: TRAILER_LIGHTS, back: 2.5 };

// --- Which lamps are on -----------------------------------------------------------------------------

export const LIGHT_BRAKE = 1;
export const LIGHT_REVERSE = 2;

/** Pedal travel that counts as pressed (gamepad triggers are analog) */
const PEDAL_ON = 0.04;
/** Below this speed (m/s) the brake pedal selects reverse in an automatic: same limit as the physics */
const ROLLING = 0.25;

/**
 * Brake and reverse lights from the pedals. The handbrake and lifting off the gas light nothing.
 * In an automatic S / the left trigger is both the brake and reverse, so the direction decides.
 */
export function carLightFlags(throttle: number, brake: number, vFwd: number, gear: number, manual: boolean): number {
  const gas = throttle > PEDAL_ON;
  const pedal = brake > PEDAL_ON;
  const reverse = gear === -1;
  // The gas also brakes while the car still rolls against the chosen direction
  let braking = gas && (manual && reverse ? vFwd > ROLLING : vFwd < -ROLLING);
  // Both pedals: the car is held on the brakes, also standing still
  if (pedal) braking ||= manual || gas || vFwd > ROLLING || (!reverse && vFwd < -ROLLING);
  return (braking ? LIGHT_BRAKE : 0) | (reverse && (manual || !braking) ? LIGHT_REVERSE : 0);
}

/** What the driver did with the pop-up headlights: nothing (they follow the lights), raised or closed by hand */
export const POPUP_AUTO = 0;
export const POPUP_UP = 1;
export const POPUP_DOWN = 2;

export function hasPopups(kind: ObjectKind): boolean {
  return CAR_LIGHTS[kind]?.headParts !== undefined;
}

/** Should the pop-up headlights of this car be up? NightLights keeps `userData` of the car's group up to date */
export function arePopupsUp(part: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = part; o; o = o.parent) {
    if (o.userData.headlightsOn === undefined) continue;
    return o.userData.popups ? o.userData.popups === POPUP_UP : o.userData.headlightsOn === true;
  }
  return false;
}

/** Lights of the car driven on this device, written by the driving loop */
export const localCarLights = { carId: null as string | null, flags: 0, popups: POPUP_AUTO, headlightsOn: false };

/** The driver's switch: raise the pop-ups by hand, or close them, until the lights next go on or off */
export function toggleLocalPopups(): void {
  const { popups, headlightsOn } = localCarLights;
  const up = popups === POPUP_AUTO ? headlightsOn : popups === POPUP_UP;
  localCarLights.popups = up === headlightsOn ? (up ? POPUP_DOWN : POPUP_UP) : POPUP_AUTO;
}

/** NightLights tells whether the driven car has its headlights on */
export function publishLocalHeadlights(on: boolean): void {
  if (localCarLights.headlightsOn === on) return;
  localCarLights.headlightsOn = on;
  localCarLights.popups = POPUP_AUTO;
}

/** Flashing the headlights: three blinks. Pop-up ones need a moment to rise, and stay up a little longer */
const FLASH_MS = 1300;
const BLINK_MS = 420;
const flashes = new Map<string, number>();
export function flashCar(carId: string): void { flashes.set(carId, performance.now()); }
/** 0 = not flashing, else how bright the lamps are now (0.01 between two blinks) */
export function flashOf(carId: string): number {
  const at = flashes.get(carId);
  if (at === undefined) return 0;
  const t = performance.now() - at;
  if (t > FLASH_MS) { flashes.delete(carId); return 0; }
  return t % BLINK_MS < BLINK_MS * 0.6 ? 1 : 0.01;
}

/** Untrusted `popups` field of a car_state packet; missing (older build) or odd values = follow the lights */
export function sanitizePopups(raw: unknown): number {
  return raw === POPUP_UP || raw === POPUP_DOWN ? raw : POPUP_AUTO;
}

export function publishLocalCarLights(carId: string, flags: number): void {
  if (localCarLights.carId !== carId) localCarLights.popups = POPUP_AUTO;
  localCarLights.carId = carId;
  localCarLights.flags = flags;
}

/** Untrusted `lights` field of a car_state packet; missing (older build) or odd values = all off */
export function sanitizeCarLights(raw: unknown): number {
  return raw === 1 || raw === 2 || raw === 3 ? raw : 0;
}

/** Name of the lamp group inside a car body: the cockpit's cabin copy skips it */
export const CAR_LIGHTS_NAME = 'car-lights';
