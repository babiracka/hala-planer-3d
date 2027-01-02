import { packTable } from '../data/packCar';
import type * as THREE from 'three';
import type { ObjectKind } from '../types';

/**
 * Car lights: where every model has its lamps, and which of them are on.
 *
 * A new car needs one entry in CAR_LIGHTS. The boxes only say where to look: the glowing surface is
 * cut from the model's own lamp triangles (see objects/carLightRig.ts), so it always fits. Red glass glows as the
 * tail and brake light and clear glass as the reversing one, so the boxes of both may cover the whole lamp.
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
  /** The model's glass does not show the reversing lamp, which is round: light the ellipse in its box */
  roundReverse?: boolean;
  /** Tail and brake lights whatever the colour of the glass */
  anyGlass?: boolean;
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

/** The converter measured the boxes by the middles of triangles, which often left out the rim of the lamp */
function wider([x0, x1, y0, y1, z0, z1]: LampBox, by = 0.12): LampBox {
  const inner = x0 - by;
  // Lamps that run across the whole car meet in the middle
  return [x0 < 0 ? inner : inner < 0.1 ? 0 : inner, x1 + by, y0 - by * 0.6, y1 + by * 0.6, z0 - 0.1, z1 + (z1 > 0 ? 0.1 : 0.25)];
}

const CONVERTED_LAMPS = /^(lamp_(white|red)|glass_(headlight|taillight)|headlight_lens)(_\d+)?$/;

/** Converted cars whose lamps the converter got wrong: these replace what is in their data */
const CONVERTED_FIXES: Partial<Record<ObjectKind, Partial<CarLightSpec>>> = {
  audi_a6_c8: { stop: [[-0.18, 0.18, 0.85, 0.92, -2.5, -2.3]] },
  toyota_avalon: { stop: [[-0.22, 0.22, 0.89, 0.95, -2.5, -2.3]] },
  mercedes_g63: { stop: [[-0.2, 0.2, 1.78, 1.87, -2.05, -1.9]] },
  mazda_rx7_fc_infini: { tail: [[0.346, 0.89, 0.5, 0.8, -2.2, -1.5]], reverse: [[0.25, 0.343, 0.57, 0.76, -2.12, -1.9]], anyGlass: true },
  mazda_roadster_rs: { tail: [[0.3, 0.85, 0.54, 0.8, -1.95, -1.4]], reverse: [[0.415, 0.525, 0.6, 0.71, -1.95, -1.6]], roundReverse: true },
  bmw_m3_e46: { reverse: [[0.345, 0.52, 0.62, 0.7, -2.2, -1.95]] },
  bmw_m3_e92: { reverse: [[0.36, 0.47, 0.77, 0.85, -2.25, -2.05]] },
  bmw_m4_f82: { reverse: [[0.35, 0.46, 0.775, 0.83, -2.26, -2.05]] },
  audi_r8_gt: { reverse: [[0.36, 0.45, 0.685, 0.72, -2.2, -1.9]] },
  bmw_e46_sedan: { tail: [[0.33, 0.87, 0.7, 0.92, -2.35, -1.88]], reverse: [[0.33, 0.52, 0.79, 0.9, -2.35, -2.1]] },
  // Measured on the lamps of the number plate
  honda_civic_eg: { reverse: [[0.36, 0.56, 0.58, 0.76, -1.98, -1.8]] },
  honda_civic_ek9: { reverse: undefined },
  lexus_lfa: { reverse: undefined },
  shelby_gt350r: { reverse: undefined, stop: undefined },
  suzuki_cappuccino: { head: [[0.247, 0.68, 0.43, 0.623, 1.217, 1.705]], reverse: [[0.3, 0.38, 0.56, 0.64, -1.65, -1.4]], roundReverse: true },
  nissan_180sx: { tail: [[0.278, 0.86, 0.6, 0.9, -2.2, -1.7]] },
  nissan_sentra_b12: { head: [[0.216, 0.763, 0.56, 0.761, 1.609, 2.211]], reverse: [[0.44, 0.64, 0.66, 0.76, -2.05, -1.85]] },
  // Without the indicators in the bumper
  porsche_911_singer: { head: [[0.455, 0.797, 0.53, 0.76, 1.548, 2.046]] },
  datsun_240k: { head: [[0.368, 0.769, 0.52, 0.721, 1.965, 2.297]] },
  nissan_laurel_c33: { head: [[0.295, 0.845, 0.47, 0.658, 1.818, 2.451]] },
  autozam_az1: { head: [[0.248, 0.562, 0.39, 0.586, 1.318, 1.722]] },
  datsun_510_wagon: { head: [[0.308, 0.722, 0.475, 0.666, 1.798, 2.112]] },
  // Smoked lamps without red in them
  nissan_silvia_s14: { material: /^(lamp_(white|red)|glass_(headlight|taillight)|window_glass|headlight_lens)(_\d+)?$/, anyGlass: true },
  saab_93_aero: {
    tail: [[0.47, 0.85, 0.68, 0.9, -2.25, -1.8]],
    reverse: [[0.33, 0.45, 0.71, 0.79, -2.25, -2.05]],
    material: /^(lamp_(white|red)|glass_(headlight|taillight)|window_glass|headlight_lens)(_\d+)?$/,
  },
  mitsubishi_evo_x: {
    tail: [[0.56, 0.86, 0.84, 1.06, -2.25, -1.6]],
    reverse: [[0.42, 0.52, 0.92, 0.99, -2.25, -1.95]],
    material: /^(lamp_(white|red)|glass_(headlight|taillight)|headlight_lens|window_glass)(_\d+)?$/,
    anyGlass: true,
  },
  nissan_skyline_r34: {
    stop: [[-0.22, 0.22, 0.9, 0.97, -2.35, -2.1]],
    material: /^(lamp_(white|red)|glass_(headlight|taillight)|headlight_lens|part_10)(_\d+)?$/,
    anyGlass: true,
  },
};

