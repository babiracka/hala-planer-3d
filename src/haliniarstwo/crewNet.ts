/**
 * Crews over the network (the `crew` message of multiplayer.ts). No state on a server: everybody says `hello` (hall,
 * crew, ad, flag) on meeting and on every change, which is also how a crew learns that somebody has left. Joining:
 * `ask` -> the author reserves a slot and answers `yes` or `no` -> the joiner pays and moves in, and their `hello`
 * confirms it (`cancel` frees the slot). Everything received is untrusted.
 */
import { pushPhoneMessage } from '../phone/messages';
import type { SceneObject } from '../types';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { isHaliniarstwoOn } from './enabled';
import { sanitizeFlagDesign } from './flagData';
import { propertyById } from './properties';
import {
  getHaliniarstwo, keepCrewAdsOf, mateIds, MAX_CREW_ENTRIES, moveIntoCrew, readCrew, saveGarageFlag, setCrew,
  setCrewJoiner, setRemoteCrewAd, subscribeHaliniarstwo, type Crew, type CrewMember, type JoinResult,
} from './store';

/** The joiner gives up after this; the author holds the slot longer, so a late `hello` still finds it */
const ANSWER_MS = 10_000;
const HELD_MS = 30_000;
/** Changes that come together go out as one */
const HELLO_AFTER_MS = 300;

let send: (data: unknown) => void = () => {};
let myPeerId: string | null = null;
let others = new Map<string, string>();
let helloTimer: ReturnType<typeof setTimeout> | null = null;
let lastHello = '';
/** Who speaks for which playerId, among the players in the room */
const peerOf = new Map<string, string>();
/** A `hello` refused because its playerId was taken: by peerId, tried again once that other peer has left */
const held = new Map<string, { nickname: string; msg: Record<string, unknown> }>();
/** Accepted, not yet moved in: by playerId */
const accepted = new Map<string, { crewId: string; until: number }>();
/** Our own request on its way */
let asking: {
  req: string;
  peerId: string;
  author: string;
  propertyId: string;
  home: string;
  pack?: () => SceneObject[];
  done?: (res: JoinResult) => void;
  timer: ReturnType<typeof setTimeout>;
} | null = null;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 80): string => (typeof v === 'string' ? v.slice(0, max) : '');
const newId = (prefix: string): string => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

/**
 * May this peer speak as `playerId`? Not as ourselves, not as somebody another peer here already is, and one peer is
 * one player. Nothing proves who an absent player is: the first to say so is believed.
 */
function claim(peerId: string, playerId: string): boolean {
  if (!playerId || playerId === getHaliniarstwo().playerId) return false;
  if ((peerOf.get(playerId) ?? peerId) !== peerId) return false;
  for (const [id, peer] of peerOf) if (peer === peerId && id !== playerId) return false;
  peerOf.set(playerId, peerId);
  return true;
}

/** Take over what somebody says of a member: never from the future, never more people than the hall holds */
function take(members: Record<string, CrewMember>, id: string, m: CrewMember, max: number): void {
  const old = members[id];
  const at = Math.min(Date.now(), m.at);
  if (old ? old.at >= at : Object.keys(members).length >= MAX_CREW_ENTRIES) return;
  if (!m.out && (!old || old.out) && Object.values(members).filter((x) => !x.out).length >= max) return;
  members[id] = { ...m, at };
}

function hello(): Record<string, unknown> {
  const s = getHaliniarstwo();
  const home = s.homePropertyId;
  const ad = s.crewAds.find((a) => a.mine && a.propertyId === home);
  const design = s.garageFlags[home];
  return {
    op: 'hello',
    me: s.playerId,
    home,
    crew: s.crew,
    ...(ad ? { ad: { id: ad.id, slots: ad.slotsTotal, taken: s.crewMembers.length, note: ad.note } } : {}),
    ...(s.crew && design ? { flag: { design, at: s.flagAt[home] ?? 1 } } : {}),
  };
}

/** `force`: somebody new is here and has not heard us yet */
function announce(force: boolean): void {
  if (!isHaliniarstwoOn() || !others.size) return;
  if (force) lastHello = '';
  helloTimer ??= setTimeout(() => {
    helloTimer = null;
    const message = hello();
    const key = JSON.stringify(message);
    if (key === lastHello) return;
    lastHello = key;
    send(message);
  }, HELLO_AFTER_MS);
}
function finish(res: JoinResult): void {
  if (!asking) return;
  const { done, timer } = asking;
  clearTimeout(timer);
  asking = null;
  pushPhoneMessage('owner', res.message);
  done?.(res);
}

