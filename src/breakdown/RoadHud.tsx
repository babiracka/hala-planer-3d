import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link2, Moon, ShoppingBasket, Thermometer, Wrench, X } from 'lucide-react';
import { showCityNotice } from '../city/cityNotice';
import { funds, pay, useWallet, zl } from '../economy/wallet';
import { useModalPanel } from '../economy/useModalPanel';
import { pumpAt, pumpPlace, type Station } from '../fuel/stations';
import { useMoving } from '../moving/moving';
import { eat, nap, TIRED, useNeeds } from '../needs/needs';
import { useSurvival } from '../needs/survival';
import { useTramView } from '../tramrace/tramStore';
import { usePadHints } from '../utils/gamepad';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { INTERACT, useInteract } from '../utils/interact';
import { localPlayerPose } from '../utils/playerPresence';
import { isUiModalOpen } from '../utils/uiModal';
import { bootFull, faultNow, fit, fixAll, HOT, LOW, PART_IDS, PARTS, stockPart, useBoot, useBreakdown, type Part } from './breakdown';
import { hookUp, unhook, useRope } from './rope';
import { ActSlot } from '../components/ui/ActSlot';
import '../economy/money.css';
import '../barn/barn.css';
import './road.css';
import { WorldAct } from '../interact/WorldAct';
import { ourPlace } from '../interact/places';

const CHECK_MS = 200;
const STILL_KMH = 2;
const HELP_PRICE = 450;
const HELP_S = 25;

const FAULT_TEXT = { heat: 'Silnik się zagotował', oil: 'Silnik bez oleju', battery: 'Padł akumulator', axle: 'Urwana półoś' } as const;
const FOOD = [
  { name: 'Hot dog', about: 'Syci na pół godziny jazdy.', price: 12, food: 60, rest: 0 },
  { name: 'Zapiekanka', about: 'Do pełna. Ser parzy.', price: 18, food: 100, rest: 0 },
  { name: 'Kawa', about: 'Dodaje trochę sił.', price: 9, food: 0, rest: 35 },
  { name: 'Energetyk', about: 'Dodaje dużo sił.', price: 14, food: 5, rest: 55 },
] as const;

const SWEEP_S = 1.15;
const GREEN = 0.22;
const HITS = 3;

