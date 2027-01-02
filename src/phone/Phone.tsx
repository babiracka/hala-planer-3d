import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import {
  Bell, BellOff, CalendarDays, Camera, Compass, Contact, Map as MapIcon, MessageSquare, Navigation, RefreshCw, Send, Shirt, Smartphone, Trophy, UserPlus, Wallet, Warehouse, X,
} from 'lucide-react';
import { editLook } from '../character/myLook';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';
import { GaragesScreen } from '../haliniarstwo/GaragesScreen';
import type { RoundCar } from '../chameleon/types';
import { lotGoal } from '../dealer/lot';
import { useWallet } from '../economy/wallet';
import { nearestFence } from '../economy/theft';
import { openWallet } from '../economy/walletPanel';
import { stationGoal } from '../fuel/stations';
import { useIsChampion, watchLeague } from '../league/league';
import { LeagueScreen } from '../league/LeagueScreen';
import { EXAM_START } from '../licence/route';
import { enterPhoto } from '../photo/photoState';
import type { RaceStore } from '../race/RaceStore';
import type { SceneObject } from '../types';
import { CHAT_MAX_LENGTH, getChatMessages, sanitizeChatText, subscribeChat } from '../utils/chat';
import { usePadHints } from '../utils/gamepad';
import type { ChatSendResult, MultiplayerPlayer } from '../utils/multiplayer';
import { assignPlayerColors } from '../utils/playerColors';
import { localPlayerPose, remotePlayerPosesRef } from '../utils/playerPresence';
import { rig } from '../utils/trailer';
import { isUiModalOpen } from '../utils/uiModal';
import { isBusy } from './busy';
import { CalendarScreen } from './CalendarScreen';
import { answer, ask, isUnread, PEOPLE, ping, readAll, stepMessages, useMessages, useUnread, type Who, type World } from './messages';
import { buttonOf, CLOCK_GOAL, lead, metresTo, MODES, placeOf, startMode, whyNot, type Mode, type PhoneContext } from './modes';
import { setPhone, suspendPhoneFor, usePhone, type PhoneSubView, type Screen } from './phoneStore';
import { suggest } from './suggest';
import { PHONE_KEY, usePhoneKeys } from './usePhoneKeys';
import './phone.css';

const STEP_MS = 3000;
const TOAST_MS = 9000;

interface Props {
  /** In the world, and nothing covers it */
  active: boolean;
  touch: boolean;
  inRoom: boolean;
  players: MultiplayerPlayer[];
  chatPeerId: string | null;
  localPeerId: string | null;
  objects: SceneObject[];
  driving: SceneObject | null;
  passenger: boolean;
  raceStore: RaceStore;
  onMap: () => void;
  onRaceMap: () => void;
  bringCar: () => RoundCar | null;
  onRoom: () => void;
  onSend: (text: string) => ChatSendResult;
  localNick: string;
  onPreviewProperty: (propertyId: string) => void;
  onOpenFlagCreator: () => void;
  onRentProperty: (propertyId: string, crew?: string[]) => { ok: boolean; message: string };
  onJoinCrewAd: (adId: string) => { ok: boolean; message: string };
  onLeaveProperty: () => void;
  onToast: (msg: string) => void;
}

