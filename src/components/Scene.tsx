import { RunEditor } from '../installations/RunEditor';
import { CarryTool } from '../planner/CarryTool';
import { ConflictMarks } from '../planner/ConflictMarks';
import { useOrtho } from '../planner/ortho';
import { ZoneMarks } from '../planner/ZoneMarks';
import { MeasureTool } from '../planner/MeasureTool';
import { FuelStations } from '../fuel/FuelStations';
import { Bars } from '../bar/Bars';
import { Casinos } from '../gambling/Casinos';
import { HorseRaces } from '../horses/HorseRaces';
import { Speedway } from '../speedway/Speedway';
import { Scrapyards } from '../economy/ScrapyardModels';
import { isDeadTrabant } from '../barn/trabant';
import { MechanicWorld } from '../mechanic/MechanicWorld';
import { useMechanicJob, useMechanicObjects } from '../mechanic/jobs';
import { AssemblyWorld } from '../assembly/AssemblyWorld';
import { BarnWorld } from '../barn/BarnWorld';
import { DealerLot } from '../dealer/DealerLot';
import { ParkedCars } from '../traffic/ParkedCars';
import { NO_FUEL, readFuelView, resetRefuel, stepRefuel } from '../fuel/refuel';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { CameraMode, PlanView, CATALOG, HALL, SceneObject, TransformMode } from '../types';
import { clampWalkthroughPosition, getGroundY, HALL_ELEVATION } from '../utils/geometry';
import {
  checkCarDrivingCollision,
  findCarContact,
  findWallContact,
  isCarOutOfBounds,
  TurnDirection,
} from '../utils/turningPath';
import {
  CAR_DRIFT_SPECS,
  CarDriftSpec,
  createInitialDriftState,
  DriftCarState,
  DriftFxFrameData,
  DrivingCameraView,
  DrivetrainType,
  isPositionInsideHall,
  stepDriftPhysics,
  type DriveHooks,
  updateSurfaceContact,
  stepCarSuspension,
} from '../utils/driftPhysics';
import { fadedSpec, publishBrakeHeat, stepBrakes } from '../utils/brakeHeat';
import { carLightFlags, LIGHT_BRAKE, localCarLights, publishLocalCarLights, toggleLocalPopups } from '../utils/carLights';
import { CarStatePacket, RemoteCarLiveState } from '../utils/multiplayer';
import { mobileDriveInput, mobileWalkInput, resetMobileDriveInput } from '../utils/mobileControls';
import { pad, padDriveRumble, padLookInCar, padLookOnFoot } from '../utils/gamepad';
import { clearCruise, CRUISE_KEY, stepCruise, toggleCruise } from '../utils/cruise';
import { wheel, wheelSteering } from '../utils/wheel';
import { getMoneyKey } from '../economy/moneyKey';
import { ROOF_KEY } from '../roof/roof';
import { applyTuningToDriftSpec } from '../utils/carTuning';
import { landJump, stepSpeedBumpPhysics } from '../utils/speedBumpPhysics';
import { AlarmLights } from '../qte/AlarmLights';
import { cuttingSpot, isInTheft, noteCatOf, stopTheft } from '../qte/catTheft';
import { isCarStuck, isHelping, isRocking, pushingSpot, stepStuckCar, stopHelping } from '../qte/carRescue';
import { resetTireOff, rimLean, rimSlot, stepTireOff, tireOffWheel } from '../utils/tireOff';
import { engineSoundParams } from '../utils/engineModel';
import { requestShift, toggleManualGearbox } from '../utils/gearboxSettings';
import { clutchKickNow, localDrive, localEngine, resetLocalDrivetrain, stepLocalDrivetrain } from '../utils/localDrivetrain';
import { PALETTE } from '../utils/palette';
import { forgetRealState, stepRealDriving } from '../utils/realDrive';
import { isRealDriving, isRealRun, setRealRun } from '../utils/realDriveSettings';
import { isUiModalOpen } from '../utils/uiModal';
import { runInteract } from '../utils/interact';
import { isKnockedOut, stepVitals, trySprint } from '../vitals/vitals';
import { steamFromBonnet } from '../breakdown/breakdown';
import { stepRope, type Hook } from '../breakdown/rope';
import { TowRope } from '../breakdown/TowRope';
import { DrunkCamera } from '../needs/DrunkCamera';
import { sway } from '../needs/needs';
import { getLiftHold, pressAimedLiftButton, swallowNextClick } from '../utils/liftMotion';
import {
  getTrailerHud, isOverDeck, placeBehind, poseBehind, remoteRig, resolveTrailer, rig, rigPacket, setLineSpeed, setTrailerHud,
  takeTrailerAction, trailerType, wrapAngle, type Pose2D, type TrailerPatch,
} from '../utils/trailer';
import { autopilotBlock, stepWithTrailer, towedSpec, updateTrailerHud } from '../utils/trailerDriving';
import { TrailerRig } from './objects/TrailerRig';
import { applySprungPose, getSprungBody, resetSprungPose } from '../utils/sprungBody';
import { FAR_CAR, showFarCar, showNearCar } from '../utils/farCar';
import { SEND_HZ } from '../utils/netTiers';
import { wheelSide } from '../utils/wheelRig';
import { updateDrivenCarWheels, updateRemoteCarWheels } from '../utils/wheelMotion';
import {
  CarRoadPose,
  computeCarRoadPose,
  createRemoteSuspensionTracker,
  RemoteSuspensionTracker,
  stepRemoteSuspension,
  wheelsY,
} from '../utils/suspensionPhysics';
import { Hall } from './Hall';
import {
  COCKPIT_MATTE,
  CockpitInterior,
  createMirrorRenderRig,
  updateCockpitMirrors,
} from './CockpitInterior';
import { getCockpitSpec, getDriverEye } from '../utils/cockpitSpecs';
import { getCarSeats, type Ride } from '../utils/carSeats';
import { createChaseCamera, stepChaseCamera, TILT_MAX, TILT_MIN, ZOOM_MAX, ZOOM_MIN } from '../utils/chaseCamera';
import { attachTouchLook, isMouseFromTouch } from '../utils/touchLook';
import { filterMouse, lockPointer } from '../utils/mouseFilter';
import { PhotoSelf } from '../photo/PhotoSelf';
import { isWorldFrozen, photo, usePhotoActive, usePhotoOutside } from '../photo/photoState';
import { usePhotoRig } from '../photo/usePhotoRig';
import { getSeatEye } from './objects/seatedDriver';
import { CockpitShell } from '../utils/cockpitShell';
import { RayTracingEffects } from './RayTracingEffects';
import { ScenePostFx } from './ScenePostFx';
import { NOON_KEY } from '../utils/dayCycle';
import { SUN_LIGHT } from '../utils/volumeFog';
import { SoftShadows } from './SoftShadows';
import { DevRenderProbe } from './DevRenderProbe';
import { isSceneWarm, SceneWarmup } from './SceneWarmup';
import { SUN_DIR } from '../utils/lighting';
import { EnvironmentLights } from './EnvironmentLights';
import { BrakeGlow } from './BrakeGlow';
import { NightLights } from './NightLights';
import { WeatherEffects } from './WeatherEffects';
import { ACTIVE_ANTIALIAS, CAMERA_FAR, PHONE, TRACING, dprLimits, getGraphics, useGraphics } from '../utils/graphicsSettings';
import { ENV } from '../utils/envState';
import { SceneObjects } from './objects/SceneObjects';
import { WorkshopCamera, WorkshopFocus } from './WorkshopCamera';
import { DriftEffects } from './objects/DriftEffects';
import { RutMarks } from './objects/RutMarks';
import { TrailMarks } from './objects/TrailMarks';
import { examFault, examinerBrakes } from '../licence/exam';
import { ExamSign } from '../licence/ExamSign';
import { ExamYard } from '../licence/ExamYard';
import { isInInspection, noteInspectedCar } from '../qte/inspection';
import { OilStains } from './objects/OilStains';
import { crackSump, LEAK_NOTICE } from '../utils/oil';
import { ExhaustFlames } from './objects/ExhaustFlames';
import { CarParticles } from './objects/CarParticles';
import { emitSparks, sparkOwnContact, sparkUnderbody } from '../utils/carParticles';
import { CarAudio } from './CarAudio';
import { localPopCounter } from '../utils/exhaustPops';
import { publishLocalDriveAudio } from '../utils/carAudioBus';
import { RemotePlayers, type PlayerAvatarsProps } from './RemotePlayers';
import { ChameleonGoals } from '../chameleon/ChameleonGoals';
import { isRoundHeld, roundBump } from '../chameleon/round';
import { isRoundCar } from '../chameleon/rules';
import { RaceMarker } from '../race/RaceMarker';
import { StageScenery } from '../rally/StageScenery';
import type { RaceStore } from '../race/RaceStore';
import { SOLO_ID } from '../race/soloRace';
import { ChatBubbles } from './ChatBubbles';
import { InteriorCulling } from './InteriorCulling';
import { PanJanek } from './objects/PanJanek';
import { useMyFigure } from '../character/myLook';
import { FirstPersonAvatar, SofaKebabPlatter } from './objects/FirstPersonAvatar';
import { CarDamageLayer } from './objects/CarDamageLayer';
import { isStolen } from '../economy/theft';
import { isRoundOn } from '../rent/rentStore';
import { noteOwnHit } from '../events/damage';
import { EventCargo } from '../events/EventCargo';
import { PoliceStations } from '../police/PoliceStations';
import { getIntroEye } from '../intro/introStore';
import { getVisitEye, isVisiting } from '../sights/visit';
import { useVisitCamera } from '../sights/useVisitCamera';
import { IntroScene, useIntroCamera } from '../intro/IntroScene';
import { ArrestScene, getArrestEye, useArrestCamera } from '../police/ArrestScene';
import { policeHolds, reportPlayerHit } from '../police/police';
import { PolicePosts } from '../police/PolicePosts';
import { IncidentScenes } from '../incidents/IncidentScenes';
import { MovingWorld } from '../moving/MovingWorld';
import { SpeedZones } from '../speedzone/SpeedZones';
import { StuntRamps } from '../stunts/StuntRamps';
import { isStuntLanding, stepStunts, stopStunts, stuntPull, stuntTime, stuntYaw } from '../stunts/stuntRun';
import { GhostRunner } from '../ghost/GhostRunner';
import { TramRace } from '../tramrace/TramRace';
import { noteTandemHit } from '../tandem/drive';
import { TandemRunner } from '../tandem/TandemRunner';
import { isTandemHeld } from '../tandem/tandemStore';
import { Racers } from '../racers/Racers';
import { hitRacer } from '../racers/racerState';
import { TrafficCars } from '../traffic/TrafficCars';
import { TrafficSignals } from '../traffic/TrafficSignals';
import { Transit } from '../traffic/Transit';
import { clearTraffic, hitTraffic, trafficClock } from '../traffic/trafficSim';
import { stepSlipstream } from '../utils/slipstream';
import { clearTransit, insideTransit, stepTransit } from '../traffic/transitSim';
import { applyCarImpact, IMPACT_MIN_SPEED } from '../utils/carDamage';
import { reportRemoteCarHit } from '../utils/damageSync';
import { wornSpec } from '../rally/wear';
import { forgetDrivenTires, trackDrivenTires } from '../utils/tirePuncture';
import { updateTvScreenAnimation } from '../utils/textures';
import { resetTrackTimer, stepTrackTimer } from '../utils/trackTimer';
import {
  BOGDAN_HOME,
  BOGDAN_TO_TRACK_WAYPOINTS,
  bogdanRuntime,
  cancelBogdanShuttle,
  isBogdanCarryingPlayer,
  stepBogdanAlongWaypoints,
  TRAILER_DECK_LOCAL_Y,
  skipBogdanDriveToTrack,
  updateBogdanSnapshot,
} from '../utils/bogdanShuttle';
import { deeper } from '../utils/carContact';
import { resolveTorKrzywaBarrierBounce, TOR_KRZYWA_ENTRY_CHUTE } from '../utils/raceTrack';
import { TorKrzywa } from './TorKrzywa';
import { GokartTrack } from './GokartTrack';
import { KartTracks } from './KartTracks';
import { CityTiles } from '../city/CityTiles';
import { propertyById, walkFront } from '../haliniarstwo/properties';
import { getHaliniarstwo, getHomeProperty, useHaliniarstwo } from '../haliniarstwo/store';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';
import { isHomeHall } from '../mode/garage';
import { WorldProperties } from '../haliniarstwo/WorldProperties';
import { Landmarks } from '../city/landmarks/Landmarks';
import { AirportLive } from '../airport/Airport';
import { Foliage } from '../city/Foliage';
import { StreetFurniture } from '../city/StreetFurniture';
import { CourierPeople } from '../courier/CourierPeople';
import { Pedestrians } from '../pedestrians/Pedestrians';
import { Hospitals } from '../kukirin/HospitalModels';
import { MyScooter } from '../kukirin/MyScooter';
import { Riders } from '../kukirin/RiderModels';
import { getOffScooter } from '../kukirin/riders';
import { DECK, driveScooter, getScooter, scooterMoved } from '../kukirin/scooting';
import { BinRats } from '../city/BinRats';
import { StreetLamps } from '../city/StreetLamps';
import { areaAt, isInMountains, isLevel, isOnSite, KRZYWA, POZNAN } from '../city/bounds';
import { noteCarLevel } from '../city/carLevel';
import { isAboveCircuit, isCityBuilding, isCityOpen, isCityReady, isCityWater, trackCityLevel } from '../city/cityWorld';
import { levelAt } from '../city/level';
import { Mountains } from '../city/MountainScene';
import { resolveMountainBarriers } from '../city/mountains';
import { getSurfaceAt } from '../utils/surfaces';
import { showCityNotice } from '../city/cityNotice';
import { forgetRoadTrail, stepRoadRescue } from '../city/roadRescue';
import { requestTripTo } from '../travel/regionTrip';
import { hasPlaceSource, offerPlace, pausedWalk, takeLook } from '../travel/resume';
import { ARRIVAL_RADIUS, clearTeleport, findStreetSpot, getTeleport, isTeleportLate, requestTeleport, teleportBlock, type Jump } from '../travel/teleport';
import { StopPosts } from '../travel/StopPosts';
import { applySlope } from '../city/slope';
import { PoznanWorld } from './PoznanWorld';
import { isInPoznan, resolvePoznanBarriers } from '../utils/poznanTrack';
import { installRenderOrigin, updateRenderOrigin } from '../utils/renderOrigin';
import { installShaderGate } from '../utils/shaderGate';
import { resolveKartBarriers } from '../utils/kartTracks';
import { stepKartTimer, stopKartTimer } from '../utils/kartTimer';
import { stepPoznanTimer, stopPoznanTimer } from '../utils/poznanTimer';
import {
  finishTrip,
  getPoznanTravel,
  POZNAN_RETURN_SPOTS,
  resetPoznanTravel,
  takeTripHome,
  trackPoznanPresence,
} from '../utils/poznanTravel';
import { PaintBayTracker } from './objects/PaintContainer';
import { clampCameraToPaintBay, getPaintBayCarId, pickPaintBayExit } from '../utils/paintContainer';
import { PlayerPresenceProbe } from './PlayerPresenceProbe';
import { CarDrivers } from './CarDrivers';
import { KnockdownDirector, stepKnockdownCamera } from './KnockdownDirector';
import { applyHitBump, isLocalKnockedDown } from '../utils/playerKnockdown';
import { findStandSpot, pickFreeExit, stepWalker } from '../utils/walkCollision';
import { applyGestureCamera, endGestureView, getGestureEye, restoreEye } from '../utils/gestureView';
import { closeWheel, getWheel, nudgeWheel, openWheel, pointWheel } from '../utils/gestureWheel';
import {
  askJump, CROUCH_SPEED, isLow, localEyeHeight, localMoves, resetLocalMoves, stepLocalMoves,
} from '../utils/playerMoves';
import { GestureDirector } from './GestureDirector';
import {
  consumeShadowMapDirty,
  DrivingTelemetryData,
  INITIAL_DRIVING_TELEMETRY,
  markReflectorDirty,
  publishDrivingTelemetry,
  requestMovingShadow,
  requestShadowMapUpdate,
  setScreenCenterGround,
} from '../utils/renderControl';
import type { LiftOccupancy } from '../utils/liftOccupancy';
import { InteractProjector } from '../interact/InteractProjector';

const STUCK_SLIP = [0.8, 0.8, 0.8, 0.8];
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const _carOrigin = new THREE.Vector3();
const _carTilt = new THREE.Euler(0, 0, 0, 'YXZ');
/** The camera of the planner when it opens, from what it looks at, and its height over the plan from above (m) */
const PLAN_FROM = new THREE.Vector3(21, 19, 17.75);
const ABOVE = 105;
/** Of the two views of the planner (deg) */
const PLAN_FOV = 16;
const ORBIT_FOV = 45;
const _planTarget = new THREE.Vector3();
const _planOffset = new THREE.Vector3();
/** On the plan from above the left button drags the plan, as there is nothing to turn */
const PLAN_BUTTONS = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const ORBIT_BUTTONS = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const PLAN_TOUCHES = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
const ORBIT_TOUCHES = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
const NO_PLAYERS: PlayerAvatarsProps['players'] = [];

/** Draws far regions relative to a point there (utils/renderOrigin.ts). Mount first: others write positions for it */
const RenderOrigin: React.FC = () => {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useLayoutEffect(() => {
    // The gate outside: it looks at the scene before anything is moved
    const undoOrigin = installRenderOrigin(gl, scene);
    const undoGate = installShaderGate(gl, scene, isSceneWarm);
    return () => { undoGate(); undoOrigin(); };
  }, [gl, scene]);
  useFrame(({ camera }) => updateRenderOrigin(camera.position.x, camera.position.z));
  return null;
};

/**
 * On-demand shadow map controller:
 * - Disables Three.js's default 60 Hz shadow map redraw when nothing moves (0 ms shadow pass when static)
 * - Immediately updates shadows on object/lift/gate/door/camera changes and staggered GLB mount warmups
 * - While driving, only refreshes shadows when the car actually moves (via requestShadowMapUpdate)
 */
const SmartShadowUpdater: React.FC<{
  objects: SceneObject[];
  gateOpen: boolean;
  cameraMode: CameraMode;
  showOpenDoors: boolean;
  openDoorCarIds: Record<string, boolean>;
  rayTracing: boolean;
}> = ({
  objects,
  gateOpen,
  cameraMode,
  showOpenDoors,
  openDoorCarIds,
  rayTracing,
}) => {
  const { gl } = useThree();

  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    const timers = [300, 900, 1800, 3000].map((ms) =>
      window.setTimeout(() => requestShadowMapUpdate(1), ms)
    );
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);

  useEffect(() => {
    requestShadowMapUpdate(2);
  }, [objects, gateOpen, cameraMode, showOpenDoors, openDoorCarIds, rayTracing]);

  useFrame(() => {
    if (consumeShadowMapDirty()) {
      gl.shadowMap.needsUpdate = true;
    }
  });

  return null;
};

/**
 * Sun shadow frustum that follows the camera's focus instead of covering a fixed area,
 * so shadow resolution does not depend on how big the yard map grows.
 * - Half-size 70 m with a 2048² map, or 40 m with 1024² for simple shadows: 7-8 cm per texel
 * - Re-centres only when the focus drifts > SUN_RECENTER_DIST, so the shadow map is not
 *   redrawn every frame while orbiting
 * - The centre is snapped to whole shadow-map texels in light space, so static shadows
 *   never shimmer when the frustum moves
 */
