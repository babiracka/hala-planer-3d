import { isDeadTrabant } from '../../barn/trabant';
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Box,
  Camera,
  Car,
  DoorClosed,
  DoorOpen,
  Flame,
  Gauge,
  LogOut,
  MousePointerClick,
  Scissors,
  Tv,
  Utensils,
  Wrench,
} from 'lucide-react';
import { getTheftView, startCut, subscribeTheft } from '../../qte/catTheft';
import { FuelGauge, FuelPromptCard } from '../../fuel/FuelHud';
import { TireOffCard } from './TireOffCard';
import { hasPopups } from '../../utils/carLights';
import { SceneObject } from '../../types';
import { DrivingCameraView } from '../../utils/driftPhysics';
import {
  DrivingTelemetryData,
  getLatestDrivingTelemetry,
  subscribeDrivingTelemetry,
} from '../../utils/renderControl';
import { SURFACE_PARAMS } from '../../utils/surfaces';
import { CarAudioControls } from './CarAudioControls';
import { GearBadge, GearboxToggle } from './GearboxControls';
import { useManualGearbox } from '../../utils/gearboxSettings';
import { INTERACT, useInteract, useInteractTaken } from '../../utils/interact';
import { usePadHints } from '../../utils/gamepad';
import { CruiseTag } from './CruiseControls';
import { useLiftAim } from '../../utils/liftMotion';
import { LiftHint } from './LiftHint';
import { CarRepairButton } from './CarRepairButton';

interface WalkthroughHUDProps {
  locked: boolean;
  gateOpen: boolean;
  onToggleGate: () => void;
  drivingCameraView: DrivingCameraView;
  onToggleDrivingCamera: () => void;
  nearbyCar: SceneObject | null;
  isNearbyDoorOpen: boolean;
  /** Somebody else drives the car nearby: passenger seats left in it. null = its driver's seat is free */
  nearbyFreeSeats: number | null;
  drivingCar: SceneObject | null;
  /** The car we are a passenger in */
  ridingCar: SceneObject | null;
  /** Nobody is at the wheel of that car */
  wheelFree: boolean;
  onRideCar: (carId: string) => void;
  onLeaveRide: () => void;
  onTakeWheel: () => void;
  nearbySofa: SceneObject | null;
  sittingSofa: SceneObject | null;
  kebabsRemaining?: number;
  onEatKebab?: () => void;
  onSitSofa: (sofaId: string) => void;
  onStandUpSofa: () => void;
  onOpenDoor: (carId: string) => void;
  onCloseDoor: (carId: string) => void;
  onEnterCar: (carId: string) => void;
  onExitCar: () => void;
  onExitWalkthrough: () => void;
}

const PadDrivingHint: React.FC<{ manual: boolean; popups: boolean }> = ({ manual, popups }) => (
  <span>
    <kbd>RT</kbd> gaz • <kbd>LT</kbd> hamulec • <kbd>L</kbd> skręt • <kbd>A</kbd> ręczny (drift) • <kbd>B</kbd> kopnięcie
    sprzęgła •{' '}
    {manual && (
      <>
        <kbd>RB</kbd>
        <kbd>LB</kbd> bieg w górę / w dół •{' '}
      </>
    )}
    <kbd>R</kbd> rozglądanie • <kbd>X</kbd> kamera (trzymaj – oddal) • trzymaj <kbd>Menu</kbd> – tempomat • <kbd>✚↑</kbd> brama • <kbd>✚↓</kbd> paliwo
    {popups && <> • <kbd>✚→</kbd> lampy</>}
  </span>
);

const PadWalkingHint: React.FC = () => (
  <span>
    <kbd>L</kbd> chodzenie (wciśnij – bieg) • <kbd>R</kbd> rozglądanie • <kbd>A</kbd> skok • <kbd>B</kbd> kucanie • trzymaj{' '}
    <kbd>LB</kbd> – gesty • <kbd>Y</kbd> drzwi, wsiadanie, podnośnik • <kbd>✚↑</kbd> brama
  </span>
);

