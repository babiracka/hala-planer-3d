import { isDeadTrabant } from '../../barn/trabant';
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Armchair, Camera, CircleHelp, DoorClosed, DoorOpen, LogIn, Scissors, Volume2, VolumeX, Wrench } from 'lucide-react';
import { getTheftView, startCut, subscribeTheft } from '../../qte/catTheft';
import { FuelGauge, FuelPromptCard } from '../../fuel/FuelHud';
import { TireOffCard } from './TireOffCard';
import { SceneObject } from '../../types';
import { DrivingCameraView } from '../../utils/driftPhysics';
import {
  DrivingTelemetryData,
  getLatestDrivingTelemetry,
  subscribeDrivingTelemetry,
} from '../../utils/renderControl';
import { SURFACE_PARAMS } from '../../utils/surfaces';
import { resumeAudio } from '../../utils/audioContext';
import { setCarAudioSettings } from '../../utils/carAudioSettings';
import { useIsMobile } from '../../utils/mobileControls';
import { isTyping, isUiModalOpen } from '../../utils/uiModal';
import { useCarAudio, useCarAudioKey } from './carAudio';
import { ControlsHelp } from './ControlsHelp';
import { GearBadge, GearboxToggle, RealDrivingToggle } from './GearboxControls';
import { INTERACT, useInteract } from '../../utils/interact';
import { usePadHints } from '../../utils/gamepad';
import { BrakeTag } from './BrakeTag';
import { CruiseTag } from './CruiseControls';
import { useScooting } from '../../kukirin/scooting';
import { useLiftAim } from '../../utils/liftMotion';
import { LiftHint } from './LiftHint';
import { CarRepairButton } from './CarRepairButton';
import { WorldAct } from '../../interact/WorldAct';
import { carSide } from '../../interact/places';
import { useWorldIcons } from '../../interact/store';

interface WalkthroughHUDProps {
  /** The way into the workshop, when a car stands on the lift nearby */
  workshopButton?: React.ReactNode;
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
}

/** After a click the keyboard belongs to the driving again, not to the button */
const once = (action: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
  e.currentTarget.blur();
  action();
};

