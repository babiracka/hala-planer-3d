import { useSyncExternalStore } from 'react';
import { isOnSite } from '../city/bounds';
import { acceptOrder, colorName, CONDITIONS, getOffers, hasOrder, type Condition } from '../economy/orders';
import { fencePrice, isStolen, nearestFence } from '../economy/theft';
import { isEconomyOn, zl } from '../economy/wallet';
import { stationGoal } from '../fuel/stations';
import { beep } from '../gambling/sound';
import { doMovingAction, getMovingView } from '../moving/moving';
import { getMonth, getRent, hasBailiff, isRoundOn } from '../rent/rentStore';
import { monthOf, rentPerPlayer } from '../rent/rules';
import { isTrafficOn } from '../traffic/trafficSettings';
import { trafficClock } from '../traffic/trafficSim';
import { CATALOG, type SceneObject } from '../types';
import { getBogdanShuttleSnapshot } from '../utils/bogdanShuttle';
import { rig } from '../utils/trailer';
import { CLOCK_GOAL, isZenekAway, lead, noRent } from './modes';
import { getPhone, setPhone } from './phoneStore';

/**
 * Messages from the people of the game. They stay on this device, there are few of them, and each is about something
 * that is there right now: a car Zenek pays for, Bogdan's trailer standing empty. The answers do what they say.
 */
export type Who = 'zenek' | 'bogdan' | 'owner';
export const PEOPLE: Record<Who, { name: string; color: string }> = {
  zenek: { name: 'Zenek', color: '#748ffc' },
  bogdan: { name: 'Bogdan', color: '#ffa94d' },
  owner: { name: 'Właściciel hali', color: '#63c5a0' },
};

interface Answer {
  label: string;
  /** What they write back */
  run: () => string;
}
export interface PhoneMessage {
  id: number;
  who: Who;
  /** Our own answer */
  mine: boolean;
  text: string;
  at: number;
  /** Still waiting for one of them */
  answers: readonly Answer[];
}

const KEPT = 30;
/** An offer nobody answered is off after this */
const VALID_MS = 10 * 60_000;

let messages: readonly PhoneMessage[] = [];
let seen = 0;
let ids = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useMessages = (): readonly PhoneMessage[] => useSyncExternalStore(subscribe, () => messages);
export const useUnread = (): number => useSyncExternalStore(subscribe, () => messages.filter((m) => m.id > seen && !m.mine).length);
export const isUnread = (m: PhoneMessage): boolean => m.id > seen;

function change(next: readonly PhoneMessage[]): void {
  messages = next.slice(-KEPT);
  listeners.forEach((fn) => fn());
}
export function readAll(): void {
  if (seen === ids) return;
  seen = ids;
  listeners.forEach((fn) => fn());
}
function add(who: Who, text: string, answers: readonly Answer[] = [], mine = false): void {
  // A new offer replaces the old one: nobody waits for two answers at once
  const before = answers.length ? messages.map((m) => (m.who === who && m.answers.length ? { ...m, answers: [] } : m)) : messages;
  change([...before, { id: ++ids, who, mine, text, at: Date.now(), answers }]);
}

/** Push a system/landlord/crew message straight into the phone chat */
export function pushPhoneMessage(who: Who, text: string): void {
  add(who, text);
}

export function answer(id: number, i: number): void {
  const m = messages.find((o) => o.id === id);
  const chosen = m?.answers[i];
  if (!m || !chosen) return;
  change(messages.map((o) => (o === m ? { ...o, answers: [] } : o)));
  add(m.who, chosen.label, [], true);
  add(m.who, chosen.run());
  readAll();
}

export function ping(): void {
  if (getPhone().muted) return;
  beep(880, 0, 0.07, 0.07);
  beep(1175, 0.09, 0.1, 0.07);
}

// --- What they have to say ------------------------------------------------------------------------

export interface World { x: number; z: number; driving: SceneObject | null; objects: readonly SceneObject[] }

interface Note { text: string; answers: Answer[] }

