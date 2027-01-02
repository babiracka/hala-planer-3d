import { isIntroOwed } from './intro/introSeen';
import { DrawBar } from './installations/DrawBar';
import { CatalogBar } from './planner/CatalogBar';
import { GroupBar } from './planner/GroupBar';
import { wayOf, type Side } from './planner/align';
import { isHidden, revealLayerOf, useHiddenLayers } from './planner/layers';
import { toggleOrtho } from './planner/ortho';
import { saveSet } from './planner/sets';
import { groupSpot } from './planner/spot';
import { editGroup, getGroup, movedBy, onGroupEdit, setGroup, turnedBy, useGroup } from './planner/group';
import { getSnap, snapAngle, useSnap } from './planner/snap';
import { setPlanDay } from './utils/envState';
import { forgetEdits, redoEdit, rememberEdit, undoEdit } from './planner/history';
import { cancelCarry, copyOf, copyToClipboard, getCarried, onCarriedPlaced, paste, useCarried } from './planner/carry';
import { onFittingPlaced, onHolesWanted, onRunFinished, useDrawing } from './installations/draw';
import { fittingType, sanitizeFitting } from './installations/fitting';
import { drillFor } from './installations/holes';
import { placeRun, runLength, runName } from './installations/run';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Move, RotateCw, Wrench } from 'lucide-react';
import {
  CameraMode,
  PlanView,
  shownLabel,
  CATALOG,
  HALL,
  isKartKind,
  LIFT_SPECS,
  ObjectKind,
  SceneObject,
  TransformMode,
} from './types';
import { areTrackKartsDue, createHalinaInitialObjects, createInitialLayout, createKartObjects, withTrackKarts } from './data/initialLayout';
import { getGroundY, YARD } from './utils/geometry';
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
import { hasRoof, ROOFS, toggledRoof } from './roof/roof';
import { playRoof } from './assembly/sound';
import { tunedCarHeight } from './utils/carTuning';
import {
  bringTrailerHome, isOnRemoteAutopilot, isTrailerStill, loadPose, parkCar, receiveRig, resolveTrailer, rig, supersedeTrailer,
  withTrailer, type Pose2D, type TrailerPatch,
} from './utils/trailer';
import { BOGDAN_HOME, bogdanRuntime } from './utils/bogdanShuttle';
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
import { forgetWalkPose, Scene } from './components/Scene';
import { preloadCars } from './components/objects/GlbCarModel';
import { TopBar } from './components/ui/TopBar';
import { lazyPanel, preloadPanels } from './utils/lazyPanel';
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
import { CharacterEditor } from './character/CharacterEditor';
import { subscribeMyLook } from './character/myLook';
import { Phone } from './phone/Phone';
import { resumePhoneFrom, usePhoneOpen } from './phone/phoneStore';
import { getTeleport, requestTeleport } from './travel/teleport';
import { clearParkedFor } from './city/parkedCars';
import { HaliniarstwoHud } from './haliniarstwo/HaliniarstwoHud';
import { isHaliniarstwoOn } from './haliniarstwo/enabled';
import { bogdanSpot, cityHome, homeCarSpot, isNearHome, parkCarsAtHome } from './haliniarstwo/parkCars';
import { canPlaceInProperty } from './haliniarstwo/prices';
import { bannerDisplayName, MOTORSPORT_FLAGS } from './haliniarstwo/banners';
import { nearestProperty, propertyById, propertyLocalToWorld, walkFront, worldToPropertyLocal, type GarageProperty } from './haliniarstwo/properties';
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
  packObject,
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
import { MechanicHud } from './mechanic/MechanicHud';
import { cancelJob, useMechanicObjects } from './mechanic/jobs';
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
import { earn, isEconomyOn, zl } from './economy/wallet';
import { COLORS } from './traffic/trafficModels';
import { customerInHallGate, takeTrafficCar } from './traffic/trafficSim';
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
import { rememberLastCar } from './utils/lastCar';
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
import { moveToMeasuredHall } from './utils/hallResize';
import { tidyAfterBreak } from './utils/parkHome';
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
import { LoadingFade, useSceneWarm } from './components/SceneWarmup';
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
import { backToOwnMode, gameMode, isNormalMode, isRoomMode, isRoomToMake, makeRoomInMode, takeRoomToMake, type GameMode } from './mode/gameMode';
import { dropFromGarage, isBoughtId, isHomeHall, keepInGarage, LAYOUT_KEY, saveGarage, setHomeHall, setStarterDue, STARTER_PREFIX, takeFromGarage } from './mode/garage';
import { buyThings, carBlock, isCarKind, shopPrice } from './mode/shop';
import { BOGDAN_CAR, careerStart, withoutFriendsCars } from './mode/start';
import { isExamCar } from './licence/exam';
import { isOnSite } from './city/bounds';
import './components/ui/touchLayout.css';
import { InteractLayer } from './interact/InteractLayer';
import { WorldAct } from './interact/WorldAct';
import { carSide } from './interact/places';

/** Read before the ghost takes itself out of the address bar */
const openedWithGhost = window.location.hash.length > 1;

/** The gate opens from this far (m, from the middle of the hall) */
const GATE_REACH = 150;

const STORAGE_KEY = LAYOUT_KEY;
const STARTERS: readonly ObjectKind[] = ['mazda_mx5_nb', 'bmw_e46_compact', 'smart_fortwo'];
const WALL_FLAG_PREFIX = 'garage-wall-flag-';
/** The cars on offer carry the player's id: in a room everybody has their own three */
const starterPrefix = (): string => `${STARTER_PREFIX}${getHaliniarstwo().playerId}-`;
/** Without the tuning a saved set may bring: that is not in the price */
const asMyCar = ({ tuning: _tuning, ...car }: SceneObject): SceneObject => {
  const { playerId, homePropertyId } = getHaliniarstwo();
  return { ...car, ownerId: playerId, keyAccess: 'crew', propertyId: homePropertyId };
};
const NOT_FOR_FREE = 'Dostępne tylko w trybie kreatywnym';
/** A new career begins with picking one of three cars at a shopping mall */
const isStarterDue = (): boolean => isHaliniarstwoOn() && !getHaliniarstwo().starterChosen;
const startLayout = (): SceneObject[] => (isNormalMode() ? careerStart(createInitialLayout(), isStarterDue()) : createInitialLayout());
/** How often the hall of the normal mode saves itself (ms) */
const GARAGE_SAVE_MS = 10_000;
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
    return { ...fromUrl, objects: bringTrailerHome(parkCarsAtHome(fromUrl.objects)), fromUrl: true };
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
          const halina = createHalinaInitialObjects();
          objs = [...objs, ...(isNormalMode() ? withoutFriendsCars(halina) : halina)];
        }
        // Saved before there were go-karts
        if (!saved.objects.some((o) => isKartKind(o.kind))) objs = [...objs, ...createKartObjects()];
        if (areTrackKartsDue('solo')) objs = withTrackKarts(objs);
        return { ...saved, objects: bringTrailerHome(parkCarsAtHome(objs)), fromUrl: false };
      }
    }
  } catch {
    // Fallback to default layout
  }
  return { objects: startLayout(), fromUrl: false };
}

const Sidebar = lazyPanel(() => import('./components/ui/Sidebar').then((m) => m.Sidebar));
const TuningWorkshop = lazyPanel(() => import('./components/ui/TuningWorkshop').then((m) => m.TuningWorkshop));

/** The places one can plan at in the normal mode: the estate and our own place in the city */
type Area = 'estate' | 'home';
const areaOf = (x: number, z: number): Area | null => (isOnSite(x, z) ? 'estate' : isNearHome(x, z) ? 'home' : null);

