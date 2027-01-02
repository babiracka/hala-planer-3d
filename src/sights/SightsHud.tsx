import React, { useEffect, useRef, useState } from 'react';
import { Landmark } from 'lucide-react';
import { showCityNotice } from '../city/cityNotice';
import { earnOnce } from '../economy/once';
import { SIGHT } from '../economy/rewards';
import { isEconomyOn, zl } from '../economy/wallet';
import { isBusy } from '../phone/busy';
import type { RaceStore } from '../race/RaceStore';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { acquireUiModal, isUiModalOpen } from '../utils/uiModal';
import { isSeen, markSeen, seenCount, SIGHTS, sightNear, type Sight } from './sights';
import { clock, CLOSE, getVisit, LENGTH, setVisit, useVisit } from './visit';
import { ActSlot } from '../components/ui/ActSlot';
import '../intro/intro.css';
import './sights.css';
import { WorldAct } from '../interact/WorldAct';

const CHECK_MS = 200;
/** Slower than this one gets the offer (m/s); for a sight seen before one has to stand still */
const SLOW = 8;
const STILL = 0.5;
/** The key that started the film is still going up (s) */
const NO_SKIP = 0.5;

interface Props {
  active: boolean;
  drivingId: string | null;
  /** On foot with no car door or sofa at hand: E is theirs */
  onFoot: boolean;
  touch: boolean;
  raceStore: RaceStore;
  localPeerId: string | null;
  getLiveCarPose: MapSources['getLiveCarPose'];
}

function finish(): void {
  const v = getVisit();
  if (!v) return;
  setVisit(null);
  const { id, name } = v.sight;
  const news = !isSeen(id);
  if (news) markSeen(id);
  // Also when it was seen while the money was switched off
  earnOnce(`zabytek:${id}`, SIGHT, `Zabytek: ${name}`);
  if (news) showCityNotice(`Odkryte zabytki ${seenCount()}/${SIGHTS.length}. Model jest już na mapie`);
}

/** Offers a visit near a sight, and shows the words over its film */
export const SightsHud: React.FC<Props> = (props) => {
  const { active, touch } = props;
  const live = useRef(props);
  live.current = props;
  const pad = usePadHints();
  const visit = useVisit();
  const [offer, setOffer] = useState<Sight | null>(null);
  const [whole, setWhole] = useState(false);

  useEffect(() => {
    if (!active) { setOffer(null); return; }
    const timer = window.setInterval(() => {
      const { drivingId, onFoot, raceStore, localPeerId, getLiveCarPose } = live.current;
      const p = localPlayerPose;
      const at = (drivingId && getLiveCarPose(drivingId)) || p;
      const near = p.valid && (drivingId || onFoot) && !getVisit() && !isUiModalOpen() ? sightNear(at.x, at.z) : null;
      setOffer(near && p.speed < (isSeen(near.id) ? STILL : SLOW) && !isBusy(raceStore, localPeerId) ? near : null);
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  const start = (): void => {
    if (!offer || getVisit()) return;
    const p = localPlayerPose;
    setWhole(false);
    setVisit({ sight: offer, first: !isSeen(offer.id), from: Math.atan2(p.z - offer.z, p.x - offer.x) });
    setOffer(null);
  };
  const eActs = useInteract('sight', INTERACT.sight, active && offer ? start : null);

  const on = visit !== null;
  useEffect(() => {
    if (!on) return;
    if (!active) { finish(); return; }
    const release = acquireUiModal();
    const timer = window.setInterval(() => {
      if (clock.t >= CLOSE) setWhole(true);
      if (clock.t >= LENGTH) finish();
    }, 50);
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.code === 'KeyV') return;
      e.stopImmediatePropagation();
      if (!['Escape', 'Space', 'Enter', 'KeyE'].includes(e.code)) return;
      e.preventDefault();
      if (!e.repeat && clock.t > NO_SKIP) finish();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKey, true);
      release();
    };
  }, [on, active]);
  useEffect(() => finish, []);

  if (visit) {
    const { sight, first } = visit;
    return (
      <div className="intro-ui visit-ui">
        <i className="intro-bar" />
        <i className="intro-bar intro-bar-low" />
        <div className="visit-name" aria-live="polite">
          {first && <small>Zabytek odkryty</small>}
          <h1>{sight.name}</h1>
          {whole && first && isEconomyOn() && <b>+{zl(SIGHT)}</b>}
        </div>
        <p className="intro-line">{sight.fact}</p>
        <button type="button" className="intro-skip" onClick={finish}>Pomiń{!touch && ' (E)'}</button>
        <span className="intro-credit">© OpenStreetMap contributors · GUGiK (geoportal.gov.pl)</span>
      </div>
    );
  }
  if (!active || !offer) return null;
  return (
    <WorldAct id="sight" at={{ x: offer.x, z: offer.z }} icon={Landmark} label={isSeen(offer.id) ? 'Zwiedzaj ponownie' : 'Zwiedzaj'} title={offer.name} run={start} keyLabel="E"><ActSlot>
      <button type="button" className="sight-act" onClick={(e) => { e.currentTarget.blur(); start(); }}>
        <Landmark size={16} /> {isSeen(offer.id) ? 'Zwiedzaj ponownie' : 'Zwiedzaj'}: {offer.name}
        {!touch && eActs && <kbd>{pad ? '✚→' : 'E'}</kbd>}
      </button>
    </ActSlot></WorldAct>
  );
};

if (import.meta.env.DEV) (window as unknown as { __sights?: unknown }).__sights = { SIGHTS, clock, getVisit, setVisit, markSeen };