const REST_MS = 12 * 60_000;
const REFUSED_MS = 25 * 60_000;
/** Between any two messages */
const APART_MS = 5 * 60_000;
/** After coming into the game: first look around */
const quiet: Record<Who, number> = { bogdan: Date.now() + 2 * 60_000, zenek: Date.now() + 4 * 60_000, owner: Date.now() + 8 * 60_000 };
let nextAny = 0;

const later = (who: Who, back: string): Answer => ({ label: 'Nie dziś', run: () => { quiet[who] = Date.now() + REFUSED_MS; return back; } });

/** The terms of economy/orders.ts in his own words */
const TERMS: Record<Condition, string> = {
  clean: 'Tylko bez wgnieceń, szpachlę poznam od razu',
  fast: 'Klient już czeka, więc szybko',
  quiet: 'Najpierw zgub policję, potem przyjeżdżaj',
};
function fromZenek({ x, z, driving }: World): Note | null {
  if (!isEconomyOn() || isZenekAway()) return null;
  if (driving && isStolen(driving.id)) {
    if (hasOrder()) return null;
    const goal = stationGoal(nearestFence(x, z));
    return {
      text: `Podobno jeździsz nieswoim autem. ${CATALOG[driving.kind].shortName} w tym stanie to u mnie ${zl(fencePrice(driving))}. Przywieziesz?`,
      answers: [{ label: 'Jadę', run: () => { lead(goal); return 'Czekam przy dystrybutorach. Bez ogona proszę.'; } }, later('zenek', 'Twoja sprawa. Tylko nie parkuj pod domem.')],
    };
  }
  if (hasOrder() || !isTrafficOn()) return null;
  const offers = getOffers(x, z);
  const o = offers[Math.floor(Math.random() * offers.length)];
  if (!o) return null;
  const { minutes } = CONDITIONS[o.condition];
  return {
    text: `Mam klienta na auto: ${CATALOG[o.kind].name}, kolor ${colorName(o)}. Ostatnio widziane: ${o.area}. Płacę ${zl(o.pay)}. ${TERMS[o.condition]}.`,
    answers: [
      {
        label: 'Biorę',
        run: () => {
          if (hasOrder()) return 'Najpierw skończ tamto zlecenie.';
          acceptOrder(o);
          return `No to masz ${minutes} minut. Namiar jest w GPS.`;
        },
      },
      later('zenek', 'Dobra, zadzwonię do kogoś innego.'),
    ],
  };
}

/** From here Bogdan can see us (m) */
const NEAR_HALL = 1500;
const toTrailer = () => ({ x: rig.x, z: rig.z, name: 'Laweta Bogdana', radius: 6 });
function fromBogdan({ x, z, driving, objects }: World): Note | null {
  if (!rig.exists || rig.load || rig.guest || getMovingView().job || !isOnSite(rig.x, rig.z)) return null;
  if (Math.hypot(rig.x - x, rig.z - z) > NEAR_HALL) return null;
  const lorry = objects.find((o) => o.kind === 'bmw_f11_laweta');
  if (driving && lorry && driving.id !== lorry.id && rig.hitch === lorry.id && CATALOG[driving.kind].category === 'car' && getBogdanShuttleSnapshot().phase === 'idle') {
    return {
      text: `Stoję pod halą z pustą lawetą. Podjedź pod najazdy, to zawiozę ci auto na Tor Krzywa (${CATALOG[driving.kind].shortName} wejdzie).`,
      answers: [{ label: 'Podjeżdżam', run: () => { lead(toTrailer()); return 'To podjedź blisko, resztą się zajmę.'; } }, later('bogdan', 'Spoko, idę po kebaba.')],
    };
  }
  return {
    text: 'Laweta stoi pusta, a ludzie pytają o przewóz mebli. Weźmiesz jedną przeprowadzkę?',
    answers: [
      {
        label: 'Biorę',
        run: () => {
          if (getMovingView().action?.id === 'offer') {
            // The packing list takes over the keys once the phone has let go of them
            setPhone({ open: false });
            window.setTimeout(doMovingAction, 0);
          }
          else lead(toTrailer());
          return 'Przyczepa jest pod halą. Pasów mało, więc wiąż to, co się chwieje.';
        },
      },
      later('bogdan', 'Jasne, kanapa poczeka.'),
    ],
  };
}

