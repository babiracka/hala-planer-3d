import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Hand, List, Wrench } from 'lucide-react';
import { AimBar, type AimBarHandle } from '../barn/AimBar';
import { ENGINE_IN, isWreck } from '../barn/wreck';
import { isInRound, useChameleonView } from '../chameleon/round';
import { showCityNotice } from '../city/cityNotice';
import { pay } from '../economy/wallet';
import { useHoodOpen } from '../engineBay/hood';
import { isOfferUp } from '../events/offerKey';
import { changeJobPart, isCustomerCar, mechanicParts } from '../mechanic/jobs';
import { CATALOG, type SceneObject } from '../types';
import { getCarDamage, PartStatus, setCarDamageStatus } from '../utils/carDamage';
import { INTERACT, useInteract } from '../utils/interact';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { PANELS } from './anchors';
import { onPartChange, tellHeld, tellPart } from './net';
import { isSuspensionPart, PART_INFO, partAt, type CarPart } from './partList';
import { PartsPanel } from './PartsPanel';
import { playClank, playDone, playRatchet, playSlip, playTorque } from './sound';
import { boltsOf, engineProgress, isOff, isWheel, lidOf, nextPart, stateOf, whyNotFit, whyNotTake, withPart, workLeft } from './state';
import { aimPlace, getBench, noteDriven, samePart, setBench, useBench } from './store';
import { ActSlot } from '../components/ui/ActSlot';
import './assembly.css';
import { WorldAct } from '../interact/WorldAct';

/** A loose part shakes off only on the move (m/s) */
const SHAKE_SPEED = 3;
/** Per second, for a part held by no bolt at all */
const SHAKE_OFF = 0.08;
const upper = (s: string): string => s[0].toUpperCase() + s.slice(1);
/** Is this place on the floor under a parked car? */
function isUnder(car: SceneObject, x: number, z: number): boolean {
  const { category, width, length } = CATALOG[car.kind];
  if (category !== 'car') return false;
  const [dx, dz, sin, cos] = [x - car.x, z - car.z, Math.sin(car.rotationY), Math.cos(car.rotationY)];
  return Math.abs(dx * cos - dz * sin) < width / 2 + 0.1 && Math.abs(dx * sin + dz * cos) < length / 2 + 0.1;
}
const cm = (v: number): number => Math.round(v * 100) / 100;
const whyNotTurn = (car: SceneObject, part: CarPart, dir: 1 | -1): string | null => {
  if (dir < 0) return whyNotTake(car, part);
  return isCustomerCar(car.id) || isSuspensionPart(part) || isWheel(part) ? whyNotFit(car, part) : null;
};

interface Props {
  active: boolean;
  ready: () => boolean;
  driving: SceneObject | null;
  onFoot: boolean;
  touch: boolean;
  objects: SceneObject[];
  /** Somebody else sits in it */
  isUsed: (carId: string) => boolean;
  getLiveCarPose: MapSources['getLiveCarPose'];
  editObjects: (edit: (prev: SceneObject[]) => SceneObject[]) => SceneObject[];
}

