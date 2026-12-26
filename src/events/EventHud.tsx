import React, { useEffect, useState } from 'react';
import { PartyPopper, Trophy, Users } from 'lucide-react';
import { usePadHints } from '../utils/gamepad';
import { getPaintBayCarId } from '../utils/paintContainer';
import { isUiModalOpen } from '../utils/uiModal';
import {
  amIn, answerEvent, cancelEvent, canEnter, defOf, haveAnswered, hurryEvent, runEvents, secondsLeft, useEvents,
} from './events';
import { JOIN_KEY, REFUSE_KEY, setOfferUp } from './offerKey';
import { pointsOf, ranking } from './scoring';
import type { EventState } from './types';
import { amBusy, isLeader, isInRoom, mySlot, nameOf, setEventWorld, type EventWorld } from './world';
import '../meet/meet.css';
import './events.css';

/** The card asks for so long, then it is only on the map: nobody has to say no (s) */
const ASKS_S = 45;
const BOARD = 5;

interface Props extends EventWorld { active: boolean; touch: boolean }

export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const Board: React.FC<{ s: EventState; rows: number }> = ({ s, rows }) => {
  const { unit } = defOf(s);
  const me = mySlot();
  const all = ranking(s);
  const at = all.findIndex(({ slot }) => slot === me);
  const shown = all.slice(0, rows);
  if (at >= rows) shown.push(all[at]);
  return (
    <ul>{shown.map(({ slot, points }) => (
      <li key={slot} className={slot === me ? 'on' : ''}>
        <span>{1 + all.filter((r) => r.points > points).length}. {nameOf(slot)}{slot === me && ' (Ty)'}</span>
        <em>{unit?.(points) ?? points}</em>
      </li>
    ))}</ul>
  );
};

/** The event of the room: the card that asks, how it is going, and the results */
export const EventHud: React.FC<Props> = ({ active, touch, ...world }) => {
  setEventWorld(world);
  const { ev, lines } = useEvents();
  const pad = usePadHints();
  /** Which one the card has asked about, and since when. The time does not run while we are busy */
  const [asked, setAsked] = useState({ id: 0, seconds: 0 });
  useEffect(runEvents, []);

  const mine = ev !== null && amIn(ev);
  const open = ev !== null && !mine && !haveAnswered(ev) && canEnter(ev) && !(asked.id === ev.id && asked.seconds >= ASKS_S);
  const offered = active && open && !amBusy();
  const id = ev?.id ?? 0;
  useEffect(() => {
    setOfferUp(offered);
    if (!offered) return;
    const timer = window.setInterval(() => setAsked((a) => (a.id === id ? { id, seconds: a.seconds + 1 } : { id, seconds: 1 })), 1000);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.code !== JOIN_KEY && e.code !== REFUSE_KEY) || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      // In the paint shop digits pick a colour
      if (getPaintBayCarId() !== null && getPaintBayCarId() === world.drivingCarId) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      answerEvent(e.code === JOIN_KEY);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      setOfferUp(false);
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [offered, id, world.drivingCarId]);

  if (!active || !ev || (!mine && !offered)) return null;
  const def = defOf(ev);
  const left = secondsLeft();
  const { phase } = ev;
  const status = phase === 'run' && mine ? def.status(ev, left) : null;
  if (phase === 'run' && mine && !status) return null;
  const key = (code: string, up: string) => !touch && <kbd>{pad ? up : code.slice(-1)}</kbd>;
  const count = Math.max(ev.in.length, mine ? 1 : 0);

  return (
    <aside className={`meet-hud event-hud ${phase}`} aria-label={`Wydarzenie: ${def.name}`}
      onClick={(e) => { if (e.detail && e.target instanceof Element) e.target.closest('button')?.blur(); }}>
      <header>
        <PartyPopper size={15} /><b>{def.name}</b>
        {left >= 0 && phase !== 'result' && <time>{clock(left)}</time>}
      </header>

      {offered && <>
        <p className="event-text">{def.text(ev.p)}</p>
        {def.detail && <p className="event-detail">{def.detail(ev.p)}</p>}
        <p className="event-facts">
          <span><Trophy size={13} /> {def.prize(count + 1)}</span>
          {isInRoom() && <span role="status"><Users size={13} /> {phase === 'run' ? 'gra' : 'chętnych'}: {ev.in.length}</span>}
        </p>
        <div className="meet-actions">
          <button type="button" className="event-yes" onClick={() => answerEvent(true)}>{key(JOIN_KEY, '✚↑')} {phase === 'run' ? 'Dołącz' : 'Biorę udział'}</button>
          <button type="button" onClick={() => answerEvent(false)}>{key(REFUSE_KEY, '✚↓')} Nie teraz</button>
        </div>
      </>}

      {phase === 'offer' && mine && <>
        <p>{def.detail?.(ev.p)}</p>
        <p className="meet-hint"><Users size={13} /> {isInRoom() ? `Chętnych: ${count}${count < def.min ? `, potrzeba ${def.min}` : ''}` : 'Zaraz ruszamy'}</p>
        {isLeader() && (
          <div className="meet-actions">
            {ev.in.length >= def.min && <button type="button" onClick={hurryEvent}>Zacznij teraz</button>}
            <button type="button" onClick={cancelEvent}>Odwołaj</button>
          </div>
        )}
      </>}

      {status}
      {phase === 'run' && mine && def.unit && ev.score.length > 0 && <Board s={ev} rows={3} />}

      {phase === 'result' && <>
        <h3>{pointsOf(ev, ranking(ev)[0]?.slot ?? -1) > 0 ? `Wygrywa ${nameOf(ranking(ev)[0].slot)}` : 'Nikt nie wygrał'}</h3>
        <Board s={ev} rows={BOARD} />
        {lines.map((line) => <p key={line} className="event-money">{line}</p>)}
      </>}
    </aside>
  );
};
