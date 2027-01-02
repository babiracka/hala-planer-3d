import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HandCoins, KeyRound, Tag } from 'lucide-react';
import { clock } from '../economy/OrderPanel';
import { setLotNear } from '../economy/moneyKey';
import { isStolen } from '../economy/theft';
import { earn, funds, isEconomyOn, pay, zl } from '../economy/wallet';
import { tankLitres } from '../fuel/tanks';
import { COLORS } from '../traffic/trafficModels';
import { isJailed } from '../police/jail';
import { requestTeleport } from '../travel/teleport';
import { CATALOG, type SceneObject } from '../types';
import { carConditionPercent } from '../utils/carDamage';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { getGroundY } from '../utils/geometry';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { POZNAN_RETURN_SPOTS } from '../utils/poznanTravel';
import { isUiModalOpen } from '../utils/uiModal';
import { droveFar, notice, startedDrive } from './inspection';
import { isOnLot, isTaken, lotGoal, noteLayout, slotAt, slotPlace } from './lot';
import { currentOffers, offerName, type Offer } from './offers';
import { OfferPanel } from './OfferPanel';
import { isExamCar } from '../licence/exam';
import { boughtCarId, FAULT, isTestCar, testCarId, testedSince } from './past';
import { SellPanel } from './SellPanel';
import { hasBoughtNow, noteBought } from './selling';
import { syncPasts } from './syncPast';
import { ActSlot } from '../components/ui/ActSlot';
import './dealer.css';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';
import { cityHome, homeCarSpot } from '../haliniarstwo/parkCars';
import { getGarageDisplayName, getHaliniarstwo, registerOwnedCar } from '../haliniarstwo/store';
import { isNormalMode } from '../mode/gameMode';
import { keepInGarage } from '../mode/garage';
import { carBlock, deliveryFee } from '../mode/shop';
import { BOGDAN_CAR } from '../mode/start';
import { WorldAct } from '../interact/WorldAct';

const CHECK_MS = 200;
const SYNC_MS = 1000;
const TEST_S = 60;
/** Metres after which the glove box opens, and the exhaust can be heard */
const GLOVE_BOX = 80;
const EXHAUST = 200;
/** For each percent of the car lost on the test drive (zł) */
const PER_PERCENT = 40;
/** Left behind by somebody who closed the game on a test drive (ms) */
const FORGOTTEN = 150_000;

interface Props {
  active: boolean;
  /** Rooms: not while the layout is still on its way */
  ready: () => boolean;
  /** On foot, and E has nothing else to do */
  free: boolean;
  driving: SceneObject | null;
  touch: boolean;
  objects: SceneObject[];
  getLiveCarPose: MapSources['getLiveCarPose'];
  /** Somebody in the room drives it or rides in it */
  isUsed: (carId: string) => boolean;
  editObjects: (edit: (prev: SceneObject[]) => SceneObject[]) => unknown;
  onEnter: (carId: string) => boolean;
  /** Out of the car, then it is gone */
  onGiveUp: (carId: string) => void;
  showToast: (text: string) => void;
}
interface Test { offer: Offer; carId: string; left: number }

