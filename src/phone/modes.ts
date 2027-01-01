import type { LucideIcon } from 'lucide-react';
import {
  Ambulance, Armchair, Beer, Bike, Camera, Car, CarFront, Dices, Flag, Gauge, GraduationCap, HandCoins, Headphones, KeyRound, Landmark, MapPinned, Mountain, Package, PartyPopper, Recycle, Rocket, Spade, Stamp, Timer,
  Ticket, Tornado, Tractor, TramFront, Trophy, Users, VenetianMask, Warehouse,
} from 'lucide-react';
import { barGoal, nearestBar } from '../bar/places';
import { showClues } from '../barn/barnKey';
import { getChameleon, isInRound, mineIn, sendChameleon } from '../chameleon/round';
import type { RoundCar } from '../chameleon/types';
import { GOKART_AREA, isInArea, KRZYWA, POZNAN, SOWIE, type WorldArea } from '../city/bounds';
import { showCityNotice } from '../city/cityNotice';
import { lotGoal } from '../dealer/lot';
import { AREAS } from '../discovery/areas';
import { isFound } from '../discovery/progress';
import { EVENTS } from '../events/catalog';
import { amIn, answerEvent, canEnter, getEvent, startBlock, startEvent } from '../events/events';
import { isLeader } from '../events/world';
import { convertersHeld } from '../economy/converters';
import { nearestScrapyard, scrapyardGoal } from '../economy/scrapyards';
import { nearestFence } from '../economy/theft';
import { funds, isEconomyOn } from '../economy/wallet';
import { nearestStation, stationGoal } from '../fuel/stations';
import { casinoGoal, nearestCasino, speedwayGoal } from '../gambling/places';
import { partyniceGoal } from '../horses/track';
import { courierGoal, getCourier } from '../courier/courier';
import { loadOf } from '../kukirin/cargo';
import { setGpsGoal, type GpsGoal } from '../gps/navigation';
import { hospitalGoal, nearestHospital } from '../kukirin/hospitals';
import { EXAM_FEE, getExamView } from '../licence/exam';
import { EXAM_START } from '../licence/route';
import { LOTS } from '../meet/lots';
import { isMeetOn, startMeet } from '../meet/meet';
import { doMovingAction, getMovingView } from '../moving/moving';
import { nearestOffice, officeGoal } from '../office/offices';
import { PLATE_PRICE } from '../office/price';
import { isPoliceOn } from '../police/policeSettings';
import { RADARS, radarRecords } from '../police/radars';
import { STAGES } from '../race/stages';
import { trailGoal, TRAILS } from '../offroad/trails';
import { isInHall, isRoundOn, roundMonth } from '../rent/rentStore';
import { isSeen, sightGoal, SIGHTS } from '../sights/sights';
import { zoneGoal } from '../speedzone/MapZones';
import { starsFor, ZONES, zoneRecords } from '../speedzone/zones';
import { JUMPS } from '../stunts/jumps';
import { jumpGoal } from '../stunts/MapJumps';
import { jumpRecords, starsOf } from '../stunts/stuntStore';
import { isInTandem, setTandem } from '../tandem/tandemStore';
import { pressTram, tramStartNear } from '../tramrace/tramRun';
import { getTramView } from '../tramrace/tramStore';
import { isTrafficOn } from '../traffic/trafficSettings';
import { transitServices } from '../traffic/transitSim';
import { requestTripTo } from '../travel/regionTrip';
import { STOPS, TRAM } from '../travel/stops';
import { teleportBlock } from '../travel/teleport';
import { KART_SITES } from '../utils/kartTracks';
import { TOR_KRZYWA_ENTRY_CHUTE } from '../utils/raceTrack';
import { rig } from '../utils/trailer';
import { isNormalMode } from '../mode/gameMode';

/**
 * Everything there is to do in the game, in one list. A new mode is one more entry in MODES: the phone lists it,
 * suggests it when it fits, and its button does what `run` says (by default: GPS to `place`).
 */

/** What an entry may ask about; made afresh every time the list is looked at */
export interface PhoneContext {
  x: number;
  z: number;
  /** The car we are at the wheel of */
  carId: string | null;
  passenger: boolean;
  /** People in the room, ourselves included: 1 = alone */
  people: number;
  /** Opens the race editor on the big map */
  planRace: () => void;
  /** The car we would bring to a round of "Kameleon" */
  bringCar: () => RoundCar | null;
}

