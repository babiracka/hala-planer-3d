import { isIntroOwed } from './intro/introSeen';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Move, RotateCw, Wrench } from 'lucide-react';
import {
  CameraMode,
  CATALOG,
  HALL,
  isKartKind,
  LIFT_SPECS,
  ObjectKind,
  SceneObject,
  TransformMode,
} from './types';
import { areTrackKartsDue, createHalinaInitialObjects, createInitialLayout, createKartObjects, withTrackKarts } from './data/initialLayout';
import { getGroundY, moveLimits, YARD } from './utils/geometry';
import { LIFT_LOWERED_MAX, liftOfCar, useLiftOccupancy, type CarPose } from './utils/liftOccupancy';
import {
  attachLiftMotion,
  dropLiftOwnerNotIn,
  getLiftHeight,
  getLiftMotion,
  receiveLiftMotion,
  receiveLiftState,
  releaseLiftButton,
  resetLiftMotion,
  setAllLiftRestHeights,
  setLiftRestHeight,
  withLiveLiftHeights,
} from './utils/liftMotion';
import { getScreenCenterGround } from './utils/renderControl';
import { tunedCarHeight } from './utils/carTuning';
import {
  bringTrailerHome, isOnRemoteAutopilot, isTrailerStill, loadPose, parkCar, receiveRig, resolveTrailer, rig, supersedeTrailer,
  withTrailer, type Pose2D, type TrailerPatch,
} from './utils/trailer';
import { bogdanRuntime } from './utils/bogdanShuttle';
import { TrailerHUD } from './components/ui/TrailerHUD';
import { isUiModalOpen } from './utils/uiModal';
import { TurnDirection } from './utils/turningPath';
import { buildShareableLayoutUrl, parseLayoutFromUrl } from './utils/layoutUrl';
import {
  AUTOSAVE_MP_INTERVAL_MS,
  AUTOSAVE_SOLO_INTERVAL_MS,
  AutosaveEntry,
  buildAutosaveName,
  downloadAutosaveJson,
  loadAutosaves,
  saveAutosaveSnapshot,
  snapshotObjectsForSave,
} from './utils/autosave';
import {
  sanitizeLayoutPayload,
  sanitizeObjects,
  sanitizePose,
  sameExceptPose,
} from './utils/sanitizeLayout';
import {
  applyLayoutEdit,
  diffLayout,
  isEmptyEdit,
  LayoutEdit,
  LayoutState,
  rebaseLocalEdits,
  replaceById,
} from './utils/layoutSync';
import { DrivingCameraView } from './utils/driftPhysics';
import { passengerSeatCount, type Ride } from './utils/carSeats';
import { HIT_MIN_SPEED } from './utils/carHitDetection';
import { Scene } from './components/Scene';
import { TopBar } from './components/ui/TopBar';
import { Sidebar } from './components/ui/Sidebar';
import { createRaceStore, type RaceRoom } from './race/RaceStore';
import { setCatTarget } from './qte/catTheft';
import { ExamCar } from './licence/ExamCar';
import { ExamHud } from './licence/ExamHud';
import { RescueHud } from './qte/RescueHud';
import { ArrestHud } from './police/ArrestHud';
import { PoliceHud } from './police/PoliceHud';
import { MovingHud } from './moving/MovingHud';
import { ZoneHud } from './speedzone/ZoneHud';
import { StuntHud } from './stunts/StuntHud';
import { GhostHud } from './ghost/GhostHud';
import { Phone } from './phone/Phone';
import { resumePhoneFrom, usePhoneOpen } from './phone/phoneStore';
import { requestTeleport } from './travel/teleport';
import { isOnSite } from './city/bounds';
import { clearParkedFor } from './city/parkedCars';
import { HaliniarstwoHud } from './haliniarstwo/HaliniarstwoHud';
import { canPlaceInProperty, itemPrice } from './haliniarstwo/prices';
import { bannerDisplayName, MOTORSPORT_FLAGS } from './haliniarstwo/banners';
import { propertyById, propertyFrontSpot } from './haliniarstwo/properties';
import type { BannerId } from './utils/bannerTextures';
import type { CustomFlagDesign } from './haliniarstwo/flagCreator';
import { setGpsGoal } from './gps/navigation';
import {
  addItemToBackpack,
  canEnterCarByKeys,
  checkWeeklyRent,
  clearJustRentedProperty,
  getGarageDisplayName,
  getHaliniarstwo,
  getHomeProperty,
  isOwnedPackableObject,
  joinCrewAd,
  leaveProperty,
  markStarterChosen,
  registerOwnedCar,
  removeItemFromBackpack,
  rentProperty,
  saveGarageFlag,
  setPreviewProperty,
  stealFlagToBackpack,
  useHaliniarstwo,
  type BackpackItem,
} from './haliniarstwo/store';
import { TramHud } from './tramrace/TramHud';
import { onArrest, reportTheft } from './police/police';
import { AssemblyHud } from './assembly/AssemblyHud';
import { whyNoDrive } from './assembly/state';
import { BarnHud } from './barn/BarnHud';
import { isWreck } from './barn/wreck';
import { BarHud } from './bar/BarHud';
import { HoodHud } from './engineBay/HoodHud';
import { DealerHud } from './dealer/DealerHud';
import { isHot, isTestCar } from './dealer/past';
import { goToJail, policeBlock } from './police/jail';
import { JailHud } from './police/JailHud';
import { CourierHud } from './courier/CourierHud';
import { KukirinHud } from './kukirin/KukirinHud';
import { ScooterHud } from './kukirin/ScooterHud';
import { runScooter } from './utils/interact';
import { MoneyHud } from './economy/MoneyHud';
import { HorseHud } from './horses/HorseHud';
import { RentHud } from './rent/RentHud';
import type { RentRoom } from './rent/useRent';
import { keepRent, withoutRent } from './rent/rentItems';
import { getRent, isHandedOver, isRoundOn, loadSoloRound, rentTravelBlock, setRentObjects } from './rent/rentStore';
import { monthOf } from './rent/rules';
import { closeOrder, quote } from './economy/orders';
import { isAbandoned, isFence, isStolen, stealTarget, stolenId, stolenSince } from './economy/theft';
import { earn, isEconomyOn, pay, zl } from './economy/wallet';
import { COLORS } from './traffic/trafficModels';
import { takeTrafficCar } from './traffic/trafficSim';
import { tankLitres } from './fuel/tanks';
import { atmAt } from './fuel/stations';
import { HALL_ELEVATION } from './utils/geometry';
import { showCityNotice } from './city/cityNotice';
import { localPlayerPose } from './utils/playerPresence';
import { setPoliceRoster } from './police/policeNet';
import { ChameleonHud, ChameleonRoomButton } from './chameleon/ChameleonHud';
import { noteDisguised } from './chameleon/disguise';
import { connectRound, onChameleonError, onChameleonState, ownRoundCar } from './chameleon/round';
import { isRoundCar } from './chameleon/rules';
import { bringCar, useChameleon } from './chameleon/useChameleon';
import { MeetHud } from './meet/MeetHud';
import { EventHud } from './events/EventHud';
import { noteMeetCar, useMeetTitles, withTitle } from './meet/meet';
import { RaceHud, RaceRoomButton } from './race/RaceHud';
import { useSoloRace } from './race/soloRace';
import { TandemHud, TandemRoomButton } from './tandem/TandemHud';
import { connectTandem, onTandemError, onTandemState } from './tandem/tandemStore';
import { sayNoMap, StageEnv, useBlindDriver } from './rally/crew';
import { RallyHud } from './rally/RallyHud';
import { GameMap } from './components/ui/map/GameMap';
import { TravelHud } from './travel/TravelHud';
import { WalkthroughHUD } from './components/ui/WalkthroughHUD';
import { ChatPanel } from './components/ui/ChatPanel';
import { useRoomChat } from './utils/useRoomChat';
import { OnFootControls } from './components/ui/OnFootControls';
import { TrackTimerHUD } from './components/ui/TrackTimerHUD';
import { BogdanShuttleHUD } from './components/ui/BogdanShuttleHUD';
import { F1LeaderboardHUD } from './components/ui/F1LeaderboardHUD';
import { subscribeTrackTimer } from './utils/trackTimer';
import { PoznanHUD } from './components/ui/PoznanHUD';
import { getPoznanTimer, subscribePoznanTimer } from './utils/poznanTimer';
import { knownHalls, loadHallCopy, saveHallCopy } from './utils/halls';
import { parkAwayCarsAtHome, tidyAfterBreak } from './utils/parkHome';
import { noteCarLevel, parkedLevel } from './city/carLevel';
import { CityHud } from './city/CityHud';
import { ActStack } from './components/ui/ActSlot';
import { RoadHud } from './breakdown/RoadHud';
import { VitalsHud } from './vitals/VitalsHud';
import { hasPlaceSource, loadPlace, setLook, withSavedCars } from './travel/resume';
import { ResumeFade, useResume } from './travel/useResume';
import { IntroHud, askIntro } from './intro/IntroHud';
import { useIntro, useIntroOn } from './intro/introStore';
import { SightsHud } from './sights/SightsHud';
import { useVisiting } from './sights/visit';
import { LoadingFade } from './components/SceneWarmup';
import { noteLayoutFuel, onFuelCommit } from './fuel/fuelState';
import { eat } from './needs/needs';
import { getRoomSectorBests, resetRoomSectors, type SectorTimes } from './utils/lapSplits';
import { Playback } from './utils/netPlayback';
import { sanitizeCarLights, sanitizePopups } from './utils/carLights';
import { MultiplayerPanel } from './components/ui/MultiplayerPanel';
import { VoiceHudChip, VoicePanel } from './components/ui/VoicePanel';
import { useVoiceChat } from './utils/useVoiceChat';
import { usePlayerPresence } from './utils/usePlayerPresence';
import { SettingsPanel, StatusLine, type SettingsTab } from './components/ui/SettingsPanel';
import { WheelPanel } from './components/ui/WheelPanel';
import { MobileDrivingControls } from './components/ui/MobileDrivingControls';
import { TuningWorkshop } from './components/ui/TuningWorkshop';
import { PaintShopPanel } from './components/ui/PaintShopPanel';
import { useGamepad, usePadHints } from './utils/gamepad';
import { PhotoMode } from './photo/PhotoMode';
import { usePhotoActive } from './photo/photoState';
import { useTuningWorkshop } from './components/ui/useTuningWorkshop';
import { detectMobileDevice, useIsMobile } from './utils/mobileControls';
import {
  buildRoomShareUrl,
  CarStatePacket,
  sanitizeRemoteEngine,
  getRoomCodeFromUrl,
  MultiplayerManager,
  MultiplayerPlayer,
  MultiplayerStatus,
  RemoteCarLiveState,
  LapStats,
} from './utils/multiplayer';
import { clearAllCarDamage } from './utils/carDamage';
import { attachDamageSync } from './utils/damageSync';
import {
  APP_VERSION,
  clearRoomSession,
  loadRoomLayoutSnapshot,
  loadRoomSession,
  RoomSession,
} from './utils/roomSession';

/** Read before the ghost takes itself out of the address bar */
const openedWithGhost = window.location.hash.length > 1;

/** The gate opens from this far (m, from the middle of the hall) */
const GATE_REACH = 150;

const STORAGE_KEY = 'planer_hali_3d_layout_v13';
const NICK_STORAGE_KEY = 'planer_hali_mp_nick_v1';

interface SavedPayload {
  version: 1;
  savedAt: string;
  /** One height for all lifts in old saves; now 0, each lift has its own */
  liftHeight: number;
  objects: SceneObject[];
}

function loadSavedInitialState(): {
  objects: SceneObject[];
  fromUrl: boolean;
} {
  // 1. Check URL query parameter (?layout=...) first for shared layouts.
  //    The param is stripped from the address bar after mount (see App), so later saves win on reload.
  const fromUrl = sanitizeLayoutPayload(parseLayoutFromUrl());
  if (fromUrl) {
    return { ...fromUrl, objects: bringTrailerHome(parkAwayCarsAtHome(fromUrl.objects)), fromUrl: true };
  }

  // 2. Fallback to localStorage
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = sanitizeLayoutPayload(JSON.parse(raw));
      if (saved && saved.objects.length > 0) {
        // Ensure Bogdan's BMW F11 + trailer and Halina's default objects exist even on older saved layouts
        const hasBogdan = saved.objects.some((o) => o.kind === 'bmw_f11_laweta');
        const hasHalina = saved.objects.some((o) => o.id.startsWith('halina-'));
        let objs = hasBogdan
          ? saved.objects
          : [
              {
                id: 'car-bogdan-f11',
                kind: 'bmw_f11_laweta' as const,
                label: 'Bogdan',
                x: -9.8,
                z: 16.5,
                rotationY: 0,
                color: '#111318',
              },
              ...saved.objects,
            ];
        if (!hasHalina) {
          objs = [...objs, ...createHalinaInitialObjects()];
        }
        // Saved before there were go-karts
        if (!saved.objects.some((o) => isKartKind(o.kind))) objs = [...objs, ...createKartObjects()];
        if (areTrackKartsDue('solo')) objs = withTrackKarts(objs);
        return { ...saved, objects: bringTrailerHome(parkAwayCarsAtHome(objs)), fromUrl: false };
      }
    }
  } catch {
    // Fallback to default layout
  }
  return { objects: createInitialLayout(), fromUrl: false };
}

/** Closing the walkthrough takes the player off the streets: no way home in the rent round, no way out of a chase */
function isPlannerShut(): boolean {
  if (localPlayerPose.mode === 'plan') return false;
  const why = policeBlock() ?? (rentTravelBlock() ? 'W trakcie rundy planer działa tylko przy hali' : null);
  if (why) showCityNotice(why);
  return why !== null;
}
/** Stolen cars are part of the rent round: the planner leaves them where they are */
const isPlannerLocked = (id: string): boolean => isRoundOn() && isStolen(id);

