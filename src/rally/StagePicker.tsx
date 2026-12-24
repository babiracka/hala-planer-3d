import React, { useEffect, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import type { MountainRoad } from '../city/mountainRoad';
import type { RaceRoom } from '../race/RaceStore';
import type { RaceRoute } from '../race/types';
import { showCityNotice } from '../city/cityNotice';
import { teleportBlock } from '../travel/teleport';
import { formatLapTime } from '../utils/trackTimer';
import { getRecord } from './records';
import { driveToStart, loadStageRoad } from './stageRoad';
import { STAGES, stageRoute, stageWays, type Stage } from './stages';

const km = (road: MountainRoad, s: Stage) => {
  const [a, b] = stageWays(road, s);
  return (Math.abs(b - a) / 1000).toFixed(1).replace('.', ',') + ' km';
};

/** Which stage of the mountain road, and which way */
export const StagePicker: React.FC<{ route: RaceRoute | null; onPick: (route: RaceRoute) => void }> = ({ route, onPick }) => {
  const [road, setRoad] = useState<MountainRoad | null>(null);
  const [failed, setFailed] = useState(false);
  const [{ stage, back }, setChoice] = useState({ stage: STAGES[0], back: false });

  useEffect(() => {
    let gone = false;
    loadStageRoad().then((r) => {
      if (gone) return;
      setRoad(r);
      onPick(stageRoute(r, STAGES[0], false));
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
    // Once: `onPick` is a new function on every render of the map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (next: { stage: typeof stage; back: boolean }) => {
    setChoice(next);
    if (road) onPick(stageRoute(road, next.stage, next.back));
  };
  const record = route && getRecord(route);
  return (
    <>
      <div className="rally-stages">
        {STAGES.map((s) => (
          <button key={s.id} aria-pressed={s === stage} disabled={!road} onClick={() => choose({ stage: s, back })}>
            <span>{back ? s.back : s.name}</span><small>{road && km(road, s)}</small>
          </button>
        ))}
      </div>
      <div className="race-row">
        <button disabled={!road} onClick={() => choose({ stage, back: !back })}><ArrowLeftRight size={14} /> W drugą stronę</button>
        <span className="race-name">{record ? `Twój rekord: ${formatLapTime(record.ms)}` : 'Brak rekordu'}</span>
      </div>
      <p>{failed ? 'Nie udało się wczytać drogi. Otwórz mapę jeszcze raz.'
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
    }}>Jedź na start odcinka</button>
  );
};
