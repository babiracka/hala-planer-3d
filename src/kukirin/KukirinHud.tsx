import React, { useEffect, useRef, useState } from 'react';
import { Ambulance, PackagePlus, Recycle } from 'lucide-react';
import { nearestScrapyard, scrapyardAt, scrapyardGoal } from '../economy/scrapyards';
import { useWallet, zl } from '../economy/wallet';
import { setGpsGoal } from '../gps/navigation';
import type { SceneObject } from '../types';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { addRider, addScooter, handOverRiders, loadOf, MAX_RIDERS, MAX_SCOOTERS, ridersPay, scootersPay, sellScooters, useLoad } from './cargo';
import { hospitalAt, hospitalGoal, nearestHospital } from './hospitals';
import { setKukirinNear } from './key';
import { findNear } from './riders';
import { ActSlot } from '../components/ui/ActSlot';
import './kukirin.css';
import { WorldAct } from '../interact/WorldAct';
import { ourPlace } from '../interact/places';

const CHECK_MS = 200;
/** Slower than this counts as standing (m/s) */
const STILL = 1;
const REACH = 2.4;
/** The car has to stand this near what is loaded into it (m) */
const CAR_REACH = 25;

type Deed = { do: 'rider' | 'scooter' | 'ward' | 'scrap'; pay: number } | { do: 'none'; text: string };
const same = (a: Deed | null, b: Deed | null): boolean =>
  a === b || (a !== null && b !== null && a.do === b.do && (a.do === 'none' ? a.text === (b as typeof a).text : a.pay === (b as typeof a).pay));

interface Props {
  active: boolean;
  driving: SceneObject | null;
  /** On foot, and not sitting anywhere */
  onFoot: boolean;
  touch: boolean;
  objects: SceneObject[];
  getLiveCarPose: MapSources['getLiveCarPose'];
}

/** Loading run-over scooter riders and their scooters into the car, and handing them over */
export const KukirinHud: React.FC<Props> = (props) => (useWallet().on && props.active ? <Hud {...props} /> : null);