/** The used-car lot: looking at a car, trying it out, buying it and selling one's own */
export const DealerHud: React.FC<Props> = (props) => {
  const { active, touch, driving, editObjects, onEnter, onGiveUp, showToast } = props;
  const pad = usePadHints();
  const live = useRef(props);
  live.current = props;
  const [near, setNear] = useState<Offer | null>(null);
  const [canSell, setCanSell] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [selling, setSelling] = useState<SceneObject | null>(null);
  const [test, setTest] = useState<Test | null>(null);
  const road = useRef({ until: 0, metres: 0, x: NaN, z: NaN, entered: false });

  // The faults of every car bought here, whoever bought it, and cars forgotten on a test drive
  useEffect(() => {
    const timer = window.setInterval(() => {
      const { objects, isUsed, ready, driving: own, editObjects: edit } = live.current;
      if (!ready()) return;
      const repaired = syncPasts(objects);
      const lost = objects.filter((o) => isTestCar(o.id) && o.id !== own?.id && Date.now() - testedSince(o.id) > FORGOTTEN && !isUsed(o.id));
      if (!repaired.size && !lost.length) return;
      edit((prev) => prev.flatMap((o) => {
        if (lost.some((l) => l.id === o.id)) return [];
        const faults = repaired.get(o.id);
        return faults === undefined || !o.past ? [o] : [{ ...o, past: { ...o.past, faults } }];
      }));
    }, SYNC_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!active) { setNear(null); setCanSell(false); return; }
    let before = { x: NaN, z: NaN };
    const timer = window.setInterval(() => {
      const { driving: car, free, getLiveCarPose } = live.current;
      const at = (car && getLiveCarPose(car.id)) ?? localPlayerPose;
      const still = Math.hypot(at.x - before.x, at.z - before.z) < 0.2;
      before = { x: at.x, z: at.z };
      const here = isOnLot(at.x, at.z);
      const slot = here && free && !car && localPlayerPose.mode === 'walk' ? slotAt(at.x, at.z) : -1;
      const found = slot < 0 ? null : currentOffers()[slot];
      setNear(found && !isTaken(found.id) ? found : null);
      setCanSell(here && still && !!car && !isTestCar(car.id));
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  const put = useCallback((o: Offer, id: string, label: string, past: SceneObject['past'], /** The slot belongs to another car once the offers have changed */ place = slotPlace(o.slot, !currentOffers().includes(o))): SceneObject => {
    const car: SceneObject = {
      id, kind: o.kind, label, x: place.x, z: place.z, y: getGroundY(place.x, place.z), rotationY: place.rotY, color: COLORS[o.color],
      fuel: Math.round(tankLitres(o.kind) * 0.4), past,
    };
    if (isHaliniarstwoOn() && !isTestCar(id)) {
      const { playerId, homePropertyId } = getHaliniarstwo();
      Object.assign(car, { ownerId: playerId, keyAccess: 'crew', propertyId: homePropertyId } satisfies Partial<SceneObject>);
    }
    editObjects((prev) => { const next = [...prev.filter((p) => p.id !== id), car]; noteLayout(next); return next; });
    return car;
  }, [editObjects]);

  const begin = (o: Offer): void => {
    setOffer(null);
    if (isTaken(o.id)) return showToast('Ktoś właśnie nim jeździ');
    const carId = testCarId(o.id);
    // Only what can be heard. The rest would be on the dashboard, and the police would not wait for the sale
    put(o, carId, `${CATALOG[o.kind].shortName} (jazda próbna)`, { faults: o.faults & FAULT.noCat, history: 0, paid: 0 });
    if (!onEnter(carId)) { onGiveUp(carId); return; }
    startedDrive(o);
    road.current = { until: performance.now() + TEST_S * 1000, metres: 0, x: NaN, z: NaN, entered: false };
    setTest({ offer: o, carId, left: TEST_S });
  };

  const finish = useCallback((t: Test, back: boolean): void => {
    setTest(null);
    const lost = 100 - carConditionPercent(t.carId);
    onGiveUp(t.carId);
    if (lost && isEconomyOn()) {
      const cost = Math.min(funds(), lost * PER_PERCENT);
      pay(cost, 'Szkoda na jeździe próbnej');
      showToast(`Rozbite na jeździe próbnej: płacisz ${zl(cost)}`);
    }
    // Out of the car first: getting out needs to know where it stands
    // In the planner nobody can be moved: it would wait there and happen much later
    if (back) window.setTimeout(() => { if (live.current.active) requestTeleport({ ...lotGoal(), yard: true, onArrive: () => setOffer(t.offer) }, 'Wracasz na plac…'); }, 400);
  }, [onGiveUp, showToast]);

  useEffect(() => {
    if (!test) return;
    const timer = window.setInterval(() => {
      const { driving: car, getLiveCarPose, showToast: say } = live.current;
      const r = road.current;
      if (car?.id !== test.carId) {
        // Got out, or was taken to the police station: then the car is gone as well
        if (r.entered) finish(test, car === null && !isJailed());
        return;
      }
      if (!r.entered) { r.entered = true; return; }
      const at = getLiveCarPose(test.carId);
      if (at) {
        const d = Math.hypot(at.x - r.x, at.z - r.z);
        if (d < 30) r.metres += d;
        [r.x, r.z] = [at.x, at.z];
      }
      if (r.metres > GLOVE_BOX) {
        if (notice(test.offer, FAULT.stolen)) say('Otworzył się schowek: papiery są na inne auto!');
        else if (notice(test.offer, FAULT.papers)) say('Otworzył się schowek: przegląd stracił ważność');
      }
      if (r.metres > EXHAUST) {
        droveFar(test.offer);
        if (notice(test.offer, FAULT.noCat)) say('Coś tu za głośno ryczy: nie ma katalizatora');
      }
      const left = Math.ceil((r.until - performance.now()) / 1000);
      if (left <= 0) finish(test, true);
      else if (left !== test.left) setTest({ ...test, left });
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [test, finish]);

  const buy = (o: Offer, price: number, home: boolean): void => {
    setOffer(null);
    if (isTaken(o.id)) return showToast('Ktoś był szybszy');
    const block = carBlock(o.kind);
    if (block) return showToast(block);
    if (!pay(price + (home ? deliveryFee() : 0), `Kupione: ${CATALOG[o.kind].shortName}`)) return showToast('Za mało pieniędzy');
    const id = boughtCarId(o.id);
    const past = { faults: o.faults, history: o.faults, paid: isEconomyOn() ? price : 0 };
    const cars = live.current.objects.filter((c) => CATALOG[c.kind].category === 'car');
    // Delivered to our place in the city; with no room left there, to the yard of the main hall
    const city = home ? cityHome() : null;
    const atCity = city ? homeCarSpot(city, live.current.objects, o.kind) : null;
    const spot = home ? atCity ?? POZNAN_RETURN_SPOTS.find((s) => cars.every((c) => Math.hypot(c.x - s.x, c.z - s.z) > 5)) ?? POZNAN_RETURN_SPOTS[0] : undefined;
    keepInGarage([put(o, id, offerName(o), past, spot)]);
    if (isHaliniarstwoOn()) registerOwnedCar(id);
    if (home) showToast(!city || !atCity ? 'Kupione. Auto czeka przed halą'
      : city.kind === 'parking' ? 'Kupione. Auto czeka na Twoim parkingu' : `Kupione. Auto czeka przed: ${getGarageDisplayName(city)}`);
    else if (onEnter(id)) showToast('Kupione. Szerokiej drogi');
  };

  const sell = (car: SceneObject, price: number): void => {
    setSelling(null);
    if (live.current.driving?.id !== car.id) return;
    onGiveUp(car.id);
    if (!isEconomyOn()) return showToast('Auto oddane na plac');
    noteBought();
    // In the rent round only the profit counts, or old money would get into the safe this way
    earn(price, `Sprzedane: ${CATALOG[car.kind].shortName}`, car.past ? Math.max(0, price - car.past.paid) : 0);
  };
  const askToSell = (): void => {
    if (!driving) return;
    if (isExamCar(driving.id)) return showToast('„Elki z WORD-u nie biorę.”');
    if (driving.barn) return showToast('„Auto z tabliczką? Pan je sobie zostawi.”');
    if (isNormalMode() && driving.id === BOGDAN_CAR) return showToast('„To auto Bogdana. Znam go, nie kupię.”');
    if (isStolen(driving.id)) return showToast('„Panie, tego nie widziałem.” Kradzione kupuje Petro Zenek');
    if (isEconomyOn() && hasBoughtNow()) return showToast('„Jedno już wziąłem.” Wróć, gdy zmieni się oferta');
    setSelling(driving);
  };

  const press = useRef(() => {});
  press.current = () => {
    if (test) finish(test, true);
    else if (near) setOffer(near);
    else if (canSell) askToSell();
  };
  const usable = active && (test !== null || near !== null || canSell);
  useEffect(() => {
    if (!usable) return;
    setLotNear(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Digit3' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      press.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      setLotNear(false);
    };
  }, [usable]);

  // A test drive is given up with 3 only: that offer is on the screen all the way
  const eActs = useInteract('dealer', INTERACT.dealer, usable && !test && !offer && !selling ? () => press.current() : null);

  const on = isEconomyOn();
  return (
    <>
      {usable && !offer && !selling && (
        <WorldAct id="dealer" at={near && !test ? slotPlace(near.slot) : null} icon={Tag} label="Obejrzyj" title={near ? `${CATALOG[near.kind].shortName}${on ? `, ${zl(near.ask)}` : ''}` : undefined} run={() => press.current()} keyLabel="E"><ActSlot>
          <button type="button" className="dealer-act" onClick={(e) => { e.currentTarget.blur(); press.current(); }}>
            {test ? <><KeyRound size={16} /> Jazda próbna {clock(test.left)}. Oddaj auto</>
              : near ? <><Tag size={16} /> {CATALOG[near.kind].shortName}{on && `, ${zl(near.ask)}`}. Obejrzyj</>
                : <><HandCoins size={16} /> Sprzedaj auto na placu</>}
            {!touch && <kbd>{pad ? '✚→' : eActs ? 'E' : '3'}</kbd>}
          </button>
        </ActSlot></WorldAct>
      )}
      {offer && <OfferPanel offer={offer} onClose={() => setOffer(null)} onTest={() => begin(offer)} onBuy={(price, home) => buy(offer, price, home)} />}
      {selling && <SellPanel car={selling} onClose={() => setSelling(null)} onSell={(price) => sell(selling, price)} />}
    </>
  );
};
