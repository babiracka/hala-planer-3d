import React, { useEffect, useRef, useState } from 'react';
import { Banknote, ClipboardList, Dices, HandCoins, KeyRound, Landmark, Navigation, Recycle, X } from 'lucide-react';
import { barGoal, nearestBar } from '../bar/places';
import { atmAt, atmPlace, nearestStation, stationGoal } from '../fuel/stations';
import { GamblePanel } from '../gambling/GamblePanel';
import { casinoGoal, nearestCasino, venueAt, venueFromCar, venuePlace, type Venue } from '../gambling/places';
import { BetPanel as HorseBetPanel } from '../horses/BetPanel';
import { setGpsGoal } from '../gps/navigation';
import { BetPanel } from '../speedway/BetPanel';
import { HeatCard } from '../speedway/HeatCard';
import { useRace, type RaceStore } from '../race/RaceStore';
import { isTestCar } from '../dealer/past';
import { CATALOG, type SceneObject } from '../types';
import { monthOf } from '../rent/rules';
import { useRent } from '../rent/rentStore';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract, useScooterTaken } from '../utils/interact';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { sellConverters, useConverters } from './converters';
import { watchLaps } from './laps';
import { setMoneyKey } from './moneyKey';
import { colorName, CONDITIONS, quote, stepOrder, useOrder, type Quote } from './orders';
import { clock, OrderPanel } from './OrderPanel';
import { racePrize } from './rewards';
import { nearestScrapyard, scrapyardAt, scrapyardGoal } from './scrapyards';
import { isFence, isStolen, nearestFence, orderedKind, orderedName, stealTarget } from './theft';
import { claimRace, deposit, earn, useWallet, withdraw, zl } from './wallet';
import { offerWallet } from './walletPanel';
import { resumePhoneFrom } from '../phone/phoneStore';
import { ActSlot } from '../components/ui/ActSlot';
import { showCityNotice } from '../city/cityNotice';
import { isNormalMode } from '../mode/gameMode';
import { levelAt, LEVELS, powerText } from '../mode/levels';
import { WorldAct } from '../interact/WorldAct';
import './money.css';

const CHECK_MS = 200;
const LAST_MS = 4000;
/** Slower than this counts as standing (m/s) */
const STILL = 1;

interface Props {
  active: boolean;
  driving: SceneObject | null;
  /** On foot, and E has nothing else to do */
  canSteal: boolean;
  /** On foot beside a car: E would open its door */
  besideCar: boolean;
  touch: boolean;
  getLiveCarPose: MapSources['getLiveCarPose'];
  raceStore: RaceStore;
  localPeerId: string | null;
  onSteal: () => void;
  onSell: () => void;
}
interface Spot { atm: boolean; fence: boolean; scrap: boolean; /** For the car driven here, 0 = not for sale */ price: number; ordered: boolean; missing: string; /** Name of the car to steal, '' = one that can't be */ steal: string | null; gamble: Venue | null; /** Place to gamble at after getting out of the car */ getOut: string | null }
const NO_QUOTE: Quote = { price: 0, ordered: false, missing: '' };
const NOWHERE: Spot = { atm: false, fence: false, scrap: false, ...NO_QUOTE, steal: null, gamble: null, getOut: null };

/** The wallet, and what can be done about money right here */
export const MoneyHud: React.FC<Props> = (props) => {
  const wallet = useWallet();
  useRacePrize(props.raceStore, props.localPeerId);
  useEffect(watchLaps, []);
  return wallet.on && props.active ? <Hud {...props} /> : null;
};

function useRacePrize(store: RaceStore, localPeerId: string | null): void {
  const { state } = useRace(store);
  useEffect(() => {
    const prize = state && racePrize(state, localPeerId);
    if (prize && claimRace(state.id)) earn(prize.sum, `Wyścig: ${prize.place}. miejsce`);
  }, [state, localPeerId]);
}

