import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Banknote, X } from 'lucide-react';
import { noteMoney, stakeCash, useWallet, winCash, zl } from '../economy/wallet';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal } from '../utils/uiModal';
import {
  betSum, blackjackPayout, colorOf, drawCard, handValue, isBlackjack, OUTSIDE, playDealer, roulettePayout, slotFactor, spinRoulette,
  spinSlots, SYMBOLS, TWO_TYRES, WHEEL, type Card, type RouletteBets,
} from './games';
import type { Venue } from './places';
import { clickSound, loseSound, winSound } from './sound';
import './gambling.css';

const GAMES = [['slots', 'Automat'], ['roulette', 'Ruletka'], ['blackjack', 'Blackjack']] as const;
type Game = (typeof GAMES)[number][0];
const LIMIT = 5000;

const calm = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

interface Table {
  cash: number;
  chip: number;
  busy: boolean;
  /** Takes the stake; `ifLeft` is what the player gets when they leave before the end. False = not enough cash */
  stake: (sum: number, ifLeft: () => number) => boolean;
  finish: (paid: number) => void;
}

/** Everything about money of one visit: a round that has begun is paid out even when the panel closes */
function useTable(venue: Venue) {
  const { cash } = useWallet();
  const [busy, setBusy] = useState(false);
  const round = useRef<{ staked: number; ifLeft: () => number } | null>(null);
  const balance = useRef(0);

  const stake: Table['stake'] = (sum, ifLeft) => {
    if (!stakeCash(sum)) return false;
    round.current = { staked: (round.current?.staked ?? 0) + sum, ifLeft };
    balance.current -= sum;
    setBusy(true);
    return true;
  };
  const pay = (paid: number) => {
    round.current = null;
    balance.current += paid;
    winCash(paid);
  };
  const finish = (paid: number) => {
    const staked = round.current?.staked;
    if (!staked) return;
    pay(paid);
    setBusy(false);
    if (paid > staked) winSound(paid / staked);
    else if (paid < staked) loseSound();
  };
  useEffect(() => () => {
    if (round.current) pay(round.current.ifLeft());
    if (balance.current) noteMoney(balance.current, venue.casino ? venue.name : 'Automat na stacji');
    balance.current = 0;
  }, []);
  return { cash, busy, stake, finish };
}

export const GamblePanel: React.FC<{ venue: Venue; onClose: () => void }> = ({ venue, onClose }) => {
  const [game, setGame] = useState<Game>('slots');
  const [chip, setChip] = useState(venue.chips[0]);
  const table: Table = { ...useTable(venue), chip };
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const release = acquireUiModal();
    const locked = document.pointerLockElement;
    if (locked) document.exitPointerLock?.();
    resetMobileDriveInput();
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.code];
      const on = document.activeElement;
      if (e.code === 'Escape') close.current();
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

  return createPortal(
    <div className="gamble-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="gamble-panel" role="dialog" aria-modal="true" aria-label={venue.name} tabIndex={-1} ref={panel}>
        <header>
          <h2>{venue.name}</h2>
          <span className="gamble-cash"><Banknote size={16} aria-label="Gotówka" /> {zl(table.cash)}</span>
          <button type="button" className="gamble-close" onClick={onClose} aria-label="Wyjdź"><X size={20} /></button>
        </header>
        {venue.casino && (
          <nav aria-label="Gry">
            {GAMES.map(([id, name]) => (
              <button key={id} type="button" aria-pressed={game === id} disabled={table.busy} onClick={() => setGame(id)}>{name}</button>
            ))}
          </nav>
        )}
        <div className="gamble-table">
          {game === 'slots' ? <Slots {...table} /> : game === 'roulette' ? <Roulette {...table} /> : <Blackjack {...table} />}
        </div>
        <footer>
          <span>Stawka</span>
          {venue.chips.map((c) => (
            <button key={c} type="button" className="gamble-chip" aria-pressed={chip === c} disabled={table.busy} onClick={() => { setChip(c); clickSound(); }}>{c}</button>
          ))}
          <p>Grasz tylko gotówką. Wygraną zawieź do bankomatu, zanim złapie cię policja.</p>
        </footer>
      </div>
    </div>,
    document.body
  );
};

const Result: React.FC<{ staked: number; paid: number | null; idle: string }> = ({ staked, paid, idle }) => (
  <p className={`gamble-result ${paid === null ? '' : paid > staked ? 'win' : paid < staked ? 'lose' : ''}`} role="status">
    {paid === null ? idle : paid > staked ? `Wygrywasz ${zl(paid - staked)}` : paid === staked ? 'Remis, stawka wraca' : `Przegrywasz ${zl(staked - paid)}`}
  </p>
);

