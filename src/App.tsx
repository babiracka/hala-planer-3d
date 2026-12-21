import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Car, Wrench } from 'lucide-react';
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
import { sanitizeObjectsTuning, tunedCarHeight } from './utils/carTuning';
import { isUiModalOpen } from './utils/uiModal';
import { TurnDirection } from './utils/turningPath';
import { buildShareableLayoutUrl, parseLayoutFromUrl } from './utils/layoutUrl';
import { DrivingCameraView } from './utils/driftPhysics';
import { Scene } from './components/Scene';
import { TopBar } from './components/ui/TopBar';
import { Sidebar } from './components/ui/Sidebar';
import { WalkthroughHUD } from './components/ui/WalkthroughHUD';
import { MultiplayerPanel } from './components/ui/MultiplayerPanel';
import { MobileDrivingControls } from './components/ui/MobileDrivingControls';
import { TuningWorkshop } from './components/ui/TuningWorkshop';
import { useTuningWorkshop } from './components/ui/useTuningWorkshop';
import { detectMobileDevice, useIsMobile } from './utils/mobileControls';
import {
  buildRoomShareUrl,
  CarStatePacket,
  getRoomCodeFromUrl,
  MultiplayerManager,
  MultiplayerPlayer,
  MultiplayerStatus,
  RemoteCarLiveState,
} from './utils/multiplayer';

