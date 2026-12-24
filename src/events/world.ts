import type { RaceRoom } from '../race/RaceStore';
import { isExaminer, isInExam } from '../licence/exam';
import { getMeet } from '../meet/meet';
import { getMovingView, isPacking } from '../moving/moving';
import { getGhostView } from '../ghost/ghostStore';
import { isArrested } from '../police/arrest';
import { isJailed } from '../police/jail';
import { getPoliceView } from '../police/policeStore';
import { isCarStuck, isHelping, isInRescue } from '../qte/carRescue';
import { isInTheft } from '../qte/catTheft';
import { isInInspection } from '../qte/inspection';
import { getTramView } from '../tramrace/tramStore';
import { getTeleport } from '../travel/teleport';
import { isBogdanCarryingPlayer } from '../utils/bogdanShuttle';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { heldBy } from './hold';

/** What the events know about the room and about us */

export interface EventWorld {
  players: readonly MultiplayerPlayer[];
  localPeerId: string | null;
  drivingCarId: string | null;
  /** Null: nowhere to race right now, on the way into a room */
  raceRoom: RaceRoom | null;
  getLiveCarPose: (carId: string) => { x: number; z: number; rotY: number } | null;
}
let world: EventWorld = { players: [], localPeerId: null, drivingCarId: null, raceRoom: null, getLiveCarPose: () => null };
export const setEventWorld = (next: EventWorld): void => { world = next; };
export const getEventWorld = (): EventWorld => world;

/** Alone, outside a room, we are the only player and the leader */
let inRoom = false;
export const setInRoom = (on: boolean): void => { inRoom = on; };
export const isInRoom = (): boolean => inRoom;

export const slots = (): number[] => (inRoom ? world.players.flatMap((p) => p.slot ?? []) : [0]);
const playerIn = (slot: number): MultiplayerPlayer | undefined => (inRoom ? world.players.find((p) => p.slot === slot) : undefined);
export const peerOf = (slot: number): string | undefined => playerIn(slot)?.peerId;
export const slotOfPeer = (peerId: string | null): number => world.players.find((p) => p.peerId === peerId)?.slot ?? -1;
export const slotOfCar = (carId: string): number => world.players.find((p) => p.carId === carId)?.slot ?? -1;
export const mySlot = (): number => (inRoom ? slotOfPeer(world.localPeerId) : 0);
export const leaderSlot = (): number => (inRoom ? world.players.find((p) => p.isHost)?.slot ?? -1 : 0);
export const isLeader = (): boolean => leaderSlot() >= 0 && leaderSlot() === mySlot();
export const nameOf = (slot: number): string => (inRoom ? playerIn(slot)?.nickname ?? 'Gracz' : 'Ty');

/** The car somebody drives, null on foot or as a passenger */
export function poseOf(slot: number): { x: number; z: number; rotY: number } | null {
  const carId = slot === mySlot() ? world.drivingCarId : playerIn(slot)?.carId;
  return carId ? world.getLiveCarPose(carId) : null;
}

/** From one of the players' games to the leader's (events.ts sets it) */
let act: (data: number[]) => void = () => {};
export const setActLink = (fn: typeof act): void => { act = fn; };
export const sendAct = (data: number[]): void => act(data);

const race = () => world.raceRoom?.store.getSnapshot().state ?? null;
/** In a race that is on, or signed up for one */
function isRacing(peerId: string | undefined): boolean {
  const r = race();
  return r !== null && r.phase !== 'finished' && peerId !== undefined
    && r.drivers.some((d) => (d.peerId === peerId && (d.status === 'joined' || d.status === 'racing')) || d.coDriver?.peerId === peerId);
}
export const isRaceOn = (): boolean => { const r = race(); return r !== null && r.phase !== 'finished'; };

/** Who could take part, as far as the leader can tell: neither racing nor at a meet */
export const freeSlots = (): number[] => slots().filter((s) => !isRacing(inRoom ? peerOf(s) : world.raceRoom?.localId) && !getMeet()?.here.includes(s));

/** Up to so far from a place it makes sense to go there (m) */
const REACH = 14_000;
/** Of the free players, those whose car is near enough; whoever is on foot is wherever they are */
export const nearSlots = (at: { x: number; z: number }): number[] => freeSlots().filter((s) => {
  const pose = poseOf(s) ?? (s === mySlot() && localPlayerPose.valid ? localPlayerPose : null);
  return !pose || Math.hypot(pose.x - at.x, pose.z - at.z) < REACH;
});

/** Something we must not be pulled out of: the card is not shown then */
export function amBusy(): boolean {
  return heldBy() !== null || isRacing(world.raceRoom?.localId) || getMeet()?.here.includes(mySlot()) === true
    || !localPlayerPose.valid || (localPlayerPose.mode !== 'walk' && !world.drivingCarId)
    || getPoliceView().stars > 0 || isArrested() || isJailed() || isInExam() || isExaminer()
    || getMovingView().job !== null || isPacking() || getTramView().run !== null || Boolean(getGhostView().running)
    || isInRescue() || isCarStuck() || isHelping() || isInTheft() || isInInspection()
    || getTeleport() !== null || isBogdanCarryingPlayer() || isUiModalOpen();
}
