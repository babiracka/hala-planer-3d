import { flatTiresOf } from '../utils/tirePuncture';
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CATALOG, ObjectKind, SceneObject } from '../types';
import { createAudioBus, getAudioContext, resumeOnGesture } from '../utils/audioContext';
import { getCarAudioBuffers } from '../utils/carAudioBuffers';
import { bogdanRuntime } from '../utils/bogdanShuttle';
import { localDriveAudio } from '../utils/carAudioBus';
import { carAudioBusGain, getCarAudioSettings, subscribeCarAudioSettings } from '../utils/carAudioSettings';
import { createCarMix, EngineVoice } from '../utils/engineAudio';
import {
  createEngineState,
  EngineInput,
  EngineSpec,
  EngineState,
  followEngine,
  prepareEngine,
  startEngine,
  stepEngine,
  stopEngine,
} from '../utils/engineModel';
import { carEngineSpec } from '../utils/noCat';
import { ExhaustPop, flushPops, popCursor, readPops } from '../utils/exhaustPops';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { sampleWheelSurfaces, Surface } from '../utils/surfaces';
import { cityBumpAt } from '../city/cityWorld';
import { carTrack, carWheelbase } from '../utils/suspensionPhysics';
import { TireInput, TireVoice } from '../utils/tireAudio';
import { isWorldFrozen } from '../photo/photoState';

/**
 * Car sounds: engine + tires for the locally driven car and for other players' cars.
 *
 * Lives inside the <Canvas> (needs the camera for the listener and useFrame for timing).
 * A small pool of voices (1 local + the 6 nearest remote cars), each voice = engine + tires
 * -> PannerNode at the car's position -> 'cars' bus. Voices are created on demand, reused,
 * and never created or destroyed per frame.
 */

const MAX_REMOTE_VOICES = 6;
/** Fewer revs than a starter gives: the engine stands */
const DEAD_RPM = 60;

interface CarAudioProps {
  drivingCarId: string | null;
  objects: SceneObject[];
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
}

class CarVoice {
  readonly engine: EngineVoice;
  readonly tire: TireVoice;
  readonly panner: PannerNode;
  readonly out: GainNode;
  readonly st: EngineState = createEngineState();
  readonly wheels: Surface[] = [Surface.Concrete, Surface.Concrete, Surface.Concrete, Surface.Concrete];
  readonly engineIn: EngineInput = {
    vFwd: 0,
    throttle: 0,
    brake: 0,
    driveSlip: 0,
    wheelspin: 0,
    clutchKick: 0,
    crankHeld: false,
    broken: false,
    drifting: false,
    slideAngle: 0,
    governor: 1,
    manual: false,
    shift: 0,
  };
  readonly tireIn: TireInput = { speed: 0, slip: 0, slipAngleDeg: 0, isDrifting: false, wheels: this.wheels };
  carId: string | null = null;
  kind: ObjectKind | null = null;
  spec: EngineSpec | null = null;
  tuning: SceneObject['tuning'];
  local = false;
  wanted = false;
  /** Engine switched off, waiting for it to spin down before the voice is freed */
  dying = false;
  connected = false;
  freedAt = 0;
  x = 0;
  y = 0.5;
  z = 0;
  // Remote throttle estimation
  lastSpeed = 0;
  accel = 0;
  // Collision edge detection
  impactCooldown = 0;
  /** Front and rear axle on a speed bump */
  readonly onBump = [false, false];
  /** Flat tyres heard so far, and how far the flapping one has turned (0..1) */
  flatTires = 0;
  flapTurn = 0;

  private readonly ctx: AudioContext;
  private readonly bus: GainNode;