const Slots: React.FC<Table> = ({ cash, chip, busy, stake, finish }) => {
  const [reels, setReels] = useState([0, 3, 4]);
  /** How many reels stand still */
  const [still, setStill] = useState(3);
  const [last, setLast] = useState<{ staked: number; paid: number } | null>(null);
  const timers = useRef<number[]>([]);
  const stop = () => timers.current.forEach((t) => window.clearInterval(t));
  useEffect(() => stop, []);

  const spin = () => {
    const end = spinSlots();
    const paid = chip * slotFactor(end);
    if (busy || !stake(chip, () => paid)) return;
    setLast(null);
    setStill(0);
    const [pace, began] = [calm() ? 60 : 450, performance.now()];
    const timer = window.setInterval(() => {
      const done = Math.min(3, Math.floor((performance.now() - began) / pace));
      setStill(done);
      setReels((old) => old.map((r, i) => (i < done ? end[i] : (r + 1 + i) % SYMBOLS.length)));
      if (done < 3) return;
      stop();
      setLast({ staked: chip, paid });
      finish(paid);
    }, 75);
    timers.current = [timer];
  };
  return (
    <>
      <div className="slots-reels" aria-label={still === 3 ? reels.map((r) => SYMBOLS[r].name).join(', ') : 'Bębny się kręcą'}>
        {reels.map((r, i) => <span key={i} className={i < still ? '' : 'spin'} aria-hidden>{SYMBOLS[r].icon}</span>)}
      </div>
      <Result staked={last?.staked ?? 0} paid={last?.paid ?? null} idle={busy ? 'Kręci się…' : 'Trzy takie same płacą najwięcej'} />
      <button type="button" className="gamble-main" disabled={cash < chip && !busy} onClick={spin}>{cash < chip && !busy ? 'Za mało gotówki' : `Zakręć za ${zl(chip)}`}</button>
      <ul className="slots-pays" aria-label="Wypłaty">
        {[...SYMBOLS].reverse().map((s) => <li key={s.name}><span aria-label={`Trzy: ${s.name}`}>{s.icon.repeat(3)}</span> ×{s.three}</li>)}
        <li><span aria-label="Dwie opony">{SYMBOLS[0].icon.repeat(2)}</span> ×{TWO_TYRES}</li>
      </ul>
    </>
  );
};

/** Pockets drawn on the strip: enough laps of the wheel to run past */
const LAPS = 5;
const POCKET = 52;
const STRIP = Array.from({ length: LAPS }, () => WHEEL).flat();

const Roulette: React.FC<Table> = ({ cash, chip, busy, stake, finish }) => {
  const [bets, setBets] = useState<RouletteBets>({});
  const [at, setAt] = useState({ pocket: WHEEL.length, moving: false });
  const [last, setLast] = useState<{ n: number; staked: number; paid: number } | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const total = betSum(bets);

  const put = (id: string) => {
    if (busy || total + chip > Math.min(LIMIT, cash)) return;
    clickSound();
    setBets({ ...bets, [id]: (bets[id] ?? 0) + chip });
  };
  const spin = () => {
    const n = spinRoulette();
    const paid = roulettePayout(bets, n);
    if (busy || !total || !stake(total, () => paid)) return;
    setLast(null);
    // Back to the second lap unseen, then a run to the last but one: there are pockets on both sides
    setAt((old) => ({ pocket: WHEEL.length + (old.pocket % WHEEL.length), moving: false }));
    timers.current = [
      window.setTimeout(() => setAt({ pocket: (LAPS - 2) * WHEEL.length + WHEEL.indexOf(n), moving: true }), 40),
      window.setTimeout(() => { setLast({ n, staked: total, paid }); finish(paid); }, calm() ? 200 : 3300),
    ];
  };
  const field = (id: string, label: string, look: string) => (
    <button key={id} type="button" className={`${look} ${last && !busy && id === String(last.n) ? 'hit' : ''}`} disabled={busy} onClick={() => put(id)}
      style={{ '--n': Number(id) || 0 } as React.CSSProperties}
      aria-label={bets[id] ? `${label}, postawione ${zl(bets[id])}` : label}>
      {label}{bets[id] ? <i>{bets[id] >= 1000 ? `${bets[id] / 1000}k`.replace('.', ',') : bets[id]}</i> : null}
    </button>
  );
  return (
    <>
      <div className="wheel" aria-hidden>
        <div className={at.moving ? 'moving' : ''} style={{ transform: `translateX(${-(at.pocket + 0.5) * POCKET}px)` }}>
          {STRIP.map((n, i) => <span key={i} className={colorOf(n)}>{n}</span>)}
        </div>
      </div>
      <Result staked={last?.staked ?? 0} paid={last?.paid ?? null} idle={busy ? 'Kulka się toczy…' : total ? `Na stole: ${zl(total)}` : 'Klikaj pola, żeby postawić żetony'} />
      <div className="roulette-board">
        {field('0', '0', 'zero')}
        <div className="roulette-numbers">
          {[3, 2, 1].flatMap((row) => Array.from({ length: 12 }, (_, i) => i * 3 + row)).map((n) => field(String(n), String(n), colorOf(n)))}
        </div>
      </div>
      <div className="roulette-outside">
        {OUTSIDE.map((o) => field(o.id, o.label, o.id === 'red' || o.id === 'black' ? o.id : 'plain'))}
      </div>
      <div className="gamble-row">
        <button type="button" className="gamble-side" disabled={busy || !total} onClick={() => setBets({})}>Zdejmij żetony</button>
        <button type="button" className="gamble-main" disabled={!busy && (!total || total > cash)} onClick={spin}>{total > cash && !busy ? 'Za mało gotówki' : 'Zakręć'}</button>
      </div>
    </>
  );
};