export const WalkthroughHUD: React.FC<WalkthroughHUDProps> = React.memo(({
  locked,
  gateOpen,
  onToggleGate,
  drivingCameraView,
  onToggleDrivingCamera,
  nearbyCar,
  isNearbyDoorOpen,
  nearbyFreeSeats,
  drivingCar,
  ridingCar,
  wheelFree,
  onRideCar,
  onLeaveRide,
  onTakeWheel,
  nearbySofa,
  sittingSofa,
  kebabsRemaining = 3,
  onEatKebab,
  onSitSofa,
  onStandUpSofa,
  onOpenDoor,
  onCloseDoor,
  onEnterCar,
  onExitCar,
  onExitWalkthrough,
}) => {
  // Subscribe locally to 60 FPS driving telemetry so App, Scene, TopBar & Sidebar NEVER re-render while driving!
  const [drivingTelemetry, setDrivingTelemetry] = useState<DrivingTelemetryData>(
    getLatestDrivingTelemetry
  );

  useEffect(() => {
    if (!drivingCar) return;
    setDrivingTelemetry(getLatestDrivingTelemetry());
    return subscribeDrivingTelemetry(setDrivingTelemetry);
  }, [drivingCar]);

  // Press [K] while sitting on the sofa to grab & eat a kebab (works even with pointer lock)
  useEffect(() => {
    if (!sittingSofa || !onEatKebab) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyK' && !e.repeat) {
        onEatKebab();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sittingSofa, onEatKebab]);

  const liftAim = useLiftAim();
  const manualGearbox = useManualGearbox();
  const padHints = usePadHints();
  const theft = useSyncExternalStore(subscribeTheft, getTheftView);
  const taken = useInteractTaken();
  // Getting out and standing up, and what E falls back to on foot
  const outKey = padHints ? 'Y' : 'F';
  const useKey = padHints ? 'Y' : taken ? 'F' : 'E';
  useInteract('wheel', INTERACT.seat, ridingCar && wheelFree ? onTakeWheel : null);
  useInteract('kebab', INTERACT.seat, sittingSofa && onEatKebab ? onEatKebab : null);

  const isBrokenTrabant = isDeadTrabant(drivingCar);

  return (
    <>
      {(locked || liftAim || padHints) && !drivingCar && !ridingCar && <div className="walkthrough-crosshair" />}

      {isBrokenTrabant && (
        <div className="trabant-broken-banner" role="alert">
          <Wrench size={24} className="trabant-broken-icon" />
          <span>Julek zrób trabanta</span>
        </div>
      )}

      {/* === LIVE DRIFT COMBO OVERLAY === */}
      {drivingCar && !isBrokenTrabant && (drivingTelemetry.isDrifting || drivingTelemetry.driftScore > 0) && (
        <div className={`drift-live-banner ${drivingTelemetry.isDrifting ? 'active' : 'fading'}`}>
          <div className="drift-live-angle">
            <Flame size={20} className="drift-flame-icon" />
            <span>DRIFT</span>
            <strong>{drivingTelemetry.slipAngleDeg}°</strong>
          </div>
          {drivingTelemetry.driftScore > 0 && (
            <div className="drift-live-score">
              +{drivingTelemetry.driftScore.toLocaleString('pl-PL')} pkt
            </div>
          )}
        </div>
      )}

      {drivingCar && (
        <TireOffCard keyLabel={padHints ? '✚↓' : 'X'}>
          <FuelPromptCard fuel={drivingTelemetry.fuel} keyLabel={padHints ? '✚↓' : 'X'} />
        </TireOffCard>
      )}

      <div className="walkthrough-hud">
        {/* === DRIVING MODE HUD === */}
        {drivingCar ? (
          isBrokenTrabant ? (
            <div className="driving-hud trabant-hud">
              <button
                className="btn-exit-car"
                onClick={onExitCar}
                title="Wysiądź z auta (skrót: F)"
              >
                <LogOut size={14} />
                <span>Wysiądź z auta [{outKey}]</span>
              </button>
              <CarAudioControls />
              <button className="btn-secondary small" onClick={onExitWalkthrough}>
                <Box size={13} />
                <span>Wróć do 3D</span>
              </button>
            </div>
          ) : (
            <div className={`driving-hud ${drivingTelemetry.isDrifting ? 'drifting' : ''}`}>
              <div className="driving-top-row">
                <div className="driving-car-title">
                  <Car size={16} />
                  <span>W aucie: <strong>{drivingCar.label}</strong></span>
                  <span className={`drivetrain-tag dt-${drivingTelemetry.drivetrain.toLowerCase()}`}>
                    {drivingTelemetry.drivetrain}
                  </span>
                </div>

                <div className="drive-telemetry">
                  <GearBadge car={drivingCar} telemetry={drivingTelemetry} />
                  <span className="drive-speed-pill">
                    <Gauge size={14} />
                    <strong>{drivingTelemetry.speedKmh}</strong> km/h
                  </span>
                  <CruiseTag />
                  <FuelGauge fuel={drivingTelemetry.fuel} />
                  <span
                    className={`drive-surface-pill surface-${SURFACE_PARAMS[drivingTelemetry.surface].fx}`}
                    title="Nawierzchnia pod kołami"
                  >
                    {SURFACE_PARAMS[drivingTelemetry.surface].label}
                  </span>
                  {drivingTelemetry.isDrifting && (
                    <span className="drive-drift-pill">
                      <Flame size={13} />
                      <span>{drivingTelemetry.slipAngleDeg}°</span>
                    </span>
                  )}
                  {drivingTelemetry.handbrake && (
                    <span className="drive-hb-tag">RĘCZNY</span>
                  )}
                  {drivingTelemetry.clutchKick && (
                    <span className="drive-clutch-tag">KOPNIĘCIE</span>
                  )}
                  {drivingTelemetry.bestDriftScore > 0 && (
                    <span className="drive-best-pill" title="Najlepszy drift w tej sesji">
                      Rekord: <strong>{drivingTelemetry.bestDriftScore.toLocaleString('pl-PL')}</strong>
                    </span>
                  )}
                  {drivingTelemetry.colliding && (
                    <span className="drive-collision-tag">
                      <AlertTriangle size={13} />
                      <span>Przeszkoda!</span>
                    </span>
                  )}
                </div>

                <CarRepairButton carId={drivingCar.id} compact />

                <button
                  className="btn-exit-car"
                  onClick={onExitCar}
                  title="Wysiądź z auta (skrót: F)"
                >
                  <LogOut size={14} />
                  <span>Wysiądź [{outKey}]</span>
                </button>
              </div>

              <div className="driving-controls-hint">
                {padHints ? <PadDrivingHint manual={manualGearbox} popups={hasPopups(drivingCar.kind)} /> : <span>
                  <span className="key-group">
                    <kbd>W</kbd>
                    <kbd>S</kbd>
                  </span>{' '}
                  gaz / hamulec •{' '}
                  <span className="key-group">
                    <kbd>A</kbd>
                    <kbd>D</kbd>
                  </span>{' '}
                  skręt / kontra • <kbd>Spacja</kbd> ręczny (drift) • <kbd>Shift</kbd> kopnięcie sprzęgła •{' '}
                  {manualGearbox && (
                    <>
                      <span className="key-group">
                        <kbd>Q</kbd>
                        <kbd>Z</kbd>
                      </span>{' '}
                      bieg w górę / w dół (R, N, 1…) •{' '}
                    </>
                  )}
                  <kbd>C</kbd> kamera (kółko myszy – oddal) • <kbd>G</kbd> tempomat • <kbd>E</kbd> użyj • <kbd>B</kbd> brama • <kbd>M</kbd> mapa • <kbd>X</kbd> paliwo
                  {hasPopups(drivingCar.kind) && <> • <kbd>1</kbd> lampy</>} • <kbd>R</kbd> mrugnij
                </span>}
                <div className="car-interact-actions">
                  <GearboxToggle />
                  <CarAudioControls />
                  <button
                    className={`btn-secondary small ${drivingCameraView === 'chase' ? 'active' : ''}`}
                    onClick={onToggleDrivingCamera}
                    title="Przełącz kamerę: Kokpit / Zza auta (skrót: C)"
                  >
                    <Camera size={13} />
                    <span>{drivingCameraView === 'chase' ? 'Zza auta' : 'Kokpit'} [{padHints ? 'X' : 'C'}]</span>
                  </button>
                  <button
                    className={`btn-secondary small ${gateOpen ? 'active' : ''}`}
                    onClick={onToggleGate}
                    title="Otwórz / zamknij bramę wjazdową (skrót: B)"
                  >
                    {gateOpen ? <DoorOpen size={13} /> : <DoorClosed size={13} />}
                    <span>{gateOpen ? 'Brama otwarta' : 'Otwórz bramę'}</span>
                  </button>
                  <button className="btn-secondary small" onClick={onExitWalkthrough}>
                    <Box size={13} />
                    <span>Wróć do 3D</span>
                  </button>
                </div>
              </div>
            </div>
          )
        ) : ridingCar ? (
          <div className="driving-hud trabant-hud">
            <div className="car-interact-label">
              <Car size={16} />
              <span>
                Pasażer: <strong>{ridingCar.label}</strong>
              </span>
            </div>
            {wheelFree && (
              <button className="btn-emerald small" onClick={onTakeWheel} title="Przesiądź się za kierownicę (skrót: E)">
                <Car size={14} />
                <span>Za kierownicę [{padHints ? 'A' : 'E'}]</span>
              </button>
            )}
            <button
              className={`btn-secondary small ${drivingCameraView === 'chase' ? 'active' : ''}`}
              onClick={onToggleDrivingCamera}
              title="Przełącz widok: z fotela / zza auta (skrót: C)"
            >
              <Camera size={13} />
              <span>{drivingCameraView === 'chase' ? 'Zza auta' : 'Z fotela'} [{padHints ? 'X' : 'C'}]</span>
            </button>
            <CarAudioControls />
            <button className="btn-exit-car" onClick={onLeaveRide} title="Wysiądź z auta (skrót: F)">
              <LogOut size={14} />
              <span>Wysiądź [{outKey}]</span>
            </button>
          </div>
        ) : sittingSofa ? (
          <div className="driving-hud trabant-hud">
            <div className="car-interact-label">
              <Tv size={16} />
              <span>
                <strong>Na kanapie</strong> — Ebisu Drift TV
              </span>
            </div>
            {onEatKebab && (
              <button
                className="btn-emerald small"
                onClick={onEatKebab}
                title="Weź kebaba ze stołu i zjedz (skrót: E)"
              >
                <Utensils size={14} />
                <span>
                  {kebabsRemaining > 0
                    ? `Zjedz kebaba (${kebabsRemaining}) [${padHints ? 'X' : 'E'}]`
                    : `Domów kebaby [${padHints ? 'X' : 'E'}]`}
                </span>
              </button>
            )}
            <button
              className="btn-exit-car"
              onClick={onStandUpSofa}
              title="Wstań z kanapy (skrót: F lub WASD)"
            >
              <LogOut size={14} />
              <span>Wstań z kanapy [{outKey}]</span>
            </button>
            <button className="btn-secondary small" onClick={onExitWalkthrough}>
              <Box size={13} />
              <span>Wróć do 3D</span>
            </button>
          </div>
        ) : (
          <>
            {/* === LIFT BUTTON UNDER THE CROSSHAIR (goes before a car or sofa nearby, like the E key) === */}
            {liftAim && <LiftHint liftId={liftAim.liftId} button={liftAim.button} />}

            {/* === NEARBY CAR INTERACTION PROMPT === */}
            {!liftAim && nearbyCar && !theft.game && (
              <div className="car-interact-banner">
                <div className="car-interact-label">
                  <Car size={16} />
                  <span>
                    <strong>{nearbyCar.label}</strong>
                    {nearbyFreeSeats === null && isNearbyDoorOpen ? ' — drzwi otwarte' : ''}
                  </span>
                </div>

                {nearbyFreeSeats !== null ? (
                  nearbyFreeSeats > 0 ? (
                    <button className="btn-emerald small" onClick={() => onRideCar(nearbyCar.id)}>
                      <Car size={14} />
                      <span>Wsiądź jako pasażer [{useKey}]</span>
                    </button>
                  ) : (
                    <span>Brak wolnych miejsc</span>
                  )
                ) : !isNearbyDoorOpen ? (
                  <button
                    className="btn-primary small"
                    onClick={() => onOpenDoor(nearbyCar.id)}
                  >
                    <DoorOpen size={14} />
                    <span>Otwórz drzwi [{useKey}]</span>
                  </button>
                ) : (
                  <div className="car-interact-actions">
                    <button
                      className="btn-emerald small"
                      onClick={() => onEnterCar(nearbyCar.id)}
                    >
                      <Car size={14} />
                      <span>Wsiądź do auta [{useKey}]</span>
                    </button>
                    <button
                      className="btn-secondary small"
                      onClick={() => onCloseDoor(nearbyCar.id)}
                    >
                      <DoorClosed size={14} />
                      <span>Zamknij drzwi</span>
                    </button>
                  </div>
                )}
                {theft.canCut && (
                  <button className="btn-secondary small" onClick={(e) => { e.currentTarget.blur(); startCut(); }}>
                    <Scissors size={14} />
                    <span>Wytnij katalizator [X]</span>
                  </button>
                )}
              </div>
            )}

            {/* === NEARBY SOFA INTERACTION PROMPT === */}
            {!liftAim && !nearbyCar && nearbySofa && (
              <div className="car-interact-banner">
                <div className="car-interact-label">
                  <Tv size={16} />
                  <span>
                    <strong>{nearbySofa.label}</strong> — Ebisu Drift TV
                  </span>
                </div>
                <button
                  className="btn-primary small"
                  onClick={() => onSitSofa(nearbySofa.id)}
                >
                  <Tv size={14} />
                  <span>Usiądź na kanapie [{useKey}]</span>
                </button>
              </div>
            )}

            {/* === ON-FOOT WALKTHROUGH INSTRUCTIONS === */}
            {padHints ? (
              <div className="walkthrough-mini">
                <PadWalkingHint />
              </div>
            ) : !locked ? (
              <div className="walkthrough-prompt">
                <MousePointerClick size={16} />
                <span>
                  <strong>Kliknij lub przeciągnij myszką</strong>, aby się rozglądać •{' '}
                  <span className="key-group">
                    <kbd>W</kbd>
                    <kbd>A</kbd>
                    <kbd>S</kbd>
                    <kbd>D</kbd>
                  </span>{' '}
                  ruch (1,7 m) • <kbd>E</kbd> – użyj • <kbd>F</kbd> lub klik na auto – drzwi / wsiadanie • <kbd>Shift</kbd> sprint • <kbd>M</kbd> mapa
                  <span className="hint-moves">
                    {' '}• <kbd>Spacja</kbd> skok • <kbd>C</kbd> kucanie • przytrzymaj <kbd>G</kbd> – gesty
                  </span>
                </span>
                <CarAudioControls />
                <button className="btn-secondary small" onClick={onExitWalkthrough}>
                  <Box size={13} />
                  <span>Wróć do 3D</span>
                </button>
              </div>
            ) : (
              <div className="walkthrough-mini">
                <span>
                  <kbd>WASD</kbd> chodzenie • <kbd>Shift</kbd> sprint • <kbd>Spacja</kbd> skok • <kbd>C</kbd> kucanie • trzymaj <kbd>G</kbd> – gesty • <kbd>E</kbd> – użyj • <kbd>F</kbd> / klik – drzwi i wsiadanie • <kbd>M</kbd> mapa • <kbd>ESC</kbd> kursor
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
});
