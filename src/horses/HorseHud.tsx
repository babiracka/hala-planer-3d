import React, { useEffect } from 'react';
import { Ticket } from 'lucide-react';
import { loseSound, winSound } from '../gambling/sound';
import '../speedzone/zones.css';
import { localPlayerPose } from '../utils/playerPresence';
import { betText, Silk, useTick } from './BetPanel';
import { oddsText, payout, settle, useBets } from './bets';
import './horses.css';
import { getRace, isOfficial, leftText, openRace, orderAt, raceOnCourse, raceTime, runAt, startText } from './races';
import { DISTANCE, finishDistance } from './track';

/** The card is up for those this near the finish (m), and anywhere while a race one has bet on is run */
const NEAR = 420;

export const HorseHud: React.FC<{ active: boolean }> = ({ active }) => {
  useEffect(() => {
    const timer = window.setInterval(() => {
      const done = settle();
      if (!done) return;
      if (done.paid > done.staked) winSound(done.paid / done.staked);
      else if (done.paid < done.staked) loseSound();
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return active ? <Card /> : null;
};

const Card: React.FC = () => {
  useTick(300);
  const bets = useBets();
  const id = raceOnCourse() ?? openRace();
  const t = raceTime(id);
  const mine = bets.filter((b) => b.race === id);
  if (finishDistance(localPlayerPose.x, localPlayerPose.z) > NEAR && !(t > 0 && mine.length)) return null;
  const race = getRace(id);
  const order = t > 0 ? orderAt(race, t) : [];
  const left = order.length ? DISTANCE - runAt(race, order[0], t) : 0;
  return (
    <section className="zone-hud horse-hud" aria-label="Wyścigi konne">
      <h3><Ticket size={15} /> Partynice · gonitwa {startText(id)}</h3>
      {t <= 0 ? <p><span>Start za</span><strong>{leftText(-t)}</strong></p> : (
        <>
          <ol>
            {order.slice(0, 4).map((h) => <li key={h}><Silk horse={h} /> <span>{race.runners[h].name}</span></li>)}
          </ol>
          <p><span>{left > 0 ? `${Math.ceil(left / 10) * 10} m do mety` : isOfficial(id) ? 'Wynik oficjalny' : 'Na mecie'}</span></p>
        </>
      )}
      {mine.slice(0, 3).map((b) => (
        <p key={b.kind + b.picks.join()} className={order.length && payout(b, order) ? 'on' : ''}><span>{betText(b)}</span><span>{oddsText(b.odds)}</span></p>
      ))}
    </section>
  );
};