export const CAR_LIGHTS: Partial<Record<ObjectKind, CarLightSpec>> = {
  mazda_mx5_nb: {
    head: [[0.34, 0.75, 0.53, 0.71, 1.56, 1.87]],
    tail: [[0.37, 0.76, 0.59, 0.81, -1.9, -1.63]],
    stop: [[-0.1, 0.1, 0.8, 0.87, -1.9, -1.85]],
    reverse: [[0.4, 0.53, 0.62, 0.78, -1.9, -1.82]],
    material: /redglass|clearglass/,
  },
  mazda_mx5_na: {
    headParts: ['popup_l', 'popup_r'],
    tail: [[0.294, 0.745, 0.54, 0.775, -1.912, -1.5]],
    reverse: [[0.294, 0.5, 0.54, 0.775, -1.912, -1.569]],
    stop: [[-0.118, 0.118, 0.729, 0.817, -1.912, -1.716]],
    material: /^(headlight_lens|bulb|lamps)$/,
  },
  mazda_mx5_na_stock: {
    headParts: ['popup_l', 'popup_r'],
    tail: [[0.329, 0.776, 0.52, 0.77, -1.873, -1.479]],
    reverse: [[0.363, 0.459, 0.617, 0.713, -1.873, -1.6]],
    roundReverse: true,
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
    material: /matte__6eff1|m_0021_darkred|vehiclelights2|translucent_glass|headlight_glass/,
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
  ...packTable((c, kind): CarLightSpec => ({
    ...c.lights,
    head: c.lampsOnBody ? c.lights.head : c.lights.head?.map((b) => wider(b, 0.04)),
    tail: c.lampsOnBody ? c.lights.tail : c.lights.tail.map((b) => wider(b)),
    material: c.lampsOnBody ? /^(lamp_white|glass_headlight|part)(_\d+)?$/ : CONVERTED_LAMPS,
    ...CONVERTED_FIXES[kind],
  })),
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
