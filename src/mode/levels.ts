import { isNormalMode } from './gameMode';

/** The career of the normal mode: what was ever earned opens stronger cars to buy, borrow and steal. A leaf module */
export interface Level { name: string; /** Earned so far (zł) */ from: number; /** The strongest factory engine (KM) */ power: number }

export const LEVELS: readonly Level[] = [
  { name: 'Świeżak', from: 0, power: 130 },
  { name: 'Dorabiacz', from: 3_000, power: 180 },
  { name: 'Kombinator', from: 10_000, power: 250 },
  { name: 'Handlarz', from: 25_000, power: 300 },
  { name: 'Majster', from: 50_000, power: 400 },
  { name: 'Gracz', from: 100_000, power: 550 },
  { name: 'Szycha', from: 180_000, power: 700 },
  { name: 'Legenda Smardzowa', from: 300_000, power: Infinity },
];
/** Cash for reaching a level, times its number (zł) */
export const LEVEL_BONUS = 500;

/** From 1 */
export const levelAt = (earned: number): number => LEVELS.filter((l) => earned >= l.from).length;
/** The level that opens a car with this engine */
export const levelFor = (power: number): number => LEVELS.findIndex((l) => power <= l.power) + 1;

export const powerText = (level: number): string => {
  const { power } = LEVELS[level - 1];
  return Number.isFinite(power) ? `auta do ${power} KM` : 'wszystkie auta';
};

/** Why not this car yet, null = go ahead */
export function levelBlock(power: number, earned: number): string | null {
  if (!isNormalMode()) return null;
  const needed = levelFor(power);
  return levelAt(earned) >= needed ? null : `Za mocne auto (${power} KM). Potrzebny poziom ${needed}: ${LEVELS[needed - 1].name}`;
}