interface Hand { staked: number; me: Card[]; dealer: Card[]; paid: number | null }

const Blackjack: React.FC<Table> = ({ cash, chip, busy, stake, finish }) => {
  const [hand, setHand] = useState<Hand | null>(null);
  /** Leaving in the middle counts as standing */
  const now = useRef<Hand | null>(null);
  const stand = (h: Hand): Hand => {
    const dealer = handValue(h.me) > 21 || isBlackjack(h.me) ? h.dealer : playDealer(h.dealer);
    return { ...h, dealer, paid: blackjackPayout(h.staked, h.me, dealer) };
  };
  const ifLeft = () => (now.current ? stand(now.current).paid ?? 0 : 0);
  const show = (h: Hand, over: boolean) => {
    const next = over ? stand(h) : h;
    now.current = next;
    setHand(next);
    if (next.paid !== null) finish(next.paid);
    else clickSound();
  };

  const deal = () => {
    if (busy || !stake(chip, ifLeft)) return;
    const h: Hand = { staked: chip, me: [drawCard(), drawCard()], dealer: [drawCard(), drawCard()], paid: null };
    show(h, isBlackjack(h.me) || isBlackjack(h.dealer));
  };
  const hit = () => {
    if (!hand || !busy) return;
    const h = { ...hand, me: [...hand.me, drawCard()] };
    show(h, handValue(h.me) >= 21);
  };
  const double = () => {
    if (!hand || !busy || !stake(hand.staked, ifLeft)) return;
    show({ ...hand, staked: hand.staked * 2, me: [...hand.me, drawCard()] }, true);
  };
  return (
    <>
      <Cards who="Krupier" cards={hand?.dealer ?? []} hidden={busy} />
      <Cards who="Ty" cards={hand?.me ?? []} />
      <Result staked={hand?.staked ?? 0} paid={hand?.paid ?? null} idle={busy ? `Gra o ${zl(hand?.staked ?? chip)}` : 'Zbierz 21 albo więcej niż krupier'} />
      {busy && hand ? (
        <div className="gamble-row">
          <button type="button" className="gamble-main" onClick={hit}>Dobierz</button>
          <button type="button" className="gamble-main" onClick={() => show(hand, true)}>Pas</button>
          <button type="button" className="gamble-side" disabled={hand.me.length > 2 || cash < hand.staked} onClick={double}>Podwój</button>
        </div>
      ) : (
        <button type="button" className="gamble-main" disabled={cash < chip} onClick={deal}>{cash < chip ? 'Za mało gotówki' : `Rozdaj za ${zl(chip)}`}</button>
      )}
    </>
  );
};

const Cards: React.FC<{ who: string; cards: Card[]; hidden?: boolean }> = ({ who, cards, hidden = false }) => (
  <div className="cards">
    <span className="cards-who">{who}{cards.length > 0 && <strong>{handValue(hidden ? cards.slice(0, 1) : cards)}</strong>}</span>
    <div>
      {cards.length === 0 && <span className="card empty" />}
      {cards.map((c, i) => (hidden && i > 0
        ? <span key={i} className="card back" aria-label="Zakryta karta" />
        : <span key={i} className={`card ${c.suit === '♥' || c.suit === '♦' ? 'red' : ''}`}>{c.rank}<small>{c.suit}</small></span>))}
    </div>
  </div>
);
