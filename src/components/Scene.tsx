import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { CameraMode, CATALOG, HALL, SceneObject, TransformMode } from '../types';
import { clampWalkthroughPosition } from '../utils/geometry';
import { checkCarDrivingCollision, TurnDirection } from '../utils/turningPath';
import {
  CAR_DRIFT_SPECS,
  createInitialDriftState,
  DriftCarState,
  DriftFxFrameData,
  DrivingCameraView,
  DrivetrainType,
  isPositionInsideHall,
  stepDriftPhysics,
} from '../utils/driftPhysics';
import { Hall } from './Hall';
import { RayTracingEffects } from './RayTracingEffects';
import { SceneObjects } from './objects/SceneObjects';

const UP_AXIS = new THREE.Vector3(0, 1, 0);

/** Zero-React-re-render FPS monitor updating a DOM element ref twice per second */
const FpsTracker: React.FC<{ fpsRef: React.RefObject<HTMLSpanElement> }> = ({ fpsRef }) => {
  const frames = useRef(0);
  const lastTime = useRef(performance.now());
  useFrame(() => {
    frames.current += 1;
    const now = performance.now();
    const elapsed = now - lastTime.current;
    if (elapsed >= 500) {
      const fps = Math.round((frames.current * 1000) / elapsed);
      if (fpsRef.current) {
        fpsRef.current.textContent = `${fps} FPS`;
      }
      frames.current = 0;
      lastTime.current = now;
    }
  });
  return null;
};
import { DriftEffects } from './objects/DriftEffects';

export interface DrivingTelemetry {
  speedKmh: number;
  gear: 'N' | 'D' | 'R';
  steerNorm: number; // -1 (right) .. +1 (left)
  colliding: boolean;
  slipAngleDeg: number;
  isDrifting: boolean;
  handbrake: boolean;
  clutchKick: boolean;
  drivetrain: DrivetrainType;
  driftScore: number;
  bestDriftScore: number;
}

interface SceneProps {
  objects: SceneObject[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  cameraMode: CameraMode;
  transformMode: TransformMode;
  showGrid: boolean;
  showOpenDoors: boolean;
  showLabels: boolean;
  gateOpen: boolean;
  rayTracing: boolean;
  liftHeight: number;
  showTurningPath: boolean;
  turnDirection: TurnDirection;
  turnProgress: number;
  turnStraightDist: number;
  openDoorCarIds: Record<string, boolean>;
  drivingCarId: string | null;
  drivingCameraView: DrivingCameraView;
  onNearbyCarChange: (carId: string | null) => void;
  onWalkthroughCarClick: (carId: string) => void;
  onInteractKey: () => void;
  onToggleGate: () => void;
  onToggleDrivingCamera: () => void;
  onDrivingTelemetry: (telemetry: DrivingTelemetry) => void;
  onPointerLockChange: (locked: boolean) => void;
  fpsRef: React.RefObject<HTMLSpanElement>;
}

/** Animated 3D cockpit steering wheel & dashboard visible when driving inside a car */
const CockpitSteeringWheel: React.FC<{
  wheelGroupRef: React.RefObject<THREE.Group>;
  rimRef: React.RefObject<THREE.Group>;
}> = ({ wheelGroupRef, rimRef }) => (
  <group ref={wheelGroupRef} visible={false}>
    {/* Sleek dark dashboard cowl */}
    <mesh position={[0, -0.26, 0.14]}>
      <boxGeometry args={[0.92, 0.22, 0.34]} />
      <meshStandardMaterial color="#181b22" roughness={0.78} metalness={0.12} />
    </mesh>
    {/* Subtle green/amber instrument cluster glow */}
    <mesh position={[0, -0.14, 0.11]} rotation={[-0.25, 0, 0]}>
      <boxGeometry args={[0.32, 0.08, 0.02]} />
      <meshStandardMaterial color="#0f172a" emissive="#38bdf8" emissiveIntensity={0.55} />
    </mesh>
    {/* Rotating 3-spoke sport steering wheel */}
    <group ref={rimRef} position={[0, -0.16, -0.02]} rotation={[0.26, 0, 0]}>
      <mesh>
        <torusGeometry args={[0.165, 0.019, 12, 32]} />
        <meshStandardMaterial color="#111318" roughness={0.62} metalness={0.2} />
      </mesh>
      {/* Top red center-mark racing stripe */}
      <mesh position={[0, 0.165, 0]}>
        <boxGeometry args={[0.024, 0.036, 0.042]} />
        <meshStandardMaterial color="#ef4444" roughness={0.35} />
      </mesh>
      {/* Center horn hub */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.046, 0.046, 0.032, 16]} />
        <meshStandardMaterial color="#1e293b" metalness={0.4} roughness={0.45} />
      </mesh>
      {/* 3 aluminum spokes */}
      <mesh position={[-0.085, -0.01, 0]}>
        <boxGeometry args={[0.14, 0.026, 0.016]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.28} />
      </mesh>
      <mesh position={[0.085, -0.01, 0]}>
        <boxGeometry args={[0.14, 0.026, 0.016]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.28} />
      </mesh>
      <mesh position={[0, -0.085, 0]}>
        <boxGeometry args={[0.028, 0.14, 0.016]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.28} />
      </mesh>
    </group>
  </group>
);

