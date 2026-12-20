import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  CameraMode,
  CATALOG,
  HALL,
  LIFT_SPECS,
  ObjectKind,
  SceneObject,
  TransformMode,
} from './types';
import { createInitialLayout } from './data/initialLayout';
import { findCarOnLift } from './utils/geometry';
import { TurnDirection } from './utils/turningPath';
import { buildShareableLayoutUrl, parseLayoutFromUrl } from './utils/layoutUrl';
import { DrivingCameraView } from './utils/driftPhysics';
import { Scene, DrivingTelemetry } from './components/Scene';
import { TopBar } from './components/ui/TopBar';
import { Sidebar } from './components/ui/Sidebar';
import { WalkthroughHUD } from './components/ui/WalkthroughHUD';

const STORAGE_KEY = 'planer_hali_3d_layout_v12';

interface SavedPayload {
  version: 1;
  savedAt: string;
  liftHeight: number;
  objects: SceneObject[];
}

function loadSavedInitialState(): {
  objects: SceneObject[];
  liftHeight: number;
  fromUrl: boolean;
} {
  // 1. Check URL query parameter (?layout=...) first for shared layouts
  const fromUrl = parseLayoutFromUrl();
  if (fromUrl) {
    return { ...fromUrl, fromUrl: true };
  }

  // 2. Fallback to localStorage
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedPayload>;
      if (Array.isArray(parsed.objects) && parsed.objects.length > 0) {
        return {
          objects: parsed.objects,
          liftHeight:
            typeof parsed.liftHeight === 'number'
              ? Math.max(0, Math.min(LIFT_SPECS.MAX_LIFT_HEIGHT, parsed.liftHeight))
              : 0,
          fromUrl: false,
        };
      }
    }
  } catch {
    // Fallback to default layout
  }
  return { objects: createInitialLayout(), liftHeight: 0, fromUrl: false };
}