const SUN_SHADOWS = {
  full: { half: 70, map: 2048, focusDist: 55 },
  low: { half: 40, map: 1024, focusDist: 25 },
} as const;
type SunShadow = { half: number; map: number; focusDist: number };
/** Casters up to this far towards the sun: a low sun throws the shadow of a tower block over several streets (m) */
const SUN_DISTANCE = 260;
const SUN_RECENTER_DIST = 8;

// Light-space basis matching DirectionalLightShadow's lookAt (camera z = sun dir, up = +Y).
// The key light follows the day cycle (sun by day, moon by night: ENV.keyDir), so the basis is
// rebuilt whenever the applied direction changes.
const SUN_Z = new THREE.Vector3(...SUN_DIR).normalize();
const SUN_X = new THREE.Vector3(0, 1, 0).cross(SUN_Z).normalize();
const SUN_Y = new THREE.Vector3().crossVectors(SUN_Z, SUN_X);
function setSunBasis(dir: readonly [number, number, number]): void {
  SUN_Z.set(dir[0], dir[1], dir[2]).normalize();
  // Keep the light above the ground plane for the shadow camera even when the key dips low
  if (SUN_Z.y < 0.05) SUN_Z.setY(0.05).normalize();
  SUN_X.set(0, 1, 0).cross(SUN_Z).normalize();
  SUN_Y.crossVectors(SUN_Z, SUN_X);
}
/** Re-aim the key light only after it turned by more than this (accelerated time: ~every 3 s) */
const SUN_REAIM_COS = Math.cos(THREE.MathUtils.degToRad(0.75));
/** Minimum time between re-aims (manual slider drags) */
const SUN_REAIM_MIN_S = 0.12;
const _keyDir = new THREE.Vector3();
const _keyColor = new THREE.Color();
const _camDir = new THREE.Vector3();
const _focus = new THREE.Vector3();
const _snapped = new THREE.Vector3();

/**
 * Shadow centre: the orbit target in the planning views (3D/2D, where the camera can sit up
 * to 240 m away), otherwise the ground point the player looks at, at most `maxDist` ahead.
 */
function getShadowFocus(
  camera: THREE.Camera,
  orbitTarget: THREE.Vector3 | null,
  maxDist: number,
  out: THREE.Vector3
): THREE.Vector3 {
  if (orbitTarget) {
    out.copy(orbitTarget);
    out.y = 0;
    return out;
  }
  // Several metres below the hall in Wrocław, up to 600 m above it in the mountains. With a low sun a wrong height
  // would move the shadow map far off the player
  const level = levelAt(camera.position.x, camera.position.z);
  const ground = Number.isFinite(level) ? level - HALL_ELEVATION : 0;
  camera.getWorldDirection(_camDir);
  const pos = camera.position;
  let t = 25;
  if (_camDir.y < -0.05) t = Math.min(maxDist, Math.max(0, (ground - pos.y) / _camDir.y));
  out.copy(pos).addScaledVector(_camDir, t);
  out.y = ground;
  return out;
}

function snapToShadowTexels(p: THREE.Vector3, { half, map }: SunShadow, out: THREE.Vector3): THREE.Vector3 {
  const texel = (half * 2) / map;
  const x = Math.round(p.dot(SUN_X) / texel) * texel;
  const y = Math.round(p.dot(SUN_Y) / texel) * texel;
  const z = p.dot(SUN_Z);
  return out.set(0, 0, 0).addScaledVector(SUN_X, x).addScaledVector(SUN_Y, y).addScaledVector(SUN_Z, z);
}

/**
 * Warm key light with a camera-following shadow map.
 * The map is only re-rendered on demand (see SmartShadowUpdater) and on re-centring.
 */
const SunLight: React.FC<{ rayTracing: boolean; cameraMode: CameraMode }> = ({ rayTracing, cameraMode }) => {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const scene = useThree((s) => s.scene);
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  const centerRef = useRef<THREE.Vector3 | null>(null);
  const aimedDirRef = useRef(new THREE.Vector3(...SUN_DIR).normalize());
  const lastAimRef = useRef(-Infinity);
  const paletteVersionRef = useRef(-1);
  const lastFlashRef = useRef(0);
  const { shadows, tracing } = useGraphics();
  const tracedMap = rayTracing ? TRACING[tracing].shadowMap : 0;
  const shadow = useMemo<SunShadow>(
    () => (tracedMap ? { half: 90, map: tracedMap, focusDist: 60 } : SUN_SHADOWS[shadows === 'low' ? 'low' : 'full']),
    [tracedMap, shadows]
  );
  // three.js keeps the map and the frustum it once made: drop them after a change of the settings
  useEffect(() => {
    const s = lightRef.current?.shadow;
    if (!s) return;
    s.map?.dispose();
    s.map = null;
    s.camera.updateProjectionMatrix();
    centerRef.current = null;
    requestShadowMapUpdate(2);
  }, [shadow, shadows, rayTracing]);
  useEffect(() => {
    paletteVersionRef.current = -1; // re-apply the palette after a mode switch
  }, [rayTracing]);

  useEffect(() => {
    const light = lightRef.current;
    if (!light) return;
    scene.add(light.target);
    SUN_LIGHT.current = light;
    centerRef.current = null; // force placement on the next frame
    return () => {
      SUN_LIGHT.current = null;
      scene.remove(light.target);
    };
  }, [scene]);

  useFrame(({ camera, clock }) => {
    const light = lightRef.current;
    if (!light) return;

    // Intensity & colour from the day-cycle palette (+ lightning), cheap uniform writes
    if (paletteVersionRef.current !== ENV.paletteVersion || ENV.flash !== lastFlashRef.current) {
      paletteVersionRef.current = ENV.paletteVersion;
      lastFlashRef.current = ENV.flash;
      const p = ENV.palette;
      light.intensity = p.keyIntensity * (rayTracing ? 1.03 : 1) + ENV.flash * 1.2;
      light.color.copy(_keyColor.setRGB(p.keyColor[0], p.keyColor[1], p.keyColor[2], THREE.SRGBColorSpace));
    }

    // Re-aim when the sun/moon moved enough: rebuild the light basis and force a re-placement,
    // which redraws the shadow map once (requestShadowMapUpdate also refreshes the floor reflection)
    _keyDir.set(ENV.keyDir[0], ENV.keyDir[1], ENV.keyDir[2]).normalize();
    const now = clock.elapsedTime;
    let reaimed = false;
    if (_keyDir.dot(aimedDirRef.current) < SUN_REAIM_COS && now - lastAimRef.current >= SUN_REAIM_MIN_S) {
      aimedDirRef.current.copy(_keyDir);
      lastAimRef.current = now;
      setSunBasis(ENV.keyDir);
      reaimed = true;
    }

    const orbitTarget = cameraMode !== 'walkthrough' ? controls?.target ?? null : null;
    const focus = getShadowFocus(camera, orbitTarget, shadow.focusDist, _focus);
    const center = centerRef.current;
    if (!reaimed && center && center.distanceToSquared(focus) < SUN_RECENTER_DIST * SUN_RECENTER_DIST) return;

    centerRef.current = (center ?? new THREE.Vector3()).copy(focus);
    snapToShadowTexels(focus, shadow, _snapped);
    light.target.position.copy(_snapped);
    light.target.updateMatrixWorld();
    light.position.copy(_snapped).addScaledVector(SUN_Z, SUN_DISTANCE);
    light.updateMatrixWorld();
    requestShadowMapUpdate(1);
  });

  return (
    <directionalLight
      ref={lightRef}
      // Initial values only: the day cycle drives intensity & colour every palette update
      intensity={NOON_KEY}
      color="#fff4e2"
      castShadow={shadows !== 'off'}
      shadow-mapSize-width={shadow.map}
      shadow-mapSize-height={shadow.map}
      shadow-camera-left={-shadow.half}
      shadow-camera-right={shadow.half}
      shadow-camera-top={shadow.half}
      shadow-camera-bottom={-shadow.half}
      shadow-camera-near={1}
      shadow-camera-far={SUN_DISTANCE + 120}
      shadow-bias={-0.00012}
      shadow-normalBias={0.03}
    />
  );
};

/** Pixel ratio in use. The Canvas applies its `dpr` again on every render, so it has to be this one */
const governedDpr = { value: 0 };

/**
 * Zero-React-re-render FPS monitor + smooth adaptive DPR governor:
 * - Updates the FPS badge directly via DOM ref twice per second
 * - Gently adjusts renderer pixelRatio if sustained FPS dips below 42, and restores up to target when >= 56,
 *   within the range the graphics settings allow (dprLimits)
 * - On phones: if the lowest resolution did not make it any faster (battery saving caps the frame rate at 30), the
 *   sharp picture comes back and stays until the frame rate changes
 */
/** At the lowest resolution that long (half seconds) before it is judged: the sky gets simpler in the meantime (SkyLoadWatch) */
const FLOOR_TICKS = 20;
const PerformanceGovernor: React.FC<{
  fpsRef: React.RefObject<HTMLSpanElement>;
  rayTracing: boolean;
}> = ({ fpsRef, rayTracing }) => {
  const { setDpr } = useThree();
  const frames = useRef(0);
  const lastTime = useRef(performance.now());
  const lowStreak = useRef(0);
  const highStreak = useRef(0);
  /** `before`: FPS at which the resolution began to fall; `held`: FPS that it cannot help; `done`: it does help after all */
  const trial = useRef({ before: 0, ticks: 0, held: 0, done: false });
  const { resolution, tracing } = useGraphics();
  const { min: minDpr, max: maxDpr } = dprLimits(rayTracing);

  useEffect(() => {
    governedDpr.value = dprLimits(rayTracing).start;
    setDpr(governedDpr.value);
    lowStreak.current = 0;
    highStreak.current = 0;
    trial.current = { before: 0, ticks: 0, held: 0, done: false };
  }, [rayTracing, resolution, tracing, setDpr]);

  useFrame(() => {
    frames.current += 1;
    const now = performance.now();
    const elapsed = now - lastTime.current;
    if (elapsed >= 500) {
      const fps = Math.round((frames.current * 1000) / elapsed);
      if (fpsRef.current) {
        fpsRef.current.textContent = `${fps} FPS`;
      }

      const t = trial.current;
      if (fps >= 56) {
        t.held = 0;
        t.done = false;
      } else if (fps < t.held * 0.8) {
        // Slower with the sharp picture: no second try, or the two would take turns
        t.held = 0;
        t.done = true;
      }
      if (fps >= 42) t.before = t.ticks = 0;
      else if (PHONE && !rayTracing && !t.held && !t.done) {
        t.before ||= fps;
        t.ticks = governedDpr.value <= minDpr + 0.02 ? t.ticks + 1 : 0;
        if (t.ticks >= FLOOR_TICKS && fps < t.before * 1.15) {
          Object.assign(t, { before: 0, ticks: 0, held: fps });
          governedDpr.value = dprLimits(rayTracing).start;
          setDpr(governedDpr.value);
        }
      }

      if (t.held) {
        lowStreak.current = 0;
      } else if (fps < 42) {
        lowStreak.current += 1;
        highStreak.current = 0;
        if (lowStreak.current >= 2 && governedDpr.value > minDpr + 0.02) {
          governedDpr.value = Math.max(
            minDpr,
            Math.round((governedDpr.value - 0.12) * 100) / 100
          );
          setDpr(governedDpr.value);
          lowStreak.current = 0;
        }
      } else if (fps >= 56) {
        highStreak.current += 1;
        lowStreak.current = 0;
        if (highStreak.current >= 4 && governedDpr.value < maxDpr - 0.02) {
          governedDpr.value = Math.min(
            maxDpr,
            Math.round((governedDpr.value + 0.08) * 100) / 100
          );
          setDpr(governedDpr.value);
          highStreak.current = 0;
        }
      } else {
        lowStreak.current = 0;
        highStreak.current = 0;
      }

      frames.current = 0;
      lastTime.current = now;
    }
  });
  return null;
};

export type DrivingTelemetry = DrivingTelemetryData;

interface SceneProps {
  objects: SceneObject[];
  selectedId: string | null;
  onSelect: (id: string | null, more?: boolean) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  /** Change Bogdan's trailer, together with the cars that move with it (see withTrailer) */
  onTrailerChange: (patch: TrailerPatch, cars?: ReadonlyArray<{ id: string } & Pose2D>) => void;
  /** We stopped driving a car: leave it here, or strap it onto the trailer (see parkCar) */
  onParkCar: (carId: string, pose: Pose2D) => void;
  cameraMode: CameraMode;
  transformMode: TransformMode;
  showGrid: boolean;
  showOpenDoors: boolean;
  showLabels: boolean;
  showDimensions: boolean;
  gateOpen: boolean;
  rayTracing: boolean;
  liftCars: LiftOccupancy;
  showTurningPath: boolean;
  turnDirection: TurnDirection;
  turnProgress: number;
  turnStraightDist: number;
  openDoorCarIds: Record<string, boolean>;
  drivingCarId: string | null;
  /** Our seat when we are a passenger */
  ride: Ride | null;
  drivingCameraView: DrivingCameraView;
  sittingSofaId: string | null;
  kebabsRemaining?: number;
  eatKebabSeq?: number;
  onNearbyCarChange: (carId: string | null) => void;
  onNearbySofaChange: (sofaId: string | null) => void;
  onStandUpSofa: () => void;
  onWalkthroughCarClick: (carId: string) => void;
  onInteractKey: () => void;
  onTakeWheel: () => void;
  onToggleGate: () => void;
  onToggleRoof: () => void;
  onToggleDrivingCamera: () => void;
  onPointerLockChange: (locked: boolean) => void;
  fpsRef: React.RefObject<HTMLSpanElement>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
  carOccupants?: Record<string, { nickname: string; isLocal: boolean }>;
  /** Nicks of the other players riding in a car, by car */
  carPassengers?: Record<string, string>;
  onLocalCarStateSample?: (state: Omit<CarStatePacket, 'type' | 'peerId'>) => void;
  /** Car tuning workshop: camera glides to the car on the lift (3D mode only) */
  workshopFocus?: WorkshopFocus | null;
  /** Multiplayer: other players as walking figures + sending our own pose */
  playerAvatars?: PlayerAvatarsProps;
  raceStore?: RaceStore;
}

/**
 * Feed the strongest impact of this physics step into the damage model: our car takes it
 * in the zone facing the contact, a car we hit takes it on the opposite side.
 */
function reportCarImpact(
  car: SceneObject,
  ds: DriftCarState,
  preVx: number,
  preVz: number,
  objects: SceneObject[],
  remoteCars: Map<string, RemoteCarLiveState> | undefined
): void {
  const now = performance.now() / 1000;
  const dirX = ds.impactDirX;
  const dirZ = ds.impactDirZ;
  // World -> car-local (+X left, +Z front) for a car with yaw rotY
  let c = Math.cos(ds.rotY);
  let s = Math.sin(ds.rotY);
  applyCarImpact(car.id, car.kind, dirX * c - dirZ * s, dirX * s + dirZ * c, ds.impactSpeed, now, preVx, preVz, dirX, dirZ, ds.impactPointX, ds.impactPointZ);
  if (crackSump(car.id, car.kind, dirX * s + dirZ * c, ds.impactSpeed)) showCityNotice(LEAK_NOTICE);
  // The same place in the world, for the car we ran into
  const hitX = ds.x + ds.impactPointX * c + ds.impactPointZ * s;
  const hitZ = ds.z - ds.impactPointX * s + ds.impactPointZ * c;

  const otherId = ds.impactOtherId;
  if (!otherId || otherId.startsWith('traffic:') || otherId.startsWith('police:') || otherId.startsWith('rail:')) return;
  const other = objects.find((o) => o.id === otherId);
  if (!other) return;
  const remote = remoteCars?.get(otherId);
  const oRot = remote ? remote.interpRotY : other.rotationY;
  c = Math.cos(oRot);
  s = Math.sin(oRot);
  // Contact direction seen from the other car points back at us
  const localDirX = -dirX * c + dirZ * s;
  const localDirZ = -dirX * s - dirZ * c;
  if (remote) {
    // Multiplayer: the player driving that car applies the hit and everyone gets the result
    reportRemoteCarHit({
      carId: other.id,
      kind: other.kind,
      localDirX,
      localDirZ,
      speed: ds.impactSpeed,
      vx: remote.vx,
      vz: remote.vz,
      worldDirX: -dirX,
      worldDirZ: -dirZ,
    });
    return;
  }
  applyCarImpact(
    other.id,
    other.kind,
    localDirX,
    localDirZ,
    ds.impactSpeed,
    now,
    preVx * 0.35,
    preVz * 0.35,
    -dirX,
    -dirZ,
    (hitX - other.x) * c - (hitZ - other.z) * s,
    (hitX - other.x) * s + (hitZ - other.z) * c
  );
  crackSump(other.id, other.kind, localDirZ, ds.impactSpeed);
}

/** Moves the other players' cars every frame, from what netPlayback.ts makes of their packets (zero React re-renders) */
interface RemoteSuspensionEntry {
  tracker: RemoteSuspensionTracker;
  spec: CarDriftSpec;
  length: number;
  width: number;
  /** Too far to be seen: nothing but its place is kept up */
  asleep: boolean;
  /** Drawn as a box (farCar.ts), last made so at `maskedAt` */
  far: boolean;
  maskedAt: number;
}

/** The fog hides everything from 480 m on */
const REMOTE_CAR_SLEEP_M = 600;
const REMOTE_CAR_SHADOW_M = 150;

