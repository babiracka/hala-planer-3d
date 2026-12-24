import { useEffect, useMemo, useRef, useState } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { converterCount } from '../economy/converters';
import { carWorth, isStolen, stolenSince } from '../economy/theft';
import { earn, forceEconomy, getWallet, putInSafe, zl } from '../economy/wallet';
import { isPoliceOn } from '../police/policeSettings';
import { isTrafficOn } from '../traffic/trafficSettings';
import { trafficClock } from '../traffic/trafficSim';
import type { SceneObject } from '../types';
import { setRoundEnv } from '../utils/envState';
import type { Pose2D } from '../utils/trailer';
import { handedOverIds, isRentObject, rentItemsOf, rentObject, roundObjects, SAFE_ID } from './rentItems';
import {
  claimRound, getMonth, getRent, hasBailiff, isInHall, newId, playerId, saveSoloRound, setBailiff, setMonth, useRent,
} from './rentStore';
import { beginRoundMoney, endRoundMoney, getRoundMoney, noteDropped } from './roundMoney';
import { closeRound, countedBags, monthAfter, monthOf, refundOf, rentPerPlayer, roundHour, ROUND_S, safeCash, type Round, type RoundResult, type Slip } from './rules';

const TICK_MS = 1000;
/** A bag dropped at the last moment still gets here */
const CLOSE_AFTER_S = 3;
/** Whoever writes the result and has just come back waits for the others to join again */
const BACK_S = 10;
/** How long the final board is news, and stays on the screen */
export const BOARD_S = 60;

export interface RentRoom { peer: string; peers: string[]; /** Writes the result: the host of the room, or whoever plays alone */ leader: boolean; solo: boolean; /** Permanent, with a month of its own */ hall: boolean }
export interface RentDeps {
  objects: () => SceneObject[];
  editObjects: (edit: (prev: SceneObject[]) => SceneObject[]) => SceneObject[];
  getLiveCarPose: (carId: string) => Pose2D | null;
  /** Null = not known yet */
  room: () => RentRoom | null;
  nickname: string;
  driving: SceneObject | null;
  exitCar: () => void;
}
export interface RentActions { start(): void; callOwner(): void; dropCash(): void; handOver(): void }

const isOver = (round: Round): boolean => trafficClock() >= round.endsAt;
const withRound = (prev: SceneObject[], round: Round, hall: boolean): SceneObject[] =>
  [...prev.filter((o) => o.id !== SAFE_ID), rentObject(SAFE_ID, { t: 'safe', round, result: null, ...(hall ? { month: round.month } : {}) })];

function withoutSticker(car: SceneObject): SceneObject {
  if (!car.bailiff) return car;
  const clean = { ...car };
  delete clean.bailiff;
  return clean;
}

