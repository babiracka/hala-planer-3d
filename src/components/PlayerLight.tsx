import React, { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ENV } from '../utils/envState';
import { PALETTE } from '../utils/palette';
import { localPlayerPose } from '../utils/playerPresence';

/**
 * A warm point light that walks with the player and rides along in the car: it lights the ground and the
 * objects next to the character (and gets stronger after dusk, when the lamps take over from the sun).
 * In the planner views ('plan') the player has no body in the world, so the light is off.
 */
const DISTANCE = 9.5;
/** Brightness with full daylight and at night */
const DAY = 4.2;
const NIGHT = 8.2;
/**
 * Seen from a cockpit the light sits behind the head and is weaker. In front of the eyes it would hang a hand's breadth from
 * the wheel and the pillars, and burn light interiors out to white.
 */
const CABIN_BACK = 1.2;
const CABIN_UP = 0.15;
const CABIN_DAY = 3;
const CABIN_NIGHT = 3;

const _at = new THREE.Vector3();

export const PlayerLight: React.FC<{ enabled?: boolean; /** Looking out of a car's cabin */ cockpit?: boolean }> = ({ enabled = true, cockpit = false }) => {
  const lightRef = useRef<THREE.PointLight>(null);
  const placed = useRef(false);

  useFrame(({ clock }, dt) => {
    const light = lightRef.current;
    if (!light) return;
    const p = localPlayerPose;
    const active = enabled && p.valid && p.mode !== 'plan';
    if (!active) {
      // Kept in the scene with no strength: taking a light out would recompile every lit material
      light.intensity = 0;
      placed.current = false;
      return;
    }
    // On foot just in front of the chest, a little below the eyes
    const ahead = cockpit ? -CABIN_BACK : 0.3;
    _at.set(p.x + p.fx * ahead, p.y + (cockpit ? CABIN_UP : -0.15), p.z + p.fz * ahead);
    // A light that trails behind a fast car would leave its cabin
    if (!placed.current || cockpit) {
      light.position.copy(_at);
      placed.current = true;
    } else {
      light.position.lerp(_at, 1 - Math.exp(-14 * dt));
    }
    const night = 1 - Math.min(1, Math.max(0, ENV.palette.daylight));
    const t = clock.elapsedTime;
    // A slow, uneven breathing: a living flame, not a lamp
    const breath = 1 + 0.05 * Math.sin(t * 5.1) + 0.035 * Math.sin(t * 8.7 + 1.3);
    const [day, dark] = cockpit ? [CABIN_DAY, CABIN_NIGHT] : [DAY, NIGHT];
    light.intensity = (day + (dark - day) * night) * breath;
  });

  return (
    <pointLight
      ref={lightRef}
      color={PALETTE.hallLampWarm}
      intensity={0}
      distance={DISTANCE}
      decay={2}
      castShadow={false}
    />
  );
};
