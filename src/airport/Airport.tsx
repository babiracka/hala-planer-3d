import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { showCityNotice } from '../city/cityNotice';
import { cityState } from '../city/CityTiles';
import { Kit } from '../city/landmarks/kit';
import { landmarkGeometry, landmarkMaterial } from '../city/landmarks/Landmarks';
import { playerLevel } from '../city/level';
import { makeGradientTexture } from '../components/NightLights';
import { isWorldFrozen } from '../photo/photoState';
import { softLight } from '../utils/nightLight';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { aircraft, gear, LIVERIES } from './aircraft';
import { playJets, silenceJets } from './airportSound';
import { Flights, type Plane } from './flights';
import { gates } from './obstacles';
import { CENTRE, fencePieces, FENCE_HEIGHT, FIELD_Y, isAirside, REACH, RUNWAY, TAXI, toWorld, WINDSOCK } from './plan';

/** The moving half of the airport: aircraft, gates, the fence and the lights. What stands still is a landmark (terminal.ts, airfield.ts) */
const GROUND = -HALL_ELEVATION - 0.01 + FIELD_Y;
/** Starts and stops this far outside the airfield (m) */
const WAKE = 1900;
/** Beyond this an aircraft is drawn closer and smaller: the camera sees 800 m */
const EDGE = 690;
const GONE = 4600;
/** The airfield reopens this long after the last intruder has left (s) */
const REOPEN = 10;
const FENCE_SEEN = 430;

const _v = new THREE.Vector3();

