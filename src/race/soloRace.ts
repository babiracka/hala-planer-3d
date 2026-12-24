import { useEffect, useMemo, useRef, useState } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { JumpCounter } from '../utils/netCodec';
import { RaceHost } from './engine';
import type { RaceRoom, RaceStore } from './RaceStore';
import type { RacePlayer } from './types';

/** The only player of a race outside a room */
export const SOLO_ID = 'solo';
const TICK_MS = 200;

interface Options {
  store: RaceStore;
  /** Not in a room, nor on the way to one */
  available: boolean;
  drivingCarId: string | null;
  getLiveCarPose: RaceRoom['getLiveCarPose'];
}
export interface SoloRace {
  room: RaceRoom | null;
  sample: (car: { carId: string; x: number; z: number; speed: number }) => void;
}

/** Races without a room: the same referee, run here for one player */
export function useSoloRace({ store, available, drivingCarId, getLiveCarPose }: Options): SoloRace {
  const [host] = useState(() => ({ race: new RaceHost(), jumps: new JumpCounter(), sent: 'null' }));
  const car = useRef(drivingCarId);
  car.current = drivingCarId;

  const api = useMemo(() => {
    const players = (): RacePlayer[] => [{ peerId: SOLO_ID, nickname: 'Ty', carId: car.current }];
    const publish = () => {
      host.race.tick(players(), performance.now());
      const state = host.race.snapshot();
      const key = JSON.stringify(state);
      if (key === host.sent) return;
      host.sent = key;
      store.onRaceState(state);
    };
    return {
      publish,
      sample: (c: { carId: string; x: number; z: number; speed: number }) => {
        const now = performance.now();
        host.race.sample(SOLO_ID, c.carId, c, c.speed, now, host.jumps.next(c.carId, c.x, c.z, now));
      },
      send: (action: Parameters<RaceRoom['send']>[0]) => {
        const act = (a: unknown) => host.race.action(SOLO_ID, true, a, players(), performance.now());
        store.onRaceError(null);
        const error = act(action);
        // Nobody else to wait for
        if (!error && (action.type === 'create' || action.type === 'rematch') && car.current) act({ type: 'join', id: host.race.snapshot()?.id });
        if (error) store.onRaceError(error);
        publish();
      },
    };
  }, [host, store]);

  useEffect(() => {
    if (!available) return;
    const timer = window.setInterval(() => { if (host.race.active) api.publish(); }, TICK_MS);
    return () => {
      window.clearInterval(timer);
      host.race = new RaceHost();
      host.sent = 'null';
      store.onRaceState(null);
    };
  }, [available, api, host, store]);

  return {
    room: available ? {
      store, localId: SOLO_ID, isHost: true, solo: true, drivingCarId, getLiveCarPose, send: api.send,
      chooseCar: () => showCityNotice('Najpierw wsiądź za kierownicę'),
    } : null,
    sample: api.sample,
  };
}
