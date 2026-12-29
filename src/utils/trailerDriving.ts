import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import { isRoundOn } from '../rent/rentStore';
import type { CarDriftSpec, DriftCarState } from './driftPhysics';
import type { RemoteCarLiveState } from './multiplayer';
import {
  checkHitch, checkLoadLine, fitsTrailer, guideAlongRamps, remoteRig, resolveTrailer, rig, setTrailerHud,
  STILL_SPEED, TOW_HOOKS, trailerType, trailerPoint, wouldJackknife,
} from './trailer';
import { checkWallDrivingCollision } from './turningPath';
import { isNormalMode } from '../mode/gameMode';

/** What the trailer changes for the car we drive: called from the frame loop in Scene */

const MAX_TOW_REVERSE = 2.4;
/** Engine and brakes shared with the trailer: empty / with a car on it / no trailer */
const PULL = { empty: 0.82, loaded: 0.6 };
const BRAKE = { empty: 0.9, loaded: 0.74 };

const towedSpecs = new WeakMap<CarDriftSpec, Map<string, CarDriftSpec>>();

/** Slower to speed up, slower to stop. Bogdan's own numbers already include the empty trailer */
export function towedSpec(spec: CarDriftSpec, carId: string, kind: ObjectKind): CarDriftSpec {
  const own = kind === 'bmw_f11_laweta';
  const towing = rig.hitch === carId;
  if (!towing && !own) return spec;
  const key = `${towing}|${rig.load !== null}|${own}|${rig.type}`;
  let cache = towedSpecs.get(spec);
  if (!cache) towedSpecs.set(spec, (cache = new Map()));
  let out = cache.get(key);
  if (!out) {
    const state = rig.load ? 'loaded' : 'empty';
    const type = towing ? trailerType().pull : 1;
    const base = own ? { pull: PULL.empty, brake: BRAKE.empty } : { pull: 1, brake: 1 };
    out = {
      ...spec,
      engineAccel: spec.engineAccel * ((towing ? PULL[state] * type : 1) / base.pull),
      brakeDecel: spec.brakeDecel * ((towing ? BRAKE[state] * type : 1) / base.brake),
      maxReverseSpeed: towing ? Math.min(MAX_TOW_REVERSE, spec.maxReverseSpeed) : spec.maxReverseSpeed,
      inertiaFactor: own ? (towing ? spec.inertiaFactor : 1.1) : spec.inertiaFactor * 1.3,
    };
    cache.set(key, out);
  }
  return out;
}

let foldedUntil = 0;

/** After the physics step of our car: hold the tow car, or ease a car onto the ramps */
export function stepWithTrailer(
  ds: DriftCarState, car: SceneObject, prevX: number, prevZ: number, prevRot: number, dt: number
): void {
  if (rig.hitch === car.id) {
    const folding = ds.vFwd < 0 && wouldJackknife(car.kind, ds.x, ds.z, ds.rotY);
    if (folding) foldedUntil = performance.now() + 1500;
    // Folded to the limit, or somebody still sits in the car on the deck: stay put
    if (folding || rig.guest) {
      ds.x = prevX;
      ds.z = prevZ;
      ds.rotY = prevRot;
      ds.vx = ds.vz = ds.vFwd = ds.vLat = ds.yawRate = 0;
    }
    return;
  }
  // Backing up to the drawbar: the ball stops at the coupler instead of rolling over it
  if (ds.vFwd < 0 && TOW_HOOKS[car.kind] !== undefined && !checkHitch(car.kind, prevX, prevZ, prevRot).past) {
    const h = checkHitch(car.kind, ds.x, ds.z, ds.rotY);
    if (h.past && h.ready) {
      ds.x = prevX;
      ds.z = prevZ;
      ds.rotY = prevRot;
      ds.vx = ds.vz = ds.vFwd = ds.vLat = ds.yawRate = 0;
      return;
    }
  }
  if (!checkLoadLine(car.id, car.kind, ds.x, ds.z, ds.rotY).on) return;
  guideAlongRamps(ds, prevX, prevZ, dt);
  const s = Math.sin(ds.rotY);
  const c = Math.cos(ds.rotY);
  ds.vFwd = ds.vx * s + ds.vz * c;
  ds.vLat = ds.vx * c - ds.vz * s;
}

