import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { merged, painted } from '../traffic/trafficModels';
import { ENV } from '../utils/envState';
import { HALL_ELEVATION } from '../utils/geometry';
import { heli, LIGHT_RADIUS } from './heli';
import { setRotor } from './rotor';

/**
 * The police helicopter (heli.ts) with its searchlight. The light is drawn, not cast: a real one would have every
 * shader in the city rebuilt the moment it comes on.
 */
const BLUE = '#16357e';
const SILVER = '#d5dbe3';
const GLASS = '#101a26';

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const ball = (w: number, h: number, d: number, x: number, y: number, z: number, color: string): THREE.BufferGeometry =>
  painted(new THREE.SphereGeometry(0.5, 16, 12).scale(w, h, d).translate(x, y, z), color);

/** Nose at +Z, the mast over the origin */
const bodyGeometry = (): THREE.BufferGeometry => merged([
  ball(1.9, 2, 5, 0, 0, 0.5, BLUE),
  ball(1.75, 1.5, 2.6, 0, 0.18, 1.85, GLASS),
  box(1.94, 0.22, 2.6, 0, -0.15, -0.1, SILVER),
  box(1, 0.6, 2.2, 0, 1.05, -0.3, BLUE),
  painted(new THREE.CylinderGeometry(0.16, 0.4, 5.4, 10).rotateX(-Math.PI / 2).translate(0, 0.45, -4.4), BLUE),
  box(0.12, 1.7, 0.9, 0, 1, -7, SILVER),
  box(2.2, 0.08, 0.5, 0, 0.5, -6.2, SILVER),
  painted(new THREE.CylinderGeometry(0.09, 0.09, 0.7, 8).translate(0, 1.6, 0), GLASS),
  ...[-0.95, 0.95].flatMap((x) => [
    box(0.09, 0.09, 4, x, -1.5, 0.3, GLASS),
    box(0.07, 0.7, 0.07, x * 0.85, -1.15, 1.3, GLASS),
    box(0.07, 0.7, 0.07, x * 0.85, -1.15, -0.8, GLASS),
  ]),
  box(0.4, 0.35, 0.4, 0, -1.1, 1.5, GLASS),
]);

/** From its lamp to the ground: 1 long along +Z, 1 wide at the end */
const coneGeometry = (): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(1, 0.03, 1, 40, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);

/** Lit air: fades out towards the ground, at the rim of the beam, and right in front of the camera, which is often in it */
const beamMaterial = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  uniforms: { strength: { value: 0 }, color: { value: new THREE.Color('#dfeaff') } },
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  vertexShader: `
    varying float vAlong; varying vec3 vNormalV; varying vec3 vView;
    void main() {
      vAlong = position.z;
      vNormalV = normalMatrix * normal;
      vec4 at = modelViewMatrix * vec4(position, 1.0);
      vView = -at.xyz;
      gl_Position = projectionMatrix * at;
    }`,
  fragmentShader: `
    uniform float strength; uniform vec3 color;
    varying float vAlong; varying vec3 vNormalV; varying vec3 vView;
    void main() {
      float far = length(vView);
      float rim = abs(dot(normalize(vNormalV), vView / far));
      float a = strength * rim * rim * (0.2 + 0.8 * (1.0 - vAlong)) * smoothstep(4.0, 30.0, far);
      gl_FragColor = vec4(color * a, 1.0);
    }`,
});

/** Bright in the middle with a clear edge, as a searchlight is */
function spotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  ([[0, 1], [0.55, 0.75], [0.8, 0.5], [0.92, 0.12], [1, 0]] as const).forEach(([at, v]) => fade.addColorStop(at, `rgb(${[v, v, v].map((n) => Math.round(n * 255)).join(',')})`));
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const lamp = new THREE.Vector3();
const spot = new THREE.Vector3();

