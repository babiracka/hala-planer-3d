import React, { useEffect, useState } from 'react';
import { OLYMPIC } from '../city/landmarks/plans';
import { zl } from '../economy/wallet';
import { localPlayerPose } from '../utils/playerPresence';
import { paysOut, settleBet, useBet, type Bet } from './bets';
import { heatClock, heatEnd, heatName, heatOf, HELMETS, LAPS, lapOf, standing, START, type Heat } from './heat';
import './speedway.css';

const NEAR = 170;
const TICK_MS = 250;

/** The heat and the time in it, a few times a second */
export function useHeatClock(): { no: number; t: number } {
  const [now, setNow] = useState(heatClock);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(heatClock()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export const Helmet: React.FC<{ gate: number }> = ({ gate }) => (
  <span className="helmet" style={{ background: HELMETS[gate].color }} role="img" aria-label={`Kask ${HELMETS[gate].name}`} />
);

export function heatState(h: Heat, t: number): string {
  if (t < START) return `start za ${Math.ceil(START - t)} s`;
  return t < heatEnd(h) ? `okrążenie ${lapOf(h, t)}/${LAPS}` : 'meta';
}
export const BetLine: React.FC<{ bet: Bet }> = ({ bet }) => (
  <span className="heat-bet">{bet.picks.map((g) => <Helmet key={g} gate={g} />)} {zl(bet.stake)}, do wygrania {zl(paysOut(bet))}</span>
);

/** Beside the wallet while the player is at the stadium or has a bet on. Also the one place that settles bets */
export const HeatCard: React.FC = () => {
  const { no, t } = useHeatClock();
  const bet = useBet();
  useEffect(settleBet, [t]);
  const there = localPlayerPose.valid && Math.hypot(localPlayerPose.x - OLYMPIC.x, localPlayerPose.z - OLYMPIC.z) < NEAR;
  if (!there && !bet) return null;
  const h = heatOf(no);
  return (
    <div className="heat-card">
      <strong>{heatName(no)}: {heatState(h, t)}</strong>
      <ol>{standing(h, t).map((g) => <li key={g}><Helmet gate={g} /> {h.riders[g].name}</li>)}</ol>
      {bet?.heat === no && <BetLine bet={bet} />}
    </div>
  );
};