export const WalkthroughHUD: React.FC<WalkthroughHUDProps> = React.memo(({
  locked,
  workshopButton,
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
      if (e.code !== 'KeyK' || e.repeat || isUiModalOpen() || isTyping(e.target)) return;
      onEatKebab();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sittingSofa, onEatKebab]);

  const icons = useWorldIcons();
  const liftAim = useLiftAim();
  const scooting = useScooting();
  const padHints = usePadHints();
  const theft = useSyncExternalStore(subscribeTheft, getTheftView);
  // Car doors, getting in and out, standing up
  const doorKey = padHints ? 'Y' : 'F';
  useInteract('wheel', INTERACT.seat, ridingCar && wheelFree ? onTakeWheel : null);
  useInteract('kebab', INTERACT.seat, sittingSofa && onEatKebab ? onEatKebab : null);
  const sofaId = !scooting && !liftAim && !nearbyCar && !drivingCar && !ridingCar && !sittingSofa ? nearbySofa?.id : undefined;
  const eSits = useInteract('sofa', INTERACT.sofa, sofaId ? () => onSitSofa(sofaId) : null);

  const isMobile = useIsMobile();
  const audio = useCarAudio();
  useCarAudioKey();
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.code !== 'Slash' && e.code !== 'F1') || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      e.preventDefault();
      setHelpOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const isBrokenTrabant = isDeadTrabant(drivingCar);
  const camKey = padHints ? 'X' : 'C';
  const chase = drivingCameraView === 'chase';

  const cameraButton = (inside: string) => (
    <button type="button" onClick={once(onToggleDrivingCamera)} title={`Kamera: ${chase ? 'zza auta' : inside}`} aria-label="Kamera">
      <Camera size={18} />
      <kbd>{camKey}</kbd>
    </button>
  );
  const soundButton = (
    <button
      type="button"
      onClick={once(() => { resumeAudio(); setCarAudioSettings({ enabled: !audio.enabled }); })}
      title={audio.enabled ? 'Wycisz auta' : 'Włącz dźwięk aut'}
      aria-label="Dźwięk aut"
      aria-pressed={audio.enabled}
    >
      {audio.enabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
      {!padHints && <kbd>O</kbd>}
    </button>
  );
  const helpButton = (
    <button type="button" onClick={once(() => setHelpOpen(true))} title="Sterowanie" aria-label="Sterowanie">
      <CircleHelp size={18} />
      {!padHints && <kbd>?</kbd>}
    </button>
  );
  const exitButton = (text: string, onExit: () => void) => (
    <button type="button" className="btn-secondary" onClick={once(onExit)}>
      {text} <kbd>{doorKey}</kbd>
    </button>
  );
  const t = drivingTelemetry;
  const carPlace = nearbyCar && { group: `car:${nearbyCar.id}`, at: carSide(nearbyCar), title: nearbyCar.label };

  return (
    <>
      {(locked || liftAim || padHints) && !drivingCar && !ridingCar && <div className="walkthrough-crosshair" />}
      {helpOpen && <ControlsHelp onClose={() => setHelpOpen(false)} />}

      {isBrokenTrabant && (
        <div className="trabant-broken-banner" role="alert">
          <Wrench size={24} />
          <span>Julek zrób trabanta</span>
        </div>
      )}

      {/* The drift being driven right now */}
      {drivingCar && !isBrokenTrabant && (t.isDrifting || t.driftScore > 0) && (
        <div className={`drift-live ${t.isDrifting ? '' : 'fading'}`}>
          <strong>{t.slipAngleDeg}°</strong>
          {t.driftScore > 0 && <span>+{t.driftScore.toLocaleString('pl-PL')} pkt</span>}
        </div>
      )}

      {drivingCar && (
        <TireOffCard keyLabel={padHints ? '✚↓' : 'X'}>
          <FuelPromptCard fuel={t.fuel} keyLabel={padHints ? '✚↓' : 'X'} />
        </TireOffCard>
      )}

      <div className="walkthrough-hud">
        {workshopButton}
        {drivingCar ? (
          isBrokenTrabant ? (
            <div className="dash">
              <div className="dash-car"><strong>{drivingCar.label}</strong></div>
              <div className="dash-buttons">{soundButton}{helpButton}</div>
              {exitButton('Wysiądź', onExitCar)}
            </div>
          ) : (
            <>
              <div className="drive-tags">
                {t.colliding && <span className="drive-tag bad">Przeszkoda</span>}
                {t.handbrake && <span className="drive-tag warn">Ręczny</span>}
                {t.clutchKick && <span className="drive-tag">Sprzęgło</span>}
                <BrakeTag />
                <CruiseTag />
                <CarRepairButton carId={drivingCar.id} compact />
              </div>
              <div className="dash">
                <GearBadge car={drivingCar} telemetry={t} />
                <div className="dash-speed"><strong>{t.speedKmh}</strong> km/h</div>
                <div className="dash-car">
                  <strong title={drivingCar.label}>{drivingCar.label}</strong>
                  <span>
                    <FuelGauge fuel={t.fuel} />
                    <span title="Nawierzchnia pod kołami">{SURFACE_PARAMS[t.surface].label}</span>
                    {t.bestDriftScore > 0 && <span title="Najlepszy drift, odkąd grasz">Rekord {t.bestDriftScore.toLocaleString('pl-PL')}</span>}
                  </span>
                </div>
                <div className="dash-buttons">
                  <GearboxToggle />
                  <RealDrivingToggle car={drivingCar} />
                  {cameraButton('z fotela')}
                  <button type="button" onClick={once(onToggleGate)} title={gateOpen ? 'Zamknij bramę hali' : 'Otwórz bramę hali'} aria-label="Brama hali" aria-pressed={gateOpen}>
                    {gateOpen ? <DoorOpen size={18} /> : <DoorClosed size={18} />}
                    <kbd>{padHints ? '✚↑' : 'B'}</kbd>
                  </button>
                  {soundButton}
                  {helpButton}
                </div>
                {exitButton('Wysiądź', onExitCar)}
              </div>
            </>
          )
        ) : ridingCar ? (
          <div className="dash">
            <div className="dash-car">
              <strong title={ridingCar.label}>{ridingCar.label}</strong>
              <span>Jedziesz jako pasażer</span>
            </div>
            <div className="dash-buttons">{cameraButton('z fotela')}{soundButton}{helpButton}</div>
            {wheelFree && (
              <button type="button" className="btn-primary" onClick={once(onTakeWheel)}>
                Za kierownicę <kbd>{padHints ? 'A' : 'E'}</kbd>
              </button>
            )}
            {exitButton('Wysiądź', onLeaveRide)}
          </div>
        ) : sittingSofa ? (
          <div className="dash">
            <div className="dash-car"><strong>Na kanapie</strong><span>Leci Ebisu Drift TV</span></div>
            {onEatKebab && (
              <button type="button" className="btn-primary" onClick={once(onEatKebab)}>
                {kebabsRemaining > 0 ? `Zjedz kebaba (${kebabsRemaining})` : 'Domów kebaby'} <kbd>{padHints ? 'X' : 'E'}</kbd>
              </button>
            )}
            {exitButton('Wstań', onStandUpSofa)}
          </div>
        ) : (
          <>
            {/* The lift button under the crosshair goes before a car or sofa nearby, like the E key */}
            {liftAim && !icons && <LiftHint liftId={liftAim.liftId} button={liftAim.button} />}

            {!liftAim && nearbyCar && !theft.game && !scooting && (icons ? (
              <>
                {nearbyFreeSeats !== null ? (
                  <WorldAct id="ride" {...carPlace!} icon={LogIn} label={nearbyFreeSeats > 0 ? 'Wsiądź jako pasażer' : 'Brak wolnych miejsc'} disabled={nearbyFreeSeats <= 0} run={() => onRideCar(nearbyCar.id)} keyLabel={doorKey} />
                ) : !isNearbyDoorOpen ? (
                  <WorldAct id="door" {...carPlace!} icon={DoorOpen} label="Otwórz drzwi" run={() => onOpenDoor(nearbyCar.id)} keyLabel={doorKey} />
                ) : (
                  <>
                    <WorldAct id="door" {...carPlace!} icon={LogIn} label="Wsiądź" run={() => onEnterCar(nearbyCar.id)} keyLabel={doorKey} />
                    <WorldAct id="close" order={1} {...carPlace!} icon={DoorClosed} label="Zamknij drzwi" run={() => onCloseDoor(nearbyCar.id)} />
                  </>
                )}
                {theft.canCut && <WorldAct id="cut" order={2} {...carPlace!} icon={Scissors} label="Wytnij katalizator" run={startCut} keyLabel="X" />}
              </>
            ) : (
              <div className="prompt">
                <strong>{nearbyCar.label}</strong>
                {nearbyFreeSeats !== null ? (
                  nearbyFreeSeats > 0 ? (
                    <button type="button" onClick={once(() => onRideCar(nearbyCar.id))}>Wsiądź jako pasażer <kbd>{doorKey}</kbd></button>
                  ) : (
                    <span>Brak wolnych miejsc</span>
                  )
                ) : !isNearbyDoorOpen ? (
                  <button type="button" onClick={once(() => onOpenDoor(nearbyCar.id))}>Otwórz drzwi <kbd>{doorKey}</kbd></button>
                ) : (
                  <>
                    <button type="button" onClick={once(() => onEnterCar(nearbyCar.id))}>Wsiądź <kbd>{doorKey}</kbd></button>
                    <button type="button" onClick={once(() => onCloseDoor(nearbyCar.id))}>Zamknij drzwi</button>
                  </>
                )}
                {theft.canCut && (
                  <button type="button" onClick={once(startCut)}><Scissors size={16} /> Wytnij katalizator <kbd>X</kbd></button>
                )}
              </div>
            ))}

            {!liftAim && !nearbyCar && nearbySofa && !scooting && (
              <WorldAct id="sofa" group={`sofa:${nearbySofa.id}`} at={nearbySofa} icon={Armchair} label="Usiądź" title={nearbySofa.label} run={() => onSitSofa(nearbySofa.id)} keyLabel={doorKey}><div className="prompt">
                <strong>{nearbySofa.label}</strong>
                <button type="button" onClick={once(() => onSitSofa(nearbySofa.id))}>Usiądź <kbd>{eSits && !padHints ? 'E' : doorKey}</kbd></button>
              </div></WorldAct>
            )}

            {!isMobile && (
              <div className="foot-hint">
                {!locked && !padHints && <span>Kliknij, żeby się rozglądać</span>}
                <button type="button" onClick={once(() => setHelpOpen(true))}>
                  {padHints ? <CircleHelp size={16} /> : <kbd>?</kbd>} Sterowanie
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
});
