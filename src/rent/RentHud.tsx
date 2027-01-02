import React, { useEffect, useRef, useState } from 'react';
import { HandCoins, Phone, Vault, X } from 'lucide-react';
import { setRentKey, type MoneyKey } from '../economy/moneyKey';
import { isStolen } from '../economy/theft';
import { useWallet, zl } from '../economy/wallet';
import { trafficClock } from '../traffic/trafficSim';
import { CATALOG, type ObjectKind } from '../types';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { isInHall, playerId, useRent } from './rentStore';
import { SAFE_POS } from './RentProps';
import { useRoundMoney } from './roundMoney';
import { monthOf, refundOf, safeCash, type ResultRow, type RoundResult } from './rules';
import { useRentRound, type RentDeps } from './useRent';
import { ActSlot } from '../components/ui/ActSlot';
import './rent.css';
import { WorldAct } from '../interact/WorldAct';

const CHECK_MS = 200;
const LETTER_S = 8;
/** The clock hangs over the sofa: this far one stands in front of it (m) */
const CLOCK = { x: 0, z: 1.8, reach: 3.2 };
const SAFE_REACH = 2.6;
/** Where their icons stand */
const SAFE_PLACE = { ...SAFE_POS, y: 0.9 };
const CLOCK_PLACE = { x: CLOCK.x, z: CLOCK.z, y: 1.9 };

interface Props extends RentDeps {
  active: boolean;
  hidden: boolean;
  onFoot: boolean;
  /** A car or a sofa is at hand, for E to open or sit on */
  atHand: boolean;
  touch: boolean;
}
type Spot = 'clock' | 'safe' | 'car' | null;

const near = (x: number, z: number, reach: number): boolean =>
  Math.hypot(localPlayerPose.x - x, localPlayerPose.z - z) < reach && isInHall(localPlayerPose.x, localPlayerPose.z);

