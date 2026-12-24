import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GhostCar } from '../ghost/GhostRunner';
import { ghostDriver } from '../ghost/ghostStore';
import { isWorldFrozen } from '../photo/photoState';
import type { SceneObject } from '../types';
import type { DriftFxFrameData } from '../utils/driftPhysics';
import { getGroundY } from '../utils/geometry';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { COURSE_STEP, coursePoint, getCourse, ZONE_DEPTH, type Course } from './courses';
import { getOwnRun, stepTandem } from './drive';
import { currentMatch, getTandem, useTandem } from './tandemStore';

/** Paint is seen from this far (m) */
const REACH = 600;
const LIFT = 0.035;
const LEAD = '#fbbf24';
const DONE = '#4ade80';
const [LEAD_BOX, CHASE_BOX] = ['#fbbf24', '#7fb2ff'];
const ignoreRaycast = () => null;

/** A flat strip over the asphalt between two distances along the course and two across it, relative to its first slot */
function Strip({ course, from, to, a, b, color, opacity, zone }: {
  course: Course; from: number; to: number; a: number; b: number; color: string; opacity: number; zone?: number;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const [{ x: ox, z: oz }] = course.slots;
  const again = useRef(0);
  const n = Math.max(1, Math.round((to - from) / COURSE_STEP));
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 6), 3));
    g.setIndex(Array.from({ length: n }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat());
    return g;
  }, [n]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(({ camera, clock }) => {
    const m = mesh.current;
    if (!m) return;
    m.visible = Math.hypot(camera.position.x - ox, camera.position.z - oz) < REACH;
    if (!m.visible) return;
    if (zone !== undefined) {
      const share = getOwnRun()?.lead?.zones[zone] ?? 0;
      const material = m.material as THREE.MeshBasicMaterial;
      material.color.set(share >= 1 ? DONE : LEAD);
      material.opacity = opacity + share * 0.3;
    }
    // The ground may come later than we do
    if (clock.elapsedTime < again.current) return;
    again.current = clock.elapsedTime + 2;
    const pos = geometry.attributes.position;
    for (let i = 0; i <= n; i++) {
      [a, b].forEach((d, k) => {
        const [x, z] = coursePoint(course, from + ((to - from) * i) / n, d);
        pos.setXYZ(i * 2 + k, x - ox, getGroundY(x, z) + LIFT, z - oz);
      });
    }
    pos.needsUpdate = true;
    geometry.computeBoundingSphere();
  });
  return (
    <mesh ref={mesh} geometry={geometry} raycast={ignoreRaycast} renderOrder={2}>
      <meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={opacity} depthWrite={false} toneMapped={false}
        polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
    </mesh>
  );
}

/** What is painted on the asphalt while a match is on: the zones of the leader, both boxes and the finish line */
function Paint({ course }: { course: Course }) {
  const [{ x, z }] = course.slots;
  const { half } = course;
  // The boxes lie along the line, 8 m one behind the other (courses.ts)
  const boxes = useMemo(() => course.slots.map((slot) => {
    let best = 0;
    for (let i = 0; i < course.x.length; i++) {
      if (Math.hypot(course.x[i] - slot.x, course.z[i] - slot.z) < Math.hypot(course.x[best] - slot.x, course.z[best] - slot.z)) best = i;
    }
    return best * COURSE_STEP;
  }), [course]);
  return (
    <group position={[x, 0, z]}>
      {course.zones.map((zone, i) => (
        <Strip key={i} course={course} from={zone.from} to={zone.to} zone={i} color={LEAD} opacity={0.4}
          a={zone.side * (half - ZONE_DEPTH)} b={zone.side * (half - 0.1)} />
      ))}
      <Strip course={course} from={boxes[0] - 3} to={boxes[0] + 3} a={0.5} b={3.1} color={LEAD_BOX} opacity={0.35} />
      <Strip course={course} from={boxes[1] - 3} to={boxes[1] + 3} a={-3.1} b={-0.5} color={CHASE_BOX} opacity={0.35} />
      <Strip course={course} from={course.finish} to={course.finish + 2} a={-half} b={half} color="#f8fafc" opacity={0.7} />
    </group>
  );
}

interface Props {
  objects: readonly SceneObject[];
  drivingCarId: string | null;
  driftFxRef: MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: MutableRefObject<Map<string, RemoteCarLiveState>>;
}

/** Drift in a pair in the world. Mounted after everything that drives */
export function TandemRunner({ objects, drivingCarId, driftFxRef, remoteCarStatesRef }: Props) {
  const view = useTandem();
  const { ghost, solo } = view;
  const course = getCourse(currentMatch(view)?.place ?? '');
  useFrame((_, delta) => {
    if (isWorldFrozen()) return;
    stepTandem({
      fx: driftFxRef.current, car: objects.find((o) => o.id === drivingCarId), remote: remoteCarStatesRef?.current, objects,
      nick: ghostDriver.nick, dt: Math.min(delta, 0.05),
    });
  });
  return (
    <>
      {course && <Paint course={course} />}
      {ghost && solo?.run === 1 && solo.phase !== 'finished' && (
        <GhostCar key={`${ghost.place}:${solo.id}`} run={ghost} subtext="Goń mnie" fade={[1.5, 4]}
          elapsed={() => { const s = getTandem().solo; return s?.phase === 'running' || s?.phase === 'countdown' ? Math.max(0, performance.now() - s.at) : 0; }} />
      )}
    </>
  );
}
