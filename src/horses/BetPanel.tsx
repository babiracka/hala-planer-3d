import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Banknote, X } from 'lucide-react';
import { useModalPanel } from '../economy/useModalPanel';
import { useWallet, zl } from '../economy/wallet';
import '../gambling/gambling.css';
import type { Venue } from '../gambling/places';
import { clickSound } from '../gambling/sound';
import { KINDS, LIMIT, oddsOf, oddsText, placeBet, stakedOn, useBets, type Bet, type BetKind } from './bets';
import './horses.css';
import { getRace, leftText, openRace, raceTime, SILKS, startText } from './races';

const DARK_NUMBER = new Set([1, 3, 6, 7]);
export const Silk: React.FC<{ horse: number }> = ({ horse }) => (
  <span className="silk" style={{ background: SILKS[horse], color: DARK_NUMBER.has(horse) ? '#111' : '#fff' }}>{horse + 1}</span>
);
export const betText = (b: Bet): string => `${KINDS[b.kind].name}: ${b.picks.map((p) => getRace(b.race).runners[p].name).join(', ')}`;

/** Draws again every so often: what it shows follows from the clock */
export function useTick(ms: number): void {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
}

/** The betting office: bets on the next race */
export const BetPanel: React.FC<{ venue: Venue; onClose: () => void }> = ({ venue, onClose }) => {
  const { cash } = useWallet();
  const bets = useBets();
  const [kind, setKind] = useState<BetKind>('win');
  const [chip, setChip] = useState(venue.chips[0]);
  const [chosen, setChosen] = useState<{ race: number; picks: readonly number[] }>({ race: 0, picks: [] });
  const panel = useModalPanel(onClose);
  useTick(250);

  const id = openRace();
  const race = getRace(id);
  // The race it was meant for has started: these are other horses
  const picks = chosen.race === id ? chosen.picks : [];
  const need = kind === 'exact' ? 2 : 1;
  const ready = picks.length === need;
  const odds = ready ? oddsOf(race, kind, picks) : 0;
  const full = stakedOn(bets, id) + chip > LIMIT;

  const pick = (horse: number) => {
    clickSound();
    const next = picks.includes(horse) ? picks.filter((p) => p !== horse) : picks.length < need ? [...picks, horse] : [...picks.slice(0, need - 1), horse];
    setChosen({ race: id, picks: next });
  };
  const bet = () => { if (ready && placeBet(id, kind, picks, chip)) clickSound(); };

  return createPortal(
    <div className="gamble-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="gamble-panel" role="dialog" aria-modal="true" aria-label={venue.name} tabIndex={-1} ref={panel}>
        <header>
          <h2>{venue.name}</h2>
          <span className="gamble-cash"><Banknote size={16} aria-label="Gotówka" /> {zl(cash)}</span>
          <button type="button" className="gamble-close" onClick={onClose} aria-label="Wyjdź"><X size={20} /></button>
        </header>
        <nav aria-label="Rodzaj zakładu">
          {(Object.keys(KINDS) as BetKind[]).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setChosen({ race: id, picks: picks.slice(0, 1) }); }}>{KINDS[k].name}</button>
          ))}
        </nav>
        <div className="gamble-table">
          <p className="tote-next"><strong>Gonitwa {startText(id)}</strong><span>Start za <b>{leftText(-raceTime(id))}</b></span></p>
          <p className="tote-rule">{KINDS[kind].rule}.</p>
          <div className="tote-horses">
            {race.runners.map((r, i) => {
              const at = picks.indexOf(i);
              const shown = kind !== 'exact' ? oddsOf(race, kind, [i]) : picks.length && at !== 0 ? oddsOf(race, 'exact', [picks[0], i]) : null;
              return (
                <button key={i} type="button" aria-pressed={at >= 0} onClick={() => pick(i)}>
                  <Silk horse={i} />
                  <span>{r.name}</span>
                  {kind === 'exact' && at >= 0 && <em>{at + 1}.</em>}
                  {shown !== null && <b>{oddsText(shown)}</b>}
                </button>
              );
            })}
          </div>
          <button type="button" className="gamble-main" disabled={!ready || cash < chip || full} onClick={bet}>
            {cash < chip ? 'Za mało gotówki' : full ? `Limit ${zl(LIMIT)} na gonitwę` : !ready ? (kind === 'exact' ? `Wskaż ${picks.length ? 'drugiego' : 'pierwszego'} konia` : 'Wskaż konia') : `Postaw ${zl(chip)}, do wygrania ${zl(chip * odds)}`}
          </button>
          {bets.length > 0 && (
            <ul className="tote-bets" aria-label="Twoje zakłady">
              {bets.map((b) => (
                <li key={`${b.race}${b.kind}${b.picks.join()}`}>
                  <span>{betText(b)}{b.race !== id && ' (w biegu)'}</span>
                  <span>{zl(b.stake)} {oddsText(b.odds)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer>
          <span>Stawka</span>
          {venue.chips.map((c) => (
            <button key={c} type="button" className="gamble-chip" aria-pressed={chip === c} onClick={() => { setChip(c); clickSound(); }}>{c}</button>
          ))}
          <p>Grasz tylko gotówką, zakładu nie da się wycofać. Wygrana przyjdzie sama po gonitwie, nie musisz tu czekać.</p>
        </footer>
      </div>
    </div>,
    document.body
  );
};