/** The rent round on the screen: the letter, the clock, what can be done here and the final board */
export const RentHud: React.FC<Props> = (props) => {
  const { active, hidden, onFoot, atHand, touch, driving, getLiveCarPose } = props;
  const { actions, board, closeBoard } = useRentRound(props);
  const { round, total } = useRent();
  const money = useRoundMoney();
  const { cash } = useWallet();
  const pad = usePadHints();
  const [spot, setSpot] = useState<Spot>(null);
  const [now, setNow] = useState(trafficClock);

  const live = useRef({ onFoot, driving, getLiveCarPose, round });
  live.current = { onFoot, driving, getLiveCarPose, round };
  useEffect(() => {
    if (!active) { setSpot(null); return; }
    const timer = window.setInterval(() => {
      const s = live.current;
      const at = s.driving && s.getLiveCarPose(s.driving.id);
      setSpot(s.driving ? (s.round && at && isStolen(s.driving.id) && isInHall(at.x, at.z) ? 'car' : null)
        : !s.onFoot ? null
          : s.round && near(SAFE_POS.x, SAFE_POS.z, SAFE_REACH) ? 'safe'
            : near(CLOCK.x, CLOCK.z, CLOCK.reach) ? 'clock' : null);
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active]);
  useEffect(() => {
    if (!round) return;
    const timer = window.setInterval(() => setNow(trafficClock()), 500);
    setNow(trafficClock());
    return () => window.clearInterval(timer);
  }, [round]);

  const ready = round !== null && total >= round.rent;
  const drop = money ? safeCash(cash, money.earned, money.dropped) : 0;
  // The owner can be called from the safe too, once there is nothing left to put in
  const key: MoneyKey | null = spot === 'car' ? 'Digit3'
    : spot === 'safe' && drop > 0 ? 'Digit2'
      : spot !== null && (!round || ready) ? 'Digit4' : null;
  useEffect(() => {
    setRentKey(key);
    return () => setRentKey(null);
  }, [key]);
  const act = key === 'Digit3' ? actions.handOver : key === 'Digit2' ? actions.dropCash : round ? actions.callOwner : actions.start;
  // The clock hangs over the sofa: E meant for sitting down or for a car door must not start a round for the whole room
  const eActs = useInteract('rent', INTERACT.rent, active && !hidden && key && (round || !atHand) ? act : null);
  useEffect(() => {
    if (!key && !board) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      if (board && e.code === 'Enter') closeBoard();
      else if (e.code === key) act();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, act, board, closeBoard]);

  if (hidden) return null;
  const month = round && monthOf(round.month);
  const hint = touch ? null : <kbd>{pad ? '✚→' : eActs ? 'E' : key?.slice(-1)}</kbd>;
  return (
    <>
      {round && month && (
        <div className="rent-bar" aria-label="Czynsz">
          <p><strong>{clock(round.endsAt - now)}</strong> <span className={ready ? 'full' : ''}>{zl(total)} z {zl(round.rent)}</span></p>
          {month.hook && !ready && <p>{month.hook}</p>}
          {money && <p>Zarobek do wrzucenia: {zl(drop)}</p>}
          {ready && <p className="full">Czynsz jest. Właściciela zawołasz przy zegarze w hali.</p>}
        </div>
      )}
      {round && month && now - round.startsAt < LETTER_S && (
        <section className="rent-letter" role="status">
          <h2>Wezwanie do zapłaty: {month.name.toLowerCase()}</h2>
          <p className="rent-sum">{zl(round.rent)}</p>
          <p>Będę po pieniądze o 21:37. Właściciel hali</p>
          {month.hook && <p><strong>{month.hook}</strong></p>}
        </section>
      )}
      {active && spot === 'safe' && !key && (
        <WorldAct id="rent" at={SAFE_PLACE} icon={Vault} label="Wejdzie tylko to, co zarobisz w tej rundzie" title="Sejf" disabled><ActSlot><div className="money-actions"><span className="money-no">Do sejfu wejdzie tylko to, co zarobisz w tej rundzie</span></div></ActSlot></WorldAct>
      )}
      {active && key && (
        <WorldAct id="rent" at={spot === 'safe' ? SAFE_PLACE : spot === 'clock' ? CLOCK_PLACE : null} icon={key === 'Digit2' ? Vault : Phone}
          label={key === 'Digit2' ? `Wrzuć do sejfu ${zl(drop)}` : round ? 'Zawołaj właściciela' : 'Zadzwoń do właściciela: czynsz do 21:37'} run={act} keyLabel="E"><ActSlot>
          <div className="money-actions">
            <button type="button" onClick={(e) => { e.currentTarget.blur(); act(); }}>
              {key === 'Digit3' ? <><HandCoins size={16} /> Oddaj auto na czynsz</>
                : key === 'Digit2' ? <><Vault size={16} /> Wrzuć do sejfu {zl(drop)}</>
                  : <><Phone size={16} /> {round ? 'Zawołaj właściciela' : 'Zadzwoń do właściciela: czynsz do 21:37'}</>} {hint}
            </button>
          </div>
        </ActSlot></WorldAct>
      )}
      {board && <Board result={board} touch={touch} onClose={closeBoard} />}
    </>
  );
};

function clock(left: number): string {
  const s = Math.max(0, Math.ceil(left));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const what = (row: ResultRow): string => [
  ...row.cars.map((kind) => CATALOG[kind as ObjectKind]?.name ?? kind),
  ...(row.cash ? [`${zl(row.cash)} gotówką`] : []),
].join(', ');

const Board: React.FC<{ result: RoundResult; touch: boolean; onClose: () => void }> = ({ result, touch, onClose }) => {
  const refund = refundOf(result, playerId());
  const caught = result.rows.find((r) => r.player === result.bailiff);
  return (
    <section className={`rent-board ${result.won ? 'won' : 'lost'}`} role="dialog" aria-label="Czynsz: wynik">
      <header>
        <h2>{result.won ? 'Czynsz zapłacony' : 'Komornik'}</h2>
        <button type="button" onClick={onClose} aria-label="Zamknij wynik"><X size={18} /></button>
      </header>
      <p className="rent-sum">{monthOf(result.month).name}: {zl(result.total)} z {zl(result.rent)}</p>
      <ul>
        {result.rows.map((r) => (
          <li key={r.player}>
            <strong>{r.name}</strong> <b>{zl(r.given)}</b>
            <small>{[what(r), r.banked ? `do własnego banku: ${zl(r.banked)}` : ''].filter(Boolean).join(' · ')}</small>
          </li>
        ))}
      </ul>
      {refund > 0 && <p>Nadwyżka dla ciebie: {zl(refund)}</p>}
      {result.won && <p>Następny czynsz: {monthOf(result.month + 1).name.toLowerCase()}</p>}
      {caught && <p className="rent-caught">Komornik wchodzi na auto: {caught.name}</p>}
      {!touch && <small>Enter zamyka</small>}
    </section>
  );
};
