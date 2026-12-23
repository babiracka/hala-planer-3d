import { useSyncExternalStore } from 'react';

/**
 * Steering wheels (Gamepad API). Browsers report them with an empty `mapping`, and every model numbers its
 * axes and buttons differently, so nothing here is guessed: the player shows each control once
 * (WheelPanel.tsx) and the result is remembered per `gamepad.id`. Pedals or a shifter plugged in as separate
 * devices are simply further devices with bindings of their own.
 *
 * gamepad.ts polls the devices and calls `stepWheels`; the walkthrough controller reads `wheel`.
 */

export const WHEEL_CONTROLS = [
  'steerLeft', 'steerRight', 'throttle', 'brake', 'clutch', 'shiftUp', 'shiftDown', 'handbrake', 'exit', 'camera',
] as const;
export type WheelControl = (typeof WHEEL_CONTROLS)[number];
/** Controls that press something once, as opposed to being held */
export type WheelPress = 'shiftUp' | 'shiftDown' | 'exit' | 'camera';

/** An axis or a button, with its value at rest and at the end of its travel (which also covers reversed axes) */
interface Binding {
  src: 'axis' | 'button';
  i: number;
  from: number;
  to: number;
}

type Profile = Partial<Record<WheelControl, Binding>>;
export type WheelDraft = Partial<Record<WheelControl, Binding & { id: string }>>;

interface Saved {
  devices: Record<string, Profile>;
  /** Part of the wheel's travel (0.15..1) that gives full lock */
  turn: number;
}

/** Live input; everything is 0 / false while there is no wheel or it is muted */
export const wheel = { steer: 0, throttle: 0, brake: 0, handbrake: false, clutch: false };
/** The same before muting, for the preview in the panel; steer covers the whole travel of the wheel */
export const wheelRaw = { steer: 0, throttle: 0, brake: 0 };

export const MIN_TURN = 0.15;
const DEFAULT_TURN = 0.6;
const STEER_DEAD = 0.004;
const PEDAL_DEAD = 0.03;

// === Saved calibration ===

const STORAGE_KEY = 'planer_hali_wheel_v1';

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Saved> | null;
    if (raw && typeof raw.devices === 'object' && raw.devices) {
      const turn = Number(raw.turn);
      return { devices: raw.devices, turn: turn >= MIN_TURN && turn <= 1 ? turn : DEFAULT_TURN };
    }
  } catch {
    /* private mode or a damaged entry: start without a calibration */
  }
  return { devices: {}, turn: DEFAULT_TURN };
}

let saved = load();

function store(next: Saved): void {
  saved = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    /* keep it for this session */
  }
  refresh();
}

export function isWheelDevice(id: string): boolean {
  return saved.devices[id] !== undefined;
}

export function setWheelTurn(turn: number): void {
  store({ ...saved, turn: Math.max(MIN_TURN, Math.min(1, turn)) });
}

function withoutConnected(): Record<string, Profile> {
  const devices = { ...saved.devices };
  for (const gp of navigator.getGamepads()) if (gp?.connected) delete devices[gp.id];
  return devices;
}

export function saveWheel(draft: WheelDraft): void {
  const devices = withoutConnected();
  for (const control of WHEEL_CONTROLS) {
    const d = draft[control];
    if (!d) continue;
    const { id, ...binding } = d;
    devices[id] = { ...devices[id], [control]: binding };
  }
  store({ ...saved, devices });
}

export function forgetWheel(): void {
  store({ ...saved, devices: withoutConnected() });
}

// === What is plugged in (for the interface) ===

interface WheelStatus {
  /** Something that is, or may be, a wheel */
  present: boolean;
  calibrated: boolean;
  turn: number;
}

const WHEEL_NAMES = /wheel|racing|driving force|\bg(25|27|29|920|923)\b|thrustmaster|moza|fanatec|simagic|simucube|cammus/i;
/** In XInput mode a wheel looks like a pad and works as one; it can still be calibrated if its name gives it away */
export function looksLikeWheel(gp: Gamepad): boolean {
  return gp.mapping !== 'standard' || isWheelDevice(gp.id) || WHEEL_NAMES.test(gp.id);
}

let status: WheelStatus = { present: false, calibrated: false, turn: saved.turn };
const listeners = new Set<() => void>();