  constructor(ctx: AudioContext, bus: GainNode) {
    this.ctx = ctx;
    this.bus = bus;
    const buffers = getCarAudioBuffers(ctx);
    this.engine = new EngineVoice(ctx, buffers);
    this.tire = new TireVoice(ctx, buffers);
    this.panner = ctx.createPanner();
    this.panner.panningModel = 'equalpower';
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 3;
    this.panner.rolloffFactor = 1.1;
    this.panner.maxDistance = 400;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.engine.out.connect(this.out);
    this.tire.out.connect(this.out);
    this.out.connect(this.panner);
  }

  bind(carId: string, kind: ObjectKind, spec: EngineSpec, tuning: SceneObject['tuning'], local: boolean): void {
    this.carId = carId;
    this.kind = kind;
    this.local = local;
    this.dying = false;
    this.spec = spec;
    this.tuning = tuning;
    const st = this.st;
    st.mode = 'off';
    st.rpm = 0;
    st.load = 0;
    st.gear = 0;
    st.flare = 0;
    st.pendingPops = 0;
    st.pendingCoughs = 0;
    prepareEngine(st, kind, spec, tuning);
    this.engine.setSpec(spec);
    this.lastSpeed = 0;
    this.accel = 0;
    this.flatTires = flatTiresOf(carId);
    if (!this.connected) {
      this.panner.connect(this.bus);
      this.connected = true;
    }
    this.out.gain.cancelScheduledValues(this.ctx.currentTime);
    this.out.gain.setTargetAtTime(1, this.ctx.currentTime, 0.05);
  }

  /** Stop sounding right away (pushed out of the nearest-N, or sound switched off). */
  free(): void {
    this.carId = null;
    this.kind = null;
    this.dying = false;
    this.local = false;
    stopEngine(this.st);
    this.st.rpm = 0;
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
    this.tire.mute();
    this.freedAt = this.ctx.currentTime;
  }

  /** Disconnect long-silent voices so the browser stops rendering them. */
  sleepIfIdle(): void {
    if (this.carId === null && this.connected && this.ctx.currentTime - this.freedAt > 0.6) {
      this.panner.disconnect();
      this.connected = false;
    }
  }

  setPosition(x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    this.x = x;
    this.y = y;
    this.z = z;
    const p = this.panner;
    if (p.positionX) {
      const t = this.ctx.currentTime;
      p.positionX.setTargetAtTime(x, t, 0.02);
      p.positionY.setTargetAtTime(y, t, 0.02);
      p.positionZ.setTargetAtTime(z, t, 0.02);
    } else {
      p.setPosition(x, y, z);
    }
  }
}

// Module scratch (no per-frame allocation)
const camPos = new THREE.Vector3();
const camFwd = new THREE.Vector3();
const camUp = new THREE.Vector3();
const nearIds: string[] = new Array(MAX_REMOTE_VOICES).fill('');
const nearDist: number[] = new Array(MAX_REMOTE_VOICES).fill(Infinity);
let surfaceOverride: Surface | null = null;

/** Voice already playing this car, else a free / new one bound to it (null when the pool is full). */
function acquireVoice(
  pool: CarVoice[],
  carId: string,
  local: boolean,
  ctx: AudioContext,
  bus: GainNode,
  cars: Map<string, SceneObject>
): CarVoice | null {
  for (const v of pool) {
    if (v.carId === carId) {
      v.wanted = true;
      if (local) v.local = true;
      // Workshop tuning may have changed since the voice was bound (cached object, so cheap)
      const tunedObj = cars.get(carId);
      const tunedSpec = tunedObj ? carEngineSpec(tunedObj) : v.spec;
      if (tunedSpec && tunedSpec !== v.spec) {
        v.spec = tunedSpec;
        v.engine.setSpec(tunedSpec);
      }
      if (tunedObj && tunedObj.tuning !== v.tuning) {
        v.tuning = tunedObj.tuning;
        prepareEngine(v.st, tunedObj.kind, carEngineSpec(tunedObj), tunedObj.tuning);
      }
      if (v.dying) {
        // Got back in before it finished spinning down: restart
        v.dying = false;
        if (!local) startEngine(v.st);
      }
      return v;
    }
  }
  const obj = cars.get(carId);
  if (!obj) return null;
  let voice: CarVoice | undefined;
  for (const v of pool) {
    if (v.carId === null) {
      voice = v;
      break;
    }
  }
  if (!voice) {
    if (pool.length >= MAX_REMOTE_VOICES + 2) return null;
    voice = new CarVoice(ctx, bus);
    pool.push(voice);
  }
  voice.bind(carId, obj.kind, carEngineSpec(obj), obj.tuning, local);
  voice.wanted = true;
  return voice;
}

