import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ClipboardCheck, LifeBuoy, Music, Scissors } from 'lucide-react';
import { setBreakdownRacing } from '../breakdown/breakdown';
import { HoldButton } from '../fuel/FuelHud';
import { useRace, type RaceStore } from '../race/RaceStore';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { isUiModalOpen } from '../utils/uiModal';
import {
  getFeedback, getRescueView, getTrack, isHelping, isInRescue, offerHelp, pressArrow, setRescueRacing, stepRescue, stopHelping,
} from './carRescue';
import {
  getTheftFeedback, getTheftTrack, getTheftView, isInTheft, offerCover, pressTheftArrow, startCut, stepTheft, stopTheft, subscribeTheft,
} from './catTheft';
import {
  getInspectionFeedback, getInspectionTrack, getInspectionView, isInInspection, pressInspectionArrow, startInspection, stepInspection,
  stopInspection, subscribeInspection,
} from './inspection';
import { type Arrow, type RhythmTrack } from './rhythm';
import { ActSlot } from '../components/ui/ActSlot';
import './rescue.css';
import { WorldAct } from '../interact/WorldAct';
import { pumpAt, pumpPlace } from '../fuel/stations';
import { ourPlace } from '../interact/places';
import { helpPlace } from './carRescue';
import { coverPlace, cutPlace } from './catTheft';

const KEYS: Record<string, Arrow> = {
  ArrowLeft: 0, KeyA: 0, ArrowUp: 1, KeyW: 1, ArrowDown: 2, KeyS: 2, ArrowRight: 3, KeyD: 3,
};
const ICONS = [ArrowLeft, ArrowUp, ArrowDown, ArrowRight];
const NAMES = ['Lewo', 'Góra', 'Dół', 'Prawo'];
/** What the arrows mean to the inspector */
const ORDERS = ['W LEWO!', 'GAZ!', 'HAMULEC!', 'W PRAWO!'];
const COLORS = ['#f472b6', '#4ade80', '#38bdf8', '#fbbf24'];
/** Quarter turns from an arrow pointing right */
const TURN = [2, 3, 1, 0];

const [WIDTH, HEIGHT, RING_X, STEP] = [460, 76, 62, 84];

function drawArrow(g: CanvasRenderingContext2D, arrow: Arrow, x: number, alpha: number): void {
  g.save();
  g.globalAlpha = alpha;
  g.translate(x, HEIGHT / 2);
  g.rotate((TURN[arrow] * Math.PI) / 2);
  g.fillStyle = COLORS[arrow];
  g.beginPath();
  g.moveTo(22, 0);
  g.lineTo(1, -20);
  g.lineTo(1, -8);
  g.lineTo(-20, -8);
  g.lineTo(-20, 8);
  g.lineTo(1, 8);
  g.lineTo(1, 20);
  g.closePath();
  g.fill();
  g.restore();
}

/** Arrows slide to the ring on the left; hit them when they are in it */
function draw(canvas: HTMLCanvasElement, track: RhythmTrack, hit: ReturnType<typeof getFeedback>): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== WIDTH * ratio) {
    canvas.width = WIDTH * ratio;
    canvas.height = HEIGHT * ratio;
  }
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, WIDTH, HEIGHT);
  const now = performance.now();
  const at = track.beatAt(now);
  const pulse = Math.max(0, 1 - (((at % 1) + 1) % 1) * 3);
  for (let beat = Math.max(0, Math.ceil(at - 1)); beat < at + (WIDTH - RING_X) / STEP + 0.5; beat++) {
    const arrow = track.arrowAt(beat);
    if (arrow === null || track.isSettled(beat)) continue;
    drawArrow(g, arrow, RING_X + (beat - at) * STEP, beat < at ? 0.5 : 1);
  }
  g.lineWidth = 4 + pulse * 3;
  g.strokeStyle = '#f8fafc';
  g.beginPath();
  g.arc(RING_X, HEIGHT / 2, 30 + pulse * 2, 0, Math.PI * 2);
  g.stroke();
  // A wave out of the ring after a hit or a miss
  const age = hit ? (now - hit.at) / 280 : 1;
  if (!hit || age >= 1) return;
  g.globalAlpha = 1 - age;
  g.lineWidth = 6 * (1 - age) + 1;
  g.strokeStyle = hit.good ? '#4ade80' : '#f87171';
  g.beginPath();
  g.arc(RING_X, HEIGHT / 2, 30 + age * 28, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 1;
}