/** Looks at the devices again: after plugging in, unplugging and calibrating */
export function refresh(): void {
  let present = false;
  let calibrated = false;
  for (const gp of navigator.getGamepads()) {
    if (!gp?.connected) continue;
    present ||= looksLikeWheel(gp);
    calibrated ||= isWheelDevice(gp.id);
  }
  if (present === status.present && calibrated === status.calibrated && saved.turn === status.turn) return;
  status = { present, calibrated, turn: saved.turn };
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useWheelStatus(): WheelStatus {
  return useSyncExternalStore(subscribe, () => status);
}

// === Driving ===

interface Device {
  id: string;
  profile: Profile;
  /** First value seen for each control. Until an axis moves, browsers report 0, which for a pedal resting
   *  at 1 or -1 would mean "half pressed": such a control stays off until it has moved or been seen at rest */
  first: Partial<Record<WheelControl, number>>;
  live: Partial<Record<WheelControl, boolean>>;
  down: Partial<Record<WheelControl, boolean>>;
}

const devices = new Map<number, Device>();

const raw = (gp: Gamepad, b: Binding): number =>
  b.src === 'axis' ? (gp.axes[b.i] ?? b.from) : Math.max(gp.buttons[b.i]?.value ?? 0, gp.buttons[b.i]?.pressed ? 1 : 0);

function read(gp: Gamepad, d: Device, control: WheelControl): number {
  const b = d.profile[control];
  if (!b) return 0;
  const v = raw(gp, b);
  const part = Math.max(0, Math.min(1, (v - b.from) / (b.to - b.from)));
  if (!d.live[control]) {
    const first = (d.first[control] ??= v);
    if (Math.abs(v - first) < 0.02 && part > 0.08) return 0;
    d.live[control] = true;
  }
  return part;
}

const pedal = (v: number): number => Math.max(0, Math.min(1, (v - PEDAL_DEAD) / (1 - 2 * PEDAL_DEAD)));

/** Who steers: the wheel takes over when it is turned, a key or a stick takes over when it is used */
let steering = false;
let steerRef = 0;

export function releaseWheel(): void {
  wheel.steer = wheel.throttle = wheel.brake = 0;
  wheel.handbrake = wheel.clutch = false;
}

/** Every polling frame. Returns false when no calibrated wheel is connected */
export function stepWheels(
  pads: readonly (Gamepad | null)[],
  driving: boolean,
  muted: boolean,
  onPress: (control: WheelPress) => void
): boolean {
  let any = false;
  let left = 0;
  let right = 0;
  let gas = 0;
  let brake = 0;
  let clutch = 0;
  let handbrake = 0;
  for (let i = 0; i < pads.length; i++) {
    const gp = pads[i];
    const profile = gp?.connected ? saved.devices[gp.id] : undefined;
    if (!gp || !profile) {
      if (devices.size) devices.delete(i);
      continue;
    }
    any = true;
    let d = devices.get(i);
    const fresh = !d || d.id !== gp.id || d.profile !== profile;
    if (!d || fresh) {
      d = { id: gp.id, profile, first: {}, live: {}, down: {} };
      devices.set(i, d);
    }
    left = Math.max(left, read(gp, d, 'steerLeft'));
    right = Math.max(right, read(gp, d, 'steerRight'));
    gas = Math.max(gas, read(gp, d, 'throttle'));
    brake = Math.max(brake, read(gp, d, 'brake'));
    clutch = Math.max(clutch, read(gp, d, 'clutch'));
    handbrake = Math.max(handbrake, read(gp, d, 'handbrake'));
    pressed(gp, d, 'shiftUp', muted || fresh, onPress);
    pressed(gp, d, 'shiftDown', muted || fresh, onPress);
    pressed(gp, d, 'exit', muted || fresh, onPress);
    pressed(gp, d, 'camera', muted || fresh, onPress);
  }
  if (!any) {
    releaseWheel();
    wheelRaw.steer = wheelRaw.throttle = wheelRaw.brake = 0;
    steering = false;
    steerRef = 0;
    return false;
  }

  wheelRaw.steer = right - left;
  wheelRaw.throttle = pedal(gas);
  wheelRaw.brake = pedal(brake);
  if (muted || !driving) {
    releaseWheel();
    return true;
  }
  const turned = Math.max(0, Math.abs(wheelRaw.steer) - STEER_DEAD) / (saved.turn - STEER_DEAD);
  wheel.steer = Math.sign(wheelRaw.steer) * Math.min(1, turned);
  // The harder pressed pedal wins, as on a pad; with more gas than brake the physics applies both
  wheel.throttle = wheelRaw.brake > wheelRaw.throttle ? 0 : wheelRaw.throttle;
  wheel.brake = wheelRaw.brake;
  wheel.handbrake = handbrake > 0.5;
  wheel.clutch = clutch > 0.5;
  return true;
}

function pressed(gp: Gamepad, d: Device, control: WheelPress, silent: boolean, onPress: (c: WheelPress) => void): void {
  const now = read(gp, d, control) > 0.5;
  if (now === Boolean(d.down[control])) return;
  d.down[control] = now;
  if (now && !silent) onPress(control);
}

/**
 * The front wheels' position asked for by the wheel (-1 left .. +1 right), or null while something else steers.
 * A wheel left on the desk must not hold the car straight against the keyboard.
 */
export function wheelSteering(otherInput: boolean): number | null {
  if (otherInput) {
    steering = false;
    steerRef = wheelRaw.steer;
  } else if (!steering && Math.abs(wheelRaw.steer - steerRef) > 0.01) steering = true;
  return steering ? wheel.steer : null;
}

// === Calibration ===

export const STEER_CONTROLS: readonly WheelControl[] = ['steerLeft', 'steerRight'];
const PEDAL_CONTROLS: readonly WheelControl[] = ['throttle', 'brake', 'clutch'];

interface Track {
  id: string;
  src: 'axis' | 'button';
  i: number;
  base: number;
  /** Still 0 since the start: the browser may not know the real position yet */
  asleep: boolean;
  far: number;
  returnedAt: number;
  off: boolean;
}

/**
 * Watches every device while the player moves one control to its end and lets go.
 * `poll` returns the binding once the control has come back.
 */
export class WheelCapture {
  private tracks = new Map<string, Track>();

  constructor(
    private control: WheelControl,
    private draft: WheelDraft
  ) {}

  poll(now: number): (Binding & { id: string }) | null {
    for (const gp of navigator.getGamepads()) {
      // An ordinary pad lying next to the wheel stays a pad
      if (!gp?.connected || !looksLikeWheel(gp)) continue;
      for (let i = 0; i < gp.axes.length; i++) {
        const hit = this.watch(gp, 'axis', i, gp.axes[i], now);
        if (hit) return hit;
      }
      // Triggers of an XInput wheel are analogue buttons; elsewhere a pedal is always an axis
      if (STEER_CONTROLS.includes(this.control)) continue;
      if (PEDAL_CONTROLS.includes(this.control) && gp.mapping !== 'standard') continue;
      for (let i = 0; i < gp.buttons.length; i++) {
        const b = gp.buttons[i];
        const hit = this.watch(gp, 'button', i, Math.max(b.value, b.pressed ? 1 : 0), now);
        if (hit) return hit;
      }
    }
    return null;
  }

  private watch(gp: Gamepad, src: 'axis' | 'button', i: number, v: number, now: number): (Binding & { id: string }) | null {
    const key = `${gp.index}:${src}:${i}`;
    let t = this.tracks.get(key);
    if (!t) {
      t = { id: gp.id, src, i, base: v, asleep: src === 'axis' && v === 0, far: v, returnedAt: 0, off: false };
      this.tracks.set(key, t);
      return null;
    }
    // A hat switch rests outside -1..1
    if (Math.abs(v) > 1.05) t.off = true;
    if (t.off) return null;
    if (t.asleep && v !== 0) {
      t.asleep = false;
      // The first report jumps to where the axis really is: next to an end, that is a pedal at rest
      if (Math.abs(v) > 0.5) t.base = t.far = v;
    }
    if (Math.abs(v - t.base) > Math.abs(t.far - t.base)) t.far = v;
    const travel = t.far - t.base;
    if (Math.abs(travel) < (STEER_CONTROLS.includes(this.control) ? 0.25 : 0.5)) return null;
    if (Math.abs(v - t.base) > Math.abs(travel) * 0.2) {
      t.returnedAt = 0;
      return null;
    }
    if (!t.returnedAt) t.returnedAt = now;
    if (now - t.returnedAt < 250) return null;
    if (this.taken(t, travel)) {
      // Not the one asked for (a wheel moved along the way): forget the movement
      t.far = t.base;
      t.returnedAt = 0;
      return null;
    }
    // A pedal rests where it came to rest; the middle of a wheel is where it was at the start
    const from = STEER_CONTROLS.includes(this.control) ? (this.draft.steerLeft?.from ?? t.base) : v;
    return { id: t.id, src, i, from, to: t.far };
  }

  private taken(t: Track, travel: number): boolean {
    const same = (c: WheelControl): boolean => {
      const d = this.draft[c];
      return Boolean(d && d.id === t.id && d.src === t.src && d.i === t.i);
    };
    const left = this.draft.steerLeft;
    if (this.control === 'steerLeft') return false;
    // Right is the same axis the other way
    if (this.control === 'steerRight') return !same('steerLeft') || Math.sign(travel) === Math.sign(left!.to - left!.from);
    if (same('steerLeft')) return true;
    // Gas and brake may share one axis, each with its own half
    return PEDAL_CONTROLS.some((c) => {
      const d = this.draft[c];
      return c !== this.control && same(c) && (d!.src === 'button' || Math.sign(d!.to - d!.from) === Math.sign(travel));
    });
  }
}