function askToJoin(adId: string, pack?: () => SceneObject[], done?: (res: JoinResult) => void): JoinResult {
  const s = getHaliniarstwo();
  const ad = s.crewAds.find((a) => a.id === adId);
  if (!isHaliniarstwoOn() || !ad || ad.mine || !ad.peerId || !others.has(ad.peerId)) {
    return { ok: false, message: 'Ogłoszenie nieaktualne' };
  }
  if (asking) return { ok: false, message: `Czekam na odpowiedź: ${asking.author}` };
  if (ad.slotsTaken >= ad.slotsTotal) return { ok: false, message: 'Ekipa jest już pełna' };
  const req = newId('req');
  const timer = setTimeout(() => {
    send({ op: 'cancel', to: asking?.peerId, req, me: getHaliniarstwo().playerId });
    finish({ ok: false, message: `${ad.author} nie odpowiada. Spróbuj jeszcze raz.` });
  }, ANSWER_MS);
  asking = { req, peerId: ad.peerId, author: ad.author, propertyId: ad.propertyId, home: s.homePropertyId, pack, done, timer };
  send({ op: 'ask', to: ad.peerId, req, me: s.playerId, ad: ad.id.slice(ad.peerId.length + 1) });
  return { ok: true, message: `Wysłano prośbę o dołączenie. Czekam na: ${ad.author}` };
}

/** We wrote the ad: is there still a place for this one? */
function onAsk(peerId: string, msg: Record<string, unknown>): void {
  const s = getHaliniarstwo();
  const req = str(msg.req);
  const them = str(msg.me);
  if (!req || !claim(peerId, them)) return;
  const no = (reason: string) => send({ op: 'no', to: peerId, req, reason });
  const ad = s.crewAds.find((a) => a.mine && a.id === msg.ad);
  const prop = propertyById(s.homePropertyId);
  if (!ad || !prop || prop.weeklyRent <= 0 || ad.propertyId !== prop.id) return no('gone');
  const taken = new Set(mateIds(s.crew, s.playerId));
  for (const [id, a] of accepted) if (a.until > Date.now() && a.crewId === s.crew?.id) taken.add(id);
  taken.delete(them);
  if (1 + taken.size >= Math.min(ad.slotsTotal, prop.maxCrew)) return no('full');
  const crew = s.crew ?? { id: newId('crew'), members: { [s.playerId]: { n: '', at: Date.now() } } };
  accepted.set(them, { crewId: crew.id, until: Date.now() + HELD_MS });
  if (!s.crew) setCrew(crew);
  send({ op: 'yes', to: peerId, req, me: s.playerId, home: prop.id, crew, rentStartedAt: s.rentStartedAt });
}

function onYes(peerId: string, nickname: string, msg: Record<string, unknown>): void {
  if (!asking || asking.peerId !== peerId || asking.req !== msg.req) return;
  const s = getHaliniarstwo();
  const crew = readCrew(msg.crew);
  const author = str(msg.me);
  const cancel = () => send({ op: 'cancel', to: peerId, req: msg.req, me: s.playerId });
  // Moved somewhere else in the meantime, or an answer about another hall than the ad's
  const prop = propertyById(asking.propertyId);
  if (!crew || !prop || !claim(peerId, author) || msg.home !== asking.propertyId || s.homePropertyId !== asking.home) {
    cancel();
    return finish({ ok: false, message: 'Ogłoszenie nieaktualne' });
  }
  const members: Record<string, CrewMember> = {
    [author]: { n: nickname, at: Math.min(Date.now(), crew.members[author]?.at ?? Date.now()) },
    [s.playerId]: { n: '', at: Date.now() },
  };
  for (const [id, m] of Object.entries(crew.members)) {
    if (id !== author && id !== s.playerId) take(members, id, m, prop.maxCrew);
  }
  const rentStartedAt = typeof msg.rentStartedAt === 'number' ? msg.rentStartedAt : undefined;
  const res = moveIntoCrew(asking.propertyId, { id: crew.id, members }, rentStartedAt, asking.pack);
  if (!res.ok) cancel();
  // Their `hello`, sent after the change, is the confirmation
  else announce(true);
  finish(res);
}

