import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { LIFT_SPECS } from '../../types';
import {
  getLiftHold,
  getLiftMotion,
  LiftButton,
  onLiftRelease,
  pressLiftButton,
  releaseLiftButton,
  setLiftAim,
  useLiftAim,
} from '../../utils/liftMotion';
import { setLiftSound } from '../../utils/liftSound';
import { isLocalKnockedDown } from '../../utils/playerKnockdown';

/**
 * Control box on the lift's left column: up, down and the red emergency stop. The buttons are the
 * only way to move the lift (see liftMotion.ts). It hangs on the front of the column, beside the
 * car, so a car on the lift never covers it.
 */

const COLUMN_X = -(LIFT_SPECS.COLUMN_CLEARANCE + LIFT_SPECS.COLUMN_WIDTH) / 2;
const COLUMN_FRONT_Z = 0.18;
const BOX = { w: 0.27, h: 0.5, d: 0.1, y: 1.38 };
const FACE_Z = BOX.d / 2;
/** Same height for all three hit areas, stacked without gaps or overlaps */
const HIT_H = 0.145;
const BUTTONS: Array<{ id: LiftButton; y: number; r: number; depth: number; color: string }> = [
  { id: 'up', y: 0.1, r: 0.04, depth: 0.03, color: '#16a34a' },
  { id: 'down', y: -0.045, r: 0.04, depth: 0.03, color: '#2563eb' },
  { id: 'stop', y: -0.19, r: 0.047, depth: 0.045, color: '#dc2626' },
];

/** Walkthrough: how close the player's eyes must be to press, and to keep holding (m) */
const REACH = 2.0;
const REACH_HOLD = 2.4;
/** Finger-sized target on a touch screen (px) and how far the hit areas may grow for it */
const TOUCH_TARGET_PX = 46;
const TOUCH_MAX_SCALE = 2.6;

let plateTexture: THREE.CanvasTexture | null = null;
function getPlateTexture(): THREE.CanvasTexture {
  if (plateTexture) return plateTexture;
  const c = document.createElement('canvas');
  c.width = 270;
  c.height = 500;
  const g = c.getContext('2d')!;
  // Canvas y of a point on the box face
  const py = (y: number) => 250 - y * 1000;
  g.fillStyle = '#e5e7eb';
  g.fillRect(0, 0, 270, 500);
  g.fillStyle = '#1d5fa7';
  g.fillRect(0, 0, 270, 62);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 34px system-ui, sans-serif';
  g.fillText('PODNOŚNIK', 135, 33, 250);
  // Yellow ring behind the emergency stop
  g.fillStyle = '#facc15';
  g.beginPath();
  g.arc(135, py(-0.19), 58, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#111827';
  g.font = 'bold 26px system-ui, sans-serif';
  g.fillText('GÓRA', 44, py(0.1), 78);
  g.fillText('DÓŁ', 44, py(-0.045), 78);
  g.fillText('STOP', 38, py(-0.19), 70);
  plateTexture = new THREE.CanvasTexture(c);
  plateTexture.colorSpace = THREE.SRGBColorSpace;
  plateTexture.anisotropy = 4;
  return plateTexture;
}

const COARSE_POINTER =
  typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false);

const boxWorld = new THREE.Vector3();
const camLocal = new THREE.Vector3();
const SCREEN_CENTER = new THREE.Vector2(0, 0);

interface LiftControlBoxProps {
  liftId: string;
  /** On foot: the player has to stand at the box and aim at a button */
  walkthrough: boolean;
  /** Tells the planner to keep the lift's own move / rotate gizmo out of the way of a press */
  onHoldChange?: (held: boolean) => void;
}

