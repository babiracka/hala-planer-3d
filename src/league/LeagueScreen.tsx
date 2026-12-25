import React, { useEffect, useState } from 'react';
import { CarFront, Gauge, Mountain, RefreshCw, Rocket, Timer, type LucideIcon } from 'lucide-react';
import { useWallet, zl } from '../economy/wallet';
import type { PhoneContext } from '../phone/modes';
import { challengeName, KIND_NAMES, resultText } from './challenges';
import { syncLeague, useLeague, type Trouble } from './league';
import { placeIn, PRIZES, splitId, type Kind, type LeagueView } from './rules';
import { wayTo } from './ways';
import './league.css';

const ICONS: Record<Kind, LucideIcon> = { lap: Timer, kart: CarFront, jump: Rocket, zone: Gauge, stage: Mountain };
const TROUBLES: Record<Trouble, string> = {
  none: 'Liga działa tylko w grze z kontami.',
  offline: 'Serwer nie odpowiada. Wyniki czekają i wyślą się same.',
  old: 'Liga ruszy po aktualizacji serwera. Wyniki czekają i wyślą się same.',
};

function leftText(ms: number): string {
  const hours = Math.max(0, Math.floor(ms / 3_600_000));
  const days = Math.floor(hours / 24);
  if (days) return `${days} ${days === 1 ? 'dzień' : 'dni'} ${hours % 24} h`;
  return hours ? `${hours} h` : 'mniej niż godzina';
}

/** The league of the week on the phone: who leads, and the five challenges with the way to each */
export const LeagueScreen: React.FC<{ context: PhoneContext; go: (fn: () => void) => void }> = ({ context, go }) => {
  const { view, trouble } = useLeague();
  const [open, setOpen] = useState<string | null>(null);
  const wallet = useWallet();
  useEffect(() => { void syncLeague(); }, []);
  return (
    <div className="phone-list league">
      {trouble && (
        <p className="league-note" role="status">
          {TROUBLES[trouble]}
          {trouble !== 'none' && <button type="button" onClick={() => void syncLeague()} aria-label="Spróbuj ponownie"><RefreshCw size={16} /></button>}
        </p>
      )}
      {!view ? !trouble && <p className="league-note" role="status">Wczytuję tabelę…</p> : (
        <>
          <p className="league-note">Do końca: {leftText(view.endsAt - Date.now())}. Dowolne auto, liczy się najlepszy wynik.</p>
          {view.rows.length ? (
            <ol className="league-table">
              {view.rows.map((r) => (
                <li key={r.nick} className={r.nick === view.you ? 'me' : ''}>
                  <b>{r.place}.</b><span className={view.champions.includes(r.nick) ? 'champion' : ''}>{r.nick}</span><strong>{r.points} pkt</strong>
                </li>
              ))}
            </ol>
          ) : <p className="league-note">Nikt jeszcze nie ma wyniku. Pierwszy przejazd daje prowadzenie.</p>}
          {view.challenges.map((id) => <Challenge key={id} id={id} view={view} open={open === id} onOpen={() => setOpen(open === id ? null : id)} context={context} go={go} />)}
          <p className="league-note">
            {wallet.on && `Podium: ${PRIZES.map(zl).join(', ')}. `}Zwycięzca ma przez tydzień złoty nick. Rozstrzygnięcie w poniedziałek w południe.
          </p>
        </>
      )}
    </div>
  );
};

const Challenge: React.FC<{ id: string; view: LeagueView; open: boolean; onOpen: () => void; context: PhoneContext; go: (fn: () => void) => void }> = ({ id, view, open, onOpen, context, go }) => {
  const { kind } = splitId(id);
  const Icon = ICONS[kind];
  const name = challengeName(id);
  if (!Icon || !name) return null;
  const results = view.rows.filter((r) => id in r.results).map((r) => ({ nick: r.nick, value: r.results[id] }))
    .map((r, _, all) => ({ ...r, place: placeIn(all, id, r.value) })).sort((a, b) => a.place - b.place);
  const me = results.find((r) => r.nick === view.you);
  const way = wayTo(id, context);
  return (
    <article>
      <Icon size={20} aria-hidden />
      <h3>{KIND_NAMES[kind]}: {name}</h3>
      <small>{me ? `${resultText(id, me.value)} · ${me.place}. miejsce` : 'brak Twojego wyniku'}</small>
      {way && !way.blocked && <button type="button" onClick={() => go(way.run)}>{way.button}</button>}
      {way?.blocked && <p>{way.blocked}</p>}
      {results.length > 0 && <button type="button" className="league-more" aria-expanded={open} onClick={onOpen}>{open ? 'Zwiń wyniki' : `Wyniki (${results.length})`}</button>}
      {open && (
        <ol className="league-table">
          {results.map((r) => <li key={r.nick} className={r === me ? 'me' : ''}><b>{r.place}.</b><span>{r.nick}</span><strong>{resultText(id, r.value)}</strong></li>)}
        </ol>
      )}
    </article>
  );
};