/** One panel of the fence, 3 m wide: chain link, rails and three strands of barbed wire */
function fenceTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const y = (m: number): number => 512 - (m / (FENCE_HEIGHT + 0.5)) * 512;
  g.strokeStyle = 'rgba(176,184,188,0.95)';
  g.lineWidth = 1.6;
  g.save();
  g.beginPath(); g.rect(0, y(FENCE_HEIGHT), 512, 512); g.clip();
  for (let i = -512; i < 1024; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 512, 512); g.moveTo(i + 512, 0); g.lineTo(i, 512); g.stroke(); }
  g.restore();
  g.fillStyle = '#9aa3a8';
  for (const [m, w] of [[FENCE_HEIGHT, 9], [0.08, 9], [1.3, 4]]) g.fillRect(0, y(m) - w / 2, 512, w);
  for (const m of [0.16, 0.3, 0.44]) { g.fillRect(0, y(FENCE_HEIGHT + m), 512, 2.5); for (let i = 8; i < 512; i += 32) g.fillRect(i, y(FENCE_HEIGHT + m) - 5, 3, 12); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

interface Chunk { mesh: THREE.Mesh; posts: THREE.Mesh; x: number; z: number }

class Craft {
  readonly group = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly shared = landmarkMaterial(-1e6);
  private readonly lamps: Array<{ sprite: THREE.Sprite; kind: 'land' | 'beacon' | 'strobe' }> = [];
  private readonly wheels: THREE.Mesh;
  private readonly shade = new THREE.Group();

  constructor(body: THREE.BufferGeometry, wheels: THREE.BufferGeometry, glow: THREE.Texture, private readonly shadow: THREE.MeshBasicMaterial) {
    this.wheels = new THREE.Mesh(wheels, this.shared.mat);
    this.tilt.add(new THREE.Mesh(body, this.shared.mat), this.wheels);
    for (const [kind, color, x, y, z] of [['land', '#fff4d8', 1.6, 2.2, 4], ['land', '#fff4d8', -1.6, 2.2, 4], ['beacon', '#ff2818', 0, 5.8, 0], ['strobe', '#ffffff', 17.3, 4.4, -5], ['strobe', '#ffffff', -17.3, 4.4, -5]] as const) {
      const sprite = new THREE.Sprite(softLight(new THREE.SpriteMaterial({ map: glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false })));
      sprite.position.set(x, y, z);
      sprite.renderOrder = 4;
      this.lamps.push({ sprite, kind });
      this.tilt.add(sprite);
    }
    // A soft shadow under the fuselage and one under the wings
    for (const [w, l, z] of [[9, 46, 0], [42, 12, -0.5]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), shadow); m.position.set(0, 0.05, z); m.renderOrder = 1; this.shade.add(m); }
    this.group.add(this.tilt, this.shade);
  }

  update(p: Plane, camera: THREE.Camera, t: number, night: number, clear: number): void {
    const { x, y, z } = camera.position;
    const d = Math.hypot(p.x - x, p.z - z);
    const visible = p.phase !== 'far' && d < GONE;
    this.group.visible = visible;
    if (!visible) return;
    const s = Math.min(1, EDGE / d);
    this.group.position.set(x + (p.x - x) * s, y + (GROUND + p.h - y) * s, z + (p.z - z) * s);
    this.group.scale.setScalar(s);
    this.group.rotation.y = Math.atan2(p.sin, p.cos);
    this.tilt.rotation.x = -p.pitch;
    this.wheels.visible = p.h < 130;
    this.shade.visible = p.h < 25 && d < 500;
    this.shadow.opacity = 0.5 * (1 - 0.75 * night);
    const { uNight, uHaze } = this.shared.uniforms;
    uNight.value = night;
    // High up it stands out against the sky; low down the haze takes it like everything else
    const high = THREE.MathUtils.smoothstep(p.h, 3, 60);
    uHaze.value = 1 - high * (0.25 + 0.6 * clear) * (1 - THREE.MathUtils.smoothstep(d, 900, GONE - 400));
    const moving = p.phase !== 'stand';
    const landing = p.h > 0.5 || p.phase === 'takeoff' || p.phase === 'line' || p.phase === 'roll';
    const dx = (x - p.x) / d, dz = (z - p.z) / d;
    const facing = Math.max(0, dx * p.sin + dz * p.cos);
    const seen = Math.min(1, 1.6 - 1.3 * THREE.MathUtils.smoothstep(d, 1500, GONE));
    for (const { sprite, kind } of this.lamps) {
      const phase = (t + p.stand * 0.37) % 1.3;
      const on = kind === 'land' ? (landing ? facing ** 3 : 0) : kind === 'beacon' ? (moving && phase < 0.16 ? 1 : 0) : landing && (phase > 0.6 && phase < 0.66 || phase > 0.75 && phase < 0.81) ? 1 : 0;
      sprite.visible = on > 0.02;
      sprite.material.opacity = on * seen * (0.55 + 0.45 * night);
      sprite.scale.setScalar(kind === 'land' ? 2.5 + d * 0.016 : 1.2 + d * 0.008);
    }
  }

  dispose(): void { this.shared.mat.dispose(); for (const l of this.lamps) l.sprite.material.dispose(); for (const m of this.shade.children) (m as THREE.Mesh).geometry.dispose(); }
}

class Airport {
  readonly root = new THREE.Group();
  readonly flights = new Flights();
  private readonly crafts: Craft[] = [];
  private readonly chunks: Chunk[] = [];
  private readonly doors: THREE.Group[] = [];
  private readonly trash: Array<{ dispose(): void }> = [];
  private readonly lights: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly sock: THREE.Group;
  private t = 0;
  /** Seconds since somebody was on the airfield */
  private empty = Infinity;