/** Notes about our own crew from somebody who may be in it */
function compareCrews(nickname: string, msg: Record<string, unknown>): void {
  const s = getHaliniarstwo();
  const mine = s.crew;
  const them = str(msg.me);
  if (!mine || !them) return;
  const known = mine.members[them];
  const theirs: Crew | null = readCrew(msg.crew);
  const members: Record<string, CrewMember> = { ...mine.members };
  if (theirs?.id === mine.id && msg.home === s.homePropertyId) {
    // Only a member is listened to: somebody new, or back again, only says so until we or a mate have accepted them
    const member = !!known && !known.out;
    if (!member && accepted.get(them)?.crewId !== mine.id) return;
    accepted.delete(them);
    const max = propertyById(s.homePropertyId)?.maxCrew ?? 1;
    // Those who left first, as they make room
    const rest = Object.entries(theirs.members).filter(([id]) => id !== s.playerId && id !== them);
    for (const [id, m] of rest) if (m.out) take(members, id, m, max);
    if (member) members[them] = { n: nickname, at: known.at };
    else if (mateIds({ id: mine.id, members }, s.playerId).length + 1 < max) {
      members[them] = { n: nickname, at: Math.max(Date.now(), (known?.at ?? 0) + 1) };
    }
    for (const [id, m] of rest) if (!m.out) take(members, id, m, max);
    // Anything newer about the flag of the hall we share
    const flag = isRecord(msg.flag) ? msg.flag : null;
    const design = sanitizeFlagDesign(flag?.design);
    const at = typeof flag?.at === 'number' ? Math.min(Date.now(), flag.at) : 0;
    if (design && at > (s.flagAt[s.homePropertyId] ?? 0)) saveGarageFlag(s.homePropertyId, design, at);
  } else if (known && !known.out) {
    members[them] = { n: known.n, at: Math.max(Date.now(), known.at + 1), out: true };
  } else return;

  if (JSON.stringify(members) === JSON.stringify(mine.members)) return;
  const before = mateIds(mine, s.playerId);
  const next = { id: mine.id, members };
  const after = mateIds(next, s.playerId);
  setCrew(next);
  const joined = after.filter((id) => !before.includes(id)).map((id) => members[id].n || 'Gracz');
  const left = before.filter((id) => !after.includes(id)).map((id) => members[id].n || 'Gracz');
  if (joined.length) pushPhoneMessage('owner', `Nowe osoby w ekipie: ${joined.join(', ')}. Czynsz dzielicie na ${after.length + 1}.`);
  if (left.length) pushPhoneMessage('owner', `Z ekipy ubyli: ${left.join(', ')}. Czynsz dzielicie teraz na ${after.length + 1}.`);
}

function onHello(peerId: string, nickname: string, msg: Record<string, unknown>): void {
  if (!claim(peerId, str(msg.me))) {
    held.set(peerId, { nickname, msg });
    return;
  }
  held.delete(peerId);
  const ad = isRecord(msg.ad) ? msg.ad : null;
  const prop = propertyById(str(msg.home, 120));
  const id = str(ad?.id);
  setRemoteCrewAd(peerId, ad && id && prop && prop.weeklyRent > 0 ? {
    id: `${peerId}:${id}`.slice(0, 80),
    propertyId: prop.id,
    author: nickname,
    slotsTotal: Math.max(2, Math.min(prop.maxCrew, Number(ad.slots) || 2)),
    slotsTaken: Math.max(1, Math.min(prop.maxCrew, Number(ad.taken) || 1)),
    note: str(ad.note, 200),
    createdAt: Date.now(),
  } : null);
  compareCrews(nickname, msg);
}

let unsubscribe: (() => void) | null = null;

/** multiplayer.ts hands us its way to the room. Nothing of the store is touched before: the imports go in a circle */
export function connectCrew(sendToRoom: (data: unknown) => void) {
  send = sendToRoom;
  setCrewJoiner(askToJoin);
  unsubscribe?.();
  unsubscribe = subscribeHaliniarstwo(() => announce(false));
  return {
    receive(peerId: string, nickname: string, data: unknown): void {
      if (!isHaliniarstwoOn() || !isRecord(data)) return;
      if (data.op === 'hello') return onHello(peerId, nickname, data);
      // The rest is for one player
      if (data.to !== myPeerId) return;
      if (data.op === 'ask') onAsk(peerId, data);
      else if (data.op === 'yes') onYes(peerId, nickname, data);
      else if (data.op === 'cancel' && claim(peerId, str(data.me))) accepted.delete(str(data.me));
      else if (data.op === 'no' && asking?.peerId === peerId && asking.req === data.req) {
        finish({
          ok: false,
          message: data.reason === 'full' ? `Ekipa gracza ${asking.author} jest już pełna.` : `${asking.author}: ogłoszenie nieaktualne.`,
        });
      }
    },
    roster(players: MultiplayerPlayer[], localPeerId: string | null): void {
      // A new id after a reconnect: the others have dropped what they heard from the old one
      const renamed = !!localPeerId && localPeerId !== myPeerId;
      myPeerId = localPeerId;
      const next = new Map(players.filter((p) => p.peerId !== localPeerId).map((p) => [p.peerId, p.nickname]));
      const somebodyNew = [...next.keys()].some((id) => !others.has(id));
      others = next;
      for (const [id, peer] of peerOf) if (!next.has(peer)) peerOf.delete(id);
      for (const peer of held.keys()) if (!next.has(peer)) held.delete(peer);
      if (!isHaliniarstwoOn()) return;
      keepCrewAdsOf(new Set(next.keys()));
      if (asking && !next.has(asking.peerId)) finish({ ok: false, message: `${asking.author} nie ma już w pokoju.` });
      for (const [peer, { nickname, msg }] of [...held]) onHello(peer, nickname, msg);
      if (somebodyNew || renamed) announce(true);
    },
  };
}