const STORAGE_KEY = 'planer_hali_3d_layout_v13';
const NICK_STORAGE_KEY = 'planer_hali_mp_nick_v1';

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
          objects: sanitizeObjectsTuning(parsed.objects),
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
  const objectsRef = useRef<SceneObject[]>(objects);
  objectsRef.current = objects;
  const [liftHeight, setLiftHeight] = useState<number>(initial.liftHeight);
  const liftHeightRef = useRef<number>(liftHeight);
  liftHeightRef.current = liftHeight;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>('3d');
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showOpenDoors, setShowOpenDoors] = useState<boolean>(false);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [gateOpen, setGateOpen] = useState<boolean>(true);
  // Default to fast 60 FPS standard mode (no heavy post-fx / planar mirror) for smooth multiplayer
  const [rayTracing, setRayTracing] = useState<boolean>(false);
  const isMobile = useIsMobile();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => detectMobileDevice());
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
      mpManagerRef.current?.claimCar(null);
      setNearbyCarId(null);
      setOpenDoorCarIds({});
    }
  }, []);
  const handleExitWalkthrough = useCallback(() => {
    setDrivingCarId(null);
    mpManagerRef.current?.claimCar(null);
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

  // === PEERJS WEBRTC P2P MULTIPLAYER STATE (up to 8 players, serverless on Vercel) ===
  const initialRoomFromUrl = useMemo(() => getRoomCodeFromUrl() ?? '', []);
  const [mpOpen, setMpOpen] = useState<boolean>(() => Boolean(initialRoomFromUrl));
  const [mpStatus, setMpStatus] = useState<MultiplayerStatus>('disconnected');
  const [mpError, setMpError] = useState<string | null>(null);
  const [mpRoomCode, setMpRoomCode] = useState<string | null>(null);
  const [mpPlayers, setMpPlayers] = useState<MultiplayerPlayer[]>([]);
  const [mpLocalPeerId, setMpLocalPeerId] = useState<string | null>(null);
  const [mpNickname, setMpNickname] = useState<string>(() => {
    try {
      return localStorage.getItem(NICK_STORAGE_KEY) || `Kierowca${Math.floor(10 + Math.random() * 89)}`;
    } catch {
      return 'Kierowca';
    }
  });
  const mpManagerRef = useRef<MultiplayerManager | null>(null);
  const remoteCarStatesRef = useRef<Map<string, RemoteCarLiveState>>(new Map());
  const mpPlayersRef = useRef<MultiplayerPlayer[]>(mpPlayers);
  mpPlayersRef.current = mpPlayers;
  const mpLocalPeerIdRef = useRef<string | null>(mpLocalPeerId);
  mpLocalPeerIdRef.current = mpLocalPeerId;

  const handleMpNicknameChange = useCallback((name: string) => {
    setMpNickname(name);
    try {
      localStorage.setItem(NICK_STORAGE_KEY, name);
    } catch {
      // ignore
    }
  }, []);

  const handleToggleMultiplayer = useCallback(() => setMpOpen((v) => !v), []);

  const handleToggleDrivingCamera = useCallback(() => {
    setDrivingCameraView((prev) => (prev === 'cockpit' ? 'chase' : 'cockpit'));
  }, []);

  const handleSelectObject = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) {
      const obj = objectsRef.current.find((o) => o.id === id);
      if (obj && CATALOG[obj.kind].category === 'car') {
        // Default turn direction toward the entry gate (X = 0)
        setTurnDirection(obj.z < HALL.WIDTH / 2 ? 'right' : 'left');
        setTurnProgress(0);
      }
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setStatusMessage(msg);
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 3200);
    return () => clearTimeout(t);
  }, [statusMessage]);

  // Global keyboard shortcuts (outside walkthrough & text inputs)
  const driveSelectedCarRef = useRef<((carId: string) => void) | null>(null);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (cameraMode === 'walkthrough' || isUiModalOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'g' || e.key === 'G' || e.key === 't' || e.key === 'T') {
        setTransformMode('translate');
      } else if (e.key === 'r' || e.key === 'R') {
        setTransformMode('rotate');
      } else if (e.key === 'Escape') {
        setSelectedId(null);
      } else if ((e.key === 'e' || e.key === 'E') && selectedId) {
        driveSelectedCarRef.current?.(selectedId);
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
      const count = objectsRef.current.filter((o) => o.kind === kind).length + 1;
      const newObj: SceneObject = {
        id: `${kind}-${Date.now()}`,
        kind,
        label: `${spec.shortName} #${count}`,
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
    [showToast]
  );

  const handleDuplicateObject = useCallback(
    (id: string) => {
      const src = objectsRef.current.find((o) => o.id === id);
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
    [showToast]
  );

  const handleDeleteObject = useCallback(
    (id: string) => {
      setObjects((prev) => prev.filter((o) => o.id !== id));
      setSelectedId((prev) => (prev === id ? null : prev));
      showToast('Usunięto obiekt');
    },
    [showToast]
  );

  const handlePlaceCarOnLift = useCallback(
    (carId: string) => {
      const lift = objectsRef.current.find((o) => o.kind === 'ravaglioli_kps32');
      if (!lift) return;
      handleUpdateObject(carId, {
        x: lift.x,
        z: lift.z,
        rotationY: lift.rotationY,
      });
      setSelectedId(carId);
      showToast('Ustawiono auto centralnie na podnośniku');
    },
    [handleUpdateObject, showToast]
  );

  const handleSaveLocal = useCallback(() => {
    const payload: SavedPayload = {
      version: 1,
      savedAt: new Date().toISOString(),
      liftHeight: liftHeightRef.current,
      objects: objectsRef.current,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    showToast('Zapisano układ w localStorage');
  }, [showToast]);

  const handleLoadLocal = useCallback(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      showToast('Brak zapisanego układu w localStorage');
      return;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<SavedPayload>;
      if (!Array.isArray(parsed.objects)) throw new Error('Invalid');
      setObjects(sanitizeObjectsTuning(parsed.objects));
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
      liftHeight: liftHeightRef.current,
      objects: objectsRef.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'planer-hali-uklad.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Wyeksportowano plik planer-hali-uklad.json');
  }, [showToast]);

  const handleImportJson = useCallback(
    (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText) as Partial<SavedPayload>;
        if (!Array.isArray(parsed.objects)) throw new Error('Invalid JSON');
        setObjects(sanitizeObjectsTuning(parsed.objects));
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
    const shareUrl = buildShareableLayoutUrl(objectsRef.current, liftHeightRef.current);
    window.history.replaceState(null, '', shareUrl);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Skopiowano link z układem do schowka!');
    } catch {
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
  }, [showToast]);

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
    (carId: string): boolean => {
      // Block entering a car currently claimed by another multiplayer player
      const otherOccupant = mpPlayersRef.current.find(
        (p) => p.carId === carId && p.peerId !== mpLocalPeerIdRef.current
      );
      if (otherOccupant) {
        showToast(`Auto zajęte przez: ${otherOccupant.nickname}`);
        return false;
      }
      for (const obj of objectsRef.current) {
        if (obj.kind === 'ravaglioli_kps32') {
          const onLift = findCarOnLift(obj, objectsRef.current);
          if (onLift && onLift.id === carId && liftHeightRef.current > 0.08) {
            showToast('Opuść podnośnik do 0 m, aby wsiąść i wyjechać autem');
            return false;
          }
        }
      }
      setOpenDoorCarIds((prev) => {
        const next = { ...prev };
        delete next[carId];
        return next;
      });
      setDrivingCarId(carId);
      mpManagerRef.current?.claimCar(carId);
      return true;
    },
    [showToast]
  );

  // Enter a car directly from the 3D / 2D planner or Multiplayer panel
  const handleDriveSelectedCar = useCallback(
    (carId: string) => {
      const car = objectsRef.current.find((o) => o.id === carId);
      if (!car || CATALOG[car.kind].category !== 'car') return;
      if (!handleEnterCar(carId)) return;
      setNearbyCarId(null);
      setSelectedId(null);
      setCameraMode('walkthrough');
      if (detectMobileDevice()) {
        setMpOpen(false);
        setSidebarCollapsed(true);
        setDrivingCameraView('chase');
        showToast(`Jedziesz: ${car.label}`);
      } else {
        showToast(`Wsiadłeś do: ${car.label} — E aby wysiąść`);
      }
    },
    [handleEnterCar, showToast]
  );
  driveSelectedCarRef.current = handleDriveSelectedCar;

  const handleExitCar = useCallback(() => {
    setDrivingCarId(null);
    mpManagerRef.current?.claimCar(null);
    if (detectMobileDevice()) {
      setMpOpen(true);
    }
  }, []);

  // Initialize PeerJS MultiplayerManager once
  useEffect(() => {
    const manager = new MultiplayerManager({
      onStatusChange: (status, err) => {
        setMpStatus(status);
        setMpError(err ?? null);
        if (status === 'disconnected') {
          remoteCarStatesRef.current.clear();
        }
      },
      onRosterChange: (players, localId, code) => {
        setMpPlayers(players);
        setMpLocalPeerId(localId);
        setMpRoomCode(code);
        // Clean up any remote car entries whose owner no longer claims them
        const activeRemoteCarIds = new Set(
          players.filter((p) => p.peerId !== localId && p.carId).map((p) => p.carId as string)
        );
        for (const cid of Array.from(remoteCarStatesRef.current.keys())) {
          if (!activeRemoteCarIds.has(cid)) {
            remoteCarStatesRef.current.delete(cid);
          }
        }
      },
      onRemoteCarState: (packet: CarStatePacket) => {
        const map = remoteCarStatesRef.current;
        const existing = map.get(packet.carId);
        const now = performance.now();
        if (existing) {
          existing.peerId = packet.peerId;
          existing.targetX = packet.x;
          existing.targetZ = packet.z;
          existing.targetRotY = packet.rotY;
          existing.targetSteer = packet.steer;
          existing.isDrifting = packet.isDrifting;
          existing.rearWheelSlip = packet.rearWheelSlip;
          existing.frontWheelSlip = packet.frontWheelSlip;
          existing.vx = packet.vx;
          existing.vz = packet.vz;
          existing.speed = packet.speed;
          existing.lastUpdateMs = now;
        } else {
          map.set(packet.carId, {
            peerId: packet.peerId,
            carId: packet.carId,
            targetX: packet.x,
            targetZ: packet.z,
            targetRotY: packet.rotY,
            targetSteer: packet.steer,
            interpX: packet.x,
            interpZ: packet.z,
            interpRotY: packet.rotY,
            interpSteer: packet.steer,
            isDrifting: packet.isDrifting,
            rearWheelSlip: packet.rearWheelSlip,
            frontWheelSlip: packet.frontWheelSlip,
            vx: packet.vx,
            vz: packet.vz,
            speed: packet.speed,
            lastUpdateMs: now,
          });
        }
      },
      onRemoteCarReleased: (carId, x, z, rotY) => {
        remoteCarStatesRef.current.delete(carId);
        if (typeof x === 'number' && typeof z === 'number' && typeof rotY === 'number') {
          setObjects((prev) =>
            prev.map((o) =>
              o.id === carId
                ? { ...o, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, rotationY: rotY }
                : o
            )
          );
        }
      },
      onClaimRejected: (carId, ownerNickname) => {
        setDrivingCarId((prev) => (prev === carId ? null : prev));
        showToast(`Auto jest już zajęte przez: ${ownerNickname}`);
      },
    });
    mpManagerRef.current = manager;
    return () => {
      manager.disconnect();
      mpManagerRef.current = null;
    };
  }, [showToast]);

  const handleMpCreateRoom = useCallback(() => {
    mpManagerRef.current?.createRoom(mpNickname);
  }, [mpNickname]);

  const handleMpJoinRoom = useCallback(
    (code: string) => {
      mpManagerRef.current?.joinRoom(code, mpNickname);
    },
    [mpNickname]
  );

  const handleMpLeaveRoom = useCallback(() => {
    mpManagerRef.current?.disconnect();
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('room');
    window.history.replaceState(null, '', cleanUrl.toString());
    showToast('Opuszczono pokój Multiplayer');
  }, [showToast]);

  const handleMpCopyRoomLink = useCallback(async () => {
    if (!mpRoomCode) return;
    const shareUrl = buildRoomShareUrl(mpRoomCode);
    window.history.replaceState(null, '', shareUrl);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(`Skopiowano link do pokoju ${mpRoomCode}!`);
    } catch {
      showToast(`Link pokoju zapisany w pasku adresu (?room=${mpRoomCode})`);
    }
  }, [mpRoomCode, showToast]);

  const handleLocalCarStateSample = useCallback((sample: Omit<CarStatePacket, 'type' | 'peerId'>) => {
    mpManagerRef.current?.sendCarState(sample);
  }, []);

  const allCars = useMemo(
    () => objects.filter((o) => CATALOG[o.kind].category === 'car'),
    [objects]
  );

  const carOccupants = useMemo(() => {
    const map: Record<string, { nickname: string; isLocal: boolean }> = {};
    for (const p of mpPlayers) {
      if (p.carId) {
        map[p.carId] = { nickname: p.nickname, isLocal: p.peerId === mpLocalPeerId };
      }
    }
    return map;
  }, [mpPlayers, mpLocalPeerId]);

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
  const selectedCar = useMemo(() => {
    if (!selectedId || cameraMode === 'walkthrough') return null;
    const obj = objects.find((o) => o.id === selectedId);
    return obj && CATALOG[obj.kind].category === 'car' ? obj : null;
  }, [selectedId, cameraMode, objects]);

  // Global lift ceiling warning status for TopBar
  const { ceilingWarning, ceilingDistCm } = useMemo(() => {
    for (const obj of objects) {
      if (obj.kind === 'ravaglioli_kps32') {
        const car = findCarOnLift(obj, objects);
        if (car) {
          const dist = HALL.HEIGHT - (liftHeight + tunedCarHeight(car.kind, car.tuning));
          if (dist < LIFT_SPECS.SAFE_CEILING_MARGIN) {
            return { ceilingWarning: true, ceilingDistCm: Math.round(dist * 100) };
          }
        }
      }
    }
    return { ceilingWarning: false, ceilingDistCm: null };
  }, [objects, liftHeight]);

  const isMobileDriving = isMobile && cameraMode === 'walkthrough' && Boolean(drivingCar);

  const switchTo3d = useCallback(() => handleCameraModeChange('3d'), [handleCameraModeChange]);
  const clearSelection = useCallback(() => setSelectedId(null), []);
  const workshop = useTuningWorkshop({
    objects,
    liftHeight,
    drivingCarId,
    cameraMode,
    onUpdateObject: handleUpdateObject,
    onSwitchTo3d: switchTo3d,
    onOpen: clearSelection,
    showToast,
  });

  // Give the workshop the whole viewport: fold the sidebar while it is open, restore it after
  const workshopOpen = Boolean(workshop.car);
  useEffect(() => {
    if (!workshopOpen) return;
    let wasCollapsed = false;
    setSidebarCollapsed((prev) => {
      wasCollapsed = prev;
      return true;
    });
    return () => setSidebarCollapsed(wasCollapsed);
  }, [workshopOpen]);

  return (
    <div className={`app-shell ${isMobileDriving ? 'mobile-driving' : ''}`}>
      {!isMobileDriving && (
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
          mpOpen={mpOpen}
          mpPlayerCount={mpPlayers.length}
          mpConnected={mpStatus === 'connected' && mpRoomCode !== null}
          onToggleMultiplayer={handleToggleMultiplayer}
        />
      )}

      <main className="viewport-wrap">
        {!isMobileDriving && (
          <div className="fps-badge" title="Płynność animacji (klatki na sekundę)">
            <span ref={fpsRef}>60 FPS</span>
          </div>
        )}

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

        {workshop.canOpen && !workshop.car && !isMobileDriving && workshop.liftCar && (
          <button
            type="button"
            className="viewport-tuning-cta"
            onClick={workshop.open}
            title="Otwórz warsztat modyfikacji auta na podnośniku (skrót: U)"
          >
            <Wrench size={16} />
            <span>
              Warsztat: <strong>{workshop.liftCar.label}</strong>
            </span>
            <kbd>U</kbd>
          </button>
        )}

        {workshop.car && (
          <TuningWorkshop
            car={workshop.car}
            category={workshop.category}
            onCategoryChange={workshop.setCategory}
            onChange={workshop.updateTuning}
            onClose={workshop.close}
          />
        )}

        {selectedCar && !workshop.car && (
          <button
            type="button"
            className="viewport-drive-cta"
            onClick={() => handleDriveSelectedCar(selectedCar.id)}
            title="Wsiądź do zaznaczonego auta i jedź (skrót: E)"
          >
            <Car size={16} />
            <span>
              Wsiądź i jedź: <strong>{selectedCar.label}</strong>
            </span>
            <kbd>E</kbd>
          </button>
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
          showLabels={showLabels && !workshop.car}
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
          onPointerLockChange={setPointerLocked}
          fpsRef={fpsRef}
          remoteCarStatesRef={remoteCarStatesRef}
          carOccupants={carOccupants}
          onLocalCarStateSample={handleLocalCarStateSample}
          workshopFocus={workshop.focus}
        />

        <MultiplayerPanel
          open={mpOpen}
          isMobile={isMobile}
          onClose={() => setMpOpen(false)}
          status={mpStatus}
          error={mpError}
          roomCode={mpRoomCode}
          initialJoinCode={initialRoomFromUrl}
          nickname={mpNickname}
          onNicknameChange={handleMpNicknameChange}
          players={mpPlayers}
          localPeerId={mpLocalPeerId}
          cars={allCars}
          drivingCarId={drivingCarId}
          onCreateRoom={handleMpCreateRoom}
          onJoinRoom={handleMpJoinRoom}
          onLeaveRoom={handleMpLeaveRoom}
          onCopyRoomLink={handleMpCopyRoomLink}
          onSelectCarToDrive={handleDriveSelectedCar}
          onExitCar={handleExitCar}
        />

        {isMobileDriving && drivingCar && (
          <MobileDrivingControls
            drivingCar={drivingCar}
            drivingCameraView={drivingCameraView}
            onToggleDrivingCamera={handleToggleDrivingCamera}
            gateOpen={gateOpen}
            onToggleGate={handleToggleGate}
            mpPlayerCount={mpPlayers.length}
            mpConnected={mpStatus === 'connected' && mpRoomCode !== null}
            onOpenMultiplayer={() => setMpOpen(true)}
            onExitCar={handleExitCar}
          />
        )}

        {cameraMode === 'walkthrough' && !isMobileDriving && (
          <WalkthroughHUD
            locked={pointerLocked}
            gateOpen={gateOpen}
            onToggleGate={handleToggleGate}
            drivingCameraView={drivingCameraView}
            onToggleDrivingCamera={handleToggleDrivingCamera}
            nearbyCar={nearbyCar}
            isNearbyDoorOpen={Boolean(nearbyCar && openDoorCarIds[nearbyCar.id])}
            drivingCar={drivingCar}
            onOpenDoor={handleOpenCarDoor}
            onCloseDoor={handleCloseCarDoor}
            onEnterCar={handleEnterCar}
            onExitCar={handleExitCar}
            onExitWalkthrough={handleExitWalkthrough}
          />
        )}

        {!isMobileDriving && (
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
            onDriveCar={handleDriveSelectedCar}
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
        )}
      </main>
    </div>
  );
}

export default App;
