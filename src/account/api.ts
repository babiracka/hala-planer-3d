import { ROOM_SERVER_URL } from '../utils/roomServer';
import type { AccountError } from './protocol';

/** Accounts live on the room server. '' = there is no server: the game starts without accounts */
const ACCOUNT_URL = ROOM_SERVER_URL.replace(/^ws/, 'http').replace(/\/+$/, '');
export const HAS_ACCOUNTS = ACCOUNT_URL !== '';

const TIMEOUT_MS = 10_000;
/** The browser refuses more than 64 kB, and a Polish letter takes two bytes */
const MAX_LEAVING = 30_000;

/** `offline`: no answer from the server, or not one of ours */
export class AccountFailure extends Error {
  constructor(public readonly reason: AccountError | 'offline') { super(reason); }
}

/** `leaving`: the page is closing, the request has to outlive it. Browsers allow that only for small ones */
export async function callAccount<T>(what: string, opts: { body?: unknown; token?: string; get?: boolean; leaving?: boolean } = {}): Promise<T> {
  let res: Response;
  const body = opts.get ? undefined : JSON.stringify(opts.body ?? {});
  let answer: unknown;
  try {
    res = await fetch(`${ACCOUNT_URL}/account/${what}`, {
      method: opts.get ? 'GET' : 'POST',
      headers: { ...(opts.get ? {} : { 'content-type': 'application/json' }), ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
      body,
      keepalive: opts.leaving && (body?.length ?? 0) < MAX_LEAVING,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    answer = await res.json();
  } catch {
    throw new AccountFailure('offline');
  }
  if (res.ok) return answer as T;
  throw new AccountFailure((answer as { error?: AccountError } | null)?.error ?? 'offline');
}

const TEXTS: Record<AccountError | 'offline', string> = {
  nick_taken: 'Ten nick jest już zajęty. Wybierz inny.',
  bad_nick: 'Nick musi mieć od 2 do 20 znaków: litery, cyfry, spacje, kropki i myślniki.',
  bad_password: 'Hasło musi mieć co najmniej 6 znaków.',
  too_many_accounts: 'Z tego adresu założono już kilka kont. Spróbuj za godzinę.',
  full: 'Na serwerze nie ma już miejsca na nowe konta. Napisz do opiekuna serwera.',
  wrong_login: 'Nick lub hasło się nie zgadza.',
  too_many_tries: 'Za dużo nieudanych prób. Spróbuj za 5 minut.',
  signed_out: 'Sesja wygasła. Zaloguj się ponownie.',
  elsewhere: 'To konto gra teraz w innej przeglądarce.',
  too_big: 'Zapis konta jest za duży. Usuń stare układy lub tuningi.',
  bad_request: 'Serwer nie rozumie tej wersji gry. Odśwież stronę.',
  disk: 'Serwer nie może teraz zapisać konta. Spróbuj za chwilę.',
  offline: 'Serwer nie odpowiada. Sprawdź internet i spróbuj ponownie.',
};
export const failureText = (e: unknown): string => TEXTS[e instanceof AccountFailure ? e.reason : 'offline'];
