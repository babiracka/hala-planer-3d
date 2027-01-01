import type { WeatherKind } from './weather';

/**
 * The changing weather: every few minutes a new spell is drawn, mostly sun or clouds. Fog comes at night and at
 * dawn, rain seldom, a storm more seldom still, and snow hardly ever outside the mountains.
 */

export interface WeatherSpell {
  weather: WeatherKind;
  /** The same spell in the mountains */
  hills: WeatherKind;
  /** How long it lasts (s of play) */
  seconds: number;
}

/** Share of fog by the hour: most at 5, some all night, next to none at midday */
const FOG_BY_HOUR: ReadonlyArray<readonly [hour: number, share: number]> = [[0, 10], [3, 17], [5, 24], [7, 20], [9, 6], [11, 1], [17, 1], [20, 4], [24, 10]];

function fogShare(hour: number): number {
  let i = 1;
  while (i < FOG_BY_HOUR.length - 1 && FOG_BY_HOUR[i][0] < hour) i++;
  const [h0, a] = FOG_BY_HOUR[i - 1];
  const [h1, b] = FOG_BY_HOUR[i];
  return a + ((b - a) * (hour - h0)) / (h1 - h0);
}

/** Shares from the best weather to the worst: one draw for both places then gives them weather that goes together */
function shares(hour: number, doy: number, hills: boolean): Array<[WeatherKind, number]> {
  /** 1 in the middle of July, 0 in the middle of January */
  const warm = 0.5 - 0.5 * Math.cos((2 * Math.PI * (doy - 15)) / 365);
  const cold = (1 - warm) ** 2;
  return [
    ['clear', 50],
    ['cloudy', 34],
    ['fog', fogShare(hour) * (1.3 - 0.5 * warm)],
    ['rain', hills ? 7 : 6],
    ['storm', 0.2 + 1.6 * warm],
    ['snow', hills ? 1.5 + 7 * cold : 0.15 + 0.7 * cold],
  ];
}

function pick(list: Array<[WeatherKind, number]>, roll: number): WeatherKind {
  let left = roll * list.reduce((sum, [, share]) => sum + share, 0);
  for (const [kind, share] of list) {
    left -= share;
    if (left < 0) return kind;
  }
  return 'clear';
}

export function nextSpell(hour: number, doy: number, random: () => number = Math.random): WeatherSpell {
  const roll = random();
  const weather = pick(shares(hour, doy, false), roll);
  const hills = pick(shares(hour, doy, true), roll);
  // An hour of the fast clock is 50 s: fog drawn at dawn has to be gone before noon
  const foggy = weather === 'fog' || hills === 'fog';
  return { weather, hills, seconds: foggy ? 70 + random() * 60 : 120 + random() * 150 };
}
