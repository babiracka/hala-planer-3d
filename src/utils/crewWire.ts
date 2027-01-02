/** What the relays (multiplayer.ts and server/) check about a `crew` message; the rest is up to haliniarstwo/crewNet.ts */
export const CREW_RATE = 20;
const MAX_CHARS = 4000;

export const isCrewData = (v: unknown): v is object =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && JSON.stringify(v).length < MAX_CHARS;