/**
 * First-person WASD walkthrough + interactive car driving controller:
 * - On foot: eye height 1.70 m, proximity detection near cars, E/click to open door & enter.
 * - Inside car: driver-seat first-person view + animated 3D steering wheel + 60 FPS Ackermann WASD driving
 *   with live SAT wall/car collision detection and clean exit back onto foot beside the car.
 */
const WalkthroughController: React.FC<{
  objects: SceneObject[];
  gateOpen: boolean;
  drivingCarId: string | null;
  drivingCameraView: DrivingCameraView;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  driftFxRef: React.MutableRefObject<DriftFxFrameData>;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onNearbyCarChange: (carId: string | null) => void;
  onInteractKey: () => void;
  onToggleGate: () => void;
  onToggleDrivingCamera: () => void;
  onDrivingTelemetry: (telemetry: DrivingTelemetry) => void;
  onPointerLockChange: (locked: boolean) => void;
}> = ({
  objects,
  gateOpen,
  drivingCarId,
  drivingCameraView,
  carGroupRefs,
  driftFxRef,
  onUpdateObject,
  onNearbyCarChange,
  onInteractKey,
  onToggleGate,
  onToggleDrivingCamera,
  onDrivingTelemetry,
  onPointerLockChange,
}) => {
  const { camera, gl } = useThree();
  const keys = useRef<Record<string, boolean>>({});
  const yaw = useRef(-Math.PI / 2); // On-foot world yaw
  const pitch = useRef(-0.04);
  const lookOffsetYaw = useRef(0); // Relative head turn left/right while seated in car
  const isLocked = useRef(false);
  const isDragging = useRef(false);
  const lastMouse = useRef({ x: 0, y: 0 });
  const forward = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const move = useRef(new THREE.Vector3());
  const euler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));

  // Latest props in refs so useFrame / event listeners never suffer stale closures
  const objectsRef = useRef(objects);
  objectsRef.current = objects;
  const gateOpenRef = useRef(gateOpen);
  gateOpenRef.current = gateOpen;
  const drivingCarIdRef = useRef(drivingCarId);
  const drivingCameraViewRef = useRef(drivingCameraView);
  drivingCameraViewRef.current = drivingCameraView;
  const interactRef = useRef(onInteractKey);
  interactRef.current = onInteractKey;
  const toggleGateRef = useRef(onToggleGate);
  toggleGateRef.current = onToggleGate;
  const toggleCamRef = useRef(onToggleDrivingCamera);
  toggleCamRef.current = onToggleDrivingCamera;
  const updateObjRef = useRef(onUpdateObject);
  updateObjRef.current = onUpdateObject;

  // Live 2D rigid-body drift physics state (mutated at 60 FPS, committed to React on exit)
  const driveState = useRef<DriftCarState>(createInitialDriftState());
  const chaseCamPos = useRef(new THREE.Vector3());
  const chaseCamLook = useRef(new THREE.Vector3());
  const chaseCamInitialized = useRef(false);
  const smoothDriftLookYaw = useRef(0);

  const lastNearbyId = useRef<string | null>(null);
  const lastTelemetryTime = useRef(0);
  const lastTelemetryKey = useRef('');
  const wheelGroupRef = useRef<THREE.Group>(null);
  const rimRef = useRef<THREE.Group>(null);

  // Sync enter / exit car transitions
  useEffect(() => {
    const prevId = drivingCarIdRef.current;
    drivingCarIdRef.current = drivingCarId;

    // Exiting a car: commit final live pose to React state and place player safely beside driver door
    if (prevId && prevId !== drivingCarId && driveState.current.carId === prevId) {
      const ds = driveState.current;
      const car = objectsRef.current.find((o) => o.id === prevId);
      updateObjRef.current(prevId, {
        x: Math.round(ds.x * 100) / 100,
        z: Math.round(ds.z * 100) / 100,
        rotationY: ds.rotY,
      });

      // Reset any dynamic suspension roll/pitch on the car group when exiting
      const prevGroup = carGroupRefs.current[prevId];
      if (prevGroup) {
        prevGroup.rotation.order = 'YXZ';
        prevGroup.rotation.set(0, ds.rotY, 0);
      }

      if (car) {
        const spec = CATALOG[car.kind];
        // Try stepping out on driver side (+X local), then passenger (-X), then front (+Z)
        const c = Math.cos(ds.rotY);
        const s = Math.sin(ds.rotY);
        const sideOffset = spec.width / 2 + 0.72;
        const exitCandidates: Array<[number, number]> = [
          [ds.x + sideOffset * c, ds.z - sideOffset * s],
          [ds.x - sideOffset * c, ds.z + sideOffset * s],
          [ds.x + (spec.length / 2 + 0.8) * s, ds.z + (spec.length / 2 + 0.8) * c],
        ];
        const [ex, ez] = clampWalkthroughPosition(
          exitCandidates[0][0],
          exitCandidates[0][1],
          0.35,
          gateOpenRef.current
        );
        camera.position.set(ex, 1.7, ez);
        yaw.current = ds.rotY + Math.PI; // Look back toward car / hall
        pitch.current = -0.06;
      }

      driveState.current = createInitialDriftState();
      driftFxRef.current.active = false;
      chaseCamInitialized.current = false;
      smoothDriftLookYaw.current = 0;
      onDrivingTelemetry({
        speedKmh: 0,
        gear: 'N',
        steerNorm: 0,
        colliding: false,
        slipAngleDeg: 0,
        isDrifting: false,
        handbrake: false,
        clutchKick: false,
        drivetrain: 'RWD',
        driftScore: 0,
        bestDriftScore: 0,
      });
      if (wheelGroupRef.current) wheelGroupRef.current.visible = false;
    }

    // Entering a car: initialize live drift physics state from the car's current pose
    if (drivingCarId) {
      const car = objectsRef.current.find((o) => o.id === drivingCarId);
      if (car) {
        const driftSpec = CAR_DRIFT_SPECS[car.kind];
        driveState.current = createInitialDriftState(car.id, car.x, car.z, car.rotationY);
        lookOffsetYaw.current = 0;
        pitch.current = -0.06;
        chaseCamInitialized.current = false;
        smoothDriftLookYaw.current = 0;
        onDrivingTelemetry({
          speedKmh: 0,
          gear: 'N',
          steerNorm: 0,
          colliding: false,
          slipAngleDeg: 0,
          isDrifting: false,
          handbrake: false,
          clutchKick: false,
          drivetrain: driftSpec.drivetrain,
          driftScore: 0,
          bestDriftScore: 0,
        });
      }
    }
  }, [drivingCarId, camera, carGroupRefs, driftFxRef, onDrivingTelemetry]);

  // Initial walkthrough camera & input listeners
  useEffect(() => {
    const persp = camera as THREE.PerspectiveCamera;
    persp.fov = 65;
    persp.near = 0.05;
    persp.updateProjectionMatrix();
    camera.position.set(1.5, 1.7, 7.25);
    yaw.current = -Math.PI / 2;
    pitch.current = -0.04;
    euler.current.set(pitch.current, yaw.current, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler.current);

    const dom = gl.domElement;

    const handlePointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      isLocked.current = locked;
      onPointerLockChange(locked);
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      // When already pointer-locked & near a car on foot, left-click interacts with the car!
      if (isLocked.current && !drivingCarIdRef.current && lastNearbyId.current) {
        interactRef.current();
        return;
      }
      isDragging.current = true;
      lastMouse.current = { x: e.clientX, y: e.clientY };
      if (document.pointerLockElement !== dom && typeof dom.requestPointerLock === 'function') {
        try {
          const maybePromise = dom.requestPointerLock() as unknown as Promise<void> | undefined;
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => {
              // Embedded/sandboxed context: click-drag look fallback stays active
            });
          }
        } catch {
          // Fallback to click-drag look
        }
      }
    };

    const handleMouseUp = () => {
      isDragging.current = false;
    };

    const handleMouseMove = (e: MouseEvent) => {
      let dx = 0;
      let dy = 0;
      if (isLocked.current) {
        dx = e.movementX * 0.0022;
        dy = e.movementY * 0.0022;
      } else if (isDragging.current) {
        dx = (e.clientX - lastMouse.current.x) * 0.0032;
        dy = (e.clientY - lastMouse.current.y) * 0.0032;
        lastMouse.current = { x: e.clientX, y: e.clientY };
      } else {
        return;
      }

      if (drivingCarIdRef.current) {
        lookOffsetYaw.current = Math.max(-1.85, Math.min(1.85, lookOffsetYaw.current - dx));
        pitch.current = Math.max(-0.55, Math.min(0.65, pitch.current - dy));
      } else {
        yaw.current -= dx;
        pitch.current = Math.max(-1.25, Math.min(1.25, pitch.current - dy));
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) {
        keys.current[e.code] = true;
        return;
      }
      keys.current[e.code] = true;
      if (e.code === 'KeyE' || e.code === 'KeyF') {
        interactRef.current();
      } else if (e.code === 'KeyB') {
        toggleGateRef.current();
      } else if (e.code === 'KeyC' && drivingCarIdRef.current) {
        toggleCamRef.current();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.current[e.code] = false;
    };

    document.addEventListener('pointerlockchange', handlePointerLockChange);
    dom.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      // Commit car position if user switched out of walkthrough while still driving
      const activeId = driveState.current.carId;
      if (activeId) {
        const ds = driveState.current;
        const grp = carGroupRefs.current[activeId];
        if (grp) {
          grp.rotation.order = 'YXZ';
          grp.rotation.set(0, ds.rotY, 0);
        }
        updateObjRef.current(activeId, {
          x: Math.round(ds.x * 100) / 100,
          z: Math.round(ds.z * 100) / 100,
          rotationY: ds.rotY,
        });
      }
      driftFxRef.current.active = false;
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      dom.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      if (document.pointerLockElement === dom) {
        document.exitPointerLock?.();
      }
      onPointerLockChange(false);
      onNearbyCarChange(null);
    };
  }, [camera, gl, onPointerLockChange, onNearbyCarChange]);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);

    // === MODE A: DRIVING INSIDE A CAR (2D Slip-Angle Drift Physics) ===
    const activeCarId = drivingCarIdRef.current;
    if (activeCarId && driveState.current.carId === activeCarId) {
      const car = objectsRef.current.find((o) => o.id === activeCarId);
      const carGroup = carGroupRefs.current[activeCarId];
      if (!car) return;

      const spec = CATALOG[car.kind];
      const driftSpec = CAR_DRIFT_SPECS[car.kind];
      const ds = driveState.current;
      const isBrokenTrabant = car.kind === 'trabant';

      const throttle = keys.current['KeyW'] || keys.current['ArrowUp'] ? 1 : 0;
      const brakeRev = keys.current['KeyS'] || keys.current['ArrowDown'] ? 1 : 0;
      const steerLeft = keys.current['KeyA'] || keys.current['ArrowLeft'] ? 1 : 0;
      const steerRight = keys.current['KeyD'] || keys.current['ArrowRight'] ? 1 : 0;
      const handbrake = keys.current['Space'] ? 1 : 0;
      const clutchKick = keys.current['ShiftLeft'] || keys.current['ShiftRight'] ? 1 : 0;
      const now = clock.getElapsedTime();

      let crankShakeX = 0;
      let crankShakeY = 0;

      if (isBrokenTrabant) {
        // Trabant won't start: completely immobile, only slight starter-crank vibration on W/S
        ds.vx = 0;
        ds.vz = 0;
        ds.vFwd = 0;
        ds.vLat = 0;
        ds.yawRate = 0;
        ds.colliding = false;
        driftFxRef.current.active = false;
        if (throttle || brakeRev) {
          crankShakeX = Math.sin(now * 46) * 0.008;
          crankShakeY = Math.cos(now * 58) * 0.006;
        }
      } else {
        stepDriftPhysics(
          ds,
          { throttle, brakeRev, steerLeft, steerRight, handbrake, clutchKick },
          spec,
          driftSpec,
          dt,
          (nx, nz, nRotY) =>
            checkCarDrivingCollision(
              activeCarId,
              nx,
              nz,
              nRotY,
              spec.width,
              spec.length,
              objectsRef.current,
              gateOpenRef.current
            )
        );

        // Push live 60 FPS wheel slip & pose to 3D DriftEffects (skid marks + tire smoke)
        const speedMag = Math.hypot(ds.vx, ds.vz);
        driftFxRef.current.active = true;
        driftFxRef.current.carX = ds.x;
        driftFxRef.current.carZ = ds.z;
        driftFxRef.current.rotY = ds.rotY;
        driftFxRef.current.vx = ds.vx;
        driftFxRef.current.vz = ds.vz;
        driftFxRef.current.speed = speedMag;
        driftFxRef.current.rearWheelSlip = ds.rearWheelSlip;
        driftFxRef.current.frontWheelSlip = ds.frontWheelSlip;
        driftFxRef.current.carWidth = spec.width;
        driftFxRef.current.carLength = spec.length;
        driftFxRef.current.drivetrain = driftSpec.drivetrain;
      }

      // Apply 60 FPS transform + dynamic suspension roll/pitch directly to the car's Three.js Group
      if (carGroup) {
        carGroup.position.set(ds.x, 0, ds.z);
        carGroup.rotation.order = 'YXZ';
        carGroup.rotation.set(ds.bodyPitch, ds.rotY, ds.bodyRoll);
      }

      const viewMode = isBrokenTrabant ? 'cockpit' : drivingCameraViewRef.current;
      const cosR = Math.cos(ds.rotY);
      const sinR = Math.sin(ds.rotY);

      if (viewMode === 'chase') {
        // === 3RD-PERSON DYNAMIC DRIFT CHASE CAMERA ===
        if (wheelGroupRef.current) wheelGroupRef.current.visible = false;

        const insideHall = isPositionInsideHall(ds.x, ds.z);
        const speedMag = Math.hypot(ds.vx, ds.vz);

        // Blend chase heading smoothly toward velocity vector while drifting so you see the sideways angle!
        let chaseYaw = ds.rotY;
        if (speedMag > 2.2 && ds.vFwd > 0.2) {
          const velYaw = Math.atan2(ds.vx, ds.vz);
          // Shortest angular delta between ds.rotY and velYaw
          const deltaAngle = Math.atan2(Math.sin(velYaw - ds.rotY), Math.cos(velYaw - ds.rotY));
          const driftFollow = Math.min(0.62, (speedMag - 2.2) / 10);
          chaseYaw = ds.rotY + deltaAngle * driftFollow;
        }
        chaseYaw += lookOffsetYaw.current;

        const camDist = insideHall ? 4.35 : 5.65;
        const camHeight = insideHall ? 1.95 : 2.35;
        const desiredCamX = ds.x - Math.sin(chaseYaw) * camDist;
        const desiredCamZ = ds.z - Math.cos(chaseYaw) * camDist;
        const desiredLookX = ds.x + sinR * 1.4;
        const desiredLookZ = ds.z + cosR * 1.4;
        const desiredLookY = Math.max(0.75, spec.height * 0.65);

        if (!chaseCamInitialized.current) {
          chaseCamPos.current.set(desiredCamX, camHeight, desiredCamZ);
          chaseCamLook.current.set(desiredLookX, desiredLookY, desiredLookZ);
          chaseCamInitialized.current = true;
        } else {
          const posAlpha = 1 - Math.exp(-8.5 * dt);
          const lookAlpha = 1 - Math.exp(-12.0 * dt);
          chaseCamPos.current.x += (desiredCamX - chaseCamPos.current.x) * posAlpha;
          chaseCamPos.current.y += (camHeight - chaseCamPos.current.y) * posAlpha;
          chaseCamPos.current.z += (desiredCamZ - chaseCamPos.current.z) * posAlpha;
          chaseCamLook.current.x += (desiredLookX - chaseCamLook.current.x) * lookAlpha;
          chaseCamLook.current.y += (desiredLookY - chaseCamLook.current.y) * lookAlpha;
          chaseCamLook.current.z += (desiredLookZ - chaseCamLook.current.z) * lookAlpha;
        }

        camera.position.copy(chaseCamPos.current);
        camera.lookAt(chaseCamLook.current);
      } else {
        // === 1ST-PERSON COCKPIT VIEW (with look-into-drift & suspension feel) ===
        chaseCamInitialized.current = false;

        // Smoothly look slightly into the drift direction (natural driver head anticipation)
        const targetDriftLook = ds.isDrifting ? Math.max(-0.32, Math.min(0.32, ds.slipAngleRad * 0.36)) : 0;
        smoothDriftLookYaw.current += (targetDriftLook - smoothDriftLookYaw.current) * Math.min(1, dt * 6);

        const driverLocalX = spec.width * 0.21; // Left driver seat (LHD)
        const driverLocalY = Math.max(1.04, spec.height * 0.79);
        const driverLocalZ = spec.length * 0.14; // Clear view over hood & out windshield

        const camX = ds.x + (driverLocalX + crankShakeX) * cosR + driverLocalZ * sinR;
        const camZ = ds.z - (driverLocalX + crankShakeX) * sinR + driverLocalZ * cosR;

        camera.position.set(camX, driverLocalY + crankShakeY, camZ);
        const worldYaw = ds.rotY + Math.PI + lookOffsetYaw.current + smoothDriftLookYaw.current;
        euler.current.set(pitch.current - ds.bodyPitch * 0.45, worldYaw, -ds.bodyRoll * 0.55, 'YXZ');
        camera.quaternion.setFromEuler(euler.current);

        // Position & animate 3D cockpit steering wheel directly in front of driver seat
        if (wheelGroupRef.current && rimRef.current) {
          wheelGroupRef.current.visible = true;
          const wheelZ = driverLocalZ + 0.42;
          const wx = ds.x + (driverLocalX + crankShakeX * 1.4) * cosR + wheelZ * sinR;
          const wz = ds.z - (driverLocalX + crankShakeX * 1.4) * sinR + wheelZ * cosR;
          wheelGroupRef.current.position.set(wx, driverLocalY - 0.04 + crankShakeY * 1.4, wz);
          wheelGroupRef.current.rotation.order = 'YXZ';
          wheelGroupRef.current.rotation.set(ds.bodyPitch, ds.rotY, ds.bodyRoll);
          // Steering wheel rotates ~1.5 turns from lock to lock
          rimRef.current.rotation.z = -(ds.steer / driftSpec.maxSteerDrift) * 4.2;
        }
      }

      // Throttled & deduplicated HUD telemetry update (only triggers React when displayed values change)
      if (now - lastTelemetryTime.current > 0.085) {
        lastTelemetryTime.current = now;
        const speedMag = Math.hypot(ds.vx, ds.vz);
        const kmh = Math.round(speedMag * 3.6);
        const gear: 'N' | 'D' | 'R' =
          ds.vFwd > 0.08 ? 'D' : ds.vFwd < -0.08 ? 'R' : 'N';
        const slipDeg = Math.round(ds.slipAngleDeg);
        const hb = Boolean(handbrake);
        const ck = Boolean(clutchKick && throttle);
        const tKey = `${kmh}|${gear}|${ds.colliding}|${slipDeg}|${ds.isDrifting}|${hb}|${ck}|${ds.driftScore}|${ds.bestDriftScore}`;
        if (tKey !== lastTelemetryKey.current) {
          lastTelemetryKey.current = tKey;
          onDrivingTelemetry({
            speedKmh: kmh,
            gear,
            steerNorm: ds.steer / driftSpec.maxSteerDrift,
            colliding: ds.colliding,
            slipAngleDeg: slipDeg,
            isDrifting: ds.isDrifting,
            handbrake: hb,
            clutchKick: ck,
            drivetrain: driftSpec.drivetrain,
            driftScore: ds.driftScore,
            bestDriftScore: ds.bestDriftScore,
          });
        }
      }
      return;
    }

    // === MODE B: ON-FOOT WALKTHROUGH (Eye height 1.70 m) ===
    if (wheelGroupRef.current) wheelGroupRef.current.visible = false;

    const speed = keys.current['ShiftLeft'] || keys.current['ShiftRight'] ? 6.2 : 3.4;

    if (keys.current['KeyQ']) yaw.current += 1.8 * dt;
    if (keys.current['KeyE']) {
      // KeyE is reserved for car interact; keep Q/Z or arrows/mouse for turning
    }

    euler.current.set(pitch.current, yaw.current, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler.current);

    camera.getWorldDirection(forward.current);
    forward.current.y = 0;
    if (forward.current.lengthSq() > 0.0001) {
      forward.current.normalize();
    }
    right.current.crossVectors(forward.current, UP_AXIS).normalize();

    move.current.set(0, 0, 0);
    if (keys.current['KeyW'] || keys.current['ArrowUp']) move.current.add(forward.current);
    if (keys.current['KeyS'] || keys.current['ArrowDown']) move.current.sub(forward.current);
    if (keys.current['KeyD'] || keys.current['ArrowRight']) move.current.add(right.current);
    if (keys.current['KeyA'] || keys.current['ArrowLeft']) move.current.sub(right.current);

    if (move.current.lengthSq() > 0) {
      move.current.normalize().multiplyScalar(speed * dt);
      const [nx, nz] = clampWalkthroughPosition(
        camera.position.x + move.current.x,
        camera.position.z + move.current.z,
        0.35,
        gateOpenRef.current
      );
      camera.position.set(nx, 1.7, nz);
    } else {
      camera.position.y = 1.7;
    }

    // Detect nearest car within 2.3 m of its body perimeter for interactive open-door / enter prompt
    let closestCarId: string | null = null;
    let closestEdgeDist = 2.35;
    const px = camera.position.x;
    const pz = camera.position.z;

    for (const obj of objectsRef.current) {
      const spec = CATALOG[obj.kind];
      if (spec.category !== 'car') continue;
      // Transform player position into car local space for accurate box-edge distance
      const dx = px - obj.x;
      const dz = pz - obj.z;
      const cos = Math.cos(-obj.rotationY);
      const sin = Math.sin(-obj.rotationY);
      const lx = dx * cos + dz * sin;
      const lz = -dx * sin + dz * cos;
      const ex = Math.max(0, Math.abs(lx) - spec.width / 2);
      const ez = Math.max(0, Math.abs(lz) - spec.length / 2);
      const edgeDist = Math.hypot(ex, ez);
      if (edgeDist < closestEdgeDist) {
        closestEdgeDist = edgeDist;
        closestCarId = obj.id;
      }
    }

    if (closestCarId !== lastNearbyId.current) {
      lastNearbyId.current = closestCarId;
      onNearbyCarChange(closestCarId);
    }
  });

  return <CockpitSteeringWheel wheelGroupRef={wheelGroupRef} rimRef={rimRef} />;
};