export function Helicopter() {
  const { root, body, rotor, tail, red, cones, pool, dispose } = useMemo(() => {
    const paint = new THREE.MeshLambertMaterial({ vertexColors: true });
    const blade = new THREE.MeshBasicMaterial({ color: '#15181d', transparent: true, opacity: 0.8 });
    const blur = new THREE.MeshBasicMaterial({ color: '#20242b', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    const beacon = new THREE.MeshBasicMaterial({ color: '#2f6bff', toneMapped: false });
    const light = { color: '#dfeaff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false } as const;
    const map = spotTexture();
    const beam = beamMaterial();
    const ground = new THREE.MeshBasicMaterial({ ...light, map, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const shapes = {
      body: bodyGeometry(), blades: new THREE.BoxGeometry(10.4, 0.05, 0.3), disc: new THREE.CircleGeometry(5.3, 32).rotateX(-Math.PI / 2),
      small: new THREE.BoxGeometry(0.05, 1.7, 0.16), dot: new THREE.BoxGeometry(0.22, 0.18, 0.22), cone: coneGeometry(),
      pool: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    };
    const group = new THREE.Group();
    const machine = new THREE.Group();
    machine.rotation.order = 'YXZ';
    const main = new THREE.Group();
    main.position.y = 1.95;
    const second = new THREE.Mesh(shapes.blades, blade);
    second.rotation.y = Math.PI / 2;
    main.add(new THREE.Mesh(shapes.blades, blade), second, new THREE.Mesh(shapes.disc, blur));
    const back = new THREE.Mesh(shapes.small, blade);
    back.position.set(0.2, 1, -7);
    const dot = new THREE.Mesh(shapes.dot, beacon);
    dot.position.set(0, -1.05, -0.4);
    machine.add(new THREE.Mesh(shapes.body, paint), main, back, dot);
    // One in the other: the middle of the beam is brighter
    const beams = [1, 0.6].map(() => new THREE.Mesh(shapes.cone, beam));
    const lit = new THREE.Mesh(shapes.pool, ground);
    for (const m of [...beams, lit]) { m.frustumCulled = false; m.renderOrder = 3; }
    group.add(machine, ...beams, lit);
    group.visible = false;
    return {
      root: group, body: machine, rotor: main, tail: back, red: dot, cones: beams, pool: lit,
      dispose: () => [paint, blade, blur, beacon, beam, ground, map, ...Object.values(shapes)].forEach((d) => d.dispose()),
    };
  }, []);
  useEffect(() => () => { setRotor(Infinity); dispose(); }, [dispose]);

  useFrame(({ camera }, delta) => {
    root.visible = heli.on;
    if (!heli.on) { setRotor(Infinity); return; }
    const y = heli.y - HALL_ELEVATION;
    setRotor(Math.hypot(heli.x - camera.position.x, y - camera.position.y, heli.z - camera.position.z));
    body.position.set(heli.x, y, heli.z);
    body.rotation.set(heli.pitch, heli.yaw, heli.roll);
    rotor.rotation.y += delta * 31;
    tail.rotation.x += delta * 47;
    red.visible = performance.now() % 700 < 120;

    const night = ENV.palette.lamps;
    const shines = !heli.leaving;
    pool.visible = shines;
    cones.forEach((c) => { c.visible = shines; });
    if (!shines) return;
    body.updateMatrixWorld();
    lamp.set(0, -1.25, 1.5).applyMatrix4(body.matrix);
    spot.set(heli.lx, heli.ly - HALL_ELEVATION, heli.lz);
    const long = lamp.distanceTo(spot);
    cones.forEach((c, i) => {
      const r = LIGHT_RADIUS * (i ? 0.55 : 0.92);
      c.position.copy(lamp);
      c.lookAt(spot);
      c.scale.set(r, r, long);
    });
    (cones[0].material as THREE.ShaderMaterial).uniforms.strength.value = 0.12 + 0.28 * night;
    pool.position.set(spot.x, spot.y + 0.12, spot.z);
    pool.scale.set(LIGHT_RADIUS, 1, LIGHT_RADIUS);
    (pool.material as THREE.MeshBasicMaterial).opacity = 0.15 + 0.17 * night;
  });

  return <primitive object={root} name="police-helicopter" />;
}
