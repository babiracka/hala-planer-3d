import { randomInt } from 'node:crypto';
import { AccountStore } from './accounts';

/** Sets a new password for a player who forgot theirs: node dist/passwd.js NICK. The server may be running */
const nick = process.argv.slice(2).join(' ').trim();
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const password = Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const store = new AccountStore(process.env.ACCOUNT_DIR || 'accounts', '', console.error);

if (nick && (await store.resetPassword(nick, password))) {
  console.log(`Nowe hasło gracza ${nick}: ${password}\nPo zalogowaniu można je zmienić w grze (przycisk z nickiem).`);
} else {
  console.error(nick ? `Nie ma konta ${nick}` : 'Podaj nick: node dist/passwd.js NICK');
  process.exitCode = 1;
}
