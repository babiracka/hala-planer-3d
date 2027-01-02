import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { Html, Line, TransformControls } from '@react-three/drei';
import {
  CameraMode,
  CATALOG,
  HALL,
  HANG_HEIGHT,
  LIFT_SPECS,
  objectSize,
  shownLabel,
  SceneObject,
  TransformMode,
} from '../../types';
import { computeWallDistances, getGroundY, moveLimits } from '../../utils/geometry';
import { isOnSite } from '../../city/bounds';
import { cityGroundStamp, subscribeCityGround } from '../../city/cityWorld';
import { computeCarRoadPose } from '../../utils/suspensionPhysics';
import { CarModel } from './CarModel';
import { barnLook } from '../../barn/look';
import { CarInPieces } from '../../assembly/CarInPieces';
import { isLidOff, missingEngine } from '../../assembly/state';
import { WreckParts } from '../../barn/WreckParts';
import { EngineBay } from '../../engineBay/EngineBay';
import { useHoodOpen } from '../../engineBay/hood';
import { BailiffSticker } from '../../rent/BailiffSticker';
import { tunedCarHeight } from '../../utils/carTuning';
import { LiftModel } from './LiftModel';
import { FittingModel } from '../../installations/FittingModel';
import { RunModel } from '../../installations/RunModel';
import { FurnitureModel } from './FurnitureModel';
import { ScaledFurniture } from './ScaledFurniture';
import { swallowClick } from '../../utils/pointerTool';
import { setGizmoBusy, useGroup } from '../../planner/group';
import { holdStep } from '../../planner/history';
import { isHidden, useHiddenLayers } from '../../planner/layers';
import { MarqueeTool } from '../../planner/MarqueeTool';
import { DragGuides } from '../../planner/SnapGuides';
import { setSnapObjects, snapAngle, useSnap } from '../../planner/snap';
import { DimensionOverlay, dimensionsCoverName } from './DimensionOverlay';
import { grabObject } from '../../planner/grab';
import { TurningPathOverlay } from './TurningPathOverlay';
import { TurnDirection } from '../../utils/turningPath';
import { SpriteLabel } from '../ui/SpriteLabel';
import { requestShadowMapUpdate } from '../../utils/renderControl';
import { SoftShadow } from '../SoftShadows';
import { useLiftHeight } from '../../utils/liftMotion';
import { getPaintPreview, subscribePaintBay } from '../../utils/paintContainer';
import { useLiftSmoothing } from './useLiftSmoothing';
import type { LiftOccupancy } from '../../utils/liftOccupancy';