export interface Mode {
  id: string;
  name: string;
  /** One or two short sentences: what it is and how it starts once we are there */
  text: string;
  icon: LucideIcon;
  /** Two of the same kind are rarely suggested together */
  kind: 'jazda' | 'tor' | 'kasa' | 'luz' | 'ekipa';
  /** How many people it takes; 1 when left out */
  people?: number;
  /** Not for a walk: a car is needed there */
  car?: boolean;
  /** The least money one needs (zł) */
  money?: number;
  /** Brings money in: suggested sooner to those who have none */
  earns?: boolean;
  /** Where it is, null = right here, wherever we are */
  place?: (c: PhoneContext) => GpsGoal | null;
  /** Why not now, null = go ahead. The number of people and the money are checked for every mode anyway */
  blocked?: (c: PhoneContext) => string | null;
  /** Label of the button; „Prowadź” when left out */
  button?: string | ((c: PhoneContext) => string);
  /** What the button does. The phone is already closed. When left out: GPS to `place` */
  run?: (c: PhoneContext) => void;
}

type At = { x: number; z: number };
const away = (c: At, p: At): number => Math.hypot(p.x - c.x, p.z - c.z);
const nearestOf = <T extends At>(c: At, list: readonly T[]): T | null => list.reduce<T | null>((a, b) => (a && away(c, a) <= away(c, b) ? a : b), null);

export function lead(goal: GpsGoal | null): void {
  if (goal && setGpsGoal(goal)) showCityNotice(`GPS: ${goal.name}`);
}

const noTraffic = (): string | null => (isTrafficOn() ? null : 'Włącz ruch uliczny');
const inSowie = (c: At): boolean => isInArea(SOWIE, c.x, c.z);
const inKrzywa = (c: At): boolean => isInArea(KRZYWA, c.x, c.z);
export const krzywaGoal = (): GpsGoal => ({ x: TOR_KRZYWA_ENTRY_CHUTE.xCenter, z: TOR_KRZYWA_ENTRY_CHUTE.zPaddock, name: 'Tor Krzywa', radius: 10 });
const inGokart = (c: At): boolean => isInArea(GOKART_AREA, c.x, c.z);
const inPoznan = (c: At): boolean => isInArea(POZNAN, c.x, c.z);
/** A trip to another region goes only at the wheel */
export const noTrip = (c: PhoneContext): string | null => (isRoundOn() ? 'W trakcie rundy nie ma dalekich wyjazdów' : c.carId ? teleportBlock(c.carId, c.passenger) : 'Wsiądź do auta, wtedy przeniesiemy cię na miejsce');

/** On the way to another region: a jump, or the long way round in the normal mode */
export const tripBlock = (c: PhoneContext): string | null => (isNormalMode() ? null : noTrip(c));
export const tripTo = (area: WorldArea): void => (isNormalMode() ? lead({ ...area.start!, name: area.name, radius: 30 }) : requestTripTo(area));
export const tripLabel = (label: string): string => (isNormalMode() ? 'Prowadź' : label);

export const KART_GOALS = KART_SITES.map((s) => ({ id: s.id, ...s.gate, name: s.name, radius: s.id === 'gokart' ? 25 : 12 }));
const kartGoal = (c: At) => nearestOf(c, isNormalMode() ? KART_GOALS.filter((g) => g.id !== 'gokart') : KART_GOALS)!;
/** Only GoKart Poznań is beyond the roads of the game */
const kartTrip = (c: At): boolean => kartGoal(c).id === 'gokart' && !inGokart(c);