export const LiftControlBox: React.FC<LiftControlBoxProps> = React.memo(
  ({ liftId, walkthrough, onHoldChange }) => {
    const gl = useThree((s) => s.gl);
    const rootRef = useRef<THREE.Group>(null);
    const hitsRef = useRef<THREE.Group>(null);
    const caps = useRef<Partial<Record<LiftButton, THREE.Group | null>>>({});
    const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
    const [hovered, setHovered] = useState<LiftButton | null>(null);
    const aim = useLiftAim();
    const lit = walkthrough && aim?.liftId === liftId ? aim.button : hovered;
    const raycaster = useMemo(() => new THREE.Raycaster(), []);
    const plate = useMemo(() => getPlateTexture(), []);

    // Taken away (deleted, 2D view, got into a car) while held or aimed at
    useEffect(
      () => () => {
        if (getLiftHold()?.liftId === liftId) releaseLiftButton();
        setLiftAim(liftId, null);
        setLiftSound(liftId, 0);
      },
      [liftId, walkthrough]
    );

    useEffect(() => {
      if (!hovered) return;
      gl.domElement.style.cursor = 'pointer';
      return () => {
        gl.domElement.style.cursor = '';
      };
    }, [hovered, gl]);

    // Camera and gizmo stay still for as long as the button is held
    useEffect(
      () =>
        onLiftRelease(() => {
          if (controls) controls.enabled = true;
          onHoldChange?.(false);
        }),
      [controls, onHoldChange]
    );

    const withinReach = (camera: THREE.Camera, reach: number): boolean => {
      const root = rootRef.current;
      if (!root || isLocalKnockedDown()) return false; // a player sent flying lets go
      root.getWorldPosition(boxWorld);
      if (boxWorld.distanceTo(camera.position) > reach) return false;
      camLocal.copy(camera.position);
      return root.worldToLocal(camLocal).z > FACE_Z; // in front of the box, not behind the column
    };

    useFrame(({ camera, size }, delta) => {
      const root = rootRef.current;
      const hits = hitsRef.current;
      if (!root || !hits) return;
      root.getWorldPosition(boxWorld);
      const dist = boxWorld.distanceTo(camera.position);

      const motion = getLiftMotion(liftId);
      const hold = getLiftHold();
      setLiftSound(liftId, motion ? 1 / (1 + (dist / 5) ** 2) : 0);

      // Buttons sink while pressed, by us or by the player who is moving the lift
      for (const b of BUTTONS) {
        const cap = caps.current[b.id];
        if (!cap) continue;
        const pressed =
          (hold?.liftId === liftId && hold.button === b.id) ||
          (motion && !motion.own && (motion.dir > 0 ? 'up' : 'down') === b.id);
        const target = pressed ? -b.depth * 0.6 : 0;
        cap.position.z += (target - cap.position.z) * Math.min(1, delta * 22);
      }

      if (COARSE_POINTER && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
        const persp = camera as THREE.PerspectiveCamera;
        const pxPerM = size.height / (2 * Math.tan((persp.fov * Math.PI) / 360) * Math.max(0.3, dist));
        const s = Math.min(TOUCH_MAX_SCALE, Math.max(1, TOUCH_TARGET_PX / (HIT_H * pxPerM)));
        hits.scale.set(s, s, 1);
      }

      if (!walkthrough) return;
      if (hold?.liftId === liftId && !withinReach(camera, REACH_HOLD)) releaseLiftButton();
      let aimed: LiftButton | null = null;
      if (dist < REACH && withinReach(camera, REACH)) {
        raycaster.setFromCamera(SCREEN_CENTER, camera);
        aimed = (raycaster.intersectObjects(hits.children, false)[0]?.object.name as LiftButton) ?? null;
      }
      setLiftAim(liftId, aimed);
    });

    const handleDown = (e: ThreeEvent<PointerEvent>, button: LiftButton) => {
      // With the mouse captured the cursor position is stale: the crosshair decides (Scene.tsx)
      if (e.button !== 0 || document.pointerLockElement) return;
      // Something clickable stands in front of the button (a car, the column seen from behind)
      if (e.intersections[0]?.object !== e.object) return;
      if (walkthrough && !withinReach(e.camera, REACH)) return;
      e.stopPropagation();
      if (!pressLiftButton(liftId, button, 'pointer')) return;
      if (controls) controls.enabled = false;
      onHoldChange?.(true);
    };

    return (
      <group ref={rootRef} position={[COLUMN_X, BOX.y, COLUMN_FRONT_Z + BOX.d / 2]}>
        <mesh castShadow>
          <boxGeometry args={[BOX.w, BOX.h, BOX.d]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.35} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0, FACE_Z + 0.001]}>
          <planeGeometry args={[BOX.w, BOX.h]} />
          <meshStandardMaterial map={plate} metalness={0.1} roughness={0.6} />
        </mesh>

        {BUTTONS.map((b) => (
          <group key={b.id} position={[0, b.y, FACE_Z]}>
            <group
              ref={(el) => {
                caps.current[b.id] = el;
              }}
            >
              <mesh position={[0, 0, b.depth / 2]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[b.r, b.r * (b.id === 'stop' ? 0.8 : 1), b.depth, 24]} />
                <meshStandardMaterial
                  color={b.color}
                  emissive={b.color}
                  emissiveIntensity={lit === b.id ? 1.1 : 0.18}
                  roughness={0.4}
                />
              </mesh>
              {b.id !== 'stop' && (
                <mesh position={[0, b.id === 'up' ? -0.003 : 0.003, b.depth + 0.0015]} rotation={[0, 0, b.id === 'up' ? Math.PI / 2 : -Math.PI / 2]}>
                  <circleGeometry args={[0.024, 3]} />
                  <meshBasicMaterial color="#ffffff" />
                </mesh>
              )}
            </group>
          </group>
        ))}

        {/* Invisible hit areas, bigger than the buttons (they grow with distance on touch screens) */}
        <group ref={hitsRef} position={[0, BUTTONS[1].y, 0]}>
          {BUTTONS.map((b) => (
            <mesh
              key={b.id}
              name={b.id}
              position={[0, b.y - BUTTONS[1].y, FACE_Z]}
              onPointerDown={(e) => handleDown(e, b.id)}
              onPointerOver={(e) => {
                if (document.pointerLockElement || e.intersections[0]?.object !== e.object) return;
                if (e.pointerType !== 'touch' && (!walkthrough || withinReach(e.camera, REACH))) setHovered(b.id);
              }}
              onPointerOut={() => setHovered((prev) => (prev === b.id ? null : prev))}
            >
              <boxGeometry args={[BOX.w, HIT_H, 0.12]} />
              <meshBasicMaterial visible={false} />
            </mesh>
          ))}
        </group>
      </group>
    );
  }
);