const Hud: React.FC<Props> = ({ driving, canSteal, besideCar, touch, getLiveCarPose, onSteal, onSell }) => {
  const { cash, bank, withdrawal, last, earned } = useWallet();
  const level = levelAt(earned);
  const reached = useRef(level);
  useEffect(() => {
    if (isNormalMode() && level > reached.current) showCityNotice(`Poziom ${level}: ${LEVELS[level - 1].name}. Otwarte: ${powerText(level)}`);
    reached.current = level;
  }, [level]);
  const { count: converters, worth } = useConverters();
  const { round } = useRent();
  const pad = usePadHints();
  const [open, setOpen] = useState(false);
  useEffect(() => offerWallet(() => setOpen(true)), []);
  const [spot, setSpot] = useState(NOWHERE);
  const [playing, setPlaying] = useState<Venue | null>(null);
  const [choosing, setChoosing] = useState(false);

  const live = useRef({ driving, canSteal, besideCar, getLiveCarPose });
  live.current = { driving, canSteal, besideCar, getLiveCarPose };
  useEffect(() => {
    let before = { x: NaN, z: NaN };
    const timer = window.setInterval(() => {
      const now = live.current;
      const at = (now.driving && now.getLiveCarPose(now.driving.id)) ?? localPlayerPose;
      stepOrder(at.x, at.z, now.driving);
      const still = Math.hypot(at.x - before.x, at.z - before.z) < (STILL * CHECK_MS) / 1000 || !now.driving;
      before = { x: at.x, z: at.z };
      const station = still ? atmAt(at.x, at.z) : null;
      const fence = station !== null && isFence(station);
      const target = now.canSteal && localPlayerPose.mode === 'walk' ? stealTarget(at.x, at.z) : null;
      const venue = !now.driving && (now.canSteal || now.besideCar) ? venueAt(at.x, at.z) : null;
      const next: Spot = {
        atm: station !== null, fence, scrap: still && scrapyardAt(at.x, at.z) !== null,
        ...(fence && now.driving && isStolen(now.driving.id) ? quote(now.driving) : NO_QUOTE),
        steal: target && (target.kind ? CATALOG[target.kind].name : ''),
        // One parks right at the window, so a car beside does not matter there. At a station E stays with the car
        gamble: venue?.kind === 'station' && !now.canSteal ? null : venue,
        getOut: now.driving && still ? venueFromCar(at.x, at.z) : null,
      };
      setSpot((old) => (old.atm === next.atm && old.fence === next.fence && old.scrap === next.scrap && old.price === next.price && old.ordered === next.ordered && old.missing === next.missing && old.steal === next.steal && old.gamble === next.gamble && old.getOut === next.getOut ? old : next));
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const canDeposit = spot.atm && cash > 0;
  const shut = round && Boolean(monthOf(round.month).fenceShut);
  const canSell = spot.price > 0 && !shut;
  const canGamble = spot.gamble !== null;
  // On foot only: the slot machine stands beside the cash machine
  const canWithdraw = spot.gamble?.kind === 'station' && withdrawal > 0;
  // Nobody comes for an order with another stolen car: that one is sold first
  // On a test drive the 3 gives the car back to the lot, wherever we are
  const testing = driving !== null && isTestCar(driving.id);
  const canOrder = spot.fence && !canSell && !testing && !shut;
  // Never both at once: a scrapyard is no petrol station
  const canScrap = spot.scrap && converters > 0 && !testing;
  useEffect(() => {
    setMoneyKey(canSell || canScrap || canOrder ? 'Digit3' : canGamble ? 'Digit4' : canDeposit ? 'Digit2' : null);
    return () => setMoneyKey(null);
  }, [canSell, canScrap, canOrder, canDeposit, canGamble]);
  const sell = useRef(onSell);
  sell.current = onSell;
  useEffect(() => {
    if (!canDeposit && !canSell && !canScrap && !canOrder && !canGamble) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      if (e.code === 'Digit2' && canDeposit) deposit();
      else if (e.code === 'Digit3' && canSell) sell.current();
      else if (e.code === 'Digit3' && canScrap) sellConverters();
      else if (e.code === 'Digit3' && canOrder) setChoosing(true);
      else if (e.code === 'Digit1' && canWithdraw) withdraw();
      else if (e.code === 'Digit4' && spot.gamble) setPlaying(spot.gamble);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canDeposit, canSell, canScrap, canOrder, canGamble, canWithdraw, spot.gamble]);

  const sells = canSell || canScrap || canOrder;
  const eSells = useInteract('sell', INTERACT.sell, sells ? () => (canSell ? sell.current() : canScrap ? sellConverters() : setChoosing(true)) : null);
  const eGambles = useInteract('gamble', INTERACT.venue, spot.gamble ? () => setPlaying(spot.gamble) : null);
  const scooter = useScooterTaken();
  const eDeposits = useInteract('deposit', INTERACT.deposit, canDeposit ? deposit : null);

  // The last change stays for a moment; not the one from before this HUD was there
  const first = useRef(last?.seq);
  const [shown, setShown] = useState<typeof last>(null);
  useEffect(() => {
    if (!last || last.seq === first.current) return;
    setShown(last);
    const timer = window.setTimeout(() => setShown(null), LAST_MS);
    return () => window.clearTimeout(timer);
  }, [last]);

  const lead = (to: 'atm' | 'fence' | 'scrap' | 'casino' | 'bar') => {
    const { x, z } = localPlayerPose;
    setGpsGoal(
      to === 'bar' ? barGoal(nearestBar(x, z)) : to === 'casino' ? casinoGoal(nearestCasino(x, z)) : to === 'scrap' ? scrapyardGoal(nearestScrapyard(x, z))
        : stationGoal(to === 'atm' ? nearestStation(x, z) : nearestFence(x, z)));
    setOpen(false);
  };
  // Keys belong to driving again after a click
  const act = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.blur(); fn(); };
  const hint = (key: string) => (touch ? null : <kbd>{key}</kbd>);
  const wanted = spot.fence && driving?.kind === orderedKind();
  // At the wheel the camera trails the car
  const here = () => (live.current.driving && live.current.getLiveCarPose(live.current.driving.id)) ?? localPlayerPose;
  const atm = 'atm';
  const atmAnchor = () => { const p = here(); const s = atmAt(p.x, p.z); return s && atmPlace(s); };
  const scrapAnchor = () => { const p = here(); return scrapyardAt(p.x, p.z); };
  const stealAnchor = () => stealTarget(localPlayerPose.x, localPlayerPose.z)?.car ?? null;

  return (
    <>
      <div className="money-hud">
        <button type="button" className="money-pill" onClick={act(() => setOpen(!open))} aria-expanded={open} title="Portfel">
          <span className="money-cash"><Banknote size={15} aria-label="Gotówka" /> {zl(cash)}</span>
          <span className="money-bank"><Landmark size={13} aria-label="Bank" /> {zl(bank)}</span>
          {isNormalMode() && <LevelBar earned={earned} />}
        </button>
        <OrderCard />
        <HeatCard />
        <div role="status">
          {shown && (
            <p key={shown.seq} className={`money-last ${shown.amount < 0 ? 'minus' : ''}`}>
              {shown.amount !== 0 && <strong>{shown.amount > 0 ? '+' : '−'}{zl(Math.abs(shown.amount))}</strong>} {shown.text}
            </p>
          )}
        </div>
        {open && (
          <section className="money-panel" aria-label="Portfel">
            <header>
              <strong>Portfel</strong>
              <button type="button" onClick={() => { setOpen(false); resumePhoneFrom('wallet'); }} aria-label="Zamknij portfel"><X size={16} /></button>
            </header>
            {isNormalMode() && <LevelNote earned={earned} />}
            <button type="button" className="money-go" onClick={() => lead('atm')}><Navigation size={14} /> Najbliższy bankomat</button>
            <button type="button" className="money-go" onClick={() => lead('fence')}><Navigation size={14} /> Najbliższy skup aut</button>
            <button type="button" className="money-go" onClick={() => lead('scrap')}><Navigation size={14} /> Najbliższy skup złomu</button>
            <button type="button" className="money-go" onClick={() => lead('casino')}><Navigation size={14} /> Najbliższe kasyno</button>
            <button type="button" className="money-go" onClick={() => lead('bar')}><Navigation size={14} /> Najbliższy bar z bilardem</button>
            <p>Gotówka przepada, gdy zatrzyma cię policja. Wpłać ją w bankomacie pod szyldem każdej stacji. Tam też wypłacisz gotówkę z banku, gdy podejdziesz pieszo.</p>
            <p>Zarobisz na wyścigach, ucieczkach, nowych okolicach i kradzionych autach. Skupuje je Petro Zenek, za rozbite płaci mniej. Ma też zlecenia na konkretne auta, dużo lepiej płatne.</p>
            <p>W tej godzinie za podwójną cenę bierze: <strong>{orderedName()}</strong></p>
            <p>Katalizatory wytniesz z aut na parkingach, a kupi je skup złomu. Każdy jest wart co innego. Masz: <strong>{converters} szt.{converters > 0 && ` za ${zl(worth)}`}</strong></p>
            <p>Potrąconego kukiriniarza zapakuj do auta i zawieź na SOR, a jego hulajnogę na złom.</p>
            <p>Na Nadodrzu ktoś zawsze ma mefedron do rozwiezienia. Czeka przy przystanku, pinezka jest na mapie.</p>
          </section>
        )}
      </div>

      {(canDeposit || spot.price > 0 || canOrder || canGamble || spot.getOut || spot.scrap || spot.steal !== null) && (
        <ActSlot>
          <div className="money-actions">
            {canSell && (
              <WorldAct id="sell" group={atm} at={atmAnchor} icon={HandCoins} label={`Sprzedaj auto za ${zl(spot.price)}${spot.ordered ? ' (zlecenie)' : wanted ? ' (zamówione)' : ''}`} run={onSell} keyLabel="E"><button type="button" onClick={act(onSell)}>
                <HandCoins size={16} /> Sprzedaj auto za {zl(spot.price)}{spot.ordered ? ' (zlecenie)' : wanted && ' (zamówione)'} {hint(pad ? '✚→' : eSells ? 'E' : '3')}
              </button></WorldAct>
            )}
            {spot.missing && <WorldAct id="sell-missing" group={atm} at={atmAnchor} icon={ClipboardList} label={`Zlecenie: ${spot.missing}`} disabled><span className="money-no">Zlecenie: {spot.missing}</span></WorldAct>}
            {canOrder && (
              <WorldAct id="orders" group={atm} at={atmAnchor} icon={ClipboardList} label="Zlecenia Zenka" run={() => setChoosing(true)} keyLabel="E"><button type="button" className="order" onClick={act(() => setChoosing(true))}>
                <ClipboardList size={16} /> Zlecenia Zenka {hint(pad ? '✚→' : eSells ? 'E' : '3')}
              </button></WorldAct>
            )}
            {spot.price > 0 && shut && <WorldAct id="sell-shut" group={atm} at={atmAnchor} icon={HandCoins} label="Zenek na urlopie do końca lutego" disabled><span className="money-no">Zenek na urlopie do końca lutego</span></WorldAct>}
            {canScrap && (
              <WorldAct id="scrap" at={scrapAnchor} icon={Recycle} label={`Sprzedaj katalizatory (${converters} szt.) za ${zl(worth)}`} run={sellConverters} keyLabel="E"><button type="button" onClick={act(sellConverters)}>
                <Recycle size={16} /> Sprzedaj katalizatory ({converters} szt.) za {zl(worth)} {hint(pad ? '✚→' : eSells ? 'E' : '3')}
              </button></WorldAct>
            )}
            {spot.scrap && !converters && <WorldAct id="scrap" at={scrapAnchor} icon={Recycle} label="Przywieź katalizatory albo hulajnogi" title="Skup złomu" disabled><span className="money-no">Skup złomu: przywieź katalizatory albo hulajnogi</span></WorldAct>}
            {canDeposit && (
              <WorldAct id="deposit" group={atm} at={atmAnchor} icon={Landmark} label={`Wpłać ${zl(cash)}`} run={deposit} keyLabel="E"><button type="button" onClick={act(deposit)}>
                <Landmark size={16} /> Wpłać {zl(cash)} {!(pad && (canSell || canOrder || canGamble)) && hint(pad ? '✚→' : eDeposits ? 'E' : '2')}
              </button></WorldAct>
            )}
            {canWithdraw && (
              <WorldAct id="withdraw" group={atm} at={atmAnchor} icon={Banknote} label={`Wypłać ${zl(withdrawal)}`} run={withdraw} keyLabel="1"><button type="button" onClick={act(withdraw)}>
                <Banknote size={16} /> Wypłać {zl(withdrawal)} {!pad && hint('1')}
              </button></WorldAct>
            )}
            {spot.gamble && (
              <WorldAct id="gamble" group={spot.gamble.kind === 'station' ? atm : 'gamble'} at={spot.gamble.kind === 'station' ? atmAnchor : venuePlace(spot.gamble)} icon={Dices} label={gambleText(spot.gamble)} title={spot.gamble.kind === 'casino' ? spot.gamble.name : undefined} run={() => setPlaying(spot.gamble)} keyLabel="E"><button type="button" className="gamble" onClick={act(() => setPlaying(spot.gamble))}>
                <Dices size={16} /> {spot.gamble.kind === 'casino' ? `Wejdź: ${spot.gamble.name}` : gambleText(spot.gamble)} {hint(pad ? '✚→' : eGambles ? 'E' : '4')}
              </button></WorldAct>
            )}
            {spot.getOut && <span className="money-no">{spot.getOut}: wysiądź z auta, żeby zagrać</span>}
            {spot.steal ? (
              <WorldAct id="steal" at={stealAnchor} icon={KeyRound} label="Ukradnij" title={spot.steal} run={onSteal} keyLabel="F"><button type="button" className="steal" onClick={act(onSteal)}>
                <KeyRound size={16} /> Ukradnij: {spot.steal} {!scooter && hint(pad ? 'Y' : 'F')}
              </button></WorldAct>
            ) : spot.steal === '' && <WorldAct id="steal" at={stealAnchor} icon={KeyRound} label="Tego auta nie da się ukraść" disabled><span className="money-no">Tego auta nie da się ukraść</span></WorldAct>}
          </div>
        </ActSlot>
      )}
      {playing && (playing.kind === 'speedway' ? <BetPanel venue={playing} onClose={() => setPlaying(null)} />
        : playing.kind === 'horses' ? <HorseBetPanel venue={playing} onClose={() => setPlaying(null)} />
          : <GamblePanel venue={playing} onClose={() => setPlaying(null)} />)}
      {choosing && <OrderPanel onClose={() => setChoosing(false)} />}
    </>
  );
};

const gambleText = (v: Venue): string => (v.kind === 'casino' ? 'Wejdź' : v.kind === 'speedway' ? 'Obstaw bieg' : v.kind === 'horses' ? 'Postaw na konia' : 'Zagraj na automacie');

const LevelBar: React.FC<{ earned: number }> = ({ earned }) => {
  const level = levelAt(earned);
  const [from, to] = [LEVELS[level - 1].from, LEVELS[level]?.from ?? 0];
  return (
    <span className="money-level">
      Poziom {level}
      <i aria-hidden><b style={{ width: `${to ? ((earned - from) / (to - from)) * 100 : 100}%` }} /></i>
    </span>
  );
};

const LevelNote: React.FC<{ earned: number }> = ({ earned }) => {
  const level = levelAt(earned);
  const next = LEVELS[level];
  return (
    <p>
      <strong>Poziom {level}: {LEVELS[level - 1].name}</strong>, {powerText(level)}.
      {next && ` Zarób jeszcze ${zl(next.from - earned)}, a otworzysz poziom ${level + 1}: ${powerText(level + 1)}.`}
    </p>
  );
};

const OrderCard: React.FC = () => {
  const { order, have, metres, left } = useOrder();
  if (!order) return null;
  const far = metres >= 1000 ? `${(metres / 1000).toFixed(1).replace('.', ',')} km` : `${metres} m`;
  return (
    <p className="order-card">
      <strong>{CATALOG[order.kind].shortName}, {colorName(order)}</strong>
      <span>{CONDITIONS[order.condition].name} · {clock(left)} · {zl(order.pay)}</span>
      <span>{have ? `Zawieź do Zenka, ${far}` : `${order.area}, ${far}`}</span>
    </p>
  );
};
