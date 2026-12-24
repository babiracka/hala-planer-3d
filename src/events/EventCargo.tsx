import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getGroundY } from '../utils/geometry';
import { amIn, getEvent, useEvents } from './events';
import { cargoAt, carrierOf, hotCargo, stepPick } from './hotCargo';
import { EVENTS } from './catalog';
import { mySlot } from './world';

const ID = EVENTS.indexOf(hotCargo);
/** Over the road, and over the roof of whoever has it (m) */
const LIES = 0.7;
const CARRIED = 2.1;
const noRaycast = () => null;

/** The cargo of the event: a catalytic converter on the road or over the car that carries it, with a beam to see it from afar */
export function EventCargo() {
  const { ev } = useEvents();
  return ev?.ev === ID && ev.phase === 'run' ? <Cargo /> : null;
}

function Cargo() {
  const group = useRef<THREE.Group>(null);
  const model = useRef<THREE.Group>(null);
  const beam = useRef<THREE.Mesh>(null);
  const [metal, glow] = useMemo(() => [
    new THREE.MeshStandardMaterial({ color: '#c9b17a', metalness: 0.7, roughness: 0.35, emissive: '#ff8a1f', emissiveIntensity: 0.35 }),
    new THREE.MeshBasicMaterial({ color: '#ffb020', transparent: true, opacity: 0.32, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }),
  ], []);
  useFrame(({ clock }) => {
    const s = getEvent();
    if (!group.current || !model.current || s?.ev !== ID) return;
    if (amIn(s)) stepPick(s);
    const { x, z } = cargoAt(s);
    const held = carrierOf(s) >= 0;
    group.current.position.set(x, getGroundY(x, z) + (held ? CARRIED : LIES + 0.15 * Math.sin(clock.elapsedTime * 2)), z);
    // Ours would only be in the way
    if (beam.current) beam.current.visible = carrierOf(s) !== mySlot();
    model.current.rotation.y = clock.elapsedTime * 1.5;
  });
  return (
    <group ref={group}>
      <group ref={model} scale={1.5}>
        <mesh material={metal} rotation-z={Math.PI / 2} raycast={noRaycast}><cylinderGeometry args={[0.16, 0.16, 0.42, 16]} /></mesh>
        {[-1, 1].map((side) => (
          <group key={side} position-x={side * 0.28} rotation-z={(-side * Math.PI) / 2}>
            <mesh material={metal} raycast={noRaycast}><cylinderGeometry args={[0.05, 0.16, 0.14, 16]} /></mesh>
            <mesh material={metal} position-y={0.16} raycast={noRaycast}><cylinderGeometry args={[0.05, 0.05, 0.2, 10]} /></mesh>
          </group>
        ))}
      </group>
      <mesh ref={beam} material={glow} position-y={20} raycast={noRaycast}><cylinderGeometry args={[0.35, 0.35, 40, 12, 1, true]} /></mesh>
    </group>
  );
}
