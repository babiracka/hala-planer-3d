/** What the game and the server (server/src/accounts.ts) say to each other about accounts: JSON over HTTP, under /account */

/** Everything kept on an account: the game's own localStorage entries, as they are */
export type Save = Record<string, string>;
/** Only what changed; null: the entry is gone */
export type SaveChanges = Record<string, string | null>;

export type AccountError =
  | 'nick_taken' | 'bad_nick' | 'bad_password'
  /** Signing up: too many new accounts from this address, or on the whole server */
  | 'too_many_accounts' | 'full'
  | 'wrong_login' | 'too_many_tries' | 'signed_out'
  /** The account was opened in another browser since: that one saves now */
  | 'elsewhere'
  | 'too_big' | 'bad_request' | 'disk';

export interface SignedIn { nick: string; token: string }
/** `yours`: this browser was the last one to save, so what it has is at least as new as `save` */
export interface Opened { nick: string; yours: boolean; save: Save }

export const MIN_PASSWORD = 6;
export const MAX_PASSWORD = 100;
export const MAX_NICK = 20;
/** All entries of one account together, characters */
export const MAX_SAVE = 4_000_000;

/** Letters of any language, digits, space, dot, dash and underscore; null: not a nick */
export function cleanNick(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const nick = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  return nick.length <= MAX_NICK && /^[\p{L}\p{N} ._-]{2,}$/u.test(nick) ? nick : null;
}
