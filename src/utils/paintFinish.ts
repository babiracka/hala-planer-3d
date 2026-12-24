/**
 * Kinds of car paint offered by the paint shop. The value is saved with the car (CarTuning.paintFinish),
 * so the order is append only. Drawn by components/objects/carPaint.ts.
 */
export const PAINT_FINISH = { acrylic: 0, metallic: 1, pearl: 2, roller: 3 } as const;
export type PaintFinish = (typeof PAINT_FINISH)[keyof typeof PAINT_FINISH];

/** Cars out of a barn (barn/look.ts). Never saved and never offered: they follow from how far the rebuild is */
export const FIND_LOOK = { dusty: 100, rusty: 101, primer: 102, restored: 103 } as const;
export type FindLook = (typeof FIND_LOOK)[keyof typeof FIND_LOOK];
/** What the paint can look like */
export type PaintLook = PaintFinish | FindLook;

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
