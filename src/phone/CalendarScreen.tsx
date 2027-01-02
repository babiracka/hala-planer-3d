import React, { useEffect, useState } from 'react';
import { Flag, Mountain, PartyPopper, Ticket, Trophy, Users, type LucideIcon } from 'lucide-react';
import { plannedUntil } from '../events/calendar';
import { EVENTS, MEET } from '../events/catalog';
import { amIn, answerEvent, canEnter, useEvents } from '../events/events';
import { speedwayGoal } from '../gambling/places';
import { openRace, startOf } from '../horses/races';
import { partyniceGoal } from '../horses/track';
import { LOTS, spotGoal } from '../meet/lots';
import { useMeet } from '../meet/meet';
import { useRace, type RaceStore } from '../race/RaceStore';
import { CYCLE, heatClock, START } from '../speedway/heat';
import { trafficClock } from '../traffic/trafficSim';
import { lead, type PhoneContext } from './modes';
import { setPhone } from './phoneStore';

const DAYS = 14;
const LOOK_MS = 5000;
const WEEK = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'];

const hour = (at: number): string => new Date(at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const dayAfter = (d: Date, days: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const keyOf = (at: number | Date): string => new Date(at).toDateString();
function when(at: number, now: Date): string {
  if (at <= now.getTime()) return `od ${hour(at)}`;
  const day = keyOf(at) === keyOf(now) ? 'dziś' : keyOf(at) === keyOf(dayAfter(now, 1)) ? 'jutro'
    : new Date(at).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' });
  return `${day}, ${hour(at)}`;
}
/** To the next one, by the clock of the room */
const inText = (seconds: number): string => (seconds < 60 ? 'za chwilę' : `za ${Math.round(seconds / 60)} min`);

interface Entry { key: string; at: number; icon: LucideIcon; name: string; text: string; button?: string; run?: () => void }

/** What is on now, what comes in two weeks, and the races that go round all day */
export const CalendarScreen: React.FC<{ context: PhoneContext; go: (fn: () => void) => void; raceStore: RaceStore }> = ({ context, go, raceStore }) => {
  const [now, setNow] = useState(() => new Date());
  const [picked, setPicked] = useState<string | null>(null);
  const { ev } = useEvents();
  const meet = useMeet();
  const race = useRace(raceStore).state;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), LOOK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const monday = dayAfter(now, -((now.getDay() + 6) % 7));
  const { events, league } = plannedUntil(dayAfter(monday, DAYS).getTime(), now.getTime());
  const entries: Entry[] = [
    ...events.map(({ name, start, ev: i, p }): Entry => {
      const def = EVENTS[i];
      const lot = i === MEET ? LOTS[p] : null;
      return {
        key: `${name}${start}`, at: start, icon: lot ? Users : Mountain, name,
        text: lot ? `${lot.name}. W pokoju, od dwóch osób.` : def.text(p),
        ...(lot && { button: 'Prowadź', run: () => go(() => lead(spotGoal(lot))) }),
      };
    }),
    ...league.map((at): Entry => ({
      key: `league${at}`, at, icon: Trophy, name: 'Wyniki ligi', text: 'Rozstrzygnięcie tygodnia i nagrody za podium.', button: 'Tabela', run: () => setPhone({ screen: 'league' }),
    })),
  ].sort((a, b) => a.at - b.at);
  const shown = entries.filter((e) => !picked || keyOf(e.at) === picked);

  const card = (key: string, Icon: LucideIcon, name: string, facts: string, text?: string, button?: string, run?: () => void) => (
    <article key={key}>
      <Icon size={20} aria-hidden />
      <h3>{name}</h3>
      <small>{facts}</small>
      {text && <p>{text}</p>}
      {button && <button type="button" onClick={run}>{button}</button>}
    </article>
  );
  const live = [
    ev && (ev.phase === 'offer' || ev.phase === 'run') && !(ev.ev === MEET && meet) && card(
      'event', PartyPopper, EVENTS[ev.ev].name, amIn(ev) ? 'bierzesz udział' : ev.phase === 'offer' ? 'trwają zapisy' : 'trwa', EVENTS[ev.ev].detail?.(ev.p),
      !amIn(ev) && canEnter(ev) ? 'Dołącz' : undefined, () => go(() => answerEvent(true)),
    ),
    meet && card('meet', Users, 'Spot', 'trwa', LOTS[meet.lot].name, 'Prowadź', () => go(() => lead(spotGoal(LOTS[meet.lot])))),
    race && race.phase !== 'finished' && card('race', Flag, race.route.name || 'Wyścig', race.phase === 'lobby' ? 'trwają zapisy' : 'trwa', undefined, 'Pokaż', () => go(context.planRace)),
  ].filter(Boolean);

  const { t } = heatClock();
  const heatIn = (START - t + CYCLE) % CYCLE;
  const today = keyOf(now);
  return (
    <div className="phone-list calendar">
      <div className="calendar-days">
        {WEEK.map((d) => <span key={d} aria-hidden>{d}</span>)}
        {Array.from({ length: DAYS }, (_, i) => {
          const day = dayAfter(monday, i);
          const key = keyOf(day);
          const on = entries.filter((e) => keyOf(e.at) === key);
          return (
            <button
              key={key} type="button" disabled={!on.length} aria-pressed={picked === key} aria-current={key === today ? 'date' : undefined}
              className={key === today ? 'today' : day < now ? 'past' : ''} onClick={() => setPicked(picked === key ? null : key)}
              aria-label={`${day.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' })}${on.length ? `: ${on.map((e) => e.name).join(', ')}` : ''}`}
            >
              {day.getDate()}<i aria-hidden>{on.map((e) => <b key={e.key} />)}</i>
            </button>
          );
        })}
      </div>
      {!picked && live.length > 0 && <><h4>Teraz</h4>{live}</>}
      <h4>{picked && shown.length ? new Date(shown[0].at).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Najbliższe'}</h4>
      {shown.map((e) => card(e.key, e.icon, e.name, when(e.at, now), e.text, e.button, e.run))}
      {!picked && <>
        <h4>Codziennie, co kilka minut</h4>
        {card('horses', Ticket, 'Gonitwa na Partynicach', `następna ${inText(startOf(openRace()) - trafficClock())}`, undefined, 'Prowadź', () => go(() => lead(partyniceGoal())))}
        {card('speedway', Flag, 'Żużel na Olimpijskim', `następny bieg ${inText(heatIn)}`, undefined, 'Prowadź', () => go(() => lead(speedwayGoal())))}
      </>}
    </div>
  );
};