const RemoteCarsAnimator: React.FC<{
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  drivingCarId: string | null;
  objects: SceneObject[];
}> = ({ remoteCarStatesRef, carGroupRefs, drivingCarId, objects }) => {
  const lastShadowTick = useRef(0);
  const objectsRef = useRef(objects);
  objectsRef.current = objects;
  // One sprung-body estimator per remote car, created once per carId (no per-frame allocation)
  const suspensions = useRef(new Map<string, RemoteSuspensionEntry>());
  useFrame(({ clock, camera }, delta) => {
    const map = remoteCarStatesRef?.current;
    const susps = suspensions.current;
    if (susps.size > (map ? map.size : 0)) {
      susps.forEach((_, id) => {
        if (!map || !map.has(id)) {
          susps.delete(id);
          // Car released / player left: settle the body back onto its wheels
          const g = carGroupRefs.current[id];
          if (g) {
            resetSprungPose(g);
            showNearCar(g);
          }
        }
      });
    }
    if (!map || map.size === 0) return;

    const dt = Math.min(delta, 0.05);
    const nowMs = performance.now();
    const flat = (camera as THREE.OrthographicCamera).isOrthographicCamera;
    let movedAny = false;

    map.forEach((rc, carId) => {
      if (carId === drivingCarId) return;
      const { interpX: prevX, interpZ: prevZ, interpRotY: prevRotY } = rc;
      rc.playback.step(nowMs, delta);
      const at = rc.playback.out;
      rc.interpX = at.x;
      rc.interpZ = at.z;
      rc.interpRotY = at.rotY;
      rc.interpSteer = at.aux;
      const moved = Math.abs(at.x - prevX) + Math.abs(at.z - prevZ);
      const turned = Math.atan2(Math.sin(at.rotY - prevRotY), Math.cos(at.rotY - prevRotY));

      const obj = objectsRef.current.find((o) => o.id === carId);
      let entry = susps.get(carId);
      if (!entry) {
        const kind = obj?.kind ?? 'bmw_e46_coupe';
        entry = {
          tracker: createRemoteSuspensionTracker(),
          spec: applyTuningToDriftSpec(CAR_DRIFT_SPECS[kind], kind, obj?.tuning),
          length: CATALOG[kind].length,
          width: CATALOG[kind].width,
          asleep: false,
          far: false,
          maskedAt: 0,
        };
        susps.set(carId, entry);
      }
      const grp = carGroupRefs.current[carId];
      const distance = flat ? 0 : Math.hypot(at.x - camera.position.x, at.z - camera.position.z);
      if (grp && obj) {
        entry.far = distance > (entry.far ? FAR_CAR.until : FAR_CAR.from);
        if (!entry.far) showNearCar(grp);
        else if (nowMs - entry.maskedAt > 1000) {
          entry.maskedAt = nowMs;
          showFarCar(grp, CATALOG[obj.kind], obj.color ?? CATALOG[obj.kind].defaultColor);
        }
        if (!entry.far) entry.maskedAt = 0;
      }
      // Beyond the fog: only keep it where it is
      if (distance > REMOTE_CAR_SLEEP_M) {
        entry.asleep = true;
        grp?.position.set(at.x, entry.tracker.susp.roadY, at.z);
        grp?.rotation.set(0, at.rotY, 0, 'YXZ');
        return;
      }
      // Woken up or teleported: the springs know nothing about the way here
      if (entry.asleep || moved > 15) {
        entry.asleep = false;
        entry.tracker = createRemoteSuspensionTracker();
      }
      // No pitch/roll on the wire: estimate body motion from signed speed & yaw rate
      const signedSpeed = at.vx * Math.sin(at.rotY) + at.vz * Math.cos(at.rotY);
      entry.tracker.susp.tied = remoteRig()?.towId === carId;
      stepRemoteSuspension(
        entry.tracker,
        entry.spec,
        rc.interpX,
        rc.interpZ,
        rc.interpRotY,
        signedSpeed,
        entry.length,
        entry.width,
        dt
      );
      const susp = entry.tracker.susp;

      if (grp) {
        grp.position.set(rc.interpX, wheelsY(susp), rc.interpZ);
        grp.rotation.order = 'YXZ';
        grp.rotation.set(susp.roadPitch + susp.airPitch, rc.interpRotY, susp.roadRoll + susp.airRoll);
        const lean = rimLean(carId);
        applySprungPose(grp, susp.heave + lean.heave, susp.bodyPitch + lean.pitch, susp.bodyRoll + lean.roll);
        // Rolling / steering wheels only within sight (spin angle is not visible from afar)
        if (distance < 80) {
          updateRemoteCarWheels(grp, rc, signedSpeed, turned / Math.max(delta, 1e-3), entry.spec.drivetrain, dt);
        }
      }
      // Shadows and reflections of a car further away are not worth drawing everything again for
      if (
        distance < REMOTE_CAR_SHADOW_M &&
        (moved + Math.abs(turned) > 0.0005 ||
          Math.abs(susp.heaveVel) + Math.abs(susp.pitchVel) + Math.abs(susp.rollVel) > 0.05)
      ) {
        movedAny = true;
      }
    });

    if (movedAny) {
      const now = clock.getElapsedTime();
      if (now - lastShadowTick.current > 0.05) {
        lastShadowTick.current = now;
        requestMovingShadow();
        markReflectorDirty();
      }
    }
  });
  return null;
};

const WALK_FOV = 68;
/** Wider lens in the car, so the dash, the road and the door mirrors fit in one view */
const COCKPIT_FOV = 76;

/** Haliniarstwo: where the walk was left for the planner, to go on from there. `fromCar`: stand beside that spot */
let lastWalkPose: { x: number; y: number; z: number; yaw: number; pitch: number; fromCar: boolean } | null = null;
/** The next walk begins afresh, not where the last one was left */
export const forgetWalkPose = (): void => { lastWalkPose = null; };
/** As far as a head in a seat turns: enough to see out of the rear window (rad) */
const HEAD_YAW_MAX = 2.7;
const HEAD_PITCH_MAX = 0.75;
const clampHeadYaw = (yaw: number) => Math.max(-HEAD_YAW_MAX, Math.min(HEAD_YAW_MAX, yaw));
/** Looking back, the head leans to the middle of the cabin, or the seat and the pillar fill the view */
const leanToSeeBack = (eye: THREE.Vector3, yaw: number) => {
  eye.x *= 1 - 0.85 * THREE.MathUtils.smoothstep(Math.abs(yaw), 1.5, HEAD_YAW_MAX);
};

function setCameraFov(camera: THREE.Camera, fov: number): void {
  const persp = camera as THREE.PerspectiveCamera;
  if (!persp.isPerspectiveCamera || persp.fov === fov) return;
  persp.fov = fov;
  persp.updateProjectionMatrix();
}

/**
 * First-person WASD walkthrough + interactive car driving controller:
 * - On foot: eye height 1.70 m, proximity detection near cars, E/click to open door & enter.
 * - Inside car: LHD driver-seat view in the car's own interior + live mirrors + 60 FPS drift physics.
 */