const far = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace('.', ',')}\u00a0km` : `${Math.max(10, Math.round(m / 10) * 10)}\u00a0m`);

/** The phone in the pocket: a button and a note on the screen, and the phone itself once it is out */
export const Phone: React.FC<Props> = (props) => {
  const { active, touch, raceStore, localPeerId } = props;
  const { open, muted } = usePhone();
  const padHints = usePadHints();
  const unread = useUnread();
  const messages = useMessages();
  const live = useRef(props);
  live.current = props;

  const world = (): World => ({ x: localPlayerPose.x, z: localPlayerPose.z, driving: live.current.driving, objects: live.current.objects });
  useEffect(watchLeague, []);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      const now = isBusy(raceStore, localPeerId);
      setBusy(now);
      if (!now && !document.hidden && localPlayerPose.valid) stepMessages(world());
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, [active, raceStore, localPeerId]);

  // What came during a race is shown after it
  const news = messages[messages.length - 1];
  const waiting = !!news && !news.mine && isUnread(news);
  const [toast, setToast] = useState(0);
  const told = useRef(0);
  useEffect(() => {
    if (!active || busy || muted || open || !waiting || told.current === news.id) return;
    told.current = news.id;
    setToast(news.id);
    ping();
  }, [active, busy, muted, open, waiting, news]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(0), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const take = () => {
    if (isUiModalOpen()) return;
    setToast(0);
    setPhone({ open: true, ...(unread ? { screen: 'chat' as const } : {}) });
  };
  const takeRef = useRef(take);
  takeRef.current = take;
  useEffect(() => {
    if (!active || open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== PHONE_KEY || e.repeat || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      e.preventDefault();
      takeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, open]);
  // Out of the world, or something else took over: back into the pocket
  useEffect(() => { if (!active) setPhone({ open: false }); }, [active]);

  if (!active) return null;
  if (open) return <Handset {...props} world={world} />;
  const shown = toast && news?.id === toast ? news : null;
  return (
    <div className="phone-pocket">
      <button type="button" className="phone-enter" onClick={(e) => { e.currentTarget.blur(); take(); }} title={touch ? 'Telefon' : 'Telefon (Tab)'} aria-label={unread ? `Telefon, nieprzeczytane: ${unread}` : 'Telefon'}>
        <Smartphone size={20} />
        {unread > 0 && <b>{unread}</b>}
      </button>
      <div role="status">
        {shown && (
          <button type="button" className="phone-toast" onClick={take}>
            <strong style={{ color: PEOPLE[shown.who].color }}>{PEOPLE[shown.who].name}</strong>
            <span>{shown.text}</span>
            {!touch && <kbd>{padHints ? 'R3' : 'Tab'}</kbd>}
          </button>
        )}
      </div>
    </div>
  );
};

const SCREENS: Record<Screen, string> = { chat: 'Czat ekipy', todo: 'Co robić teraz', calendar: 'Kalendarz', garages: 'Garaże i hale', league: 'Liga tygodnia', contacts: 'Kontakty' };

const Handset: React.FC<Props & { world: () => World }> = (props) => {
  const { touch, inRoom, players, driving, passenger, onMap, onRaceMap, bringCar, onRoom, onSend, localNick, onPreviewProperty, onOpenFlagCreator, onRentProperty, onJoinCrewAd, onLeaveProperty, onToast } = props;
  const { screen, muted } = usePhone();
  const wallet = useWallet();
  const unread = useUnread();
  const [writing, setWriting] = useState(false);
  const close = () => setPhone({ open: false, reopenAfter: null });
  const panel = usePhoneKeys(screen, (s) => setPhone({ screen: s }), close);
  /** Into the pocket first: the other screen wants the keys too */
  const go = (fn: () => void, remember?: PhoneSubView) => {
    flushSync(() => (remember && isHaliniarstwoOn() ? suspendPhoneFor(remember) : close()));
    fn();
  };

  const key = (label: string, Icon: typeof MapIcon, to: Screen | (() => void), off = '', remember?: PhoneSubView) => (
    <button
      key={label} type="button" className="phone-key" aria-pressed={typeof to === 'string' ? to === screen : undefined} disabled={!!off} title={off || undefined}
      onClick={() => (typeof to === 'string' ? setPhone({ screen: to }) : go(to, remember))}
    >
      <Icon size={20} />{label}{to === 'chat' && unread > 0 && <b>{unread}</b>}
    </button>
  );
  const context: PhoneContext = {
    x: localPlayerPose.x, z: localPlayerPose.z, carId: driving?.id ?? null, passenger, people: inRoom ? Math.max(1, players.length) : 1, planRace: onRaceMap, bringCar,
  };
  return (
    <div className={`phone ${touch ? 'touch' : ''} ${writing ? 'writing' : ''}`} role="dialog" aria-modal="true" aria-label="Telefon" tabIndex={-1} ref={panel}>
      <div className="phone-body">
        <header>
          <span className="phone-tape">HALA</span>
          <Clock />
          <button type="button" aria-pressed={muted} onClick={() => setPhone({ muted: !muted })} aria-label="Wycisz telefon" title={muted ? 'Telefon wyciszony' : 'Wycisz telefon'}>
            {muted ? <BellOff size={18} /> : <Bell size={18} />}
          </button>
          <button type="button" onClick={close} aria-label="Schowaj telefon" title="Schowaj telefon"><X size={20} /></button>
        </header>
        <section className="phone-screen" aria-label={SCREENS[screen]}>
          <h2>{SCREENS[screen]}</h2>
          {screen === 'chat' ? <Chat {...props} onWriting={setWriting} onRoom={() => go(onRoom)} />
            : screen === 'todo' ? <Todo context={context} go={go} />
              : screen === 'calendar' ? <CalendarScreen context={context} go={go} raceStore={props.raceStore} />
              : screen === 'garages' ? (
                <GaragesScreen
                  inRoom={inRoom}
                  localNick={localNick}
                  onPreviewProperty={(id) => go(() => onPreviewProperty(id))}
                  onOpenFlagCreator={() => go(onOpenFlagCreator)}
                  onRentProperty={onRentProperty}
                  onJoinCrewAd={onJoinCrewAd}
                  onLeaveProperty={onLeaveProperty}
                  onPostCrewAdChat={(text) => { onSend(text); }}
                  onClosePhone={close}
                  onToast={onToast}
                />
              )
              : screen === 'league' ? <LeagueScreen context={context} go={go} />
                : <Contacts {...props} context={context} go={go} />}
        </section>
      </div>
      <nav className="phone-keys" aria-label="Klawisze telefonu">
        {key('Czat', MessageSquare, 'chat')}
        {key('Co robić', Compass, 'todo')}
        {key('Kalendarz', CalendarDays, 'calendar')}
        {isHaliniarstwoOn() && key('Garaże', Warehouse, 'garages')}
        {key('Liga', Trophy, 'league')}
        {key('Kontakty', Contact, 'contacts')}
        {key('Mapa', MapIcon, onMap, '', 'map')}
        {key('Portfel', Wallet, openWallet, wallet.on ? '' : 'Pieniądze są wyłączone', 'wallet')}
        {key('Aparat', Camera, () => enterPhoto(!inRoom), '', 'photo')}
        {key('Postać', Shirt, () => editLook(true))}
      </nav>
    </div>
  );
};

const Clock: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 5000);
    return () => window.clearInterval(timer);
  }, []);
  return <time>{now.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</time>;
};

// --- Chat: the room and the people of the game in one thread ----------------------------------------

const ChatNick: React.FC<{ nick: string; color?: string }> = ({ nick, color }) => (
  <strong className={useIsChampion(nick) ? 'champion' : ''} style={color ? { color: `color-mix(in srgb, ${color} 55%, #fff)` } : undefined}>{nick}</strong>
);

