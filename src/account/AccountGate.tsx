import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { accountNick, isSignedIn, login, register, resume, useSaveState } from './account';
import { callAccount, failureText, HAS_ACCOUNTS } from './api';
import { MAX_NICK, MAX_PASSWORD, MIN_PASSWORD } from './protocol';
import './account.css';

const App = lazy(() => import('../App'));
const DRIVE_IN_MS = 900;

/** `asking`: the form is shown. `entering`: the camera drives in through the gate, then the game loads */
type Stage = 'checking' | 'asking' | 'entering' | 'playing';

export const AccountGate: React.FC = () => {
  const freshStart = new URLSearchParams(window.location.search).has('fresh');
  const [stage, setStage] = useState<Stage>(freshStart || !HAS_ACCOUNTS ? 'playing' : isSignedIn() ? 'checking' : 'asking');
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (stage !== 'checking' || asked.current) return;
    asked.current = true;
    resume().then(
      (known) => setStage(known ? 'playing' : 'asking'),
      (e: unknown) => { setError(failureText(e)); setStage('asking'); },
    );
  }, [stage]);

  useEffect(() => {
    if (stage !== 'entering') return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setStage('playing'), calm ? 0 : DRIVE_IN_MS);
    return () => clearTimeout(timer);
  }, [stage]);

  if (stage === 'playing') {
    return (
      <Suspense fallback={<div className="gate-dark" role="status">Wczytuję grę…</div>}>
        <App />
        <GameOver />
      </Suspense>
    );
  }
  if (stage === 'checking') return <div className="gate-dark" role="status">Wczytuję konto…</div>;
  return (
    <main className={`gate ${stage === 'entering' ? 'gate-entering' : ''}`}>
      <img className="gate-view" src="/login.webp" alt="" />
      <GateForm startError={error} onDone={() => setStage('entering')} />
    </main>
  );
};

const GateForm: React.FC<{ startError: string | null; onDone: () => void }> = ({ startError, onDone }) => {
  const [isNew, setIsNew] = useState(accountNick() === null);
  const [nick, setNick] = useState(accountNick() ?? '');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [invite, setInvite] = useState('');
  const [needsInvite, setNeedsInvite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(startError);

  useEffect(() => {
    callAccount<{ invite: boolean }>('info', { get: true }).then((i) => setNeedsInvite(i.invite), (e: unknown) => setError(failureText(e)));
  }, []);

  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    (isNew ? register(nick, password, invite) : login(nick, password)).then(onDone, (err: unknown) => {
      setError(failureText(err));
      setBusy(false);
    });
  };
  const choose = (next: boolean): void => { setIsNew(next); setError(null); };

  return (
    <form className="gate-form" onSubmit={submit}>
      <h1>Planer Hali 3D</h1>
      <div className="gate-tabs" role="group" aria-label="Logowanie lub nowe konto">
        <button type="button" aria-pressed={!isNew} onClick={() => choose(false)}>Mam konto</button>
        <button type="button" aria-pressed={isNew} onClick={() => choose(true)}>Nowe konto</button>
      </div>

      <label htmlFor="gate-nick">Nick</label>
      <input
        id="gate-nick" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required
        maxLength={MAX_NICK} value={nick} onChange={(e) => setNick(e.target.value)}
      />
      {isNew && <p className="gate-hint">Zobaczą go inni nad Twoim autem.</p>}

      <label htmlFor="gate-password">Hasło</label>
      <div className="gate-password">
        <input
          id="gate-password" name="password" type={shown ? 'text' : 'password'} required
          autoComplete={isNew ? 'new-password' : 'current-password'} minLength={isNew ? MIN_PASSWORD : undefined}
          maxLength={MAX_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)}
        />
        <button type="button" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Ukryj' : 'Pokaż'}</button>
      </div>
      {isNew && <p className="gate-hint">Co najmniej {MIN_PASSWORD} znaków.</p>}

      {isNew && needsInvite && <>
        <label htmlFor="gate-invite">Kod zaproszenia</label>
        <input
          id="gate-invite" autoComplete="off" autoCapitalize="none" spellCheck={false} required
          value={invite} onChange={(e) => setInvite(e.target.value)}
        />
      </>}

      {error && <p className="gate-error" role="alert">{error}</p>}
      <button className="gate-submit" type="submit" disabled={busy}>
        {isNew ? (busy ? 'Zakładam konto…' : 'Załóż konto') : (busy ? 'Loguję…' : 'Zaloguj się')}
      </button>
      {!isNew && <p className="gate-foot">Nie pamiętasz hasła? Nowe ustawi osoba, która Cię zaprosiła.</p>}
      {isNew && accountNick() === null && <p className="gate-foot">Dotychczasowe postępy z tej przeglądarki przejdą na konto.</p>}
    </form>
  );
};

/** The account plays in another browser now, or this one was signed out: nothing done here would be saved */
const GameOver: React.FC = () => {
  const state = useSaveState();
  const over = state === 'elsewhere' || state === 'signed_out';
  useEffect(() => { if (over) document.exitPointerLock?.(); }, [over]);
  if (!over) return null;
  return (
    <div className="gate-over" role="alertdialog" aria-labelledby="gate-over-title">
      <div>
        <h2 id="gate-over-title">{state === 'elsewhere' ? 'Grasz teraz w innej przeglądarce' : 'Wylogowano Cię'}</h2>
        <p>{state === 'elsewhere' ? 'Tamta gra zapisuje postępy na koncie, a ta już nie.' : 'Zaloguj się ponownie, żeby zapisywać postępy.'}</p>
        <button type="button" autoFocus onClick={() => window.location.reload()}>{state === 'elsewhere' ? 'Graj tutaj' : 'Zaloguj się'}</button>
      </div>
    </div>
  );
};
