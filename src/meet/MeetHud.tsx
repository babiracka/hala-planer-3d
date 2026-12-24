import React, { useEffect } from 'react';
import { Lightbulb, MapPin, Siren, Trophy, Users } from 'lucide-react';
import { meetPrize } from '../economy/rewards';
import { isEconomyOn, zl } from '../economy/wallet';
import { isPoliceOn } from '../police/policeSettings';
import { isTrafficOn } from '../traffic/trafficSettings';
import { CATALOG } from '../types';
import { usePadHints } from '../utils/gamepad';
import { isUiModalOpen } from '../utils/uiModal';
import { carPower, CATEGORIES, LOTS } from './lots';
import {
  aimedAt, cancelMeet, carOf, flashLights, hurryMeet, mySlot, nameOf, secondsLeft, setMeetWorld, useMeet, votesFor, type MeetWorld,
} from './meet';
import './meet.css';

const FLASH_KEY = 'KeyR';

interface Props extends MeetWorld { active: boolean; touch: boolean }

const carText = (slot: number): string => {
  const car = carOf(slot);
  return car ? `${CATALOG[car.kind].shortName}, ${carPower(car)} KM` : 'auto';
};

/** The meet going on in the room: who has come, whose car is presented, votes and the danger of the police */
export const MeetHud: React.FC<Props> = ({ active, touch, ...world }) => {
  setMeetWorld(world);
  const meet = useMeet();
  const pad = usePadHints();
  const driving = world.drivingCarId !== null;

  useEffect(() => {
    if (!driving) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== FLASH_KEY || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      flashLights();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [driving]);

  if (!active || !meet) return null;
  const me = mySlot();
  const { phase, here, order, win } = meet;
  const left = secondsLeft();
  const mine = meet.run === me;
  const voted = meet.votes.find(([who]) => who === me)?.[1] ?? -1;
  const voting = phase === 'show' || phase === 'last';
  const shown = phase === 'show' ? order[meet.i] : -1;
  const target = aimedAt();
  const cat = CATEGORIES[meet.cat];

  let hint = '';
  if (voting && order.includes(me)) {
    if (shown === me) hint = 'To Twoje auto. Pokaż, co potrafi';
    else if (!driving) hint = 'Wsiądź do auta, żeby głosować światłami';
    else if (target < 0) hint = shown >= 0 ? `Żeby zagłosować, ustaw się przodem do: ${nameOf(shown)}` : 'Ustaw się przodem do auta, na które głosujesz';
  } else if (voting) hint = 'Głosują tylko auta, które stoją na spocie';

  return (
    <aside className={`meet-hud ${phase}`} aria-label="Czwartkowy spot"
      onClick={(e) => { if (e.detail && e.target instanceof Element) e.target.closest('button')?.blur(); }}>
      <header>
        <MapPin size={15} /><b>{LOTS[meet.lot].name}</b>
        {left >= 0 && <time>{left} s</time>}
      </header>

      {phase === 'warn' ? (
        <p className="meet-alarm" role="alert"><Siren size={18} /> {isPoliceOn() && isTrafficOn() ? 'Ktoś zadzwonił na policję! Zwijajcie się' : 'Ochrona prosi o rozjazd. Zaraz koniec spotu'}</p>
      ) : meet.round > 0 && phase !== 'gather' && <h3>{cat.name}</h3>}

      {phase === 'gather' && <p>{here.length < 2 ? 'Spot rusza, gdy staną tu dwa auta' : 'Zaraz zaczynamy pokaz'}</p>}
      {shown >= 0 && <div className="meet-car"><small>Auto {meet.i + 1} z {order.length}</small><strong>{nameOf(shown)}</strong><span>{carText(shown)}</span></div>}
      {phase === 'last' && <p>Ostatnia szansa. Mrugnij w stronę swojego faworyta</p>}
      {(phase === 'result' || (phase === 'warn' && win >= 0)) && (win >= 0 ? (
        <div className="meet-car" role="status">
          <small><Trophy size={14} /> {cat.title}</small>
          <strong>{nameOf(win)}</strong>
          <span>{carText(win)}{isEconomyOn() && `, nagroda ${zl(meetPrize(order.length))}`}</span>
        </div>
      ) : <p>Nikt nie mrugnął, więc nikt nie wygrał</p>)}

      {voting && target >= 0 && (
        touch
          ? <button type="button" className="meet-flash" onClick={flashLights}><Lightbulb size={16} /> Mrugnij: {nameOf(target)}</button>
          : <p className="meet-key"><kbd>{pad ? 'L3' : 'R'}</kbd> Mrugnij: {nameOf(target)}</p>
      )}
      {hint && <p className="meet-hint">{hint}</p>}
      {voted >= 0 && voting && <p className="meet-hint">Twój głos: {nameOf(voted)}</p>}

      {phase !== 'warn' && (here.length > 0
        ? <ul>{here.map((s) => (
          <li key={s} className={s === shown ? 'on' : ''}>
            <span>{nameOf(s)}{s === me && ' (Ty)'}</span>
            <em>{phase === 'result' && order.includes(s) ? `głosy: ${votesFor(meet, s)}` : carOf(s) ? CATALOG[carOf(s)!.kind].shortName : ''}</em>
          </li>
        ))}</ul>
        : <p className="meet-hint"><Users size={13} /> Jeszcze nikt nie dojechał</p>)}

      {meet.round > 0 && phase !== 'warn' && isPoliceOn() && isTrafficOn() && (
        <div className="meet-risk" title="Rośnie z czasem i z hałasem">
          <span>Ryzyko policji</span><i><b style={{ width: `${meet.risk}%` }} /></i>
        </div>
      )}
      {mine && phase !== 'warn' && (
        <div className="meet-actions">
          {phase === 'gather' && here.length >= 2 && <button type="button" onClick={hurryMeet}>Zaczynaj</button>}
          <button type="button" onClick={cancelMeet}>{meet.round ? 'Zakończ spot' : 'Odwołaj'}</button>
        </div>
      )}
    </aside>
  );
};
