import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Html, Line, TransformControls } from '@react-three/drei';
import {
  CameraMode,
  CATALOG,
  HALL,
  LIFT_SPECS,
  SceneObject,
  TransformMode,
} from '../../types';
import { computeWallDistances, findCarOnLift, YARD } from '../../utils/geometry';
import { CarModel } from './CarModel';
import { LiftModel } from './LiftModel';
import { FurnitureModel } from './FurnitureModel';
import { TurningPathOverlay } from './TurningPathOverlay';
import { TurnDirection } from '../../utils/turningPath';

interface SceneObjectsProps {
  objects: SceneObject[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  transformMode: TransformMode;
  onDraggingChange: (dragging: boolean) => void;
  showOpenDoors: boolean;
  showLabels: boolean;
  liftHeight: number;
  cameraMode: CameraMode;
  showTurningPath: boolean;
  turnDirection: TurnDirection;
  turnProgress: number;
  turnStraightDist: number;
  openDoorCarIds: Record<string, boolean>;
  drivingCarId: string | null;
  onWalkthroughCarClick: (carId: string) => void;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

const SingleSceneObject: React.FC<{
  obj: SceneObject;
  selected: boolean;
  onSelect: (id: string) => void;
  onWalkthroughCarClick: (id: string) => void;
  onUpdate: (id: string, patch: Partial<SceneObject>) => void;
  transformMode: TransformMode;
  onDraggingChange: (dragging: boolean) => void;
  showOpenDoors: boolean;
  driverDoorOpen: boolean;
  isDrivingThisCar: boolean;
  showLabels: boolean;
  liftHeight: number;
  carElevation: number;
  carCeilingWarning: boolean;
  isCarOnLift: boolean;
  carOnLiftHeight: number | null;
  carOnLiftName: string | null;
  cameraMode: CameraMode;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}> = React.memo(({
  obj,
  selected,
  onSelect,
  onWalkthroughCarClick,
  onUpdate,
  transformMode,
  onDraggingChange,
  showOpenDoors,
  driverDoorOpen,
  isDrivingThisCar,
  showLabels,
  liftHeight,
  carElevation,
  carCeilingWarning,
  isCarOnLift,
  carOnLiftHeight,
  carOnLiftName,
  cameraMode,
  carGroupRefs,
}) => {
  const [groupObj, setGroupObj] = useState<THREE.Group | null>(null);
  const controlsRef = useRef<any>(null);
  const spec = CATALOG[obj.kind];

  // Sync TransformControls dragging event to disable OrbitControls while dragging
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !groupObj) return;

    const handleDragging = (event: { value: boolean }) => {
      onDraggingChange(event.value);
    };
    const handleChange = () => {
      const pos = groupObj.position;
      const rotY = groupObj.rotation.y;
      // Keep strictly grounded on Y = 0 and clamped inside hall + exterior Smardzów yard
      const clampedX = Math.max(YARD.X_MIN + 0.5, Math.min(YARD.X_MAX - 0.5, pos.x));
      const clampedZ = Math.max(YARD.Z_MIN + 0.5, Math.min(YARD.Z_MAX - 0.5, pos.z));
      pos.set(clampedX, 0, clampedZ);
      onUpdate(obj.id, {
        x: Math.round(clampedX * 100) / 100,
        z: Math.round(clampedZ * 100) / 100,
        rotationY: rotY,
      });
    };

    controls.addEventListener('dragging-changed', handleDragging);
    controls.addEventListener('objectChange', handleChange);
    return () => {
      controls.removeEventListener('dragging-changed', handleDragging);
      controls.removeEventListener('objectChange', handleChange);
    };
  }, [obj.id, selected, transformMode, cameraMode, groupObj, onDraggingChange, onUpdate]);

