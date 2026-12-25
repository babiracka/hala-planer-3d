/** What an offence costs (zł), after the Polish tariff, and how many stars it brings */
export type OffenceKind = 'speed' | 'red' | 'wrongWay' | 'crash' | 'ram' | 'theft' | 'oil' | 'papers' | 'licence' | 'meet' | 'runOver' | 'drugs' | 'tuning' | 'bribe' | 'drunk';

/** Over the limit by less than this nobody minds, as with the real cameras (km/h) */
export const TOLERANCE = 10;

const SPEED: ReadonlyArray<readonly [over: number, zl: number]> = [
  [15, 100], [20, 200], [25, 300], [30, 400], [40, 800], [50, 1000], [60, 1500], [70, 2000], [Infinity, 2500],
];
export const speedFine = (over: number): number => (over <= TOLERANCE ? 0 : SPEED.find(([to]) => over <= to)![1]);

/** Penalty points for it, milder than the real ones: it takes about two arrests to lose the licence */
export const speedPoints = (over: number): number => (over <= TOLERANCE ? 0 : over <= 20 ? 2 : over <= 30 ? 4 : over <= 40 ? 6 : over <= 50 ? 8 : 10);

/** A bribe is cheaper than the fine, and brings no points (zł) */
export const bribePrice = (fine: number): number => Math.max(200, Math.round((fine * 0.6) / 50) * 50);
/** How likely they take it: the more stars, the more of them are watching */
export const bribeChance = (stars: number): number => [0.9, 0.75, 0.55, 0.35, 0.15][Math.max(1, Math.min(5, stars)) - 1];

export const OFFENCES: Record<Exclude<OffenceKind, 'speed'>, { text: string; amount: number; stars: number; points: number }> = {
  red: { text: 'Przejazd na czerwonym świetle', amount: 500, stars: 1, points: 6 },
  wrongWay: { text: 'Jazda pod prąd', amount: 1500, stars: 1, points: 5 },
  crash: { text: 'Spowodowanie kolizji', amount: 1500, stars: 2, points: 6 },
  theft: { text: 'Kradzież samochodu', amount: 5000, stars: 2, points: 0 },
  oil: { text: 'Wyciek oleju na drogę', amount: 500, stars: 1, points: 2 },
  papers: { text: 'Jazda bez dowodu rejestracyjnego', amount: 1500, stars: 1, points: 0 },
  licence: { text: 'Jazda bez prawa jazdy', amount: 1500, stars: 1, points: 0 },
  runOver: { text: 'Potrącenie kukiriniarza', amount: 2500, stars: 2, points: 6 },
  drugs: { text: 'Posiadanie mefedronu', amount: 3000, stars: 2, points: 0 },
  meet: { text: 'Nielegalny zlot na parkingu', amount: 800, stars: 2, points: 0 },
  tuning: { text: 'Przeróbki bez homologacji', amount: 300, stars: 1, points: 0 },
  bribe: { text: 'Próba wręczenia łapówki', amount: 3000, stars: 0, points: 0 },
  drunk: { text: 'Jazda po alkoholu', amount: 2500, stars: 0, points: 15 },
  ram: { text: 'Uderzenie w radiowóz', amount: 3000, stars: 2, points: 8 },
};