export function App() {
  const initial = useMemo(() => loadSavedInitialState(), []);
  const [objects, setObjects] = useState<SceneObject[]>(initial.objects);
  const [liftHeight, setLiftHeight] = useState<number>(initial.liftHeight);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>('3d');
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showOpenDoors, setShowOpenDoors] = useState<boolean>(false);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [gateOpen, setGateOpen] = useState<boolean>(true);
  const [rayTracing, setRayTracing] = useState<boolean>(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const fpsRef = useRef<HTMLSpanElement>(null);

  const handleToggleGrid = useCallback(() => setShowGrid((v) => !v), []);
  const handleToggleOpenDoors = useCallback(() => setShowOpenDoors((v) => !v), []);
  const handleToggleLabels = useCallback(() => setShowLabels((v) => !v), []);
  const handleToggleGate = useCallback(() => setGateOpen((v) => !v), []);
  const handleToggleRayTracing = useCallback(() => setRayTracing((v) => !v), []);
  const handleToggleSidebar = useCallback(() => setSidebarCollapsed((v) => !v), []);
  const handleToggleTurningPath = useCallback(() => setShowTurningPath((v) => !v), []);
  const handleCameraModeChange = useCallback((mode: CameraMode) => {
    setCameraMode(mode);
    if (mode === 'walkthrough') {
      setSelectedId(null);
    } else {
      setDrivingCarId(null);
      setNearbyCarId(null);
      setOpenDoorCarIds({});
    }
  }, []);
  const handleExitWalkthrough = useCallback(() => {
    setDrivingCarId(null);
    setNearbyCarId(null);
    setOpenDoorCarIds({});
    setCameraMode('3d');
  }, []);
  const [pointerLocked, setPointerLocked] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(
    initial.fromUrl ? 'Wczytano układ z linku URL' : null
  );
  const [showTurningPath, setShowTurningPath] = useState<boolean>(false);
  const [turnDirection, setTurnDirection] = useState<TurnDirection>('right');
  const [turnProgress, setTurnProgress] = useState<number>(0);
  const [turnStraightDist, setTurnStraightDist] = useState<number>(1.4);

  // Walkthrough interactive car states (open door -> enter -> drive -> exit)
  const [openDoorCarIds, setOpenDoorCarIds] = useState<Record<string, boolean>>({});
  const [nearbyCarId, setNearbyCarId] = useState<string | null>(null);
  const [drivingCarId, setDrivingCarId] = useState<string | null>(null);
  const [drivingCameraView, setDrivingCameraView] = useState<DrivingCameraView>('cockpit');
  const [drivingTelemetry, setDrivingTelemetry] = useState<DrivingTelemetry>({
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

  const handleToggleDrivingCamera = useCallback(() => {
    setDrivingCameraView((prev) => (prev === 'cockpit' ? 'chase' : 'cockpit'));
  }, []);

  const handleSelectObject = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (id) {
        const obj = objects.find((o) => o.id === id);
        if (obj && CATALOG[obj.kind].category === 'car') {
          // Default turn direction toward the entry gate (X = 0)
          setTurnDirection(obj.z < HALL.WIDTH / 2 ? 'right' : 'left');
          setTurnProgress(0);
        }
      }
    },
    [objects]
  );

  const showToast = useCallback((msg: string) => {
    setStatusMessage(msg);
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 3200);
    return () => clearTimeout(t);
  }, [statusMessage]);

  // Global keyboard shortcuts (outside walkthrough & text inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (cameraMode === 'walkthrough') return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'g' || e.key === 'G' || e.key === 't' || e.key === 'T') {
        setTransformMode('translate');
      } else if (e.key === 'r' || e.key === 'R') {
        setTransformMode('rotate');
      } else if (e.key === 'Escape') {
        setSelectedId(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        setObjects((prev) => prev.filter((o) => o.id !== selectedId));
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cameraMode, selectedId]);

  const handleUpdateObject = useCallback((id: string, patch: Partial<SceneObject>) => {
    setObjects((prev) => prev.map((obj) => (obj.id === id ? { ...obj, ...patch } : obj)));
  }, []);

  const handleAddObject = useCallback(
    (kind: ObjectKind) => {
      const spec = CATALOG[kind];
      const count = objects.filter((o) => o.kind === kind).length + 1;
      const newObj: SceneObject = {
        id: `${kind}-${Date.now()}`,
        kind,
        label: `${spec.shortName} #${count}`,
        // Spawn cleanly in central corridor so user immediately sees and drags it
        x: 9.8 + ((count * 0.7) % 6),
        z: 7.25,
        rotationY: Math.PI / 2,
        color: spec.defaultColor,
      };
      setObjects((prev) => [...prev, newObj]);
      setSelectedId(newObj.id);
      setTransformMode('translate');
      showToast(`Dodano: ${newObj.label}`);
    },
    [objects, showToast]
  );

  const handleDuplicateObject = useCallback(
    (id: string) => {
      const src = objects.find((o) => o.id === id);
      if (!src) return;
      const dup: SceneObject = {
        ...src,
        id: `${src.kind}-${Date.now()}`,
        label: `${src.label} (kopia)`,
        x: Math.min(HALL.LENGTH - 1, src.x + 1.2),
        z: Math.min(HALL.WIDTH - 1, src.z + 0.5),
      };
      setObjects((prev) => [...prev, dup]);
      setSelectedId(dup.id);
      showToast(`Zduplikowano: ${src.label}`);
    },
    [objects, showToast]
  );

  const handleDeleteObject = useCallback(
    (id: string) => {
      setObjects((prev) => prev.filter((o) => o.id !== id));
      if (selectedId === id) setSelectedId(null);
      showToast('Usunięto obiekt');
    },
    [selectedId, showToast]
  );

  const handlePlaceCarOnLift = useCallback(
    (carId: string) => {
      const lift = objects.find((o) => o.kind === 'ravaglioli_kps32');
      if (!lift) return;
      handleUpdateObject(carId, {
        x: lift.x,
        z: lift.z,
        rotationY: lift.rotationY,
      });
      setSelectedId(carId);
      showToast('Ustawiono auto centralnie na podnośniku');
    },
    [objects, handleUpdateObject, showToast]
  );

  const handleSaveLocal = useCallback(() => {
    const payload: SavedPayload = {
      version: 1,
      savedAt: new Date().toISOString(),
      liftHeight,
      objects,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    showToast('Zapisano układ w localStorage');
  }, [liftHeight, objects, showToast]);

  const handleLoadLocal = useCallback(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      showToast('Brak zapisanego układu w localStorage');
      return;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<SavedPayload>;
      if (!Array.isArray(parsed.objects)) throw new Error('Invalid');
      setObjects(parsed.objects);
      setLiftHeight(typeof parsed.liftHeight === 'number' ? parsed.liftHeight : 0);
      setSelectedId(null);
      showToast('Wczytano układ z localStorage');
    } catch {
      showToast('Błąd odczytu danych z localStorage');
    }
  }, [showToast]);

  const handleExportJson = useCallback(() => {
    const payload: SavedPayload = {
      version: 1,
      savedAt: new Date().toISOString(),
      liftHeight,
      objects,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'planer-hali-uklad.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Wyeksportowano plik planer-hali-uklad.json');
  }, [liftHeight, objects, showToast]);

  const handleImportJson = useCallback(
    (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText) as Partial<SavedPayload>;
        if (!Array.isArray(parsed.objects)) throw new Error('Invalid JSON');
        setObjects(parsed.objects);
        setLiftHeight(typeof parsed.liftHeight === 'number' ? parsed.liftHeight : 0);
        setSelectedId(null);
        showToast('Zaimportowano układ z pliku JSON');
      } catch {
        showToast('Nieprawidłowy format pliku JSON');
      }
    },
    [showToast]
  );

  const handleCopyShareLink = useCallback(async () => {
    const shareUrl = buildShareableLayoutUrl(objects, liftHeight);
    window.history.replaceState(null, '', shareUrl);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Skopiowano link z układem do schowka!');
    } catch {
      // Fallback copy via temporary input for restricted contexts
      const el = document.createElement('textarea');
      el.value = shareUrl;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand('copy');
        showToast('Skopiowano link z układem (zapisano w URL)');
      } catch {
        showToast('Zapisano układ w adresie URL — skopiuj z paska przeglądarki');
      }
      document.body.removeChild(el);
    }
  }, [objects, liftHeight, showToast]);

  const handleResetDefault = useCallback(() => {
    setObjects(createInitialLayout());
    setLiftHeight(0);
    setSelectedId(null);
    // Clear any ?layout=... param from URL
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('layout');
    window.history.replaceState(null, '', cleanUrl.toString());
    showToast('Przywrócono układ domyślny');
  }, [showToast]);

  const handleOpenCarDoor = useCallback((carId: string) => {
    setOpenDoorCarIds((prev) => ({ ...prev, [carId]: true }));
  }, []);

  const handleCloseCarDoor = useCallback((carId: string) => {
    setOpenDoorCarIds((prev) => {
      const next = { ...prev };
      delete next[carId];
      return next;
    });
  }, []);

  const handleEnterCar = useCallback(
    (carId: string) => {
      // Prevent driving a car that is currently raised on the lift
      for (const obj of objects) {
        if (obj.kind === 'ravaglioli_kps32') {
          const onLift = findCarOnLift(obj, objects);
          if (onLift && onLift.id === carId && liftHeight > 0.08) {
            showToast('Opuść podnośnik do 0 m, aby wsiąść i wyjechać autem');
            return;
          }
        }
      }
      setOpenDoorCarIds((prev) => {
        const next = { ...prev };
        delete next[carId];
        return next;
      });
      setDrivingCarId(carId);
    },
    [objects, liftHeight, showToast]
  );

  const handleExitCar = useCallback(() => {
    setDrivingCarId(null);
  }, []);

  const handleWalkthroughCarClick = useCallback(
    (carId: string) => {
      if (drivingCarId || nearbyCarId !== carId) return;
      if (openDoorCarIds[carId]) {
        handleEnterCar(carId);
      } else {
        handleOpenCarDoor(carId);
      }
    },
    [drivingCarId, nearbyCarId, openDoorCarIds, handleEnterCar, handleOpenCarDoor]
  );

  const handleWalkthroughInteractKey = useCallback(() => {
    if (drivingCarId) {
      handleExitCar();
    } else if (nearbyCarId) {
      handleWalkthroughCarClick(nearbyCarId);
    }
  }, [drivingCarId, nearbyCarId, handleExitCar, handleWalkthroughCarClick]);

  const nearbyCar = useMemo(
    () => (nearbyCarId ? objects.find((o) => o.id === nearbyCarId) ?? null : null),
    [nearbyCarId, objects]
  );
  const drivingCar = useMemo(
    () => (drivingCarId ? objects.find((o) => o.id === drivingCarId) ?? null : null),
    [drivingCarId, objects]
  );

  // Global lift ceiling warning status for TopBar
  const { ceilingWarning, ceilingDistCm } = useMemo(() => {
    for (const obj of objects) {
      if (obj.kind === 'ravaglioli_kps32') {
        const car = findCarOnLift(obj, objects);
        if (car) {
          const dist = HALL.HEIGHT - (liftHeight + CATALOG[car.kind].height);
          if (dist < LIFT_SPECS.SAFE_CEILING_MARGIN) {
            return { ceilingWarning: true, ceilingDistCm: Math.round(dist * 100) };
          }
        }
      }
    }
    return { ceilingWarning: false, ceilingDistCm: null };
  }, [objects, liftHeight]);

  return (
    <div className="app-shell">
      <TopBar
        cameraMode={cameraMode}
        onCameraModeChange={handleCameraModeChange}
        transformMode={transformMode}
        onTransformModeChange={setTransformMode}
        hasSelection={selectedId !== null}
        showGrid={showGrid}
        onToggleGrid={handleToggleGrid}
        showOpenDoors={showOpenDoors}
        onToggleOpenDoors={handleToggleOpenDoors}
        showLabels={showLabels}
        onToggleLabels={handleToggleLabels}
        gateOpen={gateOpen}
        onToggleGate={handleToggleGate}
        rayTracing={rayTracing}
        onToggleRayTracing={handleToggleRayTracing}
      />

      <main className="viewport-wrap">
        <div className="fps-badge" title="Płynność animacji (klatki na sekundę)">
          <span ref={fpsRef}>60 FPS</span>
        </div>

        {ceilingWarning && ceilingDistCm !== null && (
          <div className="viewport-ceiling-alert" role="alert">
            <AlertTriangle size={16} />
            <span>
              {ceilingDistCm <= 0
                ? `KOLIZJA Z SUFITEM (${ceilingDistCm} cm)! Obniż podnośnik!`
                : `UWAGA SUFIT 3,70 m! Dystans dachu: ${ceilingDistCm} cm (< 20 cm)`}
            </span>
          </div>
        )}

        <Scene
          objects={objects}
          selectedId={selectedId}
          onSelect={handleSelectObject}
          onUpdateObject={handleUpdateObject}
          cameraMode={cameraMode}
          transformMode={transformMode}
          showGrid={showGrid}
          showOpenDoors={showOpenDoors}
          showLabels={showLabels}
          gateOpen={gateOpen}
          rayTracing={rayTracing}
          liftHeight={liftHeight}
          showTurningPath={showTurningPath}
          turnDirection={turnDirection}
          turnProgress={turnProgress}
          turnStraightDist={turnStraightDist}
          openDoorCarIds={openDoorCarIds}
          drivingCarId={drivingCarId}
          drivingCameraView={drivingCameraView}
          onNearbyCarChange={setNearbyCarId}
          onWalkthroughCarClick={handleWalkthroughCarClick}
          onInteractKey={handleWalkthroughInteractKey}
          onToggleGate={handleToggleGate}
          onToggleDrivingCamera={handleToggleDrivingCamera}
          onDrivingTelemetry={setDrivingTelemetry}
          onPointerLockChange={setPointerLocked}
          fpsRef={fpsRef}
        />

        {cameraMode === 'walkthrough' && (
          <WalkthroughHUD
            locked={pointerLocked}
            gateOpen={gateOpen}
            onToggleGate={handleToggleGate}
            drivingCameraView={drivingCameraView}
            onToggleDrivingCamera={handleToggleDrivingCamera}
            nearbyCar={nearbyCar}
            isNearbyDoorOpen={Boolean(nearbyCar && openDoorCarIds[nearbyCar.id])}
            drivingCar={drivingCar}
            drivingTelemetry={drivingTelemetry}
            onOpenDoor={handleOpenCarDoor}
            onCloseDoor={handleCloseCarDoor}
            onEnterCar={handleEnterCar}
            onExitCar={handleExitCar}
            onExitWalkthrough={handleExitWalkthrough}
          />
        )}

        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={handleToggleSidebar}
          objects={objects}
          selectedId={selectedId}
          onSelect={handleSelectObject}
          onUpdateObject={handleUpdateObject}
          onAddObject={handleAddObject}
          onDuplicateObject={handleDuplicateObject}
          onDeleteObject={handleDeleteObject}
          transformMode={transformMode}
          onTransformModeChange={setTransformMode}
          liftHeight={liftHeight}
          onLiftHeightChange={setLiftHeight}
          onPlaceCarOnLift={handlePlaceCarOnLift}
          showTurningPath={showTurningPath}
          onToggleTurningPath={handleToggleTurningPath}
          turnDirection={turnDirection}
          onTurnDirectionChange={setTurnDirection}
          turnProgress={turnProgress}
          onTurnProgressChange={setTurnProgress}
          turnStraightDist={turnStraightDist}
          onTurnStraightDistChange={setTurnStraightDist}
          onSaveLocal={handleSaveLocal}
          onLoadLocal={handleLoadLocal}
          onResetDefault={handleResetDefault}
          onExportJson={handleExportJson}
          onImportJson={handleImportJson}
          onCopyShareLink={handleCopyShareLink}
          statusMessage={statusMessage}
        />
      </main>
    </div>
  );
}

export default App;
