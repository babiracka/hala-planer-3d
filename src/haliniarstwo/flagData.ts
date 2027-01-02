export type FlagPatternId =
  | 'solid'
  | 'flames'
  | 'tribal'
  | 'checkered'
  | 'oil_slick'
  | 'rising_sun'
  | 'speed_lines'
  | 'carbon'
  | 'camo'
  | 'lightning';

export interface CustomFlagDesign {
  text: string;
  fontId: string;
  textColor: string;
  bgColor: string;
  patternId: FlagPatternId;
}

export const DEFAULT_FLAG_DESIGN: CustomFlagDesign = {
  text: 'EKIPA WROCŁAW',
  fontId: 'impact',
  textColor: '#f1f4f8',
  bgColor: '#111318',
  patternId: 'flames',
};

/** Same 12 quick-pick swatches as Lakiernia (PaintShopPanel.tsx) */
export const FLAG_SWATCH_COLORS: ReadonlyArray<{ hex: string; name: string }> = [
  { hex: '#c9252d', name: 'Czerwień rajdowa' },
  { hex: '#e8630a', name: 'Pomarańcz' },
  { hex: '#f2c200', name: 'Żółć' },
  { hex: '#8cd17d', name: 'Miętowa zieleń' },
  { hex: '#1f6b3a', name: 'Zieleń brytyjska' },
  { hex: '#0e9aa7', name: 'Turkus' },
  { hex: '#1e5296', name: 'Niebieski' },
  { hex: '#5b2a86', name: 'Fiolet' },
  { hex: '#d9468f', name: 'Róż' },
  { hex: '#f1f4f8', name: 'Biel' },
  { hex: '#8b939c', name: 'Srebrny' },
  { hex: '#111318', name: 'Czerń' },
];

/** 15 distinct typography styles for garage banners */
export interface FlagFont {
  id: string;
  name: string;
  cssFont: (sizePx: number) => string;
}

export const FLAG_FONTS: readonly FlagFont[] = [
  { id: 'barlow', name: '1. Motorsport Bold', cssFont: (s) => `700 ${s}px "Barlow", sans-serif` },
  { id: 'barlow_italic', name: '2. Drift Italic', cssFont: (s) => `italic 700 ${s}px "Barlow", sans-serif` },
  { id: 'impact', name: '3. Impact Garage', cssFont: (s) => `900 ${s}px Impact, "Arial Black", sans-serif` },
  { id: 'arial_black', name: '4. Heavy Pit', cssFont: (s) => `900 ${s}px "Arial Black", Gadget, sans-serif` },
  { id: 'condensed', name: '5. Tall Banner', cssFont: (s) => `800 ${s}px "Arial Narrow", "Helvetica Neue", sans-serif` },
  { id: 'brush', name: '6. Street Brush', cssFont: (s) => `700 ${s}px "Brush Script MT", "Segoe Script", cursive` },
  { id: 'marker', name: '7. Drift Marker', cssFont: (s) => `700 ${s}px "Marker Felt", "Comic Sans MS", cursive` },
  { id: 'retro_mono', name: '8. Retro Arcade', cssFont: (s) => `700 ${s}px "Courier New", Courier, monospace` },
  { id: 'techno', name: '9. Cyber Tuner', cssFont: (s) => `800 ${s}px "Trebuchet MS", "Futura", sans-serif` },
  { id: 'classic_serif', name: '10. Classic Club', cssFont: (s) => `700 ${s}px Georgia, "Times New Roman", serif` },
  { id: 'copperplate', name: '11. Copperplate', cssFont: (s) => `700 ${s}px Copperplate, "Copperplate Gothic Light", serif` },
  { id: 'grunge', name: '12. Chalk Street', cssFont: (s) => `700 ${s}px "Chalkduster", "Bradley Hand", cursive` },
  { id: 'wide_tuner', name: '13. Wide JDM', cssFont: (s) => `700 ${s}px Futura, "Century Gothic", Verdana, sans-serif` },
  { id: 'touge_serif', name: '14. Touge Italic', cssFont: (s) => `italic 700 ${s}px "Palatino Linotype", "Book Antiqua", serif` },
  { id: 'stencil', name: '15. Stencil Crew', cssFont: (s) => `900 ${s}px "Lucida Console", Monaco, monospace` },
];

/** 10 automotive / JDM banner background patterns */
export const FLAG_PATTERNS: ReadonlyArray<{ id: FlagPatternId; name: string }> = [
  { id: 'solid', name: '1. Gładkie z ramką' },
  { id: 'flames', name: '2. Płomienie (Drift Flames)' },
  { id: 'tribal', name: '3. Tribale (2000s Tuner)' },
  { id: 'checkered', name: '4. Szachownica (Racing)' },
  { id: 'oil_slick', name: '5. Oil Slick (HKS Neo-Chrome)' },
  { id: 'rising_sun', name: '6. Rising Sun (JDM)' },
  { id: 'speed_lines', name: '7. Manga Speed Lines (Initial D)' },
  { id: 'carbon', name: '8. Carbon Fiber' },
  { id: 'camo', name: '9. Street Camo' },
  { id: 'lightning', name: '10. Błyskawice + Pasy' },
];

export function sanitizeFlagDesign(raw: unknown): CustomFlagDesign | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const hex = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  const fontId =
    typeof o.fontId === 'string' && FLAG_FONTS.some((f) => f.id === o.fontId)
      ? o.fontId
      : DEFAULT_FLAG_DESIGN.fontId;
  const patternId =
    typeof o.patternId === 'string' && FLAG_PATTERNS.some((p) => p.id === o.patternId)
      ? (o.patternId as FlagPatternId)
      : DEFAULT_FLAG_DESIGN.patternId;
  return {
    text: (typeof o.text === 'string' ? o.text : DEFAULT_FLAG_DESIGN.text).slice(0, 32),
    fontId,
    textColor: typeof o.textColor === 'string' && hex.test(o.textColor) ? o.textColor : DEFAULT_FLAG_DESIGN.textColor,
    bgColor: typeof o.bgColor === 'string' && hex.test(o.bgColor) ? o.bgColor : DEFAULT_FLAG_DESIGN.bgColor,
    patternId,
  };
}