/** The round as this player takes part in it. Only once in the game */
export function useRentRound(deps: RentDeps): { actions: RentActions; board: RoundResult | null; closeBoard: () => void } {
  const live = useRef(deps);
  live.current = deps;
  const { round, result, items } = useRent();
  const [board, setBoard] = useState<RoundResult | null>(null);
  /** The round this player saw running */
  const seen = useRef<string | null>(null);

  // --- The evening begins and ends ---
  useEffect(() => {
    if (round) {
      const { season, weather } = monthOf(round.month);
      seen.current = round.id;
      setBoard(null);
      forceEconomy(true);
      beginRoundMoney(round.id, converterCount());
      setRoundEnv({ hour: () => roundHour(round, trafficClock()), season, weather });
      return;
    }
    if (result) {
      settle(result, getRent().hallMonth !== null);
      if (seen.current === result.round || trafficClock() - result.endedAt < BOARD_S) setBoard(result);
    }
    seen.current = null;
    endRoundMoney();
    forceEconomy(false);
    setRoundEnv(null);
    // The rest of a round never changes, and every edit of the hall makes new objects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round?.id, round?.endsAt, result?.round]);
  useEffect(() => () => { endRoundMoney(); forceEconomy(false); setRoundEnv(null); }, []);
  useEffect(() => {
    if (!board) return;
    const timer = window.setTimeout(() => setBoard(null), BOARD_S * 1000);
    return () => window.clearTimeout(timer);
  }, [board]);

  // --- The bailiff goes after the player: the car driven shows it ---
  const carId = deps.driving?.id;
  useEffect(() => {
    if (!carId || isStolen(carId)) return;
    const marked = hasBailiff();
    const car = live.current.objects().find((o) => o.id === carId);
    if (!car || Boolean(car.bailiff) === marked) return;
    live.current.editObjects((prev) => prev.map((o) => (o.id !== carId ? o : marked ? { ...o, bailiff: true } : withoutSticker(o))));
  }, [carId, result?.round]);

  // --- Somebody was faster with the same kind of car: ours is a car like any other again ---
  useEffect(() => {
    if (!round) return;
    const counted = new Set(countedBags(items, round.id).flatMap((b) => (b.car ? [b.car.id] : [])));
    const isLost = (o: SceneObject): boolean =>
      o.rent?.t === 'bag' && o.rent.round === round.id && o.rent.player === playerId() && o.rent.car !== null && !counted.has(o.rent.car.id);
    if (!live.current.objects().some(isLost)) return;
    live.current.editObjects((prev) => prev.filter((o) => !isLost(o)));
    showCityNotice('Ktoś był szybszy z tym modelem');
  }, [items, round]);

  // --- Once a second: our slip, the result, the copy of a round played alone ---
  useEffect(() => {
    let wasInRoom = false;
    /** When we came to this round (s) */
    let came = { round: '', at: 0 };
    const tick = (): void => {
      const { room: getRoom, objects, editObjects, nickname } = live.current;
      const room = getRoom();
      if (!room) return;
      // Out of the room: its round stays with the others
      if (room.solo && wasInRoom && objects().some(isRentObject)) {
        editObjects((prev) => {
          const gone = new Set(roundObjects(prev).map((o) => o.id));
          return prev.filter((o) => !gone.has(o.id));
        });
      }
      wasInRoom = !room.solo;
      const on = readRound(objects());
      const now = performance.now() / 1000;
      if (on && came.round !== on.id) came = { round: on.id, at: now };
      // After the end too: whoever has just reloaded is somebody else to the room, and has to be found among the players
      if (on) writeSlip(on, room, nickname, live.current);
      if (on && room.leader && trafficClock() > on.endsAt + CLOSE_AFTER_S && now - came.at > BACK_S) editObjects((prev) => settled(prev, on, room.peers, room.hall));
      saveSoloRound(room.solo ? objects() : []);
    };
    tick();
    const timer = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const actions = useMemo<RentActions>(() => {
    const edit = (change: (prev: SceneObject[]) => SceneObject[]) => live.current.editObjects(change);
    const say = showCityNotice;
    /** The round, if something can still be put in the safe */
    const open = (): Round | null => {
      const now = getRent().round;
      // The hall of the room is about to replace ours, a bag would be lost
      if (now && !live.current.room()) {
        say('Poczekaj, aż wróci połączenie z pokojem');
        return null;
      }
      if (now && isOver(now)) say('Za późno, właściciel już liczy');
      return now && !isOver(now) ? now : null;
    };
    /** A payment may be followed by a reload at once */
    const keep = (): void => { if (live.current.room()?.solo) saveSoloRound(live.current.objects()); };
    const player = () => ({ player: playerId(), name: live.current.nickname || 'Gracz' });
    return {
      start() {
        const room = live.current.room();
        if (!room || getRent().round) return;
        if (!isTrafficOn()) return say('Włącz ruch uliczny, bez niego nie ma jak zarobić na czynsz');
        if (!isPoliceOn()) return say('Włącz policję, bez niej właściciel nie przyjedzie');
        const month = (room.hall ? getRent().hallMonth : null) ?? getMonth();
        const now = trafficClock();
        const next: Round = {
          id: newId(), month, rent: rentPerPlayer(month) * room.peers.length, startsAt: now, endsAt: now + ROUND_S, startPeers: room.peers,
        };
        edit((prev) => withRound(prev.filter((o) => !isRentObject(o)), next, room.hall));
      },
      callOwner() {
        const now = open();
        if (now && getRent().total >= now.rent) edit((prev) => withRound(prev, { ...now, endsAt: trafficClock() }, live.current.room()?.hall ?? false));
      },
      dropCash() {
        const now = open();
        const money = getRoundMoney();
        if (!now || !money) return;
        const amount = Math.floor(safeCash(getWallet().cash, money.earned, money.dropped));
        if (amount <= 0) return say('Do sejfu wejdzie tylko to, co zarobisz w tej rundzie');
        if (!putInSafe(amount)) return;
        noteDropped(amount);
        edit((prev) => [...prev, rentObject(`rent-bag-${newId()}`, { t: 'bag', round: now.id, ...player(), amount, car: null })]);
        keep();
      },
      handOver() {
        const { driving, getLiveCarPose, exitCar } = live.current;
        const at = driving && getLiveCarPose(driving.id);
        if (!driving || !at || !isStolen(driving.id) || !isInHall(at.x, at.z)) return;
        const now = open();
        if (!now) return;
        if (!stolenSince(driving.id, now.startsAt)) return say('Tego auta nie ukradłeś w tej rundzie');
        if (countedBags(getRent().items, now.id).some((b) => b.car?.kind === driving.kind)) return say('Taki model już stoi w hali');
        const amount = carWorth(driving);
        const { id, kind } = driving;
        edit((prev) => [...prev, rentObject(`rent-bag-${newId()}`, { t: 'bag', round: now.id, ...player(), amount, car: { id, kind } })]);
        keep();
        exitCar();
        say(`Auto poszło na czynsz: ${zl(amount)}`);
      },
    };
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __rent?: unknown };
    w.__rent = {
      get: getRent, money: getRoundMoney, actions, earn,
      objects: () => live.current.objects(), edit: (change: (prev: SceneObject[]) => SceneObject[]) => live.current.editObjects(change),
      setEndsIn: (s: number) => {
        const now = getRent().round;
        if (now) live.current.editObjects((prev) => withRound(prev, { ...now, endsAt: trafficClock() + s }, live.current.room()?.hall ?? false));
      },
    };
    return () => { delete w.__rent; };
  }, [actions]);

  return { actions, board, closeBoard: () => setBoard(null) };
}

/** Straight from the hall: the store follows it a moment later */
function readRound(objects: readonly SceneObject[]): Round | null {
  const safe = objects.find((o) => o.id === SAFE_ID)?.rent;
  return safe?.t === 'safe' ? safe.round : null;
}

/** Tells the others who we are in this round. Changed by nobody else */
function writeSlip(round: Round, room: RentRoom, nickname: string, { objects, editObjects }: RentDeps): void {
  const id = `rent-slip-${playerId()}`;
  const old = objects().find((o) => o.id === id)?.rent;
  const mine = old?.t === 'slip' && old.round === round.id ? old : null;
  const next: Slip = {
    t: 'slip', round: round.id, player: playerId(), peer: room.peer, name: (nickname || 'Gracz').slice(0, 30),
    start: mine ? mine.start : round.startPeers.includes(room.peer), banked: getRoundMoney()?.banked ?? 0,
  };
  if (mine && mine.peer === next.peer && mine.name === next.name && mine.banked === next.banked) return;
  editObjects((prev) => [...prev.filter((o) => o.id !== id), rentObject(id, next)]);
}

/** The owner has counted: the safe keeps the result, everything else of the round is gone */
function settled(prev: SceneObject[], round: Round, peers: string[], hall: boolean): SceneObject[] {
  const result = closeRound(round, rentItemsOf(prev), peers);
  const cars = handedOverIds(prev);
  const rest = prev.filter((o) => !isRentObject(o) && !cars.has(o.id));
  const month = hall ? { month: monthAfter(round.month, result.won) } : {};
  return [...(result.won ? rest.map(withoutSticker) : rest), rentObject(SAFE_ID, { t: 'safe', round: null, result, ...month })];
}

/** What the result means for this player, once. In a permanent hall (`hall`) the month is not theirs */
function settle(result: RoundResult, hall: boolean): void {
  const me = playerId();
  if (!result.present.includes(me) || !claimRound(result.round)) return;
  if (result.won) {
    const refund = refundOf(result, me);
    // Also for somebody who has money switched off
    forceEconomy(true);
    if (refund > 0) earn(refund, 'Nadwyżka z czynszu');
    if (!hall) setMonth(Math.max(getMonth(), result.month + 1));
    setBailiff(false);
  } else if (result.bailiff === me) {
    setBailiff(true);
    showCityNotice('Komornik wchodzi na twoje auto');
  }
}