const WalkthroughController: React.FC<{
  objects: SceneObject[];
  gateOpen: boolean;
  drivingCarId: string | null;
  /** Our seat when we are a passenger */
  ride: Ride | null;
  drivingCameraView: DrivingCameraView;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  driftFxRef: React.MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  /** Change Bogdan's trailer, together with the cars that move with it (see withTrailer) */
  onTrailerChange: (patch: TrailerPatch, cars?: ReadonlyArray<{ id: string } & Pose2D>) => void;
  /** We stopped driving a car: leave it here, or strap it onto the trailer (see parkCar) */
  onParkCar: (carId: string, pose: Pose2D) => void;
  sittingSofaId: string | null;
  kebabsRemaining?: number;
  eatKebabSeq?: number;
  onNearbyCarChange: (carId: string | null) => void;
  onNearbySofaChange: (sofaId: string | null) => void;
  onStandUpSofa: () => void;
  onInteractKey: () => void;
  onTakeWheel: () => void;
  onToggleGate: () => void;
  onToggleRoof: () => void;
  onToggleDrivingCamera: () => void;
  onPointerLockChange: (locked: boolean) => void;
  onLocalCarStateSample?: (state: Omit<CarStatePacket, 'type' | 'peerId'>) => void;
}> = ({
  objects,
  gateOpen,
  drivingCarId,
  ride,
  drivingCameraView,
  carGroupRefs,
  driftFxRef,
  remoteCarStatesRef,
  onUpdateObject,
  onTrailerChange,
  onParkCar,
  sittingSofaId,
  kebabsRemaining = 3,
  eatKebabSeq = 0,
  onNearbyCarChange,
  onNearbySofaChange,
  onStandUpSofa,
  onInteractKey,
  onTakeWheel,
  onToggleGate,
  onToggleRoof,
  onToggleDrivingCamera,
  onPointerLockChange,
  onLocalCarStateSample,
}) => {
  const { camera, gl, scene } = useThree();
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
  const rideRef = useRef<Ride | null>(null);
  /** Where the car we ride in was last seen (`kind` null = not yet): that is where we get out */
  const ridePose = useRef<{ kind: SceneObject['kind'] | null; x: number; z: number; rotY: number }>({
    kind: null, x: 0, z: 0, rotY: 0,
  });
  const takeWheelRef = useRef(onTakeWheel);
  takeWheelRef.current = onTakeWheel;
  const sittingSofaIdRef = useRef(sittingSofaId);
  const walkPos = useRef<[number, number]>([0, 0]);
  const standUpSofaRef = useRef(onStandUpSofa);
  standUpSofaRef.current = onStandUpSofa;
  const interactRef = useRef(onInteractKey);
  interactRef.current = onInteractKey;
  const toggleGateRef = useRef(onToggleGate);
  toggleGateRef.current = onToggleGate;
  const toggleRoofRef = useRef(onToggleRoof);
  toggleRoofRef.current = onToggleRoof;
  const toggleCamRef = useRef(onToggleDrivingCamera);
  toggleCamRef.current = onToggleDrivingCamera;
  const updateObjRef = useRef(onUpdateObject);
  updateObjRef.current = onUpdateObject;
  const trailerChangeRef = useRef(onTrailerChange);
  trailerChangeRef.current = onTrailerChange;
  const parkCarRef = useRef(onParkCar);
  parkCarRef.current = onParkCar;
  const localCarSampleRef = useRef(onLocalCarStateSample);
  localCarSampleRef.current = onLocalCarStateSample;
  const nextNetSendTime = useRef(0);

  // Live 2D rigid-body drift physics state (mutated at 60 FPS, committed to React on exit)
  const driveState = useRef<DriftCarState>(createInitialDriftState());
  const exitPose = useRef<CarRoadPose>({ y: 0, pitch: 0, roll: 0 });
  const chaseCam = useRef(createChaseCamera());
  const smoothDriftLookYaw = useRef(0);

  const lastNearbyId = useRef<string | null>(null);
  const lastNearbySofaId = useRef<string | null>(null);
  const preSitPosRef = useRef<{ x: number; z: number } | null>(null);
  const tvAnimTimeRef = useRef(0);
  const tvLastRedrawRef = useRef(0);
  const lastTelemetryTime = useRef(0);
  const lastTelemetryKey = useRef('');
  const lastDriveShadowTime = useRef(0);
  const nearbyCheckFrame = useRef(0);
  const activeCarRef = useRef<SceneObject | null>(null);
  const wheelGroupRef = useRef<THREE.Group>(null);
  const rimRef = useRef<THREE.Group>(null);
  const speedNeedleRef = useRef<THREE.Group>(null);
  const rpmNeedleRef = useRef<THREE.Group>(null);
  const tachoFracRef = useRef(0);
  const driverEye = useRef(new THREE.Vector3());
  const mirrorRig = useMemo(() => createMirrorRenderRig(), []);
  const cockpitShell = useMemo(() => new CockpitShell(COCKPIT_MATTE), []);
  const cockpitCarId = drivingCarId ?? ride?.carId;
  const cockpitKind = objects.find((o) => o.id === cockpitCarId)?.kind ?? null;

  /** Car last driven outside the estate: comes back to the hall together with its driver on foot */
  const awayCarId = useRef<string | null>(null);

  /** First free place in the yard for a car (or a walker) coming home */
  const findHomeSpot = useCallback((car: SceneObject | null, skip = 0) => {
    const spec = CATALOG[car?.kind ?? 'bmw_e46_coupe'];
    const isFree = (x: number, z: number, rotY: number, width: number, length: number) => !checkCarDrivingCollision(
      car?.id ?? '', x, z, rotY, width, length, objectsRef.current, gateOpenRef.current, remoteCarStatesRef?.current
    );
    const free = POZNAN_RETURN_SPOTS.filter((s) => isFree(s.x, s.z, s.rotY, spec.width + 0.4, spec.length + 0.6));
    // The trailer comes along and needs room behind the car
    const withRoom = car && rig.hitch === car.id
      ? free.filter((s) => {
          const t = poseBehind(car.kind, s, 0);
          return isFree(t.x, t.z, t.rotY, trailerType().w, trailerType().l);
        })
      : [];
    return withRoom[skip] ?? withRoom[0] ?? free[skip] ?? free[0] ?? POZNAN_RETURN_SPOTS[0];
  }, [remoteCarStatesRef]);

  /** Leave the car we were driving, or being driven in: Bogdan stays where his shuttle got to */
  const leaveCar = useCallback((carId: string, ds: DriftCarState) => {
    const b = bogdanRuntime;
    let pose: Pose2D = { x: ds.x, z: ds.z, rotY: ds.rotY };
    if (isBogdanCarryingPlayer() && b.playerCarId === carId && b.bogdanId) {
      if (b.phase === 'loading') pose = { x: b.loadStartX, z: b.loadStartZ, rotY: b.loadStartRotY };
      const at = b.phase === 'loading' ? objectsRef.current.find((o) => o.id === b.bogdanId) : null;
      if (!at) trailerChangeRef.current({ angle: wrapAngle(rig.yaw - b.bRotY) }, [{ id: b.bogdanId, x: b.bx, z: b.bz, rotY: b.bRotY }]);
    }
    if (ds.roadReady) noteCarLevel(carId, ds.roadY);
    parkCarRef.current(carId, pose);
    setTrailerHud(null, null);
  }, []);

  /** Park a car in the yard, a trailer hitched to it straight behind it. Its model is moved by hand too: React skips it when the spot is where it last parked */
  const parkCarAtHome = useCallback((car: SceneObject, spot: { x: number; z: number; rotY: number }) => {
    if (resolveTrailer(objectsRef.current)?.hitch === car.id) {
      trailerChangeRef.current({ angle: 0 }, [{ id: car.id, x: spot.x, z: spot.z, rotY: spot.rotY }]);
    } else updateObjRef.current(car.id, { x: spot.x, z: spot.z, y: undefined, rotationY: spot.rotY });
    const grp = carGroupRefs.current[car.id];
    if (!grp) return;
    const spec = CATALOG[car.kind];
    const pose = computeCarRoadPose(spot.x, spot.z, spot.rotY, spec.length, spec.width, exitPose.current);
    grp.position.set(spot.x, pose.y, spot.z);
    grp.rotation.order = 'YXZ';
    grp.rotation.set(pose.pitch, spot.rotY, pose.roll);
  }, []);

  /** Put the car we drive, standing still, somewhere else, a hitched trailer straight behind it */
  const moveDrivenCar = useCallback((car: SceneObject, spot: Pose2D) => {
    // Moved in mid-air: that is not where the jump ends
    stopStunts();
    driveState.current = createInitialDriftState(car.id, spot.x, spot.z, spot.rotY);
    if (rig.hitch === car.id) placeBehind(car.kind, spot.x, spot.z, spot.rotY, 0);
    trackCityLevel(spot.x, spot.z);
    updateSurfaceContact(driveState.current, CATALOG[car.kind]);
    forgetRoadTrail();
    lookOffsetYaw.current = 0;
    lastTelemetryKey.current = '';
    nextNetSendTime.current = 0;
    smoothDriftLookYaw.current = 0;
    chaseCam.current.ready = false;
  }, []);

  /** Fast travel, as soon as the ground there is loaded */
  const carryOutTeleport = useCallback((to: Jump) => {
    const driven = driveState.current.carId;
    const blocked = teleportBlock(driven, rideRef.current !== null);
    if (blocked || !isCityReady(to.x, to.z, ARRIVAL_RADIUS)) {
      if (!blocked && !isTeleportLate()) return;
      clearTeleport();
      if (to.onFail) to.onFail();
      else showCityNotice(blocked ?? 'Nie udało się wczytać tego miejsca');
      return;
    }
    clearTeleport();
    if (driven) {
      const car = objectsRef.current.find((o) => o.id === driven);
      if (!car) return;
      const { width, length } = CATALOG[car.kind];
      // Where the trams are over there
      clearTransit();
      stepTransit(trafficClock(), to.x, to.z, 200, false);
      const isFree = (x: number, z: number, rotY: number, w: number, l: number) => {
        if (isPositionInsideHall(x, z) || insideTransit(x, z, getGroundY(x, z), w, l, rotY) || checkCarDrivingCollision(
          car.id, x, z, rotY, w, l, objectsRef.current, gateOpenRef.current, remoteCarStatesRef?.current
        )) return false;
        // Rails and tyre walls push a car away: try it on a copy
        const probe = createInitialDriftState(car.id, x, z, rotY);
        return isInPoznan(x, z) ? isAboveCircuit(x, z) || !resolvePoznanBarriers(probe, x, z, w, l) : !resolveTorKrzywaBarrierBounce(probe, w, l) && !resolveKartBarriers(probe, x, z, w, l);
      };
      const fits = (x: number, z: number, rotY: number) => {
        if (!isFree(x, z, rotY, width + 0.6, length + 1)) return false;
        if (rig.hitch !== car.id) return true;
        const t = poseBehind(car.kind, { x, z, rotY }, 0);
        return isFree(t.x, t.z, t.rotY, trailerType().w, trailerType().l);
      };
      const spot = to.home || (isPositionInsideHall(to.x, to.z) && isOnSite(to.x, to.z)) ? findHomeSpot(car, to.skip)
        : to.places?.().find((p) => fits(p.x, p.z, p.rotY)) ?? findStreetSpot(to, fits, rig.hitch === car.id ? 16 : 9);
      if (!spot) return showCityNotice('W pobliżu nie ma miejsca na drodze');
      moveDrivenCar(car, spot);
      camera.position.set(spot.x, getGroundY(spot.x, spot.z) + 2, spot.z);
    } else {
      const at: [number, number] = [0, 0];
      const step = to.skip ? 1.6 : 0;
      // On the bridge or under it, as before
      if (to.exact) trackCityLevel(to.x, to.z, to.exact.y);
      const found = to.cell || findStandSpot(to.x + Math.cos(to.skip ?? 0) * step, to.z + Math.sin(to.skip ?? 0) * step, gateOpenRef.current, at);
      const [x, z] = to.cell ? [to.x, to.z] : at;
      const inCity = !isOnSite(x, z) && !isLevel(x, z);
      const bad = to.exact ? inCity && !isCityOpen(x, z) : !found || (inCity && (!isCityOpen(x, z) || isCityWater(x, z) || isCityBuilding(x, z)));
      if (bad) {
        return to.onFail ? to.onFail() : showCityNotice('W pobliżu nie ma gdzie stanąć');
      }
      if (sittingSofaIdRef.current) {
        preSitPosRef.current = null;
        standUpSofaRef.current();
      }
      // Or it would pull us straight back to that car
      stopHelping();
      stopTheft();
      endGestureView(camera);
      resetLocalMoves();
      trackCityLevel(x, z);
      camera.position.set(x, getGroundY(x, z) + 1.7, z);
      const id = to.tow && (to.tow.carId ?? awayCarId.current);
      const car = id ? objectsRef.current.find((o) => o.id === id) : undefined;
      // Not one that somebody else drives, nor a stolen one left behind
      if (to.tow && car && !remoteCarStatesRef?.current?.has(car.id) && (to.tow.carId || !isStolen(car.id))) {
        const { width, length } = CATALOG[car.kind];
        const places = to.tow.places(resolveTrailer(objectsRef.current)?.hitch === car.id);
        parkCarAtHome(car, places.find((p) => !checkCarDrivingCollision(
          car.id, p.x, p.z, p.rotY, width + 0.2, length, objectsRef.current, gateOpenRef.current, remoteCarStatesRef?.current
        )) ?? places[0]);
        to.tow.done(car.id);
      }
    }
    clearTraffic();
    resetTrackTimer();
    stopPoznanTimer();
    stopKartTimer();
    requestShadowMapUpdate(3);
    to.onArrive?.();
  }, [camera, remoteCarStatesRef, findHomeSpot, moveDrivenCar, parkCarAtHome]);

  /** The short way home from another region: the driven car (or the walker) turns up in the yard */
  const carryOutTripHome = useCallback(() => {
    const driven = drivingCarIdRef.current;
    const live = remoteCarStatesRef?.current;
    // On foot, going home: take our car along unless somebody drives it or it is no longer there
    const own = objectsRef.current.find((o) => o.id === (driven ?? awayCarId.current));
    const left = own !== undefined && isRoundOn() && isStolen(own.id); // has to be driven
    const car = own && (driven || (!left && !isOnSite(own.x, own.z) && !live?.has(own.id))) ? own : null;
    const spot = findHomeSpot(car);
    if (car && driven) {
      moveDrivenCar(car, spot);
    } else {
      if (car) parkCarAtHome(car, spot);
      const [x, z] = clampWalkthroughPosition(spot.x + 2.4, spot.z, 0.35, gateOpenRef.current);
      // Else the outside camera would put us back where the gesture started
      endGestureView(camera);
      camera.position.set(x, getGroundY(x, z) + 1.7, z);
      yaw.current = 0;
    }
    awayCarId.current = null;
    resetTrackTimer();
    stopPoznanTimer();
    stopKartTimer();
    requestShadowMapUpdate(3);
    finishTrip();
  }, [camera, remoteCarStatesRef, findHomeSpot, parkCarAtHome, moveDrivenCar]);

  /** Where we are, to come back to after a refresh. Not while flying or on Bogdan's trailer */
  useEffect(() => offerPlace(() => {
    if (isLocalKnockedDown() || isBogdanCarryingPlayer()) return null;
    const ds = driveState.current;
    const seat = { yaw: lookOffsetYaw.current, pitch: pitch.current, awayCarId: awayCarId.current };
    if (ds.carId) {
      const y = ds.roadReady ? ds.roadY : getGroundY(ds.x, ds.z);
      noteCarLevel(ds.carId, y);
      return { mode: 'drive', carId: ds.carId, x: ds.x, z: ds.z, y, rotY: ds.rotY, ...seat };
    }
    const at = ridePose.current;
    if (rideRef.current) {
      const { carId } = rideRef.current;
      const y = carGroupRefs.current[carId]?.position.y ?? 0;
      return at.kind ? { mode: 'ride', carId, x: at.x, z: at.z, y, rotY: at.rotY, ...seat } : null;
    }
    // In photo mode the camera is off on its own, we stand where we were
    if (photo.active) return null;
    const { x, z } = (getArrestEye() ?? getIntroEye() ?? getVisitEye() ?? getGestureEye())?.eye ?? camera.position;
    return { mode: 'foot', carId: null, x, z, y: getGroundY(x, z), rotY: 0, ...seat, yaw: yaw.current };
  }), [camera, carGroupRefs]);

  /** WebRTC multiplayer car state, 30 times a second (zero React re-renders) */
  const sendCarSample = (ds: DriftCarState, carId: string, now: number, vx: number, vz: number) => {
    const period = 1 / SEND_HZ.car;
    // Frames do not fall exactly on the beat: take the closest one and keep the beat, or 30 would become 20
    if (!localCarSampleRef.current || now < nextNetSendTime.current - 0.004) return;
    nextNetSendTime.current = Math.max(nextNetSendTime.current, now - period) + period;
    const lights = localCarLights.carId === carId ? localCarLights.flags : 0;
    const popups = localCarLights.carId === carId ? localCarLights.popups : 0;
    const b = bogdanRuntime;
    const shuttle = b.bogdanId && b.phase !== 'idle' && b.phase !== 'prompt';
    localCarSampleRef.current({
      carId,
      x: ds.x,
      z: ds.z,
      ...(ds.roadReady && !isOnSite(ds.x, ds.z) ? { y: Math.round(ds.roadY * 10) / 10 } : null),
      rotY: ds.rotY,
      steer: ds.steer,
      isDrifting: ds.isDrifting,
      rearWheelSlip: ds.rearWheelSlip,
      frontWheelSlip: ds.frontWheelSlip,
      wheelSlip: ds.wheelSlip,
      vx,
      vz,
      speed: Math.hypot(vx, vz),
      engine: [
        localEngine.gear,
        Math.round(localEngine.rpm),
        Math.round(localEngine.load * 100) / 100,
        localEngine.onLimiter ? 1 : 0,
        localPopCounter(),
      ],
      ...(lights ? { lights } : null),
      ...(popups ? { popups } : null),
      ...(shuttle
        ? { rig: rigPacket(b.bogdanId!, b.bx, b.bz, b.bRotY) }
        : rig.hitch === carId ? { rig: rigPacket(carId, ds.x, ds.z, ds.rotY) } : null),
    });
  };

  /** Leave the first-person cabin: hide it, restore the car's own model and the normal lens */
  const hideCockpit = useCallback(() => {
    if (wheelGroupRef.current) wheelGroupRef.current.visible = false;
    cockpitShell.hide();
    setCameraFov(camera, WALK_FOV);
  }, [camera, cockpitShell]);

  useEffect(() => {
    return () => {
      cockpitShell.hide();
      mirrorRig.dispose();
    };
  }, [mirrorRig, cockpitShell]);

  /** Put the camera on foot next to a car: out of the door on `side` (1 = the car's left), else another free place */
  const stepOut = (kind: SceneObject['kind'], x: number, z: number, rotY: number, side: 1 | -1) => {
    const spec = CATALOG[kind];
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    // On the trailer: past the edge of its deck
    const reach = (Math.max(spec.width, isOverDeck(x, z, rotY) ? trailerType().w : 0) / 2 + 0.72) * side;
    const candidates: Array<[number, number]> = [
      [x + reach * c, z - reach * s],
      [x - reach * c, z + reach * s],
      [x + (spec.length / 2 + 0.8) * s, z + (spec.length / 2 + 0.8) * c],
    ];
    const wanted = pickPaintBayExit(x, z, candidates);
    const [ex, ez] = pickFreeExit(wanted, candidates, x, z, gateOpenRef.current);
    camera.position.set(ex, getGroundY(ex, ez) + 1.7, ez);
    yaw.current = rotY + Math.PI; // Look back toward car / hall
    pitch.current = -0.06;
  };

  /** Is the view from behind the car? The Trabant's driver stays inside */
  const isChaseView = () => drivingCameraViewRef.current === 'chase' &&
    !(drivingCarIdRef.current && isDeadTrabant(activeCarRef.current));

  /** Mouse, finger or stick in a car (rad, + = right / down): all the way round outside, as far as a neck goes inside */
  const turnCarView = (dx: number, dy: number) => {
    if (isChaseView()) {
      lookOffsetYaw.current = wrapAngle(lookOffsetYaw.current - dx);
      const cam = chaseCam.current;
      cam.tilt = Math.max(TILT_MIN, Math.min(TILT_MAX, cam.tilt + dy));
    } else {
      lookOffsetYaw.current = clampHeadYaw(lookOffsetYaw.current - dx);
      pitch.current = Math.max(-HEAD_PITCH_MAX, Math.min(HEAD_PITCH_MAX, pitch.current - dy));
    }
  };

  /**
   * A passenger's view. Everything comes from the car's own matrices, already moved this frame:
   * RemoteCarsAnimator subscribed to the frame loop before this controller was mounted.
   */
  const stepRide = (at: Ride, dt: number) => {
    const car = objectsRef.current.find((o) => o.id === at.carId);
    const carGroup = carGroupRefs.current[at.carId];
    if (!car || !carGroup) return;
    const body = getSprungBody(carGroup) ?? carGroup;
    body.updateWorldMatrix(true, false);
    _carOrigin.setFromMatrixPosition(body.matrixWorld);
    _carTilt.setFromRotationMatrix(body.matrixWorld, 'YXZ');
    const { x, y, z } = _carOrigin;
    const rotY = _carTilt.y;
    const last = ridePose.current;
    // Taken home (or to the track) by the short way: the outside camera must not sweep across the map
    if (last.kind && Math.abs(x - last.x) + Math.abs(z - last.z) > 15) chaseCam.current.ready = false;
    last.kind = car.kind;
    last.x = x;
    last.z = z;
    last.rotY = rotY;
    // Getting out under a bridge must not put us on top of it
    trackCityLevel(x, z, carGroup.position.y);

    // Unlike the driver's, a passenger's view stays where the stick has left it
    if (pad.lookX || pad.lookY) turnCarView(pad.lookX * 2.6 * dt, pad.lookY * 1.8 * dt);

    const spec = CATALOG[car.kind];
    const live = remoteCarStatesRef?.current?.get(at.carId);
    if (drivingCameraViewRef.current === 'chase' || photo.outside) {
      hideCockpit();
      stepChaseCamera(chaseCam.current, {
        towing: rig.hitch === car.id, height: spec.height, x, groundY: y, z, rotY, vx: live?.vx ?? 0, vz: live?.vz ?? 0,
        lookYaw: lookOffsetYaw.current, insideHall: isPositionInsideHall(x, z),
      }, dt);
      camera.position.copy(chaseCam.current.eye);
      clampCameraToPaintBay(x, z, camera.position);
      camera.lookAt(chaseCam.current.target);
      return;
    }

    chaseCam.current.ready = false;
    setCameraFov(camera, COCKPIT_FOV);
    const cockpitSpec = getCockpitSpec(car.kind);
    const cockpit = wheelGroupRef.current;
    if (cockpit) {
      cockpit.visible = true;
      cockpitShell.show(carGroup, cockpitSpec);
      cockpit.matrix.copy(body.matrixWorld);
      cockpit.matrixWorldNeedsUpdate = true;
    }
    const eye = driverEye.current;
    if (at.seat === 1) {
      getDriverEye(car.kind, eye);
      eye.x = -eye.x;
    } else {
      getSeatEye(getCarSeats(car.kind)[at.seat] ?? getCarSeats(car.kind)[0], eye);
    }
    lookOffsetYaw.current = clampHeadYaw(lookOffsetYaw.current);
    leanToSeeBack(eye, lookOffsetYaw.current);
    camera.position.copy(eye.applyMatrix4(body.matrixWorld));
    euler.current.set(
      pitch.current - _carTilt.x * 0.45, rotY + Math.PI + lookOffsetYaw.current, -_carTilt.z * 0.55, 'YXZ'
    );
    camera.quaternion.setFromEuler(euler.current);

    const { maxSteerDrift } = CAR_DRIFT_SPECS[car.kind];
    if (rimRef.current) rimRef.current.rotation.z = -((live?.interpSteer ?? 0) / maxSteerDrift) * (cockpitSpec.steerTurn ?? 4.2);
    if (speedNeedleRef.current) {
      const speedKmh = Math.hypot(live?.vx ?? 0, live?.vz ?? 0) * 3.6;
      speedNeedleRef.current.rotation.z = -2.35 + Math.min(1, speedKmh / cockpitSpec.art.maxSpeed) * 4.7;
    }
    if (rpmNeedleRef.current) {
      const rpmFrac = Math.min(0.96, (live?.engine?.[1] ?? 0) / ((cockpitSpec.art.maxRpm ?? 8) * 1000));
      tachoFracRef.current += (rpmFrac - tachoFracRef.current) * (1 - Math.exp(-12 * dt));
      rpmNeedleRef.current.rotation.z = -2.35 + tachoFracRef.current * 4.7;
    }
    if (getGraphics().mirrors === 'on') updateCockpitMirrors(
      mirrorRig, gl, scene, x, y, z, rotY, spec.width, spec.length, spec.height, cockpit, carGroup
    );
  };

  // Sync enter / exit car transitions
  useEffect(() => {
    // Whatever we were doing on foot is over, and the camera is back in the eyes
    endGestureView(camera);
    resetLocalMoves();
    const prevId = drivingCarIdRef.current;
    drivingCarIdRef.current = drivingCarId;
    forgetDrivenTires();

    // Exiting a car: commit final live pose to React state and place player safely beside driver door
    if (prevId && prevId !== drivingCarId && driveState.current.carId === prevId) {
      const ds = driveState.current;
      const car = objectsRef.current.find((o) => o.id === prevId);
      // Not rounded: a car resting against a wall would round into it and be stuck on re-entry
      leaveCar(prevId, ds);

      // Park the car on the same 4-wheel road pose parked cars use, and settle the sprung body
      const prevGroup = carGroupRefs.current[prevId];
      if (prevGroup && car) {
        const exitSpec = CATALOG[car.kind];
        const pose = computeCarRoadPose(
          ds.x, ds.z, ds.rotY, exitSpec.length, exitSpec.width, exitPose.current, ds.roadReady ? ds.roadY : undefined);
        prevGroup.position.set(ds.x, pose.y, ds.z);
        prevGroup.rotation.order = 'YXZ';
        prevGroup.rotation.set(pose.pitch, ds.rotY, pose.roll);
        resetSprungPose(prevGroup);
      }

      if (car) {
        stepOut(car.kind, ds.x, ds.z, ds.rotY, getCarSeats(car.kind)[0].hip[0] < 0 ? -1 : 1);
      }

      driveState.current = createInitialDriftState();
      resetRefuel();
      resetTireOff();
      resetLocalDrivetrain();
      activeCarRef.current = null;
      setRealRun(false);
      driftFxRef.current.active = false;
      chaseCam.current.ready = false;
      smoothDriftLookYaw.current = 0;
      publishDrivingTelemetry(INITIAL_DRIVING_TELEMETRY);
      resetTrackTimer();
      stopPoznanTimer();
      stopKartTimer();
      cancelBogdanShuttle();
      requestShadowMapUpdate(2);
      hideCockpit();
    }

    clearCruise();
    // Entering a car: initialize live drift physics state from the car's current pose
    if (drivingCarId) {
      const car = objectsRef.current.find((o) => o.id === drivingCarId) ?? null;
      activeCarRef.current = car;
      if (car) {
        const driftSpec = applyTuningToDriftSpec(CAR_DRIFT_SPECS[car.kind], car.kind, car.tuning);
        driveState.current = createInitialDriftState(car.id, car.x, car.z, car.rotationY);
        // Start the HUD from the real surface under the wheels and forget the previous drive's dedupe key
        updateSurfaceContact(driveState.current, CATALOG[car.kind]);
        lastTelemetryKey.current = '';
        lookOffsetYaw.current = 0;
        pitch.current = -0.06;
        chaseCam.current.ready = false;
        chaseCam.current.tilt = 0;
        smoothDriftLookYaw.current = 0;
        publishDrivingTelemetry({
          ...INITIAL_DRIVING_TELEMETRY,
          drivetrain: driftSpec.drivetrain,
          surface: driveState.current.surface,
        });
      }
    }
  }, [drivingCarId, camera, carGroupRefs, driftFxRef, leaveCar]);

  // Getting in and out as a passenger. After the effect above: `drivingCarIdRef` is already up to date
  useEffect(() => {
    const prev = rideRef.current;
    rideRef.current = ride;
    if (ride) {
      endGestureView(camera);
      resetLocalMoves();
      lookOffsetYaw.current = 0;
      pitch.current = -0.06;
      chaseCam.current.ready = false;
      chaseCam.current.tilt = 0;
    } else if (prev && !drivingCarIdRef.current) {
      hideCockpit();
      const at = ridePose.current;
      if (at.kind) stepOut(at.kind, at.x, at.z, at.rotY, getCarSeats(at.kind)[prev.seat]?.hip[0] > 0 ? 1 : -1);
    }
    ridePose.current.kind = null;
  }, [ride, camera, hideCockpit]);

  // Sync sit on sofa / stand up transitions (aims camera at the 65" TV when seated)
  useEffect(() => {
    endGestureView(camera);
    resetLocalMoves();
    const prevSofaId = sittingSofaIdRef.current;
    sittingSofaIdRef.current = sittingSofaId;

    if (prevSofaId && !sittingSofaId) {
      // Stand back up cleanly where the user stood before sitting
      const back = preSitPosRef.current;
      if (back) {
        const [sx, sz] = clampWalkthroughPosition(back.x, back.z, 0.35, gateOpenRef.current);
        camera.position.set(sx, getGroundY(sx, sz) + 1.7, sz);
      }
      preSitPosRef.current = null;
      return;
    }

    if (sittingSofaId && sittingSofaId !== prevSofaId) {
      const sofa = objectsRef.current.find((o) => o.id === sittingSofaId);
      if (!sofa) return;
      preSitPosRef.current = { x: camera.position.x, z: camera.position.z };

      // Place seated eye position on the main long cushion of the corner sofa
      const cos = Math.cos(sofa.rotationY);
      const sin = Math.sin(sofa.rotationY);
      const localSeatX = -0.45;
      const localSeatZ = -0.35;
      const seatX = sofa.x + localSeatX * cos + localSeatZ * sin;
      const seatZ = sofa.z - localSeatX * sin + localSeatZ * cos;
      const seatY = getGroundY(seatX, seatZ) + 1.12;
      camera.position.set(seatX, seatY, seatZ);

      // Look directly at the nearest TV rack if present, otherwise face sofa's +X front
      let bestTv: SceneObject | null = null;
      let bestDistSq = Infinity;
      for (const obj of objectsRef.current) {
        if (obj.kind !== 'tire_rack_tv') continue;
        const dSq = (obj.x - seatX) ** 2 + (obj.z - seatZ) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestTv = obj;
        }
      }

      if (bestTv) {
        const dx = bestTv.x - seatX;
        const dz = bestTv.z - seatZ;
        const dy = getGroundY(bestTv.x, bestTv.z) + 1.32 - seatY;
        const horiz = Math.max(0.1, Math.hypot(dx, dz));
        yaw.current = Math.atan2(-dx, -dz);
        pitch.current = Math.max(-0.45, Math.min(0.45, Math.atan2(dy, horiz)));
      } else {
        yaw.current = Math.atan2(-cos, sin);
        pitch.current = 0;
      }
      euler.current.set(pitch.current, yaw.current, 0, 'YXZ');
      camera.quaternion.setFromEuler(euler.current);
      tvLastRedrawRef.current = 0;
    }
  }, [sittingSofaId, camera]);

  // Initial walkthrough camera & input listeners
  useEffect(() => {
    const persp = camera as THREE.PerspectiveCamera;
    persp.fov = WALK_FOV;
    persp.near = 0.05;
    persp.updateProjectionMatrix();

    const home = isHaliniarstwoOn() && isHomeHall() && getHaliniarstwo().starterChosen ? getHomeProperty() : null;
    if (lastWalkPose && isHaliniarstwoOn()) {
      const p = lastWalkPose;
      if (p.fromCar) requestTeleport({ x: p.x, z: p.z }, null);
      else if (!isOnSite(p.x, p.z) && !isCityReady(p.x, p.z, ARRIVAL_RADIUS)) {
        requestTeleport({ x: p.x, z: p.z, exact: { y: p.y - 1.7 } }, null);
      }
      camera.position.set(p.x, p.y, p.z);
      yaw.current = p.yaw;
      pitch.current = p.pitch;
    } else if (home && !home.isMainHall) {
      // Player rents another hall/blaszak or owns a mall parking spot (NOT Smardzów Main Hall!)
      const front = walkFront(home);
      const gy = getGroundY(front.x, front.z);
      if (!isOnSite(front.x, front.z) && !isCityReady(front.x, front.z, ARRIVAL_RADIUS)) {
        requestTeleport({ x: front.x, z: front.z, yard: true, cell: true }, null);
      }
      camera.position.set(front.x, (Number.isFinite(gy) ? gy : 0) + 1.7, front.z);
      // Look toward the garage entrance / parking bay
      yaw.current = home.kind === 'parking' ? home.rotationY : Math.atan2(front.x - home.x, front.z - home.z);
      pitch.current = -0.04;
    } else {
      camera.position.set(1.5, 1.7, 7.25);
      yaw.current = -Math.PI / 2;
      pitch.current = -0.04;
    }
    euler.current.set(pitch.current, yaw.current, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler.current);

    const dom = gl.domElement;

    const handlePointerLockChange = () => {
      const locked = document.pointerLockElement === dom;
      isLocked.current = locked;
      // A drag from before the lock would jump from where it began
      isDragging.current = false;
      // Esc with a captured cursor only reaches us this way
      if (!locked) closeWheel(false);
      onPointerLockChange(locked);
    };

    const handleMouseDown = (e: MouseEvent) => {
      // A tap would capture the cursor on Android, and lift buttons then wait for the crosshair
      if (e.button !== 0 || getWheel().open || policeHolds() || isMouseFromTouch()) return;
      // Lift buttons first: aimed at with the crosshair, or already pressed with the cursor
      if (getLiftHold() || (isLocked.current && pressAimedLiftButton('pointer'))) return;
      // When already pointer-locked & near a car or sofa on foot, left-click interacts!
      if (
        isLocked.current &&
        !drivingCarIdRef.current &&
        !rideRef.current &&
        !sittingSofaIdRef.current &&
        !isLocalKnockedDown() &&
        (lastNearbyId.current || lastNearbySofaId.current)
      ) {
        interactRef.current();
        // Or it would go on to the car where the cursor was left, and get into the door just opened
        swallowNextClick();
        return;
      }
      isDragging.current = true;
      lastMouse.current = { x: e.clientX, y: e.clientY };
      if (document.pointerLockElement !== dom) void lockPointer(dom);
    };

    const handleMouseUp = () => {
      isDragging.current = false;
    };

    const turnView = (dx: number, dy: number) => {
      if (drivingCarIdRef.current || rideRef.current) {
        turnCarView(dx, dy);
      } else {
        yaw.current -= dx;
        pitch.current = Math.max(-1.25, Math.min(1.25, pitch.current - dy));
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (photo.active || isMouseFromTouch()) return;
      // The mouse picks a gesture; while one plays, the view we come back to must not turn
      if (getWheel().open || getGestureEye()) {
        lastMouse.current = { x: e.clientX, y: e.clientY };
        if (!getWheel().open || getWheel().touch) return;
        if (isLocked.current) {
          const move = filterMouse(e.movementX, e.movementY);
          if (move) nudgeWheel(move.dx, move.dy);
        } else pointWheel(e.clientX, e.clientY);
        return;
      }
      let dx = 0;
      let dy = 0;
      if (isLocked.current) {
        const move = filterMouse(e.movementX, e.movementY);
        if (!move) return;
        dx = move.dx * 0.0022;
        dy = move.dy * 0.0022;
      } else if (isDragging.current) {
        dx = (e.clientX - lastMouse.current.x) * 0.0032;
        dy = (e.clientY - lastMouse.current.y) * 0.0032;
        lastMouse.current = { x: e.clientX, y: e.clientY };
      } else {
        return;
      }

      turnView(dx, dy);
    };

    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      return ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable;
    };
    // Release all held keys when focus leaves the page (Alt-Tab, switching tabs) so the car doesn't keep going
    const releaseAllKeys = () => {
      for (const code of Object.keys(keys.current)) keys.current[code] = false;
      // The button may come up outside the window: a drag left on would jump from where it began
      isDragging.current = false;
      closeWheel(false);
    };
    const onVisibilityChange = () => {
      if (document.hidden) releaseAllKeys();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Workshop menu (or another modal) owns the keyboard
      if (isUiModalOpen()) return;
      // Typing a nickname / room code must not drive, open doors or toggle the gate
      if (isTypingTarget(e.target)) return;
      const onFoot = !drivingCarIdRef.current && !rideRef.current && !sittingSofaIdRef.current;
      // Space must not press the HUD button clicked last
      if (onFoot && e.code === 'Space') e.preventDefault();
      // Cmd+C / Ctrl+F: not ours, and macOS never reports the key going up
      if ((e.metaKey || e.ctrlKey) && ['KeyB', 'KeyC', 'KeyE', 'KeyF', 'KeyG'].includes(e.code)) return;
      if (e.repeat) {
        keys.current[e.code] = true;
        return;
      }
      keys.current[e.code] = true;
      if (e.code === 'KeyE' || e.code === 'KeyF') {
        // Hold a lift button. Else E does what the screen offers, F opens a door, gets in and out and sits down
        if (pressAimedLiftButton('key') || isLocalKnockedDown()) return;
        if (e.code === 'KeyE') {
          // Or the letter ends up in a search field that has just opened
          e.preventDefault();
          runInteract();
        } else interactRef.current();
      } else if (e.code === 'KeyB') {
        toggleGateRef.current();
      } else if (e.code === 'KeyC' && (drivingCarIdRef.current || rideRef.current)) {
        toggleCamRef.current();
      } else if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && rideRef.current && !drivingCarIdRef.current) {
        takeWheelRef.current();
      } else if (onFoot && !isLocalKnockedDown()) {
        if (e.code === 'Space') askJump();
        else if (e.code === 'KeyG') openWheel();
        else if (e.code === 'Escape') closeWheel(false);
      } else if (drivingCarIdRef.current && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.code === 'KeyQ') requestShift(1);
        else if (e.code === 'KeyZ') {
          // In the paint shop Z belongs to the colour panel
          if (getPaintBayCarId() !== drivingCarIdRef.current) requestShift(-1);
        }
        else if (e.code === 'KeyL') toggleManualGearbox();
        else if (e.code === CRUISE_KEY) toggleCruise();
        // In the paint shop digits pick a colour
        else if (e.code === ROOF_KEY && !e.repeat && getPaintBayCarId() !== drivingCarIdRef.current && getMoneyKey() !== ROOF_KEY) toggleRoofRef.current();
        else if (e.code === 'Digit1' && getPaintBayCarId() !== drivingCarIdRef.current) toggleLocalPopups();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.current[e.code] = false;
      // macOS never reports keys let go while Cmd is down (a screenshot, Cmd+Tab): W would stay pressed for good
      if (e.key === 'Meta') for (const code of Object.keys(keys.current)) keys.current[code] = false;
      if (e.code === 'KeyG' && !getWheel().touch) closeWheel(true);
      // Firefox presses a focused button on keyup
      if (e.code === 'Space' && !drivingCarIdRef.current && !isUiModalOpen() && !isTypingTarget(e.target)) e.preventDefault();
    };

    document.addEventListener('pointerlockchange', handlePointerLockChange);
    const inCar = () => Boolean(drivingCarIdRef.current || rideRef.current);
    // A finger on a lift button only holds the button
    const handsFree = () => !photo.active && !isUiModalOpen() && !getLiftHold();
    const detachTouchLook = attachTouchLook(dom, {
      canLook: () => inCar() || (handsFree() && !getWheel().open && !getGestureEye()),
      onLook: turnView,
      canStick: handsFree,
    });
    // The wheel moves the outside camera closer or further
    const handleWheel = (e: WheelEvent) => {
      if (!(drivingCarIdRef.current || rideRef.current) || !isChaseView()) return;
      e.preventDefault();
      const cam = chaseCam.current;
      cam.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, cam.zoom * Math.exp(e.deltaY * (e.deltaMode ? 0.03 : 0.001))));
    };
    dom.addEventListener('wheel', handleWheel, { passive: false });
    dom.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAllKeys);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      // The career has no jumps: the walk goes on from here after the planner
      const ownCar = driveState.current.carId;
      if (isHaliniarstwoOn() && Number.isFinite(camera.position.x) && Number.isFinite(camera.position.z)) {
        const at = ownCar ? driveState.current : camera.position;
        lastWalkPose = {
          x: at.x, y: ownCar ? getGroundY(at.x, at.z) + 1.7 : camera.position.y, z: at.z,
          yaw: yaw.current, pitch: pitch.current, fromCar: ownCar !== null,
        };
      }
      // Commit car position if user switched out of walkthrough while still driving
      const activeId = driveState.current.carId;
      if (activeId) {
        const ds = driveState.current;
        const grp = carGroupRefs.current[activeId];
        if (grp) {
          // Same parked pose as a normal exit: 4-wheel road pose + body settled on its wheels
          const car = objectsRef.current.find((o) => o.id === activeId);
          if (car) {
            const cs = CATALOG[car.kind];
            const pose = computeCarRoadPose(ds.x, ds.z, ds.rotY, cs.length, cs.width, exitPose.current);
            grp.position.set(ds.x, pose.y, ds.z);
            grp.rotation.order = 'YXZ';
            grp.rotation.set(pose.pitch, ds.rotY, pose.roll);
          } else {
            grp.rotation.order = 'YXZ';
            grp.rotation.set(0, ds.rotY, 0);
          }
          resetSprungPose(grp);
        }
        leaveCar(activeId, ds);
        // As on getting out: a friend may drive or refuel it before we are back
        resetRefuel();
        resetTireOff();
        resetLocalDrivetrain();
        cancelBogdanShuttle();
      }
      // Leaving the walk outside the hall's surroundings: nobody could fetch the car from there later.
      // From the workshop we go back to it
      const comesBack = isHaliniarstwoOn() && !isOnSite(camera.position.x, camera.position.z);
      const left = pausedWalk() || comesBack ? undefined : objectsRef.current.find((o) => o.id === awayCarId.current);
      if (left && (left.id === activeId || (!isOnSite(left.x, left.z) && !remoteCarStatesRef?.current?.has(left.id)))) {
        parkCarAtHome(left, findHomeSpot(left));
      }
      driftFxRef.current.active = false;
      closeWheel(false);
      endGestureView(camera);
      resetLocalMoves();
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      detachTouchLook();
      dom.removeEventListener('wheel', handleWheel);
      dom.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAllKeys);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (document.pointerLockElement === dom) {
        document.exitPointerLock?.();
      }
      resetMobileDriveInput();
      stopPoznanTimer();
      stopKartTimer();
      resetPoznanTravel();
      clearTeleport();
      onPointerLockChange(false);
      // Or what we still stand beside would never be reported again
      lastNearbyId.current = lastNearbySofaId.current = null;
      onNearbyCarChange(null);
      onNearbySofaChange(null);
    };
  }, [camera, gl, onPointerLockChange, onNearbyCarChange, onNearbySofaChange, findHomeSpot, parkCarAtHome, remoteCarStatesRef, leaveCar]);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05) * stuntTime();
    // Keys held when a modal opened must not keep walking / driving underneath it
    if (isUiModalOpen()) {
      for (const code in keys.current) keys.current[code] = false;
      mobileWalkInput.moveX = mobileWalkInput.moveY = 0;
    }
    stepVitals(drivingCarIdRef.current ?? rideRef.current?.carId ?? null, dt);

    // === BOGDAN: the jump to Tor Krzywa is about to happen (or was refused): our car is off the trailer, he is home again ===
    if (bogdanRuntime.phase === 'departing' && bogdanRuntime.phaseTime > 0 && (getTeleport() || getPoznanTravel().trip !== KRZYWA)) {
      const id = bogdanRuntime.bogdanId!;
      cancelBogdanShuttle();
      const bGrp = carGroupRefs.current[id];
      if (bGrp) {
        bGrp.position.set(BOGDAN_HOME.x, getGroundY(BOGDAN_HOME.x, BOGDAN_HOME.z), BOGDAN_HOME.z);
        bGrp.rotation.set(0, BOGDAN_HOME.rotY, 0);
      }
      trailerChangeRef.current({ angle: 0 }, [{ id, ...BOGDAN_HOME }]);
      const ds = driveState.current;
      const car = objectsRef.current.find((o) => o.id === ds.carId);
      if (car) moveDrivenCar(car, { x: ds.x, z: ds.z, rotY: ds.rotY });
    }

    // === OTHER REGIONS: short way home, presence for the HUD ===
    if (!isLocalKnockedDown() && takeTripHome()) carryOutTripHome();
    // The first frame can come before the effects that put the camera at the start: they would undo the jump
    const ready = hasPlaceSource();
    const jump = ready ? getTeleport() : null;
    if (jump) {
      if (isLocalKnockedDown()) clearTeleport();
      else carryOutTeleport(jump);
    }
    // Back after a refresh: look the way we did
    const look = ready ? takeLook(drivingCarIdRef.current ?? rideRef.current?.carId ?? null) : null;
    if (look) {
      (look.carId ? lookOffsetYaw : yaw).current = look.yaw;
      pitch.current = look.pitch;
      awayCarId.current = look.awayCarId;
    }
    const drivenId = driveState.current.carId;
    if (drivenId) {
      trackPoznanPresence(driveState.current.x, driveState.current.z, !isBogdanCarryingPlayer());
      if (isRoundCar(drivenId)) { /* gone with its round: never the car we left somewhere */ }
      else if (!isOnSite(driveState.current.x, driveState.current.z)) awayCarId.current = drivenId;
      // Driven home: from now on it is an ordinary car of the estate
      else if (awayCarId.current === drivenId) awayCarId.current = null;
    } else {
      trackPoznanPresence(camera.position.x, camera.position.z, false);
    }

    // === MODE A: DRIVING INSIDE A CAR (2D Slip-Angle Drift Physics) ===
    const activeCarId = drivingCarIdRef.current;
    if (activeCarId && driveState.current.carId === activeCarId) {
      const car = activeCarRef.current ?? objectsRef.current.find((o) => o.id === activeCarId);
      const carGroup = carGroupRefs.current[activeCarId];
      if (!car) return;

      const spec = CATALOG[car.kind];
      const driftSpec = fadedSpec(wornSpec(towedSpec(applyTuningToDriftSpec(CAR_DRIFT_SPECS[car.kind], car.kind, car.tuning), car.id, car.kind), car.id), car.id, car.kind);
      const ds = driveState.current;
      ds.flatTires = trackDrivenTires(car.id, car.kind);
      const isBrokenTrabant = isDeadTrabant(car);
      const prevCarX = ds.x;
      const prevCarZ = ds.z;
      const prevCarRot = ds.rotY;

      let throttle = keys.current['KeyW'] || keys.current['ArrowUp'] || mobileDriveInput.throttle ? 1 : Math.max(pad.throttle, wheel.throttle);
      let brakeRev = keys.current['KeyS'] || keys.current['ArrowDown'] || mobileDriveInput.brakeRev ? 1 : Math.max(pad.brake, wheel.brake);
      const keyLeft = keys.current['KeyA'] || keys.current['ArrowLeft'] || mobileDriveInput.steer <= -1;
      const keyRight = keys.current['KeyD'] || keys.current['ArrowRight'] || mobileDriveInput.steer >= 1;
      const stick = pad.steer || mobileDriveInput.steer;
      const steerAnalog = !keyLeft && !keyRight && stick !== 0;
      let steerLeft = keyLeft ? 1 : steerAnalog ? Math.max(0, -stick) : 0;
      let steerRight = keyRight ? 1 : steerAnalog ? Math.max(0, stick) : 0;
      const wheelAt = wheelSteering(steerLeft > 0 || steerRight > 0);
      let steerDirect = wheelAt === null ? null : -wheelAt;
      let handbrake = keys.current['Space'] || mobileDriveInput.handbrake || pad.handbrake || wheel.handbrake ? 1 : 0;
      // Clutch pedal: held down the drive is cut, let go under power and it kicks
      let clutch =
        keys.current['ShiftLeft'] || keys.current['ShiftRight'] || mobileDriveInput.clutchKick || pad.clutchKick || wheel.clutch
          ? 1
          : 0;
      // Framing a picture, being written a ticket, inspected or unconscious: the car brakes to a stop, whatever the pedals say
      if (photo.active || policeHolds() || isRoundHeld() || isTandemHeld() || isInInspection() || isKnockedOut() || isVisiting()) {
        const moving = Math.abs(driveState.current.vFwd) > 0.6;
        throttle = moving && driveState.current.vFwd < 0 ? 1 : 0;
        brakeRev = moving && driveState.current.vFwd > 0 ? 1 : 0;
        handbrake = moving ? 0 : 1;
        steerLeft = steerRight = clutch = 0;
        steerDirect = null;
      } else if (examinerBrakes()) {
        // The same, but the wheel stays with the driver
        const v = driveState.current.vFwd;
        throttle = v < -0.6 ? 1 : 0;
        brakeRev = v > 0.6 ? 1 : 0;
        handbrake = Math.abs(v) > 0.6 ? 0 : 1;
        clutch = 0;
      }
      // Beer turns the wheel by itself
      const wander = Math.hypot(driveState.current.vx, driveState.current.vz) > 3 ? sway() * 0.45 : 0;
      if (wander) {
        if (steerDirect !== null) steerDirect = Math.max(-1, Math.min(1, steerDirect + wander));
        else {
          const turn = Math.max(-1, Math.min(1, steerLeft - steerRight + wander));
          steerLeft = Math.max(0, turn);
          steerRight = Math.max(0, -turn);
        }
      }
      throttle = stepCruise(driveState.current.vFwd, throttle, brakeRev > 0 || handbrake > 0, dt);
      // A tyre is off its rim: that wheel hardly grips
      const rimWheel = tireOffWheel(activeCarId);
      driveState.current.bareRim = rimSlot(rimWheel);
      padLookInCar(lookOffsetYaw, pitch, dt, isChaseView() ? chaseCam.current : null, HEAD_YAW_MAX);
      const now = clock.getElapsedTime();

      let crankShakeX = 0;
      let crankShakeY = 0;
      publishLocalCarLights(activeCarId, 0);

      // Alone in photo mode: the car stays as it is, mid-drift included, and goes on from there
      if (isWorldFrozen()) {
        driftFxRef.current.active = false;
        const cockpit = wheelGroupRef.current;
        if (photo.outside) hideCockpit();
        else if (cockpit && carGroup && (isBrokenTrabant || drivingCameraViewRef.current === 'cockpit')) {
          cockpit.visible = true;
          cockpitShell.show(carGroup, getCockpitSpec(car.kind));
        }
        return;
      }

      // === BOGDAN AUTOPILOT SHUTTLE (loading -> driving_to_track -> departing) ===
      const activeBogdanId = bogdanRuntime.bogdanId;
      if (isBogdanCarryingPlayer() && bogdanRuntime.playerCarId === activeCarId && activeBogdanId) {
        const rt = bogdanRuntime;
        const bGrp = carGroupRefs.current[activeBogdanId];
        ds.vx = 0;
        ds.vz = 0;
        ds.vFwd = 0;
        ds.vLat = 0;
        ds.yawRate = 0;
        ds.colliding = false;
        driftFxRef.current.active = false;
        hideCockpit();
        // On the trailer: engine idles whatever the pedals do
        stepLocalDrivetrain(car, ds, driftSpec, 0, 0, 0, 0, dt);

        if (rt.phase === 'loading') {
          rt.phaseTime += dt;
          const u = Math.min(1, rt.phaseTime / 1.9);
          const ease = u * u * (3 - 2 * u);
          const deckX = rt.trailerDeckX;
          const deckZ = rt.trailerDeckZ;
          const deckY = getGroundY(deckX, deckZ) + TRAILER_DECK_LOCAL_Y;
          const deckYaw = rt.trailerWorldYaw;
          const cx = rt.loadStartX + (deckX - rt.loadStartX) * ease;
          const cz = rt.loadStartZ + (deckZ - rt.loadStartZ) * ease;
          const cy = rt.loadStartY + (deckY - rt.loadStartY) * ease;
          const dYaw = Math.atan2(Math.sin(deckYaw - rt.loadStartRotY), Math.cos(deckYaw - rt.loadStartRotY));
          const cRot = rt.loadStartRotY + dYaw * ease;
          ds.x = cx;
          ds.z = cz;
          ds.rotY = cRot;
          if (carGroup) {
            carGroup.position.set(cx, cy, cz);
            carGroup.rotation.order = 'YXZ';
            carGroup.rotation.set(0, cRot, 0);
          }
          if (u >= 1) {
            rt.phase = 'driving_to_track';
            rt.phaseTime = 0;
            rt.wpIdx = 1;
            updateBogdanSnapshot('driving_to_track', 0);
          }
        } else {
          const arrived = rt.phase === 'driving_to_track' && stepBogdanAlongWaypoints(BOGDAN_TO_TRACK_WAYPOINTS, 18.0, dt);
          const bGroundY = getGroundY(rt.bx, rt.bz);
          if (bGrp) {
            bGrp.position.set(rt.bx, bGroundY, rt.bz);
            bGrp.rotation.order = 'YXZ';
            bGrp.rotation.set(0, rt.bRotY, 0);
          }
          // Lock carried car onto the ARTICULATED trailer deck pose!
          const deckX = rt.trailerDeckX;
          const deckZ = rt.trailerDeckZ;
          const deckY = getGroundY(deckX, deckZ) + TRAILER_DECK_LOCAL_Y;
          const deckYaw = rt.trailerWorldYaw;
          ds.x = deckX;
          ds.z = deckZ;
          ds.rotY = deckYaw;
          if (carGroup) {
            carGroup.position.set(deckX, deckY, deckZ);
            carGroup.rotation.order = 'YXZ';
            carGroup.rotation.set(0, deckYaw, 0);
          }
          if (rt.phase === 'driving_to_track') {
            updateBogdanSnapshot('driving_to_track', Math.min(0.99, rt.wpIdx / (BOGDAN_TO_TRACK_WAYPOINTS.length - 1)));
            if (arrived) skipBogdanDriveToTrack();
          } else {
            if (rt.phaseTime === 0) {
              // Such trips are only for those at the wheel, which for once we are not
              trackPoznanPresence(ds.x, ds.z, true);
              const { xCenter: x, zPaddock } = TOR_KRZYWA_ENTRY_CHUTE;
              requestTripTo(KRZYWA, { x, z: zPaddock - 6, places: () => [{ x, z: zPaddock - 6, rotY: Math.PI }] });
            }
            rt.phaseTime += dt;
          }
        }

        // The others (and our passengers) see the car travel; the physics' own velocity is zeroed above
        sendCarSample(ds, activeCarId, now, (ds.x - prevCarX) / Math.max(dt, 1e-3), (ds.z - prevCarZ) / Math.max(dt, 1e-3));

        // Keep sun shadow map updated every frame while Bogdan & trailer move (zero trailing ghost shadow!)
        requestShadowMapUpdate(1);

        // Smooth scenic chase camera behind Bogdan's BMW F11 + trailer rig during the shuttle ride
        const sinB = Math.sin(rt.bRotY);
        const cosB = Math.cos(rt.bRotY);
        const bY = getGroundY(rt.bx, rt.bz);
        const camX = rt.bx - sinB * 12.5;
        const camZ = rt.bz - cosB * 12.5;
        const camY = bY + 3.8;
        camera.position.lerp(chaseCam.current.pos.set(camX, camY, camZ), 1 - Math.exp(-5 * dt));
        camera.lookAt(rt.bx, bY + 1.2, rt.bz);
        return;
      }

      // Gear and revs for this frame: physics, needles, HUD, sound and network all read them
      stepLocalDrivetrain(car, ds, driftSpec, throttle, brakeRev, handbrake, clutch, dt);
      const clutchKick = clutchKickNow();
      // The Trabant goes nowhere, but its brake pedal works
      const lights = carLightFlags(throttle, brakeRev, ds.vFwd, localEngine.gear, localDrive.manual || isBrokenTrabant);
      publishLocalCarLights(activeCarId, lights);
      stepBrakes(activeCarId, Math.hypot(ds.vx, ds.vz), lights & LIGHT_BRAKE && !ds.airborne ? Math.max(brakeRev, ds.vFwd < 0 || localEngine.gear < 0 ? throttle : 0) : 0, dt);
      publishBrakeHeat(activeCarId, car.kind);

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
        const preVx = ds.vx;
        const preVz = ds.vz;
        let stepX = ds.x;
        let stepZ = ds.z;
        setLineSpeed(Math.hypot(ds.vx, ds.vz));
        stepSlipstream(ds, spec.length, remoteCarStatesRef?.current, dt);
        const hooks: DriveHooks = {
          findContact: (x, z, rotY, wallsOnly) => {
            const wall = findWallContact(x, z, rotY, spec.width, spec.length, gateOpenRef.current);
            if (wallsOnly) return wall;
            return deeper(wall, findCarContact(activeCarId, x, z, rotY, spec.width, spec.length, objectsRef.current, remoteCarStatesRef?.current));
          },
          isOutOfBounds: isCarOutOfBounds,
          // Elastic bounce off Tor Krzywa tire walls, barrels & tire stacks, or the barriers of Tor Poznań
          resolveBarriers: (d) => {
            const mountains = isInMountains(d.x, d.z);
            if (!mountains && areaAt(d.x, d.z) !== POZNAN) {
              const tyres = resolveKartBarriers(d, stepX, stepZ, spec.width, spec.length);
              stepX = d.x;
              stepZ = d.z;
              return resolveTorKrzywaBarrierBounce(d, spec.width, spec.length) || tyres;
            }
            const hit = !isAboveCircuit(d.x, d.z) && (mountains ? resolveMountainBarriers : resolvePoznanBarriers)(d, stepX, stepZ, spec.width, spec.length);
            stepX = d.x;
            stepZ = d.z;
            return hit;
          },
        };
        const driveInput = { throttle, brakeRev, steerLeft, steerRight, steerAnalog, steerDirect, handbrake, clutchKick, drive: localDrive };
        if (isRealDriving(car.kind)) stepRealDriving(ds, driveInput, spec, driftSpec, dt, hooks);
        else {
          forgetRealState(ds);
          stepDriftPhysics(ds, driveInput, spec, driftSpec, dt, hooks);
        }

        stepWithTrailer(ds, car, prevCarX, prevCarZ, prevCarRot, dt);
        noteCatOf(activeCarId);
        noteInspectedCar(car, ds.x, ds.z, ds.rotY, spec, Math.hypot(ds.vx, ds.vz));
        // The app forgot it when we got in: without this the car we get out of would not count as nearby
        lastNearbyId.current = null;
        const stuck = stepStuckCar(
          activeCarId, ds, spec.length, rig.hitch === activeCarId, Boolean(keys.current['KeyX'] || mobileDriveInput.fuel), dt
        );

        stepRope(activeCarId, ds, spec.length, (id): Hook | null => {
          const other = remoteCarStatesRef?.current?.get(id);
          const kind = other && objectsRef.current.find((o) => o.id === id)?.kind;
          return other && kind ? { x: other.interpX, z: other.interpZ, vx: other.vx, vz: other.vz, rotY: other.interpRotY, length: CATALOG[kind].length } : null;
        }, dt);
        steamFromBonnet(ds.x, ds.z, ds.rotY, spec.length, spec.height, ds.vx, ds.vz, dt);

        // We have just hit a player on foot: lose a little speed, bob on the springs
        applyHitBump(ds);

        noteOwnHit(ds.impactOtherId, ds.impactSpeed);
        if (ds.impactOtherId && /^(traffic|police):/.test(ds.impactOtherId) && roundBump(ds.impactOtherId, ds.impactSpeed, ds.impactDirX, ds.impactDirZ, preVx, preVz)) {
          // A round of "Kameleon": it has been judged there
        } else if (ds.impactOtherId?.startsWith('traffic:')) {
          reportPlayerHit(ds.impactOtherId, ds.impactSpeed, ds.impactDirX, ds.impactDirZ);
          hitTraffic(ds.impactOtherId, ds.impactSpeed, ds.impactDirX, ds.impactDirZ, ds.x, ds.z);
        }
        else if (ds.impactOtherId?.startsWith('racer:')) hitRacer(ds.impactOtherId, ds.impactSpeed, ds.impactDirX, ds.impactDirZ, ds.x, ds.z);
        else if (ds.impactOtherId?.startsWith('police:')) reportPlayerHit(ds.impactOtherId, ds.impactSpeed, ds.impactDirX, ds.impactDirZ);
        sparkOwnContact(ds, preVx, preVz, spec.width, spec.length, dt);
        if (driftSpec.scrapeClearance !== undefined && driftSpec.scrapeClearance < 0.05) sparkUnderbody(ds, spec.width, spec.length, dt);
        if (ds.impactOtherId) noteTandemHit(ds.impactOtherId, ds.impactSpeed, remoteCarStatesRef?.current);
        if (ds.impactSpeed > IMPACT_MIN_SPEED) {
          // Only what we drove into ourselves: being run into is not the driver's fault
          if (preVx * ds.impactDirX + preVz * ds.impactDirZ > 2) examFault('crash');
          reportCarImpact(car, ds, preVx, preVz, objectsRef.current, remoteCarStatesRef?.current);
        }

        // Push live 60 FPS wheel slip & pose to 3D DriftEffects (skid marks + tire smoke)
        const speedMag = Math.hypot(ds.vx, ds.vz);
        padDriveRumble(ds.impactSpeed, Math.max(ds.rearWheelSlip, ds.frontWheelSlip), speedMag);
        driftFxRef.current.active = true;
        driftFxRef.current.carX = ds.x;
        driftFxRef.current.carZ = ds.z;
        driftFxRef.current.rotY = ds.rotY;
        driftFxRef.current.vx = ds.vx;
        driftFxRef.current.vz = ds.vz;
        driftFxRef.current.speed = speedMag;
        driftFxRef.current.rearWheelSlip = ds.rearWheelSlip;
        driftFxRef.current.frontWheelSlip = ds.frontWheelSlip;
        driftFxRef.current.wheelSlip = ds.wheelSlip;
        driftFxRef.current.airborne = ds.airborne;
        driftFxRef.current.carWidth = spec.width;
        driftFxRef.current.carLength = spec.length;
        driftFxRef.current.drivetrain = driftSpec.drivetrain;
        // Stuck: the wheels dig in and throw up gravel, the car goes nowhere
        if (stuck && (throttle || brakeRev || isRocking())) {
          driftFxRef.current.speed = 1;
          driftFxRef.current.wheelSlip = STUCK_SLIP;
          driftFxRef.current.rearWheelSlip = driftFxRef.current.frontWheelSlip = 0.8;
        }
      }

      // Engine & tire sounds read this frame's inputs (CarAudio)
      publishLocalDriveAudio(ds, car.kind, localEngine);

      // The city: hills, bridges, and back to the street out of a river
      trackCityLevel(ds.x, ds.z);
      if (!ds.airborne) applySlope(ds, throttle, dt);
      const rescue = isCarStuck() || ds.airborne ? null : stepRoadRescue(activeCarId, ds, getSurfaceAt(ds.x, ds.z), spec.width, spec.length, dt);
      if (rescue) {
        driveState.current = createInitialDriftState(activeCarId, rescue.x, rescue.z, rescue.rotY);
        updateSurfaceContact(driveState.current, spec);
        stopStunts();
        trackCityLevel(rescue.x, rescue.z);
        chaseCam.current.ready = false;
        showCityNotice(rescue.reason === 'water' ? 'Auto wyłowione z wody' : 'Auto wraca na drogę');
        return;
      }

      // Speed bumps: lowered car scrape & slowdown, sound & damage when taken fast
      stepSpeedBumpPhysics(ds, car, spec, driftSpec, dt, performance.now() / 1000);
      if (rimWheel >= 0) {
        const rimSpeed = Math.hypot(ds.vx, ds.vz);
        if (rimSpeed > 1) {
          ds.bumpScrape = Math.max(ds.bumpScrape, Math.min(0.9, 0.3 + rimSpeed / 25));
          const side = wheelSide(rimWheel);
          emitSparks(Math.random() < dt * 45 ? 2 : 0, 2, ds.x, ds.z, ds.rotY, ds.roadY - 0.25, spec.width, spec.length,
            Math.cos(ds.rotY) * side, -Math.sin(ds.rotY) * side, ds.vx, ds.vz);
        }
      }
      if (ds.bumpScrape > 0.1) sparkUnderbody(ds, spec.width, spec.length, dt);

      // Sprung body: heave / pitch / roll spring-dampers over the road sampled under all 4 wheels
      ds.tied = rig.hitch === activeCarId;
      stepCarSuspension(ds, spec, driftSpec, dt);
      stepStunts(ds, car.label, dt);
      landJump(ds, car, performance.now() / 1000, isStuntLanding() ? 0.35 : 1);

      // Apply 60 FPS transform (road pose + height in the air + suspension deviation) directly to the car's Three.js Group
      const carGroundY = wheelsY(ds);
      if (carGroup) {
        // Wheels & contact shadow follow the road (+ airborne jump height); sprung body moves on the springs
        carGroup.position.set(ds.x, carGroundY, ds.z);
        carGroup.rotation.order = 'YXZ';
        carGroup.rotation.set(ds.roadPitch + ds.airPitch, ds.rotY, ds.roadRoll + ds.airRoll);
        const lean = rimLean(activeCarId);
        applySprungPose(carGroup, ds.heave + lean.heave, ds.bodyPitch + lean.pitch, ds.bodyRoll + lean.roll);
        updateDrivenCarWheels(carGroup, ds, { throttle: localEngine.gear > 0 && !localDrive.dead ? throttle : 0, handbrake, clutchKick }, driftSpec.drivetrain, dt);
      }

      // Refresh shadow map & floor reflection smoothly (~30 Hz) ONLY when the car (or its body) is moving
      if (
        Math.abs(ds.x - prevCarX) +
          Math.abs(ds.z - prevCarZ) +
          Math.abs(ds.rotY - prevCarRot) +
          (Math.abs(ds.heaveVel) + Math.abs(ds.pitchVel) + Math.abs(ds.rollVel)) * dt >
          0.002 &&
        now - lastDriveShadowTime.current >= 0.033
      ) {
        lastDriveShadowTime.current = now;
        requestMovingShadow();
        markReflectorDirty();
      }

      const viewMode = photo.outside || policeHolds() ? 'chase' : isBrokenTrabant ? 'cockpit' : drivingCameraViewRef.current;
      const cosR = Math.cos(ds.rotY);
      const sinR = Math.sin(ds.rotY);

      if (viewMode === 'chase') {
        // === 3RD-PERSON DYNAMIC DRIFT CHASE CAMERA ===
        hideCockpit();

        stepChaseCamera(chaseCam.current, {
          towing: rig.hitch === car.id, height: spec.height, x: ds.x, groundY: carGroundY, z: ds.z, rotY: ds.rotY, vx: ds.vx, vz: ds.vz,
          lookYaw: lookOffsetYaw.current + stuntYaw(), pull: stuntPull(), insideHall: isPositionInsideHall(ds.x, ds.z),
        }, dt);
        camera.position.copy(chaseCam.current.eye);
        clampCameraToPaintBay(ds.x, ds.z, camera.position);
        camera.lookAt(chaseCam.current.target);
      } else {
        // === 1ST-PERSON COCKPIT VIEW (with look-into-drift & suspension feel) ===
        chaseCam.current.ready = false;

        // Smoothly look slightly into the drift direction (natural driver head anticipation)
        const targetDriftLook = ds.isDrifting ? Math.max(-0.32, Math.min(0.32, ds.slipAngleRad * 0.36)) : 0;
        smoothDriftLookYaw.current += (targetDriftLook - smoothDriftLookYaw.current) * Math.min(1, dt * 6);

        // Cabin and head share the sprung body's own matrix (suspension, slopes, workshop ride height),
        // so the interior cannot drift through the bodywork
        const cockpit = wheelGroupRef.current;
        const body = carGroup ? (getSprungBody(carGroup) ?? carGroup) : null;
        const eye = getDriverEye(car.kind, driverEye.current);
        setCameraFov(camera, COCKPIT_FOV);
        leanToSeeBack(eye, lookOffsetYaw.current);
        if (cockpit && body && carGroup) {
          cockpit.visible = true;
          cockpitShell.show(carGroup, getCockpitSpec(car.kind));
          body.updateWorldMatrix(true, false);
          cockpit.matrix.copy(body.matrixWorld);
          eye.applyMatrix4(cockpit.matrix);
          // The starter shakes the whole cabin a little harder than the driver's head
          cockpit.matrix.elements[12] += crankShakeX * 0.4 * cosR;
          cockpit.matrix.elements[13] += crankShakeY * 0.4;
          cockpit.matrix.elements[14] -= crankShakeX * 0.4 * sinR;
          cockpit.matrixWorldNeedsUpdate = true;
        } else {
          eye.applyAxisAngle(UP_AXIS, ds.rotY);
          eye.add(_carOrigin.set(ds.x, ds.chassisY, ds.z));
        }

        camera.position.set(eye.x + crankShakeX * cosR, eye.y + crankShakeY, eye.z - crankShakeX * sinR);
        lookOffsetYaw.current = clampHeadYaw(lookOffsetYaw.current);
        const worldYaw = ds.rotY + Math.PI + lookOffsetYaw.current + smoothDriftLookYaw.current;
        euler.current.set(
          pitch.current - ds.chassisPitch * 0.45,
          worldYaw,
          -ds.chassisRoll * 0.55,
          'YXZ'
        );
        camera.quaternion.setFromEuler(euler.current);

        if (cockpit && rimRef.current) {
          // Steering wheel rotates ~1.5 turns from lock to lock
          rimRef.current.rotation.z = -(ds.steer / driftSpec.maxSteerDrift) * (getCockpitSpec(car.kind).steerTurn ?? 4.2);

          // Live analog speedometer & tachometer needles
          const speedKmh = Math.hypot(ds.vx, ds.vz) * 3.6;
          if (speedNeedleRef.current) {
            const speedFrac = Math.min(1, speedKmh / getCockpitSpec(car.kind).art.maxSpeed);
            speedNeedleRef.current.rotation.z = -2.35 + speedFrac * 4.7;
          }
          if (rpmNeedleRef.current) {
            const dialRpm = (getCockpitSpec(car.kind).art.maxRpm ?? 8) * 1000;
            let rpmFrac = Math.min(1.03, localEngine.rpm / dialRpm);
            if (localEngine.onLimiter) {
              // A swapped engine may rev past the end of the dial: bounce there too instead of standing still
              const limiterRpm = engineSoundParams(car).limiterRpm;
              rpmFrac = Math.min(1.03, limiterRpm / dialRpm) * (localEngine.rpm / limiterRpm);
            }
            // Quicker on the limiter, or the needle's own damping would swallow the bouncing
            tachoFracRef.current += (rpmFrac - tachoFracRef.current) * (1 - Math.exp((localEngine.onLimiter ? -70 : -20) * dt));
            rpmNeedleRef.current.rotation.z = -2.35 + tachoFracRef.current * 4.7;
          }

          // Update 1 live mirror per frame (round-robin 20 Hz per mirror at 60 FPS)
          if (!getCockpitSpec(car.kind).noMirrors && getGraphics().mirrors === 'on') updateCockpitMirrors(
            mirrorRig,
            gl,
            scene,
            ds.x,
            ds.chassisY,
            ds.z,
            ds.rotY,
            spec.width,
            spec.length,
            spec.height,
            wheelGroupRef.current,
            carGroup ?? null
          );
        }
      }

      sendCarSample(ds, activeCarId, now, ds.vx, ds.vz);

      // Update Tor Krzywa entry-chute prompt & roundabout lap timer (zero React overhead)
      // Realistic driving is not comparable with the usual one: no clocks, no records
      const real = isRealDriving(car.kind);
      if (real && !isRealRun()) { stopKartTimer(); stopPoznanTimer(); resetTrackTimer(); }
      setRealRun(real);
      if (real) { /* not timed */ }
      else if (stepKartTimer(ds.x, ds.z, performance.now())) stopPoznanTimer();
      else if (isInPoznan(ds.x, ds.z)) { if (!isAboveCircuit(ds.x, ds.z)) stepPoznanTimer(ds.x, ds.z, performance.now()); }
      else stepTrackTimer(prevCarX, prevCarZ, ds.x, ds.z, performance.now());

      // Detect pulling up to Bogdan's trailer near the hall -> show "Jedź na Krzywą [G]" prompt
      let autopilotReason: string | null = null;
      if (
        car.kind !== 'bmw_f11_laweta' &&
        (bogdanRuntime.phase === 'idle' || bogdanRuntime.phase === 'prompt')
      ) {
        const found = objectsRef.current.find((o) => o.kind === 'bmw_f11_laweta');
        const atHall = found && found.x < 10 && isOnSite(found.x, found.z);
        const block = atHall ? autopilotBlock(objectsRef.current, found, car, remoteCarStatesRef?.current) : null;
        // Rolling up the ramps ourselves: Bogdan has nothing more to ask
        const climbing = rig.guest === activeCarId || rig.hitch === activeCarId;
        if (climbing) bogdanRuntime.dismissedNearTrailer = true;
        if (bogdanRuntime.phase === 'prompt' && (block || climbing)) {
          bogdanRuntime.phase = 'idle';
          updateBogdanSnapshot('idle', 0);
        }
        // Say why where he would have asked: next to him or next to the trailer behind him
        if (block && found && rig.hitch !== activeCarId && (
          Math.hypot(ds.x - found.x, ds.z - found.z) < 7.5 ||
          (rig.hitch === found.id && Math.hypot(ds.x - rig.x, ds.z - rig.z) < 7.2)
        )) autopilotReason = block;
        const bogdan = atHall && !block ? found : undefined;
        if (bogdan) {
          // Use the live articulated trailer deck position for proximity detection
          const tx = bogdanRuntime.trailerDeckX;
          const tz = bogdanRuntime.trailerDeckZ;
          const distToTrailer = Math.hypot(ds.x - tx, ds.z - tz);
          if (distToTrailer < 7.2) {
            if (bogdanRuntime.phase === 'idle' && !bogdanRuntime.dismissedNearTrailer) {
              bogdanRuntime.bogdanId = bogdan.id;
              bogdanRuntime.playerCarId = activeCarId;
              bogdanRuntime.bx = bogdan.x;
              bogdanRuntime.bz = bogdan.z;
              bogdanRuntime.bRotY = bogdan.rotationY;
              bogdanRuntime.loadStartX = ds.x;
              bogdanRuntime.loadStartZ = ds.z;
              bogdanRuntime.loadStartY = ds.roadY;
              bogdanRuntime.loadStartRotY = ds.rotY;
              bogdanRuntime.phase = 'prompt';
              updateBogdanSnapshot('prompt', 0);
            } else if (bogdanRuntime.phase === 'prompt') {
              // Keep loading start pose fresh while player adjusts car position
              bogdanRuntime.loadStartX = ds.x;
              bogdanRuntime.loadStartZ = ds.z;
              bogdanRuntime.loadStartY = ds.roadY;
              bogdanRuntime.loadStartRotY = ds.rotY;
            }
          } else if (distToTrailer > 9.5) {
            bogdanRuntime.dismissedNearTrailer = false;
            if (bogdanRuntime.phase === 'prompt') {
              bogdanRuntime.phase = 'idle';
              updateBogdanSnapshot('idle', 0);
            }
          }
        }
      }

      // Trailer: hint, and the one thing key K does here
      const { action } = getTrailerHud();
      if (takeTrailerAction() && action) {
        if (action === 'strap') interactRef.current();
        else if (action === 'unhitch') trailerChangeRef.current({ hitch: null, x: rig.x, z: rig.z, rotY: rig.yaw });
        else {
          trailerChangeRef.current(
            { hitch: activeCarId, angle: wrapAngle(rig.yaw - ds.rotY) }, [{ id: activeCarId, x: ds.x, z: ds.z, rotY: ds.rotY }]
          );
        }
      }
      updateTrailerHud(ds, car, objectsRef.current, gateOpenRef.current, autopilotReason);

      // In the paint shop X belongs to the colour panel
      const fuelKey = getPaintBayCarId() === activeCarId ? null : Boolean(keys.current['KeyX'] || mobileDriveInput.fuel);
      stepRefuel(ds.x, ds.z, Math.hypot(ds.vx, ds.vz), isBrokenTrabant || rimWheel >= 0 || isCarStuck() ? null : fuelKey, dt);
      stepTireOff(activeCarId, ds, fuelKey === true && !isCarStuck(), remoteCarStatesRef?.current, dt);

      // Throttled & deduplicated HUD telemetry update (only triggers React when displayed values change)
      if (now - lastTelemetryTime.current > 0.085) {
        lastTelemetryTime.current = now;
        const speedMag = Math.hypot(ds.vx, ds.vz);
        const kmh = Math.round(speedMag * 3.6);
        const gear = localEngine.gear;
        const { redlineRpm } = engineSoundParams(car);
        // Shift light: time for the next gear
        const revsHigh = gear > 0 && localEngine.rpm > redlineRpm * 0.9;
        const shiftDenied = localEngine.denied > 0;
        const slipDeg = Math.round(ds.slipAngleDeg);
        const hb = Boolean(handbrake);
        const ck = Boolean(clutch);
        const fuel = isBrokenTrabant ? NO_FUEL : readFuelView();
        const tKey = `${Object.values(fuel).join()}|${kmh}|${gear}|${revsHigh}|${shiftDenied}|${ds.colliding}|${slipDeg}|${ds.isDrifting}|${hb}|${ck}|${ds.driftScore}|${ds.bestDriftScore}|${ds.surface}`;
        if (tKey !== lastTelemetryKey.current) {
          lastTelemetryKey.current = tKey;
          publishDrivingTelemetry({
            speedKmh: kmh,
            gear,
            revsHigh,
            shiftDenied,
            steerNorm: ds.steer / driftSpec.maxSteerDrift,
            colliding: ds.colliding,
            slipAngleDeg: slipDeg,
            isDrifting: ds.isDrifting,
            handbrake: hb,
            clutchKick: ck,
            drivetrain: driftSpec.drivetrain,
            driftScore: ds.driftScore,
            bestDriftScore: ds.bestDriftScore,
            surface: ds.surface,
            fuel,
          });
        }
      }
      return;
    }

    // === MODE A1: PASSENGER (the car is moved by RemoteCarsAnimator, or stands parked) ===
    if (rideRef.current) {
      if (lastNearbyId.current) onNearbyCarChange((lastNearbyId.current = null));
      if (lastNearbySofaId.current) onNearbySofaChange((lastNearbySofaId.current = null));
      stepRide(rideRef.current, dt);
      return;
    }

    padLookOnFoot(yaw, pitch, dt);
    // The gamepad's stick, or the one on the screen
    const walkX = pad.moveX || mobileWalkInput.moveX;
    const walkY = pad.moveY || mobileWalkInput.moveY;

    // === MODE A2: SITTING ON THE SOFA WATCHING EBISU DRIFT TV ===
    if (sittingSofaIdRef.current) {
      hideCockpit();
      euler.current.set(pitch.current, yaw.current, 0, 'YXZ');
      camera.quaternion.setFromEuler(euler.current);

      // Pressing movement keys or Space stands up automatically
      if (
        keys.current['KeyW'] ||
        keys.current['KeyS'] ||
        keys.current['KeyA'] ||
        keys.current['KeyD'] ||
        keys.current['ArrowUp'] ||
        keys.current['ArrowDown'] ||
        keys.current['Space'] ||
        Math.hypot(walkX, walkY) > 0.5
      ) {
        standUpSofaRef.current();
        return;
      }

      // Animate simplified Ebisu drift clips on the 65" lounge TV (~24 FPS)
      tvAnimTimeRef.current += dt;
      if (tvAnimTimeRef.current - tvLastRedrawRef.current >= 0.042) {
        tvLastRedrawRef.current = tvAnimTimeRef.current;
        updateTvScreenAnimation(tvAnimTimeRef.current);
      }
      return;
    }

    // === MODE B: ON-FOOT WALKTHROUGH (Eye height 1.70 m) ===
    hideCockpit();

    // Hit by a car: no walking or interacting, the camera watches our body fly
    if (isLocalKnockedDown()) {
      getOffScooter();
      stopHelping();
      stopTheft();
      closeWheel(false);
      endGestureView(camera);
      resetLocalMoves();
    }
    restoreEye(camera);
    if (stepKnockdownCamera(camera, dt, yaw, pitch)) {
      if (lastNearbyId.current) onNearbyCarChange((lastNearbyId.current = null));
      if (lastNearbySofaId.current) onNearbySofaChange((lastNearbySofaId.current = null));
      return;
    }

    // Pushing somebody's car or cutting under it: our place is at the car, the keys play the game
    const push = pushingSpot() ?? cuttingSpot();
    if (push) yaw.current = push.yaw;
    const scooter = getScooter();
    if (scooter) {
      const held = (...codes: string[]) => (codes.some((c) => keys.current[c]) ? 1 : 0);
      yaw.current += driveScooter(
        scooter, (held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown')) || walkY, (held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft')) || walkX, dt
      );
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

    // Keys always mean full pace, a stick may ask for less
    if (move.current.lengthSq() > 0) move.current.normalize();
    else move.current.addScaledVector(forward.current, walkY).addScaledVector(right.current, walkX);

    if (scooter) move.current.copy(forward.current).multiplyScalar(scooter.speed);
    if (isHelping() || isInTheft()) move.current.set(0, 0, 0);
    const moving = move.current.lengthSq() > 0;
    const wantsRun = Boolean(keys.current['ShiftLeft'] || keys.current['ShiftRight'] || pad.run || mobileWalkInput.run);
    const fullSpeed = trySprint(wantsRun && moving && !scooter && localMoves.crouch < 0.5, dt) ? 6.2 : 3.4;
    const speed = scooter ? 1 : fullSpeed + (CROUCH_SPEED - fullSpeed) * localMoves.crouch;
    if (moving) move.current.multiplyScalar(speed * dt).applyAxisAngle(UP_AXIS, sway() * 0.6);
    stepLocalMoves(
      dt, !scooter && Boolean(keys.current['KeyC']), moving, camera.position.x, camera.position.z
    );
    // Also when standing still: a car or a moved piece of furniture may push us
    const at = walkPos.current;
    at[0] = camera.position.x;
    at[1] = camera.position.z;
    // A scooter would go through a thin wall in one long step
    const steps = Math.max(1, Math.ceil(move.current.length() / 0.32));
    for (let n = 0; n < steps; n++) {
      stepWalker(at[0], at[1], move.current.x / steps, move.current.z / steps, dt / steps, gateOpenRef.current, at, isLow());
    }
    if (scooter) scooterMoved(scooter, at[0], at[1], yaw.current, dt);
    if (push) {
      at[0] = push.x;
      at[1] = push.z;
    }
    trackCityLevel(at[0], at[1]);
    camera.position.set(at[0], getGroundY(at[0], at[1]) + localEyeHeight() + (scooter ? DECK : 0), at[1]);

    // Keep screen-center spawn point 4 m ahead of camera in walkthrough mode
    setScreenCenterGround(
      camera.position.x + forward.current.x * 4.0,
      camera.position.z + forward.current.z * 4.0
    );

    applyGestureCamera(camera, dt, yaw.current, gateOpenRef.current);

    // Detect nearest car within 2.35 m (checked every 4th frame = ~15 Hz, zero noticeable lag)
    nearbyCheckFrame.current = (nearbyCheckFrame.current + 1) & 3;
    if (nearbyCheckFrame.current !== 0) return;

    let closestCarId: string | null = null;
    let closestEdgeDist = 2.35;
    let closestSofaId: string | null = null;
    let closestSofaDist = 1.95;
    const px = at[0];
    const pz = at[1];

    for (const obj of objectsRef.current) {
      const spec = CATALOG[obj.kind];
      const isCar = spec.category === 'car';
      const isSofa = obj.kind === 'sofa';
      if (!isCar && !isSofa) continue;
      // Somebody drives it: `objects` still has the place where they got in
      const live = isCar ? remoteCarStatesRef?.current?.get(obj.id) : undefined;
      const dx = px - (live ? live.interpX : obj.x);
      const dz = pz - (live ? live.interpZ : obj.z);
      if (dx * dx + dz * dz > 28) continue;
      const rot = live ? live.interpRotY : obj.rotationY;
      const cos = Math.cos(-rot);
      const sin = Math.sin(-rot);
      const lx = dx * cos + dz * sin;
      const lz = -dx * sin + dz * cos;
      const ex = Math.max(0, Math.abs(lx) - spec.width / 2);
      const ez = Math.max(0, Math.abs(lz) - spec.length / 2);
      const edgeDist = Math.hypot(ex, ez);
      if (isCar && edgeDist < closestEdgeDist) {
        closestEdgeDist = edgeDist;
        closestCarId = obj.id;
      } else if (isSofa && edgeDist < closestSofaDist) {
        closestSofaDist = edgeDist;
        closestSofaId = obj.id;
      }
    }

    // Clearly closer to the sofa: E means the sofa, not the car parked behind us. Otherwise the car
    // wins, so that one can always get back into the car one has just left
    if (closestSofaId && closestSofaDist + 0.4 < closestEdgeDist) closestCarId = null;

    if (closestCarId !== lastNearbyId.current) {
      lastNearbyId.current = closestCarId;
      onNearbyCarChange(closestCarId);
    }
    if (closestSofaId !== lastNearbySofaId.current) {
      lastNearbySofaId.current = closestSofaId;
      onNearbySofaChange(closestSofaId);
    }
  });

  // Must follow the walking and driving step above: they replace the camera for the render
  useArrestCamera();
  useIntroCamera();
  useVisitCamera();
  usePhotoRig(
    () => (cockpitCarId ? carGroupRefs.current[cockpitCarId] ?? null : null),
    () => drivingCameraViewRef.current === 'cockpit' || isDeadTrabant(activeCarRef.current)
  );

  return (
    <CockpitInterior
      kind={cockpitKind}
      cockpitRef={wheelGroupRef}
      shellGroup={cockpitShell.group}
      steeringGroup={cockpitShell.steering}
      wheelRimRef={rimRef}
      speedNeedleRef={speedNeedleRef}
      rpmNeedleRef={rpmNeedleRef}
      mirrorRig={mirrorRig}
    />
  );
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
  /** Our seat when we are a passenger */
  ride: Ride | null;
  drivingCameraView: DrivingCameraView;
  sittingSofaId: string | null;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
  driftFxRef: React.MutableRefObject<DriftFxFrameData>;
  remoteCarStatesRef?: React.MutableRefObject<Map<string, RemoteCarLiveState>>;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  /** Change Bogdan's trailer, together with the cars that move with it (see withTrailer) */
  onTrailerChange: (patch: TrailerPatch, cars?: ReadonlyArray<{ id: string } & Pose2D>) => void;
  /** We stopped driving a car: leave it here, or strap it onto the trailer (see parkCar) */
  onParkCar: (carId: string, pose: Pose2D) => void;
  onNearbyCarChange: (carId: string | null) => void;
  onNearbySofaChange: (sofaId: string | null) => void;
  onStandUpSofa: () => void;
  onInteractKey: () => void;
  onTakeWheel: () => void;
  onToggleGate: () => void;
  onToggleRoof: () => void;
  onToggleDrivingCamera: () => void;
  onPointerLockChange: (locked: boolean) => void;
  onLocalCarStateSample?: (state: Omit<CarStatePacket, 'type' | 'peerId'>) => void;
}> = ({
  cameraMode,
  isDraggingGizmo,
  objects,
  gateOpen,
  drivingCarId,
  ride,
  drivingCameraView,
  sittingSofaId,
  carGroupRefs,
  driftFxRef,
  remoteCarStatesRef,
  onUpdateObject,
  onTrailerChange,
  onParkCar,
  onNearbyCarChange,
  onNearbySofaChange,
  onStandUpSofa,
  onInteractKey,
  onTakeWheel,
  onToggleGate,
  onToggleRoof,
  onToggleDrivingCamera,
  onPointerLockChange,
  onLocalCarStateSample,
}) => {
  const camera = useThree((st) => st.camera);
  const setThree = useThree((st) => st.set);
  const aspect = useThree((st) => st.size.width / Math.max(1, st.size.height));
  const orbitRef = useRef<any>(null);
  const ortho = useOrtho() && cameraMode !== 'walkthrough';
  const hali = useHaliniarstwo();
  /** The planner shows our rented place, or the one looked at from the phone; null = the main hall */
  const shownPlace = !isHaliniarstwoOn() ? undefined
    : propertyById(hali.previewPropertyId) ?? (isHomeHall() && hali.starterChosen ? getHomeProperty() : undefined);
  const awayPlace = shownPlace && !shownPlace.isMainHall ? shownPlace : null;
  const placeBefore = useRef(awayPlace);
  const placeY = useRef(0);
  /** The camera of the canvas and the one without perspective, which only the planner uses */
  const persp = useRef(camera as THREE.PerspectiveCamera);
  const flat = useRef<THREE.OrthographicCamera | null>(null);
  /** What the planner showed last, for the other view and the other camera */
  const planBefore = useRef<{ mode: PlanView; x: number; z: number; zoom: number } | null>(null);
  const lastPlanDir = useRef(new THREE.Vector3().copy(PLAN_FROM).normalize());

  // Before the next frame: the controls would already tilt the old camera to the limits of the new view
  useLayoutEffect(() => {
    if (ortho && !flat.current) {
      flat.current = new THREE.OrthographicCamera();
      // The canvas does not size it
      Object.assign(flat.current, { manual: true });
    }
    const wanted = ortho ? flat.current! : persp.current;
    // Comes back here with the new one
    if (camera !== wanted) return setThree({ camera: wanted as THREE.PerspectiveCamera });
    if (cameraMode === 'walkthrough') {
      planBefore.current = null;
      return;
    }
    if (placeBefore.current !== awayPlace) planBefore.current = null;
    placeBefore.current = awayPlace;
    const ground = awayPlace ? getGroundY(awayPlace.x, awayPlace.z) : 0;
    placeY.current = Number.isFinite(ground) ? ground : 0;
    // The other view of the planner shows the same place from about as near
    const orbit = orbitRef.current;
    const before = planBefore.current;
    const above = cameraMode === '2d';
    const usual = above ? ABOVE : PLAN_FROM.length();
    const [least, most] = above ? [25, 400] : [5, 120];
    const distance = THREE.MathUtils.clamp(usual * (before?.zoom ?? 1), least, most);
    if (!before) lastPlanDir.current.copy(PLAN_FROM).normalize();
    if (above) _planTarget.set(before?.x ?? awayPlace?.x ?? HALL.LENGTH / 2, placeY.current, before?.z ?? awayPlace?.z ?? HALL.WIDTH / 2);
    else _planTarget.set(before?.x ?? awayPlace?.x ?? 11, placeY.current + 0.5, before?.z ?? awayPlace?.z ?? 7.25);
    camera.up.set(0, 1, 0);
    // +X camera offset keeps -X (North / entry gate) pointing UP and +X (South / back wall) pointing DOWN
    const place = (d: number) => above
      ? camera.position.copy(_planTarget).add(_planOffset.set(0.08, d, 0))
      : camera.position.copy(_planTarget).addScaledVector(lastPlanDir.current, d);
    if (wanted === flat.current) {
      // As much as the other camera would show there. It stays put and zooms, so what is behind it is drawn too
      const half = Math.tan(((above ? PLAN_FOV : ORBIT_FOV) * Math.PI) / 360) * distance;
      place(usual);
      Object.assign(wanted, { top: half, bottom: -half, left: -half * aspectNow.current, right: half * aspectNow.current, zoom: 1, near: above ? 5 : -150 });
      if (orbit) Object.assign(orbit, { minZoom: distance / (above ? 560 : 240), maxZoom: distance / (above ? 22 : 2.5) });
    } else {
      place(distance);
      persp.current.fov = above ? PLAN_FOV : ORBIT_FOV;
      persp.current.near = above ? 5 : 0.1;
    }
    wanted.updateProjectionMatrix();
    planBefore.current = { mode: cameraMode, x: _planTarget.x, z: _planTarget.z, zoom: distance / usual };
    if (orbit) {
      orbit.target.copy(_planTarget);
      orbit.update();
    } else camera.lookAt(_planTarget);
  }, [cameraMode, camera, ortho, setThree, awayPlace]);

  const aspectNow = useRef(aspect);
  useLayoutEffect(() => {
    aspectNow.current = aspect;
    const cam = flat.current;
    if (!cam) return;
    cam.left = -cam.top * aspect;
    cam.right = cam.top * aspect;
    cam.updateProjectionMatrix();
  }, [aspect]);

  useFrame(() => {
    const orbit = orbitRef.current;
    const before = planBefore.current;
    if (cameraMode === 'walkthrough' || !orbit || !before || before.mode !== cameraMode) return;
    // Keep screen-center ground target synced for "Add object at center of screen" in 3D & 2D modes
    setScreenCenterGround(orbit.target.x, orbit.target.z);
    // The ground of the city comes later
    const rise = awayPlace ? getGroundY(awayPlace.x, awayPlace.z) - placeY.current : 0;
    if (Number.isFinite(rise) && Math.abs(rise) > 0.15) {
      placeY.current += rise;
      camera.position.y += rise;
      orbit.target.y += rise;
      orbit.update();
    }
    const above = cameraMode === '2d';
    const distance = camera === flat.current
      ? flat.current.top / flat.current.zoom / Math.tan(((above ? PLAN_FOV : ORBIT_FOV) * Math.PI) / 360)
      : camera.position.distanceTo(orbit.target);
    before.x = orbit.target.x;
    before.z = orbit.target.z;
    before.zoom = distance / (above ? ABOVE : PLAN_FROM.length());
    if (!above) lastPlanDir.current.subVectors(camera.position, orbit.target).normalize();
  });

  // The game needs the camera with perspective, it comes in a moment
  if (cameraMode === 'walkthrough' && !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return null;
  if (cameraMode === 'walkthrough') {
    return (
      <>
        <WalkthroughController
          objects={objects}
          gateOpen={gateOpen}
          drivingCarId={drivingCarId}
          ride={ride}
          drivingCameraView={drivingCameraView}
          sittingSofaId={sittingSofaId}
          carGroupRefs={carGroupRefs}
          driftFxRef={driftFxRef}
          remoteCarStatesRef={remoteCarStatesRef}
          onUpdateObject={onUpdateObject}
          onTrailerChange={onTrailerChange}
          onParkCar={onParkCar}
          onNearbyCarChange={onNearbyCarChange}
          onNearbySofaChange={onNearbySofaChange}
          onStandUpSofa={onStandUpSofa}
          onInteractKey={onInteractKey}
          onTakeWheel={onTakeWheel}
          onToggleGate={onToggleGate}
          onToggleRoof={onToggleRoof}
          onToggleDrivingCamera={onToggleDrivingCamera}
          onPointerLockChange={onPointerLockChange}
          onLocalCarStateSample={onLocalCarStateSample}
        />
        <MyScooter />
        <DrunkCamera />
      </>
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
      mouseButtons={is2D ? PLAN_BUTTONS : ORBIT_BUTTONS}
      touches={is2D ? PLAN_TOUCHES : ORBIT_TOUCHES}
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
  onTrailerChange,
  onParkCar,
  cameraMode,
  transformMode,
  showGrid,
  showOpenDoors,
  showLabels,
  showDimensions,
  gateOpen,
  rayTracing,
  liftCars,
  showTurningPath,
  turnDirection,
  turnProgress,
  turnStraightDist,
  openDoorCarIds,
  drivingCarId,
  ride,
  drivingCameraView,
  sittingSofaId,
  kebabsRemaining = 3,
  eatKebabSeq = 0,
  onNearbyCarChange,
  onNearbySofaChange,
  onStandUpSofa,
  onWalkthroughCarClick,
  onInteractKey,
  onTakeWheel,
  onToggleGate,
  onToggleRoof,
  onToggleDrivingCamera,
  onPointerLockChange,
  fpsRef,
  remoteCarStatesRef,
  carOccupants,
  carPassengers,
  onLocalCarStateSample,
  workshopFocus = null,
  playerAvatars,
  raceStore,
}) => {
  const [isDraggingGizmo, setIsDraggingGizmo] = useState(false);
  const me = useMyFigure(playerAvatars?.players ?? NO_PLAYERS, playerAvatars?.localPeerId ?? null);
  const photoActive = usePhotoActive();
  const photoOutside = usePhotoOutside();
  const assemblyObjects = useMechanicObjects(objects);
  const customerCar = useMechanicJob()?.car;
  const damageObjects = React.useMemo(() => customerCar ? [...objects, customerCar] : objects, [objects, customerCar]);
  const carGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const handleBackgroundClick = React.useCallback(() => {
    if (cameraMode !== 'walkthrough') onSelect(null);
  }, [cameraMode, onSelect]);
  const driftFxRef = useRef<DriftFxFrameData>({
    active: false,
    airborne: false,
    carX: 0,
    carZ: 0,
    rotY: 0,
    vx: 0,
    vz: 0,
    speed: 0,
    rearWheelSlip: 0,
    frontWheelSlip: 0,
    wheelSlip: [0, 0, 0, 0],
    carWidth: 1.7,
    carLength: 4.2,
    drivetrain: 'RWD',
  });

  // These effects read depth as seen in perspective
  const flat = useOrtho() && cameraMode !== 'walkthrough';
  return (
    <Canvas
      shadows
      className="scene-canvas"
      dpr={governedDpr.value || dprLimits(rayTracing).start}
      style={{ width: '100%', height: '100%', display: 'block' }}
      camera={{ position: [32.0, 19.5, 25.0], fov: 45, near: 0.1, far: CAMERA_FAR }}
      gl={{
        // On a phone only the picture itself is smoothed (ScenePostFx), not the canvas it is copied to as well
        antialias: ACTIVE_ANTIALIAS === 'on' && !PHONE,
        powerPreference: 'high-performance',
        // Khronos PBR Neutral: keeps banner/paint hues true (ACES shifted reds/oranges and blew out white walls)
        toneMapping: THREE.NeutralToneMapping,
        toneMappingExposure: 1.0,
      }}
      onPointerMissed={handleBackgroundClick}
    >
      <RenderOrigin />
      <PerformanceGovernor fpsRef={fpsRef} rayTracing={rayTracing} />
      <DevRenderProbe />
      <SceneWarmup intoTexture={!flat && (rayTracing || cameraMode !== '2d')} />
      <SmartShadowUpdater
        objects={objects}
        gateOpen={gateOpen}
        cameraMode={cameraMode}
        showOpenDoors={showOpenDoors}
        openDoorCarIds={openDoorCarIds}
        rayTracing={rayTracing}
      />
      {/* Time of day + weather: sky, clouds, fog, ambient probe and sky reflections */}
      <EnvironmentLights rayTracing={rayTracing} cameraMode={cameraMode} />
      <RayTracingEffects enabled={rayTracing && !flat} cameraMode={cameraMode} insideCarId={drivingCarId ?? ride?.carId ?? null} carGroupRefs={carGroupRefs} />
      {/* Plain 3D mode: the same bloom and vignette without the traced passes (2D stays flat) */}
      <ScenePostFx enabled={!rayTracing && !flat && cameraMode !== '2d'} />

      <SunLight rayTracing={rayTracing} cameraMode={cameraMode} />
      {/* Soft contact shadows under furniture, people and props (cars carry their own) */}
      <SoftShadows />

      {/* Consolidated 3 balanced overhead interior lights (40% less per-pixel PBR lighting shader work!) */}
      <pointLight
        position={[4.2, 3.05, 5.4]}
        intensity={rayTracing ? (gateOpen ? 15 : 12) : 15}
        distance={19}
        decay={2}
        color={gateOpen ? PALETTE.hallLampWarm : PALETTE.hallLampCool}
      />
      <pointLight position={[13.2, 3.1, 7.25]} intensity={rayTracing ? 13 : 16} distance={20} decay={2} color={PALETTE.hallLampCool} />
      <pointLight position={[20.8, 3.1, 7.25]} intensity={rayTracing ? 12 : 15} distance={19} decay={2} color={PALETTE.hallLampCool} />

      <WorkshopCamera focus={cameraMode === '3d' ? workshopFocus : null} />
      <CameraRig
        cameraMode={cameraMode}
        isDraggingGizmo={isDraggingGizmo}
        objects={objects}
        gateOpen={gateOpen}
        drivingCarId={drivingCarId}
        ride={ride}
        drivingCameraView={drivingCameraView}
        sittingSofaId={sittingSofaId}
        carGroupRefs={carGroupRefs}
        driftFxRef={driftFxRef}
        remoteCarStatesRef={remoteCarStatesRef}
        onUpdateObject={onUpdateObject}
        onTrailerChange={onTrailerChange}
        onParkCar={onParkCar}
        onNearbyCarChange={onNearbyCarChange}
        onNearbySofaChange={onNearbySofaChange}
        onStandUpSofa={onStandUpSofa}
        onInteractKey={onInteractKey}
        onTakeWheel={onTakeWheel}
        onToggleGate={onToggleGate}
        onToggleRoof={onToggleRoof}
        onToggleDrivingCamera={onToggleDrivingCamera}
        onPointerLockChange={onPointerLockChange}
        onLocalCarStateSample={onLocalCarStateSample}
      />

      {cameraMode === 'walkthrough' && !photoActive && <ChameleonGoals />}
      {cameraMode === 'walkthrough' && !photoActive && raceStore && drivingCarId && (
        <RaceMarker store={raceStore} peerId={playerAvatars?.localPeerId ?? SOLO_ID} carId={drivingCarId} />
      )}
      {raceStore && <StageScenery store={raceStore} />}
      <RemoteCarsAnimator
        remoteCarStatesRef={remoteCarStatesRef}
        carGroupRefs={carGroupRefs}
        drivingCarId={drivingCarId}
        objects={objects}
      />
      <CarDrivers
        objects={objects}
        drivingCarId={drivingCarId}
        firstPerson={cameraMode === 'walkthrough' && drivingCameraView === 'cockpit' && !photoOutside}
        players={playerAvatars?.players ?? NO_PLAYERS}
        localPeerId={playerAvatars?.localPeerId ?? null}
        carGroupRefs={carGroupRefs}
      />

      {playerAvatars && (
        <RemotePlayers
          {...playerAvatars}
          cameraMode={cameraMode}
          seated={Boolean(drivingCarId || ride)}
        />
      )}
      {playerAvatars && (
        <ChatBubbles
          players={playerAvatars.players}
          localPeerId={playerAvatars.localPeerId}
          drivingCarId={drivingCarId}
          objects={objects}
          carGroupRefs={carGroupRefs}
        />
      )}
      <KnockdownDirector
        objects={objects}
        gateOpen={gateOpen}
        onFoot={cameraMode === 'walkthrough' && !drivingCarId && !ride && !sittingSofaId}
        drivingCarId={drivingCarId}
        driftFxRef={driftFxRef}
        remoteCarStatesRef={remoteCarStatesRef}
        players={playerAvatars?.players ?? NO_PLAYERS}
        localPeerId={playerAvatars?.localPeerId ?? null}
      />
      <GestureDirector
        players={playerAvatars?.players ?? NO_PLAYERS}
        localPeerId={playerAvatars?.localPeerId ?? null}
      />
      <ArrestScene
        players={playerAvatars?.players ?? NO_PLAYERS}
        localPeerId={playerAvatars?.localPeerId ?? null}
        carGroupRefs={carGroupRefs}
      />
      <IntroScene />
      <PhotoSelf
        onFoot={cameraMode === 'walkthrough' && !drivingCarId && !ride && !sittingSofaId}
        players={playerAvatars?.players ?? NO_PLAYERS}
        localPeerId={playerAvatars?.localPeerId ?? null}
      />
      <CarDamageLayer objects={damageObjects} drivingCarId={drivingCarId} gateOpen={gateOpen} carGroupRefs={carGroupRefs} />

      {/* Before the players' sounds: the console handle of CarAudio belongs to those */}
      {cameraMode === 'walkthrough' && <Racers driftFxRef={driftFxRef} drivingCarId={drivingCarId} />}
      <RutMarks />
      <TrailMarks />
      <DriftEffects
        fxRef={driftFxRef}
        remoteCarStatesRef={remoteCarStatesRef}
        objects={objects}
      />

      <TowRope objects={objects} carGroupRefs={carGroupRefs} />
      <OilStains objects={objects} drivingCarId={drivingCarId} fxRef={driftFxRef} remoteCarStatesRef={remoteCarStatesRef} />
      <CarAudio drivingCarId={drivingCarId} objects={objects} remoteCarStatesRef={remoteCarStatesRef} />
      <ExhaustFlames objects={objects} carGroupRefs={carGroupRefs} remoteCarStatesRef={remoteCarStatesRef} />
      <CarParticles
        cameraMode={cameraMode}
        objects={objects}
        drivingCarId={drivingCarId}
        fxRef={driftFxRef}
        carGroupRefs={carGroupRefs}
        remoteCarStatesRef={remoteCarStatesRef}
      />

      <PanJanek gateOpen={gateOpen} carGroupRefs={carGroupRefs} driftFxRef={driftFxRef} />

      <PaintBayTracker
        drivingCarId={drivingCarId}
        carGroupRefs={carGroupRefs}
        remoteCarStatesRef={remoteCarStatesRef}
      />

      {/* First-person local player avatar body (on foot + seated on sofa with kebab eating) */}
      {(() => {
        const sittingSofaObj = sittingSofaId ? objects.find((o) => o.id === sittingSofaId) ?? null : null;
        return (
          <>
            <FirstPersonAvatar
              visible={cameraMode === 'walkthrough' && !drivingCarId && !ride}
              sittingSofa={sittingSofaObj}
              eatKebabSeq={eatKebabSeq}
              {...me}
            />
            <SofaKebabPlatter sofa={sittingSofaObj} kebabsRemaining={kebabsRemaining} />
          </>
        );
      })()}

      <TorKrzywa
        cameraMode={cameraMode}
        carGroupRefs={carGroupRefs}
        inMultiplayer={Boolean(playerAvatars && playerAvatars.players.length > 1)}
      />

      <GokartTrack />
      <KartTracks />
      <PoznanWorld cameraMode={cameraMode} />
      <CityTiles cameraMode={cameraMode} />
      {isHaliniarstwoOn() && <WorldProperties
        cameraMode={cameraMode}
        gateOpen={gateOpen}
        showGrid={showGrid}
        onBackgroundClick={handleBackgroundClick}
      />}
      <Mountains cameraMode={cameraMode} />
      <Landmarks />
      <AirportLive remoteCarStatesRef={remoteCarStatesRef} />
      <Foliage active={cameraMode === 'walkthrough'} inCar={Boolean(drivingCarId || ride)} />
      <StreetLamps objects={objects} drivingCarId={drivingCarId} driftFxRef={driftFxRef} remoteCarStatesRef={remoteCarStatesRef} />
      <StreetFurniture objects={objects} drivingCarId={drivingCarId} driftFxRef={driftFxRef} remoteCarStatesRef={remoteCarStatesRef} />
      <BinRats />
      <Riders active={cameraMode === 'walkthrough'} drivingCarId={drivingCarId} />
      {cameraMode === 'walkthrough' && <StopPosts />}
      <FuelStations />
      <Casinos />
      <HorseRaces />
      <Speedway />
      <Bars />
      <Scrapyards />
      <Hospitals />
      <CourierPeople />
      <Pedestrians active={cameraMode === 'walkthrough'} drivingCarId={drivingCarId} />
      <PoliceStations />
      <DealerLot objects={objects} />
      <ExamSign />
      <ExamYard />
      <ParkedCars objects={objects} />
      <Transit />
      <TrafficSignals />
      <PolicePosts />
      <SpeedZones objects={objects} drivingCarId={drivingCarId} driftFxRef={driftFxRef} />
      <StuntRamps drivingCarId={drivingCarId} />
      <GhostRunner objects={objects} drivingCarId={drivingCarId} driftFxRef={driftFxRef} walkthrough={cameraMode === 'walkthrough'} />
      <TandemRunner objects={objects} drivingCarId={drivingCarId} driftFxRef={driftFxRef} remoteCarStatesRef={remoteCarStatesRef} />
      <TramRace driftFxRef={driftFxRef} />
      <EventCargo />
      <AlarmLights />
      <TrafficCars objects={objects} drivingCarId={drivingCarId} driftFxRef={driftFxRef} remoteCarStatesRef={remoteCarStatesRef} />
      <IncidentScenes />

      <NightLights
        objects={objects}
        drivingCarId={drivingCarId}
        carOccupants={carOccupants}
        carGroupRefs={carGroupRefs}
        remoteCarStatesRef={remoteCarStatesRef}
        gateOpen={gateOpen}
      />
      <BrakeGlow carGroupRefs={carGroupRefs} remoteCarStatesRef={remoteCarStatesRef} />
      <WeatherEffects cameraMode={cameraMode} />

      <Hall
        showGrid={showGrid}
        showLabels={showLabels}
        gateOpen={gateOpen}
        rayTracing={rayTracing}
        cameraMode={cameraMode}
        onBackgroundClick={handleBackgroundClick}
        onToggleGate={onToggleGate}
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
        showDimensions={showDimensions}
        liftCars={liftCars}
        cameraMode={cameraMode}
        inWorkshop={workshopFocus !== null}
        showTurningPath={showTurningPath}
        turnDirection={turnDirection}
        turnProgress={turnProgress}
        turnStraightDist={turnStraightDist}
        openDoorCarIds={openDoorCarIds}
        drivingCarId={drivingCarId}
        ridingCarId={ride?.carId ?? null}
        carOccupants={carOccupants}
        carPassengers={carPassengers}
        onWalkthroughCarClick={onWalkthroughCarClick}
        carGroupRefs={carGroupRefs}
      />
      {cameraMode !== 'walkthrough' && <CarryTool cameraMode={cameraMode} />}
      {cameraMode !== 'walkthrough' && <MeasureTool objects={objects} selectedId={selectedId} onDeselect={handleBackgroundClick} />}
      {cameraMode !== 'walkthrough' && <ConflictMarks objects={objects} liftCars={liftCars} above={cameraMode === '2d'} />}
      {cameraMode !== 'walkthrough' && <ZoneMarks objects={objects} liftCars={liftCars} selectedId={selectedId} showOpenDoors={showOpenDoors} above={cameraMode === '2d'} />}
      {cameraMode !== 'walkthrough' && (
        <RunEditor objects={objects} selectedId={selectedId} above={cameraMode === '2d'} onUpdate={onUpdateObject} onDraggingChange={setIsDraggingGizmo} />
      )}
      <TrailerRig
        objects={objects}
        drivingCarId={drivingCarId}
        cameraMode={cameraMode}
        carGroupRefs={carGroupRefs}
        remoteCarStatesRef={remoteCarStatesRef}
      />
      <MovingWorld key={`moving-${cameraMode}`} objects={objects} drivingCarId={drivingCarId} riding={Boolean(ride)} walking={cameraMode === 'walkthrough'} carGroupRefs={carGroupRefs} players={playerAvatars?.players ?? NO_PLAYERS} />
      <BarnWorld objects={objects} carGroupRefs={carGroupRefs} onTrailer={onTrailerChange} />
      <MechanicWorld objects={objects} gateOpen={gateOpen} carGroupRefs={carGroupRefs} />
      <AssemblyWorld objects={assemblyObjects} carGroupRefs={carGroupRefs} />
      <InteriorCulling cameraMode={cameraMode} inCar={Boolean(drivingCarId || ride)} carGroupRefs={carGroupRefs} />
      <PlayerPresenceProbe mode={cameraMode !== 'walkthrough' ? 'plan' : drivingCarId || ride ? 'drive' : 'walk'} />
      <InteractProjector gateOpen={gateOpen} />
    </Canvas>
  );
});
