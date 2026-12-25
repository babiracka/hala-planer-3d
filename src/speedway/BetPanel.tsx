import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Banknote, X } from 'lucide-react';
import { useModalPanel } from '../economy/useModalPanel';
import { useWallet, zl } from '../economy/wallet';
import type { Venue } from '../gambling/places';
import { clickSound } from '../gambling/sound';
import '../gambling/gambling.css';
import { placeBet, useBet } from './bets';
import { BetLine, heatState, Helmet, useHeatClock } from './HeatCard';
import { BETS_CLOSE, heatName, heatOf, oddsOf, standing, START } from './heat';

const KINDS = [['win', 'Zwycięzca'], ['two', 'Pierwszy i drugi']] as const;
const factor = (n: number): string => n.toFixed(2).replace('.', ',');

/** The bookmaker's window at the stadium */
export const BetPanel: React.FC<{ venue: Venue; onClose: () => void }> = ({ venue, onClose }) => {
  const { cash } = useWallet();
  const { no, t } = useHeatClock();
  const bet = useBet();
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('win');
  const [stake, setStake] = useState(venue.chips[0]);
  const [chosen, setChosen] = useState<{ no: number; picks: number[] }>({ no, picks: [] });
  const panel = useModalPanel(onClose);

  const h = heatOf(no);
  const open = t < BETS_CLOSE && !bet;
  // Other riders in the next heat: the choice was for the last one
  const picks = chosen.no === no ? chosen.picks : [];
  const need = kind === 'win' ? 1 : 2;
  const pick = (g: number) => {
    clickSound();
    setChosen({ no, picks: picks.includes(g) ? picks.filter((p) => p !== g) : need === 1 ? [g] : [...picks, g].slice(-2) });
  };
  const odds = picks.length === need ? oddsOf(h, picks) : null;
  const shownOdds = (g: number): string => {
    if (need === 1) return `×${factor(oddsOf(h, [g]))}`;
    const at = picks.indexOf(g);
    if (at >= 0) return `${at + 1}. miejsce`;
    return picks.length === 1 ? `×${factor(oddsOf(h, [picks[0], g]))}` : '';
  };

  return createPortal(
    <div className="gamble-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="gamble-panel" role="dialog" aria-modal="true" aria-label={venue.name} tabIndex={-1} ref={panel}>
        <header>
          <h2>{venue.name}</h2>
          <span className="gamble-cash"><Banknote size={16} aria-label="Gotówka" /> {zl(cash)}</span>
          <button type="button" className="gamble-close" onClick={onClose} aria-label="Wyjdź"><X size={20} /></button>
        </header>
        <nav aria-label="Rodzaj zakładu" className="bet-kinds">
          {KINDS.map(([id, name]) => (
            <button key={id} type="button" aria-pressed={kind === id} disabled={!open} onClick={() => { setKind(id); setChosen({ no, picks: [] }); }}>{name}</button>
          ))}
        </nav>
        <div className="gamble-table">
          <p className="gamble-result">{heatName(no)}: {heatState(h, t)}</p>
          <div className="bet-riders">
            {(t < START ? [0, 1, 2, 3] : standing(h, t)).map((g) => (
              <button key={g} type="button" aria-pressed={picks.includes(g)} disabled={!open} onClick={() => pick(g)}>
                <Helmet gate={g} /> <span className="bet-name">{h.riders[g].name}</span> <b>{open ? shownOdds(g) : ''}</b>
              </button>
            ))}
          </div>
          {bet ? (
            <>
              <p className="bet-on">Postawione: <BetLine bet={bet} /></p>
              <button type="button" className="gamble-main" onClick={onClose}>Idź oglądać</button>
            </>
          ) : (
            <button type="button" className="gamble-main" disabled={!open || !odds || cash < stake} onClick={() => { if (placeBet(no, picks, stake)) clickSound(); }}>
              {!open ? 'Kasa zamknięta do następnego biegu' : cash < stake ? 'Za mało gotówki'
                : !odds ? (need === 1 ? 'Wybierz zwycięzcę' : `Wybierz ${picks.length ? 'drugiego' : 'pierwszego'}`)
                  : `Postaw ${zl(stake)}, do wygrania ${zl(stake * odds)}`}
            </button>
          )}
        </div>
        <footer>
          <span>Stawka</span>
          {venue.chips.map((c) => (
            <button key={c} type="button" className="gamble-chip" aria-pressed={stake === c} disabled={!open} onClick={() => { setStake(c); clickSound(); }}>{c}</button>
          ))}
          <p>Jeden zakład na bieg, tylko gotówką. Wygrana wpada do portfela na mecie, nawet gdy już odjedziesz.</p>
        </footer>
      </div>
    </div>,
    document.body
  );
};
