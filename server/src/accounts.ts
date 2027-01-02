import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import {
  cleanNick, MAX_PASSWORD, MAX_SAVE, MIN_PASSWORD,
  type AccountError, type Opened, type Save, type SaveChanges, type SignedIn,
} from '../../src/account/protocol';
import type { LeagueStore } from './league';

/**
 * Accounts of the players on the disk, one file each. Files are read again for every request, so a password changed
 * with passwd.ts counts at once.
 */
interface AccountFile {
  v: 1;
  nick: string;
  salt: string;
  hash: string;
  createdAt: number;
  /** Hashes of the tokens of signed-in browsers, the newest last */
  sessions: string[];
  /** The session that saves now: the one that opened the game last */
  active: string;
  save: Save;
}

const MAX_SESSIONS = 10;
/** Wrong passwords for one nick within TRIES_MS, then a break */
const MAX_TRIES = 10;
const TRIES_MS = 5 * 60_000;
/** Anybody may sign up, so a script must not fill the disk: new accounts from one address within SIGN_UPS_MS, and all together */
const MAX_SIGN_UPS = 5;
const SIGN_UPS_MS = 60 * 60_000;
const MAX_ACCOUNTS = 1000;

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const hashPassword = (password: string, salt: string): Promise<string> =>
  new Promise((done, fail) => scrypt(password, salt, 32, (e, key) => (e ? fail(e) : done(key.toString('hex')))));
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class Refusal extends Error {
  constructor(public readonly reason: AccountError) { super(reason); }
}

export class AccountStore {
  /** false: the folder cannot be written, nobody can sign up or save */
  public readonly ok: boolean;
  private tries = new Map<string, { count: number; until: number }>();
  /** When accounts were made from an address */
  private signUps = new Map<string, number[]>();

  constructor(private readonly dir: string, private readonly log: (text: string) => void) {
    let ok = false;
    try {
      mkdirSync(dir, { recursive: true });
      accessSync(dir, constants.W_OK);
      ok = true;
    } catch (e) {
      log(`accounts: folder ${dir} failed: ${String(e)}`);
    }
    this.ok = ok;
  }

  public async register(rawNick: unknown, password: unknown, address: string): Promise<SignedIn> {
    const nick = cleanNick(rawNick);
    if (!nick) throw new Refusal('bad_nick');
    const giveBack = this.countSignUp(address);
    try {
      const { salt, hash } = await this.newPassword(password);
      // After the wait above: somebody else may have taken the nick or the last place meanwhile
      if (existsSync(this.path(nick))) throw new Refusal('nick_taken');
      if (this.count() >= MAX_ACCOUNTS) throw new Refusal('full');
      const account: AccountFile = { v: 1, nick, salt, hash, createdAt: Date.now(), sessions: [], active: '', save: {} };
      const token = this.addSession(account);
      this.log(`account ${nick} created`);
      return { nick, token };
    } catch (e) {
      giveBack();
      throw e;
    }
  }

  public async login(rawNick: unknown, password: unknown): Promise<SignedIn> {
    const nick = cleanNick(rawNick);
    if (!nick || typeof password !== 'string' || password.length > MAX_PASSWORD) throw new Refusal('wrong_login');
    const account = await this.withPassword(nick, password);
    return { nick: account.nick, token: this.addSession(account) };
  }

  /** The game starts in a browser: from now on only that one saves */
  public open(token: string): Opened {
    const account = this.signedIn(token);
    const yours = account.active === sha(token);
    if (!yours) {
      account.active = sha(token);
      this.write(account);
    }
    return { nick: account.nick, yours, save: account.save };
  }

  public nickOf(token: string): string { return this.signedIn(token).nick; }