/** Why Bogdan can't take our car to the track by himself; null = he can */
export function autopilotBlock(
  objects: SceneObject[], bogdan: SceneObject, car: SceneObject, remoteCars: Map<string, RemoteCarLiveState> | undefined
): string | null {
  const t = resolveTrailer(objects);
  const name = (id: string | null) => objects.find((o) => o.id === id)?.label ?? 'inne auto';
  if (isNormalMode()) return 'w trybie normalnym jeździsz sam';
  if (isRoundOn()) return 'w trakcie rundy nie ma dalekich wyjazdów';
  if (!t || t.ownerId !== bogdan.id) return 'to auto nie ma lawety';
  if (remoteCars?.has(bogdan.id)) return 'ktoś siedzi za jego kierownicą';
  if (remoteRig()?.towId === bogdan.id) return 'właśnie wiezie kogoś innego';
  if (t.hitch !== bogdan.id) return t.hitch ? `laweta jest zapięta do: ${name(t.hitch)}` : 'laweta jest odpięta';
  if (!trailerType().cars) return `zamiast lawety ma przyczepę: ${trailerType().name.toLowerCase()}`;
  if (t.load) return `na lawecie stoi już ${name(t.load)}`;
  if (rig.cargo) return 'na lawecie są meble';
  if (rig.guest && rig.guest !== car.id) return `na lawecie stoi już ${name(rig.guest)}`;
  if (!fitsTrailer(car.kind)) return 'to auto jest za duże na lawetę';
  return null;
}

const metres = (v: number, digits = 1) => v.toFixed(digits).replace('.', ',');

/** Hint and button for the car we drive. `autopilot` = reason to show next to Bogdan, if any */
export function updateTrailerHud(ds: DriftCarState, car: SceneObject, objects: SceneObject[], gateOpen: boolean, autopilot: string | null): void {
  if (!rig.exists) return setTrailerHud(null, null);
  const speed = Math.hypot(ds.vx, ds.vz);
  const name = (id: string | null) => objects.find((o) => o.id === id)?.label ?? 'auto';

  if (rig.hitch === car.id) {
    if (rig.guest) return setTrailerHud(null, `Auto na lawecie (${name(rig.guest)}) nie jest zabezpieczone: jego kierowca musi wysiąść albo zjechać`);
    if (performance.now() < foldedUntil) return setTrailerHud(null, 'Przyczepa się składa: podjedź kawałek do przodu');
    if (speed > STILL_SPEED) return setTrailerHud(null, null);
    if (checkWallDrivingCollision(rig.x, rig.z, rig.yaw, trailerType().w, trailerType().l, gateOpen)) {
      return setTrailerHud(null, 'Tu nie odepniesz przyczepy: stoi w przeszkodzie');
    }
    return setTrailerHud('unhitch', rig.load ? `Na lawecie: ${name(rig.load)}` : null);
  }

  if (TOW_HOOKS[car.kind] !== undefined) {
    const h = checkHitch(car.kind, ds.x, ds.z, ds.rotY);
    if (h.ready && speed < 1) return setTrailerHud('hitch', null);
    if (h.near) {
      return setTrailerHud(null, h.past ? 'Za daleko: podjedź kawałek do przodu' : h.crooked ? 'Ustaw auto równo z dyszlem' : `Cofnij hakiem do dyszla: ${metres(h.dist)} m`);
    }
  }

  const line = checkLoadLine(car.id, car.kind, ds.x, ds.z, ds.rotY);
  if (line.onDeck) {
    return speed < STILL_SPEED
      ? setTrailerHud('strap', line.along > -0.3 ? 'Auto stoi na lawecie' : 'Możesz podjechać jeszcze kawałek')
      : setTrailerHud(null, null);
  }
  if (line.on) return setTrailerHud(null, 'Powoli do przodu: najazdy same prowadzą auto');

  // Behind the ramps, but something is in the way
  const foot = trailerPoint(0, -7);
  if (Math.hypot(ds.x - foot.x, ds.z - foot.z) < 3.2 && speed < 8) {
    if (!trailerType().cars) return setTrailerHud(null, 'Ta przyczepa nie wozi aut. Lawetę wybierzesz przy niej: Przeprowadzki');
    const spec = CATALOG[car.kind];
    if (!fitsTrailer(car.kind)) {
      return setTrailerHud(null, `Za duże na lawetę: ${metres(spec.length, 2)} × ${metres(spec.width, 2)} m (mieści się do 4,80 × 1,90 m)`);
    }
    if (rig.load || rig.guest) return setTrailerHud(null, `Laweta zajęta: ${name(rig.load ?? rig.guest)}`);
    if (rig.cargo) return setTrailerHud(null, 'Laweta zajęta: meble');
    return setTrailerHud(null, 'Wjedź prosto na najazdy lawety');
  }
  setTrailerHud(null, autopilot && !isNormalMode() ? `Bogdan nie zawiezie Cię sam: ${autopilot}` : null);
}