/**
 * Unified single-camera rig: switches smoothly between 3D Orbit, Top-Down 2D Plan,
 * and First-Person Walkthrough + Car Driving.
 */
const CameraRig: React.FC<{
  cameraMode: CameraMode;
  isDraggingGizmo: boolean;
  objects: SceneObject[];
  gateOpen: boolean;
  drivingCarId: string | null;
  drivingCameraView: DrivingCameraView;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  driftFxRef: React.MutableRefObject<DriftFxFrameData>;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onNearbyCarChange: (carId: string | null) => void;
  onInteractKey: () => void;
  onToggleGate: () => void;
  onToggleDrivingCamera: () => void;
  onDrivingTelemetry: (telemetry: DrivingTelemetry) => void;
  onPointerLockChange: (locked: boolean) => void;
}> = ({
  cameraMode,
  isDraggingGizmo,
  objects,
  gateOpen,
  drivingCarId,
  drivingCameraView,
  carGroupRefs,
  driftFxRef,
  onUpdateObject,
  onNearbyCarChange,
  onInteractKey,
  onToggleGate,
  onToggleDrivingCamera,
  onDrivingTelemetry,
  onPointerLockChange,
}) => {
  const { camera } = useThree();
  const orbitRef = useRef<any>(null);

  useEffect(() => {
    const persp = camera as THREE.PerspectiveCamera;
    if (cameraMode === '3d') {
      persp.fov = 45;
      persp.near = 0.1;
      persp.updateProjectionMatrix();
      camera.position.set(32.0, 19.5, 25.0);
      camera.up.set(0, 1, 0);
      if (orbitRef.current) {
        orbitRef.current.target.set(11.0, 0.5, 7.25);
        orbitRef.current.update();
      } else {
        camera.lookAt(11.0, 0.5, 7.25);
      }
    } else if (cameraMode === '2d') {
      persp.fov = 16;
      persp.near = 5.0;
      persp.updateProjectionMatrix();
      // +X camera offset keeps -X (North / entry gate) pointing UP and +X (South / back wall) pointing DOWN
      camera.position.set(HALL.LENGTH / 2 + 0.08, 105, HALL.WIDTH / 2);
      camera.up.set(0, 1, 0);
      if (orbitRef.current) {
        orbitRef.current.target.set(HALL.LENGTH / 2, 0, HALL.WIDTH / 2);
        orbitRef.current.update();
      } else {
        camera.lookAt(HALL.LENGTH / 2, 0, HALL.WIDTH / 2);
      }
    }
  }, [cameraMode, camera]);

  if (cameraMode === 'walkthrough') {
    return (
      <WalkthroughController
        objects={objects}
        gateOpen={gateOpen}
        drivingCarId={drivingCarId}
        drivingCameraView={drivingCameraView}
        carGroupRefs={carGroupRefs}
        driftFxRef={driftFxRef}
        onUpdateObject={onUpdateObject}
        onNearbyCarChange={onNearbyCarChange}
        onInteractKey={onInteractKey}
        onToggleGate={onToggleGate}
        onToggleDrivingCamera={onToggleDrivingCamera}
        onDrivingTelemetry={onDrivingTelemetry}
        onPointerLockChange={onPointerLockChange}
      />
    );
  }

  const is2D = cameraMode === '2d';

  return (
    <OrbitControls
      ref={orbitRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enableRotate={!is2D}
      screenSpacePanning={is2D}
      minPolarAngle={is2D ? 0.0005 : 0}
      maxPolarAngle={is2D ? 0.001 : Math.PI / 2 - 0.03}
      minDistance={is2D ? 22 : 2.5}
      maxDistance={is2D ? 560 : 240}
      enabled={!isDraggingGizmo}
    />
  );
};

export const Scene: React.FC<SceneProps> = React.memo(({
  objects,
  selectedId,
  onSelect,
  onUpdateObject,
  cameraMode,
  transformMode,
  showGrid,
  showOpenDoors,
  showLabels,
  gateOpen,
  rayTracing,
  liftHeight,
  showTurningPath,
  turnDirection,
  turnProgress,
  turnStraightDist,
  openDoorCarIds,
  drivingCarId,
  drivingCameraView,
  onNearbyCarChange,
  onWalkthroughCarClick,
  onInteractKey,
  onToggleGate,
  onToggleDrivingCamera,
  onDrivingTelemetry,
  onPointerLockChange,
  fpsRef,
}) => {
  const [isDraggingGizmo, setIsDraggingGizmo] = useState(false);
  const carGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const handleBackgroundClick = React.useCallback(() => {
    if (cameraMode !== 'walkthrough') onSelect(null);
  }, [cameraMode, onSelect]);
  const driftFxRef = useRef<DriftFxFrameData>({
    active: false,
    carX: 0,
    carZ: 0,
    rotY: 0,
    vx: 0,
    vz: 0,
    speed: 0,
    rearWheelSlip: 0,
    frontWheelSlip: 0,
    carWidth: 1.7,
    carLength: 4.2,
    drivetrain: 'RWD',
  });

  return (
    <Canvas
      shadows
      dpr={rayTracing ? [1, 1.35] : [1, 1.75]}
      style={{ width: '100%', height: '100%', display: 'block' }}
      camera={{ position: [32.0, 19.5, 25.0], fov: 45, near: 0.1, far: 800 }}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
      }}
      onPointerMissed={handleBackgroundClick}
    >
      <FpsTracker fpsRef={fpsRef} />
      <color attach="background" args={[rayTracing ? '#bcd6ee' : '#c8dcf0']} />
      {cameraMode !== '2d' && (
        <fog attach="fog" args={[rayTracing ? '#c6dbee' : '#cfe0f0', 150, 480]} />
      )}

      <RayTracingEffects enabled={rayTracing} cameraMode={cameraMode} />

      <hemisphereLight args={['#f8fbff', '#8d96a0', rayTracing ? 0.54 : 0.95]} />
      <ambientLight intensity={rayTracing ? 0.2 : 0.44} color="#f5f8fc" />

      <directionalLight
        position={[14, 28, 20]}
        intensity={rayTracing ? 1.52 : 1.12}
        color={rayTracing ? '#fff9ee' : '#ffffff'}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-radius={rayTracing ? 3 : 2}
        shadow-camera-left={-95}
        shadow-camera-right={95}
        shadow-camera-top={95}
        shadow-camera-bottom={-95}
        shadow-camera-near={2}
        shadow-camera-far={220}
        shadow-bias={-0.0003}
        shadow-normalBias={0.025}
      />

      {/* Natural warm outdoor daylight streaming into entry corridor when gate is open */}
      {gateOpen && (
        <pointLight
          position={[1.3, 2.25, 7.25]}
          intensity={rayTracing ? 10 : 7.5}
          distance={14}
          decay={2}
          color="#fff3de"
        />
      )}

      <pointLight position={[3.6, 3.0, 2.85]} intensity={rayTracing ? 10 : 12} distance={15} decay={2} color="#f8fbff" />
      <pointLight position={[9.7, 3.0, 7.25]} intensity={rayTracing ? 11 : 14} distance={16} decay={2} color="#f8fbff" />
      <pointLight position={[15.5, 3.0, 7.25]} intensity={rayTracing ? 11 : 14} distance={16} decay={2} color="#f8fbff" />
      <pointLight position={[21.3, 3.0, 7.25]} intensity={rayTracing ? 11 : 14} distance={16} decay={2} color="#f8fbff" />

      <CameraRig
        cameraMode={cameraMode}
        isDraggingGizmo={isDraggingGizmo}
        objects={objects}
        gateOpen={gateOpen}
        drivingCarId={drivingCarId}
        drivingCameraView={drivingCameraView}
        carGroupRefs={carGroupRefs}
        driftFxRef={driftFxRef}
        onUpdateObject={onUpdateObject}
        onNearbyCarChange={onNearbyCarChange}
        onInteractKey={onInteractKey}
        onToggleGate={onToggleGate}
        onToggleDrivingCamera={onToggleDrivingCamera}
        onDrivingTelemetry={onDrivingTelemetry}
        onPointerLockChange={onPointerLockChange}
      />

      <DriftEffects fxRef={driftFxRef} />

      <Hall
        showGrid={showGrid}
        showLabels={showLabels}
        gateOpen={gateOpen}
        rayTracing={rayTracing}
        cameraMode={cameraMode}
        onBackgroundClick={handleBackgroundClick}
      />

      <SceneObjects
        objects={objects}
        selectedId={selectedId}
        onSelect={onSelect}
        onUpdateObject={onUpdateObject}
        transformMode={transformMode}
        onDraggingChange={setIsDraggingGizmo}
        showOpenDoors={showOpenDoors}
        showLabels={showLabels}
        liftHeight={liftHeight}
        cameraMode={cameraMode}
        showTurningPath={showTurningPath}
        turnDirection={turnDirection}
        turnProgress={turnProgress}
        turnStraightDist={turnStraightDist}
        openDoorCarIds={openDoorCarIds}
        drivingCarId={drivingCarId}
        onWalkthroughCarClick={onWalkthroughCarClick}
        carGroupRefs={carGroupRefs}
      />
    </Canvas>
  );
});