/** Closing the walkthrough takes the player off the streets: no way home in the rent round, no way out of a chase */
function isPlannerShut(preview = false): boolean {
  if (localPlayerPose.mode === 'plan') return false;
  const { x, z } = localPlayerPose;
  const why = policeBlock() ?? (rentTravelBlock() ? 'W trakcie rundy planer działa tylko przy hali' : null)
    ?? (isNormalMode() && !preview && areaOf(x, z) === null ? 'W trybie normalnym planer działa tylko przy hali' : null);
  if (why) showCityNotice(why);
  return why !== null;
}
/**
 * To the front of a place of ours, whatever the ban on fast travel says: or we would be left without a car.
 * From the planner, the next walk begins afresh
 */
function bringToFront(place: GarageProperty): void {
  if (localPlayerPose.mode === 'plan') return forgetWalkPose();
  const { x, z } = walkFront(place);
  requestTeleport({ x, z, yard: true, cell: true }, null);
}
const ARROWS: Record<string, Side> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const LOCKED_NOTE = 'Zablokowane. Klawisz L odblokowuje';
/** Stolen cars are part of the rent round: the planner leaves them where they are */
const isPlannerLocked = (id: string): boolean => isRoundOn() && isStolen(id);

export function App() {
  const initial = useMemo(() => {
    const loaded = loadSavedInitialState();
    // Refreshed: back to where we were. A shared layout is a fresh start
    const due = isStarterDue();
    setStarterDue(due);
    const place = loaded.fromUrl || (due && !loadRoomSession()) ? null : loadPlace();
    if (place) loaded.objects = withSavedCars(loaded.objects, place);
    loaded.objects = keepRent(loaded.objects, loadSoloRound());
    setAllLiftRestHeights(loaded.objects);
    // Going back into a room: the hall we get there may not be ours
    if (loadRoomSession()) setHomeHall(false);
    preloadCars(loaded.objects.map((o) => o.kind));
    return { ...loaded, place };
  }, []);
  const [objects, setObjects] = useState<SceneObject[]>(initial.objects);
  const objectsRef = useRef<SceneObject[]>(objects);
  // Only when the state has changed: a render of something else may come before an edit of ours gets there
  const shownObjectsRef = useRef(objects);
  if (shownObjectsRef.current !== objects) {
    shownObjectsRef.current = objects;
    objectsRef.current = objects;
  }
  /** What stands in the hall, without the bookkeeping of the rent round */
  const hallObjects = useMemo(() => withoutRent(objects), [objects]);
  useEffect(() => setRentObjects(objects), [objects]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>(
    initial.place || (isStarterDue() && !getRoomCodeFromUrl() && !loadRoomSession()) ? 'walkthrough' : '3d'
  );
  const [planView, setPlanView] = useState<PlanView>('3d');
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showOpenDoors, setShowOpenDoors] = useState<boolean>(false);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showDimensions, setShowDimensions] = useState<boolean>(false);
  const [gateOpen, setGateOpen] = useState<boolean>(true);
  // Default to fast 60 FPS standard mode (no heavy post-fx / planar mirror) for smooth multiplayer
  const [rayTracing, setRayTracing] = useState<boolean>(false);
  const isMobile = useIsMobile();
  const sceneWarm = useSceneWarm();
  useEffect(() => { if (sceneWarm) void preloadPanels(); }, [sceneWarm]);
  const [raceStore] = useState(createRaceStore);
  const [mapOpen, setMapOpen] = useState<boolean | 'race'>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => detectMobileDevice());
  const [requestedSidebarTab, setRequestedSidebarTab] = useState<{ tab: 'garage'; seq: number } | null>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);

  const handleToggleGrid = useCallback(() => setShowGrid((v) => !v), []);
  const handleToggleOpenDoors = useCallback(() => setShowOpenDoors((v) => !v), []);
  const handleToggleLabels = useCallback(() => setShowLabels((v) => !v), []);
  const handleToggleDimensions = useCallback(() => setShowDimensions((v) => !v), []);
  const handleToggleGate = useCallback(() => {
    const { mode, x, z } = localPlayerPose;
    if (mode !== 'plan' && Math.hypot(x - HALL.LENGTH / 2, z - HALL.WIDTH / 2) > GATE_REACH
      && !(isHaliniarstwoOn() && nearestProperty(x, z, 60))) {
      return setStatusMessage('Za daleko od hali, żeby ruszyć bramę');
    }
    if (gateOpen && customerInHallGate()) return setStatusMessage('Poczekaj, aż auto klienta przejedzie przez bramę');
    setGateOpen((v) => !v);
  }, [gateOpen]);
  const handleToggleRayTracing = useCallback(() => setRayTracing((v) => !v), []);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('world');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const handleToggleSettings = useCallback(() => setSettingsOpen((v) => !v), []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  const handleToggleSidebar = useCallback(() => setSidebarCollapsed((v) => !v), []);
  const handleToggleTurningPath = useCallback(() => setShowTurningPath((v) => !v), []);
  /** Where the walk was left for the planner. null: it began there */
  const planFromRef = useRef<Area | 'away' | null>(null);
  const notePlanFrom = useCallback(() => {
    const { mode, valid, x, z } = localPlayerPose;
    if (valid && mode !== 'plan') planFromRef.current = areaOf(x, z) ?? 'away';
  }, []);
  const handleCameraModeChange = useCallback((mode: CameraMode) => {
    if (mode !== 'walkthrough') {
      if (isPlannerShut()) return;
      notePlanFrom();
    }
    if (mode === 'walkthrough' && getHaliniarstwo().previewPropertyId) {
      setPreviewProperty(null);
    }
    setCameraMode(mode);
    if (mode === 'walkthrough') {
      setSelectedId(null);
    } else {
      setPlanView(mode);
      setDrivingCarId(null);
      mpManagerRef.current?.claimCar(null); // also a passenger's seat
      setNearbyCarId(null);
      setOpenDoorCarIds({});
    }
  }, [notePlanFrom]);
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
    const inPlan = localPlayerPose.mode === 'plan';
    const at = getLiveCarPose(carId) ?? objectsRef.current.find((o) => o.id === carId);
    // In the normal mode only within the estate or our place in the city, and from the planner too
    const from = inPlan ? planFromRef.current : areaOf(localPlayerPose.x, localPlayerPose.z);
    const area = at ? areaOf(at.x, at.z) : null;
    const apart = isNormalMode() && at && !(area && (from === area || (inPlan && from === null && !getHaliniarstwo().previewPropertyId)));
    if (apart && inPlan) {
      showCityNotice('To auto stoi za daleko od ciebie');
      return true;
    }
    const block = inPlan ? null : rentTravelBlock() ?? (apart ? 'Do tego auta trzeba dojść' : null);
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
  /** The room began with our own hall */
  const madeRoomRef = useRef(false);
  /** The room was joined from the panel just now: not resumed after a reload */
  const joinedByHandRef = useRef(false);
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

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  /** `more`: with Shift it joins what is selected already, or leaves it */
  const handleSelectObject = useCallback((id: string | null, more = false) => {
    if (id && more) {
      const before = getGroup().length ? getGroup() : selectedIdRef.current ? [selectedIdRef.current] : [];
      const next = before.includes(id) ? before.filter((o) => o !== id) : [...before, id];
      setSelectedId(next.length === 1 ? next[0] : null);
      setGroup(next);
      return;
    }
    setGroup([]);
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

  /** Several edits in one tick build on each other, and what they computed is known at once */
  const editObjects = useCallback((edit: (prev: SceneObject[]) => SceneObject[]): SceneObject[] => {
    const next = edit(objectsRef.current);
    objectsRef.current = next;
    setObjects(next);
    return next;
  }, []);

  /** An edit by hand in the planner: Ctrl+Z takes it back */
  const planEdit = useCallback((edit: (prev: SceneObject[]) => SceneObject[]): SceneObject[] => {
    const before = objectsRef.current;
    const next = editObjects(edit);
    rememberEdit(before, next);
    return next;
  }, [editObjects]);
  useEffect(() => forgetEdits, [mpRoomCode]);

  // Several objects selected at once
  const group = useGroup();
  useEffect(() => {
    if (selectedId) setGroup([]);
  }, [selectedId]);
  useEffect(() => {
    if (cameraMode === 'walkthrough') setGroup([]);
  }, [cameraMode]);
  useEffect(() => {
    // Somebody in the room deleted one of them, or it was undone
    const there = getGroup().filter((id) => objects.some((o) => o.id === id));
    if (there.length !== getGroup().length) setGroup(there);
  }, [objects]);
  const groupMembers = useCallback(() => objectsRef.current.filter((o) => getGroup().includes(o.id)), []);
  useEffect(() => onGroupEdit((patches) => planEdit((prev) => {
    const load = resolveTrailer(prev)?.load;
    const taken = load && patches.has(load) && !isPlannerLocked(load) ? withTrailer(prev, { load: null }) : prev;
    return taken.map((o) => {
      const patch = patches.get(o.id);
      return patch && !isPlannerLocked(o.id) ? { ...o, ...patch } : o;
    });
  })), [planEdit]);
  const turnGroup = useCallback((by: number) => editGroup(turnedBy(groupMembers().filter((o) => !o.locked), by)), [groupMembers]);
  const deleteGroup = useCallback(() => {
    const ids = new Set(groupMembers().filter((o) => !o.locked && !isPlannerLocked(o.id)).map((o) => o.id));
    if (ids.size === 0) return showToast(LOCKED_NOTE);
    planEdit((prev) => prev.filter((o) => !ids.has(o.id)));
    showToast(`Usunięto rzeczy: ${ids.size}. Ctrl+Z cofa`);
  }, [groupMembers, planEdit, showToast]);
  const saveGroup = useCallback((name: string) => {
    showToast(saveSet(name, groupMembers().filter((o) => o.kind !== 'rent')) ? 'Zestaw jest w katalogu, pod ikoną pudełka' : 'Nie udało się zapisać zestawu. Usuń któryś ze starych');
  }, [groupMembers, showToast]);
  /** Towards that side of the screen (m). false: nothing is selected */
  const nudge = useCallback((side: Side, by: number): boolean => {
    const { axis, sign } = wayOf(side);
    const [dx, dz] = axis === 'x' ? [by * sign, 0] : [0, by * sign];
    const single = objectsRef.current.find((o) => o.id === selectedIdRef.current);
    if (single) nudgeObjectRef.current?.(single, dx, dz);
    else editGroup(movedBy(groupMembers().filter((o) => !o.locked), dx, dz));
    return Boolean(single) || getGroup().length > 0;
  }, [groupMembers]);
  // Hidden layers: what gets selected is shown, what gets hidden is let go of
  const hiddenLayers = useHiddenLayers();
  useEffect(() => {
    for (const o of objectsRef.current) if (o.id === selectedId || group.includes(o.id)) revealLayerOf(o);
  }, [selectedId, group]);
  useEffect(() => {
    setSelectedId((id) => (objectsRef.current.some((o) => o.id === id && isHidden(o)) ? null : id));
    setGroup(getGroup().filter((id) => objectsRef.current.some((o) => o.id === id && !isHidden(o))));
  }, [hiddenLayers]);
  /** All of them get the same state */
  const toggleLock = useCallback(() => {
    const picked = objectsRef.current.filter((o) => (getGroup().includes(o.id) || o.id === selectedIdRef.current) && o.kind !== 'rent');
    if (picked.length === 0) return;
    const locked = picked.every((o) => o.locked) ? undefined : true;
    editGroup(new Map(picked.map((o) => [o.id, { locked }])));
    showToast(locked ? 'Zablokowano w miejscu' : 'Odblokowano');
  }, [showToast]);

  // Global keyboard shortcuts (outside walkthrough & text inputs)
  const planViewKeyRef = useRef<(() => void) | null>(null);
  const turnObjectRef = useRef<((obj: SceneObject, by: number) => void) | null>(null);
  const nudgeObjectRef = useRef<((obj: SceneObject, dx: number, dz: number) => void) | null>(null);
  const driveSelectedCarRef = useRef<((carId: string) => void) | null>(null);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (cameraMode === 'walkthrough' || isUiModalOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        const obj = objectsRef.current.find((o) => o.id === selectedId);
        if (key === 'z' || key === 'y') {
          e.preventDefault();
          const back = key === 'z' && !e.shiftKey;
          cancelCarry();
          const next = (back ? undoEdit : redoEdit)(objectsRef.current, isPlannerLocked);
          if (!next) return showToast(back ? 'Nie ma czego cofnąć' : 'Nie ma czego ponowić');
          editObjects(() => next);
          setSelectedId((id) => (next.some((o) => o.id === id) ? id : null));
          return showToast(back ? 'Cofnięto. Ctrl+Y ponawia' : 'Ponowiono');
        }
        const members = groupMembers();
        // Nothing is copied for free, and cutting would lose it
        if (isNormalMode() && ['c', 'x', 'd', 'v'].includes(key)) {
          if (!window.getSelection()?.toString()) showToast(NOT_FOR_FREE);
          return;
        }
        if (members.length > 0 && (key === 'c' || key === 'x' || key === 'd')) {
          copyToClipboard(...members.filter((o) => o.kind !== 'rent'));
          if (key === 'c') showToast(`Skopiowano rzeczy: ${members.length}. Ctrl+V wkleja`);
          if (key === 'x') deleteGroup();
          if (key === 'd') paste();
          e.preventDefault();
          return;
        }
        if (key === 'v') {
          if (!paste()) return;
          setSelectedId(null);
        } else if (key === 'c' || key === 'x' || key === 'd') {
          // Marked text is copied as everywhere
          if (!obj || obj.kind === 'rent' || isPlannerLocked(obj.id) || (key === 'c' && window.getSelection()?.toString())) return;
          copyToClipboard(obj);
          if (key === 'c') showToast(`Skopiowano: ${obj.label}. Ctrl+V wkleja`);
          if (key === 'x' && !obj.locked) planEdit((prev) => prev.filter((o) => o.id !== obj.id));
          if (key === 'd') paste();
          if (key !== 'c') setSelectedId(null);
        } else return;
        e.preventDefault();
        return;
      }

      if ([',', '.', '<', '>'].includes(e.key)) {
        const by = (e.key === ',' || e.key === '<' ? 1 : -1) * (e.key === ',' || e.key === '.' ? Math.PI / 4 : snapAngle());
        const obj = objectsRef.current.find((o) => o.id === selectedId);
        if (obj && !isPlannerLocked(obj.id)) turnObjectRef.current?.(obj, by);
        else turnGroup(by);
      } else if (e.key in ARROWS && !e.altKey) {
        if (nudge(ARROWS[e.key], e.shiftKey ? 0.01 : getSnap().grid || 0.1)) e.preventDefault();
      } else if (e.key === 'l' || e.key === 'L') {
        toggleLock();
      } else if (e.key === 'g' || e.key === 'G' || e.key === 't' || e.key === 'T') {
        setTransformMode('translate');
      } else if (e.key === 'o' || e.key === 'O') {
        toggleOrtho();
      } else if (e.key === 'c' || e.key === 'C') {
        planViewKeyRef.current?.();
      } else if (e.key === 'r' || e.key === 'R') {
        setTransformMode('rotate');
      } else if (e.key === 'Escape') {
        setSelectedId(null);
        setGroup([]);
      } else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && selectedId) {
        driveSelectedCarRef.current?.(selectedId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && getGroup().length > 0) {
        deleteGroup();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        if (isPlannerLocked(selectedId)) return;
        if (objectsRef.current.some((o) => o.id === selectedId && o.locked)) return showToast(LOCKED_NOTE);
        planEdit((prev) => prev.filter((o) => o.id !== selectedId));
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cameraMode, selectedId, showToast, planEdit, editObjects, groupMembers, deleteGroup, turnGroup, toggleLock, nudge]);

  const handleUpdateObject = useCallback((id: string, patch: Partial<SceneObject>) => {
    const driven = localCarPoseRef.current?.carId === id;
    if ((patch.x !== undefined || patch.rotationY !== undefined) && localPlayerPose.mode === 'plan' && !driven && isPlannerLocked(id)) return;
    if (patch.x !== undefined && driven) {
      localCarPoseRef.current = null; // `objects` has the real pose from now on
    }
    // Fuel and what happens in the game is not an edit of the plan
    const byHand = localPlayerPose.mode === 'plan' && !driven && !('fuel' in patch);
    const moves = patch.x !== undefined || patch.z !== undefined || patch.rotationY !== undefined;
    if (byHand && moves && objectsRef.current.some((o) => o.id === id && o.locked)) return showToast(LOCKED_NOTE);
    (byHand ? planEdit : editObjects)((prev) => {
      // Somebody moves the car off the trailer
      const taken = patch.x !== undefined && resolveTrailer(prev)?.load === id ? withTrailer(prev, { load: null }) : prev;
      return taken.map((obj) => (obj.id === id ? { ...obj, ...patch } : obj));
    });
  }, [editObjects, planEdit, showToast]);

  useEffect(() => {
    nudgeObjectRef.current = (obj, dx, dz) => {
      const { x, z } = groupSpot(obj, obj.x + dx, obj.z + dz, true);
      handleUpdateObject(obj.id, { x, z });
    };
    turnObjectRef.current = (obj, by) => handleUpdateObject(obj.id, { rotationY: obj.rotationY + by });
  }, [handleUpdateObject]);

  /** In the normal mode they are bought, and Ctrl+Z does not give the money back. False = they are not ours */
  const addThings = useCallback((things: SceneObject[]): boolean => {
    if (!buyThings(things)) return false;
    if (isNormalMode()) {
      forgetEdits();
      saveGarage(editObjects((prev) => [...prev, ...things]));
      keepInGarage(things);
    } else planEdit((prev) => [...prev, ...things]);
    return true;
  }, [editObjects, planEdit]);

  /** Ours already, paid for or from the Backpack. Ctrl+Z must not take it back, or it would be there twice */
  const addOwned = useCallback((things: SceneObject[]) => {
    if (things.length === 0) return;
    forgetEdits();
    saveGarage(editObjects((prev) => [...prev, ...things]));
    keepInGarage(things);
    things.forEach((o) => { if (isCarKind(o.kind)) registerOwnedCar(o.id, 'crew'); });
  }, [editObjects]);

  // Taken from the catalogue or pasted, and put down with a click
  const carrying = useCarried() !== null;
  const snapDegrees = useSnap().angle;
  useEffect(() => {
    if (!carrying) return;
    setSelectedId(null);
    setGroup([]);
  }, [carrying]);
  useEffect(() => onCarriedPlaced(({ others, ...what }, at) => {
    const count = objectsRef.current.filter((o) => o.kind === what.kind).length + 1;
    const id = `${what.kind}-${Date.now()}`;
    const label = what.label === CATALOG[what.kind].shortName ? `${what.label} #${count}` : what.label;
    const more = (others ?? []).map((o, i): SceneObject => ({
      ...o.what, id: `${o.what.kind}-${Date.now()}-${i}`, x: Math.round((at.x + o.dx) * 100) / 100, z: Math.round((at.z + o.dz) * 100) / 100,
    }));
    const placed: SceneObject = { ...what, ...at, id, label };
    if (isHaliniarstwoOn()) {
      // Cars and what is fixed to the walls stand where they were put, the rest waits in the Backpack
      const all = [placed, ...more];
      const standing = all.filter((o) => isCarKind(o.kind) || o.kind === 'installation').map((o) => (isCarKind(o.kind) ? asMyCar(o) : o));
      const packed = all.filter((o) => !isCarKind(o.kind) && o.kind !== 'installation');
      if (!buyThings(all)) return cancelCarry();
      addOwned(standing);
      packed.forEach((o) => addItemToBackpack(packObject(o)));
      standing.forEach(revealLayerOf);
      if (packed.length > 0) showToast(packed.length === 1 ? `Kupiono: ${packed[0].label}. Czeka w Plecaku` : `Kupione rzeczy w Plecaku: ${packed.length}`);
      if (!getCarried() && standing.length === 1) setSelectedId(standing[0].id);
      return;
    }
    if (!addThings([placed, ...more])) return cancelCarry();
    [placed, ...more].forEach(revealLayerOf);
    if (getCarried()) return;
    if (more.length === 0) setSelectedId(id);
    else setGroup([id, ...more.map((o) => o.id)]);
  }), [addThings, addOwned, showToast]);

  // Fuel of the car driven here: written down now and then, taken over from the previous driver
  /** The driver opens or closes the folding roof. It stays like that when they get out, and the whole room sees it */
  const handleToggleRoof = useCallback(() => {
    const car = objectsRef.current.find((o) => o.id === drivingCarIdRef.current);
    if (!car || !hasRoof(car.kind)) return;
    playRoof(ROOFS[car.kind]!.type === 'hard');
    handleUpdateObject(car.id, { roof: toggledRoof(car) });
  }, [handleUpdateObject]);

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

  /** What we bought leaves the hall for the Backpack. In somebody else's room their hall stays as it is, ours at home is emptied */
  const packOwnedItems = useCallback((): SceneObject[] => {
    // Bought before things had owners: in our own hall the ids tell
    const ours = (o: SceneObject) => isOwnedPackableObject(o)
      || (!o.ownerId && isBoughtId(o.id) && !isCarKind(o.kind) && o.kind !== 'installation' && o.kind !== 'rent');
    let taken: SceneObject[];
    if (isHomeHall()) {
      taken = objectsRef.current.filter(ours);
      if (taken.length > 0) {
        forgetEdits();
        const ids = new Set(taken.map((o) => o.id));
        saveGarage(editObjects((prev) => prev.filter((o) => !ids.has(o.id))));
      }
    } else taken = takeFromGarage(ours);
    // The one on the wall of the hall came for free with the design
    return taken.filter((o) => !o.id.startsWith(WALL_FLAG_PREFIX));
  }, [editObjects]);

  // The rent is due every 7 days, counted from the day we moved in
  useEffect(() => {
    if (!isHaliniarstwoOn()) return;
    checkWeeklyRent(packOwnedItems);
    const timer = window.setInterval(() => checkWeeklyRent(packOwnedItems), 30_000);
    return () => window.clearInterval(timer);
  }, [packOwnedItems]);

  // The keys of our cars go to the crew of the place we live in now
  useEffect(() => {
    if (!isHaliniarstwoOn()) return;
    const { playerId, homePropertyId } = getHaliniarstwo();
    const moved = (o: SceneObject) => isCarKind(o.kind) && o.ownerId === playerId && o.propertyId !== homePropertyId;
    if (objectsRef.current.some(moved)) editObjects((prev) => prev.map((o) => (moved(o) ? { ...o, propertyId: homePropertyId } : o)));
  }, [hali.homePropertyId, editObjects]);

  /** Bogdan waits with his trailer where we have just moved in, unless he or the trailer is busy */
  const syncHallBogdan = useCallback((propertyId: string) => {
    const prop = propertyById(propertyId);
    if (!prop?.hasChillAndBogdan || !isHomeHall()) return;
    const now = objectsRef.current;
    const car = now.find((o) => o.kind === 'bmw_f11_laweta');
    const trailer = resolveTrailer(now);
    const used = (id: string) => drivingCarIdRef.current === id || rideCarIdRef.current === id
      || mpPlayersRef.current.some((p) => p.carId === id || p.ride?.carId === id);
    if (car && (used(car.id) || (trailer?.hitch && used(trailer.hitch)))) return;
    if (trailer?.load || rig.load || rig.guest || rig.cargo) return;
    if (bogdanRuntime.phase !== 'idle' && bogdanRuntime.phase !== 'prompt') return;
    const spot = prop.isMainHall ? BOGDAN_HOME : bogdanSpot(prop);
    const pose = { x: spot.x, z: spot.z, rotY: spot.rotY };
    forgetEdits();
    if (!car) {
      editObjects((prev) => [{
        id: BOGDAN_CAR, kind: 'bmw_f11_laweta', label: 'Bogdan', x: pose.x, z: pose.z, rotationY: pose.rotY, color: '#111318',
      }, ...prev]);
      return;
    }
    // Hitched to another car it stays with that one
    const elsewhere = trailer?.hitch && trailer.hitch !== car.id;
    editObjects((prev) => withTrailer(prev, elsewhere ? {} : { hitch: car.id, angle: 0 }, [{ id: car.id, ...pose }]));
  }, [editObjects]);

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
      // The answer comes from the one who wrote it
      return joinCrewAd(adId, packOwnedItems, (res) => {
        showToast(res.message);
        if (res.ok) syncHallBogdan(getHaliniarstwo().homePropertyId);
      });
    },
    [packOwnedItems, syncHallBogdan, showToast],
  );
  const handleLeaveProperty = useCallback(
    () => leaveProperty(packOwnedItems),
    [packOwnedItems],
  );

  const handlePreviewProperty = useCallback((propertyId: string) => {
    if (drivingCarIdRef.current || rideCarIdRef.current) return showToast('Najpierw wysiądź z auta');
    if (isPlannerShut(true)) return;
    notePlanFrom();
    setPreviewProperty(propertyId);
    setCameraMode('3d');
    setPlanView('3d');
    setSelectedId(null);
  }, [notePlanFrom, showToast]);

  const handleOpenFlagCreator = useCallback(() => {
    if (isPlannerShut()) return;
    setPreviewProperty(null);
    handleCameraModeChange('3d');
    setSidebarCollapsed(false);
    setRequestedSidebarTab((prev) => ({ tab: 'garage', seq: (prev?.seq ?? 0) + 1 }));
  }, [handleCameraModeChange]);

  const handleExitPreview = useCallback(() => {
    setPreviewProperty(null);
    setCameraMode('walkthrough');
  }, []);

  const handleStealSceneFlag = useCallback(
    (flagObj: SceneObject) => {
      const res = stealFlagToBackpack(flagObj.label, {
        color: flagObj.color,
        bannerId: flagObj.bannerId,
        customFlag: flagObj.customFlag,
      });
      if (res.ok) {
        forgetEdits();
        editObjects((prev) => prev.filter((o) => o.id !== flagObj.id));
      }
      showToast(res.message);
    },
    [showToast, editObjects],
  );

  const handleBuyMotorsportFlag = useCallback(
    (bannerId: BannerId) => {
      if (!isHaliniarstwoOn() || !buyThings([{ kind: 'halina_banner' }])) return;
      const name = bannerDisplayName(bannerId);
      const info = MOTORSPORT_FLAGS.find((f) => f.id === bannerId);
      addItemToBackpack({
        kind: 'halina_banner',
        label: name,
        color: info?.accent ?? '#ef4444',
        bannerId,
      });
      showToast(`Kupiono: ${name} (${zl(shopPrice('halina_banner'))}) — trafiła do Plecaka!`);
    },
    [showToast],
  );

  const handleAddObject = useCallback(
    (kind: ObjectKind) => {
      const spec = CATALOG[kind];
      // Equipment goes into the Backpack, to be put up in the place we rent
      if (isHaliniarstwoOn() && !isCarKind(kind)) {
        if (!buyThings([{ kind }])) return;
        addItemToBackpack({ kind, label: spec.shortName, color: spec.defaultColor });
        showToast(`Kupiono: ${spec.shortName} (${zl(shopPrice(kind))}). Czeka w Plecaku`);
        return;
      }
      const count = objectsRef.current.filter((o) => o.kind === kind).length + 1;
      // Spawn at the center of the user's current screen (clamped safely within site bounds)
      const center = getScreenCenterGround();
      const home = cityHome();
      const spot = (home && homeCarSpot(home, objectsRef.current, kind)) || {
        x: Math.round(Math.max(YARD.X_MIN + 2, Math.min(YARD.X_MAX - 2, center.x)) * 20) / 20,
        z: Math.round(Math.max(YARD.Z_MIN + 2, Math.min(YARD.Z_MAX - 2, center.z)) * 20) / 20,
        rotY: Math.PI / 2,
      };
      const newObj: SceneObject = {
        id: `${kind}-${Date.now()}`,
        kind,
        label: `${spec.shortName} #${count}`,
        x: spot.x,
        z: spot.z,
        rotationY: spot.rotY,
        color: spec.defaultColor,
      };
      if (isHaliniarstwoOn()) {
        if (!buyThings([newObj])) return;
        addOwned([asMyCar(newObj)]);
      } else if (!addThings([newObj])) return;
      setSelectedId(newObj.id);
      setTransformMode('translate');
      showToast(`Dodano: ${newObj.label}`);
    },
    [showToast, addThings, addOwned]
  );

  const handleSaveGarageFlag = useCallback(
    (propertyId: string, design: CustomFlagDesign) => {
      if (!isHaliniarstwoOn()) return;
      const saved = saveGarageFlag(propertyId, design);
      const label = `Flaga garażu: ${saved.text.trim() || 'HALA'}`;
      // For the main Smardzów hall, also hang/update 1 copy directly on the hall wall!
      // (All other halls & blaszaki automatically render the wall flag in WorldProperties.tsx)
      if (propertyId === 'hala-smardzow-main' && isHomeHall()) {
        const wallFlagId = `${WALL_FLAG_PREFIX}${propertyId}`;
        const currentHali = getHaliniarstwo();
        editObjects((prev) => {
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
    [showToast, editObjects],
  );

  const handleBuyCustomGarageFlag = useCallback(
    (design: CustomFlagDesign) => {
      if (!isHaliniarstwoOn() || !buyThings([{ kind: 'halina_banner' }])) return;
      addItemToBackpack({
        kind: 'halina_banner',
        label: `Flaga garażu: ${design.text.trim() || 'HALA'}`,
        color: design.bgColor,
        customFlag: design,
      });
      showToast(`Kupiono flagę garażu (${zl(shopPrice('halina_banner'))}) — trafiła do Plecaka!`);
    },
    [showToast],
  );

  const handlePlaceBackpackItem = useCallback(
    (item: BackpackItem) => {
      if (!isHaliniarstwoOn()) return;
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
      // At a place in the city: where we look if that is inside and free, otherwise the first free spot from its middle
      const inHome = worldToPropertyLocal(home, center.x, center.z);
      const centerInHome = Math.abs(inHome.x) <= home.length / 2 - 1 && Math.abs(inHome.z) <= home.width / 2 - 1;
      const isTaken = (p: { x: number; z: number }) => objectsRef.current.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 1.5);
      const freeSpots = [0, 2, -2, 4, -4, 6, -6, 8, -8].filter((lx) => Math.abs(lx) <= home.length / 2 - 1)
        .flatMap((lx) => [0, 2, -2].filter((lz) => Math.abs(lz) <= home.width / 2 - 1).map((lz) => propertyLocalToWorld(home, lx, lz)));
      const spot = centerInHome && !isTaken(center) ? center : freeSpots.find((p) => !isTaken(p)) ?? home;
      const spawnX = home.isMainHall
        ? Math.round(Math.max(YARD.X_MIN + 2, Math.min(YARD.X_MAX - 2, center.x)) * 20) / 20
        : Math.round(spot.x * 20) / 20;
      const spawnZ = home.isMainHall
        ? Math.round(Math.max(YARD.Z_MIN + 2, Math.min(YARD.Z_MAX - 2, center.z)) * 20) / 20
        : Math.round(spot.z * 20) / 20;
      const newObj: SceneObject = {
        ...item.props,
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
      addOwned([newObj]);
      setPreviewProperty(null);
      setSelectedId(newObj.id);
      setTransformMode('translate');
      showToast(`Postawiono z Plecaka: ${newObj.label}`);
    },
    [showToast, addOwned]
  );

  // Ducts, pipes and cables drawn in the planner
  const drawingRun = useDrawing();
  useEffect(() => {
    if (!drawingRun) return;
    setSelectedId(null);
    if (detectMobileDevice()) setSidebarCollapsed(true);
  }, [drawingRun]);
  useEffect(() => onRunFinished((done) => {
    const { points, ...place } = placeRun(done.points);
    const run = { type: done.type, size: done.size, points };
    const id = done.extends ?? `installation-${Date.now()}`;
    if (done.extends) handleUpdateObject(id, { ...place, run });
    else {
      const count = objectsRef.current.filter((o) => o.run).length + 1;
      planEdit((prev) => [...prev, { id, kind: 'installation', label: `${runName(run)} #${count}`, ...place, run }]);
    }
    setSelectedId(id);
    showToast(`Trasa: ${runLength(points).toFixed(2)} m`);
  }), [planEdit, handleUpdateObject, showToast]);
  useEffect(() => onFittingPlaced((type, { y, duct, w, h, ...place }) => {
    const count = objectsRef.current.filter((o) => o.fitting?.type === type).length + 1;
    const fitting = sanitizeFitting({ type, y, duct, w, h });
    if (!fitting) return;
    planEdit((prev) => [...prev, { id: `installation-${Date.now()}`, kind: 'installation', label: `${fittingType(fitting).name} #${count}`, ...place, fitting }]);
  }), [planEdit]);
  useEffect(() => onHolesWanted((runId) => {
    const next = drillFor(runId, objectsRef.current);
    if (next === objectsRef.current) return showToast('Ta trasa ma już otwory w ścianach');
    planEdit(() => next);
    showToast('Zrobiono otwory w ścianach');
  }), [planEdit, showToast]);

  const handleDuplicateObject = useCallback(
    (id: string) => {
      const src = objectsRef.current.find((o) => o.id === id);
      if (!src) return;
      if (isNormalMode()) return showToast(NOT_FOR_FREE);
      const dup: SceneObject = {
        ...copyOf(src),
        id: `${src.kind}-${Date.now()}`,
        x: Math.min(HALL.LENGTH - 1, src.x + 1.2),
        z: Math.min(HALL.WIDTH - 1, src.z + 0.5),
      };
      if (src.fitting) {
        // Beside it on the same wall
        dup.x = src.x + Math.cos(src.rotationY) * 0.5;
        dup.z = src.z - Math.sin(src.rotationY) * 0.5;
      }
      planEdit((prev) => [...prev, dup]);
      setSelectedId(dup.id);
      showToast(`Zduplikowano: ${src.label}`);
    },
    [showToast, planEdit]
  );

  const handleDeleteObject = useCallback(
    (id: string) => {
      if (isPlannerLocked(id)) return showToast('W trakcie rundy kradzionych aut nie da się ruszyć w planerze');
      if (objectsRef.current.some((o) => o.id === id && o.locked)) return showToast(LOCKED_NOTE);
      planEdit((prev) => prev.filter((o) => o.id !== id));
      setSelectedId((prev) => (prev === id ? null : prev));
      showToast('Usunięto obiekt');
    },
    [showToast, planEdit]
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
    if (isNormalMode()) {
      // Not as it is on the screen: that may be somebody else's hall
      saveGarage(objectsRef.current);
      return showToast('Zapisano układ');
    }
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
    if (isNormalMode()) return showToast(NOT_FOR_FREE);
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      showToast('Nie ma jeszcze zapisanego układu');
      return;
    }
    try {
      const saved = sanitizeLayoutPayload(JSON.parse(raw));
      if (!saved) throw new Error('Invalid');
      clearAllCarDamage();
      planEdit((prev) => keepRent(supersedeTrailer(saved.objects, prev), prev));
      setAllLiftRestHeights(saved.objects);
      setSelectedId(null);
      showToast('Wczytano zapisany układ');
    } catch {
      showToast('Nie udało się odczytać zapisanego układu');
    }
  }, [showToast, planEdit]);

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
      // The hall of the normal mode has its own save (mode/garage.ts)
      if (isNormalMode()) return keepHallCopy();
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
      if (isNormalMode()) return showToast(NOT_FOR_FREE);
      const list = loadAutosaves();
      const entry = list.find((e) => e.id === entryId);
      if (!entry) {
        showToast('Nie ma już tej migawki');
        return;
      }
      clearAllCarDamage();
      planEdit((prev) => keepRent(supersedeTrailer(entry.objects, prev), prev));
      setAllLiftRestHeights(entry.objects);
      setSelectedId(null);
      showToast(`Wczytano migawkę: ${entry.name}`);
    },
    [showToast, planEdit]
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
      if (isNormalMode()) return showToast(NOT_FOR_FREE);
      try {
        const imported = sanitizeLayoutPayload(JSON.parse(jsonText));
        if (!imported) throw new Error('Invalid JSON');
        clearAllCarDamage();
        planEdit((prev) => keepRent(supersedeTrailer(imported.objects, prev), prev));
        setAllLiftRestHeights(imported.objects);
        setSelectedId(null);
        showToast('Wczytano układ z pliku');
      } catch {
        showToast('Ten plik nie zawiera układu hali');
      }
    },
    [showToast, planEdit]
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
    if (isNormalMode()) return showToast(NOT_FOR_FREE);
    // Same ids come back in the default layout: start them undamaged
    clearAllCarDamage();
    const layout = keepRent(supersedeTrailer(createInitialLayout(), objectsRef.current), objectsRef.current);
    planEdit(() => layout);
    setAllLiftRestHeights(layout);
    setSelectedId(null);
    // Clear any ?layout=... param from URL
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('layout');
    window.history.replaceState(null, '', cleanUrl.toString());
    showToast('Przywrócono układ domyślny');
  }, [showToast, planEdit]);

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
      // Borrowed for a round, an exam or a test drive, or Bogdan's: no keys needed. Nor alone, where nobody could open it
      const targetCarObj = objectsRef.current.find((o) => o.id === carId);
      const isLent = carId === BOGDAN_CAR || isStolen(carId) || isTestCar(carId) || isExamCar(carId) || !mpManagerRef.current?.isInRoom();
      const keyCheck = canEnterCarByKeys(targetCarObj);
      if (!isLent && !keyCheck.ok) {
        showToast(keyCheck.reason ?? 'Auto zamknięte');
        return false;
      }
      const starters = starterPrefix();
      const isChoice = isStarterDue() && carId.startsWith(starters);
      if (isWreck(targetCarObj)) {
        showToast('To jeszcze wrak: najpierw odbudowa w hali');
        return false;
      }
      const inPieces = whyNoDrive(objectsRef.current.find((o) => o.id === carId));
      if (inPieces) {
        showCityNotice(inPieces);
        return false;
      }
      // In a room the others lend theirs
      const car = objectsRef.current.find((o) => o.id === carId);
      const tooStrong = car && !carId.startsWith(STARTER_PREFIX) && !car.past && !car.barn && !isStolen(carId) && !isTestCar(carId) && !isExamCar(carId)
        && !mpManagerRef.current?.isInRoom() && carBlock(car.kind);
      if (tooStrong) {
        showCityNotice(tooStrong);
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
      if (isChoice) {
        markStarterChosen(carId);
        setStarterDue(false);
        forgetEdits();
        saveGarage(editObjects((prev) => prev
          .filter((o) => !o.id.startsWith(starters) || o.id === carId)
          .map((o) => (o.id === carId ? { ...asMyCar(o), label: CATALOG[o.kind].shortName } : o))));
        showToast(`To twoje pierwsze auto! Twoje miejsce: ${getHomeProperty().name}`);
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
    [showToast, isOnRaisedLift, handleTrailerChange, editObjects]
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
  useEffect(() => {
    // Not the cars of a round of "Kameleon": they are gone after it
    if (drivingCarId && objectsRef.current.some((o) => o.id === drivingCarId)) rememberLastCar(drivingCarId);
  }, [drivingCarId]);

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
    const tooStrong = isRoundOn() ? null : carBlock(kind);
    if (tooStrong) return showCityNotice(tooStrong);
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
    dropFromGarage(carId);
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
    place: initial.place,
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
      if (!loadRoomSession()) editObjects((prev) => bringTrailerHome(parkCarsAtHome(prev)));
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
        if (alreadyThere) madeRoomRef.current = false;
        if (alreadyThere) showToast(`Hala ${code} już istnieje, wczytano ją`);
      },
      takeHallCopy: (code) => {
        const copy = loadHallCopy(code);
        if (!copy) return false;
        clearAllCarDamage();
        saveGarage(objectsRef.current);
        setHomeHall(false);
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
        const sanitized = sanitizeLayoutPayload(layout, true);
        if (!sanitized) return;
        if (awaitingRoomLayoutRef.current) {
          // First layout after joining: the room's hall replaces ours, nothing of ours is pending
          awaitingRoomLayoutRef.current = false;
          clearJoinTimeout();
          pendingEditsRef.current = [];
          if (!madeRoomRef.current) {
            saveGarage(objectsRef.current);
            setHomeHall(false);
            // Joined from our place in the city: the room's cars are at the main hall. Not after a reload or reconnect
            const { x, z } = localPlayerPose;
            const main = propertyById('hala-smardzow-main');
            if (joinedByHandRef.current && isHaliniarstwoOn() && !isOnSite(x, z) && main) bringToFront(main);
          }
          joinedByHandRef.current = false;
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
        editObjects(moveToMeasuredHall);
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
    const offLook = subscribeMyLook(() => manager.sendLook());

    // Back in the room this tab was in before the reload (deferred: StrictMode mounts twice in dev).
    // Later mounts (dev HMR) resume whatever is stored, since the cleanup below left the room.
    const resumeTimer = window.setTimeout(() => {
      const session = resumeRoomSessionRef.current ?? loadRoomSession();
      resumeRoomSessionRef.current = null;
      const toMake = session ? null : takeRoomToMake();
      if (toMake) {
        madeRoomRef.current = true;
        setMpOpen(true);
        manager.createRoom(localStorage.getItem(NICK_STORAGE_KEY) ?? 'Host', undefined, toMake.code);
      }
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
      offLook();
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

  const handleMpCreateRoom = useCallback((customCode: string | undefined, mode: GameMode) => {
    if (mode !== gameMode()) {
      // The hall on the screen is of the other mode, and nobody asked to give it up
      if (!isNormalMode()) handleManualAutosave();
      try { localStorage.setItem(NICK_STORAGE_KEY, mpNickname); } catch { /* the room has another nick then */ }
      return makeRoomInMode(mode, customCode);
    }
    // The host owns the hall: leaving the car is a normal exit, its pose is published as usual
    if (drivingCarIdRef.current) {
      drivingCarIdRef.current = null;
      setDrivingCarId(null);
    }
    madeRoomRef.current = true;
    mpManagerRef.current?.createRoom(mpNickname, undefined, customCode);
  }, [mpNickname, handleManualAutosave]);

  const handleMpJoinRoom = useCallback(
    (code: string) => {
      const manager = mpManagerRef.current;
      if (!manager) return;
      // Leave the car we drove offline; its exit pose stays local (the room's hall replaces ours)
      if (drivingCarIdRef.current) {
        drivingCarIdRef.current = null;
        setDrivingCarId(null);
      }
      madeRoomRef.current = false;
      joinedByHandRef.current = true;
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
    // The first cars to choose from are not anybody's yet
    setCatTarget(nearbyCar, () => !(isStarterDue() && id.startsWith(starterPrefix())) && !isOnRaisedLift(id) && rig.load !== id && !isOnRemoteAutopilot(id, false)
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
  const [introWanted] = useState(() => isIntroOwed() && !initial.place && !initial.fromUrl && !initialRoomFromUrl && !resumeRoomSessionRef.current && !openedWithGhost);
  useEffect(() => { if (introWanted) askIntro(); }, [introWanted]);

  const photoActive = usePhotoActive();
  const phoneOpen = usePhoneOpen();
  const isMobileDriving = isMobile && cameraMode === 'walkthrough' && Boolean(drivingCar);

  const bringRoundCar = useCallback(() => bringCar(objectsRef.current, drivingCarIdRef.current), []);

  // After a failed join too: the message stays, but we are alone
  const alone = (mpStatus === 'disconnected' || mpStatus === 'error') && !mpRoomCode;
  // Out of a room with another mode than our own. A message about what went wrong stays for a while
  const wasRefused = mpTakenCode !== null;
  useEffect(() => {
    if (!alone || !isRoomMode() || wasRefused || isRoomToMake() || loadRoomSession()) return;
    showToast('Za chwilę wrócisz do swojego trybu gry');
    // Long enough for a host to tell the others that the room is closed
    const timer = window.setTimeout(backToOwnMode, mpStatus === 'error' ? 5000 : 1200);
    return () => window.clearTimeout(timer);
  }, [alone, mpStatus, wasRefused, showToast]);
  // Normal mode: the hall saves itself, and after somebody else's room we are back in our own
  useEffect(() => {
    if (!isNormalMode()) return;
    const save = () => saveGarage(objectsRef.current);
    const timer = window.setInterval(save, GARAGE_SAVE_MS);
    window.addEventListener('pagehide', save);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', save);
    };
  }, []);
  useEffect(() => {
    if (!isNormalMode() || !alone || isHomeHall() || resumeRoomSessionRef.current) return;
    saveGarage(objectsRef.current);
    const own = loadSavedInitialState().objects;
    setHomeHall(true);
    editObjects((prev) => supersedeTrailer(own, prev));
    setAllLiftRestHeights(own);
    if (drivingCarIdRef.current && !own.some((o) => o.id === drivingCarIdRef.current)) handleExitCar();
    const city = cityHome();
    if (city && !isNearHome(localPlayerPose.x, localPlayerPose.z)) bringToFront(city);
  }, [alone, editObjects, handleExitCar]);

  // A new career: three cars to choose from at the mall we park at. Only alone and in our own world, after the opening film
  const starterReady = isStarterDue() && alone && !mpOpen && !resuming && !introOn && introPhase === 'off' && !(introWanted && isIntroOwed());
  useEffect(() => {
    if (!starterReady) return;
    let cancelled = false;
    let askAgainAt = 0;
    const areThere = () => objectsRef.current.some((o) => o.id.startsWith(starterPrefix()));
    const tick = () => {
      if (!isHomeHall() || areThere() || drivingCarIdRef.current || performance.now() < askAgainAt) return;
      setCameraMode('walkthrough');
      if (!hasPlaceSource() || getTeleport()) return;
      askAgainAt = performance.now() + 20_000;
      // The car park, even for whoever has somehow rented before choosing: never inside a garage
      const spot = propertyById(getHaliniarstwo().homeParkingId) ?? getHomeProperty();
      const yaw = spot.rotationY;
      requestTeleport({
        x: spot.x + Math.sin(yaw) * 5.6, z: spot.z + Math.cos(yaw) * 5.6, yard: true, cell: true,
        onArrive: () => {
          if (cancelled || !isStarterDue() || !isHomeHall() || areThere()) return;
          const { playerId } = getHaliniarstwo();
          const starters = STARTERS.map((kind, i): SceneObject => {
            const x = spot.x + Math.cos(yaw) * (i - 1) * 2.6;
            const z = spot.z - Math.sin(yaw) * (i - 1) * 2.6;
            return {
              id: `${starterPrefix()}${kind}`, kind, label: `${CATALOG[kind].shortName} (do wyboru)`, x, z, y: getGroundY(x, z), rotationY: yaw,
              color: CATALOG[kind].defaultColor, ownerId: playerId, keyAccess: 'owner', propertyId: spot.id,
            };
          });
          const next = editObjects((prev) => [...prev, ...starters]);
          clearParkedFor(next);
          // Parked cars of a tile that came a moment later
          window.setTimeout(() => clearParkedFor(objectsRef.current), 600);
          setLook({ carId: null, yaw, pitch: -0.06, awayCarId: null });
        },
        onFail: () => { askAgainAt = performance.now() + 5000; },
      }, null);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [starterReady, editObjects]);
  const mechanicEnabled = alone && cameraMode === 'walkthrough' && !resuming;
  const mechanicObjects = useMechanicObjects(objects);
  useLayoutEffect(() => {
    if (mechanicEnabled) return cancelJob;
  }, [mechanicEnabled]);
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
  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setGroup([]);
  }, []);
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
  const planDay = cameraMode !== 'walkthrough' && !workshopOpen && !introOn;
  useEffect(() => {
    setPlanDay(planDay);
    return () => setPlanDay(false);
  }, [planDay]);
  // The same place seen the other way
  useEffect(() => {
    planViewKeyRef.current = workshopOpen || introOn ? null : () => handleCameraModeChange(planView === '3d' ? '2d' : '3d');
  });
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
    <WorldAct id="workshop" order={3} group={`car:${workshop.liftCar.id}`} at={carSide(workshop.liftCar)} icon={Wrench} label="Warsztat" title={workshop.liftCar.label} run={workshop.open} keyLabel="U"><button type="button" className="btn-secondary" onClick={(e) => { e.currentTarget.blur(); workshop.open(); }} title={`Na podnośniku: ${workshop.liftCar.label}`}>
      <Wrench size={16} /> Warsztat {!isMobile && <kbd>{padHints && cameraMode === 'walkthrough' ? 'Menu' : 'U'}</kbd>}
    </button></WorldAct>
  );

  return (
    <div className={`app-shell ${isMobileDriving ? 'mobile-driving' : ''} ${cameraMode === 'walkthrough' ? 'in-game' : ''} ${photoActive ? 'photo-mode' : ''} ${introOn ? 'intro-mode' : ''}`}>
      {!isMobileDriving && (
        <TopBar
          cameraMode={cameraMode}
          planView={planView}
          onCameraModeChange={handleCameraModeChange}
          showGrid={showGrid}
          onToggleGrid={handleToggleGrid}
          showOpenDoors={showOpenDoors}
          onToggleOpenDoors={handleToggleOpenDoors}
          showLabels={showLabels}
          onToggleLabels={handleToggleLabels}
          showDimensions={showDimensions}
          onToggleDimensions={handleToggleDimensions}
          gateOpen={gateOpen}
          onToggleGate={handleToggleGate}
          settingsOpen={settingsOpen}
          onToggleSettings={handleToggleSettings}
          mpOpen={mpOpen}
          mpPlayerCount={mpPlayers.length}
          mpRoomCode={mpRoomCode}
          mpConnected={mpStatus === 'connected' && mpRoomCode !== null}
          onToggleMultiplayer={handleToggleMultiplayer}
        />
      )}

      <main className="viewport-wrap">
        <ActStack />
        <InteractLayer active={cameraMode === 'walkthrough'} hidden={photoActive || Boolean(mapOpen) || workshopOpen} onFoot={!seatedCarId && !sittingSofaId}
          drivingId={drivingCarId} objects={objects} gateOpen={gateOpen} onToggleGate={handleToggleGate} getLiveCarPose={getLiveCarPose} />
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
            alone={alone}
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

        {cameraMode !== 'walkthrough' && <DrawBar />}
        {cameraMode !== 'walkthrough' && !isMobile && !workshop.car && !introOn && !drawingRun && <CatalogBar objects={sceneObjects} liftCars={liftCars} onSelect={handleSelectObject} onBuy={isHaliniarstwoOn() ? handleAddObject : undefined} />}
        {!workshop.car && !drawingRun && cameraMode !== 'walkthrough' && (selected || group.length > 0 || workshop.canOpen) && (
          <div className="dock">
            {group.length > 0 && (
              <GroupBar
                members={objects.filter((o) => group.includes(o.id))}
                onSaveSet={saveGroup}
                onTurn={turnGroup}
                onCopy={() => {
                  if (isNormalMode()) return showToast(NOT_FOR_FREE);
                  copyToClipboard(...groupMembers().filter((o) => o.kind !== 'rent'));
                  paste();
                }}
                onLock={toggleLock}
                onDelete={deleteGroup}
              />
            )}
            {selected && (
              <>
                <strong>{shownLabel(selected)}</strong>
                <div className="segment" role="group" aria-label="Co robi mysz">
                  <button type="button" className={transformMode === 'translate' ? 'active' : ''} aria-pressed={transformMode === 'translate'} onClick={() => setTransformMode('translate')} title="Przesuwanie (G)">
                    <Move size={16} /> Przesuń
                  </button>
                  <button type="button" className={transformMode === 'rotate' ? 'active' : ''} aria-pressed={transformMode === 'rotate'} onClick={() => setTransformMode('rotate')} title="Obracanie (R)">
                    <RotateCw size={16} /> Obróć
                  </button>
                </div>
                {transformMode === 'rotate' && !isMobile && <span><kbd>Shift</kbd> co {snapDegrees}°</span>}
              </>
            )}
            {group.length === 0 && workshopButton}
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
          showDimensions={showDimensions}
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
          onToggleRoof={handleToggleRoof}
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
            {/* Hiding needs somebody who seeks */}
            {!raceRoom.solo && <ChameleonRoomButton bringCar={bringRoundCar} onDone={() => setMpOpen(false)} />}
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
        <MechanicHud
          active={mechanicEnabled && !drivingCar && !seatedCarId && !sittingSofaId && !introOn && !photoActive && !mapOpen && !workshopOpen && !mpOpen && !phoneOpen && !settingsOpen}
          touch={isMobile}
        />
        <AssemblyHud
          active={cameraMode === 'walkthrough' && !photoActive}
          ready={isLayoutReady}
          driving={drivingCar}
          onFoot={!drivingCar && !seatedCarId && !sittingSofaId}
          touch={isMobile}
          objects={mechanicEnabled ? mechanicObjects : objects}
          isUsed={isCarUsed}
          getLiveCarPose={getLiveCarPose}
          editObjects={editObjects}
        />
        <HoodHud
          active={cameraMode === 'walkthrough' && !photoActive && !seatedCarId && !sittingSofaId}
          touch={isMobile}
          driving={drivingCar}
          objects={mechanicEnabled ? mechanicObjects : objects}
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

        <CharacterEditor />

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

        {isHaliniarstwoOn() && <HaliniarstwoHud
          active={cameraMode === 'walkthrough' && !introOn && (hali.starterChosen || sceneObjects.some((o) => o.id.startsWith(starterPrefix()))) && !photoActive && !workshopOpen && !mapOpen}
          objects={hallObjects}
          onFoot={!seatedCarId && !sittingSofaId}
          onRentProperty={handleRentProperty}
          onStealSceneFlag={handleStealSceneFlag}
          onToast={showToast}
        />}

        {isHaliniarstwoOn() && cameraMode !== 'walkthrough' && hali.previewPropertyId && (() => {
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
            onToggleRoof={handleToggleRoof}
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
            canClaim={alone && isHomeHall()}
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
