/** What an offence costs (zł), after the Polish tariff, and how many stars it brings */
export type OffenceKind = 'speed' | 'red' | 'wrongWay' | 'crash' | 'ram' | 'theft' | 'oil' | 'papers' | 'meet';

/** Over the limit by less than this nobody minds, as with the real cameras (km/h) */
export const TOLERANCE = 10;

const SPEED: ReadonlyArray<readonly [over: number, zl: number]> = [
  [15, 100], [20, 200], [25, 300], [30, 400], [40, 800], [50, 1000], [60, 1500], [70, 2000], [Infinity, 2500],
];
export const speedFine = (over: number): number => (over <= TOLERANCE ? 0 : SPEED.find(([to]) => over <= to)![1]);

export const OFFENCES: Record<Exclude<OffenceKind, 'speed'>, { text: string; amount: number; stars: number }> = {
  red: { text: 'Przejazd na czerwonym świetle', amount: 500, stars: 1 },
  wrongWay: { text: 'Jazda pod prąd', amount: 1500, stars: 1 },
  crash: { text: 'Spowodowanie kolizji', amount: 1500, stars: 2 },
  theft: { text: 'Kradzież samochodu', amount: 5000, stars: 2 },
  oil: { text: 'Wyciek oleju na drogę', amount: 500, stars: 1 },
  papers: { text: 'Jazda bez dowodu rejestracyjnego', amount: 1500, stars: 1 },
  meet: { text: 'Nielegalny zlot na parkingu', amount: 800, stars: 2 },
  ram: { text: 'Uderzenie w radiowóz', amount: 3000, stars: 2 },
};