/** The pointer has to be stopped on the green a few times */
const Aim: React.FC<{ verb: string; onDone: () => void }> = ({ verb, onDone }) => {
  const pointer = useRef<HTMLElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const since = useRef(performance.now());
  const [hits, setHits] = useState(0);
  const [green, setGreen] = useState(0.4);
  const [missed, setMissed] = useState(false);
  const where = (): number => {
    const t = ((performance.now() - since.current) / 1000 / SWEEP_S) % 2;
    return t < 1 ? t : 2 - t;
  };
  useEffect(() => {
    go.current?.focus();
    let frame = 0;
    const move = () => {
      if (pointer.current) pointer.current.style.left = `${where() * 100}%`;
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, []);
  const act = (): void => {
    const off = Math.abs(where() - green) > GREEN / 2;
    setMissed(off);
    if (off) return;
    if (hits + 1 >= HITS) return onDone();
    setGreen(0.15 + Math.random() * 0.7);
    setHits(hits + 1);
  };
  return (
    <>
      <div className={`barn-bar ${missed ? 'missed' : ''}`}>
        <span style={{ left: `${(green - GREEN / 2) * 100}%`, width: `${GREEN * 100}%` }} />
        <i ref={pointer} />
      </div>
      <button type="button" ref={go} className="barn-do" onClick={act}>{verb} {hits + 1}/{HITS}</button>
      <p className="barn-how">Naciśnij, gdy wskaźnik jest na zielonym.</p>
    </>
  );
};

const Panel: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  const panel = useModalPanel(onClose);
  return createPortal(
    <div className="order-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="order-panel barn-panel" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="order-close" onClick={onClose} aria-label="Zamknij"><X size={20} /></button>
        </header>
        {children}
      </div>
    </div>,
    document.body
  );
};

const RepairPanel: React.FC<{ help: number; onHelp: () => void; onClose: () => void }> = ({ help, onHelp, onClose }) => {
  const view = useBreakdown();
  const { on } = useWallet();
  const [busy, setBusy] = useState<Part | null>(null);
  if (!view) return null;
  return (
    <Panel title={view.fault ? FAULT_TEXT[view.fault] : 'Pod maską'} onClose={onClose}>
      {busy ? (
        <article>
          <h3>{PARTS[busy].name}</h3>
          <Aim verb={PARTS[busy].verb} onDone={() => { fit(busy); setBusy(null); }} />
        </article>
      ) : (
        <article>
          {view.fault === 'heat' && <p>Ma {view.temp}°C. Odpali, gdy spadnie poniżej 95°C, albo od razu po dolaniu płynu.</p>}
          {view.fault === 'axle' && <p>Silnik działa, ale koła nie dostają napędu. Wymień półoś lub wezwij pomoc drogową.</p>}
          <ul className="road-list">
            {PART_IDS.map((p) => (
              <li key={p} className={view.levels[p] <= LOW ? 'low' : ''}>
                <span>{PARTS[p].name}<small>{Math.round(view.levels[p] * 100)}% · w bagażniku: {view.boot[p]}</small></span>
                <button type="button" disabled={view.boot[p] < 1} onClick={() => setBusy(p)}>{PARTS[p].verb}</button>
              </li>
            ))}
          </ul>
        </article>
      )}
      <footer className="road-help">
        <span>Części kupisz na każdej stacji.</span>
        <button type="button" disabled={help > 0} onClick={onHelp}>
          {help > 0 ? `Pomoc będzie za ${help} s` : `Pomoc drogowa${on ? `, ${zl(HELP_PRICE)}` : ''}`}
        </button>
      </footer>
    </Panel>
  );
};

const ShopPanel: React.FC<{ station: Station; onClose: () => void }> = ({ station, onClose }) => {
  const wallet = useWallet();
  const boot = useBoot();
  const survival = useSurvival();
  const buy = (price: number, text: string, then: () => void): void => {
    if (pay(price, text)) then();
    else showCityNotice(`Kosztuje ${zl(price)}, masz ${zl(funds())}`);
  };
  const cost = (n: number): string => (wallet.on ? zl(n) : 'gratis');
  if (!survival) return null;
  return (
    <Panel title={`Sklep: ${station.brand.name}`} onClose={onClose}>
      <article>
        <h3>Coś na ząb</h3>
        <ul className="road-list">
          {FOOD.map((f) => (
            <li key={f.name}>
              <span>{f.name}<small>{f.about}</small></span>
              <button type="button" onClick={() => buy(f.price, f.name, () => eat(f.food, f.rest))}>{cost(f.price)}</button>
            </li>
          ))}
        </ul>
      </article>
      <article>
        <h3>Do bagażnika</h3>
        <ul className="road-list">
          {PART_IDS.map((p) => (
            <li key={p}>
              <span>{PARTS[p].name}<small>Masz: {boot[p]}</small></span>
              <button type="button" disabled={bootFull(p)} onClick={() => buy(PARTS[p].price, PARTS[p].name, () => stockPart(p))}>{bootFull(p) ? 'Pełno' : cost(PARTS[p].price)}</button>
            </li>
          ))}
        </ul>
      </article>
    </Panel>
  );
};

interface Props {
  active: boolean;
  /** Id of the car driven here */
  carId: string | null;
  /** On foot, with no car or sofa at hand */
  free: boolean;
  players: MultiplayerPlayer[];
}

/** Breakdowns, the tow rope, the shop at petrol stations, a nap in the car, and what tiredness and beer do to the eyes */
export const RoadHud: React.FC<Props> = ({ active, carId, free, players }) => {
  const car = useBreakdown();
  const rope = useRope();
  const needs = useNeeds();
  const survival = useSurvival();
  const moving = useMoving();
  const tram = useTramView();
  const pad = usePadHints();
  const [still, setStill] = useState(false);
  const [shop, setShop] = useState<Station | null>(null);
  const [open, setOpen] = useState<'repair' | 'shop' | null>(null);
  const [help, setHelp] = useState(0);

  useEffect(() => {
    if (!active || (!carId && !free)) { setStill(false); setShop(null); return; }
    let last: { x: number; z: number; at: number } | null = null;
    const timer = window.setInterval(() => {
      const { x, z } = localPlayerPose;
      const now = performance.now();
      const kmh = last ? (Math.hypot(x - last.x, z - last.z) / Math.max(1, now - last.at)) * 3600 : Infinity;
      last = { x, z, at: now };
      setStill(kmh < STILL_KMH);
      setShop(!carId || kmh < STILL_KMH ? pumpAt(x, z) : null);
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active, carId, free]);

  const helping = help > 0;
  useEffect(() => {
    if (!helping) return;
    const timer = window.setInterval(() => setHelp((s) => s - 1), 1000);
    return () => window.clearInterval(timer);
  }, [helping]);
  // Help comes to the car it was called to, and is paid for when it is there
  const called = useRef<string | null>(null);
  useEffect(() => {
    if (helping || !called.current) return;
    const there = called.current === carId;
    called.current = null;
    if (!there) return;
    if (!car) return;
    if (faultNow() === '' && !PART_IDS.some((p) => car.levels[p] <= LOW)) { showCityNotice('Auto już sprawne: pomoc drogowa nic nie bierze'); return; }
    if (!pay(HELP_PRICE, 'Pomoc drogowa')) { showCityNotice(`Pomoc drogowa kosztuje ${zl(HELP_PRICE)}, masz ${zl(funds())}`); return; }
    fixAll();
    setOpen(null);
    showCityNotice('Pomoc drogowa naprawiła auto');
  }, [helping, carId, car]);

  // Driving off, getting out or walking away ends the panel for good: left open it would hide every button here and pop up again later
  const gone = open !== null && (!active || (open === 'repair' ? !car || !carId : !shop || !survival));
  useEffect(() => { if (gone) setOpen(null); }, [gone]);

  const fault = car?.fault ?? '';
  const worn = car !== null && PART_IDS.some((p) => car.levels[p] <= LOW);
  const hooked = rope.role === 'pulled' || rope.role === 'pulling';
  const canRepair = active && !!carId && still && !open && (fault !== '' || worn);
  const canShop = active && survival && !!shop && !open;
  const canHook = active && !!carId && !open && (rope.role === 'offer' || (hooked && still));
  const canNap = active && survival && !!carId && still && !open && !hooked && !needs.asleep && needs.rest <= TIRED;
  const eHook = useInteract('rope', INTERACT.rope, canHook ? () => (rope.role === 'offer' ? hookUp() : unhook()) : null);
  const eRepair = useInteract('repair', INTERACT.repair, canRepair ? () => setOpen('repair') : null);
  const eShop = useInteract('shop', INTERACT.shop, canShop ? () => setOpen('shop') : null);
  // E often belongs to the slot machine at the same station. Moving furniture and racing a tram have the 5 first
  const shopKey = canShop && !moving.action && !moving.result && !tram.offer && !tram.run;
  useEffect(() => {
    if (!shopKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Digit5' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      setOpen('shop');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shopKey]);
  const eNap = useInteract('nap', INTERACT.nap, canNap ? nap : null);

  if (!active) return null;
  const nick = 'peerId' in rope ? players.find((p) => p.peerId === rope.peerId)?.nickname ?? 'ziomek' : '';
  const button = (key: string, icon: React.ReactNode, text: string, run: () => void, hasE: boolean, other?: string): React.ReactNode => (
    <button key={key} type="button" className="road-act" onClick={(e) => { e.currentTarget.blur(); run(); }}>{icon} {text} {(hasE || other) && <kbd>{hasE ? 'E' : other}</kbd>}</button>
  );
  return (
    <>
      {car && (car.temp > HOT || fault || worn) && (
        <ActSlot own>
          <div className={`road-state ${fault || car.temp > HOT ? 'bad' : ''}`} role="status">
            <Thermometer size={14} /> {car.temp}°C
            {fault ? <strong>{FAULT_TEXT[fault]}</strong> : PART_IDS.filter((p) => car.levels[p] <= LOW).map((p) => <span key={p}>{PARTS[p].name}: {Math.round(car.levels[p] * 100)}%</span>)}
          </div>
        </ActSlot>
      )}
      <ActSlot>
        <div className="road-acts">
          {canHook && button('rope', <Link2 size={16} />, rope.role === 'offer' ? `Weź na linkę: ${nick}` : 'Odepnij linkę', rope.role === 'offer' ? hookUp : unhook, eHook)}
          {canRepair && button('repair', <Wrench size={16} />, 'Zajrzyj pod maskę', () => setOpen('repair'), eRepair)}
          {canShop && shop && <WorldAct id="shop" group={`pump:${shop.id}`} at={() => { const p = ourPlace(); return pumpPlace(shop, p.x, p.z); }} icon={ShoppingBasket} label="Sklep na stacji" run={() => setOpen('shop')} keyLabel="E">{button('shop', <ShoppingBasket size={16} />, 'Sklep na stacji', () => setOpen('shop'), eShop, shopKey && !pad ? '5' : undefined)}</WorldAct>}
          {canNap && button('nap', <Moon size={16} />, 'Zdrzemnij się', nap, eNap)}
          {carId && rope.role === 'waiting' && <p>Ziomek może wziąć cię na linkę: niech stanie tyłem przed twoim autem</p>}
          {rope.role === 'pulled' && !canHook && <p>Na lince: {nick}. Kieruj i hamuj</p>}
          {rope.role === 'pulling' && !canHook && <p>Ciągniesz: {nick}</p>}
        </div>
      </ActSlot>
      {open === 'repair' && car && carId && (
        <RepairPanel help={help} onHelp={() => { called.current = carId; setHelp(HELP_S); }} onClose={() => setOpen(null)} />
      )}
      {open === 'shop' && shop && <ShopPanel station={shop} onClose={() => setOpen(null)} />}
      {needs.drowsy && !needs.asleep && <div className="road-lids" aria-hidden="true" />}
      {needs.promille > 0.2 && <div className="road-drunk" style={{ opacity: Math.min(1, needs.promille / 1.6) }} aria-hidden="true" />}
      {needs.asleep && <div className="vitals-out" role="status"><h2>CHRR…</h2><p>Krótka drzemka</p></div>}
    </>
  );
};
