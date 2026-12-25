import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Moon } from 'lucide-react';
import type { MountainRoad } from '../city/mountainRoad';
import type { RaceRoom } from '../race/RaceStore';
import type { RaceRoute } from '../race/types';
import { showCityNotice } from '../city/cityNotice';
import { teleportBlock } from '../travel/teleport';
import { WEATHER_PRESETS } from '../utils/weather';
import { formatLapTime } from '../utils/trackTimer';
import { getRecord } from './records';
import { driveToStart, loadStageRoad } from './stageRoad';
import { LEGS, STAGES, stageRoute, stageWays, type Stage } from './stages';

/** Dark in every season */
const NIGHT = 23;
const km = (road: MountainRoad, s: Stage) => {
  const [a, b] = stageWays(road, s);
  return (Math.abs(b - a) / 1000).toFixed(1).replace('.', ',') + ' km';
};

/** Which stage of the mountain road, and which way */
export const StagePicker: React.FC<{ mode: RaceRoute['mode']; route: RaceRoute | null; onPick: (route: RaceRoute) => void }> = ({ mode, route, onPick }) => {
  const [road, setRoad] = useState<MountainRoad | null>(null);
  const [failed, setFailed] = useState(false);
  const pilot = mode === 'pilot';
  const [choice, setChoice] = useState({ stage: STAGES[0], back: false, night: pilot, legs: 1 });
  const { stage, back, night, legs } = choice;
  const routeOf = (r: MountainRoad, c: typeof choice): RaceRoute => ({ ...stageRoute(r, c.stage, c.back), mode, ...(c.legs > 1 ? { legs: LEGS.slice(0, c.legs) } : c.night && { hour: NIGHT }) });

  useEffect(() => {
    let gone = false;
    loadStageRoad().then((r) => {
      if (gone) return;
      setRoad(r);
      onPick(routeOf(r, choice));
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
    // Once: `onPick` is a new function on every render of the map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (patch: Partial<typeof choice>) => {
    const next = { ...choice, ...patch };
    setChoice(next);
    if (road) onPick(routeOf(road, next));
  };
  const record = route && getRecord(route);
  return (
    <>
      <div className="rally-stages">
        {STAGES.map((s) => (
          <button key={s.id} aria-pressed={s === stage} disabled={!road} onClick={() => choose({ stage: s })}>
            <span>{back ? s.back : s.name}</span><small>{road && km(road, s)}</small>
          </button>
        ))}
      </div>
      <div className="race-row">
        <span>Etapy</span>
        {LEGS.map((_, i) => <button key={i} disabled={!road} aria-pressed={legs === i + 1} onClick={() => choose({ legs: i + 1 })}>{i + 1}</button>)}
      </div>
      <div className="race-row rally-options">
        <button disabled={!road} onClick={() => choose({ back: !back })}><ArrowLeftRight size={14} /> W drugą stronę</button>
        <button disabled={!road || legs > 1} aria-pressed={night && legs === 1} onClick={() => choose({ night: !night })}><Moon size={14} /> Nocą</button>
        <span className="race-name">{record ? `Twój rekord: ${formatLapTime(record.ms)}` : 'Brak rekordu'}</span>
      </div>
      {legs > 1 && <p>Tam i z powrotem, czasy się sumują: {LEGS.slice(0, legs).map((l) => `${l.hour}:00 ${WEATHER_PRESETS[l.weather].label.toLowerCase()}`).join(', ')}. Uszkodzenia zostają i pogarszają jazdę. Między etapami minuta serwisu: na wszystko nie starczy.</p>}
      <p>{failed ? 'Nie udało się wczytać drogi. Otwórz mapę jeszcze raz.'
        : pilot ? 'Jazda we dwóch, najlepiej nocą. Kierowca nie ma mapy ani notatek, pasażer widzi je i dyktuje głosem. Wynik jest wspólny. Potrzebny pokój ze znajomym.'
        : 'Odcinek w Górach Sowich na czas. Pilot czyta zakręty: 1 to najciaśniejszy, 6 prawie prosta.'}</p>
    </>
  );
};

/** Takes the car to the queue behind the start line */
export const StageStart: React.FC<{ room: RaceRoom; route: RaceRoute; onGo?: () => void }> = ({ room, route, onGo }) => {
  const { drivingCarId } = room;
  if (!drivingCarId) return null;
  return (
    <button onClick={() => {
      const car = room.getLiveCarPose(drivingCarId);
      const why = teleportBlock(drivingCarId, false);
      if (why) return showCityNotice(why);
      if (!car) return;
      driveToStart(route, car);
      onGo?.();
    }}>{room.store.getSnapshot().state?.phase === 'service' ? 'Ustaw auto przed startem' : 'Jedź na start odcinka'}</button>
  );
};
