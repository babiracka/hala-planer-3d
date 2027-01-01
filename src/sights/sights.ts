import { useSyncExternalStore } from 'react';
import { TERMINAL, toWorld } from '../airport/plan';
import type { LandmarkId } from '../city/landmarks/model';
import { ARENA, milenijnyAt, OLYMPIC, SEDESOWCE, TRZON, ZWIERZYNIECKI } from '../city/landmarks/plans';
import { REDZIN } from '../city/landmarks/redzinPlan';
import type { GpsGoal } from '../gps/navigation';
import { modeKey } from '../mode/gameMode';

/** Sights to visit. A new one needs a model in city/landmarks. Progress is stored by `id` */
export interface Sight {
  id: LandmarkId;
  name: string;
  fact: string;
  /** Middle of what the camera shows, how far it reaches around and how high it is (m) */
  x: number;
  z: number;
  r: number;
  h: number;
  /** How far around the picture on the map reaches, a little over `r` when left out (m) */
  cut?: number;
}

/** Middle of the terminal */
const AIRPORT_MID = toWorld((TERMINAL.s0 + TERMINAL.s1) / 2, (TERMINAL.front + TERMINAL.back) / 2);
/** Between its pylons */
const MILENIJNY_MID = milenijnyAt(127.5, 0);

