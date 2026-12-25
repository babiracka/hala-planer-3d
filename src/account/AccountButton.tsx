import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleUserRound, X } from 'lucide-react';
import { accountNick, changePassword, logout, useSaveState, type SaveState } from './account';
import { failureText } from './api';
import { MAX_PASSWORD, MIN_PASSWORD } from './protocol';
import './account.css';

const STATE_TEXT: Partial<Record<SaveState, string>> = {
  saved: 'Postępy są zapisane na koncie.',
  saving: 'Zapisuję postępy…',
  offline: 'Serwer nie odpowiada. Postępy są w tej przeglądarce i zapiszą się na koncie, gdy serwer wróci.',
  too_big: 'Zapis konta jest za duży. Usuń stare układy lub tuningi.',
};

/** The player's nick in the top bar; opens the account. Nothing when the game runs without accounts */
export const AccountButton: React.FC<{ className: string }> = ({ className }) => {
  const [open, setOpen] = useState(false);
  const state = useSaveState();
  const nick = accountNick();
  if (nick === null) return null;
  const trouble = state === 'offline' || state === 'too_big';
  return <>
    <button type="button" className={`${className} ${trouble ? 'active-amber' : ''}`} onClick={() => setOpen(true)} title="Twoje konto">
      <CircleUserRound size={14} />
      <span>{nick}</span>
    </button>
    {open && createPortal(<AccountPanel nick={nick} state={state} onClose={() => setOpen(false)} />, document.body)}
  </>;
};

const AccountPanel: React.FC<{ nick: string; state: SaveState; onClose: () => void }> = ({ nick, state, onClose }) => {
  const [changing, setChanging] = useState(false);
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);

  const run = (what: Promise<unknown>, done?: () => void): void => {
    setBusy(true);
    setMessage(null);
    what.then(() => done?.(), (e: unknown) => setMessage({ text: failureText(e), bad: true })).finally(() => setBusy(false));
  };
  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    run(changePassword(old, next), () => {
      setChanging(false);
      setOld('');
      setNext('');
      setMessage({ text: 'Hasło zmienione. Inne przeglądarki zostały wylogowane.', bad: false });
    });
  };

  return (
    // The game must not drive or walk on what is typed here
    <div className="account-back" onClick={onClose} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}>
      <div className="account-panel" role="dialog" aria-label="Twoje konto" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{nick}</h2>
          <button type="button" className="account-close" onClick={onClose} aria-label="Zamknij" autoFocus><X size={16} /></button>
        </header>
        <p>{STATE_TEXT[state]}</p>
        {changing && (
          <form onSubmit={submit}>
            <input type="text" name="username" autoComplete="username" value={nick} readOnly hidden />
            <label htmlFor="account-old">Obecne hasło</label>
            <input id="account-old" type="password" autoComplete="current-password" required maxLength={MAX_PASSWORD} value={old} onChange={(e) => setOld(e.target.value)} />
            <label htmlFor="account-next">Nowe hasło, co najmniej {MIN_PASSWORD} znaków</label>
            <input id="account-next" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={MAX_PASSWORD} value={next} onChange={(e) => setNext(e.target.value)} />
            <button type="submit" className="account-main" disabled={busy}>Zapisz hasło</button>
          </form>
        )}
        {message && <p className={message.bad ? 'gate-error' : 'account-good'} role="status">{message.text}</p>}
        <footer>
          {!changing && <button type="button" onClick={() => { setChanging(true); setMessage(null); }}>Zmień hasło</button>}
          <button type="button" disabled={busy} onClick={() => run(logout())}>Wyloguj się</button>
        </footer>
      </div>
    </div>
  );
};
