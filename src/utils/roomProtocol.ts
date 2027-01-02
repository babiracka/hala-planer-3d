/**
 * What the game and the room server (server/) say to each other on top of the messages of multiplayer.ts.
 *
 * In a server room everybody is a guest, the player who made it too: the server is the host. One player has the
 * host's rights (weather, traffic, races): the one with `isHost` in the roster. Text frames are JSON, binary frames are
 * positions (netCodec.ts), except for the very short ones, which are acks.
 */

/**
 * Bump when a message or the format of the positions changes so that an older server cannot take part, and when
 * the rules of races (src/race/engine.ts) or the bounds of the world do: the server is the referee. The game
 * and a server that disagree do not talk: the room is then made without the server, for everybody alike.
 *
 * 2: races. 3: the mountains (bounds of the world, height of people on foot above 300 m).
 * 4: Tor Poznań in its real place (bounds of the world, where the circuit is).
 * 5: the road from Wrocław to Poznań (bounds of the world).
 * 6: `rescue`, pulling a stuck car out together.
 * 7: the road from Wrocław to Góry Sowie and more roads there (bounds of the world).
 * 8: rally stages (staggered start, splits, penalties). 9: the same for crews with a co-driver.
 * 10: rallies of several stages with a service.
 * 11: rounds of "Kameleon" (src/chameleon/engine.ts), the server is their referee too.
 * 12: drift in a pair (src/tandem/engine.ts), again with the server as the referee.
 * 13: Tor Krzywa in its real place and the A4 to it (bounds of the world, where the course for pairs is).
 * 14: the open server for 100 players: the slot has a byte of its own at the end of every position.
 * 15: `look`, the character of every player.
 * 16: `crew`, ads and crews of haliniarstwo.
 * 17: Poznań (bounds of the world).
 */
export const ROOM_PROTO = 17;

/** The room as one player knows it: a new room starts from it, and so does one lost in a restart of the server */
export interface RoomSeed {
  objects: unknown;
  rev: number;
  damage: unknown;
  env: unknown;
  traffic: boolean;
}

export interface JoinRequest {
  type: 'join';
  proto: number;
  code: string;
  nickname: string;
  /** The player's character (src/character/look.ts). The server only passes it on */
  look?: string;
  clientId: string;
  version: string;
  buildTime: number;
  /** Make the room; refused with `code_taken` when somebody is in it. A permanent hall is entered as it is */
  create?: boolean;
  /** An own code: the hall is to be kept for good. With `create`, and with `seed` when coming back to such a hall */
  keep?: boolean;
  /**
   * The connection dropped for a moment: carry on as this player. Refused with `gone` or `no_room` when the server
   * does not know them any more; then the same again with `seed`, which always lets them in
   */
  resume?: string;
  /** With `seed`: the car or seat we had */
  carId?: string | null;
  ride?: unknown;
  /** We had the host's rights */
  leader?: boolean;
  /** Create: how the room starts. Otherwise used only when the server does not know the room any more */
  seed?: RoomSeed;
}

/**
 * `no_room`: there is no such room here. `gone`: the server does not remember this player.
 * `proto`: see ROOM_PROTO. `busy`: no place for another room
 */
export type RefusedReason = 'no_room' | 'code_taken' | 'gone' | 'proto' | 'busy' | 'bad_request';

/** A permanent hall. `away`: this player is the first one after a break. `existed`: it was there before this request */
export interface HallInfo {
  away: boolean;
  existed: boolean;
}

export type ServerMessage =
  | { type: 'refused'; reason: RefusedReason }
  /** `got`: how many of our messages have arrived so far; with `resumed` the rest is sent again */
  | { type: 'welcome'; peerId: string; resumed: boolean; got: number; hall?: HallInfo }
  /** Every few seconds: silence means that the connection is dead */
  | { type: 'beat'; got: number };

export const BEAT_MS = 4000;
/** After an abnormal end of the connection the player's place is kept this long */
export const PLACE_KEPT_MS = 20_000;

/**
 * Positions must not pile up on a slow line, and the sender cannot see how many are on the way: buffers of the
 * system and of the proxy hide it. So the game counts the packets it got and says so after every few of them.
 */
export const ACK_EVERY = 4;
/** More packets than this not acked yet: the next ones are skipped until the line is free again */
export const MAX_IN_FLIGHT = 24;

export const encodeAck = (count: number): Uint8Array<ArrayBuffer> => new Uint8Array([(count >> 8) & 255, count & 255]);
/** Null: not an ack */
export const decodeAck = (b: Uint8Array): number | null => (b.length === 2 ? (b[0] << 8) | b[1] : null);