export const SIGHTS: readonly Sight[] = [
  { id: 'townHall', name: 'Ratusz', x: -8738, z: 3076, r: 32, h: 66, fact: 'Budowano go ponad 250 lat. W podziemiach karmi Piwnica Świdnicka, jedna z najstarszych restauracji w Europie.' },
  { id: 'cathedral', name: 'Katedra na Ostrowie Tumskim', x: -9302, z: 2092, r: 50, h: 97, fact: 'Wieże mają po 98 metrów. Na taras widokowy jednej z nich wjeżdża winda.' },
  { id: 'university', name: 'Uniwersytet Wrocławski', x: -9230, z: 2978, r: 84, h: 50, fact: 'Barokowy gmach jezuitów. W środku jest Aula Leopoldyńska, a nad dachem Wieża Matematyczna.' },
  { id: 'elizabeth', name: 'Kościół św. Elżbiety', x: -8958, z: 3207, r: 42, h: 91, fact: 'Wieża ma ponad 90 metrów, a kiedyś była jeszcze wyższa. Jej dawny hełm runął w 1529 roku.' },
  { id: 'centennial', name: 'Hala Stulecia i Iglica', x: -8608, z: -62, r: 118, h: 96, fact: 'W 1913 roku miała największą żelbetową kopułę na świecie. Od 2006 roku jest na liście UNESCO.' },
  { id: 'grunwaldzki', name: 'Most Grunwaldzki', x: -8796.5, z: 1644, r: 70, h: 14, fact: 'Otwarty w 1910 roku jako Most Cesarski. Jezdnia wisi na stalowych taśmach, a nie na linach.' },
  { id: 'redzinski', name: 'Most Rędziński', x: REDZIN.x, z: REDZIN.z, r: 170, h: 122, cut: 400, fact: 'Cały most wisi na jednym pylonie. Ma on 122 metry i jest najwyższy w Polsce.' },
  { id: 'skyTower', name: 'Sky Tower', x: -7030, z: 3895, r: 105, h: 219, fact: 'Wieżowiec ma 212 metrów. Z punktu widokowego na 49. piętrze przy dobrej pogodzie widać góry.' },
  { id: 'station', name: 'Dworzec Główny', x: -7540, z: 2690, r: 95, h: 27, cut: 250, fact: 'Otwarty w 1857 roku. Z wieżyczkami i blankami wygląda bardziej na zamek niż na stację.' },
  { id: 'olympic', name: 'Stadion Olimpijski', x: OLYMPIC.x, z: OLYMPIC.z, r: 125, h: 67, fact: 'Igrzysk tu nie było, ale projekt stadionu zdobył brąz w olimpijskim konkursie sztuki w 1932 roku.' },
  { id: 'arena', name: 'Stadion Wrocław', x: ARENA.x, z: ARENA.z, r: 155, h: 41, fact: 'Otwarty w 2011 roku, przed Euro 2012. Elewacja z siatki świeci po zmroku.' },
  { id: 'sedesowce', name: 'Sedesowce', x: SEDESOWCE.x, z: SEDESOWCE.z, r: 118, h: 59, fact: 'Osiedle projektu Jadwigi Grabowskiej-Hawrylak. Przezwisko wzięło się od kształtu balkonów.' },
  { id: 'renoma', name: 'Renoma', x: -8070, z: 3067, r: 78, h: 31, fact: 'Dom towarowy Wertheim z 1930 roku. Z elewacji patrzą na ulicę ceramiczne głowy.' },
  { id: 'nfm', name: 'Narodowe Forum Muzyki', x: -8432, z: 3454, r: 56, h: 29, fact: 'Otwarte w 2015 roku. Elewacja ma przypominać drewno instrumentu.' },
  { id: 'magdalena', name: 'Katedra św. Marii Magdaleny', x: -8740, z: 2867, r: 42, h: 47, fact: 'Wieże łączy Mostek Pokutnic. Romański portal z boku pochodzi z rozebranego opactwa na Ołbinie.' },
  { id: 'piasek', name: 'Kościół NMP na Piasku', x: -9331, z: 2461, r: 46, h: 51, fact: 'Stoi na wyspie Piasek i stąd ma nazwę. Po łacinie to Sancta Maria in Arena, a arena znaczy piasek.' },
  { id: 'holyCross', name: 'Kolegiata Świętego Krzyża', x: -9375, z: 2262, r: 38, h: 80, fact: 'Dwa kościoły w jednym: na dole św. Bartłomieja, na górze Świętego Krzyża. Ufundował je Henryk Probus.' },
  { id: 'waterTower', name: 'Wieża ciśnień na Borku', x: -5995.1, z: 3966, r: 16, h: 62, fact: 'Działa od 1905 roku i ma 62 metry. Oprócz zbiornika na wodę dostała taras widokowy.' },
  { id: 'trzonolinowiec', name: 'Trzonolinowiec', x: TRZON.x, z: TRZON.z, r: 16, h: 41, fact: 'Budowano go od góry w dół. Piętra wiszą na stalowych linach przerzuconych przez betonowy trzon.' },
  { id: 'marketHall', name: 'Hala Targowa', x: -9085, z: 2515, r: 50, h: 34, fact: 'Otwarta w 1908 roku. Pod ceglanymi ścianami kryje żelbetowe łuki, wtedy wielką nowość.' },
  { id: 'opera', name: 'Opera Wrocławska', x: -8302, z: 3157, r: 47, h: 31, fact: 'Gmach z 1841 roku. W XIX wieku płonął dwa razy i dwa razy go odbudowano.' },
  { id: 'nationalMuseum', name: 'Muzeum Narodowe', x: -8934, z: 1994, r: 54, h: 34, fact: 'Zbudowano je w latach 80. XIX wieku dla urzędników. Dziś fasadę porasta gęste pnącze.' },
  { id: 'panorama', name: 'Panorama Racławicka', x: -8846, z: 2208, r: 48, h: 20, cut: 62, fact: 'W rotundzie wisi obraz długi na 114 metrów. Powstał we Lwowie na setną rocznicę bitwy.' },
  { id: 'milenijny', name: 'Most Milenijny', x: MILENIJNY_MID[0], z: MILENIJNY_MID[1], r: 100, h: 50, cut: 175, fact: 'Otwarty w 2004 roku. Cztery pylony po 50 metrów trzymają przęsło długie na 153 metry.' },
  { id: 'michal', name: 'Kościół św. Michała Archanioła', x: -10053, z: 1820, r: 40, h: 83, fact: 'Wieże są nierówne, bo jedna runęła w czasie budowy w 1868 roku. Odbudowano ją niższą.' },
  { id: 'wojciech', name: 'Kościół św. Wojciecha', x: -8735, z: 2564, r: 40, h: 59, fact: 'Dominikanie są tu od 1226 roku. W barokowej kaplicy leży błogosławiony Czesław, patron miasta.' },
  { id: 'wojewodzki', name: 'Urząd Wojewódzki', x: -8852, z: 1838, r: 96, h: 23, fact: 'Gmach wygięty w łuk stoi tuż nad Odrą. W środku ma trzy dziedzińce.' },
  { id: 'swiebodzki', name: 'Dworzec Świebodzki', x: -8505, z: 3955, r: 72, h: 18, fact: 'Nazwa wzięła się od Świebodzic, do których prowadziła linia. Ostatnie pociągi pasażerskie odjechały w 1991 roku.' },
  { id: 'nadodrze', name: 'Dworzec Nadodrze', x: -10505, z: 3131, r: 50, h: 22, fact: 'Otwarty w 1868 roku dla Kolei Prawego Brzegu Odry. Pociągi zatrzymują się tu do dziś.' },
  { id: 'poczta', name: 'Poczta Główna', x: -8600, z: 2224, r: 72, h: 43, fact: 'Jeden z pierwszych wrocławskich wieżowców, z końca lat 20. W środku działa Muzeum Poczty i Telekomunikacji.' },
  { id: 'grobla', name: 'Wieża ciśnień Na Grobli', x: -8266.8, z: 1249.6, r: 24, h: 43, fact: 'Działała od 1871 roku. Wodę do zbiorników tłoczyły maszyny parowe ustawione w tym samym budynku.' },
  { id: 'kredka', name: 'Kredka i Ołówek', x: -9387, z: 617, r: 50, h: 85, fact: 'Akademiki Uniwersytetu Wrocławskiego. Kredka ma 25 kondygnacji, a Ołówek 20.' },
  { id: 'zwierzyniecki', name: 'Most Zwierzyniecki', x: (ZWIERZYNIECKI.from[0] + ZWIERZYNIECKI.to[0]) / 2, z: (ZWIERZYNIECKI.from[1] + ZWIERZYNIECKI.to[1]) / 2, r: 36, h: 13, fact: 'Stoi od 1897 roku i prowadzi do zoo. Wjazdów pilnują cztery obeliski z czerwonego piaskowca.' },
  { id: 'afrykarium', name: 'Afrykarium', x: -8308, z: 28, r: 88, h: 15, fact: 'Otwarte w 2014 roku. W akwariach jest około 15 milionów litrów wody, a rekiny pływają nad głowami.' },
  { id: 'airport', name: 'Lotnisko Wrocław', x: AIRPORT_MID[0], z: AIRPORT_MID[1], r: 105, h: 20, cut: 260, fact: 'Terminal pod falującym dachem otwarto w 2012 roku, tuż przed Euro. Patronem lotniska jest Mikołaj Kopernik.' },
];
/** Offered from this far outside of `r` */
const REACH = 50;
export const sightById = (id: string): Sight | undefined => SIGHTS.find((s) => s.id === id);
export const sightGoal = (s: Sight): GpsGoal => ({ x: s.x, z: s.z, name: isSeen(s.id) ? s.name : 'Zabytek do odkrycia', radius: s.r + REACH - 10 });

export function sightNear(x: number, z: number): Sight | null {
  let best: Sight | null = null;
  let near = Infinity;
  for (const s of SIGHTS) {
    const d = Math.hypot(s.x - x, s.z - z) - s.r;
    if (d < REACH && d < near) { near = d; best = s; }
  }
  return best;
}

const KEY = modeKey('planer_hali_zabytki_v1');
function read(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
}
// Ids this version doesn't know are kept, so that an older tab loses nothing
let seen = new Set(read());
const listeners = new Set<() => void>();

export const isSeen = (id: string): boolean => seen.has(id);
export const seenCount = (): number => SIGHTS.reduce((n, s) => n + (seen.has(s.id) ? 1 : 0), 0);
export function markSeen(id: string): void {
  // Another tab may have found some meanwhile
  seen = new Set([...seen, ...read(), id]);
  try { localStorage.setItem(KEY, JSON.stringify([...seen])); } catch { /* for this visit only */ }
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useSeenCount = (): number => useSyncExternalStore(subscribe, seenCount);