const Chat: React.FC<Props & { onWriting: (on: boolean) => void }> = ({ inRoom, chatPeerId, onSend, onRoom, onWriting }) => {
  const room = useSyncExternalStore(subscribeChat, getChatMessages);
  const local = useMessages();
  const [draft, setDraft] = useState('');
  const [hint, setHint] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => [
    ...room.map((m) => ({ key: `r${m.id}`, at: m.at, room: m, local: null })),
    ...local.map((m) => ({ key: `l${m.id}`, at: m.at, room: null, local: m })),
  ].sort((a, b) => a.at - b.at), [room, local]);
  useEffect(readAll, [local]);
  useLayoutEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [lines]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sanitizeChatText(draft)) return;
    const result = onSend(draft);
    if (result === 'sent') setDraft('');
    setHint(result === 'sent' ? '' : result === 'rate_limited' ? 'Za szybko, odczekaj chwilę' : 'Brak połączenia z pokojem');
  };
  return (
    <>
      <div className="phone-thread">
        {!lines.length && <p className="phone-empty">Na razie cisza. Zenek i Bogdan odzywają się, kiedy mają sprawę.</p>}
        {lines.map(({ key, room: r, local: l }) => (r ? (
          <p key={key} className={r.peerId === null ? 'notice' : r.peerId === chatPeerId ? 'mine' : ''}>
            {r.peerId !== chatPeerId && <ChatNick nick={r.nickname} color={r.color} />} {r.text}
          </p>
        ) : l && (
          <React.Fragment key={key}>
            <p className={l.mine ? 'mine' : ''}>
              {!l.mine && <strong style={{ color: PEOPLE[l.who].color }}>{PEOPLE[l.who].name}</strong>} {l.text}
            </p>
            {l.answers.length > 0 && (
              <div className="phone-answers">
                {l.answers.map((a, i) => <button key={a.label} type="button" className={i ? 'no' : 'yes'} onClick={() => answer(l.id, i)}>{a.label}</button>)}
              </div>
            )}
          </React.Fragment>
        )))}
        <div ref={end} />
      </div>
      {inRoom ? (
        <form className="phone-compose" onSubmit={submit}>
          <input
            value={draft} maxLength={CHAT_MAX_LENGTH} placeholder="Napisz do ekipy" aria-label="Wiadomość do pokoju" enterKeyHint="send" autoComplete="off"
            onChange={(e) => { setDraft(e.target.value); setHint(''); }} onFocus={() => onWriting(true)} onBlur={() => onWriting(false)}
          />
          <button type="submit" onMouseDown={(e) => e.preventDefault()} aria-label="Wyślij"><Send size={18} /></button>
          {hint && <span role="status">{hint}</span>}
        </form>
      ) : <button type="button" className="phone-wide" onClick={onRoom}><UserPlus size={16} /> Zaproś ekipę do pokoju</button>}
    </>
  );
};