  public put(token: string, changes: unknown): void {
    const account = this.signedIn(token);
    if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) throw new Refusal('bad_request');
    if (account.active !== sha(token)) throw new Refusal('elsewhere');
    const save = new Map(Object.entries(account.save));
    for (const [key, value] of Object.entries(changes as SaveChanges)) {
      if (key.length > 100) throw new Refusal('bad_request');
      if (typeof value === 'string') save.set(key, value);
      else save.delete(key);
    }
    let size = 0;
    save.forEach((value, key) => (size += key.length + value.length));
    if (size > MAX_SAVE) throw new Refusal('too_big');
    account.save = Object.fromEntries(save);
    this.write(account);
  }

  public logout(token: string): void {
    const account = this.signedIn(token);
    account.sessions = account.sessions.filter((s) => s !== sha(token));
    this.write(account);
  }

  /** Signs out every other browser */
  public async changePassword(token: string, old: unknown, next: unknown): Promise<void> {
    if (typeof old !== 'string' || old.length > MAX_PASSWORD) throw new Refusal('wrong_login');
    await this.withPassword(this.signedIn(token).nick, old);
    const { salt, hash } = await this.newPassword(next);
    this.write({ ...this.signedIn(token), salt, hash, sessions: [sha(token)] });
  }

  /** For passwd.ts: whoever keeps the server sets a new password for a player who forgot theirs */
  public async resetPassword(nick: string, password: string): Promise<boolean> {
    const next = await this.newPassword(password);
    const account = this.read(nick);
    if (!account) return false;
    this.write({ ...account, ...next, sessions: [] });
    return true;
  }

  private async withPassword(nick: string, password: string): Promise<AccountFile> {
    const key = `nick:${nick.toLowerCase()}`;
    this.checkTries(key);
    const known = this.read(nick);
    // Hashed also when there is no such account, so that the answer takes as long
    const hash = await hashPassword(password, known?.salt ?? 'nobody');
    // Read again: the game may have saved during the hashing
    const account = this.read(nick);
    if (!account || account.salt !== known?.salt || !same(hash, account.hash)) {
      this.countTry(key);
      throw new Refusal('wrong_login');
    }
    this.tries.delete(key);
    return account;
  }

  private async newPassword(password: unknown): Promise<{ salt: string; hash: string }> {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) throw new Refusal('bad_password');
    const salt = randomBytes(16).toString('hex');
    return { salt, hash: await hashPassword(password, salt) };
  }

  /** The nick is in the token, so that its file can be found */
  private addSession(account: AccountFile): string {
    const token = `${encodeURIComponent(account.nick)}:${randomBytes(24).toString('hex')}`;
    account.sessions = [...account.sessions, sha(token)].slice(-MAX_SESSIONS);
    this.write(account);
    return token;
  }

  private signedIn(token: string): AccountFile {
    let nick: string | null = null;
    try { nick = cleanNick(decodeURIComponent(token.split(':')[0])); } catch { /* not a token of ours */ }
    const account = nick ? this.read(nick) : null;
    if (!account?.sessions.includes(sha(token))) throw new Refusal('signed_out');
    return account;
  }

  /** Counted before the password is hashed, so that requests sent at once do not slip through. Returns how to undo it */
  private countSignUp(address: string): () => void {
    const now = Date.now();
    const recent = (times: number[] = []): number[] => times.filter((t) => t > now - SIGN_UPS_MS);
    if (this.signUps.size > 1000) this.signUps.forEach((times, a) => !recent(times).length && this.signUps.delete(a));
    const times = recent(this.signUps.get(address));
    if (times.length >= MAX_SIGN_UPS) throw new Refusal('too_many_accounts');
    this.signUps.set(address, [...times, now]);
    return () => {
      const left = [...(this.signUps.get(address) ?? [])];
      const at = left.indexOf(now);
      if (at >= 0) left.splice(at, 1);
      if (left.length) this.signUps.set(address, left);
      else this.signUps.delete(address);
    };
  }

  private count(): number {
    try {
      return readdirSync(this.dir).filter((name) => name.endsWith('.json')).length;
    } catch (e) {
      this.log(`accounts: list failed: ${String(e)}`);
      throw new Refusal('disk');
    }
  }

  private checkTries(key: string): void {
    const t = this.tries.get(key);
    if (t && t.until < Date.now()) this.tries.delete(key);
    else if (t && t.count >= MAX_TRIES) throw new Refusal('too_many_tries');
  }

  private countTry(key: string): void {
    const now = Date.now();
    if (this.tries.size > 1000) this.tries.forEach((t, k) => t.until < now && this.tries.delete(k));
    this.tries.set(key, { count: (this.tries.get(key)?.count ?? 0) + 1, until: now + TRIES_MS });
  }

  /** The same file for "Dominik" and "dominik"; nothing but letters, digits and %.-_ in the name */
  private path(nick: string): string {
    return join(this.dir, `${encodeURIComponent(nick.toLowerCase())}.json`);
  }

  private read(nick: string): AccountFile | null {
    const path = this.path(nick);
    if (!existsSync(path)) return null;
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as AccountFile;
    } catch (e) {
      this.log(`accounts: reading ${nick} failed: ${String(e)}`);
      throw new Refusal('disk');
    }
  }

  /** Under another name first: a write that was cut short must not cost the account */
  private write(account: AccountFile): void {
    const path = this.path(account.nick);
    try {
      writeFileSync(`${path}.tmp`, JSON.stringify(account), { mode: 0o600 });
      renameSync(`${path}.tmp`, path);
    } catch (e) {
      this.log(`accounts: writing ${account.nick} failed: ${String(e)}`);
      throw new Refusal('disk');
    }
  }
}