/**
 * Bogdan's rig on autopilot: only its position is animated, so speed and throttle are worked out here.
 * The speed is eased, because the animation starts and stops at once and would skip all the gears.
 */
const rig = { x: 0, z: 0, speed: 0, fresh: true };
function driveRigEngine(v: CarVoice, ein: EngineInput, dt: number): void {
  const { bx, bz } = bogdanRuntime;
  const moved = Math.hypot(bx - rig.x, bz - rig.z) / Math.max(dt, 1e-3);
  rig.x = bx;
  rig.z = bz;
  const real = rig.fresh || moved > 40 ? 0 : moved;
  rig.fresh = false;
  const gap = real - rig.speed;
  rig.speed += Math.max(-9 * dt, Math.min(3 * dt, gap));
  ein.vFwd = rig.speed;
  ein.throttle = gap > 1 ? 0.9 : gap > -1 && real > 1 ? 0.35 : 0;
  ein.brake = 0;
  ein.driveSlip = 0;
  ein.drifting = false;
  v.setPosition(bx, 0.5, bz);
}

/** Metres between two slaps of a flat tyre: one turn of the wheel, but never a drum roll */
const FLAP_DISTANCE = 1.9;
const MAX_FLAPS_PER_SEC = 8;

/** A bang when a tyre goes, then the loose rubber slaps the road on every turn */
function soundFlatTires(v: CarVoice, speed: number, dt: number): void {
  const flat = flatTiresOf(v.carId as string);
  if (flat & ~v.flatTires) {
    v.tire.impact(1, 'tire');
    v.tire.impact(1, 'concrete');
  }
  v.flatTires = flat;
  if (!flat || speed < 0.8) return;
  v.flapTurn += Math.min(speed / FLAP_DISTANCE, MAX_FLAPS_PER_SEC) * dt;
  if (v.flapTurn < 1) return;
  v.flapTurn %= 1;
  v.tire.impact(Math.min(0.45, 0.12 + speed / 50), 'tire');
}

// Nearest-N insertion (module-level callback: no closure allocated per frame)
let nearExclude: string | null = null;
function considerRemote(rc: RemoteCarLiveState, carId: string): void {
  if (carId === nearExclude) return;
  const dx = rc.interpX - camPos.x;
  const dz = rc.interpZ - camPos.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= nearDist[MAX_REMOTE_VOICES - 1]) return;
  let i = MAX_REMOTE_VOICES - 1;
  while (i > 0 && nearDist[i - 1] > d2) {
    nearDist[i] = nearDist[i - 1];
    nearIds[i] = nearIds[i - 1];
    i--;
  }
  nearDist[i] = d2;
  nearIds[i] = carId;
}

/**
 * Move the shared context's listener (ears) to the camera. Voice chat sets it the same way while
 * active; both write the same camera pose, so the double write is harmless.
 */
function setListenerPose(
  ctx: AudioContext,
  px: number, py: number, pz: number,
  fx: number, fy: number, fz: number,
  ux: number, uy: number, uz: number
): void {
  const l = ctx.listener;
  if (l.positionX) {
    const t = ctx.currentTime;
    const k = 0.02;
    l.positionX.setTargetAtTime(px, t, k);
    l.positionY.setTargetAtTime(py, t, k);
    l.positionZ.setTargetAtTime(pz, t, k);
    l.forwardX.setTargetAtTime(fx, t, k);
    l.forwardY.setTargetAtTime(fy, t, k);
    l.forwardZ.setTargetAtTime(fz, t, k);
    l.upX.setTargetAtTime(ux, t, k);
    l.upY.setTargetAtTime(uy, t, k);
    l.upZ.setTargetAtTime(uz, t, k);
  } else {
    l.setPosition(px, py, pz);
    l.setOrientation(fx, fy, fz, ux, uy, uz);
  }
}

