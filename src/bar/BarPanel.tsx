import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Banknote, Beer, X } from 'lucide-react';
import { noteMoney, pay, stakeCash, useWallet, winCash, zl } from '../economy/wallet';
import { loseSound, winSound } from '../gambling/sound';
import { canDrink, drinkBeer, useNeeds } from '../needs/needs';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal } from '../utils/uiModal';
import { DartsGame } from './DartsGame';
import type { Bar } from './places';
import type { Side } from './pool';
import { PoolGame } from './PoolGame';
import '../gambling/gambling.css';
import './bar.css';

const BEER_PRICE = 15;
const STAKES = [0, 20, 50, 100, 200];
const GAMES = [
  { id: 'pool', name: 'Bilard', about: 'Ósemka: wbij swoje bile, a na końcu czarną.' },
  { id: 'darts', name: 'Rzutki', about: '301: kto pierwszy zejdzie do zera.' },
] as const;
type Game = (typeof GAMES)[number]['id'];
interface Match { id: number; game: Game; stake: number; first: Side }

export const BarPanel: React.FC<{ bar: Bar; touch: boolean; onClose: () => void }> = ({ bar, touch, onClose }) => {
  const wallet = useWallet();
  const { promille } = useNeeds();
  const [chosen, setChosen] = useState(0);
  const [match, setMatch] = useState<Match | null>(null);
  const [result, setResult] = useState<{ won: boolean; stake: number } | null>(null);
  /** Asks before a match is given up */
  const [leaving, setLeaving] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  /** Money on the table: gone when the panel closes before the end */
  const onTable = useRef(0);
  const stake = wallet.on && chosen <= wallet.cash ? chosen : 0;

  const begin = (game: Game) => {
    if (stake && !stakeCash(stake)) return;
    onTable.current = stake;
    setResult(null);
    setMatch((old) => ({ id: (old?.id ?? 0) + 1, game, stake, first: Math.random() < 0.5 ? 0 : 1 }));
    panel.current?.focus();
  };
  const end = (won: boolean) => {
    const sum = onTable.current;
    onTable.current = 0;
    if (won) winCash(sum * 2);
    if (sum) noteMoney(won ? sum : -sum, `Zakład: ${bar.name}`);
    if (won) winSound(5);
    else loseSound();
    setLeaving(false);
    setResult({ won, stake: sum });
  };
  useEffect(() => () => {
    if (onTable.current) noteMoney(-onTable.current, 'Zakład w barze: walkower');
    onTable.current = 0;
  }, []);

  const playing = match !== null && result === null;
  const leave = () => {
    if (playing && !leaving) setLeaving(true);
    else onClose();
  };
  const live = useRef({ leave, playing });
  live.current = { leave, playing };
  useEffect(() => {
    const release = acquireUiModal();
    if (document.pointerLockElement) document.exitPointerLock?.();
    resetMobileDriveInput();
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.code];
      const on = document.activeElement;
      if (e.code === 'Escape') live.current.leave();
      // The game aims and plays with these itself
      else if (live.current.playing) return;
      else if (step) {
        const all = [...(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const at = all.indexOf(on as HTMLButtonElement);
        all[at < 0 ? 0 : (at + step + all.length) % all.length]?.focus();
      } else if (e.code === 'Enter' && !e.isTrusted) {
        // The pad's A: a real Enter clicks by itself
        if (on instanceof HTMLButtonElement && panel.current?.contains(on)) on.click();
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      release();
    };
  }, []);

  const Play = match?.game === 'darts' ? DartsGame : PoolGame;
  return createPortal(
    <div className="gamble-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !playing && onClose()}>
      <div
        className="gamble-panel bar-panel" role="dialog" aria-modal="true" aria-label={`Bar ${bar.name}`} tabIndex={-1} ref={panel}
        // Keys belong to the game again after a click
        onClick={(e) => { if (playing && e.target instanceof HTMLButtonElement) panel.current?.focus(); }}
      >
        <header>
          <h2>{bar.name}<small>{bar.address}</small></h2>
          {wallet.on && <span className="gamble-cash"><Banknote size={16} aria-label="Gotówka" /> {zl(wallet.cash)}</span>}
          <button type="button" className="gamble-close" onClick={leave} aria-label="Wyjdź"><X size={20} /></button>
        </header>
        {leaving && playing && (
          <div className="bar-leave" role="alert">
            <span>{match.stake ? `Wyjść? Stracisz ${zl(match.stake)}.` : 'Wyjść w trakcie meczu?'}</span>
            <button type="button" onClick={onClose}>Wyjdź</button>
            <button type="button" onClick={() => setLeaving(false)}>Gram dalej</button>
          </div>
        )}
        {match && (
          <div className="gamble-table">
            <Play key={match.id} first={match.first} touch={touch} onEnd={end} />
          </div>
        )}
        {!playing && (
          <div className="bar-menu">
            {result && (
              <p className="bar-result" role="status">
                {result.won ? 'Wygrana!' : 'Przegrana.'}{result.stake > 0 && ` ${result.won ? 'Zgarniasz' : 'Tracisz'} ${zl(result.stake)}.`}
              </p>
            )}
            {wallet.on && (
              <div className="bar-stakes" role="group" aria-label="Zakład z rywalem">
                <span>Zakład</span>
                {STAKES.map((s) => (
                  <button key={s} type="button" aria-pressed={stake === s} disabled={s > wallet.cash} onClick={() => setChosen(s)}>{s ? zl(s) : 'Bez pieniędzy'}</button>
                ))}
              </div>
            )}
            <div className="bar-stakes">
              <button type="button" disabled={!canDrink() || (wallet.on && wallet.cash + wallet.bank < BEER_PRICE)} onClick={() => { if (pay(BEER_PRICE, 'Piwo')) drinkBeer(); }}>
                <Beer size={16} /> Piwo{wallet.on && `, ${zl(BEER_PRICE)}`}
              </button>
              <span>{!canDrink() ? 'Barman już ci nie naleje.' : promille > 0 ? `Masz ${promille.toLocaleString('pl-PL', { minimumFractionDigits: 1 })} ‰. Za kółko dopiero poniżej 0,2.` : 'Po piwie auto i nogi robią, co chcą, a policja ma alkomat.'}</span>
            </div>
            <div className="bar-games">
              {GAMES.map((g) => (
                <button key={g.id} type="button" onClick={() => begin(g.id)}><strong>{g.name}</strong>{g.about}</button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
