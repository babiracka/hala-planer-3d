/**
 * Kinds of car paint offered by the paint shop. The value is saved with the car (CarTuning.paintFinish),
 * so the order is append only. Drawn by components/objects/carPaint.ts.
 */
export const PAINT_FINISH = { acrylic: 0, metallic: 1, pearl: 2, roller: 3 } as const;
export type PaintFinish = (typeof PAINT_FINISH)[keyof typeof PAINT_FINISH];

/** Index = saved value */
export const PAINT_FINISHES = [
  { label: 'Akrylowy', hint: 'Gładki, jednolity połysk' },
  { label: 'Metaliczny', hint: 'Drobinki, ciemnieje na krawędziach' },
  { label: 'Perłowy', hint: 'Odcień zależy od kąta patrzenia' },
  { label: 'Z wałka', hint: 'Szwagier malował. Podkład gratis' },
] as const;

/** Untrusted value (save, link, network) -> known finish; anything else is acrylic, never the nearest one */
export function sanitizePaintFinish(raw: unknown): PaintFinish {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < PAINT_FINISHES.length
    ? (raw as PaintFinish)
    : PAINT_FINISH.acrylic;
}