interface SceneObjectsProps {
  objects: SceneObject[];
  selectedId: string | null;
  onSelect: (id: string | null, more?: boolean) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  transformMode: TransformMode;
  onDraggingChange: (dragging: boolean) => void;
  showOpenDoors: boolean;
  showLabels: boolean;
  /** Sizes of the objects on the plan from above */
  showDimensions: boolean;
  liftCars: LiftOccupancy;
  cameraMode: CameraMode;
  /** The tuning workshop is open: nothing is selected or moved with the pointer */
  inWorkshop: boolean;
  showTurningPath: boolean;
  turnDirection: TurnDirection;
  turnProgress: number;
  turnStraightDist: number;
  openDoorCarIds: Record<string, boolean>;
  drivingCarId: string | null;
  /** The car we sit in as a passenger */
  ridingCarId: string | null;
  carOccupants?: Record<string, { nickname: string; isLocal: boolean }>;
  /** Nicks of the other players riding in a car, by car */
  carPassengers?: Record<string, string>;
  onWalkthroughCarClick: (carId: string) => void;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/** A banner with a picture of its own: what ScaledFurniture does, plus the picture */
const FlagModel: React.FC<{ obj: SceneObject; selected: boolean }> = ({ obj, selected }) => {
  const [w, l, h] = obj.stretch ?? [1, 1, 1];
  return (
    <group scale={[w, h, l]} position={[0, HANG_HEIGHT * (1 - h), 0]}>
      <FurnitureModel kind={obj.kind} selected={selected} color={obj.color} customFlag={obj.customFlag} bannerId={obj.bannerId} />
    </group>
  );
};

const SingleSceneObject: React.FC<{
  obj: SceneObject;
  selected: boolean;
  /** Selected with others: they move together, there is no gizmo */
  members?: readonly SceneObject[];
  onSelect: (id: string, more?: boolean) => void;
  onWalkthroughCarClick: (id: string) => void;
  onUpdate: (id: string, patch: Partial<SceneObject>) => void;
  transformMode: TransformMode;
  onDraggingChange: (dragging: boolean) => void;
  showOpenDoors: boolean;
  driverDoorOpen: boolean;
  isDrivingThisCar: boolean;
  isRidingThisCar: boolean;
  occupant?: { nickname: string; isLocal: boolean };
  /** Nicks of the other players riding along */
  passengers?: string;
  showLabels: boolean;
  /** Sizes of the objects on the plan from above */
  showDimensions: boolean;
  /** Cars: the lift this one stands on */
  onLiftId: string | null;
  carOnLiftHeight: number | null;
  carOnLiftName: string | null;
  cameraMode: CameraMode;
  inWorkshop: boolean;
  isDriving: boolean;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}> = React.memo(({
  obj,
  selected,
  members,
  onSelect,
  onWalkthroughCarClick,
  onUpdate,
  transformMode,
  onDraggingChange,
  showOpenDoors,
  driverDoorOpen,
  isDrivingThisCar,
  isRidingThisCar,
  occupant,
  passengers,
  showLabels,
  showDimensions,
  onLiftId,
  carOnLiftHeight,
  carOnLiftName,
  cameraMode,
  inWorkshop,
  isDriving,
  carGroupRefs,
}) => {
  const [groupObj, setGroupObj] = useState<THREE.Group | null>(null);
  const controlsRef = useRef<any>(null);
  const spec = CATALOG[obj.kind];
  const { grid } = useSnap();
  const gl = useThree((state) => state.gl);
  const hoodOpen = useHoodOpen(obj.id);
  // Only the car standing on a lift follows its height (and re-renders with it)
  const carElevation = useLiftHeight(onLiftId);
  // Paint being tried on in the paint shop; other cars get null and don't re-render
  const preview = useSyncExternalStore(subscribePaintBay, () => {
    const p = getPaintPreview();
    return p?.carId === obj.id ? p : null;
  });
  const carSmoothRef = useLiftSmoothing<THREE.Group>(carElevation, onLiftId);
  const carCeilingWarning =
    onLiftId !== null &&
    HALL.HEIGHT - carElevation - tunedCarHeight(obj.kind, obj.tuning) < LIFT_SPECS.SAFE_CEILING_MARGIN;
  const handleLiftHoldChange = React.useCallback((held: boolean) => {
    if (controlsRef.current) controlsRef.current.enabled = !held;
  }, []);

  // Shift turns by the set angle
  useEffect(() => {
    if (!selected || transformMode !== 'rotate') return;
    const onShift = (e: KeyboardEvent | PointerEvent) => controlsRef.current?.setRotationSnap(e.shiftKey ? snapAngle() : null);
    const events = ['keydown', 'keyup', 'pointerdown'] as const;
    events.forEach((name) => window.addEventListener(name, onShift, true));
    return () => events.forEach((name) => window.removeEventListener(name, onShift, true));
  }, [selected, transformMode]);

  // Sync TransformControls dragging event to disable OrbitControls while dragging
  // Throttles React state sync during active drag while keeping 60 FPS Three.js transforms!
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !groupObj) return;

    let lastCommit = 0;
    const carPose = { y: 0, pitch: 0, roll: 0 };

    // Cars sit on the 4-wheel road pose (same as driving / parking); other objects on the ground point
    const placeOnGround = (x: number, z: number) => {
      if (spec.category === 'car') {
        computeCarRoadPose(x, z, groupObj.rotation.y, spec.length, spec.width, carPose);
        groupObj.position.set(x, carPose.y, z);
        groupObj.rotation.order = 'YXZ';
        groupObj.rotation.x = carPose.pitch;
        groupObj.rotation.z = carPose.roll;
      } else {
        groupObj.position.set(x, getGroundY(x, z), z);
      }
    };

    const commitTransform = () => {
      const pos = groupObj.position;
      const rotY = groupObj.rotation.y;
      const lim = moveLimits(obj);
      const clampedX = Math.max(lim.X_MIN + 0.5, Math.min(lim.X_MAX - 0.5, pos.x));
      const clampedZ = Math.max(lim.Z_MIN + 0.5, Math.min(lim.Z_MAX - 0.5, pos.z));
      // Commit the exact rounded pose that will be stored, so props and the live group agree
      const roundedX = Math.round(clampedX * 100) / 100;
      const roundedZ = Math.round(clampedZ * 100) / 100;
      placeOnGround(roundedX, roundedZ);
      onUpdate(obj.id, {
        x: roundedX,
        z: roundedZ,
        rotationY: rotY,
      });
    };

    const handleDragging = (event: { value: boolean }) => {
      setGizmoBusy(event.value);
      holdStep(event.value);
      onDraggingChange(event.value);
      if (!event.value) {
        // Let go beside the object it would deselect it
        swallowClick(gl.domElement);
        commitTransform();
        requestShadowMapUpdate(2);
      }
    };

    const handleChange = () => {
      const pos = groupObj.position;
      const lim = moveLimits(obj);
      const clampedX = Math.max(lim.X_MIN + 0.5, Math.min(lim.X_MAX - 0.5, pos.x));
      const clampedZ = Math.max(lim.Z_MIN + 0.5, Math.min(lim.Z_MAX - 0.5, pos.z));
      placeOnGround(clampedX, clampedZ);
      requestShadowMapUpdate(1);
      const now = performance.now();
      if (now - lastCommit >= 34) {
        lastCommit = now;
        commitTransform();
      }
    };

    controls.addEventListener('dragging-changed', handleDragging);
    controls.addEventListener('objectChange', handleChange);
    return () => {
      controls.removeEventListener('dragging-changed', handleDragging);
      controls.removeEventListener('objectChange', handleChange);
    };
  }, [obj.id, selected, transformMode, cameraMode, groupObj, onDraggingChange, onUpdate, gl]);

  // In the planner things are simply dragged; what hangs under the ceiling or on a duct keeps the arrows
  const canGrab = cameraMode !== 'walkthrough' && !inWorkshop && !obj.locked && (obj.kind !== 'installation' || members !== undefined);
  const showGizmo = selected && !members && !obj.locked && cameraMode !== 'walkthrough' && !(canGrab && transformMode === 'translate');
  const size = objectSize(obj);
  const effectiveHeight = size.height;
  // Footprint of the soft contact shadow under equipment (cars bring their own, see CarModel)
  const shadowW = size.width;
  const shadowL = size.length;
  const flatOnFloor = effectiveHeight < 0.08;
  const labelY =
    spec.category === 'car'
      ? effectiveHeight + carElevation + 0.22
      : effectiveHeight + 0.22;
  // In the city the ground comes with its tile: place cars and furniture again once that tile loads
  useSyncExternalStore(subscribeCityGround, () =>
    spec.category === 'car' || !isOnSite(obj.x, obj.z) ? cityGroundStamp(obj.x, obj.z) : 0,
  );
  // Cars rest on the road under their 4 wheels (same pose the driving physics uses)
  const carPose =
    spec.category === 'car'
      ? computeCarRoadPose(obj.x, obj.z, obj.rotationY, spec.length, spec.width, {
          y: 0,
          pitch: 0,
          roll: 0,
        }, obj.y)
      : null;
  const groundY = carPose ? carPose.y : getGroundY(obj.x, obj.z);
  const rampTilt = carPose ?? { pitch: 0, roll: 0 };

  const setGroupRef = React.useCallback(
    (el: THREE.Group | null) => {
      setGroupObj(el);
      if (spec.category === 'car') {
        carGroupRefs.current[obj.id] = el;
      }
    },
    [spec.category, carGroupRefs, obj.id]
  );

  return (
    <>
      <group
        ref={setGroupRef}
        position={[obj.x, groundY, obj.z]}
        rotation={[rampTilt.pitch, obj.rotationY, rampTilt.roll, 'YXZ']}
        // In 3D a drag turns the camera, so there a thing moves only once selected. So does a mat, which fills its whole bay
        onPointerDown={canGrab && (selected || (cameraMode === '2d' && obj.kind !== 'rubber_mat')) ? (e) => grabObject(e, obj, onUpdate, onSelect, onDraggingChange, members) : undefined}
        onClick={(e) => {
          if (cameraMode === 'walkthrough') {
            if (spec.category === 'car' && !isDrivingThisCar) {
              e.stopPropagation();
              onWalkthroughCarClick(obj.id);
            }
            return;
          }
          e.stopPropagation();
          if (inWorkshop) return;
          onSelect(obj.id, e.nativeEvent.shiftKey);
        }}
      >
        {/* Selection highlight border on floor (skip oversized circular ring on full-bay rubber mats, which highlight directly) */}
        {selected && obj.kind !== 'rubber_mat' && obj.kind !== 'installation' && (
          <mesh position={[0, 0.024, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry
              args={[
                Math.hypot(size.width, size.length) * 0.52,
                Math.hypot(size.width, size.length) * 0.56,
                40,
              ]}
            />
            <meshBasicMaterial color="#ffc72e" transparent opacity={0.85} side={THREE.DoubleSide} />
          </mesh>
        )}

        {/* Exact 1:1 3D Model */}
        {spec.category === 'lift' && (
          <LiftModel
            liftId={obj.id}
            carOnLiftHeight={carOnLiftHeight}
            carOnLiftName={carOnLiftName}
            selected={selected}
            controlMode={
              cameraMode === '2d' || isDriving ? null : cameraMode === 'walkthrough' ? 'walkthrough' : 'planner'
            }
            onHoldChange={handleLiftHoldChange}
          />
        )}
        {spec.category === 'car' && (
          <group ref={carSmoothRef}>
            <CarModel
              kind={obj.kind}
              color={preview?.color ?? obj.color}
              paintFinish={preview?.finish ?? barnLook(obj)}
              showOpenDoors={showOpenDoors}
              driverDoorOpen={driverDoorOpen}
              selected={selected}
              liftElevation={carElevation}
              ceilingWarning={carCeilingWarning}
              tuning={obj.tuning}
              roof={obj.roof}
            />
            {obj.barn && <WreckParts kind={obj.kind} find={obj.barn} />}
            {obj.parts && <CarInPieces car={obj} />}
            <EngineBay car={obj} missing={missingEngine(obj)} hoodOpen={(hoodOpen && !isDrivingThisCar) || isLidOff(obj)} />
            {obj.bailiff && <BailiffSticker kind={obj.kind} />}
          </group>
        )}
        {obj.run && <RunModel obj={obj} selected={selected} cameraMode={cameraMode} />}
        {obj.fitting && <FittingModel obj={obj} selected={selected} cameraMode={cameraMode} />}
        {spec.category === 'equipment' && obj.kind !== 'installation' && (obj.customFlag || obj.bannerId
          ? <FlagModel obj={obj} selected={selected} />
          : <ScaledFurniture obj={obj} selected={selected} />)}

        {/* Multiplayer nickname badge above an occupied car (3D, 2D and walkthrough); whoever sits in it does not see it */}
        {!isDrivingThisCar && !isRidingThisCar && (occupant || passengers) && (
          <SpriteLabel
            position={[0, labelY + 0.36, 0]}
            text={occupant ? occupant.nickname : passengers!}
            subtext={!passengers ? obj.label : occupant ? `z pasażerem: ${passengers}` : 'pasażer'}
            variant="object-selected"
            height={0.48}
          />
        )}

        {showDimensions && <DimensionOverlay obj={obj} above={cameraMode === '2d'} />}

        {/* Zero-DOM GPU floating object label */}
        {showLabels &&
          cameraMode !== 'walkthrough' &&
          onLiftId === null &&
          !(showDimensions && cameraMode === '2d' && dimensionsCoverName(obj)) &&
          obj.kind !== 'installation' &&
          !occupant &&
          !passengers &&
          ((!obj.id.startsWith('bay-') &&
            !obj.id.startsWith('office-desk-') &&
            !obj.id.startsWith('halina-eq-') &&
            !obj.id.startsWith('halina-banner-')) ||
            selected) && (
          <SpriteLabel
            position={[0, labelY + 0.14, 0]}
            text={obj.locked ? `🔒 ${shownLabel(obj)}` : shownLabel(obj)}
            variant={selected ? 'object-selected' : 'object'}
            height={selected ? 0.44 : 0.36}
          />
        )}
      </group>

      {/* Soft contact shadow under furniture, racks and other equipment; follows the object while dragged */}
      {spec.category === 'equipment' && !flatOnFloor && (
        <SoftShadow target={groupObj} rx={shadowW * 0.6} rz={shadowL * 0.58} opacity={0.46} />
      )}

      {/* TransformControls Gizmo for XZ translation or Y rotation */}
      {showGizmo && groupObj && (
        <TransformControls
          ref={controlsRef}
          object={groupObj}
          mode={transformMode}
          translationSnap={grid || null}
          size={cameraMode === '2d' ? 0.9 : 0.85}
          showX={transformMode === 'translate'}
          showY={transformMode === 'rotate'}
          showZ={transformMode === 'translate'}
          space="world"
        />
      )}
    </>
  );
});

