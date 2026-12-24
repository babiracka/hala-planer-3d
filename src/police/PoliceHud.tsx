import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Camera, Eye, EyeOff, FileX, IdCard, Star } from 'lucide-react';
import { isInExam } from '../licence/exam';
import { useLicence } from '../licence/licence';
import { isInRound, useChameleonView } from '../chameleon/round';
import { useRace, type RaceStore } from '../race/RaceStore';
import { PAPERS, papersOf, subscribeCarDamage } from '../utils/carDamage';
import { setPoliceRacing } from './police';
import { isPoliceOn, subscribePolice } from './policeSettings';
import { getPoliceTotals, usePoliceView } from './policeStore';
import { radarRecords, RADARS } from './radars';
import { Ranking } from './Ranking';
import './police.css';

const zl = (n: number): string => `${n.toLocaleString('pl-PL')} zł`;

interface Props { active: boolean; raceStore: RaceStore; localPeerId: string | null; drivingCarId: string | null }

/** Speed limit, stars and the ways a chase can end, a speed camera's list, the ticket */
export const PoliceHud: React.FC<Props> = ({ active, raceStore, localPeerId, drivingCarId }) => {
  const { state } = useRace(raceStore);
  const driver = state?.drivers.find((d) => d.peerId === localPeerId);
  useChameleonView();
  const racing = isInRound() || !!driver && (state!.phase === 'countdown' || state!.phase === 'running') && (driver.status === 'joined' || driver.status === 'racing');
  useEffect(() => { setPoliceRacing(racing); }, [racing]);
  const view = usePoliceView();
  const on = useSyncExternalStore(subscribePolice, isPoliceOn);
  const papers = useSyncExternalStore(subscribeCarDamage, () => (drivingCarId ? papersOf(drivingCarId) : PAPERS.ok));
  const noPapers = on && papers === PAPERS.taken;
  const { taken } = useLicence();
  const noLicence = on && taken && drivingCarId !== null && !isInExam();

  const [flashing, setFlashing] = useState(0);
  const flashed = useRef(view.flash);
  useEffect(() => {
    if (flashed.current === view.flash) return;
    flashed.current = view.flash;
    setFlashing(view.flash);
  }, [view.flash]);

  if (!active) return null;
  const { card, ticket, stars } = view;
  return (
    <div className="police-hud">
      {flashing > 0 && <div key={flashing} className="police-flash" onAnimationEnd={() => setFlashing(0)} />}
      {(view.limit > 0 || stars > 0 || noPapers || noLicence) && (
        <div className={`police-bar ${stars ? 'wanted' : ''}`}>
          {view.limit > 0 && <i className={`police-limit ${view.speeding ? 'over' : ''}`} title="Ograniczenie prędkości">{view.limit}</i>}
          {noPapers && <span className="police-nopapers" title="Dowód wraca po przeglądzie"><FileX size={15} /> Brak dowodu</span>}
          {noLicence && <span className="police-nopapers" title="Zdaj egzamin w WORD, jest na mapie"><IdCard size={15} /> Brak prawa jazdy</span>}
          {stars > 0 && (
            <div className="police-wanted" role="status">
              <span className="police-stars" aria-label={`Poziom poszukiwania: ${stars} z 5`}>
                {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={20} className={n <= stars ? 'on' : ''} />)}
              </span>
              <span className="police-state">
                {view.stop > 0 ? 'Zatrzymanie' : view.seen ? <><Eye size={13} /> Widzą cię</> : <><EyeOff size={13} /> Szukają cię</>}
                <em>{zl(view.pending)}</em>
              </span>
              <span className={`police-meter ${view.stop > 0 ? 'stop' : ''}`}><b style={{ width: `${(view.stop || view.away) * 5}%` }} /></span>
            </div>
          )}
        </div>
      )}
      {ticket ? (
        <section className="police-card" role="status">
          <h3>Mandat karny</h3>
          <ul>{ticket.map((f) => <li key={f.text}><span>{f.text}</span><strong>{zl(f.amount)}</strong></li>)}</ul>
          <p className="police-sum">Razem <strong>{zl(ticket.reduce((s, f) => s + f.amount, 0))}</strong></p>
          {view.licence && <p className="police-papers">{view.licence}</p>}
          {view.papers && <p className="police-papers">{view.papers}</p>}
          <p className="police-total">Wszystkie mandaty: {zl(getPoliceTotals().fines)}. Zatrzymania: {getPoliceTotals().caught}. Ucieczki: {getPoliceTotals().escaped}.</p>
        </section>
      ) : card && (
        <section className="police-card" role="status">
          <h3><Camera size={15} /> {RADARS[card.radar].name}</h3>
          <p className={`police-speed ${card.fine ? 'over' : ''}`}>{card.kmh} <small>km/h</small>
            {(card.before === null || card.kmh > card.before) && <mark>{card.before === null ? 'Pierwszy wynik' : 'Twój rekord'}</mark>}
          </p>
          {card.fine > 0 && <p className="police-sum">Limit {card.limit} km/h. Mandat <strong>{zl(card.fine)}</strong></p>}
          <Ranking book={radarRecords} place={card.radar} />
        </section>
      )}
    </div>
  );
};