/** The rent of the month this player has got to */
function fromOwner(): Note | null {
  if (isRoundOn() || noRent()) return null;
  const month = getMonth();
  return {
    text: `Czynsz za ${monthOf(month).name.toLowerCase()} to ${zl(rentPerPlayer(month))} od osoby. ${hasBailiff() ? 'Zapłacicie, to komornik odklei się od auta.' : 'Jak zadzwonicie z hali, będę o 21:37.'}`,
    answers: [
      { label: 'Zbieramy', run: () => { lead(CLOCK_GOAL); return 'Zadzwoń spod zegara w hali, wtedy ruszam.'; } },
      later('owner', 'Poczekam. Hala nie ucieknie, czynsz też nie.'),
    ],
  };
}

const SOURCES: Record<Who, (w: World) => Note | null> = { zenek: fromZenek, bogdan: fromBogdan, owner: fromOwner };

/** Every few seconds while nothing more important goes on: maybe somebody has a reason to write */
export function stepMessages(w: World): void {
  const now = Date.now();
  if (messages.some((m) => m.answers.length && now - m.at > VALID_MS)) change(messages.map((m) => (now - m.at > VALID_MS ? { ...m, answers: [] } : m)));
  // Somebody still waits for an answer
  if (now < nextAny || messages.some((m) => m.answers.length)) return;
  for (const who of ['bogdan', 'zenek', 'owner'] as const) {
    if (now < quiet[who]) continue;
    const note = SOURCES[who](w);
    if (!note) continue;
    write(who, note);
    return;
  }
}
function write(who: Who, note: Note): void {
  quiet[who] = Date.now() + REST_MS;
  nextAny = Date.now() + APART_MS;
  add(who, note.text, note.answers);
}

const NOTHING: Record<Who, () => string> = {
  zenek: () => (!isEconomyOn() ? 'Za darmo to ja nie pracuję. Włącz pieniądze.'
    : isZenekAway() ? 'Jestem na urlopie. Aut w tym miesiącu nie biorę.' : hasOrder() ? 'Masz już jedno zlecenie. Najpierw ono.'
      : !isTrafficOn() ? 'Pusto na ulicach, nie ma czego brać. Włącz ruch.' : 'Tutaj nic dla ciebie nie mam. Napisz, jak będziesz w mieście.'),
  bogdan: () => (!rig.exists ? 'Nie mam lawety, to i roboty nie ma.' : getMovingView().job ? 'Najpierw dowieź tamte meble.'
    : rig.load || rig.guest ? 'Na lawecie stoi auto. Jak zjedzie, to pogadamy.' : 'Laweta jest teraz za daleko. Zagadaj pod halą.'),
  owner: () => {
    const { round, total } = getRent();
    if (!round) return 'Bez ruchu na ulicach i policji czynszu nie zbieram. Włącz jedno i drugie.';
    const minutes = Math.ceil((round.endsAt - trafficClock()) / 60);
    if (total >= round.rent) return 'Podobno macie całość. Zadzwoń spod zegara, przyjadę wcześniej.';
    return minutes > 0 ? `Brakuje ${zl(round.rent - total)}. Będę za ${minutes} min.` : 'Już liczę.';
  },
};
/** From the contacts: we ask first, so nobody waits for their time */
export function ask(who: Who, w: World): void {
  add(who, 'Masz coś dla mnie?', [], true);
  const note = SOURCES[who](w);
  if (note) write(who, note);
  else add(who, NOTHING[who]());
}

if (import.meta.env.DEV) {
  (window as unknown as { __phone?: unknown }).__phone = { messages: () => messages, hurry: () => { quiet.bogdan = quiet.zenek = quiet.owner = nextAny = 0; } };
}