export function App() {
  const initial = useMemo(() => {
    const loaded = loadSavedInitialState();
    // Refreshed: back to where we were. A shared layout is a fresh start
    const place = loaded.fromUrl ? null : loadPlace();
    if (place) loaded.objects = withSavedCars(loaded.objects, place);
    loaded.objects = keepRent(loaded.objects, loadSoloRound());
    setAllLiftRestHeights(loaded.objects);
    return { ...loaded, place };
  }, []);
  const [objects, setObjects] = useState<SceneObject[]>(initial.objects);
  const objectsRef = useRef<SceneObject[]>(objects);
  objectsRef.current = objects;
  /** What stands in the hall, without the bookkeeping of the rent round */
  const hallObjects = useMemo(() => withoutRent(objects), [objects]);
  useEffect(() => setRentObjects(objects), [objects]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>(initial.place || !getHaliniarstwo().starterChosen ? 'walkthrough' : '3d');
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showOpenDoors, setShowOpenDoors] = useState<boolean>(false);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [gateOpen, setGateOpen] = useState<boolean>(true);
  // Default to fast 60 FPS standard mode (no heavy post-fx / planar mirror) for smooth multiplayer
  const [rayTracing, setRayTracing] = useState<boolean>(false);
  const isMobile = useIsMobile();
  const [raceStore] = useState(createRaceStore);
  const [mapOpen, setMapOpen] = useState<boolean | 'race'>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => detectMobileDevice());
  const [requestedSidebarTab, setRequestedSidebarTab] = useState<{ tab: 'garage'; seq: number } | null>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);

  const handleToggleGrid = useCallback(() => setShowGrid((v) => !v), []);
  const handleToggleOpenDoors = useCallback(() => setShowOpenDoors((v) => !v), []);
  const handleToggleLabels = useCallback(() => setShowLabels((v) => !v), []);
  const handleToggleGate = useCallback(() => {
    const { mode, x, z } = localPlayerPose;
    const home = getHomeProperty();
    const nearMain = Math.hypot(x - HALL.LENGTH / 2, z - HALL.WIDTH / 2) <= GATE_REACH;
    const nearHome = Math.hypot(x - home.x, z - home.z) <= GATE_REACH + Math.max(home.length, home.width);
    if (mode !== 'plan' && !nearMain && !nearHome) {
      return setStatusMessage('Za daleko od hali, żeby ruszyć bramę');
    }
    setGateOpen((v) => !v);
  }, []);
  const handleToggleRayTracing = useCallback(() => setRayTracing((v) => !v), []);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('world');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const handleToggleSettings = useCallback(() => setSettingsOpen((v) => !v), []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  const handleToggleSidebar = useCallback(() => setSidebarCollapsed((v) => !v), []);
  const handleToggleTurningPath = useCallback(() => setShowTurningPath((v) => !v), []);
  const handleCameraModeChange = useCallback((mode: CameraMode) => {
    if (mode !== 'walkthrough' && isPlannerShut()) return;
    if (mode === 'walkthrough' && getHaliniarstwo().previewPropertyId) {
      setPreviewProperty(null);
    }
    setCameraMode(mode);
    if (mode === 'walkthrough') {
      setSelectedId(null);
    } else {
      setDrivingCarId(null);
      mpManagerRef.current?.claimCar(null); // also a passenger's seat
      setNearbyCarId(null);
      setOpenDoorCarIds({});
    }
  }, []);
  const [pointerLocked, setPointerLocked] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(
    initial.fromUrl ? 'Wczytano układ z linku' : null
  );
  const [showTurningPath, setShowTurningPath] = useState<boolean>(false);
  const [turnDirection, setTurnDirection] = useState<TurnDirection>('right');
  const [turnProgress, setTurnProgress] = useState<number>(0);
  const [turnStraightDist, setTurnStraightDist] = useState<number>(1.4);

  // Walkthrough interactive car states (open door -> enter -> drive -> exit)
  const [openDoorCarIds, setOpenDoorCarIds] = useState<Record<string, boolean>>({});
  const [nearbyCarId, setNearbyCarId] = useState<string | null>(null);
  const [drivingCarId, setDrivingCarId] = useState<string | null>(null);
  const [nearbySofaId, setNearbySofaId] = useState<string | null>(null);
  const [sittingSofaId, setSittingSofaId] = useState<string | null>(null);
  const [kebabsRemaining, setKebabsRemaining] = useState<number>(3);
  const [eatKebabSeq, setEatKebabSeq] = useState<number>(0);
  const [drivingCameraView, setDrivingCameraView] = useState<DrivingCameraView>(() =>
    initial.place?.view ?? (detectMobileDevice() ? 'chase' : 'cockpit')
  );

  // === PEERJS WEBRTC P2P MULTIPLAYER STATE (up to 16 players, serverless on Vercel) ===
  const initialRoomFromUrl = useMemo(() => getRoomCodeFromUrl() ?? '', []);
  // Room this tab was in before a reload: rejoined automatically (an invite to another room wins)
  const resumeRoomSessionRef = useRef<RoomSession | null | undefined>(undefined);
  if (resumeRoomSessionRef.current === undefined) {
    const session = loadRoomSession();
    if (session && initialRoomFromUrl && initialRoomFromUrl !== session.roomCode) {
      clearRoomSession();
      resumeRoomSessionRef.current = null;
    } else {
      resumeRoomSessionRef.current = session;
    }
  }
  // Somebody put back where they were (often at the wheel) goes on playing
  const [mpOpen, setMpOpen] = useState<boolean>(
    () => (Boolean(initialRoomFromUrl) || Boolean(resumeRoomSessionRef.current)) && !initial.place
  );
  const [mpStatus, setMpStatus] = useState<MultiplayerStatus>('disconnected');
  // The panel is the only place that says what went wrong
  useEffect(() => { if (mpStatus === 'error') setMpOpen(true); }, [mpStatus]);
  // The list changes only when we get into a hall or fail to
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mpHalls = useMemo(knownHalls, [mpStatus]);
  const [mpError, setMpError] = useState<string | null>(null);
  // Progress notice while reconnecting ("Host się przeładowuje, czekam…")
  const [mpNotice, setMpNotice] = useState<string | null>(null);
  const [mpRoomCode, setMpRoomCode] = useState<string | null>(null);
  // Own code that turned out to be taken: the panel offers joining that room instead
  const [mpTakenCode, setMpTakenCode] = useState<string | null>(null);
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
  // Pose of the car we are driving (30 Hz sample from Scene). Kept after getting out until the
  // exit pose is committed to `objects`, so the car never flashes back to where it was entered.
  const localCarPoseRef = useRef<({ carId: string } & CarPose) | null>(null);
  const getLiveCarPose = useCallback((carId: string): CarPose | null => {
    const local = localCarPoseRef.current;
    if (local?.carId === carId) return local;
    const remote = remoteCarStatesRef.current.get(carId);
    if (remote) return { x: remote.targetX, z: remote.targetZ, rotY: remote.targetRotY };
    // Strapped onto the trailer: wherever that is
    return rig.exists && rig.load === carId ? loadPose() : null;
  }, []);
  /** Getting into a car from a list is a jump to it: in the rent round the way back to the hall has to be driven */
  const isTooFarToEnter = useCallback((carId: string): boolean => {
    const block = localPlayerPose.mode === 'plan' ? null : rentTravelBlock();
    const at = getLiveCarPose(carId) ?? objectsRef.current.find((o) => o.id === carId);
    if (!block || !at || Math.hypot(at.x - localPlayerPose.x, at.z - localPlayerPose.z) < 10) return false;
    showCityNotice(block);
    return true;
  }, [getLiveCarPose]);
  const liftCars = useLiftOccupancy(objects, getLiveCarPose);
  const liftCarsRef = useRef(liftCars);
  liftCarsRef.current = liftCars;
  // Our seat as a passenger is whatever the host says in the roster. Not while the room is being rejoined:
  // a reloaded host has forgotten it. Same object until the seat changes (laps also update the roster).
  const rosterRide = mpStatus === 'connected' ? mpPlayers.find((p) => p.peerId === mpLocalPeerId)?.ride : null;
  const rideCarId = rosterRide && objects.some((o) => o.id === rosterRide.carId) ? rosterRide.carId : null;
  const rideSeat = rosterRide?.seat ?? 0;
  const ride = useMemo<Ride | null>(
    () => (rideCarId ? { carId: rideCarId, seat: rideSeat } : null),
    [rideCarId, rideSeat]
  );
  const rideCarIdRef = useRef(rideCarId);
  rideCarIdRef.current = rideCarId;
  const seatedCarId = drivingCarId ?? rideCarId;
  // Got in from the planner or the multiplayer panel
  useEffect(() => {
    if (!ride) return;
    setSelectedId(null);
    setNearbyCarId(null);
    setCameraMode('walkthrough');
  }, [ride]);
  // Somebody removed the car we ride in: the host must not keep the seat for us
  const rosterRideCarId = rosterRide?.carId ?? null;
  useEffect(() => {
    if (!rosterRideCarId || rideCarId || awaitingRoomLayoutRef.current) return;
    mpManagerRef.current?.claimCar(null);
    setStatusMessage('Auto, którym jechałeś, zostało usunięte z hali');
  }, [rosterRideCarId, rideCarId]);
  const mpPlayersRef = useRef<MultiplayerPlayer[]>(mpPlayers);
  mpPlayersRef.current = mpPlayers;
  const mpLocalPeerIdRef = useRef<string | null>(mpLocalPeerId);
  mpLocalPeerIdRef.current = mpLocalPeerId;
  // Last layout this player knows the room has (last received or last sent). Local state that
  // differs from it is an unsent edit. null = not in a room.
  const syncBaselineRef = useRef<LayoutState | null>(null);
  // Guest: edits sent to the host but not yet included in a layout it published. They are
  // re-applied on top of every received layout until acknowledged, so nothing rolls back.
  const pendingEditsRef = useRef<Array<{ seq: number; edit: LayoutEdit }>>([]);
  // Guest who just joined: the first layout from the host replaces ours entirely
  const awaitingRoomLayoutRef = useRef(false);
  // We are the first in a permanent hall after a break: its first layout is to be tidied up
  const hallAwayRef = useRef(false);
  /** Code of the permanent hall we have just entered, until its first layout is here */
  const hallEnteredRef = useRef<string | null>(null);
  const mpConnectingRef = useRef(false);
  const savePlaceRef = useRef(() => {});
  const joinTimeoutRef = useRef<number | null>(null);
  // Plain functions over refs and state setters: stable enough for the manager's callbacks
  function clearJoinTimeout() {
    if (joinTimeoutRef.current !== null) {
      window.clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }
  }
  // A join that got connected must receive the room's layout soon, or it is given up
  function startJoinTimeout() {
    clearJoinTimeout();
    joinTimeoutRef.current = window.setTimeout(() => {
      joinTimeoutRef.current = null;
      if (awaitingRoomLayoutRef.current) abortJoin('Host nie odpowiada: nie udało się dołączyć do pokoju');
    }, 15000);
  }
  // Guest lost the host (or is rejoining after its own reload): the host's layout will replace ours
  // once it's back, so local edits made meanwhile are dropped rather than merged.
  function beginRoomResync() {
    if (!awaitingRoomLayoutRef.current) savePlaceRef.current();
    clearJoinTimeout(); // the manager has its own, longer deadline while reconnecting
    awaitingRoomLayoutRef.current = true;
    pendingEditsRef.current = [];
    unsentSinceRef.current = null;
    // Out of the passenger's seat too, for the same reason as below
    setMpPlayers((prev) => (prev.some((p) => p.ride) ? prev.map((p) => ({ ...p, ride: null })) : prev));
    if (drivingCarIdRef.current) {
      // The host forgets who drives what when it reloads: step out. Our exit pose stays local
      // (nothing is sent while awaiting the room's layout), then the room's pose wins.
      drivingCarIdRef.current = null;
      setDrivingCarId(null);
    }
  }
  // Ends a join attempt that can't complete, keeping the reason visible in the panel
  function abortJoin(reason: string) {
    if (!awaitingRoomLayoutRef.current) return;
    mpManagerRef.current?.disconnect(); // resets the join state via the empty roster
    setMpStatus('error');
    setMpError(reason);
  }
  // When the oldest unsent local edit was made (caps the debounce, see the publish effect)
  const unsentSinceRef = useRef<number | null>(null);
  const drivingCarIdRef = useRef<string | null>(null);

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

  // A shared ?layout=... link is a one-time import: drop it from the address bar so that
  // a later "Zapisz" + reload brings back the user's own save, not the shared layout.
  useEffect(() => {
    if (!initial.fromUrl) return;
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('layout');
    window.history.replaceState(null, '', cleanUrl.toString());
  }, [initial.fromUrl]);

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
      } else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && selectedId) {
        driveSelectedCarRef.current?.(selectedId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        if (isPlannerLocked(selectedId)) return;
        setObjects((prev) => prev.filter((o) => o.id !== selectedId));
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cameraMode, selectedId]);

  /** Several edits in one tick build on each other, and what they computed is known at once */
  const editObjects = useCallback((edit: (prev: SceneObject[]) => SceneObject[]): SceneObject[] => {
    const next = edit(objectsRef.current);
    objectsRef.current = next;
    setObjects(next);
    return next;
  }, []);

  const handleUpdateObject = useCallback((id: string, patch: Partial<SceneObject>) => {
    const driven = localCarPoseRef.current?.carId === id;
    if ((patch.x !== undefined || patch.rotationY !== undefined) && localPlayerPose.mode === 'plan' && !driven && isPlannerLocked(id)) return;
    if (patch.x !== undefined && driven) {
      localCarPoseRef.current = null; // `objects` has the real pose from now on
    }
    editObjects((prev) => {
      // Somebody moves the car off the trailer
      const taken = patch.x !== undefined && resolveTrailer(prev)?.load === id ? withTrailer(prev, { load: null }) : prev;
      return taken.map((obj) => (obj.id === id ? { ...obj, ...patch } : obj));
    });
  }, [editObjects]);

  // Fuel of the car driven here: written down now and then, taken over from the previous driver
  useEffect(() => onFuelCommit((carId, fuel) => handleUpdateObject(carId, { fuel })), [handleUpdateObject]);
  useEffect(() => noteLayoutFuel(objects), [objects]);

  const handleTrailerChange = useCallback(
    (patch: TrailerPatch, cars?: ReadonlyArray<{ id: string } & Pose2D>) => editObjects((prev) => withTrailer(prev, patch, cars)),
    [editObjects]
  );

  const handleParkCar = useCallback((carId: string, pose: Pose2D) => {
    if (localCarPoseRef.current?.carId === carId) localCarPoseRef.current = null;
    const next = editObjects((prev) => parkCar(prev, carId, pose));
    if (resolveTrailer(next)?.load === carId) showToast('Auto zabezpieczone na lawecie');
  }, [editObjects, showToast]);

  const hali = useHaliniarstwo();

  /** Remove local player's owned furniture/flags/lifts from the scene so they return to Backpack */
  const packOwnedItems = useCallback((): SceneObject[] => {
    const owned = objectsRef.current.filter(isOwnedPackableObject);
    if (owned.length > 0) {
      const ids = new Set(owned.map((o) => o.id));
      setObjects((prev) => prev.filter((o) => !ids.has(o.id)));
    }
    return owned;
  }, []);

  // Weekly rent check (Sunday 20:00 real-time calendar week)
  useEffect(() => {
    checkWeeklyRent(packOwnedItems);
    const timer = window.setInterval(() => checkWeeklyRent(packOwnedItems), 30_000);
    return () => window.clearInterval(timer);
  }, [packOwnedItems]);

  /** Place/move the real drivable shared Bogdan + car trailer (`bmw_f11_laweta`) outside the rented hall */
  const syncHallBogdan = useCallback((propertyId: string) => {
    const prop = propertyById(propertyId);
    if (!prop || !prop.hasChillAndBogdan) return;
    const spot = prop.isMainHall
      ? { x: -9.8, z: 16.5, rotY: 0 }
      : propertyFrontSpot(prop, 7.2, prop.width * 0.28);
    const gy = isOnSite(spot.x, spot.z) ? undefined : getGroundY(spot.x, spot.z);
    setObjects((prev) => {
      const idx = prev.findIndex((o) => o.kind === 'bmw_f11_laweta');
      if (idx >= 0) {
        return prev.map((o, i) =>
          i === idx
            ? {
                ...o,
                label: 'Bogdan – Laweta',
                x: spot.x,
                z: spot.z,
                y: gy,
                rotationY: spot.rotY,
                ownerId: undefined, // shared property of everyone renting this hall
                keyAccess: 'crew',
                propertyId: prop.id,
                trailer: undefined, // trailer re-hitches cleanly behind Bogdan at the new hall
              }
            : o,
        );
      }
      return [
        ...prev,
        {
          id: `hall-bogdan-${prop.id}`,
          kind: 'bmw_f11_laweta',
          label: 'Bogdan – Laweta',
          x: spot.x,
          z: spot.z,
          y: gy,
          rotationY: spot.rotY,
          color: '#111318',
          keyAccess: 'crew',
          propertyId: prop.id,
        },
      ];
    });
  }, []);

  // Keep Bogdan's real tow truck parked outside our rented hall when the game loads with a non-main hall
  useEffect(() => {
    const home = propertyById(hali.homePropertyId);
    if (home && home.hasChillAndBogdan && !home.isMainHall) {
      syncHallBogdan(home.id);
    }
  }, [hali.homePropertyId, syncHallBogdan]);

  const handleRentProperty = useCallback(
    (propertyId: string, crew?: string[]) => {
      const res = rentProperty(propertyId, crew, packOwnedItems);
      if (res.ok) syncHallBogdan(propertyId);
      return res;
    },
    [packOwnedItems, syncHallBogdan],
  );
  const handleJoinCrewAd = useCallback(
    (adId: string) => {
      const res = joinCrewAd(adId, packOwnedItems);
      if (res.ok) syncHallBogdan(getHaliniarstwo().homePropertyId);
      return res;
    },
    [packOwnedItems, syncHallBogdan],
  );
  const handleLeaveProperty = useCallback(
    () => leaveProperty(packOwnedItems),
    [packOwnedItems],
  );

  const handlePreviewProperty = useCallback((propertyId: string) => {
    setPreviewProperty(propertyId);
    setCameraMode('3d');
    setSelectedId(null);
  }, []);

  const handleOpenFlagCreator = useCallback(() => {
    setPreviewProperty(null);
    setCameraMode('3d');
    setSidebarCollapsed(false);
    setRequestedSidebarTab((prev) => ({ tab: 'garage', seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleExitPreview = useCallback(() => {
    setPreviewProperty(null);
    setCameraMode('walkthrough');
  }, []);

  const handleStealSceneFlag = useCallback(
    (flagObj: SceneObject) => {
      const res = stealFlagToBackpack(flagObj.label, {
        color: flagObj.color,
        bannerId: flagObj.bannerId,
      });
      if (res.ok) {
        setObjects((prev) => prev.filter((o) => o.id !== flagObj.id));
      }
      showToast(res.message);
    },
    [showToast],
  );

  const handleBuyMotorsportFlag = useCallback(
    (bannerId: BannerId) => {
      const price = itemPrice('halina_banner');
      const name = bannerDisplayName(bannerId);
      if (isEconomyOn() && price > 0 && !pay(price, `Zakup: ${name}`)) {
        showToast(`Za mało pieniędzy! Potrzebujesz ${zl(price)}.`);
        return;
      }
      const info = MOTORSPORT_FLAGS.find((f) => f.id === bannerId);
      addItemToBackpack({
        kind: 'halina_banner',
        label: name,
        color: info?.accent ?? '#ef4444',
        bannerId,
      });
      showToast(`Kupiono: ${name} (${zl(price)}) — trafiła do Plecaka!`);
    },
    [showToast],
  );

  const handleAddObject = useCallback(
    (kind: ObjectKind) => {
      const spec = CATALOG[kind];
      const price = itemPrice(kind);
      if (isEconomyOn() && price > 0 && !pay(price, `Zakup: ${spec.shortName}`)) {
        showToast(`Za mało pieniędzy! Potrzebujesz ${zl(price)}.`);
        return;
      }
      const currentHali = getHaliniarstwo();
      const home = getHomeProperty();
      // Furniture, flags, and lifts go into the Backpack ("Plecak") to be placed in your hall/blaszak
      if (spec.category !== 'car') {
        addItemToBackpack({
          kind,
          label: spec.shortName,
          color: spec.defaultColor,
        });
        showToast(`Kupiono: ${spec.shortName} (${zl(price)}) — trafiło do Plecaka!`);
        return;
      }
      const count = objectsRef.current.filter((o) => o.kind === kind).length + 1;
      const center = getScreenCenterGround();
      const homePad = Math.max(home.length, home.width) * 0.55 + 6;
      const centerNearHome = Math.hypot(center.x - home.x, center.z - home.z) <= homePad;
      const spawnX = home.isMainHall
        ? Math.round(Math.max(YARD.X_MIN + 2, Math.min(YARD.X_MAX - 2, center.x)) * 20) / 20
        : Math.round((centerNearHome ? center.x : home.x) * 20) / 20;
      const spawnZ = home.isMainHall
        ? Math.round(Math.max(YARD.Z_MIN + 2, Math.min(YARD.Z_MAX - 2, center.z)) * 20) / 20
        : Math.round((centerNearHome ? center.z : home.z) * 20) / 20;
      const newObj: SceneObject = {
        id: `${kind}-${Date.now()}`,
        kind,
        label: `${spec.shortName} #${count}`,
        x: spawnX,
        z: spawnZ,
        rotationY: home.isMainHall ? Math.PI / 2 : home.rotationY,
        color: spec.defaultColor,
        ownerId: currentHali.playerId,
        keyAccess: 'crew',
        propertyId: home.id,
      };
      registerOwnedCar(newObj.id, 'crew');
      setObjects((prev) => [...prev, newObj]);
      setSelectedId(newObj.id);
      setTransformMode('translate');
      showToast(`Kupiono auto: ${newObj.label} (${zl(price)})`);
    },
    [showToast]
  );

  const handleSaveGarageFlag = useCallback(
    (propertyId: string, design: CustomFlagDesign) => {
      const saved = saveGarageFlag(propertyId, design);
      const label = `Flaga garażu: ${saved.text.trim() || 'HALA'}`;
      // For the main Smardzów hall, also hang/update 1 copy directly on the hall wall!
      // (All other halls & blaszaki automatically render the wall flag in WorldProperties.tsx)
      if (propertyId === 'hala-smardzow-main') {
        const wallFlagId = `garage-wall-flag-${propertyId}`;
        const currentHali = getHaliniarstwo();
        setObjects((prev) => {
          const exists = prev.some((o) => o.id === wallFlagId);
          if (exists) {
            return prev.map((o) =>
              o.id === wallFlagId ? { ...o, label, color: saved.bgColor, customFlag: saved } : o,
            );
          }
          return [
            ...prev,
            {
              id: wallFlagId,
              kind: 'halina_banner',
              label,
              x: 7.05,
              z: 2.8,
              rotationY: Math.PI / 2,
              color: saved.bgColor,
              ownerId: currentHali.playerId,
              propertyId,
              customFlag: saved,
            },
          ];
        });
      }
      showToast('Zapisano flagę garażu! 1 szt. trafiła do Plecaka, 1 wisi na ścianie, dodatkowe dostępne w „Kup”.');
    },
    [showToast],
  );

  const handleBuyCustomGarageFlag = useCallback(
    (design: CustomFlagDesign) => {
      const price = itemPrice('halina_banner');
      if (isEconomyOn() && price > 0 && !pay(price, `Zakup: Flaga ${design.text || 'garażu'}`)) {
        showToast(`Za mało pieniędzy! Potrzebujesz ${zl(price)}.`);
        return;
      }
      addItemToBackpack({
        kind: 'halina_banner',
        label: `Flaga garażu: ${design.text.trim() || 'HALA'}`,
        color: design.bgColor,
        customFlag: design,
      });
      showToast(`Kupiono flagę garażu (${zl(price)}) — trafiła do Plecaka!`);
    },
    [showToast],
  );

  const handlePlaceBackpackItem = useCallback(
    (item: BackpackItem) => {
      const currentHali = getHaliniarstwo();
      const home = getHomeProperty();
      const check = canPlaceInProperty(item.kind, home.kind);
      if (!check.ok) {
        showToast(check.reason ?? 'Nie możesz tu tego postawić');
        return;
      }
      const removed = removeItemFromBackpack(item.id);
      if (!removed) return;
      const center = getScreenCenterGround();
      const homePad = Math.max(home.length, home.width) * 0.48;
      const centerNearHome = Math.hypot(center.x - home.x, center.z - home.z) <= homePad;
      const spawnX = home.isMainHall
        ? Math.round(Math.max(YARD.X_MIN + 2, Math.min(YARD.X_MAX - 2, center.x)) * 20) / 20
        : Math.round((centerNearHome ? center.x : home.x) * 20) / 20;
      const spawnZ = home.isMainHall
        ? Math.round(Math.max(YARD.Z_MIN + 2, Math.min(YARD.Z_MAX - 2, center.z)) * 20) / 20
        : Math.round((centerNearHome ? center.z : home.z) * 20) / 20;
      const newObj: SceneObject = {
        id: `${item.kind}-${Date.now()}`,
        kind: item.kind,
        label: item.label,
        x: spawnX,
        z: spawnZ,
        rotationY: home.isMainHall ? Math.PI / 2 : home.rotationY,
        color: item.color ?? CATALOG[item.kind].defaultColor,
        ownerId: currentHali.playerId,
        propertyId: home.id,
        ...(item.customFlag ? { customFlag: item.customFlag } : {}),
        ...(item.bannerId ? { bannerId: item.bannerId } : {}),
      };
      setObjects((prev) => [...prev, newObj]);
      setSelectedId(newObj.id);
      setTransformMode('translate');
      showToast(`Postawiono z Plecaka: ${newObj.label}`);
    },
    [showToast]
  );

  const handleDuplicateObject = useCallback(
    (id: string) => {
      const src = objectsRef.current.find((o) => o.id === id);
      if (!src) return;
      const lim = moveLimits(src);
      const dup: SceneObject = {
        ...src,
        id: `${src.kind}-${Date.now()}`,
        label: `${src.label} (kopia)`,
        x: Math.min(lim.X_MAX - 1, src.x + 1.2),
        z: Math.min(lim.Z_MAX - 1, src.z + 0.5),
      };
      delete dup.trailer; // there is only one
      delete dup.liftHeight; // a new lift starts at the floor
      delete dup.past; // only one was paid for
      delete dup.barn; // only one was found
      delete dup.parts; // what lies on the floor belongs to the first one
      setObjects((prev) => [...prev, dup]);
      setSelectedId(dup.id);
      showToast(`Zduplikowano: ${src.label}`);
    },
    [showToast]
  );

  const handleDeleteObject = useCallback(
    (id: string) => {
      if (isPlannerLocked(id)) return showToast('W trakcie rundy kradzionych aut nie da się ruszyć w planerze');
      setObjects((prev) => prev.filter((o) => o.id !== id));
      setSelectedId((prev) => (prev === id ? null : prev));
      showToast('Usunięto obiekt');
    },
    [showToast]
  );

  const handlePlaceCarOnLift = useCallback(
    (carId: string, preferredLiftId?: string) => {
      const free = objectsRef.current.filter(
        (o) => o.kind === 'ravaglioli_kps32' && (liftCarsRef.current.get(o.id) ?? carId) === carId
      );
      const lift = free.find((o) => o.id === preferredLiftId) ?? free[0];
      if (!lift) {
        showToast('Wszystkie podnośniki są zajęte');
        return;
      }
      const trailer = resolveTrailer(objectsRef.current);
      if (trailer?.hitch === carId) {
        handleTrailerChange({ hitch: null, x: trailer.x, z: trailer.z, rotY: trailer.rotY });
      }
      handleUpdateObject(carId, {
        x: lift.x,
        z: lift.z,
        rotationY: lift.rotationY,
      });
      setSelectedId(carId);
      showToast(`Ustawiono auto centralnie na podnośniku: ${lift.label}`);
    },
    [handleUpdateObject, handleTrailerChange, showToast]
  );

  const handleSaveLocal = useCallback(() => {
    const payload: SavedPayload = {
      version: 1,
      savedAt: new Date().toISOString(),
      liftHeight: 0,
      objects: withLiveLiftHeights(withoutRent(objectsRef.current)),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      showToast('Zapisano układ');
    } catch {
      showToast('Nie udało się zapisać układu: brakuje miejsca w przeglądarce');
    }
  }, [showToast]);

  const handleLoadLocal = useCallback(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      showToast('Nie ma jeszcze zapisanego układu');
      return;
    }
    try {
      const saved = sanitizeLayoutPayload(JSON.parse(raw));
      if (!saved) throw new Error('Invalid');
      clearAllCarDamage();
      setObjects(keepRent(supersedeTrailer(saved.objects, objectsRef.current), objectsRef.current));
      setAllLiftRestHeights(saved.objects);
      setSelectedId(null);
      showToast('Wczytano zapisany układ');
    } catch {
      showToast('Nie udało się odczytać zapisanego układu');
    }
  }, [showToast]);

  const handleExportJson = useCallback(() => {
    const activeRoom = mpStatus === 'connected' && mpRoomCode ? mpRoomCode : null;
    const fileName = `${buildAutosaveName(activeRoom)}.json`;
    const payload: SavedPayload = {
      version: 1,
      savedAt: new Date().toISOString(),
      liftHeight: 0,
      objects: withLiveLiftHeights(snapshotObjectsForSave(withoutRent(objectsRef.current), getLiveCarPose)),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Pobrano plik ${fileName}`);
  }, [mpStatus, mpRoomCode, getLiveCarPose, showToast]);

  // === AUTOSAVE SYSTEM (every 2 min in MP room, every 5 min solo "1player", keeps last 10) ===
  const [autosaves, setAutosaves] = useState<AutosaveEntry[]>(() => loadAutosaves());
  const activeAutosaveRoom = mpStatus === 'connected' && mpRoomCode ? mpRoomCode : null;
  /** For an evening without the server (utils/halls.ts) */
  const keepHallCopy = useCallback(() => {
    const manager = mpManagerRef.current;
    const code = manager?.getHallMode() === 'server' ? manager.getRoomCode() : null;
    if (!code || !manager?.isInRoom() || awaitingRoomLayoutRef.current) return;
    saveHallCopy(code, snapshotObjectsForSave(withLiveLiftHeights(withoutRent(objectsRef.current)), getLiveCarPose));
  }, [getLiveCarPose]);

  useEffect(() => {
    const intervalMs = activeAutosaveRoom ? AUTOSAVE_MP_INTERVAL_MS : AUTOSAVE_SOLO_INTERVAL_MS;
    const timer = window.setInterval(() => {
      const updated = saveAutosaveSnapshot(
        activeAutosaveRoom,
        withLiveLiftHeights(withoutRent(objectsRef.current)),
        getLiveCarPose
      );
      setAutosaves(updated);
      keepHallCopy();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [activeAutosaveRoom, getLiveCarPose, keepHallCopy]);

  const handleManualAutosave = useCallback(() => {
    const updated = saveAutosaveSnapshot(
      activeAutosaveRoom,
      withLiveLiftHeights(withoutRent(objectsRef.current)),
      getLiveCarPose
    );
    setAutosaves(updated);
    showToast(`Zapisano migawkę: ${updated[0]?.name ?? ''}`);
  }, [activeAutosaveRoom, getLiveCarPose, showToast]);

  const handleLoadAutosave = useCallback(
    (entryId: string) => {
      const list = loadAutosaves();
      const entry = list.find((e) => e.id === entryId);
      if (!entry) {
        showToast('Nie ma już tej migawki');
        return;
      }
      clearAllCarDamage();
      setObjects(keepRent(supersedeTrailer(entry.objects, objectsRef.current), objectsRef.current));
      setAllLiftRestHeights(entry.objects);
      setSelectedId(null);
      showToast(`Wczytano migawkę: ${entry.name}`);
    },
    [showToast]
  );

  const handleDownloadAutosave = useCallback(
    (entryId: string) => {
      const list = loadAutosaves();
      const entry = list.find((e) => e.id === entryId);
      if (!entry) return;
      downloadAutosaveJson(entry);
      showToast(`Pobrano ${entry.name}.json`);
    },
    [showToast]
  );

  const handleImportJson = useCallback(
    (jsonText: string) => {
      try {
        const imported = sanitizeLayoutPayload(JSON.parse(jsonText));
        if (!imported) throw new Error('Invalid JSON');
        clearAllCarDamage();
        setObjects(keepRent(supersedeTrailer(imported.objects, objectsRef.current), objectsRef.current));
        setAllLiftRestHeights(imported.objects);
        setSelectedId(null);
        showToast('Wczytano układ z pliku');
      } catch {
        showToast('Ten plik nie zawiera układu hali');
      }
    },
    [showToast]
  );

  const handleCopyShareLink = useCallback(async () => {
    const shareUrl = buildShareableLayoutUrl(withLiveLiftHeights(withoutRent(objectsRef.current)));
    // Don't put the layout into our own address bar: it would override later saves on reload.
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Skopiowano link z układem');
    } catch {
      const el = document.createElement('textarea');
      el.value = shareUrl;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      document.body.removeChild(el);
      if (copied) {
        showToast('Skopiowano link z układem');
      } else {
        // Last resort: show the link so it can be copied by hand
        window.prompt('Skopiuj link z układem:', shareUrl);
      }
    }
  }, [showToast]);

  const handleResetDefault = useCallback(() => {
    // Same ids come back in the default layout: start them undamaged
    clearAllCarDamage();
    const layout = keepRent(supersedeTrailer(createInitialLayout(), objectsRef.current), objectsRef.current);
    setObjects(layout);
    setAllLiftRestHeights(layout);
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

  /** Is the car up on its lift, or the lift moving under it? Then nobody gets in */
  const isOnRaisedLift = useCallback((carId: string) => {
    const liftId = liftOfCar(liftCarsRef.current, carId);
    return liftId !== null && (getLiftHeight(liftId) > LIFT_LOWERED_MAX || getLiftMotion(liftId) !== null);
  }, []);

  /** Rolling too fast to get in or out: whoever steps out would be hit by it at once */
  const isCarMoving = useCallback((carId: string) => {
    if (rig.load === carId && !isTrailerStill()) return true;
    const rc = remoteCarStatesRef.current.get(carId);
    return Boolean(rc && rc.speed > HIT_MIN_SPEED && performance.now() - rc.lastUpdateMs < 1000);
  }, []);

  const handleRideCar = useCallback((carId: string) => {
    if (mpConnectingRef.current || awaitingRoomLayoutRef.current) {
      showToast('Poczekaj, aż połączysz się z pokojem');
    } else if (isWreck(objectsRef.current.find((o) => o.id === carId))) {
      showToast('To jeszcze wrak: najpierw odbudowa');
    } else if (ownRoundCar()) {
      showToast('Najpierw dokończ albo opuść rundę „Kameleona”');
    } else if (isOnRaisedLift(carId)) {
      showToast('Opuść podnośnik do 0 m, aby wsiąść');
    } else if (isCarMoving(carId)) {
      showToast('Poczekaj, aż auto się zatrzyma');
    } else if (!isTooFarToEnter(carId)) {
      if (drivingCarIdRef.current) {
        drivingCarIdRef.current = null;
        setDrivingCarId(null);
      }
      mpManagerRef.current?.claimSeat(carId); // the host's roster brings the seat
      setMpOpen(false);
    }
  }, [showToast, isOnRaisedLift, isCarMoving, isTooFarToEnter]);

  const handleLeaveRide = useCallback(() => {
    const carId = rideCarIdRef.current;
    if (!carId) return;
    if (isCarMoving(carId)) {
      showToast('Auto jedzie: wysiądziesz, gdy zwolni');
      return;
    }
    mpManagerRef.current?.claimCar(null);
  }, [showToast, isCarMoving]);

  const handleEnterCar = useCallback(
    (carId: string): boolean => {
      // Joining a room: the room's hall (and who drives what) isn't known yet
      if (mpConnectingRef.current || awaitingRoomLayoutRef.current) {
        showToast('Poczekaj, aż połączysz się z pokojem');
        return false;
      }
      if (ownRoundCar()) {
        showToast('Najpierw dokończ albo opuść rundę „Kameleona”');
        return false;
      }
      // Block entering a car currently claimed by another multiplayer player
      const otherOccupant = mpPlayersRef.current.find(
        (p) => p.carId === carId && p.peerId !== mpLocalPeerIdRef.current
      );
      if (otherOccupant) {
        showToast(`Auto zajęte przez: ${otherOccupant.nickname}`);
        return false;
      }
      const targetCarObj = objectsRef.current.find((o) => o.id === carId);
      const keyCheck = canEnterCarByKeys(targetCarObj);
      if (!keyCheck.ok) {
        showToast(keyCheck.reason ?? 'Auto zamknięte');
        return false;
      }
      if (!getHaliniarstwo().starterChosen && carId.startsWith('starter-')) {
        const currentHali = getHaliniarstwo();
        const home = getHomeProperty();
        markStarterChosen(carId);
        setObjects((prev) =>
          prev
            .filter((o) => !o.id.startsWith('starter-') || o.id === carId)
            .map((o) =>
              o.id === carId
                ? {
                    ...o,
                    label: CATALOG[o.kind].shortName,
                    ownerId: currentHali.playerId,
                    keyAccess: 'crew',
                    propertyId: home.id,
                  }
                : o,
            ),
        );
        showToast(`Wybrano pierwsze auto! Twoje miejsce: ${home.name}`);
      }
      if (isWreck(targetCarObj)) {
        showToast('To jeszcze wrak: najpierw odbudowa w hali');
        return false;
      }
      const inPieces = whyNoDrive(objectsRef.current.find((o) => o.id === carId));
      if (inPieces) {
        showCityNotice(inPieces);
        return false;
      }
      if (isHandedOver(carId)) {
        showCityNotice('To auto poszło już na czynsz');
        return false;
      }
      if (isOnRaisedLift(carId)) {
        showToast('Opuść podnośnik do 0 m, aby wsiąść i wyjechać autem');
        return false;
      }
      const shuttle = bogdanRuntime.phase !== 'idle' && bogdanRuntime.phase !== 'prompt' && bogdanRuntime.bogdanId === carId;
      if (shuttle || isOnRemoteAutopilot(carId, remoteCarStatesRef.current.has(carId))) {
        showToast('Bogdan jest w trasie: poczekaj, aż wróci pod halę');
        return false;
      }
      if (resolveTrailer(objectsRef.current)?.load === carId) {
        if (rig.load === carId && !isTrailerStill()) {
          showToast('Laweta jedzie: poczekaj, aż stanie');
          return false;
        }
        handleTrailerChange({ load: null }, rig.load === carId ? [{ id: carId, ...loadPose() }] : []);
        showToast('Pasy odpięte: zjedź powoli z lawety');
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
    [showToast, isOnRaisedLift, handleTrailerChange]
  );

  /** A passenger moves over to the empty driver's seat */
  const handleTakeWheel = useCallback(() => {
    if (rideCarIdRef.current) handleEnterCar(rideCarIdRef.current);
  }, [handleEnterCar]);

  // Enter a car directly from the 3D / 2D planner or Multiplayer panel
  const handleDriveSelectedCar = useCallback(
    (carId: string) => {
      const car = objectsRef.current.find((o) => o.id === carId);
      if (!car || CATALOG[car.kind].category !== 'car') return;
      if (isTooFarToEnter(carId) || !handleEnterCar(carId)) return;
      setNearbyCarId(null);
      setSelectedId(null);
      setCameraMode('walkthrough');
      // It lies over the dashboard, and the card of a race waits for it to close
      setMpOpen(false);
      if (detectMobileDevice()) {
        setSidebarCollapsed(true);
        setDrivingCameraView('chase');
        showToast(`Jedziesz: ${car.label}`);
      } else {
        showToast(`Wsiadłeś do: ${car.label}. Wysiadasz klawiszem F`);
      }
    },
    [handleEnterCar, isTooFarToEnter, showToast]
  );
  driveSelectedCarRef.current = handleDriveSelectedCar;

  const handleExitCar = useCallback(() => {
    if (ownRoundCar()) {
      showToast('W rundzie „Kameleona” nie wysiadasz. Możesz opuścić rundę');
      return;
    }
    setDrivingCarId(null);
    mpManagerRef.current?.claimCar(null);
  }, [showToast]);

  drivingCarIdRef.current = drivingCarId;

  useEffect(() => connectRound(mpStatus === 'connected' ? mpLocalPeerId : null, (action) => mpManagerRef.current?.sendChameleonAction(action)), [mpStatus, mpLocalPeerId]);
  /** With the cars of a round of "Kameleon", which the layout knows nothing of */
  const sceneObjects = useChameleon({
    objects: hallObjects, localPeerId: mpLocalPeerId, drivingCarId, getLiveCarPose,
    isTaken: (carId) => mpConnectingRef.current || awaitingRoomLayoutRef.current
      || mpPlayersRef.current.some((p) => p.carId === carId && p.peerId !== mpLocalPeerIdRef.current),
    sit: (carId) => {
      setSittingSofaId(null);
      setMpOpen(false);
      setMapOpen(false);
      setCameraMode('walkthrough');
      setDrivingCarId(carId);
      mpManagerRef.current?.claimCar(carId);
    },
  });
  const sceneObjectsRef = useRef(sceneObjects);
  sceneObjectsRef.current = sceneObjects;

  /** Takes the car of the traffic next to us: from now on it is one of ours, and we are at its wheel */
  const handleStealCar = useCallback(() => {
    if (!isEconomyOn() || drivingCarIdRef.current || localPlayerPose.mode !== 'walk') return;
    if (mpConnectingRef.current || awaitingRoomLayoutRef.current) return;
    const target = stealTarget(localPlayerPose.x, localPlayerPose.z);
    if (!target) return;
    const { car, kind } = target;
    if (!kind) {
      showToast('Tego auta nie da się ukraść');
      return;
    }
    takeTrafficCar(car.key);
    const spec = CATALOG[kind];
    const id = stolenId(car.key);
    const stolen: SceneObject = {
      id, kind, label: `${spec.shortName} (kradzione)`, x: car.x, z: car.z, y: car.y - HALL_ELEVATION, rotationY: car.yaw,
      color: COLORS[car.color], fuel: Math.round(tankLitres(kind) * (0.3 + Math.random() * 0.5)),
    };
    const taken = new Set(mpPlayersRef.current.flatMap((p) => [p.carId, p.ride?.carId]));
    editObjects((prev) => [...prev.filter((o) => !isAbandoned(o) || taken.has(o.id) || isHandedOver(o.id)), stolen]);
    if (handleEnterCar(id)) setNearbyCarId(null);
    reportTheft();
  }, [editObjects, handleEnterCar, showToast]);

  /** Out of a stolen car first, then it is gone: getting out needs to know where it stands */
  const giveUpCar = useCallback((carId: string) => {
    if (drivingCarIdRef.current === carId) handleExitCar();
    window.setTimeout(() => editObjects((prev) => prev.filter((o) => o.id !== carId)), 150);
  }, [editObjects, handleExitCar]);

  const isLayoutReady = useCallback(() => !mpConnectingRef.current && !awaitingRoomLayoutRef.current, []);
  const isCarUsed = useCallback((carId: string) => mpPlayersRef.current.some((p) => p.carId === carId || p.ride?.carId === carId), []);

  const handleSellCar = useCallback(() => {
    const car = objectsRef.current.find((o) => o.id === drivingCarIdRef.current);
    const at = car && getLiveCarPose(car.id);
    const station = at && atmAt(at.x, at.z);
    if (!car || !isStolen(car.id) || !station || !isFence(station)) return;
    const { round } = getRent();
    if (round && monthOf(round.month).fenceShut) return;
    const offer = quote(car);
    const { price } = offer;
    closeOrder(offer);
    giveUpCar(car.id);
    earn(price, `${offer.ordered ? 'Zlecenie' : 'Sprzedane'}: ${CATALOG[car.kind].shortName}`, round && !stolenSince(car.id, round.startsAt) ? 0 : price);
    showToast(`Zenek zapłacił ${zl(price)}. Wpłać gotówkę do banku, zanim złapie cię policja`);
  }, [getLiveCarPose, giveUpCar, showToast]);

  // Once the arrest is over: to the police station. Our car goes along, a stolen one the police keeps, also from those who only paid
  useEffect(() => onArrest((x, z, jail) => {
    const id = drivingCarIdRef.current;
    const hot = isHot(objectsRef.current.find((o) => o.id === id));
    const stolen = id !== null && (isStolen(id) || hot) && isEconomyOn();
    if (!jail) {
      if (id && stolen && !isTestCar(id)) { giveUpCar(id); showToast('Policja zabrała kradzione auto'); }
      return;
    }
    const kept = id !== null && (isTestCar(id) || stolen);
    goToJail(x, z, kept ? null : id);
    if (id && kept) {
      giveUpCar(id);
      showToast(isTestCar(id) ? 'Auto wróciło na plac' : 'Policja zabrała kradzione auto');
    } else if (id) handleExitCar();
  }), [giveUpCar, handleExitCar, showToast]);

  // A car pose that every peer applies on its own (car released, driver went silent). It goes
  // into the sync baseline too, so it isn't mistaken for a local edit and rebroadcast.
  const applyReplicatedCarPose = useCallback(
    (carId: string, pose: { x: number; z: number; rotY: number }) => {
      const current = objectsRef.current;
      const car = current.find((o) => o.id === carId);
      if (!car) return;
      const moved: SceneObject = { ...car, x: pose.x, z: pose.z, y: parkedLevel(carId, pose.x, pose.z), rotationY: pose.rotY };
      const next = replaceById(current, moved);
      objectsRef.current = next;
      setObjects(next);
      const base = syncBaselineRef.current;
      if (!base) return;
      if (base.objects === current) {
        // Nothing pending: stay in sync with the very same array
        syncBaselineRef.current = { ...base, objects: next };
        return;
      }
      const baseCar = base.objects.find((o) => o.id === carId);
      if (!baseCar) return;
      // Share the new object unless the car has unsent non-pose changes (label, colour…): then
      // move the baseline's own copy so those changes are still detected and sent. A pose-only
      // difference (e.g. our own exit commit) is superseded by this pose, so it isn't an edit.
      const baseMoved =
        baseCar === car || sameExceptPose(baseCar, car)
          ? moved
          : { ...baseCar, x: moved.x, z: moved.z, y: moved.y, rotationY: moved.rotationY };
      syncBaselineRef.current = { ...base, objects: replaceById(base.objects, baseMoved) };
    },
    []
  );

  // A player left his car (or vanished): one player, the host (on a room server: its leader), works out what it means for the trailer
  const settleReleasedCar = useCallback((carId: string, pose: CarPose) => {
    applyReplicatedCarPose(carId, pose);
    const manager = mpManagerRef.current;
    if (!manager?.isInRoom() || manager.isRoomLeader()) editObjects((prev) => parkCar(prev, carId, pose, true));
  }, [applyReplicatedCarPose, editObjects]);

  // Lift buttons: who may press, how high the car on that lift lets it go, what happens at the stop
  useEffect(
    () =>
      attachLiftMotion({
        role: () => {
          const manager = mpManagerRef.current;
          if (mpConnectingRef.current || awaitingRoomLayoutRef.current) return 'wait';
          if (!manager?.isInRoom()) return 'offline';
          return manager.isRoomHost() ? 'host' : 'guest';
        },
        selfId: () => mpManagerRef.current?.getLocalPeerId() ?? 'local',
        sendToHost: (packet) => mpManagerRef.current?.sendLift(packet),
        broadcast: (packet) => mpManagerRef.current?.sendLift(packet),
        isLift: (liftId) => objectsRef.current.some((o) => o.id === liftId && o.kind === 'ravaglioli_kps32'),
        maxHeight: (liftId) => {
          const carId = liftCarsRef.current.get(liftId);
          const car = objectsRef.current.find((o) => o.id === carId);
          if (!car) return LIFT_SPECS.MAX_LIFT_HEIGHT;
          if (carId === resolveTrailer(objectsRef.current)?.hitch) return 0;
          const safe = HALL.HEIGHT - LIFT_SPECS.SAFE_CEILING_MARGIN - tunedCarHeight(car.kind, car.tuning);
          // Whole centimetres, a hair below: exactly at the margin rounding would raise the alarm
          return Math.min(LIFT_SPECS.MAX_LIFT_HEIGHT, Math.floor((safe - 0.001) * 100) / 100);
        },
        commit: (liftId, liftHeight) => {
          const current = objectsRef.current;
          const lift = current.find((o) => o.id === liftId);
          if (!lift) return;
          const moved: SceneObject = { ...lift, liftHeight };
          const next = editObjects((prev) => replaceById(prev, moved));
          // Guests get this height from the host: not an edit of ours to send back.
          // The host's goes out with the next layout, like any other change.
          const base = syncBaselineRef.current;
          if (!base || mpManagerRef.current?.isRoomHost()) return;
          if (base.objects === current) {
            syncBaselineRef.current = { objects: next };
            return;
          }
          const baseLift = base.objects.find((o) => o.id === liftId);
          if (!baseLift) return;
          // Our unsent changes of the lift itself (moved, renamed) must still differ from the baseline
          const baseMoved = baseLift === lift ? moved : { ...baseLift, liftHeight };
          syncBaselineRef.current = { objects: replaceById(base.objects, baseMoved) };
        },
        onBusy: (ownerId) => {
          const owner = mpPlayersRef.current.find((p) => p.peerId === ownerId);
          showToast(`Podnośnikiem steruje teraz: ${owner?.nickname ?? 'inny gracz'}`);
        },
        onCeiling: (liftId) => {
          const towing = resolveTrailer(objectsRef.current)?.hitch;
          const hitched = towing && liftCarsRef.current.get(liftId) === towing;
          showToast(hitched ? 'Najpierw odepnij lawetę od auta na podnośniku' : 'Podnośnik stanął: dach auta jest 20 cm od sufitu');
        },
      }),
    [showToast, editObjects]
  );
  // Changing the view, getting into a car or sitting down lets go of the button
  useEffect(() => releaseLiftButton, [cameraMode, seatedCarId, sittingSofaId]);
  useEffect(() => {
    if (cameraMode !== 'walkthrough' || seatedCarId) {
      setSittingSofaId(null);
      setNearbySofaId(null);
    }
  }, [cameraMode, seatedCarId]);

  // Driven cars where they are, not where their drivers got in
  const getLiveObjects = useCallback(() => {
    const now = withLiveLiftHeights(objectsRef.current);
    return now.reduce((all, o) => {
      const live = rig.load === o.id ? null : getLiveCarPose(o.id);
      return live ? parkCar(all, o.id, live, remoteCarStatesRef.current.has(o.id)) : all;
    }, now);
  }, [getLiveCarPose]);

  const { dark: resuming, saveNow } = useResume({
    place: hali.starterChosen ? initial.place : null,
    cameraMode,
    view: drivingCameraView,
    seatedCarId,
    room: () => {
      if (resumeRoomSessionRef.current || mpConnectingRef.current || awaitingRoomLayoutRef.current) return 'wait';
      return mpManagerRef.current?.isInRoom() ? 'in' : 'solo';
    },
    objects: () => objectsRef.current,
    liveObjects: getLiveObjects,
    enterCar: handleEnterCar,
    claimSeat: (carId) => mpManagerRef.current?.claimSeat(carId),
    onUnreachable: () => {
      if (!loadRoomSession()) editObjects((prev) => bringTrailerHome(parkAwayCarsAtHome(prev)));
    },
  });
  savePlaceRef.current = saveNow;

  // Initialize PeerJS MultiplayerManager once
  useEffect(() => {
    const manager = new MultiplayerManager({
      onRaceState: raceStore.onRaceState,
      onRaceError: raceStore.onRaceError,
      onHall: ({ code, away, alreadyThere }) => {
        hallAwayRef.current = away;
        hallEnteredRef.current = code;
        if (alreadyThere) showToast(`Hala ${code} już istnieje, wczytano ją`);
      },
      takeHallCopy: (code) => {
        const copy = loadHallCopy(code);
        if (!copy) return false;
        clearAllCarDamage();
        applySyncedLayout({ objects: copy });
        return true;
      },
      onChameleonState,
      onChameleonError,
      onTandemState,
      onTandemError,
      onStatusChange: (status, err, takenCode) => {
        if (status !== 'connected') raceStore.onRaceState(null);
        setMpTakenCode(takenCode ?? null);
        mpConnectingRef.current = status === 'connecting' || status === 'reconnecting';
        // The room began, ended or lost its host: nobody is there to stop a moving lift
        resetLiftMotion();
        if (status === 'reconnecting') {
          setMpStatus(status);
          setMpError(null);
          setMpNotice(err ?? null);
          if (!manager.isHostRole()) beginRoomResync();
          return;
        }
        setMpNotice(null);
        if (status === 'connected' && awaitingRoomLayoutRef.current && joinTimeoutRef.current === null) {
          startJoinTimeout(); // reconnected guest: now the layout must follow
        }
        if (status === 'error' && awaitingRoomLayoutRef.current) {
          // Failed while joining: tear the attempt down (PeerJS may keep a half-open channel)
          window.setTimeout(() => abortJoin(err ?? 'Nie udało się dołączyć do pokoju'), 0);
        }
        setMpStatus(status);
        setMpError(err ?? null);
        if (status === 'disconnected') {
          remoteCarStatesRef.current.clear();
        }
      },
      onRosterChange: (players, localId, code) => {
        setMpPlayers(players);
        setPoliceRoster(players, localId);
        setMpLocalPeerId(localId);
        setMpRoomCode(code);
        dropLiftOwnerNotIn(players.map((p) => p.peerId));
        if (!code) {
          hallAwayRef.current = false;
          hallEnteredRef.current = null;
          syncBaselineRef.current = null;
          pendingEditsRef.current = [];
          awaitingRoomLayoutRef.current = false;
          unsentSinceRef.current = null;
          clearJoinTimeout();
        } else if (!syncBaselineRef.current) {
          // Entering a room: what we have now is in sync until we change it
          syncBaselineRef.current = { objects: objectsRef.current };
          if (!manager.isRoomHost()) awaitingRoomLayoutRef.current = true;
        }
        // Clean up any remote car entries whose owner no longer claims them
        const activeRemoteCarIds = new Set(
          players.filter((p) => p.peerId !== localId && p.carId).map((p) => p.carId as string)
        );
        for (const [cid, rc] of Array.from(remoteCarStatesRef.current)) {
          if (activeRemoteCarIds.has(cid)) continue;
          remoteCarStatesRef.current.delete(cid);
          // No car_released came first (we left the room, the host reloaded): park it where we see it
          const pose = sanitizePose(rc.targetX, rc.targetZ, rc.targetRotY);
          if (pose) settleReleasedCar(cid, pose);
        }
      },
      onRemoteCarState: (packet: CarStatePacket, timing) => {
        if (isRoundCar(packet.carId) && !sceneObjectsRef.current.some((o) => o.id === packet.carId)) {
          noteDisguised(packet.peerId, packet, timing);
          return;
        }
        const map = remoteCarStatesRef.current;
        const known = map.get(packet.carId);
        const existing = known?.peerId === packet.peerId ? known : undefined;
        const now = performance.now();
        const playback = existing?.playback ?? new Playback();
        const motion = { x: packet.x, y: 0, z: packet.z, rotY: packet.rotY, aux: packet.steer, vx: packet.vx, vz: packet.vz };
        if (!playback.push(motion, timing, now, true)) return; // overtaken by a newer one
        if (packet.rig) receiveRig(packet.rig);
        noteCarLevel(packet.carId, packet.y);
        if (existing) {
          existing.targetX = packet.x;
          existing.targetZ = packet.z;
          existing.targetRotY = packet.rotY;
          existing.targetSteer = packet.steer;
          existing.isDrifting = packet.isDrifting;
          existing.rearWheelSlip = packet.rearWheelSlip;
          existing.frontWheelSlip = packet.frontWheelSlip;
          existing.wheelSlip = packet.wheelSlip;
          existing.vx = packet.vx;
          existing.vz = packet.vz;
          existing.speed = packet.speed;
          existing.engine = sanitizeRemoteEngine(packet.engine);
          existing.lights = sanitizeCarLights(packet.lights);
          existing.popups = sanitizePopups(packet.popups);
          existing.lastUpdateMs = now;
        } else {
          map.set(packet.carId, {
            peerId: packet.peerId,
            carId: packet.carId,
            targetX: packet.x,
            targetZ: packet.z,
            targetRotY: packet.rotY,
            targetSteer: packet.steer,
            playback,
            interpX: packet.x,
            interpZ: packet.z,
            interpRotY: packet.rotY,
            interpSteer: packet.steer,
            isDrifting: packet.isDrifting,
            rearWheelSlip: packet.rearWheelSlip,
            frontWheelSlip: packet.frontWheelSlip,
            wheelSlip: packet.wheelSlip,
            vx: packet.vx,
            vz: packet.vz,
            speed: packet.speed,
            engine: sanitizeRemoteEngine(packet.engine),
            lights: sanitizeCarLights(packet.lights),
            popups: sanitizePopups(packet.popups),
            lastUpdateMs: now,
          });
        }
      },
      onRemoteCarReleased: (carId, x, z, rotY) => {
        remoteCarStatesRef.current.delete(carId);
        const pose = sanitizePose(x, z, rotY);
        if (pose) settleReleasedCar(carId, pose);
      },
      onClaimRejected: (carId, ownerNickname) => {
        setDrivingCarId((prev) => (prev === carId ? null : prev));
        showToast(`Auto jest już zajęte przez: ${ownerNickname}`);
      },
      onSeatRejected: () => showToast('Brak wolnych miejsc w tym aucie'),
      getPassengerSeats: (carId) => {
        const car = objectsRef.current.find((o) => o.id === carId);
        return car && CATALOG[car.kind].category === 'car' ? passengerSeatCount(car.kind) : 0;
      },
      onRemoteLayout: (layout, ackedEditSeq) => {
        const sanitized = sanitizeLayoutPayload(layout);
        if (!sanitized) return;
        if (awaitingRoomLayoutRef.current) {
          // First layout after joining: the room's hall replaces ours, nothing of ours is pending
          awaitingRoomLayoutRef.current = false;
          clearJoinTimeout();
          pendingEditsRef.current = [];
          syncBaselineRef.current = null;
        }
        // Our edits the host hasn't merged yet: treat them as already there, not as rolled back
        pendingEditsRef.current = pendingEditsRef.current.filter((p) => p.seq > ackedEditSeq);
        const incoming = pendingEditsRef.current.reduce(
          (state, p) => applyLayoutEdit(state, p.edit),
          sanitized
        );
        const current = { objects: objectsRef.current };
        const { result, baseline } = rebaseLocalEdits(current, syncBaselineRef.current, incoming);
        syncBaselineRef.current = baseline;
        applySyncedLayout(result);
        if (hallAwayRef.current) {
          hallAwayRef.current = false;
          editObjects(tidyAfterBreak); // an edit of ours like any other: the room gets it in a moment
        }
        // Not only after a break: a hall where somebody always plays would never get them
        const entered = hallEnteredRef.current;
        hallEnteredRef.current = null;
        if (entered && areTrackKartsDue(entered)) editObjects(withTrackKarts);
      },
      onRemoteLayoutEdit: (raw) => {
        const edit = {
          changed: sanitizeObjects(raw.changed),
          added: sanitizeObjects(raw.added),
          removed: Array.isArray(raw.removed)
            ? raw.removed.filter((id): id is string => typeof id === 'string')
            : [],
        };
        // Host: merge the guest's change into our own state (our unsent edits stay), then publish
        const shared = raw.liftHeight; // an older version moves all lifts at once
        const known =
          typeof shared === 'number'
            ? sanitizeObjects(objectsRef.current.map((o) => ({ ...o, liftHeight: shared })))
            : objectsRef.current;
        const result = applyLayoutEdit({ objects: known }, edit);
        applySyncedLayout(result);
        syncBaselineRef.current = result;
        manager.sendLayout(result);
      },
      onLiftMotion: receiveLiftMotion,
      onLiftState: receiveLiftState,
      // Joining guests get what the room was last told (unpublished host edits follow as a new revision)
      getLocalLayout: () =>
        syncBaselineRef.current ?? { objects: objectsRef.current },
    });
    // Puts a layout that came from the room into local state and reconciles dependent UI state
    function applySyncedLayout(result: LayoutState) {
      const before = new Map(objectsRef.current.map((o) => [o.id, o]));
      objectsRef.current = result.objects;
      // Layouts carry the heights at rest: only a different one interrupts a lift in motion
      for (const o of result.objects) {
        if (o.kind !== 'ravaglioli_kps32') continue;
        const known = before.get(o.id);
        if (!known || (known.liftHeight ?? 0) !== (o.liftHeight ?? 0)) setLiftRestHeight(o.id, o.liftHeight ?? 0);
      }
      setObjects(result.objects);
      const ids = new Set(result.objects.map((o) => o.id));
      setSelectedId((prev) => (prev && ids.has(prev) ? prev : null));
      for (const cid of Array.from(remoteCarStatesRef.current.keys())) {
        if (!ids.has(cid) && !isRoundCar(cid)) remoteCarStatesRef.current.delete(cid);
      }
      // Someone removed the car we're driving: step out and free the claim
      const driving = drivingCarIdRef.current;
      if (driving && !ids.has(driving) && !isRoundCar(driving)) {
        drivingCarIdRef.current = null;
        setDrivingCarId(null);
        manager.claimCar(null);
        showToast('Twoje auto zostało usunięte z hali przez innego gracza');
      }
    }
    mpManagerRef.current = manager;
    const damageSync = attachDamageSync(manager);

    // Back in the room this tab was in before the reload (deferred: StrictMode mounts twice in dev).
    // Later mounts (dev HMR) resume whatever is stored, since the cleanup below left the room.
    const resumeTimer = window.setTimeout(() => {
      const session = resumeRoomSessionRef.current ?? loadRoomSession();
      resumeRoomSessionRef.current = null;
      if (!session) return;
      const nickname = session.nickname || 'Gracz';
      if (session.hall === 'copy') {
        // The server may be back by now. If not, this ends on the copy again
        manager.joinRoom(session.roomCode, nickname);
        if (!mpConnectingRef.current) return;
        awaitingRoomLayoutRef.current = true;
        startJoinTimeout();
      } else if (session.role === 'host') {
        // The hall the room last saw, not whatever was saved locally
        const snapshot = loadRoomLayoutSnapshot(session.roomCode);
        const restored = snapshot ? sanitizeLayoutPayload(snapshot) : null;
        if (restored) applySyncedLayout(restored);
        damageSync.restoreHostedRoom(session.roomCode);
        manager.createRoom(nickname, { roomCode: session.roomCode, layoutRev: session.layoutRev });
      } else {
        manager.joinRoom(session.roomCode, nickname, { resume: true, via: session.via });
      }
    }, 0);

    // Reload / close: drop the connection at once (frees the host's id, guests notice immediately)
    const onPageHide = () => manager.releaseForUnload({ objects: getLiveObjects() });
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted && loadRoomSession()) window.location.reload();
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);

    return () => {
      window.clearTimeout(resumeTimer);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      damageSync.detach();
      manager.disconnect();
      mpManagerRef.current = null;
    };
  }, [showToast, settleReleasedCar, getLiveObjects, handleParkCar, editObjects]);

  // Player poses (player_pose, ~10 Hz) and proximity voice chat; both after the manager exists
  usePlayerPresence({
    managerRef: mpManagerRef,
    players: mpPlayers,
    localPeerId: mpLocalPeerId,
    roomCode: mpRoomCode,
  });
  const getCarPosition = useCallback((carId: string) => {
    const rc = remoteCarStatesRef.current.get(carId);
    if (rc) return { x: rc.interpX, z: rc.interpZ };
    const local = localCarPoseRef.current;
    return local?.carId === carId ? local : objectsRef.current.find((o) => o.id === carId) ?? null;
  }, []);
  const voice = useVoiceChat({
    managerRef: mpManagerRef,
    players: mpPlayers,
    localPeerId: mpLocalPeerId,
    roomCode: mpRoomCode,
    remoteCarStatesRef,
    getCarPosition,
  });

  const sendChat = useRoomChat({
    managerRef: mpManagerRef,
    players: mpPlayers,
    localPeerId: mpLocalPeerId,
    roomCode: mpRoomCode,
    status: mpStatus,
  });

  // Remote drivers send their pose 30x/s while seated, at least 2 of them get here. If a player goes silent (crashed tab,
  // dropped connection the host hasn't noticed yet), park their car where it was last seen
  // instead of leaving a frozen, half-interpolated ghost.
  useEffect(() => {
    const STALE_AFTER_MS = 4000;
    const timer = window.setInterval(() => {
      const map = remoteCarStatesRef.current;
      if (map.size === 0) return;
      const now = performance.now();
      let parkedAny = false;
      for (const [carId, rc] of map) {
        if (now - rc.lastUpdateMs > STALE_AFTER_MS) {
          map.delete(carId);
          const pose = sanitizePose(rc.targetX, rc.targetZ, rc.targetRotY);
          if (pose) settleReleasedCar(carId, pose);
          parkedAny = parkedAny || Boolean(pose);
        }
      }
      // Unlike car_released, this timeout is local: a guest who joined after the driver's last
      // packet never sees it, so the host publishes the parked pose.
      const manager = mpManagerRef.current;
      if (parkedAny && manager?.isRoomHost()) {
        const state = { objects: objectsRef.current };
        syncBaselineRef.current = state;
        manager.sendLayout(state);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [settleReleasedCar]);

  // Share local layout edits with the room (debounced: dragging commits ~30x/s).
  // Only state that differs from what the room already has is sent, so applying a received
  // layout or a replicated car pose never echoes back.
  useEffect(() => {
    const manager = mpManagerRef.current;
    const base = syncBaselineRef.current;
    if (!manager || !manager.isInRoom() || !base || awaitingRoomLayoutRef.current) return;
    if (base.objects === objects) {
      unsentSinceRef.current = null;
      return;
    }
    // 250 ms debounce, but never wait more than 1 s in total: received layouts also change
    // `objects` and would otherwise keep postponing our edit while others are busy.
    const now = performance.now();
    if (unsentSinceRef.current === null) unsentSinceRef.current = now;
    const delay = Math.max(0, Math.min(250, 1000 - (now - unsentSinceRef.current)));
    const timer = window.setTimeout(() => {
      const baseline = syncBaselineRef.current;
      if (!baseline || awaitingRoomLayoutRef.current) return;
      unsentSinceRef.current = null;
      const state = { objects: objectsRef.current };
      const edit = diffLayout(state, baseline);
      syncBaselineRef.current = state;
      if (isEmptyEdit(edit)) return;
      if (manager.isRoomHost()) {
        manager.sendLayout(state);
      } else {
        const seq = manager.sendLayoutEdit(edit);
        if (seq !== null) pendingEditsRef.current.push({ seq, edit });
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [objects]);

  const handleMpCreateRoom = useCallback((customCode?: string) => {
    // The host owns the hall: leaving the car is a normal exit, its pose is published as usual
    if (drivingCarIdRef.current) {
      drivingCarIdRef.current = null;
      setDrivingCarId(null);
    }
    mpManagerRef.current?.createRoom(mpNickname, undefined, customCode);
  }, [mpNickname]);

  const handleMpJoinRoom = useCallback(
    (code: string) => {
      const manager = mpManagerRef.current;
      if (!manager) return;
      // Leave the car we drove offline; its exit pose stays local (the room's hall replaces ours)
      if (drivingCarIdRef.current) {
        drivingCarIdRef.current = null;
        setDrivingCarId(null);
      }
      manager.joinRoom(code, mpNickname); // disconnects first, which resets the join state
      if (!mpConnectingRef.current) return; // invalid code: nothing started
      // Everything below runs in the same tick, so no input can slip in between
      awaitingRoomLayoutRef.current = true;
      startJoinTimeout();
    },
    [mpNickname]
  );

  // Also "Anuluj" while reconnecting. Forgets the room, so a reload won't rejoin it.
  const getObjects = useCallback(() => objectsRef.current, []);
  /** Null = not known yet: joining, or back in the room after a reload */
  const getRentRoom = useCallback((): RentRoom | null => {
    if (resumeRoomSessionRef.current || mpConnectingRef.current || awaitingRoomLayoutRef.current) return null;
    const manager = mpManagerRef.current;
    const peer = mpLocalPeerIdRef.current;
    if (!manager?.isInRoom() || !peer) return { peer: 'solo', peers: ['solo'], leader: true, solo: true, hall: false };
    return { peer, peers: mpPlayersRef.current.map((p) => p.peerId), leader: manager.isRoomLeader(), solo: false, hall: manager.getHallMode() === 'server' };
  }, []);

  const handleMpLeaveRoom = useCallback(() => {
    keepHallCopy();
    mpManagerRef.current?.leaveRoom();
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('room');
    window.history.replaceState(null, '', cleanUrl.toString());
    showToast('Opuszczono pokój Multiplayer');
  }, [showToast, keepHallCopy]);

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

  const soloSampleRef = useRef<(sample: Omit<CarStatePacket, 'type' | 'peerId'>) => void>(() => {});
  const handleLocalCarStateSample = useCallback((sample: Omit<CarStatePacket, 'type' | 'peerId'>) => {
    localCarPoseRef.current = { carId: sample.carId, x: sample.x, z: sample.z, rotY: sample.rotY };
    mpManagerRef.current?.sendCarState(sample);
    soloSampleRef.current(sample);
    noteMeetCar(sample);
  }, []);

  // With the titles won at meets, wherever nicknames are shown
  const titles = useMeetTitles();
  const titledPlayers = useMemo(() => mpPlayers.map((p) => withTitle(p, titles)), [mpPlayers, titles]);
  const playerAvatars = useMemo(
    () => ({ players: titledPlayers, localPeerId: mpLocalPeerId }),
    [titledPlayers, mpLocalPeerId]
  );

  const allCars = useMemo(
    () => objects.filter((o) => CATALOG[o.kind].category === 'car'),
    [objects]
  );

  const carOccupants = useMemo(() => {
    const map: Record<string, { nickname: string; isLocal: boolean }> = {};
    for (const p of titledPlayers) {
      if (p.carId) {
        map[p.carId] = { nickname: p.nickname, isLocal: p.peerId === mpLocalPeerId };
      }
    }
    return map;
  }, [titledPlayers, mpLocalPeerId]);

  // The other players riding in each car, for the badge above it
  const carPassengers = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of mpPlayers) {
      if (!p.ride || p.peerId === mpLocalPeerId) continue;
      const { carId } = p.ride;
      map[carId] = map[carId] ? `${map[carId]}, ${p.nickname}` : p.nickname;
    }
    return map;
  }, [mpPlayers, mpLocalPeerId]);

  /** Somebody else is at the wheel: how many passengers still fit in; null = the driver's seat is free */
  const getFreeSeats = useCallback((car: SceneObject | null): number | null => {
    if (!car || !mpPlayers.some((p) => p.carId === car.id && p.peerId !== mpLocalPeerId)) return null;
    return passengerSeatCount(car.kind) - mpPlayers.filter((p) => p.ride?.carId === car.id).length;
  }, [mpPlayers, mpLocalPeerId]);

  const handleWalkthroughCarClick = useCallback(
    (carId: string) => {
      if (seatedCarId || nearbyCarId !== carId) return;
      if (carOccupants[carId] && !carOccupants[carId].isLocal) {
        handleRideCar(carId);
      } else if (openDoorCarIds[carId]) {
        handleEnterCar(carId);
      } else {
        handleOpenCarDoor(carId);
      }
    },
    [seatedCarId, nearbyCarId, openDoorCarIds, carOccupants, handleRideCar, handleEnterCar, handleOpenCarDoor]
  );

  const handleSitSofa = useCallback((sofaId: string) => {
    setSittingSofaId(sofaId);
    setKebabsRemaining(3);
  }, []);

  const handleStandUpSofa = useCallback(() => {
    setSittingSofaId(null);
  }, []);

  const handleEatKebab = useCallback(() => {
    if (kebabsRemaining <= 0) {
      setKebabsRemaining(3);
      return;
    }
    setKebabsRemaining(kebabsRemaining - 1);
    setEatKebabSeq((n) => n + 1);
    eat(40, 0);
  }, [kebabsRemaining]);

  const handleWalkthroughInteractKey = useCallback(() => {
    if (drivingCarId) {
      handleExitCar();
    } else if (rideCarId) {
      handleLeaveRide();
    } else if (sittingSofaId) {
      handleStandUpSofa();
    } else if (runScooter()) {
      return;
    } else if (nearbyCarId) {
      handleWalkthroughCarClick(nearbyCarId);
    } else if (nearbySofaId) {
      handleSitSofa(nearbySofaId);
    } else {
      handleStealCar();
    }
  }, [
    drivingCarId,
    rideCarId,
    sittingSofaId,
    nearbyCarId,
    nearbySofaId,
    handleExitCar,
    handleLeaveRide,
    handleStandUpSofa,
    handleWalkthroughCarClick,
    handleSitSofa,
    handleStealCar,
  ]);

  const nearbyCar = useMemo(
    () => (nearbyCarId ? objects.find((o) => o.id === nearbyCarId && !isWreck(o)) ?? null : null),
    [nearbyCarId, objects]
  );
  useEffect(() => {
    const id = nearbyCar?.id ?? '';
    setCatTarget(nearbyCar, () => !isOnRaisedLift(id) && rig.load !== id && !isOnRemoteAutopilot(id, false)
      && !(bogdanRuntime.bogdanId === id && bogdanRuntime.phase !== 'idle' && bogdanRuntime.phase !== 'prompt'));
  }, [nearbyCar, isOnRaisedLift]);
  const drivingCar = useMemo(
    () => (drivingCarId ? sceneObjects.find((o) => o.id === drivingCarId) ?? null : null),
    [drivingCarId, sceneObjects]
  );
  const ridingCar = useMemo(
    () => (!drivingCarId && ride ? objects.find((o) => o.id === ride.carId) ?? null : null),
    [drivingCarId, ride, objects]
  );
  const nearbySofa = useMemo(
    () => (nearbySofaId ? objects.find((o) => o.id === nearbySofaId) ?? null : null),
    [nearbySofaId, objects]
  );
  const sittingSofa = useMemo(
    () => (sittingSofaId ? objects.find((o) => o.id === sittingSofaId) ?? null : null),
    [sittingSofaId, objects]
  );
  const selectedCar = useMemo(() => {
    if (!selectedId || cameraMode === 'walkthrough') return null;
    const obj = objects.find((o) => o.id === selectedId);
    return obj && CATALOG[obj.kind].category === 'car' ? obj : null;
  }, [selectedId, cameraMode, objects]);

  // Global lift ceiling warning status for TopBar
  const { ceilingWarning, ceilingDistCm } = useMemo(() => {
    for (const [liftId, carId] of liftCars) {
      const car = objects.find((o) => o.id === carId);
      if (!car) continue;
      const liftHeight = objects.find((o) => o.id === liftId)?.liftHeight ?? 0;
      const dist = HALL.HEIGHT - (liftHeight + tunedCarHeight(car.kind, car.tuning));
      if (dist < LIFT_SPECS.SAFE_CEILING_MARGIN) {
        return { ceilingWarning: true, ceilingDistCm: Math.round(dist * 100) };
      }
    }
    return { ceilingWarning: false, ceilingDistCm: null };
  }, [objects, liftCars]);

  // Sync local Tor Krzywa lap times to multiplayer room leaderboard (only on lap completion or timing state toggle)
  const mpSessionLapRef = useRef<{
    bestLapMs: number | null;
    lastLapMs: number | null;
    lapsCompleted: number;
    timingActive: boolean;
    lapSectors?: SectorTimes;
    lastKey: string;
  }>({ bestLapMs: null, lastLapMs: null, lapsCompleted: 0, timingActive: false, lastKey: '' });

  useEffect(() => {
    if (mpStatus !== 'connected' || !mpRoomCode) {
      mpSessionLapRef.current = {
        bestLapMs: null,
        lastLapMs: null,
        lapsCompleted: 0,
        timingActive: false,
        lastKey: '',
      };
      return;
    }

    const pushIfChanged = (snap: { phase: string; lap: number; bestLapMs: number | null; lastLapMs: number | null; bestLapSectors: SectorTimes | null }) => {
      const s = mpSessionLapRef.current;
      const timingActive = snap.phase === 'running' || snap.phase === 'armed';
      if (snap.bestLapMs !== null && (s.bestLapMs === null || snap.bestLapMs < s.bestLapMs)) {
        s.bestLapMs = snap.bestLapMs;
        s.lapSectors = snap.bestLapSectors ?? undefined;
      }
      if (snap.lastLapMs !== null && snap.lastLapMs !== s.lastLapMs) {
        s.lastLapMs = snap.lastLapMs;
        s.lapsCompleted += 1;
      }
      s.timingActive = timingActive;
      const sectorBests = getRoomSectorBests('krzywa');
      const key = `${s.bestLapMs}|${s.lastLapMs}|${s.lapsCompleted}|${s.timingActive}|${sectorBests}`;
      if (key !== s.lastKey) {
        s.lastKey = key;
        mpManagerRef.current?.sendLapUpdate({
          bestLapMs: s.bestLapMs,
          lastLapMs: s.lastLapMs,
          lapsCompleted: s.lapsCompleted,
          timingActive: s.timingActive,
          lapSectors: s.lapSectors,
          sectorBests,
        });
      }
    };

    return subscribeTrackTimer(pushIfChanged);
  }, [mpStatus, mpRoomCode]);

  // The same for Tor Poznań, whose times are ranked separately
  // Kept per room, not per connection: a host reload or a dropped link must not wipe them
  const mpPoznanLapRef = useRef<LapStats>({ bestLapMs: null, lastLapMs: null, lapsCompleted: 0, timingActive: false });
  useEffect(() => {
    resetRoomSectors();
    if (!mpRoomCode) return;
    const s: LapStats = { bestLapMs: null, lastLapMs: null, lapsCompleted: 0, timingActive: false };
    mpPoznanLapRef.current = s;
    let seenLap = getPoznanTimer().lastLapMs;
    return subscribePoznanTimer((t) => {
      const timingActive = t.phase === 'running';
      const newLap = t.lastLapMs !== null && t.lastLapMs !== seenLap;
      const sectorBests = getRoomSectorBests('poznan');
      if (!newLap && timingActive === s.timingActive && String(sectorBests) === String(s.sectorBests ?? ',,')) return;
      s.sectorBests = sectorBests;
      s.timingActive = timingActive;
      if (newLap) {
        seenLap = t.lastLapMs;
        s.lastLapMs = t.lastLapMs;
        if (t.lastLapMs! < (s.bestLapMs ?? Infinity)) {
          s.bestLapMs = t.lastLapMs;
          s.lapSectors = t.lastLapSectors ?? undefined;
        }
        s.lapsCompleted++;
      }
      mpManagerRef.current?.sendPoznanLapUpdate({ ...s });
    });
  }, [mpRoomCode]);
  // Back in the room after a reconnect: the host may no longer know our times
  useEffect(() => {
    const s = mpPoznanLapRef.current;
    if (mpStatus !== 'connected' || !mpRoomCode || (!s.lapsCompleted && !s.timingActive)) return;
    mpManagerRef.current?.sendPoznanLapUpdate({ ...s });
  }, [mpStatus, mpRoomCode]);

  const introPhase = useIntro().phase;
  const opening = useIntroOn();
  /** A film is on: only the picture and its own words */
  const introOn = useVisiting() || opening;
  // Not for those who came for something else: a friend's room, layout or ghost
  useEffect(() => {
    if (isIntroOwed() && !initial.place && !initial.fromUrl && !initialRoomFromUrl && !resumeRoomSessionRef.current && !openedWithGhost) askIntro();
  }, [initial, initialRoomFromUrl]);

  // First-launch starter car showcase at the randomly assigned Wrocław mall parking lot
  // Runs right after the intro finishes or is skipped (introPhase === 'off' && !isIntroOwed())
  const starterTeleportedRef = useRef(false);
  useEffect(() => {
    if (hali.starterChosen || starterTeleportedRef.current || introOn || introPhase !== 'off' || isIntroOwed()) return;
    const spot = getHomeProperty();
    setCameraMode('walkthrough');

    // Wait until WalkthroughController is mounted before firing the teleport (StrictMode-safe!)
    const tryJump = () => {
      if (starterTeleportedRef.current || !hasPlaceSource()) return false;
      starterTeleportedRef.current = true;
      // Use the verified painted parking-bay center & aisle heading from the city tile data
      const yaw = spot.rotationY;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const sideX = Math.cos(yaw);
      const sideZ = -Math.sin(yaw);
      const bayStep = 2.6; // matches BAY = 2.6 in src/city/parking.ts
      const standX = spot.x + fwdX * 5.6;
      const standZ = spot.z + fwdZ * 5.6;

      requestTeleport(
        {
          x: standX,
          z: standZ,
          yard: true,
          cell: true,
          onArrive: () => {
            const makeStarter = (id: string, kind: ObjectKind, label: string, offset: number): SceneObject => {
              const x = spot.x + sideX * offset;
              const z = spot.z + sideZ * offset;
              return {
                id,
                kind,
                label,
                x,
                z,
                y: getGroundY(x, z),
                rotationY: yaw,
                color: CATALOG[kind].defaultColor,
                propertyId: spot.id,
              };
            };

            const starters: SceneObject[] = [
              makeStarter('starter-mx5-nb', 'mazda_mx5_nb', 'Mazda MX-5 NB (Start)', -bayStep),
              makeStarter('starter-e46-compact', 'bmw_e46_compact', 'BMW E46 Compact (Start)', 0),
              makeStarter('starter-smart-09t', 'smart_fortwo', 'Smart Fortwo 0.9T (Start)', bayStep),
            ];

            setObjects((prev) => {
              const next = [...prev.filter((o) => !o.id.startsWith('starter-')), ...starters];
              clearParkedFor(next);
              window.setTimeout(() => clearParkedFor(objectsRef.current), 600);
              return next;
            });
            // Camera forward vector is (-sin(yaw), -cos(yaw)), which points from stand back toward the 3 bays
            setLook({ carId: null, yaw, pitch: -0.06, awayCarId: null });
          },
        },
        null,
      );
      return true;
    };
    if (!tryJump()) {
      const wait = window.setInterval(() => {
        if (tryJump()) window.clearInterval(wait);
      }, 120);
      return () => window.clearInterval(wait);
    }
  }, [hali.starterChosen, introOn, introPhase]);
  const photoActive = usePhotoActive();
  const phoneOpen = usePhoneOpen();
  const isMobileDriving = isMobile && cameraMode === 'walkthrough' && Boolean(drivingCar);

  const bringRoundCar = useCallback(() => bringCar(objectsRef.current, drivingCarIdRef.current), []);

  // After a failed join too: the message stays, but we are alone
  const alone = (mpStatus === 'disconnected' || mpStatus === 'error') && !mpRoomCode;
  const solo = useSoloRace({ store: raceStore, available: alone, drivingCarId, getLiveCarPose });
  soloSampleRef.current = solo.sample;
  const raceRoom: RaceRoom | null = mpStatus === 'connected' && mpRoomCode && mpLocalPeerId ? {
    store: raceStore,
    localId: mpLocalPeerId,
    isHost: Boolean(mpManagerRef.current?.isRoomLeader()),
    drivingCarId,
    getLiveCarPose,
    send: (action) => {
      raceStore.onRaceError(null);
      mpManagerRef.current?.sendRaceAction(action);
    },
    chooseCar: () => {
      setMapOpen(false);
      setMpOpen(true);
    },
  } : solo.room;
  const racerId = raceRoom?.localId ?? mpLocalPeerId;
  const tandemId = mpStatus === 'connected' ? mpLocalPeerId : null;
  useEffect(() => (tandemId ? connectTandem(tandemId, (action) => mpManagerRef.current?.sendTandemAction(action)) : undefined), [tandemId]);
  const blind = useBlindDriver(raceStore, racerId);
  useEffect(() => { if (blind) setMapOpen(false); }, [blind]);
  const showMap = useCallback(
    (open: boolean) => {
      if (open && blind) return sayNoMap();
      setMapOpen(open);
      if (!open) resumePhoneFrom('map');
    },
    [blind],
  );
  const openMap = useCallback(() => showMap(true), [showMap]);
  const openRaceMap = () => {
    if (blind) return sayNoMap();
    setMpOpen(false);
    setMapOpen('race');
  };

  const enterWalk = useCallback(() => handleCameraModeChange('walkthrough'), [handleCameraModeChange]);
  const switchTo3d = useCallback(() => handleCameraModeChange('3d'), [handleCameraModeChange]);
  const clearSelection = useCallback(() => setSelectedId(null), []);
  const workshop = useTuningWorkshop({
    objects,
    selectedId,
    liftCars,
    getLiveCarPose,
    drivingCarId,
    seatedCarId,
    cameraMode,
    onUpdateObject: handleUpdateObject,
    isPlannerShut,
    onSwitchTo3d: switchTo3d,
    onSwitchToWalk: enterWalk,
    onOpen: clearSelection,
    showToast,
  });

  const padHints = usePadHints();
  useGamepad({
    walkthrough: cameraMode === 'walkthrough',
    drivingCarId,
    riding: Boolean(ridingCar),
    sitting: Boolean(sittingSofaId),
    enterWalkthrough: () => handleCameraModeChange('walkthrough'),
    onConnected: (device) =>
      showToast(
        device === 'wheel'
          ? 'Kierownica podłączona'
          : device === 'new-wheel'
            ? 'Wykryto kierownicę lub inny kontroler. Ustaw go przyciskiem „Kierownica”'
            : cameraMode === 'walkthrough'
              ? 'Pad podłączony'
              : 'Pad podłączony. Przycisk Menu: spacer po hali'
      ),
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

  const selected = selectedId ? objects.find((o) => o.id === selectedId) : undefined;
  const workshopButton = workshop.canOpen && workshop.liftCar && (
    <button type="button" className="btn-secondary" onClick={(e) => { e.currentTarget.blur(); workshop.open(); }} title={`Na podnośniku: ${workshop.liftCar.label}`}>
      <Wrench size={16} /> Warsztat {!isMobile && <kbd>{padHints && cameraMode === 'walkthrough' ? 'Menu' : 'U'}</kbd>}
    </button>
  );

  return (
    <div className={`app-shell ${isMobileDriving ? 'mobile-driving' : ''} ${photoActive ? 'photo-mode' : ''} ${introOn ? 'intro-mode' : ''}`}>
      {!isMobileDriving && (
        <TopBar
          cameraMode={cameraMode}
          onCameraModeChange={handleCameraModeChange}
          showGrid={showGrid}
          onToggleGrid={handleToggleGrid}
          showOpenDoors={showOpenDoors}
          onToggleOpenDoors={handleToggleOpenDoors}
          showLabels={showLabels}
          onToggleLabels={handleToggleLabels}
          gateOpen={gateOpen}
          onToggleGate={handleToggleGate}
          settingsOpen={settingsOpen}
          onToggleSettings={handleToggleSettings}
          mpOpen={mpOpen}
          mpPlayerCount={mpPlayers.length}
          mpConnected={mpStatus === 'connected' && mpRoomCode !== null}
          onToggleMultiplayer={handleToggleMultiplayer}
        />
      )}

      <main className="viewport-wrap">
        <ActStack />
        <CityHud />
        <ResumeFade on={resuming} />
        <LoadingFade />
        <IntroHud onWalk={enterWalk} />
        {!isMobileDriving && (
          <StatusLine
            fpsRef={fpsRef}
            onOpen={() => {
              setSettingsTab('world');
              setSettingsOpen(!(settingsOpen && settingsTab === 'world'));
            }}
          />
        )}
        {settingsOpen && !isMobileDriving && (
          <SettingsPanel
            tab={settingsTab}
            onTab={setSettingsTab}
            onClose={handleCloseSettings}
            rayTracing={rayTracing}
            onToggleRayTracing={handleToggleRayTracing}
            onIntro={alone && !seatedCarId && !isRoundOn() ? askIntro : undefined}
          />
        )}
        {statusMessage && <div className="toast" role="status">{statusMessage}</div>}

        {ceilingWarning && ceilingDistCm !== null && (
          <div className="viewport-ceiling-alert" role="alert">
            <AlertTriangle size={16} />
            <span>
              {ceilingDistCm <= 0
                ? `Auto wchodzi w sufit (${ceilingDistCm} cm). Obniż podnośnik`
                : `Uwaga na sufit: nad dachem zostało ${ceilingDistCm} cm`}
            </span>
          </div>
        )}

        {workshop.car && (
          <TuningWorkshop
            car={workshop.car}
            category={workshop.category}
            onCategoryChange={workshop.setCategory}
            onChange={workshop.updateTuning}
            onClose={workshop.close}
            bill={workshop.bill}
            cars={workshop.cars}
            onSwitchCar={workshop.switchTo}
          />
        )}

        {!workshop.car && cameraMode !== 'walkthrough' && (selected || workshop.canOpen) && (
          <div className="dock">
            {selected && (
              <>
                <strong>{selected.label}</strong>
                <div className="segment" role="group" aria-label="Co robi mysz">
                  <button type="button" className={transformMode === 'translate' ? 'active' : ''} aria-pressed={transformMode === 'translate'} onClick={() => setTransformMode('translate')} title="Przesuwanie (G)">
                    <Move size={16} /> Przesuń
                  </button>
                  <button type="button" className={transformMode === 'rotate' ? 'active' : ''} aria-pressed={transformMode === 'rotate'} onClick={() => setTransformMode('rotate')} title="Obracanie (R)">
                    <RotateCw size={16} /> Obróć
                  </button>
                </div>
              </>
            )}
            {workshopButton}
            {selectedCar && (
              <button type="button" className="btn-primary" onClick={() => handleDriveSelectedCar(selectedCar.id)} title="Wsiądź do zaznaczonego auta">
                Wsiądź i jedź {!isMobile && <kbd>F</kbd>}
              </button>
            )}
          </div>
        )}

        <Scene
          raceStore={raceStore}
          objects={sceneObjects}
          selectedId={selectedId}
          onSelect={handleSelectObject}
          onUpdateObject={handleUpdateObject}
          onTrailerChange={handleTrailerChange}
          onParkCar={handleParkCar}
          cameraMode={cameraMode}
          transformMode={transformMode}
          showGrid={showGrid}
          showOpenDoors={showOpenDoors}
          showLabels={showLabels && !workshop.car && !introOn}
          gateOpen={gateOpen}
          rayTracing={rayTracing}
          liftCars={liftCars}
          showTurningPath={showTurningPath}
          turnDirection={turnDirection}
          turnProgress={turnProgress}
          turnStraightDist={turnStraightDist}
          openDoorCarIds={openDoorCarIds}
          drivingCarId={drivingCarId}
          ride={ride}
          drivingCameraView={drivingCameraView}
          sittingSofaId={sittingSofaId}
          kebabsRemaining={kebabsRemaining}
          eatKebabSeq={eatKebabSeq}
          onNearbyCarChange={setNearbyCarId}
          onNearbySofaChange={setNearbySofaId}
          onStandUpSofa={handleStandUpSofa}
          onWalkthroughCarClick={handleWalkthroughCarClick}
          onInteractKey={handleWalkthroughInteractKey}
          onTakeWheel={handleTakeWheel}
          onToggleGate={handleToggleGate}
          onToggleDrivingCamera={handleToggleDrivingCamera}
          onPointerLockChange={setPointerLocked}
          fpsRef={fpsRef}
          remoteCarStatesRef={remoteCarStatesRef}
          carOccupants={carOccupants}
          carPassengers={carPassengers}
          onLocalCarStateSample={handleLocalCarStateSample}
          workshopFocus={workshop.focus}
          playerAvatars={playerAvatars}
        />

        <WheelPanel />

        <PhotoMode
          available={cameraMode === 'walkthrough'}
          inRoom={mpRoomCode !== null}
          context={`${cameraMode}:${drivingCarId}:${ride?.carId}:${sittingSofaId}`}
        />

        <MultiplayerPanel
          open={mpOpen}
          isMobile={isMobile}
          onClose={() => setMpOpen(false)}
          status={mpStatus}
          error={mpError}
          takenCode={mpTakenCode}
          notice={mpNotice}
          appVersion={APP_VERSION}
          viaServer={mpManagerRef.current?.isServerRoom() ?? false}
          halls={mpHalls}
          hallMode={mpManagerRef.current?.getHallMode() ?? null}
          roomCode={mpRoomCode}
          initialJoinCode={initialRoomFromUrl}
          nickname={mpNickname}
          onNicknameChange={handleMpNicknameChange}
          players={titledPlayers}
          localPeerId={mpLocalPeerId}
          cars={allCars}
          drivingCarId={drivingCarId}
          onCreateRoom={handleMpCreateRoom}
          onJoinRoom={handleMpJoinRoom}
          onLeaveRoom={handleMpLeaveRoom}
          onCopyRoomLink={handleMpCopyRoomLink}
          onSelectCarToDrive={handleDriveSelectedCar}
          onRideCar={handleRideCar}
          onExitCar={drivingCarId ? handleExitCar : handleLeaveRide}
          raceSlot={raceRoom && <>
            <RaceRoomButton room={raceRoom} onOpen={openRaceMap} />
            <ChameleonRoomButton bringCar={bringRoundCar} onDone={() => setMpOpen(false)} />
            <TandemRoomButton onDone={() => setMpOpen(false)} />
          </>}
          voiceSlot={<VoicePanel voice={voice} localPeerId={mpLocalPeerId} />}
          speakingPeerIds={voice.speaking}
        />
        <VoiceHudChip voice={voice} localPeerId={mpLocalPeerId} inRoom={Boolean(mpRoomCode)} />
        {(mpStatus === 'connected' || mpStatus === 'reconnecting') && mpRoomCode !== null && !workshop.car && (
          <ChatPanel isMobile={isMobile} localPeerId={mpLocalPeerId} onSend={sendChat} />
        )}

        <TrackTimerHUD active={cameraMode === 'walkthrough' && Boolean(drivingCar)} />
        <BogdanShuttleHUD active={cameraMode === 'walkthrough' && Boolean(drivingCar)} />
        <TrailerHUD active={cameraMode === 'walkthrough' && Boolean(drivingCar)} />
        <PoznanHUD active={cameraMode === 'walkthrough'} driving={Boolean(drivingCar)} passenger={Boolean(ridingCar)} stolen={Boolean(drivingCar && isStolen(drivingCar.id))} />

        {cameraMode === 'walkthrough' && drivingCar && (
          <PaintShopPanel car={drivingCar} isMobile={isMobile} onUpdateObject={handleUpdateObject} />
        )}

        {mpStatus === 'connected' && mpRoomCode !== null && (
          <F1LeaderboardHUD
            players={mpPlayers}
            localPeerId={mpLocalPeerId}
            objects={hallObjects}
            isMobile={isMobile}
          />
        )}

        {raceRoom && !mapOpen && !workshopOpen && !mpOpen && (
          <RaceHud room={raceRoom} onOpen={openRaceMap} />
        )}
        {raceRoom && <StageEnv room={raceRoom} />}
        {raceRoom && !mapOpen && !workshopOpen && cameraMode === 'walkthrough' && !photoActive && (
          <RallyHud room={raceRoom} seatedCarId={seatedCarId} />
        )}

        {raceRoom && (
          <ChameleonHud
            hidden={!!mapOpen || workshopOpen || mpOpen || photoActive}
            isMobile={isMobile} drivingCarId={drivingCarId} getLiveCarPose={getLiveCarPose} bringCar={bringRoundCar} onOpenMap={openMap}
          />
        )}

        <TandemHud
          active={cameraMode === 'walkthrough' && !photoActive && !mapOpen && !workshopOpen && !mpOpen}
          drivingCarId={drivingCarId} car={objects.find((o) => o.id === drivingCarId)} raceStore={raceStore} localPeerId={racerId}
        />

        <MeetHud
          active={!photoActive && !workshopOpen && !mapOpen}
          touch={isMobile}
          objects={objects}
          players={mpPlayers}
          localPeerId={mpLocalPeerId}
          drivingCarId={drivingCarId}
          getLiveCarPose={getLiveCarPose}
        />
        <EventHud
          active={!photoActive && !workshopOpen && !mapOpen}
          touch={isMobile}
          players={mpPlayers}
          localPeerId={mpLocalPeerId}
          drivingCarId={cameraMode === 'walkthrough' ? drivingCarId : null}
          raceRoom={raceRoom}
          getLiveCarPose={getLiveCarPose}
        />
        <RescueHud active={cameraMode === 'walkthrough' && !photoActive} isMobile={isMobile} raceStore={raceStore} localPeerId={racerId} />
        <ExamHud active={cameraMode === 'walkthrough'} hidden={photoActive} isMobile={isMobile} raceStore={raceStore} localPeerId={racerId} />
        <ExamCar
          active={cameraMode === 'walkthrough' && !photoActive}
          ready={isLayoutReady}
          free={!seatedCarId && !nearbyCarId && !sittingSofaId}
          driving={drivingCar}
          touch={isMobile}
          objects={objects}
          isUsed={isCarUsed}
          editObjects={editObjects}
          onEnter={handleEnterCar}
          onGiveUp={giveUpCar}
        />
        <MoneyHud
          active={cameraMode === 'walkthrough' && !photoActive}
          driving={drivingCar}
          canSteal={!seatedCarId && !nearbyCarId && !nearbySofaId && !sittingSofaId}
          besideCar={!seatedCarId && nearbyCarId !== null && !sittingSofaId}
          touch={isMobile}
          getLiveCarPose={getLiveCarPose}
          raceStore={raceStore}
          localPeerId={racerId}
          onSteal={handleStealCar}
          onSell={handleSellCar}
        />
        <KukirinHud
          active={cameraMode === 'walkthrough' && !photoActive}
          driving={drivingCar}
          onFoot={!seatedCarId && !sittingSofaId}
          touch={isMobile}
          objects={objects}
          getLiveCarPose={getLiveCarPose}
        />
        <ScooterHud active={cameraMode === 'walkthrough'} hidden={photoActive} onFoot={!seatedCarId && !sittingSofaId} atHand={Boolean(nearbyCarId || nearbySofaId)} touch={isMobile} />
        <CourierHud
          active={cameraMode === 'walkthrough' && !photoActive}
          driving={drivingCar}
          onFoot={!seatedCarId && !sittingSofaId}
          touch={isMobile}
          getLiveCarPose={getLiveCarPose}
        />
        <RentHud
          active={cameraMode === 'walkthrough' && !photoActive}
          hidden={photoActive}
          driving={drivingCar}
          onFoot={!seatedCarId}
          atHand={Boolean(nearbyCarId || nearbySofaId || sittingSofaId)}
          touch={isMobile}
          objects={getObjects}
          editObjects={editObjects}
          getLiveCarPose={getLiveCarPose}
          room={getRentRoom}
          nickname={mpNickname}
          exitCar={handleExitCar}
        />
        <VitalsHud active={cameraMode === 'walkthrough' && !photoActive} onFoot={!seatedCarId && !sittingSofaId} />
        <DealerHud
          active={cameraMode === 'walkthrough' && !photoActive}
          ready={isLayoutReady}
          free={!seatedCarId && !nearbyCarId && !nearbySofaId && !sittingSofaId}
          driving={drivingCar}
          touch={isMobile}
          objects={objects}
          getLiveCarPose={getLiveCarPose}
          isUsed={isCarUsed}
          editObjects={editObjects}
          onEnter={handleEnterCar}
          onGiveUp={giveUpCar}
          showToast={showToast}
        />
        <BarnHud
          active={cameraMode === 'walkthrough' && !photoActive}
          ready={isLayoutReady}
          driving={drivingCar}
          onFoot={!seatedCarId && !sittingSofaId}
          touch={isMobile}
          objects={objects}
          getLiveCarPose={getLiveCarPose}
          editObjects={editObjects}
          onTrailer={handleTrailerChange}
          showToast={showToast}
        />
        <AssemblyHud
          active={cameraMode === 'walkthrough' && !photoActive}
          ready={isLayoutReady}
          driving={drivingCar}
          onFoot={!drivingCar && !seatedCarId && !sittingSofaId}
          touch={isMobile}
          objects={objects}
          isUsed={isCarUsed}
          getLiveCarPose={getLiveCarPose}
          editObjects={editObjects}
        />
        <HoodHud
          active={cameraMode === 'walkthrough' && !photoActive && !seatedCarId && !sittingSofaId}
          touch={isMobile}
          driving={drivingCar}
          objects={objects}
          getLiveCarPose={getLiveCarPose}
        />
        <BarHud
          active={cameraMode === 'walkthrough' && !photoActive}
          free={!drivingCar && !seatedCarId && !nearbyCarId && !nearbySofaId && !sittingSofaId}
          touch={isMobile}
        />
        <RoadHud
          active={cameraMode === 'walkthrough' && !photoActive}
          carId={drivingCarId}
          free={!seatedCarId && !sittingSofaId}
          players={mpPlayers}
        />
        <SightsHud
          active={cameraMode === 'walkthrough' && !photoActive}
          drivingId={drivingCar?.id ?? null}
          onFoot={!seatedCarId && !nearbyCarId && !nearbySofaId && !sittingSofaId}
          touch={isMobile}
          raceStore={raceStore}
          localPeerId={racerId}
          getLiveCarPose={getLiveCarPose}
        />
        <MovingHud active={cameraMode === 'walkthrough' && !photoActive} touch={isMobile} onTrailer={(type) => handleTrailerChange({ type })} />
        <ZoneHud active={cameraMode === 'walkthrough' && !photoActive} />
        <HorseHud active={cameraMode === 'walkthrough' && !photoActive} />
        <StuntHud active={cameraMode === 'walkthrough' && !photoActive} />
        <GhostHud
          active={cameraMode === 'walkthrough' && !photoActive}
          ready={!resuming}
          cars={allCars}
          drivingCarId={drivingCarId}
          nickname={mpNickname}
          onDrive={handleDriveSelectedCar}
        />
        <TramHud active={cameraMode === 'walkthrough' && !photoActive} raceStore={raceStore} localPeerId={racerId} />
        <PoliceHud active={cameraMode === 'walkthrough'} raceStore={raceStore} localPeerId={racerId} drivingCar={drivingCar} />
        <ArrestHud />
        <JailHud active={cameraMode === 'walkthrough'} seated={seatedCarId !== null} />

        <TravelHud
          active={cameraMode === 'walkthrough'}
          drivingCarId={drivingCarId}
          passenger={Boolean(ridingCar)}
          localPeerId={racerId}
          raceStore={raceStore}
          getLiveCarPose={getLiveCarPose}
          onOpenMap={openMap}
        />

        <GameMap
          raceRoom={raceRoom}
          showMinimap={cameraMode === 'walkthrough' && !blind}
          isMobile={isMobile}
          open={!!mapOpen}
          onOpenChange={showMap}
          editRace={mapOpen === 'race'}
          objects={hallObjects}
          players={mpPlayers}
          localPeerId={mpLocalPeerId}
          drivingCarId={seatedCarId}
          getLiveCarPose={getLiveCarPose}
        />

        <Phone
          active={cameraMode === 'walkthrough' && !photoActive && !workshopOpen && !mapOpen}
          touch={isMobile}
          inRoom={mpStatus === 'connected' && mpRoomCode !== null}
          players={mpPlayers}
          chatPeerId={mpLocalPeerId}
          localPeerId={racerId}
          objects={objects}
          driving={drivingCar}
          passenger={Boolean(ridingCar)}
          raceStore={raceStore}
          onMap={openMap}
          onRaceMap={openRaceMap}
          bringCar={bringRoundCar}
          onRoom={() => setMpOpen(true)}
          onSend={sendChat}
          localNick={mpNickname || 'Ty'}
          onPreviewProperty={handlePreviewProperty}
          onOpenFlagCreator={handleOpenFlagCreator}
          onRentProperty={handleRentProperty}
          onJoinCrewAd={handleJoinCrewAd}
          onLeaveProperty={handleLeaveProperty}
          onToast={showToast}
        />

        <HaliniarstwoHud
          active={cameraMode === 'walkthrough' && !photoActive && !workshopOpen && !mapOpen}
          objects={hallObjects}
          onFoot={!seatedCarId && !sittingSofaId}
          onRentProperty={handleRentProperty}
          onStealSceneFlag={handleStealSceneFlag}
          onToast={showToast}
        />

        {cameraMode !== 'walkthrough' && hali.previewPropertyId && (() => {
          const previewProp = propertyById(hali.previewPropertyId);
          if (!previewProp) return null;
          const isMine = hali.homePropertyId === previewProp.id;
          const displayLabel = getGarageDisplayName(previewProp);
          return (
            <div className="property-preview-banner" role="status">
              <div>
                <strong>Podgląd {cameraMode === '2d' ? '2D' : '3D'}: {displayLabel}</strong>
                <small>
                  {previewProp.district} · {previewProp.areaM2} m² ·{' '}
                  {previewProp.weeklyRent > 0 ? `${zl(previewProp.weeklyRent)}/tydz.` : 'Darmowy parking'}
                </small>
              </div>
              {previewProp.weeklyRent > 0 && !isMine && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    const res = handleRentProperty(previewProp.id, [mpNickname || 'Ty']);
                    showToast(res.message);
                  }}
                >
                  Wynajmij
                </button>
              )}
              {isMine && previewProp.weeklyRent > 0 && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setGpsGoal({ x: previewProp.x, z: previewProp.z, name: displayLabel });
                    clearJustRentedProperty();
                    handleExitPreview();
                    showToast(`Trasa GPS: ${displayLabel}`);
                  }}
                >
                  Jedź do – {displayLabel}
                </button>
              )}
              <button type="button" onClick={handleExitPreview}>
                Wróć do gry
              </button>
            </div>
          );
        })()}

        {/* Unmounting lets go of every pedal, auto-gas included: nobody drives blind under the map, nor with the phone out */}
        {isMobileDriving && drivingCar && !mapOpen && !photoActive && !phoneOpen && (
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

        {cameraMode === 'walkthrough' && !drivingCar && !ridingCar && !sittingSofa && <OnFootControls isMobile={isMobile} />}

        {cameraMode === 'walkthrough' && !isMobileDriving && (
          <WalkthroughHUD
            workshopButton={workshop.car ? null : workshopButton}
            locked={pointerLocked}
            gateOpen={gateOpen}
            onToggleGate={handleToggleGate}
            drivingCameraView={drivingCameraView}
            onToggleDrivingCamera={handleToggleDrivingCamera}
            nearbyCar={nearbyCar}
            isNearbyDoorOpen={Boolean(nearbyCar && openDoorCarIds[nearbyCar.id])}
            nearbyFreeSeats={getFreeSeats(nearbyCar)}
            drivingCar={drivingCar}
            ridingCar={ridingCar}
            wheelFree={Boolean(ridingCar && !carOccupants[ridingCar.id])}
            onRideCar={handleRideCar}
            onLeaveRide={handleLeaveRide}
            onTakeWheel={handleTakeWheel}
            nearbySofa={nearbySofa}
            sittingSofa={sittingSofa}
            kebabsRemaining={kebabsRemaining}
            onEatKebab={handleEatKebab}
            onSitSofa={handleSitSofa}
            onStandUpSofa={handleStandUpSofa}
            onOpenDoor={handleOpenCarDoor}
            onCloseDoor={handleCloseCarDoor}
            onEnterCar={handleEnterCar}
            onExitCar={handleExitCar}
          />
        )}

        {cameraMode !== 'walkthrough' && !introOn && (
          <Sidebar
            collapsed={sidebarCollapsed}
            onToggleCollapse={handleToggleSidebar}
            objects={hallObjects}
            selectedId={selectedId}
            onSelect={handleSelectObject}
            onUpdateObject={handleUpdateObject}
            onAddObject={handleAddObject}
            onBuyCustomGarageFlag={handleBuyCustomGarageFlag}
            onBuyMotorsportFlag={handleBuyMotorsportFlag}
            onSaveGarageFlag={handleSaveGarageFlag}
            onPlaceBackpackItem={handlePlaceBackpackItem}
            onToast={showToast}
            requestedTab={requestedSidebarTab}
            onDuplicateObject={handleDuplicateObject}
            onDeleteObject={handleDeleteObject}
            liftCars={liftCars}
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
            autosaves={autosaves}
            activeAutosaveRoom={activeAutosaveRoom}
            onManualAutosave={handleManualAutosave}
            onLoadAutosave={handleLoadAutosave}
            onDownloadAutosave={handleDownloadAutosave}
          />
        )}
      </main>
    </div>
  );
}

export default App;