/** Taking cars apart and putting them together: the spanner, the bolts, what is missing, and what falls off on the road */
export const AssemblyHud: React.FC<Props> = (props) => {
  const { touch, objects, editObjects } = props;
  useChameleonView();
  const active = props.active && props.onFoot && !isInRound();
  const bench = useBench();
  const { wrench, held, aim, job } = bench;
  const [list, setList] = useState(false);
  const bar = useRef<AimBarHandle>(null);
  /** Two bolts at once: said under the bar until the next one */
  const [perfect, setPerfect] = useState(false);
  // What can be reached depends on it (state.ts)
  useHoodOpen(bench.carId ?? '');
  const live = useRef(props);
  live.current = props;

  const near = bench.carId ? objects.find((o) => o.id === bench.carId) : undefined;
  const car = near && !props.isUsed(near.id) ? near : undefined;
  const onlyParts = car ? mechanicParts(car.id) : undefined;
  const canWork = (part: CarPart): boolean => !onlyParts || onlyParts.includes(part);

  /** In the layout here; what the others are told goes separately (net.ts) */
  const put = useCallback((carId: string, part: CarPart, bolts: number, x: number, z: number): SceneObject | undefined => {
    const before = editObjects((prev) => prev).find((o) => o.id === carId);
    if (!before) return undefined;
    const after = withPart(before, part, bolts, x, z);
    if (after === before) return undefined;
    editObjects((prev) => prev.map((o) => (o.id === carId ? after : o)));
    const panels = PANELS[part];
    if (panels && bolts >= 0 && isOff(before, part)) {
      // Lost in a crash after it had come off: it is back on now
      const status = getCarDamage(carId, before.kind).status.map((s, i) => (panels.includes(i) ? PartStatus.Attached : s));
      setCarDamageStatus(carId, before.kind, status);
    }
    if (isWreck(before) && after.barn?.step === ENGINE_IN) { showCityNotice('Silnik złożony! Maska wraca na miejsce'); playDone(); }
    else if (engineProgress(before) && !engineProgress(after)) { showCityNotice(isOff(after, lidOf(after)) ? `Silnik złożony! Jeszcze ${PART_INFO[lidOf(after)].name} i można odpalać` : 'Silnik złożony!'); playDone(); }
    return after;
  }, [editObjects]);
  const change = useCallback((carId: string, part: CarPart, bolts: number, x = 0, z = 0): void => {
    if (isCustomerCar(carId)) return changeJobPart(carId, part, bolts, cm(x), cm(z));
    const after = put(carId, part, bolts, cm(x), cm(z));
    if (after) tellPart(after, part, bolts, cm(x), cm(z));
  }, [put]);
  useEffect(() => {
    onPartChange((carId, part, bolts, x, z) => { if (live.current.ready()) put(carId, part, bolts, x, z); });
    return () => onPartChange(() => {});
  }, [put]);

  const drop = useCallback((): void => {
    const { held: had } = getBench();
    if (!had) return;
    const { x, z, fx, fz } = localPlayerPose;
    const flat = Math.hypot(fx, fz) || 1;
    const [ax, az] = [x + (fx / flat) * 0.9, z + (fz / flat) * 0.9];
    // Facing the car it would end up under it: at our feet then
    const under = live.current.objects.some((o) => isUnder(o, ax, az));
    change(had.carId, had.part, -1, under ? x : ax, under ? z : az);
    setBench({ held: null });
    if (!isCustomerCar(had.carId)) tellHeld(null, true);
    playClank();
  }, [change]);
  const take = useCallback((carId: string, part: CarPart): void => {
    drop();
    setBench({ held: { carId, part }, job: null, taking: false });
    if (!isCustomerCar(carId)) tellHeld({ carId, part }, true);
  }, [drop]);
  const fit = (): void => {
    if (!held || !car || held.carId !== car.id) return;
    const why = whyNotFit(car, held.part);
    if (why) return showCityNotice(why);
    change(car.id, held.part, 0);
    setBench({ held: null, job: { ...held, dir: 1 } });
    if (!isCustomerCar(held.carId)) tellHeld(null, true);
    playClank();
    setPerfect(false);
  };
  const turn = (part: CarPart, dir: 1 | -1): void => {
    if (!car || !canWork(part)) return;
    const why = whyNotTurn(car, part, dir);
    if (why) return showCityNotice(why);
    drop();
    setPerfect(false);
    setBench({ job: { carId: car.id, part, dir } });
  };
  /** One bolt of the job */
  const bolt = (): void => {
    if (!job || !car || car.id !== job.carId) return;
    const why = whyNotTurn(car, job.part, job.dir);
    if (why) { setBench({ job: null }); return showCityNotice(why); }
    const all = PART_INFO[job.part].bolts;
    const hit = job.dir > 0 ? bar.current?.hit() ?? 0 : 1;
    if (!hit) { setPerfect(false); return playSlip(); }
    const bolts = Math.min(all, boltsOf(car, job.part) + job.dir * hit);
    setPerfect(hit === 2);
    if (job.dir > 0 && bolts === all) playTorque(); else playRatchet(bolts / all);
    if (bolts > 0) {
      change(car.id, job.part, bolts);
      if (bolts >= all) setBench({ job: null });
      return;
    }
    change(car.id, job.part, -1, localPlayerPose.x, localPlayerPose.z);
    take(car.id, job.part);
    setBench({ taking: true });
    playClank();
  };

  // Put down by leaving, or taken over by somebody else
  useEffect(() => {
    if (active) return;
    drop();
    setBench({ wrench: false, job: null });
    setList(false);
  }, [active, drop]);
  useEffect(() => {
    if (job && (!car || car.id !== job.carId || isOff(car, job.part) || whyNotTurn(car, job.part, job.dir))) setBench({ job: null });
    if (held) {
      const owner = objects.find((o) => o.id === held.carId);
      if (!owner || !isOff(owner, held.part)) {
        setBench({ held: null });
        if (!isCustomerCar(held.carId)) tellHeld(null, true);
      }
    }
    if (list && !car) setList(false);
  }, [job, held, car, objects, list]);
  useEffect(() => {
    if (!held || isCustomerCar(held.carId)) return;
    const timer = window.setInterval(() => {
      if (getBench().held === held) tellHeld(held);
    }, 500);
    return () => window.clearInterval(timer);
  }, [held]);

  // The car we drive: what it lacks, and what shakes off
  const drivenId = props.driving?.id;
  const driven = drivenId ? objects.find((o) => o.id === drivenId) ?? null : null;
  useEffect(() => { noteDriven(driven); return () => noteDriven(null); }, [driven]);
  const shaky = driven?.parts?.some((e) => e[1] >= 0) ?? false;
  useEffect(() => {
    if (!drivenId || !shaky) return;
    let last = live.current.getLiveCarPose(drivenId);
    const timer = window.setInterval(() => {
      const at = live.current.getLiveCarPose(drivenId);
      const self = live.current.objects.find((o) => o.id === drivenId);
      const speed = at && last ? Math.hypot(at.x - last.x, at.z - last.z) : 0;
      last = at;
      if (!at || !self?.parts || speed < SHAKE_SPEED) return;
      for (const [n, bolts] of self.parts) {
        const part = partAt(n);
        if (bolts < 0 || !part || whyNotTake(self, part, true)) continue;
        if (Math.random() > SHAKE_OFF * (1 - bolts / PART_INFO[part].bolts)) continue;
        change(drivenId, part, -1, at.x, at.z);
        showCityNotice(`Odpada: ${PART_INFO[part].name}! Śruby były luźne`);
        return;
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [drivenId, shaky, change]);

  let act: { text: string; run: () => void } | null = null;
  if (active && props.ready()) {
    if (job) act = { text: `${job.dir > 0 ? 'Dokręć' : 'Odkręć'} ${PART_INFO[job.part].what}`, run: bolt };
    else if (held) act = aim && car && samePart(aim, held) && !whyNotFit(car, held.part) ? { text: `Załóż ${PART_INFO[held.part].what}`, run: fit } : null;
    else if (aim?.floor) act = { text: `Podnieś ${PART_INFO[aim.part].what}`, run: () => take(aim.carId, aim.part) };
    else if (aim && car && wrench && canWork(aim.part) && !isOff(car, aim.part)) {
      const dir = stateOf(car, aim.part) ? 1 : -1;
      act = { text: `${dir > 0 ? 'Dokręć' : 'Odkręć'} ${PART_INFO[aim.part].what}`, run: () => turn(aim.part, dir) };
    }
  }
  const eActs = useInteract('assembly', job ? INTERACT.bolt : INTERACT.wrench, act && !list ? act.run : null);
  const why = held ? (car && aim ? whyNotFit(car, held.part) : null)
    : car && aim && canWork(aim.part) && !aim.floor && !job ? whyNotTurn(car, aim.part, stateOf(car, aim.part) ? 1 : -1) : null;

  const toggle = (): void => {
    if (job) return setBench({ job: null });
    if (held) return drop();
    if (wrench) { setBench({ wrench: false }); setList(false); } else if (car) setBench({ wrench: true });
  };
  const keys = useRef({ toggle, list: () => {} });
  keys.current = { toggle, list: () => { if (wrench && car) setList(true); } };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.code !== 'Digit8' && e.code !== 'Digit9') || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      // An event that asks for an answer has these two keys first
      if (isOfferUp()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      if (e.code === 'Digit8') keys.current.toggle();
      else keys.current.list();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  if (!active) return null;
  const left = car?.parts && wrench ? workLeft(car, false) : null;
  const engine = car && wrench ? engineProgress(car) : null;
  const next = engine && car && !held && !job ? nextPart(car, bench.taking) : null;
  const click = (run: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.blur(); run(); };
  if (!act && !wrench && !car) return null;
  return (
    <>
      <ActSlot own>
        <div className="asm">
          {/* With the hands full only what is needed: the part is in the middle of the screen */}
          {!job && !held && (engine || left?.off || left?.loose) && (
            <div className="asm-left" role="status">
              {engine && (
                <>
                  <span><b>Silnik {engine.done}/{engine.all}</b>{next && ` Następne: ${PART_INFO[next].name}${isOff(car!, next) ? '' : ' (luźne śruby)'}`}</span>
                  <i><u style={{ width: `${(engine.done / engine.all) * 100}%` }} /></i>
                </>
              )}
              {left?.off && <span><b>Brakuje:</b> {left.off}</span>}
              {left?.loose && <span className="loose"><b>Luźne:</b> {left.loose}</span>}
            </div>
          )}
          {why && <p className="asm-why" role="status">{why}</p>}
          {job && car && (
            <div className="asm-job">
              {job.dir > 0 ? <AimBar key={job.part} ref={bar} best /> : (
                <div className="barn-bar"><span style={{ left: 0, width: `${(1 - boltsOf(car, job.part) / PART_INFO[job.part].bolts) * 100}%` }} /></div>
              )}
              <small>{job.dir > 0 ? `${perfect ? 'Idealnie, dwie śruby naraz!' : 'Traf w zielone. Sam środek dokręca dwie śruby.'} Śruby ${boltsOf(car, job.part)}/${PART_INFO[job.part].bolts}` : `Naciskaj, aż puszczą wszystkie śruby. Zostało ${boltsOf(car, job.part)}`}</small>
            </div>
          )}
          <div className="asm-row">
            {act && (
              <WorldAct id="assembly" at={job ? null : aimPlace} icon={aim?.floor ? Hand : Wrench} label={act.text} run={act.run} keyLabel="E"><button type="button" className="asm-act" onClick={click(act.run)}>
                {act.text}{!touch && eActs && <kbd>E</kbd>}
              </button></WorldAct>
            )}
            {(wrench || car || held) && (
              <button type="button" onClick={click(toggle)}>
                <Wrench size={16} /> {job ? 'Przerwij' : held ? 'Odłóż część' : wrench ? 'Odłóż klucz' : 'Weź klucz'}{!touch && <kbd>8</kbd>}
              </button>
            )}
            {wrench && car && (
              <button type="button" onClick={click(() => setList(true))}><List size={16} /> Części{!touch && <kbd>9</kbd>}</button>
            )}
          </div>
          {wrench && !act && !why && <small className="asm-tip">{car ? `${upper(CATALOG[car.kind].shortName)}: ${held ? `podejdź bliżej, żeby założyć ${PART_INFO[held.part].what}` : 'spójrz na część z bliska'}` : 'Podejdź do auta'}</small>}
        </div>
      </ActSlot>
      {list && car && (
        <PartsPanel
          car={car}
          held={held?.carId === car.id ? held.part : null}
          fitted={bench.fitted}
          onlyParts={onlyParts}
          onTurn={(part, dir) => { setList(false); turn(part, dir); }}
          onTake={(part, price) => {
            if (!isCustomerCar(car.id) && price && !pay(price, `Transport części: ${PART_INFO[part].name}`)) return showCityNotice('Za mało pieniędzy na transport części');
            setList(false);
            take(car.id, part);
          }}
          onFit={() => { setList(false); fit(); }}
          onClose={() => setList(false)}
        />
      )}
    </>
  );
};
