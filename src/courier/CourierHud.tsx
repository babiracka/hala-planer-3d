import React, { useEffect, useRef, useState } from 'react';
import { Package, X } from 'lucide-react';
import { isInRound } from '../chameleon/round';
import { useWallet, zl } from '../economy/wallet';
import { setGpsGoal } from '../gps/navigation';
import { isKukirinNear } from '../kukirin/key';
import { isInExam } from '../licence/exam';
import { getPoliceView } from '../police/policeStore';
import type { SceneObject } from '../types';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { courierGoal, dropRun, getCourier, handOver, payNow, secondsLeft, takeGoods, target, useCourier } from './courier';
import { setCourierNear } from './key';
import { ActSlot } from '../components/ui/ActSlot';
import './courier.css';
import { WorldAct } from '../interact/WorldAct';

const CHECK_MS = 200;
/** Slower than this counts as standing (m/s) */
const STILL = 1;
/** From the stop: they walk up to a car, and it need not stand right at the kerb (m) */
const REACH = 16;

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

interface Props {
  active: boolean;
  driving: SceneObject | null;
  /** On foot, and not sitting anywhere */
  onFoot: boolean;
  touch: boolean;
  getLiveCarPose: MapSources['getLiveCarPose'];
}

/** Taking the goods in Nadodrze, the way to the next customer and handing over */
export const CourierHud: React.FC<Props> = (props) => (useWallet().on && props.active ? <Hud {...props} /> : null);

const Hud: React.FC<Props> = (props) => {
  const { touch } = props;
  const pad = usePadHints();
  const { run } = useCourier();
  const live = useRef(props);
  live.current = props;
  /** 'go': we can deal here; 'police': not with them after us */
  const [spot, setSpot] = useState<'go' | 'police' | null>(null);
  const [left, setLeft] = useState(0);

  useEffect(() => {
    let before = { x: NaN, z: NaN };
    const timer = window.setInterval(() => {
      const { driving, onFoot, getLiveCarPose } = live.current;
      const at = (driving && getLiveCarPose(driving.id)) || localPlayerPose;
      const still = Math.hypot(at.x - before.x, at.z - before.z) < (STILL * CHECK_MS) / 1000;
      before = { x: at.x, z: at.z };
      const to = target();
      const here = (driving || (onFoot && localPlayerPose.mode === 'walk')) && Math.hypot(to.x - at.x, to.z - at.z) < REACH
        && (still || !driving) && !isInExam() && !isInRound();
      const next = !here ? null : getPoliceView().stars > 0 ? 'police' : 'go';
      setCourierNear(next === 'go');
      setSpot(next);
      const now = getCourier().run;
      setLeft(now ? secondsLeft(now) : 0);
    }, CHECK_MS);
    return () => { window.clearInterval(timer); setCourierNear(false); };
  }, []);

  const act = () => {
    if (getCourier().run) handOver();
    else takeGoods();
    setCourierNear(false);
    setSpot(null);
  };
  const press = useRef(act);
  press.current = act;
  const can = spot === 'go';
  const eActs = useInteract('courier', INTERACT.courier, can ? act : null);
  useEffect(() => {
    if (!can) return;
    const onKey = (e: KeyboardEvent) => {
      // The scooter riders have the same key: what lies right at our feet goes first
      if (e.code !== 'Digit6' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen() || isKukirinNear()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      press.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [can]);

  const fear = run ? 'Zgub policję, klient nie wyjdzie' : 'Zgub policję, handlarz nie gada';
  const offer = run ? `Oddaj mefedron za ${zl(payNow(run))}` : 'Weź mefedron do rozwiezienia';
  const click = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.blur(); fn(); };
  return (
    <>
      {spot === 'police' && <WorldAct id="courier" at={target} icon={Package} label={fear} disabled><ActSlot><p className="courier-act courier-hint" role="status">{fear}</p></ActSlot></WorldAct>}
      {can && (
        <WorldAct id="courier" at={target} icon={Package} label={offer} run={act} keyLabel="E"><ActSlot>
          <button type="button" className="courier-act" onClick={click(act)}>
            <Package size={16} />
            {offer}
            {!touch && <kbd>{pad ? '✚→' : eActs ? 'E' : '6'}</kbd>}
          </button>
        </ActSlot></WorldAct>
      )}
      {run && (
        <ActSlot own>
          <div className="courier-run" role="group" aria-label="Kurs z Nadodrza">
            <button type="button" onClick={click(() => setGpsGoal(courierGoal()))} title="Prowadź do klienta">
              <Package size={15} /> {run.at + 1}/{run.drops.length} {target().name}
              <b className={left ? '' : 'late'}>{left ? clock(left) : 'po czasie, pół stawki'}</b>
            </button>
            <button type="button" onClick={click(dropRun)} aria-label="Wyrzuć towar" title="Wyrzuć towar"><X size={15} /></button>
          </div>
        </ActSlot>
      )}
    </>
  );
};
