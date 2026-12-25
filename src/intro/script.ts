/** What is said, and when. Every line lasts as long as it takes to read aloud; the shots and the moves hang on `cue` */
export type Who = 'ty' | 'bogdan' | 'glina';
export interface Line { who: Who; text: string; at: number; end: number }
export interface Act { lines: Line[]; cue: Record<string, number>; end: number }

export const NAMES: Record<Who, string> = { ty: 'TY', bogdan: 'BOGDAN (telefon)', glina: 'ASP. DZIESIĘCIOGROSZAK' };
/** Rate and pitch of the one Polish voice the browser has */
export const VOICES: Record<Who, [rate: number, pitch: number]> = { ty: [1.1, 0.9], bogdan: [1.2, 1.35], glina: [1.05, 0.45] };

/** A number is a pause (s), a text alone names the moment */
function act(...steps: Array<number | string | [Who, string]>): Act {
  const out: Act = { lines: [], cue: {}, end: 0 };
  let t = 0;
  for (const s of steps) {
    if (typeof s === 'number') t += s;
    else if (typeof s === 'string') out.cue[s] = t;
    else {
      const end = t + 0.9 + s[1].length / 14;
      out.lines.push({ who: s[0], text: s[1], at: t, end });
      t = end + 0.15;
    }
  }
  out.end = t;
  return out;
}

export const ACTS: readonly [Act, Act] = [
  // In front of Wrocław Główny
  act(
    1.2,
    ['ty', 'Pięć lat na zmywaku w Bristolu. Miałem wrócić bogaty.'],
    ['ty', 'Wróciłem pociągiem. Opóźnionym.'],
    'ring', 1.4,
    'phone',
    ['bogdan', 'Siema, tu Bogdan. Słuchaj, chodzi o twoją Miatę.'],
    ['ty', 'Co z nią?'],
    'dead', 0.5,
    ['bogdan', 'Nie żyje.'],
    0.7,
    ['ty', 'Rdza?'],
    ['bogdan', 'Rdza. Progi odeszły pierwsze. Nie cierpiała.'],
    ['ty', 'Wracam na halę.'],
    'cops', 3,
    'stop',
    ['glina', 'Stać! Aspirant Dziesięciogroszak. Co w walizce?'],
    ['ty', 'Skarpety i gwintowany zawias.'],
    'take',
    ['glina', 'Zawias bez homologacji. Rekwiruję. Skarpety też.'],
    ['glina', 'Wsiadaj, podwieziemy cię. Po starej znajomości.'],
    0.6,
  ),
  // In front of the old hall at Karmelkowa
  act(
    0.8,
    ['glina', 'Ładna okolica. Szkoda, gdyby komuś wygasł przegląd.'],
    ['ty', 'To było pięć lat temu!'],
    0.4,
    'out',
    ['glina', 'Wysiadka. I pamiętaj: uśmiechaj się do fotoradarów.'],
    'leave', 1.2,
    ['ty', 'Ej! Moja walizka!'],
    1.2,
    'sigh', 1.4,
    ['ty', 'Ech, no nie. Znowu ta hala.'],
    0.5,
    'walk', 5,
    'title', 4.5,
    'passed', 4.5,
  ),
];
