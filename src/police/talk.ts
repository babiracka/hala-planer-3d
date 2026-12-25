import type { OffenceKind } from './fines';

/** What can be said when the police has stopped us: lines about what we did, filled up with ones that always fit */

/** How likely a line gets us off without a fine */
export const CHARM_CHANCE = 0.25;

/** `null`: said whatever it was about */
const HELLO: ReadonlyArray<readonly [kind: OffenceKind | null, line: string]> = [
  [null, 'Dzień dobry, wie pan, za co zatrzymujemy?'],
  [null, 'Dokumenty poproszę. I proszę nie kombinować.'],
  [null, 'No to się doigraliśmy, co?'],
  ['speed', 'Pali się gdzieś, że tak pędzimy?'],
  ['red', 'Czerwone to dla ozdoby wisi?'],
  ['wrongWay', 'W tym kraju jeździ się drugą stroną.'],
  ['ram', 'Ten radiowóz był nowy. Był.'],
  ['tuning', 'Ładna choinka. A homologacja jest?'],
  ['oil', 'Z tego auta to się leje jak z kranu.'],
  ['drugs', 'A co to za woreczki w schowku?'],
];

const EXCUSES: ReadonlyArray<readonly [kind: OffenceKind | null, line: string]> = [
  [null, 'Mój szwagier też jest w policji. Chyba.'],
  [null, 'Panie władzo, ja tu tylko sprawdzam jakość asfaltu.'],
  [null, 'Zostawiłem żelazko włączone.'],
  [null, 'To nie ja, to GPS.'],
  [null, 'A może po prostu przybijemy piątkę?'],
  [null, 'Żona rodzi. Nie moja, ale rodzi.'],
  [null, 'Jadę na imieniny do komendanta.'],
  [null, 'Ładny mundur. Nowy?'],
  ['speed', 'Licznik mam w milach, pomyliło mi się.'],
  ['speed', 'Kebab stygnie, to jest sytuacja awaryjna.'],
  ['speed', 'Uciekałem przed gołębiem.'],
  ['red', 'To było późne żółte.'],
  ['red', 'Jestem daltonistą, ale tylko w piątki.'],
  ['wrongWay', 'To nie ja pod prąd, to oni wszyscy.'],
  ['crash', 'On sam na mnie najechał. Tyłem. Stojąc.'],
  ['ram', 'Chciałem tylko podjechać bliżej i przeprosić.'],
  ['theft', 'Pożyczyłem. Właściciel jeszcze nie wie.'],
  ['oil', 'To nie wyciek, to konserwacja nawierzchni.'],
  ['papers', 'Dowód jest w drugich spodniach.'],
  ['licence', 'Prawo jazdy zjadł mi pies.'],
  ['drugs', 'To sól do kąpieli. Mam dużą wannę.'],
  ['drunk', 'To płyn do spryskiwaczy, panie władzo.'],
  ['tuning', 'Taki wyjechał z fabryki, przysięgam.'],
  ['tuning', 'Ten spojler trzyma mi dach.'],
  ['meet', 'Jaki zlot? Wszyscy przyjechaliśmy po bułki.'],
  ['runOver', 'Wyskoczył mi na hulajnodze jak sarna.'],
];

const YES = ['Dobra, rozbawił mnie pan. Proszę jechać.', 'Tym razem pouczenie. Szerokiej drogi.', 'Niech panu będzie, i tak kończę zmianę.'];
const NO = ['Dobre. A teraz mandat.', 'Słyszałem to dziś trzeci raz. Mandat.', 'Proszę to opowiedzieć w sądzie.'];

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** One that fits what we did if there is any, and one more */
export function makeTalk(done: ReadonlySet<OffenceKind>): { hello: string; excuses: string[] } {
  const about = (list: ReadonlyArray<readonly [OffenceKind | null, string]>): string[] => list.filter(([k]) => k && done.has(k)).map(([, line]) => line);
  const any = (list: ReadonlyArray<readonly [OffenceKind | null, string]>): string[] => list.filter(([k]) => !k).map(([, line]) => line);
  const own = about(EXCUSES);
  const first = pick(own.length ? own : any(EXCUSES));
  const hello = about(HELLO);
  return { hello: pick(hello.length ? hello : any(HELLO)), excuses: [first, pick(any(EXCUSES).filter((line) => line !== first))] };
}
export const talkAnswer = (worked: boolean): string => pick(worked ? YES : NO);
