/** Orders the states of one car: higher gen (repairs so far), then rev, then origin wins. See damageSync.ts */
export interface DamageStamp {
  gen: number;
  rev: number;
  origin: string;
}

export function isNewerDamage(a: DamageStamp, b: DamageStamp | undefined): boolean {
  if (!b) return true;
  if (a.gen !== b.gen) return a.gen > b.gen;
  if (a.rev !== b.rev) return a.rev > b.rev;
  return a.origin > b.origin;
}
