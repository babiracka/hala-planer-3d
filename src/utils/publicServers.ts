/**
 * The open server: a room that is always on the room server, for everybody, with far more places than a room of
 * friends. Its hall is a permanent one, which starts from the ordinary layout.
 */
export const PUBLIC_SERVER = 'SERWER';

export const ROOM_SLOTS = 16;
/** The slot of a player is one byte on the wire (netCodec.ts). Measured on the VPS (1 vCPU): it does not carry twice as many */
export const PUBLIC_SLOTS = 100;

export const isPublicServer = (code: string | null): boolean => code === PUBLIC_SERVER;
export const roomSlots = (code: string | null): number => (isPublicServer(code) ? PUBLIC_SLOTS : ROOM_SLOTS);
