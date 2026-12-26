import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Camera, CarFront, Eye, EyeOff, FileX, IdCard, Star } from 'lucide-react';
import { isInExam } from '../licence/exam';
import { useLicence } from '../licence/licence';
import { isInRound, useChameleonView } from '../chameleon/round';
import { useRace, type RaceStore } from '../race/RaceStore';
import { CATALOG, type SceneObject } from '../types';
import { PAPERS, papersOf, subscribeCarDamage } from '../utils/carDamage';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { isTyping, isUiModalOpen } from '../utils/uiModal';
import { ageMemory, describe, noteColor, reasonOf, useWanted, useWatched } from './memory';
import { answerPolice, setPoliceRacing } from './police';
import { isPoliceOn, subscribePolice } from './policeSettings';
import { getPoliceTotals, usePoliceView } from './policeStore';
import { radarRecords, RADARS } from './radars';
import { Ranking } from './Ranking';
import { CHARM_CHANCE } from './talk';
import './police.css';

const zl = (n: number): string => `${n.toLocaleString('pl-PL')} zł`;

interface Props { active: boolean; raceStore: RaceStore; localPeerId: string | null; drivingCar: SceneObject | null }

/** Speed limit, stars and the ways a chase can end, a speed camera's list, the ticket */
export const PoliceHud: React.FC<Props> = ({ active, raceStore, localPeerId, drivingCar }) => {
  const drivingCarId = drivingCar?.id ?? null;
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

  const wanted = useWanted(drivingCar);
  const watched = useWatched();
  useEffect(() => { if (watched && drivingCar) noteColor(drivingCar); }, [watched, drivingCar]);
  const car = useRef(drivingCar);
  car.current = drivingCar;
  useEffect(() => {
    if (!active || !watched) return;
    const timer = window.setInterval(() => ageMemory(car.current), 1000);
    return () => window.clearInterval(timer);
  }, [active, watched]);

  const [flashing, setFlashing] = useState(0);
  const flashed = useRef(view.flash);
  useEffect(() => {
    if (flashed.current === view.flash) return;
    flashed.current = view.flash;
    setFlashing(view.flash);
  }, [view.flash]);

  const { talk } = view;
  const keys = usePadHints() ? ['✚↑', '✚→', '✚↓', '✚←'] : ['1', '2', '3', '4'];
  useEffect(() => {
    if (!active || !talk) return;
    const onKey = (e: KeyboardEvent): void => {
      const choice = (['excuse', 'excuse', 'bribe', 'fine'] as const)[['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code)];
      // Nor from under the map or the phone
      if (!choice || isTyping(e.target) || isUiModalOpen()) return;
      // The same keys do other things in a car
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) answerPolice(choice);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, talk]);
  useInteract('police', INTERACT.police, active && talk ? () => {} : null);

  if (!active) return null;
  const { card, ticket, stars } = view;
  const lookout = watched && !racing && !stars && !ticket && (wanted !== null || view.stare > 0);
  return (
    <div className="police-hud">
      {flashing > 0 && <div key={flashing} className="police-flash" onAnimationEnd={() => setFlashing(0)} />}
      {(view.limit > 0 || stars > 0 || noPapers || noLicence || lookout) && (
        <div className={`police-bar ${stars ? 'wanted' : ''}`}>
          {view.limit > 0 && <i className={`police-limit ${view.speeding ? 'over' : ''}`} title="Ograniczenie prędkości">{view.limit}</i>}
          {noPapers && <span className="police-nopapers" title="Dowód wraca po przeglądzie"><FileX size={15} /> Brak dowodu</span>}
          {noLicence && <span className="police-nopapers" title="Zdaj egzamin w WORD, jest na mapie"><IdCard size={15} /> Brak prawa jazdy</span>}
          {lookout && (
            <div className={`police-lookout ${view.stare ? 'stare' : ''}`} role="status">
              {view.stare > 0 ? (
                <>
                  <strong><Eye size={14} /> Patrol ci się przygląda</strong>
                  <span className="police-meter stop"><b style={{ width: `${view.stare * 5}%` }} /></span>
                  <small>Odjedź albo skręć</small>
                </>
              ) : wanted && (
                <>
                  <strong><CarFront size={14} /> Auto poszukiwane <em>{Math.ceil(wanted.left / 60)} min</em></strong>
                  <small>{CATALOG[wanted.kind].shortName}, {describe(wanted)}</small>
                  <small>{reasonOf(wanted)}{wanted.place && ` · ${wanted.place}`}</small>
                </>
              )}
            </div>
          )}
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
      {talk ? (
        <section className="police-talk" role="dialog" aria-label="Rozmowa z policją">
          <p><strong>Policjant:</strong> {talk.hello}</p>
          <span className="police-meter stop"><b /></span>
          {talk.excuses.map((line, i) => (
            <button key={line} type="button" onClick={() => answerPolice('excuse')}><kbd>{keys[i]}</kbd> „{line}” <em>Charyzma {CHARM_CHANCE * 100}%</em></button>
          ))}
          <button type="button" disabled={!talk.bribe} onClick={() => answerPolice('bribe')}>
            <kbd>{keys[2]}</kbd> {talk.bribe ? <>Daj {zl(talk.bribe.price)} łapówki, wpadka to areszt <em>Szansa {Math.round(talk.bribe.chance * 100)}%</em></> : 'Za mało gotówki na łapówkę'}
          </button>
          <button type="button" onClick={() => answerPolice('fine')}><kbd>{keys[3]}</kbd> Przyjmij mandat <em>{zl(talk.fine)}</em></button>
        </section>
      ) : ticket ? (
        <section className="police-card" role="status">
          <h3>Mandat karny</h3>
          <ul>{ticket.map((f) => <li key={f.text}><span>{f.text}</span><strong>{zl(f.amount)}</strong></li>)}</ul>
          <p className="police-sum">Razem <strong>{zl(ticket.reduce((s, f) => s + f.amount, 0))}</strong></p>
          {view.paid && <p>Zapłacono gotówką. Szerokiej drogi</p>}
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