const isTyping = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable));
};

const leaveGame = (): void => { stopHelping(); stopTheft(); stopInspection(); };
const pressAny = (arrow: Arrow): void => (isInInspection() ? pressInspectionArrow(arrow) : isInTheft() ? pressTheftArrow(arrow) : pressArrow(arrow));

interface PanelProps {
  title: string;
  said: ReturnType<typeof getFeedback>;
  canvas: React.RefObject<HTMLCanvasElement>;
  isMobile: boolean;
  /** Above the taller panel of the driver */
  driver?: boolean;
  /** A run of perfect hits: the panel glows */
  hot?: boolean;
  bars: { label: string; value: number; bad?: boolean; /** Instead of the per cent */ text?: string }[];
  /** Null: there is no way out but to finish */
  leave: string | null;
  leaveHint: string;
}
const GamePanel: React.FC<PanelProps> = ({ title, said, canvas, isMobile, driver, hot, bars, leave, leaveHint }) => {
  const padHints = usePadHints();
  return (
    <div className={`rescue-game ${driver ? 'driver' : ''} ${hot ? 'hot' : ''}`}>
      <div className="rescue-head">
        <strong>{title}</strong>
        {said && <span key={said.at} className={`rescue-said ${said.good ? 'good' : 'bad'}`}>{said.text}</span>}
      </div>
      <canvas ref={canvas} className="rescue-track" />
      {bars.map(({ label, value, bad, text }) => (
        <div key={label} className={`rescue-bar ${bad ? 'bad' : ''}`} role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${value}%` }} />
          <span>{label} {text ?? `${value}%`}</span>
        </div>
      ))}
      {isMobile ? (
        <div className="rescue-pads">
          {ICONS.map((Icon, i) => (
            <button key={NAMES[i]} type="button" aria-label={NAMES[i]} style={{ color: COLORS[i] }}
              onPointerDown={(e) => { e.preventDefault(); pressAny(i as Arrow); }}><Icon size={30} /></button>
          ))}
        </div>
      ) : <p>{padHints ? 'Krzyżak' : 'Strzałki lub WASD'}, gdy strzałka wejdzie w okrąg{leave && `. ${padHints ? 'B' : 'X'} ${leaveHint}`}</p>}
      {isMobile && leave && <button type="button" className="rescue-leave" onClick={leaveGame}>{leave}</button>}
    </div>
  );
};

interface Props { active: boolean; isMobile: boolean; raceStore: RaceStore; localPeerId: string | null }

/** The rhythm games: a stuck car (carRescue.ts), a catalytic converter being cut out (catTheft.ts) and a car's inspection (inspection.ts). Offers, prompts and the arrows */
export const RescueHud: React.FC<Props> = ({ active, isMobile, raceStore, localPeerId }) => {
  const { state } = useRace(raceStore);
  const driver = state?.drivers.find((d) => d.peerId === localPeerId);
  const racing = !!driver && (state!.phase === 'countdown' || state!.phase === 'running') && (driver.status === 'joined' || driver.status === 'racing');
  useEffect(() => { setRescueRacing(racing); setBreakdownRacing(racing); }, [racing]);

  const padHints = usePadHints();
  const [view, setView] = useState(getRescueView);
  const theft = useSyncExternalStore(subscribeTheft, getTheftView);
  const inspection = useSyncExternalStore(subscribeInspection, getInspectionView);
  const [said, setSaid] = useState(getFeedback);
  const canvas = useRef<HTMLCanvasElement>(null);

  // Judging and drawing run every frame, React only hears about changes
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let shown = '';
    let lastSaid = getFeedback();
    const loop = () => {
      frame = requestAnimationFrame(loop);
      stepRescue();
      stepTheft();
      stepInspection();
      const track = getInspectionTrack() ?? getTheftTrack() ?? getTrack();
      if (track && canvas.current) draw(canvas.current, track, isInTheft() ? getTheftFeedback() : null);
      const next = getRescueView();
      const key = JSON.stringify(next);
      if (key !== shown) {
        shown = key;
        setView(next);
      }
      const say = isInInspection() ? getInspectionFeedback() : isInTheft() ? getTheftFeedback() : getFeedback();
      if (say !== lastSaid) setSaid(lastSaid = say);
    };
    loop();
    return () => {
      cancelAnimationFrame(frame);
      leaveGame();
    };
  }, [active]);

  // Before the game's own listeners: during the game these keys neither drive nor walk
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isUiModalOpen() || isTyping(e.target) || e.metaKey || e.ctrlKey) return;
      if (!isInRescue() && !isInTheft() && !isInInspection()) {
        // A friend in trouble comes first
        if (e.code === 'KeyX' && !e.repeat && !offerHelp() && !offerCover()) startCut();
        else if (e.code === 'Digit4' && !e.repeat) startInspection();
        return;
      }
      const arrow = KEYS[e.code];
      if (arrow !== undefined) {
        if (!e.repeat) pressAny(arrow);
      } else if (!isHelping() && !isInTheft() && !isInInspection()) return;
      else if (!e.repeat && (e.code === 'KeyX' || e.code === 'Escape')) leaveGame();
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active]);

  const { game, stuck, offer } = view;
  const playing = game || theft.game || inspection.game;
  const eHelps = useInteract('help', INTERACT.help, active && !playing && (offer || theft.offer) ? () => { if (!offerHelp()) offerCover(); } : null);
  const eInspects = useInteract('inspection', INTERACT.inspection, active && !playing && inspection.offer ? startInspection : null);
  const helpKey = <kbd>{eHelps && !padHints ? 'E' : 'X'}</kbd>;

  if (!active) return null;

  if (inspection.game) {
    const { crooked, order, hits, pass, price, discount } = inspection.game;
    return (
      <GamePanel
        title={order === null ? 'UWAGA…' : ORDERS[order]} said={said} canvas={canvas} isMobile={isMobile} driver leave="Przerwij" leaveHint="przerywa"
        bars={[crooked
          ? { label: 'Targowanie:', value: discount * 2, text: `${price} (−${discount}%)` }
          : { label: 'Przegląd', value: Math.min(100, Math.round((hits / pass) * 100)), text: `${hits} z ${pass}` }]}
      />
    );
  }

  if (theft.game) {
    const { cutter, progress, noise, combo } = theft.game;
    const hot = cutter && combo >= 3;
    return (
      <GamePanel
        title={hot ? 'TNIESZ JAK MASŁO!' : cutter ? 'TNIJ!' : 'ZAGŁUSZAJ!'} hot={hot} said={said} canvas={canvas} isMobile={isMobile} leave={cutter ? 'Przerwij' : 'Zostaw'}
        leaveHint={cutter ? 'przerywa' : 'kończy pomoc'}
        bars={[{ label: 'Cięcie', value: progress }, { label: 'Hałas', value: noise, bad: true }]}
      />
    );
  }

  if (game) {
    return (
      <GamePanel
        title={game.driver ? 'BUJAJ AUTEM!' : 'PCHAJ!'} said={said} canvas={canvas} isMobile={isMobile} driver={game.driver}
        leave={game.driver ? null : 'Zostaw'} leaveHint="kończy pomoc" bars={[{ label: 'Wyciąganie', value: game.progress }]}
      />
    );
  }

  if (stuck) {
    return (
      <ActSlot>
        <div className="fuel-prompt empty rescue-prompt" role="status">
          <LifeBuoy size={18} />
          {stuck.tow > 0
            ? <span>Laweta będzie za <strong>{stuck.tow} s</strong>. Z ziomkiem wyciągniesz szybciej</span>
            : <span><strong>{stuck.text}</strong> Zawołaj ziomka{isMobile ? ' albo wezwij lawetę' : <> albo naciśnij <kbd>{padHints ? '✚↓' : 'X'}</kbd>, żeby wezwać lawetę</>}</span>}
          {isMobile && stuck.tow === 0 && <HoldButton text="Wezwij lawetę" />}
        </div>
      </ActSlot>
    );
  }

  if (inspection.refusal) {
    return (
      <ActSlot>
        <div className="fuel-prompt rescue-prompt inspection-prompt" role="status">
          <ClipboardCheck size={18} />
          <span><strong>Z tym nie puszczę: {inspection.refusal.faults.join(', ')}.</strong> {inspection.refusal.hint}</span>
        </div>
      </ActSlot>
    );
  }
  if (inspection.offer) {
    const text = inspection.offer === 'honest' ? 'Przegląd techniczny' : 'Psst, przegląd?';
    const at = ourPlace();
    const station = pumpAt(at.x, at.z);
    return (
      <WorldAct id="inspection" group={station ? `pump:${station.id}` : 'inspection'} at={station && pumpPlace(station, at.x, at.z)} icon={ClipboardCheck} label={text} run={startInspection} keyLabel="E"><ActSlot>
        <div className="fuel-prompt rescue-prompt inspection-prompt" role="status">
          <ClipboardCheck size={18} />
          {isMobile
            ? <><span>{text}</span><button type="button" className="fuel-hold" onClick={startInspection}>Podjedź</button></>
            : <span><strong>{text}</strong> Naciśnij <kbd>{padHints ? '✚→' : eInspects ? 'E' : '4'}</kbd></span>}
        </div>
      </ActSlot></WorldAct>
    );
  }

  if (!offer && !theft.offer) {
    // A player's car has the button in its own banner
    if (!theft.canCut || !theft.parked) return null;
    return (
      <WorldAct id="parked-cut" at={cutPlace} icon={Scissors} label="Wytnij katalizator" title="Zaparkowane auto" run={startCut} keyLabel="X"><ActSlot>
        <div className="fuel-prompt rescue-prompt" role="status">
          <Scissors size={18} />
          {isMobile
            ? <><span>Zaparkowane auto</span><button type="button" className="fuel-hold" onClick={startCut}>Wytnij katalizator</button></>
            : <span>Naciśnij <kbd>X</kbd>, żeby wyciąć katalizator</span>}
        </div>
      </ActSlot></WorldAct>
    );
  }
  if (!offer) {
    return (
      <WorldAct id="cover" at={coverPlace} icon={Music} label="Zagłuszaj" title="Ziomek wycina katalizator!" run={offerCover} keyLabel="E"><ActSlot>
        <div className="fuel-prompt rescue-prompt" role="status">
          <Music size={18} />
          {isMobile
            ? <><span>Ziomek wycina katalizator!</span><button type="button" className="fuel-hold" onClick={offerCover}>Zagłuszaj</button></>
            : <span>Ziomek wycina katalizator! Naciśnij {helpKey}, żeby zagłuszać tańcem</span>}
        </div>
      </ActSlot></WorldAct>
    );
  }
  return (
    <WorldAct id="help" at={helpPlace} icon={LifeBuoy} label="Pomóż pchać" title="Ziomek utknął!" run={offerHelp} keyLabel="E"><ActSlot>
      <div className="fuel-prompt rescue-prompt" role="status">
        <LifeBuoy size={18} />
        {isMobile
          ? <><span>Ziomek utknął!</span><button type="button" className="fuel-hold" onClick={offerHelp}>Pomóż pchać</button></>
          : <span>Ziomek utknął! Naciśnij {helpKey}, żeby pomóc pchać</span>}
      </div>
    </ActSlot></WorldAct>
  );
};