// --- What to do now ---------------------------------------------------------------------------------

type Go = (fn: () => void) => void;

const ModeCard: React.FC<{ mode: Mode; context: PhoneContext; go: Go }> = ({ mode, context, go }) => {
  const { icon: Icon, name, text, people = 1, money, car } = mode;
  const no = whyNot(mode, context);
  const facts = [
    placeOf(mode, context) ? far(metresTo(mode, context)) : 'na miejscu',
    ...(people > 1 ? [`od ${people} osób`] : []), ...(money ? [`od ${money} zł`] : []), ...(car && !context.carId ? ['weź auto'] : []),
  ];
  return (
    <article className={no ? 'off' : ''}>
      <Icon size={20} aria-hidden />
      <h3>{name}</h3>
      <small>{no ?? facts.join(' · ')}</small>
      <p>{text}</p>
      {!no && <button type="button" onClick={() => go(() => startMode(mode, context))}>{buttonOf(mode, context)}</button>}
    </article>
  );
};

const Todo: React.FC<{ context: PhoneContext; go: Go }> = ({ context, go }) => {
  const [modes, setModes] = useState(() => suggest(context));
  const [all, setAll] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const rest = all ? MODES.filter((m) => !modes.includes(m)).sort((a, b) => Number(!!whyNot(a, context)) - Number(!!whyNot(b, context))) : [];
  return (
    <div className="phone-list" ref={list}>
      {modes.map((m) => <ModeCard key={m.id} mode={m} context={context} go={go} />)}
      <div className="phone-more">
        <button type="button" onClick={() => { setModes(suggest(context, true)); list.current?.scrollTo(0, 0); }}><RefreshCw size={15} /> Inne</button>
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Zwiń listę' : 'Pokaż wszystko'}</button>
      </div>
      {rest.map((m) => <ModeCard key={m.id} mode={m} context={context} go={go} />)}
    </div>
  );
};

// --- Contacts ---------------------------------------------------------------------------------------

const Contacts: React.FC<Props & { context: PhoneContext; go: Go; world: () => World }> = ({ players, inRoom, chatPeerId, context, go, world, onRoom }) => {
  const colors = assignPlayerColors(players);
  const talk = (who: Who) => { ask(who, world()); setPhone({ screen: 'chat' }); };
  const fence = stationGoal(nearestFence(context.x, context.z));
  const row = (name: string, about: string, goal: { x: number; z: number; name: string; radius?: number } | null, color?: string, who?: Who) => (
    <li key={name + about}>
      <i style={{ background: color ?? '#64748b' }} aria-hidden>{name[0]}</i>
      <span><strong>{name}</strong><small>{about}{goal && ` · ${far(Math.hypot(goal.x - context.x, goal.z - context.z))}`}</small></span>
      {who && <button type="button" onClick={() => talk(who)} aria-label={`Napisz: ${name}`}><MessageSquare size={18} /></button>}
      {goal && <button type="button" onClick={() => go(() => lead(goal))} aria-label={`Prowadź: ${name}`}><Navigation size={18} /></button>}
    </li>
  );
  return (
    <ul className="phone-list contacts">
      {inRoom && players.filter((p) => p.peerId !== chatPeerId).map((p) => {
        const at = remotePlayerPosesRef.current.get(p.peerId);
        const there = at && at.mode !== 'plan';
        return row(p.nickname, !at ? 'w pokoju' : at.mode === 'drive' ? 'w aucie' : there ? 'pieszo' : 'ogląda plan hali', there ? { x: at.x, z: at.z, name: p.nickname } : null, colors[p.peerId]);
      })}
      {row('Zenek', 'skup aut i zlecenia', fence, PEOPLE.zenek.color, 'zenek')}
      {row('Bogdan', 'laweta', rig.exists ? { x: rig.x, z: rig.z, name: 'Laweta Bogdana', radius: 6 } : null, PEOPLE.bogdan.color, 'bogdan')}
      {row('Właściciel hali', 'czynsz do 21:37', CLOCK_GOAL, PEOPLE.owner.color, 'owner')}
      {row('Igła i Syn', 'komis', lotGoal())}
      {row('WORD', 'egzaminy na prawo jazdy', { ...EXAM_START, radius: 12 })}
      <li className="phone-invite"><button type="button" className="phone-wide" onClick={() => go(onRoom)}><UserPlus size={16} /> {inRoom ? 'Pokój i zaproszenia' : 'Zaproś ekipę do pokoju'}</button></li>
    </ul>
  );
};
