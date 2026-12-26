import React, { useEffect } from 'react';
import { Camera, Car, TramFront, X } from 'lucide-react';
import { zl } from '../economy/wallet';
import { useRace, type RaceStore } from '../race/RaceStore';
import { ZoneStars } from '../speedzone/ZoneHud';
import { useMoving } from '../moving/moving';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { isUiModalOpen } from '../utils/uiModal';
import { pressTram, setTramBlocked } from './tramRun';
import { useTramView, type TramResult } from './tramStore';
import { ActSlot } from '../components/ui/ActSlot';
import './tram.css';

const metres = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`);
const seconds = (s: number): string => `${Math.abs(s).toFixed(1).replace('.', ',')} s`;
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function outcome({ margin, won }: TramResult): string {
  if (margin === null) return 'Tramwaj był pierwszy';
  return won ? `${seconds(margin)} przed tramwajem` : `${seconds(margin)} za tramwajem`;
}

interface Props { active: boolean; raceStore: RaceStore; localPeerId: string | null }

/** The offer at a tram stop, the race, and what the tram's driver has to say about it */
export const TramHud: React.FC<Props> = ({ active, raceStore, localPeerId }) => {
  const { offer, waiting, run, result } = useTramView();
  const padHints = usePadHints();
  const { state } = useRace(raceStore);
  const driver = state?.drivers.find((d) => d.peerId === localPeerId);
  const racing = !!driver && (state!.phase === 'countdown' || state!.phase === 'running') && (driver.status === 'joined' || driver.status === 'racing');
  // Moving furniture has the same key, and so does its bill. A friend's job does not end a race under way
  const { job, result: bill } = useMoving();
  const moving = (job !== null || bill !== null) && run === null;
  useEffect(() => { setTramBlocked(racing || moving); }, [racing, moving]);

  const usable = active && (offer !== null || run !== null);
  useEffect(() => {
    if (!usable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Digit5' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      pressTram();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [usable]);

  // Giving up stays with 5
  const eStarts = useInteract('tram', INTERACT.tram, active && offer && !waiting && !run ? pressTram : null);

  if (!active) return null;
  const press = (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.blur(); pressTram(); };
  const giveUp = (
    <button type="button" className="tram-quit" onClick={press} aria-label="Zrezygnuj z wyścigu"><X size={15} /><kbd>5</kbd></button>
  );

  if (run) {
    return (
      <section className="zone-hud tram-hud" aria-label="Wyścig z tramwajem">
        <h3><TramFront size={15} /> Meta: {run.to}{giveUp}</h3>
        <div className="tram-lane mine"><Car size={16} aria-label="Ty" /><i><b style={{ width: `${run.mineDone}%` }} /></i><span>{metres(run.mine)}</span></div>
        <div className="tram-lane"><TramFront size={16} aria-label="Tramwaj" /><i><b style={{ width: `${run.tramDone}%` }} /></i><span>{metres(run.tram)}</span></div>
        <p>
          <strong className={run.leading ? 'ahead' : 'behind'}>{run.leading ? 'Prowadzisz' : 'Prowadzi tramwaj'}</strong>
          {run.radar > 0 ? <mark className="tram-radar"><Camera size={13} /> {run.radar} km/h</mark>
            : run.penalty > 0 ? <span className="behind">Kary: +{run.penalty} s</span>
              : run.ahead > 0 ? <span>Fory: {run.ahead} s</span> : <span>Bez kar</span>}
        </p>
      </section>
    );
  }
  if (offer && waiting) {
    return (
      <section className="zone-hud tram-hud" aria-label="Wyścig z tramwajem">
        <h3><TramFront size={15} /> Meta: {offer.to}{giveUp}</h3>
        <div className="zone-now"><strong>{clock(offer.leaves)}<small>do odjazdu</small></strong></div>
        <p>Zaczekaj przy przystanku. Czerwone światło i fotoradar dodają karne sekundy.</p>
      </section>
    );
  }
  return (
    <>
      {offer && (
        <ActSlot>
          <button type="button" className="travel-hint tram-offer" onClick={press}>
            <i className="travel-icon"><TramFront size={15} /></i>
            <span>
              <strong>Wyścig z tramwajem, odjazd za {clock(offer.leaves)}</strong>
              {offer.to}, {metres(offer.road)}{offer.ahead > 0 && `, fory ${offer.ahead} s`}{offer.best !== null && `. Rekord: ${seconds(offer.best)} przewagi`}
            </span>
            {offer.stars > 0 && <ZoneStars stars={offer.stars} size={14} />}
            <kbd>{padHints ? 'L3' : eStarts ? 'E' : '5'}</kbd>
          </button>
        </ActSlot>
      )}
      {result && (
        <section className="zone-hud tram-hud" role="status">
          <h3><TramFront size={15} /> {result.won ? 'Wygrana z tramwajem' : 'Tramwaj górą'}</h3>
          <div className="zone-now"><strong className="tram-outcome">{outcome(result)}</strong>{result.won && <ZoneStars stars={result.stars} size={24} />}</div>
          <p>
            <span>{result.penalty > 0 ? `W tym kary: ${result.penalty} s` : 'Bez kar'}</span>
            {result.won && <span>{result.before === null || result.margin! > result.before ? <mark>{result.before === null ? 'Pierwszy wynik' : 'Twój rekord'}</mark> : `Rekord: ${seconds(result.before)}`}</span>}
            {result.prize > 0 && <span>+{zl(result.prize)}</span>}
          </p>
          <blockquote>„{result.quote.replace(/[„”]/g, '')}”<cite>motorniczy</cite></blockquote>
        </section>
      )}
    </>
  );
};