const nearestZone = (c: At) => {
  const all = ZONES.map((z) => ({ id: z.id, x: z.x[0], z: z.z[0], stars: starsFor(z, zoneRecords.ownBest(z.id)) }));
  return nearestOf(c, all.filter((z) => z.stars < 3)) ?? nearestOf(c, all);
};
const nearestJump = (c: At) => {
  const all = JUMPS.map((j) => ({ id: j.id, x: j.start[0], z: j.start[1], stars: starsOf(j, jumpRecords.ownBest(j.id)) }));
  return nearestOf(c, all.filter((j) => j.stars < 3)) ?? nearestOf(c, all);
};
const nearestStage = (c: At): GpsGoal | null => {
  const s = nearestOf(c, STAGES.map((stage) => ({ name: stage.name, ...stage.route.points[0] })));
  return s && { x: s.x, z: s.z, name: `Start: ${s.name}`, radius: 20 };
};
const nearestTrail = (c: At) => nearestOf(c, TRAILS.map((t) => ({ ...t, ...t.route.points[0] })));
const nearTrail = (c: At): boolean => { const t = nearestTrail(c); return !!t && away(c, t) < 150; };
const nearestTram = (c: At): GpsGoal | null => {
  const p = nearestOf(c, STOPS.flatMap((s) => (s.kind & TRAM ? s.posts.map(({ x, z }) => ({ x, z, name: s.name })) : [])));
  return p && { ...p, name: `Tramwaj: ${p.name}`, radius: 15 };
};
/** In front of the clock in the hall, where the owner is called (rent/RentHud.tsx) */
export const CLOCK_GOAL: GpsGoal = { x: 1.5, z: 1.8, name: 'Zegar w hali', radius: 4 };
export const noRent = (): string | null => noTraffic() ?? (isPoliceOn() ? null : 'Włącz policję');
/** One month a year Zenek buys nothing */
export const isZenekAway = (): boolean => roundMonth()?.fenceShut === true;
const rally = {
  // Before the trip there is no way to lead along: the place only says how far it is
  place: (c: PhoneContext) => (inSowie(c) ? nearestStage(c) : { ...SOWIE.start!, name: SOWIE.name }),
  blocked: (c: PhoneContext) => (inSowie(c) ? null : tripBlock(c)),
  button: (c: PhoneContext) => (inSowie(c) ? 'Wybierz odcinek' : tripLabel('Jedź w góry')),
  run: (c: PhoneContext) => (inSowie(c) ? c.planRace() : tripTo(SOWIE)),
};
/** The middle of a car park has rows of parked cars around it; the mill has none */
const PARKED = LOTS.slice(1);

/** The events of the room (src/events): the leader starts one from here, the others get in while it is open */
const EVENT_MODES: readonly Mode[] = EVENTS.map((def, i) => {
  const isOn = () => getEvent()?.ev === i;
  return {
    id: `event-${i}`, name: `Wydarzenie: ${def.name}`, icon: PartyPopper, kind: 'ekipa', people: def.solo ? 1 : 2, car: true, text: def.text(0),
    blocked: () => {
      const ev = getEvent();
      if (ev && isOn()) return amIn(ev) ? 'Bierzesz już udział' : canEnter(ev) ? null : 'Zapisy są już zamknięte';
      return isLeader() ? startBlock(i) : 'Zaczyna je prowadzący pokój';
    },
    button: () => (isOn() ? 'Dołącz' : 'Ogłoś'),
    run: () => (isOn() ? answerEvent(true) : startEvent(i)),
  };
});