const Hud: React.FC<Props> = (props) => {
  const { driving, touch } = props;
  const pad = usePadHints();
  const live = useRef(props);
  live.current = props;
  /** The car we drove last: that is where things go */
  const car = useRef<string | null>(null);
  if (driving) car.current = driving.id;
  const load = useLoad(car.current);
  const [deed, setDeed] = useState<Deed | null>(null);

  useEffect(() => {
    let before = { x: NaN, z: NaN };
    const look = (): Deed | null => {
      const now = live.current;
      if (now.driving) {
        const at = now.getLiveCarPose(now.driving.id) ?? localPlayerPose;
        const still = Math.hypot(at.x - before.x, at.z - before.z) < (STILL * CHECK_MS) / 1000;
        before = { x: at.x, z: at.z };
        const held = loadOf(now.driving.id);
        if (!still) return null;
        if (held.riders.length && hospitalAt(at.x, at.z)) return { do: 'ward', pay: ridersPay(held) };
        if (held.scooters.length && scrapyardAt(at.x, at.z)) return { do: 'scrap', pay: scootersPay(held) };
        return null;
      }
      if (!now.onFoot || localPlayerPose.mode !== 'walk') return null;
      const { x, z } = localPlayerPose;
      const found = findNear(x, z, REACH);
      if (!found) return null;
      const id = car.current;
      const at = id === null ? null : now.getLiveCarPose(id) ?? now.objects.find((o) => o.id === id);
      if (!at || Math.hypot(at.x - x, at.z - z) > CAR_REACH) return { do: 'none', text: 'Podjedź tu autem, żeby go zapakować' };
      const held = loadOf(id);
      if (found.what === 'rider' && held.riders.length >= MAX_RIDERS) return { do: 'none', text: 'Nie ma już miejsca, zawieź ich na SOR' };
      if (found.what === 'scooter' && held.scooters.length >= MAX_SCOOTERS) return { do: 'none', text: 'Nie ma już miejsca, zawieź hulajnogi na złom' };
      return { do: found.what, pay: 0 };
    };
    const timer = window.setInterval(() => {
      const next = look();
      setKukirinNear(next !== null && next.do !== 'none');
      setDeed((old) => (same(old, next) ? old : next));
    }, CHECK_MS);
    return () => { window.clearInterval(timer); setKukirinNear(false); };
  }, []);

  const act = () => {
    const id = car.current;
    if (id === null || !deed || deed.do === 'none') return;
    if (deed.do === 'ward') handOverRiders(id);
    else if (deed.do === 'scrap') sellScooters(id);
    else {
      const f = findNear(localPlayerPose.x, localPlayerPose.z, REACH);
      const fallen = f?.rider.fallen;
      if (!f || !fallen) return;
      if (f.what === 'rider' ? addRider(id, fallen.at) : addScooter(id, fallen.worth)) fallen[f.what] = null;
    }
    setKukirinNear(false);
    setDeed(null);
  };
  const press = useRef(act);
  press.current = act;
  const can = deed !== null && deed.do !== 'none';
  // Before the converters at a scrapyard: those still have the 3
  const eActs = useInteract('kukirin', INTERACT.kukirin, can ? act : null);
  useEffect(() => {
    if (!can) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Digit6' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      press.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [can]);

  const { x, z } = localPlayerPose;
  const deedText = !deed ? '' : deed.do === 'none' ? deed.text : deed.do === 'ward' ? `Oddaj na SOR za ${zl(deed.pay)}`
    : deed.do === 'scrap' ? `Sprzedaj hulajnogi (${load.scooters.length} szt.) za ${zl(deed.pay)}` : deed.do === 'rider' ? 'Zapakuj kukiriniarza' : 'Zapakuj hulajnogę';
  const deedPlace = () => {
    const me = localPlayerPose;
    const our = ourPlace();
    if (deed?.do === 'ward') return nearestHospital(our.x, our.z);
    if (deed?.do === 'scrap') return nearestScrapyard(our.x, our.z);
    const found = findNear(me.x, me.z, REACH);
    const body = found?.rider.fallen?.[found.what];
    return body ? { x: body.restX, z: body.restZ } : null;
  };
  const click = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.blur(); fn(); };
  return (
    <>
      {deed && <WorldAct id="kukirin" at={deedPlace} icon={deed.do === 'ward' ? Ambulance : deed.do === 'scrap' ? Recycle : PackagePlus} label={deedText} disabled={deed.do === 'none'} run={act} keyLabel="E">{deed.do === 'none' ? <ActSlot><p className="kuki-act kuki-hint" role="status">{deed.text}</p></ActSlot> : (
        <ActSlot>
          <button type="button" className="kuki-act" onClick={click(act)}>
            {deed.do === 'ward' ? <Ambulance size={16} /> : deed.do === 'scrap' ? <Recycle size={16} /> : <PackagePlus size={16} />}
            {deedText}
            {!touch && <kbd>{pad ? '✚→' : eActs ? 'E' : '6'}</kbd>}
          </button>
        </ActSlot>
      )}</WorldAct>}
      {(load.riders.length > 0 || load.scooters.length > 0) && (
        <ActSlot own>
          <div className="kuki-load" role="group" aria-label="W bagażniku">
            {load.riders.length > 0 && (
              <button type="button" onClick={click(() => setGpsGoal(hospitalGoal(nearestHospital(x, z))))} title="Prowadź na najbliższy SOR">
                <Ambulance size={15} /> Kukiriniarze {load.riders.length}/{MAX_RIDERS}
              </button>
            )}
            {load.scooters.length > 0 && (
              <button type="button" onClick={click(() => setGpsGoal(scrapyardGoal(nearestScrapyard(x, z))))} title="Prowadź na najbliższy skup złomu">
                <Recycle size={15} /> Hulajnogi {load.scooters.length}/{MAX_SCOOTERS}
              </button>
            )}
          </div>
        </ActSlot>
      )}
    </>
  );
};
