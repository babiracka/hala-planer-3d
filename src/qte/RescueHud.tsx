import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, LifeBuoy } from 'lucide-react';
import { HoldButton } from '../fuel/FuelHud';
import { useRace, type RaceStore } from '../race/RaceStore';
import { usePadHints } from '../utils/gamepad';
import { isUiModalOpen } from '../utils/uiModal';
import {
  getFeedback, getRescueView, getTrack, isHelping, isInRescue, offerHelp, pressArrow, setRescueRacing, stepRescue, stopHelping,
} from './carRescue';
import { arrowAt, type Arrow, type RhythmTrack } from './rhythm';
import './rescue.css';

const KEYS: Record<string, Arrow> = {
  ArrowLeft: 0, KeyA: 0, ArrowUp: 1, KeyW: 1, ArrowDown: 2, KeyS: 2, ArrowRight: 3, KeyD: 3,
};
const ICONS = [ArrowLeft, ArrowUp, ArrowDown, ArrowRight];
const NAMES = ['Lewo', 'Góra', 'Dół', 'Prawo'];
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
function draw(canvas: HTMLCanvasElement, track: RhythmTrack): void {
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
    const arrow = arrowAt(track.seed, track.who, beat);
    if (arrow === null || track.isSettled(beat)) continue;
    drawArrow(g, arrow, RING_X + (beat - at) * STEP, beat < at ? 0.5 : 1);
  }
  g.lineWidth = 4 + pulse * 3;
  g.strokeStyle = '#f8fafc';
  g.beginPath();
  g.arc(RING_X, HEIGHT / 2, 30 + pulse * 2, 0, Math.PI * 2);
  g.stroke();
}

const isTyping = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  return Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable));
};

interface Props { active: boolean; isMobile: boolean; raceStore: RaceStore; localPeerId: string | null }

/** A stuck car: what the driver can do, the offer to a friend near by, and the arrows for both (carRescue.ts) */
export const RescueHud: React.FC<Props> = ({ active, isMobile, raceStore, localPeerId }) => {
  const { state } = useRace(raceStore);
  const driver = state?.drivers.find((d) => d.peerId === localPeerId);
  const racing = !!driver && (state!.phase === 'countdown' || state!.phase === 'running') && (driver.status === 'joined' || driver.status === 'racing');
  useEffect(() => { setRescueRacing(racing); }, [racing]);

  const padHints = usePadHints();
  const [view, setView] = useState(getRescueView);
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
      const track = getTrack();
      if (track && canvas.current) draw(canvas.current, track);
      const next = getRescueView();
      const key = JSON.stringify(next);
      if (key !== shown) {
        shown = key;
        setView(next);
      }
      if (getFeedback() !== lastSaid) setSaid(lastSaid = getFeedback());
    };
    loop();
    return () => {
      cancelAnimationFrame(frame);
      stopHelping();
    };
  }, [active]);

  // Before the game's own listeners: during the game these keys neither drive nor walk
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isUiModalOpen() || isTyping(e.target) || e.metaKey || e.ctrlKey) return;
      if (!isInRescue()) {
        if (e.code === 'KeyX' && !e.repeat) offerHelp();
        return;
      }
      const arrow = KEYS[e.code];
      if (arrow !== undefined) {
        if (!e.repeat) pressArrow(arrow);
      } else if (!isHelping()) return;
      else if (e.code === 'KeyX' || e.code === 'Escape') stopHelping();
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active]);

  if (!active) return null;
  const { game, stuck, offer } = view;

  if (game) {
    return (
      <div className={`rescue-game ${game.driver ? 'driver' : ''}`}>
        <div className="rescue-head">
          <strong>{game.driver ? 'BUJAJ AUTEM!' : 'PCHAJ!'}</strong>
          {said && <span key={said.at} className={`rescue-said ${said.good ? 'good' : 'bad'}`}>{said.text}</span>}
        </div>
        <canvas ref={canvas} className="rescue-track" />
        <div className="rescue-bar" role="progressbar" aria-label="Wyciąganie" aria-valuenow={game.progress} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${game.progress}%` }} />
          <span>Wyciąganie {game.progress}%</span>
        </div>
        {isMobile ? (
          <div className="rescue-pads">
            {ICONS.map((Icon, i) => (
              <button key={NAMES[i]} type="button" aria-label={NAMES[i]} style={{ color: COLORS[i] }}
                onPointerDown={(e) => { e.preventDefault(); pressArrow(i as Arrow); }}><Icon size={30} /></button>
            ))}
          </div>
        ) : <p>{padHints ? 'Krzyżak' : 'Strzałki lub WASD'}, gdy strzałka wejdzie w okrąg{!game.driver && `. ${padHints ? 'B' : 'X'} kończy pomoc`}</p>}
        {isMobile && !game.driver && <button type="button" className="rescue-leave" onClick={stopHelping}>Zostaw</button>}
      </div>
    );
  }

  if (stuck) {
    return (
      <div className="fuel-prompt empty rescue-prompt" role="status">
        <LifeBuoy size={18} />
        {stuck.tow > 0
          ? <span>Laweta będzie za <strong>{stuck.tow} s</strong>. Z ziomkiem wyciągniesz szybciej</span>
          : <span><strong>{stuck.text}</strong> Zawołaj ziomka{isMobile ? ' albo wezwij lawetę' : <> albo naciśnij <kbd>{padHints ? '✚↓' : 'X'}</kbd>, żeby wezwać lawetę</>}</span>}
        {isMobile && stuck.tow === 0 && <HoldButton text="Wezwij lawetę" />}
      </div>
    );
  }

  if (!offer) return null;
  return (
    <div className="fuel-prompt rescue-prompt" role="status">
      <LifeBuoy size={18} />
      {isMobile
        ? <><span>Ziomek utknął!</span><button type="button" className="fuel-hold" onClick={offerHelp}>Pomóż pchać</button></>
        : <span>Ziomek utknął! Naciśnij <kbd>X</kbd>, żeby pomóc pchać</span>}
    </div>
  );
};