const STATUS: Partial<Record<AccountError, number>> = { signed_out: 401, wrong_login: 403, too_many_tries: 429, too_many_accounts: 429, full: 507, elsewhere: 409, nick_taken: 409, too_big: 413, disk: 500 };
/** Changes are text inside JSON: quotes take two characters, Polish letters two bytes */
const MAX_BODY = MAX_SAVE * 3;

/** Caddy puts the player's address last, whatever the player sent. Without Caddy (locally) it is the connection's own */
function addressOf(req: IncomingMessage): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim();
  return forwarded || (req.socket.remoteAddress ?? '');
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_BODY) throw new Refusal('too_big');
    parts.push(part);
  }
  if (!size) return {};
  try {
    const body: unknown = JSON.parse(Buffer.concat(parts).toString());
    if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
  } catch { /* below */ }
  throw new Refusal('bad_request');
}

/** Answers everything under /account. The game is on another address than the server, hence the CORS headers */
export async function answerAccount(store: AccountStore, league: LeagueStore, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reply = (status: number, body: unknown): void => {
    res.writeHead(status, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST',
      'access-control-max-age': '86400',
      'cache-control': 'no-store',
      'content-type': 'application/json',
    });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'OPTIONS') return reply(200, {});
  try {
    const what = (req.url ?? '').split('?')[0].slice('/account/'.length);
    if (req.method === 'GET' && what === 'info') return reply(200, { ok: store.ok });
    if (req.method !== 'POST') return reply(404, { error: 'bad_request' });
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    const body = await readBody(req);
    switch (what) {
      case 'register': return reply(200, await store.register(body.nick, body.password, addressOf(req)));
      case 'login': return reply(200, await store.login(body.nick, body.password));
      case 'open': return reply(200, store.open(token));
      case 'save': store.put(token, body.changes); return reply(200, {});
      case 'password': await store.changePassword(token, body.old, body.next); return reply(200, {});
      case 'logout': store.logout(token); return reply(200, {});
      case 'league': {
        const nick = store.nickOf(token);
        league.submit(nick, body.results, Date.now());
        return reply(200, league.view(nick, Date.now()));
      }
      default: return reply(404, { error: 'bad_request' });
    }
  } catch (e) {
    if (e instanceof Refusal) return reply(STATUS[e.reason] ?? 400, { error: e.reason });
    console.log(`account request failed: ${String(e)}`);
    if (!res.headersSent && !res.destroyed) reply(500, { error: 'disk' });
  }
}