  constructor() {
    this.root.name = 'airport-live';
    const bodies = LIVERIES.map((_, i) => { const k = new Kit(0, 0); aircraft(k, i); return landmarkGeometry(k.arrays()); });
    const wheels = ((): THREE.BufferGeometry => { const k = new Kit(0, 0); gear(k); return landmarkGeometry(k.arrays()); })();
    const glow = makeGradientTexture('pool');
    const shadow = new THREE.MeshBasicMaterial({ map: glow, color: '#000000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    this.trash.push(...bodies, wheels, glow, shadow);
    for (const p of this.flights.planes) { const c = new Craft(bodies[p.livery], wheels, glow, shadow); this.crafts.push(c); this.root.add(c.group); }

    const map = fenceTexture();
    const mesh = new THREE.MeshLambertMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const steel = new THREE.MeshLambertMaterial({ color: '#8d979c' });
    this.trash.push(map, mesh, steel);
    this.fence(mesh, steel);
    this.gates(mesh, steel);
    this.lights = this.lamps(glow);
    this.sock = this.windsock();
  }

  /** Cut into stretches of some 180 m, each around its own middle */
  private fence(mesh: THREE.Material, steel: THREE.Material): void {
    const pieces = fencePieces(3);
    const post = new THREE.BoxGeometry(0.09, FENCE_HEIGHT + 0.5, 0.09).toNonIndexed();
    const [pp, pn] = [post.getAttribute('position'), post.getAttribute('normal')];
    for (let i = 0; i < pieces.length; i += 60) {
      const part = pieces.slice(i, i + 60).map(([a, b]) => [toWorld(...a), toWorld(...b)]);
      const [cx, cz] = part[part.length >> 1][0];
      const [pos, nor, uv, pos2, nor2]: number[][] = [[], [], [], [], []];
      for (const [[ax, az], [bx, bz]] of part) {
        const l = Math.hypot(bx - ax, bz - az);
        const u = l / 3;
        const [x0, z0, x1, z1, h] = [ax - cx, az - cz, bx - cx, bz - cz, FENCE_HEIGHT + 0.5];
        pos.push(x0, 0, z0, x1, 0, z1, x1, h, z1, x0, 0, z0, x1, h, z1, x0, h, z0);
        uv.push(0, 0, u, 0, u, 1, 0, 0, u, 1, 0, 1);
        for (let n = 0; n < 6; n++) nor.push((bz - az) / l, 0, (ax - bx) / l);
        for (let n = 0; n < pp.count; n++) { pos2.push(x0 + pp.getX(n), h / 2 + pp.getY(n), z0 + pp.getZ(n)); nor2.push(pn.getX(n), pn.getY(n), pn.getZ(n)); }
      }
      const make = (p: number[], n: number[], m: THREE.Material, t?: number[]): THREE.Mesh => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
        if (t) g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2));
        this.trash.push(g);
        const o = new THREE.Mesh(g, m);
        o.position.set(cx, GROUND, cz);
        this.root.add(o);
        return o;
      };
      this.chunks.push({ mesh: make(pos, nor, mesh, uv), posts: make(pos2, nor2, steel), x: cx, z: cz });
    }
    post.dispose();
  }

  private gates(mesh: THREE.Material, steel: THREE.Material): void {
    const bar = new THREE.BoxGeometry(1, 1, 1);
    const red = new THREE.MeshLambertMaterial({ color: '#c8281e' });
    const white = new THREE.MeshLambertMaterial({ color: '#e8e8e4' });
    this.trash.push(bar, red, white);
    for (const g of gates) {
      const l = Math.hypot(g.bx - g.ax, g.bz - g.az);
      const [frame, leaf] = [new THREE.Group(), new THREE.Group()];
      frame.position.set(g.ax, GROUND, g.az);
      frame.rotation.y = Math.atan2(-(g.bz - g.az), g.bx - g.ax);
      const plane = new THREE.PlaneGeometry(l, FENCE_HEIGHT + 0.5);
      const uv = plane.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * l) / 3);
      this.trash.push(plane);
      const net = new THREE.Mesh(plane, mesh);
      net.position.set(l / 2, (FENCE_HEIGHT + 0.5) / 2, 0);
      leaf.add(net);
      const box = (to: THREE.Group, x: number, y: number, w: number, h: number, d: number, m: THREE.Material) => { const b = new THREE.Mesh(bar, m); b.position.set(x, y, 0); b.scale.set(w, h, d); to.add(b); };
      for (const y of [0.15, FENCE_HEIGHT]) box(leaf, l / 2, y, l, 0.12, 0.12, steel);
      for (let x = 0; x <= l + 0.01; x += l / 4) box(leaf, x, FENCE_HEIGHT / 2, 0.1, FENCE_HEIGHT, 0.1, steel);
      for (let i = 0; i < 8; i++) box(leaf, (l * (i + 0.5)) / 8, 1.1, l / 8, 0.25, 0.08, i % 2 ? white : red);
      for (const x of [-0.25, l + 0.25]) box(frame, x, 1.6, 0.3, 3.2, 0.3, steel);
      frame.add(leaf);
      this.root.add(frame);
      this.doors.push(leaf);
    }
  }

  /** Runway and taxiways after dark: points, whose size does not depend on the distance */
  private lamps(map: THREE.Texture): THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> {
    const [pos, col]: number[][] = [[], []];
    const c = new THREE.Color();
    const add = (s: number, q: number, h: number, color: string, power = 1) => { const [x, z] = toWorld(s, q); pos.push(x - CENTRE[0], h, z - CENTRE[1]); c.set(color).multiplyScalar(power); col.push(c.r, c.g, c.b); };
    for (let s = 75; s <= 2500; s += 60) for (const q of [-24.5, 24.5]) add(s, q, 0.55, s > 1900 ? '#ffc860' : '#fff2cf');
    for (let s = 90; s <= 2490; s += 30) add(s, 0, 0.1, s > 2200 ? '#ff6a50' : '#fff6e0', 0.6);
    for (let q = -22; q <= 22; q += 4) { add(71, q, 0.5, '#30ff70'); add(2504, q, 0.5, '#ff3020'); }
    for (let s = 110; s < 2490; s += 60) for (const q of [TAXI.main - 26, TAXI.main + 24]) add(s, q, 0.5, '#3058ff');
    for (let s = 650; s < 2480; s += 60) if (s > 1240) for (const q of [TAXI.lane - 20, TAXI.lane + 20]) add(s, q, 0.5, '#3058ff');
    for (let i = 1; i <= 13; i++) for (const s of [-i * 30, RUNWAY.to + i * 20]) for (let q = i === 10 ? -11 : -2; q <= (i === 10 ? 11 : 2); q++) add(s, q * 1.1, 1.1 + i * 0.05, '#fff6e0');
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = softLight(new THREE.PointsMaterial({ map, size: 9, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, toneMapped: false }));
    this.trash.push(g, m);
    const p = new THREE.Points(g, m);
    p.position.set(CENTRE[0], GROUND, CENTRE[1]);
    p.renderOrder = 3;
    this.root.add(p);
    return p;
  }

  private windsock(): THREE.Group {
    const g = new THREE.Group();
    const [x, z] = toWorld(...WINDSOCK);
    g.position.set(x, GROUND + 6.8, z);
    for (let i = 0; i < 5; i++) {
      const geo = new THREE.CylinderGeometry(0.5 - i * 0.07, 0.43 - i * 0.07, 0.75, 10, 1, true).rotateX(-Math.PI / 2);
      const mat = new THREE.MeshLambertMaterial({ color: i % 2 ? '#f2f2ee' : '#ef5a1a', side: THREE.DoubleSide });
      this.trash.push(geo, mat);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, -0.03 * i * i, 0.5 + i * 0.74);
      g.add(m);
    }
    this.root.add(g);
    return g;
  }

  private watch(dt: number, others: Map<string, RemoteCarLiveState> | undefined): void {
    const me = isAirside(playerLevel.x, playerLevel.z);
    let any = me;
    if (!any) others?.forEach((c) => { if (isAirside(c.interpX, c.interpZ)) any = true; });
    this.empty = any ? 0 : this.empty + dt;
    const closed = this.empty < REOPEN;
    if (closed !== this.flights.closed) {
      this.flights.closed = closed;
      if (closed) showCityNotice('Wtargnięcie na płytę lotniska! Starty i lądowania wstrzymane');
      else if (Math.hypot(playerLevel.x - CENTRE[0], playerLevel.z - CENTRE[1]) < REACH) showCityNotice('Płyta wolna. Lotnisko wznawia ruch');
    }
    gates.forEach((g, i) => {
      const near = (x: number, z: number): number => Math.hypot((g.ax + g.bx) / 2 - x, (g.az + g.bz) / 2 - z);
      // Opens for those inside, and does not close on who is passing
      let open = me ? near(playerLevel.x, playerLevel.z) < 24 : g.open > 0.05 && near(playerLevel.x, playerLevel.z) < 13;
      others?.forEach((c) => { const d = near(c.interpX, c.interpZ); if (d < 24 && (isAirside(c.interpX, c.interpZ) || (g.open > 0.05 && d < 13))) open = true; });
      g.open = THREE.MathUtils.clamp(g.open + (open ? dt / 1.4 : -dt / 2.5), 0, 1);
      this.doors[i].position.x = -g.open * Math.hypot(g.bx - g.ax, g.bz - g.az) * 0.96;
      this.doors[i].position.z = g.open > 0 ? 0.25 : 0;
    });
  }

  update(dt: number, camera: THREE.Camera, scene: THREE.Scene, others: Map<string, RemoteCarLiveState> | undefined): void {
    const step = isWorldFrozen() ? 0 : Math.min(dt, 1);
    this.t += step;
    if (step) { this.watch(step, others); this.flights.update(step); }
    const night = THREE.MathUtils.smoothstep(-ENV.sunAltDeg, -3, 5);
    const fog = scene.fog as THREE.Fog | null;
    const clear = fog?.isFog ? THREE.MathUtils.clamp((fog.far - 260) / 180, 0, 1) : 1;
    this.flights.planes.forEach((p, i) => this.crafts[i].update(p, camera, this.t, night, clear));
    const { x, z } = camera.position;
    for (const c of this.chunks) c.mesh.visible = c.posts.visible = Math.hypot(c.x - x, c.z - z) < FENCE_SEEN + 90;
    this.lights.visible = night > 0.05;
    this.lights.material.opacity = night;
    this.sock.rotation.set(0.12 + 0.08 * Math.sin(this.t * 1.7), 0.5 + 0.18 * Math.sin(this.t * 0.6) + 0.06 * Math.sin(this.t * 2.9), 0);
    camera.getWorldPosition(_v);
    playJets(step ? this.flights.planes : null, _v, GROUND);
  }

  dispose(): void {
    silenceJets();
    this.flights.leave();
    for (const g of gates) g.open = 0;
    for (const c of this.crafts) c.dispose();
    for (const t of this.trash) t.dispose();
  }
}

export const AirportLive: React.FC<{ remoteCarStatesRef?: React.RefObject<Map<string, RemoteCarLiveState> | null> }> = ({ remoteCarStatesRef }) => {
  const root = useRef<THREE.Group>(null);
  const live = useRef<Airport | null>(null);
  const stop = (): void => { if (!live.current) return; root.current?.remove(live.current.root); live.current.dispose(); live.current = null; };
  useEffect(() => stop, []);
  useFrame(({ camera, scene }, dt) => {
    const d = Math.hypot(camera.position.x - CENTRE[0], camera.position.z - CENTRE[1]);
    if (!cityState.awake || d > WAKE + REACH + (live.current ? 200 : 0)) { stop(); return; }
    if (!root.current) return;
    if (!live.current) { live.current = new Airport(); root.current.add(live.current.root); }
    live.current.update(dt, camera, scene, remoteCarStatesRef?.current ?? undefined);
    if (import.meta.env.DEV) (window as unknown as { __airport?: Airport }).__airport = live.current;
  });
  return <group ref={root} />;
};