export const MODES: readonly Mode[] = [
  {
    id: 'race', name: 'Wyścig', icon: Flag, kind: 'jazda', earns: true,
    text: 'Stawiasz bramki na mapie i jedziesz: sprint, okrążenia albo ćwierć mili. Sam na czas albo ze znajomymi.',
    button: 'Zaplanuj', run: (c) => c.planRace(),
  },
  {
    id: 'zones', name: 'Odcinkowy pomiar', icon: Gauge, kind: 'jazda', car: true, earns: true,
    text: 'Średnia między kamerami, trzy gwiazdki do zdobycia. Po mecie możesz wysłać link ze swoim duchem.',
    place: (c) => { const z = nearestZone(c); return z && zoneGoal(z.id); },
  },
  {
    id: 'jumps', name: 'Skoki kaskaderskie', icon: Rocket, kind: 'jazda', car: true, earns: true,
    text: 'Rampy na dachach parkingów, nad Odrą, Oławą i torami. Rozpędź się i wyląduj na suchym.',
    place: (c) => { const j = nearestJump(c); return j && jumpGoal(j.id); },
  },
  {
    id: 'tram', name: 'Wyścig z tramwajem', icon: TramFront, kind: 'jazda', car: true, earns: true,
    text: 'Stań autem przy przystanku, a motorniczy da ci znać, kiedy rusza. Czerwone światła kosztują sekundy.',
    place: (c) => nearestTram(c),
    blocked: noTraffic,
    button: () => (getTramView().offer && !getTramView().waiting ? 'Ścigaj się' : 'Prowadź'),
    run: (c) => {
      const { offer, waiting, run } = getTramView();
      if (waiting || run) return;
      if (offer) return pressTram();
      // Far from the city the timetables are not loaded yet: the nearest stop will do
      if (!transitServices().length) return lead(nearestTram(c));
      const from = tramStartNear(c.x, c.z);
      if (from) lead({ x: from.x, z: from.z, name: `Tramwaj: ${from.name}`, radius: 15 });
      else showCityNotice('Z okolicznych przystanków nie ma uczciwego wyścigu');
    },
  },
  {
    id: 'offroad', name: 'Trasa terenowa', icon: Tractor, kind: 'jazda', car: true, earns: true,
    text: 'Błoto, brody, garby i leśne zjazdy. Dojedź na start, a potem wybierz trasę w „Zaplanuj wyścig”, żeby pojechać na czas.',
    place: (c) => { const t = nearestTrail(c); return t && trailGoal(t); },
    button: (c) => (nearTrail(c) ? 'Zaplanuj' : 'Prowadź'),
    run: (c) => { const t = nearestTrail(c); if (nearTrail(c)) c.planRace(); else if (t) lead(trailGoal(t)); },
  },
  {
    id: 'rally', name: 'Odcinek rajdowy', icon: Mountain, kind: 'jazda', car: true, earns: true,
    text: 'Góry Sowie na czas, pilot czyta zakręty. Można połączyć kilka etapów z serwisem pomiędzy.',
    ...rally,
  },
  {
    id: 'pilot', name: 'Rajd z pilotem', icon: Headphones, kind: 'ekipa', people: 2, car: true, earns: true,
    text: 'Kierowca nie widzi mapy ani notatek. Kumpel z fotela obok dyktuje mu zakręty.',
    ...rally,
  },
  {
    id: 'meet', name: 'Spot na parkingu', icon: Users, kind: 'ekipa', people: 2, car: true, earns: true,
    text: 'Zwołujesz wszystkich z pokoju, głosujecie mrugając światłami. Hałas ściąga policję.',
    place: (c) => { const l = nearestOf(c, LOTS); return l && { x: l.x, z: l.z, name: l.name, radius: l.radius }; },
    blocked: () => (isMeetOn() ? 'Spot już trwa' : null),
    button: 'Zwołaj',
    run: (c) => {
      const lot = nearestOf(c, LOTS);
      if (!lot) return;
      startMeet(LOTS.indexOf(lot));
      lead({ x: lot.x, z: lot.z, name: lot.name, radius: lot.radius });
    },
  },
  {
    id: 'chameleon', name: 'Kameleon', icon: VenetianMask, kind: 'ekipa', people: 2, earns: true,
    text: 'Jedna osoba udaje zwykłego kierowcę w ruchu Wrocławia, reszta ma ją rozpoznać i stuknąć. Auta czekają na starcie.',
    blocked: () => {
      const { state } = getChameleon();
      if (state && state.phase !== 'lobby' && state.phase !== 'finished') return 'Runda już trwa';
      return mineIn(state) ? 'Jesteś już na liście' : null;
    },
    button: () => (getChameleon().state ? 'Dołącz' : 'Zagraj'),
    run: (c) => sendChameleon({ type: 'join', car: c.bringCar() }),
  },
  {
    id: 'tandem', name: 'Drift w parze', icon: Tornado, kind: 'tor', car: true, earns: true,
    text: 'Jedna osoba prowadzi bokiem, druga trzyma się jak najbliżej, potem zamiana. Sam gonisz własnego ducha.',
    blocked: (c) => (!c.carId ? isNormalMode() ? 'Wsiądź za kierownicę' : 'Wsiądź za kierownicę, przeniesiemy cię na start' : isInTandem() ? 'Już jedziesz w parze' : isInRound() ? 'Trwa runda Kameleona' : null),
    button: 'Wybierz tor', run: () => setTandem({ menu: true }),
  },
  {
    id: 'rent', name: 'Czynsz do 21:37', icon: HandCoins, kind: 'ekipa',
    text: 'Niecałe 22 minuty na uzbieranie czynszu. Do sejfu idzie gotówka z tej rundy, liczą się też kradzione auta w hali.',
    place: () => CLOCK_GOAL,
    blocked: noRent,
    button: 'Do hali',
    run: (c) => (isInHall(c.x, c.z) ? showCityNotice('Do właściciela dzwonisz przy zegarze nad kanapą') : lead(CLOCK_GOAL)),
  },
  {
    id: 'orders', name: 'Robota u Zenka', icon: KeyRound, kind: 'kasa', earns: true,
    text: 'Zenek szuka konkretnych aut i płaci gotówką. Zlecenia odbierasz na jego stacji.',
    place: (c) => stationGoal(nearestFence(c.x, c.z)),
    blocked: () => (!isEconomyOn() ? 'Pieniądze są wyłączone' : isZenekAway() ? 'Zenek jest na urlopie' : noTraffic()),
  },
  {
    id: 'converters', name: 'Katalizatory', icon: Recycle, kind: 'kasa', earns: true,
    text: 'Pod zaparkowanym autem wytniesz katalizator. Skup złomu nie zadaje pytań.',
    place: (c) => {
      if (convertersHeld()) return scrapyardGoal(nearestScrapyard(c.x, c.z));
      const lot = nearestOf(c, PARKED);
      return lot && { x: lot.x, z: lot.z, name: `Parking: ${lot.name}`, radius: 30 };
    },
    blocked: () => (isEconomyOn() ? null : 'Pieniądze są wyłączone'),
    button: () => (convertersHeld() ? 'Do skupu' : 'Na parking'),
  },
  {
    id: 'kukirin', name: 'Kukiriniarze', icon: Ambulance, kind: 'kasa', car: true, earns: true,
    text: 'Jeżdżą po ulicach na hulajnogach. Potrąconego zawieź na SOR, im szybciej, tym lepiej płacą. Hulajnogę weźmie skup złomu. Pieszo zajdź mu drogę i zabierz ją dla siebie.',
    place: (c) => {
      const load = loadOf(c.carId);
      return load.riders.length || !load.scooters.length ? hospitalGoal(nearestHospital(c.x, c.z)) : scrapyardGoal(nearestScrapyard(c.x, c.z));
    },
    blocked: () => (isEconomyOn() ? noTraffic() : 'Pieniądze są wyłączone'),
    button: (c) => (!loadOf(c.carId).riders.length && loadOf(c.carId).scooters.length ? 'Na złom' : 'Na SOR'),
  },
  {
    id: 'courier', name: 'Kurs z Nadodrza', icon: Package, kind: 'kasa', car: true, earns: true,
    text: 'Handlarz na Nadodrzu daje mefedron do rozwiezienia po mieście. Spóźnisz się, płacą połowę. Policja zabiera wszystko.',
    place: courierGoal,
    blocked: () => (isEconomyOn() ? null : 'Pieniądze są wyłączone'),
    button: () => (getCourier().run ? 'Do klienta' : 'Po towar'),
  },
  {
    id: 'moving', name: 'Przeprowadzka', icon: Armchair, kind: 'kasa', earns: true,
    text: 'Meble na przyczepę, za mało pasów i kawałek miasta do przejechania. Zaczynasz przy przyczepie pod halą.',
    place: () => (rig.exists ? { x: rig.x, z: rig.z, name: 'Przyczepa', radius: 6 } : null),
    blocked: () => (!rig.exists ? 'Nie masz przyczepy' : getMovingView().job ? 'Meble już jadą' : rig.load || rig.guest ? 'Na przyczepie stoi auto' : null),
    button: () => (getMovingView().action?.id === 'offer' ? 'Pakujemy' : 'Prowadź'),
    run: () => (getMovingView().action?.id === 'offer' ? doMovingAction() : lead({ x: rig.x, z: rig.z, name: 'Przyczepa', radius: 6 })),
  },
  {
    id: 'exam', name: 'Egzamin na prawko', icon: GraduationCap, kind: 'luz', money: EXAM_FEE, earns: true,
    text: 'Trasa po mieście z egzaminatorem na fotelu obok. Kumpel z pokoju może go zastąpić. Bez auta dostaniesz egzaminacyjne.',
    place: () => ({ ...EXAM_START, radius: 12 }),
    blocked: () => (getExamView().driving ? 'Właśnie zdajesz' : noTraffic() ?? (isPoliceOn() ? null : 'Włącz policję')),
  },
  {
    id: 'dealer', name: 'Komis', icon: Car, kind: 'luz',
    text: 'Igła i Syn. Obejrzyj, przejedź się i znajdź usterki, zanim zapłacisz. Swoje auto też tu sprzedasz.',
    place: lotGoal, blocked: () => (isEconomyOn() ? null : 'Pieniądze są wyłączone'),
  },
  {
    id: 'office', name: 'Urząd komunikacji', icon: Stamp, kind: 'luz', money: PLATE_PRICE,
    text: 'Tablice z własnym numerem dla dowolnego z twoich aut. Okienko 3.',
    place: (c) => officeGoal(nearestOffice(c.x, c.z)),
  },
  {
    id: 'casino', name: 'Kasyno', icon: Spade, kind: 'luz', money: 50,
    text: 'Ruletka, blackjack i automaty. Żetony od 50 zł.',
    place: (c) => casinoGoal(nearestCasino(c.x, c.z)), blocked: () => (isEconomyOn() ? null : 'Pieniądze są wyłączone'),
  },
  {
    id: 'horses', name: 'Wyścigi konne', icon: Ticket, kind: 'luz', money: 10,
    text: 'Tor Partynice. Gonitwa co kilka minut, zakłady od 10 zł w kasie totalizatora naprzeciwko mety.',
    place: partyniceGoal, blocked: () => (isEconomyOn() ? null : 'Pieniądze są wyłączone'),
  },
  {
    id: 'speedway', name: 'Żużel na Olimpijskim', icon: Bike, kind: 'luz', money: 50,
    text: 'Bieg co dwie i pół minuty. Obstaw w budce za bramą i patrz, jak jadą. Stawki od 50 zł.',
    place: speedwayGoal, blocked: () => (isEconomyOn() ? null : 'Pieniądze są wyłączone'),
  },
  {
    id: 'slots', name: 'Automat na stacji', icon: Dices, kind: 'luz', money: 10,
    text: 'Jednoręki bandyta przy bankomacie. Żetony od 10 zł, podejdź do niego pieszo.',
    place: (c) => stationGoal(nearestStation(c.x, c.z)), blocked: () => (isEconomyOn() ? null : 'Pieniądze są wyłączone'),
  },
  {
    id: 'bar', name: 'Bilard i lotki', icon: Beer, kind: 'luz',
    text: 'Partia ze stałym bywalcem baru, o stawkę albo o nic.',
    place: (c) => barGoal(nearestBar(c.x, c.z)),
  },
  {
    id: 'krzywa', name: 'Tor Krzywa', icon: Timer, kind: 'tor', car: true, earns: true,
    text: 'Czas okrążenia mierzysz, wjeżdżając między pachołki od strony padoku.',
    place: krzywaGoal,
    blocked: (c) => (inKrzywa(c) ? null : tripBlock(c)),
    button: (c) => (inKrzywa(c) ? 'Prowadź' : tripLabel('Jedź na tor')),
    run: (c) => (inKrzywa(c) ? lead(krzywaGoal()) : tripTo(KRZYWA)),
  },
  {
    id: 'poznan', name: 'Tor Poznań', icon: Trophy, kind: 'tor', car: true, earns: true,
    text: 'Cała nitka w skali 1:1 i tor kartingowy obok.',
    place: () => ({ ...POZNAN.start!, name: POZNAN.name, radius: 12 }),
    blocked: (c) => (inPoznan(c) ? null : tripBlock(c)),
    button: (c) => (inPoznan(c) ? 'Prowadź' : tripLabel('Jedź na tor')),
    run: (c) => (inPoznan(c) ? lead({ ...POZNAN.start!, name: POZNAN.name, radius: 12 }) : tripTo(POZNAN)),
  },
  {
    id: 'gokart', name: 'Gokarty', icon: CarFront, kind: 'tor', car: true, earns: true,
    text: isNormalMode() ? 'Najbliższy z pięciu torów we Wrocławiu i na Bielanach. Karty czekają na miejscu, czas liczy się sam.' : 'Najbliższy tor: pięć jest we Wrocławiu i na Bielanach, jeden w Poznaniu. Karty czekają na miejscu, czas liczy się sam.',
    place: kartGoal,
    blocked: (c) => (kartTrip(c) ? noTrip(c) : null),
    button: (c) => (kartTrip(c) ? 'Jedź na tor' : 'Prowadź'),
    run: (c) => (kartTrip(c) ? requestTripTo(GOKART_AREA) : lead(kartGoal(c))),
  },
  {
    id: 'radars', name: 'Zdjęcie z fotoradaru', icon: Camera, kind: 'jazda', car: true, earns: true,
    text: 'Każdy fotoradar pamięta twój rekord prędkości. Mandat też przyśle.',
    place: (c) => {
      const all = RADARS.map((r, i) => ({ x: r.x, z: r.z, i }));
      const r = nearestOf(c, all.filter(({ i }) => radarRecords.ownBest(i) === null)) ?? nearestOf(c, all);
      return r && { x: r.x, z: r.z, name: 'Fotoradar', radius: 20 };
    },
    blocked: () => (isPoliceOn() ? null : 'Włącz policję'),
  },
  {
    id: 'barns', name: 'Auta w stodołach', icon: Warehouse, kind: 'luz', earns: true,
    text: 'Zdjęcie i jedno zdanie, resztę znajdujesz sam. Wrak wraca na lawecie, a w hali czeka go remont.',
    button: 'Wskazówki', run: showClues,
  },
  {
    id: 'sights', name: 'Zwiedzanie zabytków', icon: Landmark, kind: 'luz', earns: true,
    text: 'Podjedź pod zabytek, zwolnij i wybierz „Zwiedzaj”. Odkryty staje na mapie jako model.',
    place: (c) => { const s = nearestOf(c, SIGHTS.filter(({ id }) => !isSeen(id))); return s && sightGoal(s); },
    blocked: () => (SIGHTS.every(({ id }) => isSeen(id)) ? 'Wszystkie zabytki już odkryte' : null),
  },
  {
    id: 'discovery', name: 'Nowa okolica', icon: MapPinned, kind: 'luz', earns: true,
    text: isNormalMode() ? 'Wjedź tam, gdzie mapa jest jeszcze zamglona. Za każdą nową okolicę dostajesz pieniądze.' : 'Wjedź tam, gdzie mapa jest jeszcze zamglona. Odkryte przystanki przydają się do szybkiej podróży.',
    place: (c) => {
      const a = nearestOf(c, AREAS.filter((area) => !isFound(area.id)).map((area) => ({ x: (area.x0 + area.x1) / 2, z: (area.z0 + area.z1) / 2, name: area.name })));
      return a && { ...a, radius: 60 };
    },
    blocked: () => (AREAS.every((a) => isFound(a.id)) ? 'Znasz już każdy kąt' : null),
  },
  ...EVENT_MODES,
];

/** Why a mode is out of reach right now, null = it can be started */
export function whyNot(m: Mode, c: PhoneContext): string | null {
  if ((m.people ?? 1) > c.people) return c.people > 1 ? `Potrzeba ${m.people} osób w pokoju` : 'Potrzebny pokój ze znajomymi';
  if (m.money && funds() < m.money) return `Potrzebujesz ${m.money} zł`;
  return m.blocked?.(c) ?? null;
}

export const placeOf = (m: Mode, c: PhoneContext): GpsGoal | null => m.place?.(c) ?? null;
export const metresTo = (m: Mode, c: PhoneContext): number => { const p = placeOf(m, c); return p ? away(c, p) : 0; };
export const buttonOf = (m: Mode, c: PhoneContext): string => (typeof m.button === 'function' ? m.button(c) : m.button) ?? 'Prowadź';
export const startMode = (m: Mode, c: PhoneContext): void => (m.run ? m.run(c) : lead(placeOf(m, c)));
