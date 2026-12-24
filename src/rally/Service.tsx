import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Wrench } from 'lucide-react';
import type { RaceRoom } from '../race/RaceStore';
import type { RaceDriver, RaceState } from '../race/types';
import { getCarDamageVersion, repairNeed, repairPart, subscribeCarDamage, type RepairJob } from '../utils/carDamage';
import { WEATHER_PRESETS } from '../utils/weather';
import { wearOf } from './wear';

const TICK_MS = 100;
/** Rolling further than that (m) between two looks: the mechanics step back */
const STANDS = 0.05;
const JOBS: ReadonlyArray<{ id: RepairJob; name: string; s: number; why: (carId: string) => string }> = [
  { id: 'tire', name: 'Opona', s: 12, why: (c) => `przebite: ${repairNeed(c, 'tire')}` },
  { id: 'front', name: 'Chłodnica i silnik', s: 25, why: (c) => `moc −${Math.round(wearOf(c).power * 100)}%` },
  { id: 'oil', name: 'Miska olejowa', s: 14, why: () => 'moc −12%, śliskie plamy' },
  { id: 'suspension', name: 'Zawieszenie', s: 25, why: (c) => `przyczepność −${Math.max(1, Math.round(wearOf(c).grip * 100))}%` },
  { id: 'lights', name: 'Reflektory', s: 10, why: () => 'ciemno w nocy' },
  { id: 'body', name: 'Blacharka', s: 30, why: () => 'tylko wygląd' },
];

/** Between two stages: one job at a time, and not enough time for all of them */
export const Service: React.FC<{ room: RaceRoom; state: RaceState; me: RaceDriver }> = ({ room, state, me }) => {
  useSyncExternalStore(subscribeCarDamage, getCarDamageVersion);
  const [now, setNow] = useState(() => performance.now());
  const [job, setJob] = useState<{ id: RepairJob; done: number } | null>(null);
  const work = useRef(job);
  const { carId } = me;
  const pose = room.getLiveCarPose;

  useEffect(() => {
    let last = performance.now();
    let at = pose(carId);
    const timer = window.setInterval(() => {
      const t = performance.now();
      const here = pose(carId);
      const stands = !!at && !!here && Math.hypot(here.x - at.x, here.z - at.z) < STANDS;
      // A copy: the pose of our own car is one object, written over
      at = here && { ...here };
      const w = work.current;
      if (w && stands) {
        const s = JOBS.find((j) => j.id === w.id)!.s;
        const done = w.done + (t - last) / 1000 / s;
        if (done >= 1) repairPart(carId, w.id);
        work.current = done >= 1 ? null : { ...w, done };
        setJob(work.current);
      }
      last = t;
      setNow(t);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [carId, pose]);

  const left = Math.max(0, (state.startAt - now) / 1000);
  const todo = JOBS.filter((j) => repairNeed(carId, j.id) > 0.01);
  const all = todo.reduce((sum, j) => sum + j.s * (j.id === 'tire' ? repairNeed(carId, 'tire') : 1), 0);
  const leg = state.route.legs?.[state.leg ?? 0];
  const pick = (id: RepairJob) => {
    work.current = { id, done: 0 };
    setJob(work.current);
  };
  return (
    <div className="rally-hud rally-service">
      <header>
        <Wrench size={18} /><b>Strefa serwisowa</b><time className={left < 10 ? 'rally-down' : ''}>{Math.ceil(left)} s</time>
      </header>
      {leg && <p>Następny etap: {leg.hour}:00, {WEATHER_PRESETS[leg.weather].label.toLowerCase()}. Stań za linią startu, przodem do trasy.</p>}
      {todo.length ? <p>Wszystko zajęłoby {all} s. Wybierz, co naprawić. Auto musi stać.</p> : <p><Check size={14} /> Auto jest całe</p>}
      <ul>
        {todo.map((j) => {
          const doing = job?.id === j.id;
          return (
            <li key={j.id}>
              <button type="button" aria-pressed={doing} disabled={doing} onClick={(e) => { e.currentTarget.blur(); pick(j.id); }}>
                {doing && <i style={{ width: `${job.done * 100}%` }} />}
                <b>{j.name}</b><small>{j.why(carId)}</small><span className={!doing && j.s > left ? 'rally-down' : ''}>{doing ? Math.ceil(j.s * (1 - job.done)) : j.s} s</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