/**
 * Local engine -> its voice. A copy, because the voice keeps winding down on its own after the driver
 * gets out. Queued one-shots move over instead of being copied, so each plays once.
 */
function copyEngine(from: EngineState, to: EngineState): void {
  to.mode = from.mode;
  to.rpm = from.rpm;
  to.gear = from.gear;
  to.load = from.load;
  to.overrun = from.overrun;
  to.boost = from.boost;
  to.shiftTimer = from.shiftTimer;
  to.denied = from.denied;
  to.onLimiter = from.onLimiter;
  to.ignitionCut = from.ignitionCut;
  to.pendingCoughs += from.pendingCoughs;
  to.pendingBlowOff = Math.max(to.pendingBlowOff, from.pendingBlowOff);
  from.pendingCoughs = 0;
  from.pendingBlowOff = 0;
}

// Module-level callback: no closure allocated per frame
let popPool: CarVoice[] = [];
function playPop(pop: ExhaustPop, now: number): void {
  for (const v of popPool) {
    if (v.carId === pop.carId) v.engine.pop(Math.max(0, pop.at - now) / 1000, pop.strength, pop.rate);
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export const CarAudio: React.FC<CarAudioProps> = ({ drivingCarId, objects, remoteCarStatesRef }) => {
  const poolRef = useRef<CarVoice[]>([]);
  /** Volume control */
  const busRef = useRef<GainNode | null>(null);
  /** Where the voices plug in: soft limiter in front of the bus */
  const mixRef = useRef<GainNode | null>(null);
  const popsRead = useRef(popCursor());
  const drivingRef = useRef(drivingCarId);
  drivingRef.current = drivingCarId;
  const kindById = useMemo(() => {
    const m = new Map<string, SceneObject>();
    for (const o of objects) if (CATALOG[o.kind]?.category === 'car') m.set(o.id, o);
    return m;
  }, [objects]);
  const kindByIdRef = useRef(kindById);
  kindByIdRef.current = kindById;

  // Settings -> bus gain; pause sound while the tab is hidden (useFrame stops, voices would drone)
  useEffect(() => {
    resumeOnGesture();
    const apply = () => {
      const bus = busRef.current;
      const ctx = bus?.context;
      if (!bus || !ctx) return;
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      bus.gain.setTargetAtTime(hidden ? 0 : carAudioBusGain(getCarAudioSettings()), ctx.currentTime, 0.05);
    };
    const unsub = subscribeCarAudioSettings(apply);
    document.addEventListener('visibilitychange', apply);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', apply);
      for (const v of poolRef.current) v.free();
    };
  }, []);

  // DEV: inspect node values from the console / test scripts (headless can't listen)
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __carAudio?: unknown };
    w.__carAudio = {
      snapshot: () => {
        const ctx = busRef.current?.context as AudioContext | undefined;
        return {
          ctxState: ctx?.state ?? 'none',
          busGain: busRef.current?.gain.value ?? 0,
          settings: getCarAudioSettings(),
          voices: poolRef.current.map((v) => ({
            carId: v.carId,
            kind: v.kind,
            local: v.local,
            dying: v.dying,
            connected: v.connected,
            engine: v.spec?.name ?? null,
            denied: v.st.denied > 0,
            mode: v.st.mode,
            rpm: Math.round(v.st.rpm),
            gear: v.st.gear,
            load: +v.st.load.toFixed(2),
            overrun: v.st.overrun,
            pos: [+v.x.toFixed(2), +v.z.toFixed(2)],
            out: +v.out.gain.value.toFixed(3),
            eng: { ...v.engine.debug },
            tire: { ...v.tire.debug, wheels: [...v.wheels] },
          })),
        };
      },
      /** Live drive frame (DriftCarState reference): tests can move the car */
      drive: localDriveAudio,
      /** Remote cars map (multiplayer): tests can inject a fake driver */
      remotes: remoteCarStatesRef,
      /** Force every wheel onto one surface (0 hall, 1 concrete, 2 asphalt, 3 paving, 4 gravel, 5 grass), null = real map */
      setSurface: (s: Surface | null) => {
        surfaceOverride = s;
      },
    };
    return () => {
      delete w.__carAudio;
    };
  }, []);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.05);
    const settings = getCarAudioSettings();
    const pool = poolRef.current;
    const localId = drivingRef.current;
    const remoteMap = remoteCarStatesRef?.current;
    const anyRemote = Boolean(remoteMap && remoteMap.size > 0);
    const rigPhase = bogdanRuntime.phase;
    const rigId = rigPhase !== 'idle' && rigPhase !== 'prompt' && bogdanRuntime.bogdanId !== localId ? bogdanRuntime.bogdanId : null;
    if (!rigId) {
      rig.fresh = true;
      rig.speed = 0;
    }

    const now = performance.now();
    if (!settings.enabled) {
      popsRead.current = popCursor();
      for (const v of pool) {
        if (v.carId) v.free();
        v.sleepIfIdle();
      }
      return;
    }
    // Nothing to play and nothing fading out: don't even create the AudioContext
    let anyBound = false;
    for (const v of pool) if (v.carId) anyBound = true;
    if (!localId && !anyRemote && !rigId && !anyBound) {
      for (const v of pool) v.sleepIfIdle();
      return;
    }

    let bus = busRef.current;
    if (!bus) {
      const ctx = getAudioContext();
      bus = createAudioBus(carAudioBusGain(settings));
      if (!ctx || !bus) return;
      busRef.current = bus;
      mixRef.current = createCarMix(ctx, bus);
    }
    const ctx = bus.context as AudioContext;
    const mix = mixRef.current as GainNode;
    // A frozen world is silent: the car would otherwise hold its last skid for as long as the picture takes
    mix.gain.setTargetAtTime(isWorldFrozen() ? 0 : 0.25, ctx.currentTime, 0.05);

    // --- listener follows the camera ---
    camera.getWorldPosition(camPos);
    camera.getWorldDirection(camFwd);
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    setListenerPose(ctx, camPos.x, camPos.y, camPos.z, camFwd.x, camFwd.y, camFwd.z, camUp.x, camUp.y, camUp.z);

    for (const v of pool) v.wanted = false;

    // --- local car ---
    const lf = localDriveAudio;
    let localVoice: CarVoice | null = null;
    if (localId && lf.carId === localId && lf.ds) {
      localVoice = acquireVoice(pool, localId, true, ctx, mix, kindByIdRef.current);
    }

    // --- nearest remote cars ---
    for (let i = 0; i < MAX_REMOTE_VOICES; i++) {
      nearIds[i] = '';
      nearDist[i] = Infinity;
    }
    if (remoteMap) {
      nearExclude = localId;
      remoteMap.forEach(considerRemote);
      for (let i = 0; i < MAX_REMOTE_VOICES; i++) {
        if (!nearIds[i]) break;
        const v = acquireVoice(pool, nearIds[i], false, ctx, mix, kindByIdRef.current);
        if (!v || v.dying) continue;
        // Out of fuel: its driver sends no revs at all, less than a starter gives
        const sent = remoteMap.get(nearIds[i])?.engine;
        if (sent && sent[1] < DEAD_RPM) stopEngine(v.st);
        else if (v.st.mode === 'off') startEngine(v.st);
      }
    }

    // --- Bogdan's autopilot rig ---
    if (rigId) {
      const v = acquireVoice(pool, rigId, false, ctx, mix, kindByIdRef.current);
      if (v && v.st.mode === 'off' && !v.dying) startEngine(v.st);
    }

    // --- voices no longer wanted: driver got out -> shut down; out of range -> cut ---
    for (const v of pool) {
      if (v.carId === null) {
        v.sleepIfIdle();
        continue;
      }
      if (!v.wanted) {
        const stillRemote = !v.local && remoteMap?.has(v.carId);
        if (stillRemote || v.carId === localId) {
          v.free(); // just pushed out of the nearest-N
          continue;
        }
        if (!v.dying) {
          v.dying = true;
          stopEngine(v.st);
        }
      }

      const spec = v.spec as EngineSpec;
      const ein = v.engineIn;
      const tin = v.tireIn;
      if (v.dying) {
        ein.vFwd = 0;
        ein.throttle = 0;
        ein.brake = 0;
        ein.driveSlip = 0;
        ein.crankHeld = false;
        tin.speed = 0;
        tin.slip = 0;
        tin.isDrifting = false;
        tin.scrape = 0;
        tin.wind = 0;
        stepEngine(v.st, spec, ein, dt);
        flushPops(v.carId, v.st, spec, now);
        v.engine.update(v.st);
        v.tire.update(tin, dt);
        if (!Number.isFinite(v.st.rpm) || v.st.rpm < 5) v.free();
        continue;
      }

      let stepped = false;
      if (v.local && v === localVoice && lf.ds) {
        const ds = lf.ds;
        if (!Number.isFinite(ds.vx) || !Number.isFinite(ds.vz) || !Number.isFinite(ds.vFwd)) continue;
        if (!lf.engine) continue;
        copyEngine(lf.engine, v.st);
        const speed = Math.hypot(ds.vx, ds.vz);
        tin.speed = speed;
        tin.slip = Math.max(ds.rearWheelSlip, ds.frontWheelSlip);
        tin.slipAngleDeg = ds.slipAngleDeg;
        tin.isDrifting = ds.isDrifting;
        tin.scrape = ds.bumpScrape;
        tin.wind = speed;
        tin.draft = ds.draft;
        for (let i = 0; i < 4; i++) v.wheels[i] = ds.wheelSurfaces[i];
        v.setPosition(ds.x, ds.roadY + ds.airHeight + 0.5, ds.z);
        // Impact speed along the hit normal (same value the damage model uses); glancing scrapes stay quiet
        if (ds.impactSpeed > 1.2 && v.impactCooldown <= 0) {
          v.tire.impact(ds.impactSpeed / 7, ds.impactKind);
          v.impactCooldown = 0.35;
        }
        // Heavy landing thud & chassis crunch: a speed bump taken fast, or a landing
        if (ds.bumpLandingImpact > 0) {
          const hit = ds.bumpLandingImpact;
          ds.bumpLandingImpact = 0;
          v.tire.impact(hit, 'metal');
          v.tire.impact(hit * 0.85, 'concrete');
        }
        // Each axle knocks as it meets a speed bump; at walking pace it only rolls over
        const [half, side] = [carWheelbase(CATALOG[v.kind as ObjectKind].length) / 2, carTrack(CATALOG[v.kind as ObjectKind].width) / 2];
        const [sin, cos] = [Math.sin(ds.rotY), Math.cos(ds.rotY)];
        for (let axle = 0; axle < 2; axle++) {
          const at = axle ? -half : half;
          const [ax, az] = [ds.x + sin * at, ds.z + cos * at];
          const on = Math.max(cityBumpAt(ax + cos * side, az - sin * side), cityBumpAt(ax - cos * side, az + sin * side)) > 0.012;
          if (on && !v.onBump[axle] && speed > 2.5) v.tire.impact(Math.min(0.7, speed / 28), 'tire');
          v.onBump[axle] = on;
        }
        v.lastSpeed = speed;
        stepped = true; // the driving loop already did
      } else if (v.carId === rigId) {
        driveRigEngine(v, ein, dt);
        tin.speed = rig.speed;
        tin.slip = 0;
        tin.slipAngleDeg = 0;
        tin.isDrifting = false;
        tin.scrape = 0;
        tin.wind = 0;
      } else if (remoteMap) {
        const rc = remoteMap.get(v.carId);
        if (!rc) continue;
        // A malformed packet (NaN / Infinity) would make AudioParam calls throw and stop the loop
        if (
          !Number.isFinite(rc.interpX) || !Number.isFinite(rc.interpZ) || !Number.isFinite(rc.interpRotY) ||
          !Number.isFinite(rc.vx) || !Number.isFinite(rc.vz) || !Number.isFinite(rc.speed) ||
          !Number.isFinite(rc.rearWheelSlip) || !Number.isFinite(rc.frontWheelSlip)
        ) continue;
        const cat = CATALOG[v.kind as ObjectKind];
        const signed = rc.vx * Math.sin(rc.interpRotY) + rc.vz * Math.cos(rc.interpRotY);
        const speed = rc.speed;
        // No throttle on the wire: infer it from acceleration and wheelspin
        const rawAccel = (speed - v.lastSpeed) / Math.max(dt, 1e-3);
        v.lastSpeed = speed;
        v.accel += (rawAccel - v.accel) * (1 - Math.exp(-5 * dt));
        let thr = clamp01(v.accel / 2.2);
        if (speed > 2.5 && v.accel > -0.6) thr = Math.max(thr, 0.35); // holding speed
        if (rc.rearWheelSlip > 0.35 || rc.isDrifting) thr = Math.max(thr, 0.85); // drifting = on the gas
        if (v.accel < -3) thr = 0; // braking
        ein.vFwd = signed;
        ein.throttle = thr;
        ein.brake = 0;
        ein.driveSlip = Math.max(rc.rearWheelSlip, rc.frontWheelSlip);
        ein.clutchKick = 0;
        ein.broken = false;
        ein.crankHeld = false;
        ein.drifting = rc.isDrifting;
        // Newer builds send the real gear and revs; the guess above covers older ones and the engine start
        if (rc.engine && v.st.mode === 'run') {
          followEngine(v.st, spec, rc.engine[0], rc.engine[1], rc.engine[2], rc.engine[3] === 1, dt);
          // The driver's own bangs come with the packets
          if (rc.engine[4] !== undefined) v.st.pendingPops = 0;
          stepped = true;
        }
        tin.speed = speed;
        tin.slip = Math.max(rc.rearWheelSlip, rc.frontWheelSlip);
        tin.scrape = 0;
        tin.wind = 0;
        tin.slipAngleDeg = speed > 1 ? Math.abs(Math.atan2(
          rc.vx * Math.cos(rc.interpRotY) - rc.vz * Math.sin(rc.interpRotY),
          Math.max(Math.abs(signed), 0.35)
        )) * (180 / Math.PI) : 0;
        tin.isDrifting = rc.isDrifting;
        if (cat) sampleWheelSurfaces(rc.interpX, rc.interpZ, rc.interpRotY, cat.width, cat.length, v.wheels);
        v.setPosition(rc.interpX, 0.5, rc.interpZ);
      }

      if (surfaceOverride !== null) for (let i = 0; i < 4; i++) v.wheels[i] = surfaceOverride;
      if (v.impactCooldown > 0) v.impactCooldown -= dt;
      if (!stepped) stepEngine(v.st, spec, ein, dt);
      flushPops(v.carId, v.st, spec, now);
      v.engine.update(v.st);
      v.tire.update(tin, dt);
      soundFlatTires(v, tin.speed, dt);
    }

    popPool = pool;
    popsRead.current = readPops(popsRead.current, now, playPop);
  });

  return null;
};