  const showGizmo = selected && cameraMode !== 'walkthrough';
  const labelY =
    spec.category === 'car'
      ? spec.height + carElevation + 0.22
      : spec.height + 0.22;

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
        position={[obj.x, 0, obj.z]}
        rotation={[0, obj.rotationY, 0]}
        onClick={(e) => {
          if (cameraMode === 'walkthrough') {
            if (spec.category === 'car' && !isDrivingThisCar) {
              e.stopPropagation();
              onWalkthroughCarClick(obj.id);
            }
            return;
          }
          e.stopPropagation();
          onSelect(obj.id);
        }}
      >
        {/* Selection highlight border on floor (skip oversized circular ring on full-bay rubber mats, which highlight directly) */}
        {selected && obj.kind !== 'rubber_mat' && (
          <mesh position={[0, 0.024, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry
              args={[
                Math.hypot(spec.width, spec.length) * 0.52,
                Math.hypot(spec.width, spec.length) * 0.56,
                40,
              ]}
            />
            <meshBasicMaterial color="#2563eb" transparent opacity={0.85} side={THREE.DoubleSide} />
          </mesh>
        )}

        {/* Exact 1:1 3D Model */}
        {spec.category === 'lift' && (
          <LiftModel
            liftHeight={liftHeight}
            carOnLiftHeight={carOnLiftHeight}
            carOnLiftName={carOnLiftName}
            selected={selected}
          />
        )}
        {spec.category === 'car' && (
          <CarModel
            kind={obj.kind}
            color={obj.color}
            showOpenDoors={showOpenDoors}
            driverDoorOpen={driverDoorOpen}
            selected={selected}
            liftElevation={carElevation}
            ceilingWarning={carCeilingWarning}
          />
        )}
        {spec.category === 'equipment' && (
          <FurnitureModel kind={obj.kind} selected={selected} />
        )}

        {/* Floating object label (hidden in walkthrough, hidden on lifted car, and hidden for bay mats/racks & office desks unless selected) */}
        {showLabels &&
          cameraMode !== 'walkthrough' &&
          !isCarOnLift &&
          ((!obj.id.startsWith('bay-') && !obj.id.startsWith('office-desk-')) || selected) && (
          <Html
            position={[0, labelY, 0]}
            center
            zIndexRange={[12, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className={`obj-label ${selected ? 'selected' : ''}`}>
              {obj.label}
            </div>
          </Html>
        )}
      </group>

      {/* TransformControls Gizmo for XZ translation or Y rotation */}
      {showGizmo && groupObj && (
        <TransformControls
          ref={controlsRef}
          object={groupObj}
          mode={transformMode}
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
        const color = val < 0 ? '#dc2626' : val < 0.35 ? '#d97706' : '#2563eb';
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
                    borderColor: color,
                    color: val < 0 ? '#fecaca' : '#f8fafc',
                    backgroundColor: val < 0 ? 'rgba(185, 28, 28, 0.9)' : 'rgba(15, 23, 42, 0.85)',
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
  liftHeight,
  cameraMode,
  showTurningPath,
  turnDirection,
  turnProgress,
  turnStraightDist,
  openDoorCarIds,
  drivingCarId,
  onWalkthroughCarClick,
  carGroupRefs,
}) => {
  // Determine which cars are positioned on which lifts
  const liftMap = useMemo(() => {
    const carToLift = new Map<string, { liftId: string; warning: boolean }>();
    const liftToCar = new Map<string, SceneObject>();

    for (const obj of objects) {
      if (obj.kind === 'ravaglioli_kps32') {
        const car = findCarOnLift(obj, objects);
        if (car) {
          liftToCar.set(obj.id, car);
          const roofY = liftHeight + CATALOG[car.kind].height;
          const warning = HALL.HEIGHT - roofY < LIFT_SPECS.SAFE_CEILING_MARGIN;
          carToLift.set(car.id, { liftId: obj.id, warning });
        }
      }
    }
    return { carToLift, liftToCar };
  }, [objects, liftHeight]);

  const selectedObj = useMemo(
    () => objects.find((o) => o.id === selectedId) ?? null,
    [objects, selectedId]
  );

  return (
    <group>
      {objects.map((obj) => {
        const liftInfo = liftMap.carToLift.get(obj.id);
        const carOnThisLift = liftMap.liftToCar.get(obj.id) ?? null;

        return (
          <SingleSceneObject
            key={obj.id}
            obj={obj}
            selected={obj.id === selectedId}
            onSelect={onSelect}
            onWalkthroughCarClick={onWalkthroughCarClick}
            onUpdate={onUpdateObject}
            transformMode={transformMode}
            onDraggingChange={onDraggingChange}
            showOpenDoors={showOpenDoors}
            driverDoorOpen={Boolean(openDoorCarIds[obj.id])}
            isDrivingThisCar={drivingCarId === obj.id}
            showLabels={showLabels}
            liftHeight={liftHeight}
            carElevation={liftInfo ? liftHeight : 0}
            carCeilingWarning={liftInfo ? liftInfo.warning : false}
            isCarOnLift={Boolean(liftInfo)}
            carOnLiftHeight={carOnThisLift ? CATALOG[carOnThisLift.kind].height : null}
            carOnLiftName={carOnThisLift ? carOnThisLift.label : null}
            cameraMode={cameraMode}
            carGroupRefs={carGroupRefs}
          />
        );
      })}

      {/* Floor measurement lines for selected object */}
      {selectedObj && cameraMode !== 'walkthrough' && (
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