/** 3D floor-level dimension lines showing distances from selected object to 4 nearest walls */
const SelectedWallDimensionLines: React.FC<{ obj: SceneObject }> = ({ obj }) => {
  const isInsideHall =
    obj.x >= 0 && obj.x <= HALL.LENGTH && obj.z >= 0 && obj.z <= HALL.WIDTH;
  const dists = useMemo(() => computeWallDistances(obj), [obj]);
  if (!isInsideHall) return null;
  const y = 0.04;

  const entries: Array<{
    key: string;
    line: [number, number, number, number];
    val: number;
  }> = [
    { key: 'left', line: dists.lines.left, val: dists.left },
    { key: 'right', line: dists.lines.right, val: dists.right },
    { key: 'top', line: dists.lines.top, val: dists.top },
    { key: 'bottom', line: dists.lines.bottom, val: dists.bottom },
  ];

  return (
    <group>
      {entries.map(({ key, line, val }) => {
        const [x1, z1, x2, z2] = line;
        const mx = (x1 + x2) / 2;
        const mz = (z1 + z2) / 2;
        const color = val < 0 ? '#dc2626' : val < 0.35 ? '#ff9f45' : '#f4f5f3';
        return (
          <group key={key}>
            <Line
              points={[
                [x1, y, z1],
                [x2, y, z2],
              ]}
              color={color}
              lineWidth={2}
              dashed
              dashSize={0.14}
              gapSize={0.08}
            />
            {Math.abs(val) > 0.04 && (
              <Html position={[mx, y + 0.08, mz]} center zIndexRange={[14, 0]} style={{ pointerEvents: 'none' }}>
                <div
                  className="dim-badge"
                  style={{
                    borderColor: val < 0.35 ? color : 'transparent',
                    color: '#f4f5f3',
                    backgroundColor: val < 0 ? '#c8372d' : 'rgba(27, 30, 34, 0.92)',
                  }}
                >
                  {val.toFixed(2)} m
                </div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
};

export const SceneObjects: React.FC<SceneObjectsProps> = React.memo(({
  objects,
  selectedId,
  onSelect,
  onUpdateObject,
  transformMode,
  onDraggingChange,
  showOpenDoors,
  showLabels,
  showDimensions,
  liftCars,
  cameraMode,
  inWorkshop,
  showTurningPath,
  turnDirection,
  turnProgress,
  turnStraightDist,
  openDoorCarIds,
  drivingCarId,
  ridingCarId,
  carOccupants,
  carPassengers,
  onWalkthroughCarClick,
  carGroupRefs,
}) => {
  // Determine which cars are positioned on which lifts
  const liftMap = useMemo(() => {
    const carToLift = new Map<string, string>();
    const liftToCar = new Map<string, SceneObject>();

    for (const [liftId, carId] of liftCars) {
      const car = objects.find((o) => o.id === carId);
      if (!car) continue;
      liftToCar.set(liftId, car);
      carToLift.set(car.id, liftId);
    }
    return { carToLift, liftToCar };
  }, [objects, liftCars]);

  const selectedObj = useMemo(
    () => objects.find((o) => o.id === selectedId) ?? null,
    [objects, selectedId]
  );

  const group = useGroup();
  const members = useMemo(() => objects.filter((o) => group.includes(o.id) && !o.locked), [objects, group]);
  const hiddenLayers = useHiddenLayers();
  const planning = cameraMode !== 'walkthrough';
  const shown = useMemo(() => (planning && hiddenLayers.size > 0 ? objects.filter((o) => !isHidden(o)) : objects), [objects, planning, hiddenLayers]);
  useEffect(() => setSnapObjects(shown), [shown]);

  return (
    <group>
      {cameraMode !== 'walkthrough' && <DragGuides objects={objects} />}
      {cameraMode !== 'walkthrough' && !inWorkshop && <MarqueeTool objects={shown} selectedId={selectedId} onSelect={onSelect} onDraggingChange={onDraggingChange} />}
      {shown.map((obj) => {
        const carOnThisLift = liftMap.liftToCar.get(obj.id) ?? null;

        return (
          <SingleSceneObject
            key={obj.id}
            obj={obj}
            selected={obj.id === selectedId || group.includes(obj.id)}
            members={group.includes(obj.id) ? members : undefined}
            onSelect={onSelect}
            onWalkthroughCarClick={onWalkthroughCarClick}
            onUpdate={onUpdateObject}
            transformMode={transformMode}
            onDraggingChange={onDraggingChange}
            showOpenDoors={showOpenDoors}
            driverDoorOpen={Boolean(openDoorCarIds[obj.id])}
            isDrivingThisCar={drivingCarId === obj.id}
            isRidingThisCar={ridingCarId === obj.id}
            occupant={carOccupants?.[obj.id]}
            passengers={carPassengers?.[obj.id]}
            showLabels={showLabels}
            showDimensions={showDimensions && cameraMode !== 'walkthrough' && obj.kind !== 'installation'}
            onLiftId={liftMap.carToLift.get(obj.id) ?? null}
            carOnLiftHeight={carOnThisLift ? tunedCarHeight(carOnThisLift.kind, carOnThisLift.tuning) : null}
            carOnLiftName={carOnThisLift ? carOnThisLift.label : null}
            cameraMode={cameraMode}
            inWorkshop={inWorkshop}
            isDriving={drivingCarId !== null}
            carGroupRefs={carGroupRefs}
          />
        );
      })}

      {/* Floor measurement lines for selected object */}
      {selectedObj && selectedObj.kind !== 'installation' && cameraMode !== 'walkthrough' && (
        <SelectedWallDimensionLines obj={selectedObj} />
      )}

      {/* Turning / exit trajectory for any selected car (toggled via sidebar checkbox, off by default) */}
      {showTurningPath &&
        selectedObj &&
        CATALOG[selectedObj.kind].category === 'car' &&
        cameraMode !== 'walkthrough' && (
          <TurningPathOverlay
            car={selectedObj}
            allObjects={objects}
            direction={turnDirection}
            progress={turnProgress}
            straightDist={turnStraightDist}
          />
        )}
    </group>
  );
});
