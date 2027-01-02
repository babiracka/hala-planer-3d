import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NotebookPen, Wrench } from 'lucide-react';
import { isInRound, useChameleonView } from '../chameleon/round';
import { isEngineStage, withEngineDelivered } from '../assembly/state';
import { isOnSite } from '../city/bounds';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';
import { showCityNotice } from '../city/cityNotice';
import { earnOnce } from '../economy/once';
import { BARN_FOUND, BARN_REBUILT } from '../economy/rewards';
import { CATALOG, HALL, type SceneObject } from '../types';
import { usePadHints } from '../utils/gamepad';
import { INTERACT, useInteract } from '../utils/interact';
import { getPaintBayCarId } from '../utils/paintContainer';
import { getGroundY } from '../utils/geometry';
import { isPositionInsideHalina } from '../utils/halina';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { POZNAN_RETURN_SPOTS } from '../utils/poznanTravel';
import { isTrailerStill, rig, trailerPoint, trailerType, wrapAngle, type Pose2D, type TrailerPatch } from '../utils/trailer';
import { isUiModalOpen } from '../utils/uiModal';
import { setBarnNear, setNotebook as linkNotebook } from './barnKey';
import { CluePanel } from './CluePanel';
import { announce, onOwnFound, tellFound, tellWinch } from './net';
import { getOut, ownOut, takeOffHood, updateOut } from './out';
import { PLACES, wreckSpot } from './places';
import { getBarns, noteFound, noteHome, noteStep, ownId, ownPlace, search, useBarns, useClueCount } from './progress';
import { RebuildPanel } from './RebuildPanel';
import { getWinch, startWinch } from './winch';
import { DONE, isWreck, sameBarn, STEPS } from './wreck';
import { ActSlot } from '../components/ui/ActSlot';
import './barn.css';
import { WorldAct } from '../interact/WorldAct';
import { carSide } from '../interact/places';

const CHECK_MS = 200;
const SLOW_MS = 1000;
/** Found from this near (m): one has to look into the barn */
const FIND = 7;
/** Reach on foot, and from the car with the trailer */
const REACH = 5;
const REACH_CAR = 24;
/** Length of the winch cable, to the middle of the trailer */
const CABLE = 20;
/** Behind the ramps, where one rolled off comes to stand */
const BEHIND = -7.6;

const isHome = (x: number, z: number): boolean => isOnSite(x, z) || isPositionInsideHalina(x, z);
const nameOf = (o: SceneObject): string => CATALOG[o.kind].shortName;

type Deed =
  | { do: 'winch' | 'home' | 'drop' | 'rebuild'; car: SceneObject; text: string }
  | { do: 'none'; car: SceneObject; text: string };

interface Props {
  active: boolean;
  /** Rooms: not while the layout is still on its way */
  ready: () => boolean;
  driving: SceneObject | null;
  /** On foot, and not sitting anywhere */
  onFoot: boolean;
  touch: boolean;
  objects: SceneObject[];
  getLiveCarPose: MapSources['getLiveCarPose'];
  editObjects: (edit: (prev: SceneObject[]) => SceneObject[]) => unknown;
  onTrailer: (patch: TrailerPatch, cars?: ReadonlyArray<{ id: string } & Pose2D>) => unknown;
  showToast: (text: string) => void;
}

/** An empty bay of the hall, or else a parking place in front of it */
function homeSpot(objects: readonly SceneObject[], self: string): Pose2D {
  const others = objects.filter((o) => o.id !== self && o.kind !== 'rubber_mat' && CATALOG[o.kind].category !== 'equipment');
  for (const b of HALL.BAYS) {
    const [x, z] = [(b.xMin + b.xMax) / 2, (b.zMin + b.zMax) / 2];
    if (others.every((o) => Math.hypot(o.x - x, o.z - z) > 3.6)) return { x, z, rotY: z < HALL.WIDTH / 2 ? 0 : Math.PI };
  }
  // The layout does not know yet where the car being driven and its trailer are
  const clear = (s: Pose2D): boolean => Math.hypot(localPlayerPose.x - s.x, localPlayerPose.z - s.z) > 6
    && !(rig.exists && Math.hypot(rig.x - s.x, rig.z - s.z) < 7) && others.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 5);
  return POZNAN_RETURN_SPOTS.find(clear) ?? POZNAN_RETURN_SPOTS[0];
}

/** Cars in barns: the clues, the find, the way home and the rebuild */
export const BarnHud: React.FC<Props> = (props) => {
  const { touch, editObjects, onTrailer, showToast } = props;
  useChameleonView();
  // In a round of "Kameleon" one looks for something else
  const active = props.active && !isInRound();
  const pad = usePadHints();
  const barns = useBarns();
  const clues = useClueCount();
  const live = useRef(props);
  live.current = props;
  const [deed, setDeed] = useState<Deed | null>(null);
  const [notebook, setNotebook] = useState(false);
  const [rebuilt, setRebuilt] = useState<string | null>(null);
  const toldAt = useRef(-Infinity);

  /** Into the hall's layout, wherever it stands: the barn, or in front of the hall */
  const bring = useCallback((place: number, at: Pose2D): void => {
    const { kind, color, village } = PLACES[place];
    const { day, step } = noteFound(place);
    const id = ownId(place);
    editObjects((prev) => (prev.some((o) => o.id === id) ? prev : [...prev, {
      id, kind, label: `${CATALOG[kind].shortName} (${village})`, x: at.x, z: at.z, y: isOnSite(at.x, at.z) ? undefined : getGroundY(at.x, at.z),
      rotationY: at.rotY, color, fuel: 10, barn: { place, step, day },
    }]));
  }, [editObjects]);
  const claim = useCallback((place: number): void => {
    const { objects, ready } = live.current;
    if (!ready() || !ownOut(objects).some((o) => o.place === place)) return;
    const again = getBarns().found[place] !== undefined;
    bring(place, wreckSpot(PLACES[place]));
    showCityNotice(again ? 'Wrak znowu tu stoi. Tym razem dowieź go do hali' : `Znaleziony! ${CATALOG[PLACES[place].kind].name}. Podstaw lawetę pod bramę`);
    if (!again) earnOnce(`stodola:${place}`, BARN_FOUND, 'Znalezisko w stodole');
  }, [bring]);
  useEffect(() => { onOwnFound(claim); return () => onOwnFound(() => {}); }, [claim]);

  // What follows from the layout, and what the others are told
  useEffect(() => {
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const seconds = Math.min(2, (now - last) / 1000);
      last = now;
      const { objects, ready, active: on } = live.current;
      if (!ready()) return;
      const { found, tag } = getBarns();
      const behind = new Map<string, number>();
      for (const o of objects) {
        if (!o.barn) continue;
        takeOffHood(o.id, o.kind, o.barn.step);
        const place = ownPlace(o);
        if (place < 0) continue;
        noteFound(place);
        if (o.id !== rig.load && isHome(o.x, o.z)) noteHome(place);
        // Worked on in another hall: the car is as far as it has ever been
        const step = found[place]?.step ?? 0;
        if (step > o.barn.step) behind.set(o.id, step);
        else noteStep(place, o.barn.step);
      }
      if (behind.size) editObjects((prev) => prev.map((o) => {
        if (!o.barn || !behind.has(o.id)) return o;
        const next = { ...o, barn: { ...o.barn, step: behind.get(o.id)! } };
        // An engine already put together does not lie around any more
        return isEngineStage(next) ? next : { ...next, parts: undefined };
      }));
      announce(tag, ownOut(objects));
      const { x, z, valid } = localPlayerPose;
      if (on && valid && !isHome(x, z) && search(seconds)) showCityNotice('Wskazówka: na mapie widać już, w której okolicy szukać');
    }, SLOW_MS);
    return () => window.clearInterval(timer);
  }, [editObjects]);

  useEffect(() => {
    if (!active) { setDeed(null); return; }
    const timer = window.setInterval(() => {
      const { objects, driving, onFoot, getLiveCarPose, ready } = live.current;
      const at = (driving && getLiveCarPose(driving.id)) ?? localPlayerPose;
      if (!localPlayerPose.valid || !ready()) return setDeed(null);
      updateOut(objects, at.x, at.z);

      const hidden = getOut()[0];
      if (hidden) {
        const spot = wreckSpot(PLACES[hidden.place]);
        if (Math.hypot(at.x - spot.x, at.z - spot.z) < FIND) {
          if (hidden.id === ownId(hidden.place)) claim(hidden.place);
          else if (performance.now() - toldAt.current > 5000) {
            toldAt.current = performance.now();
            tellFound(hidden.tag, hidden.place);
            showCityNotice(`Znaleziony! ${CATALOG[PLACES[hidden.place].kind].name}. To wskazówka kolegi`);
          }
        }
      }
      setDeed((before) => {
        const next = findDeed(objects, at, onFoot, driving);
        return next?.do === before?.do && next?.car === before?.car && next?.text === before?.text ? before : next;
      });
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [active, claim]);

  const press = useRef(() => {});
  press.current = () => {
    if (!deed) return setNotebook(true);
    const { car } = deed;
    if (deed.do === 'rebuild') setRebuilt(car.id);
    else if (deed.do === 'winch') {
      startWinch(car.id, true);
      tellWinch(car.id);
    } else if (deed.do === 'home') {
      const spot = homeSpot(live.current.objects, car.id);
      onTrailer({ load: null }, [{ id: car.id, ...spot }]);
      showToast(`${nameOf(car)} stoi ${spot.x > 0 ? 'w wolnym boksie' : 'przed halą, bo boksy są zajęte'}. Czas na remont`);
    } else if (deed.do === 'drop') {
      const spot = { ...trailerPoint(0, BEHIND), rotY: wrapAngle(rig.yaw + (rig.flip ? Math.PI : 0)) };
      onTrailer({ load: null }, [{ id: car.id, ...spot }]);
    }
  };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Digit7' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isUiModalOpen()) return;
      // The paint shop picks its colours with the digits
      if (live.current.driving && getPaintBayCarId() === live.current.driving.id) return;
      const el = e.target as HTMLElement | null;
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      press.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);
  useEffect(() => {
    linkNotebook(active ? () => setNotebook(true) : null);
    return () => linkNotebook(null);
  }, [active]);
  const usable = active && deed !== null && deed.do !== 'none';
  const eActs = useInteract('barn', INTERACT.barn, usable && !rebuilt && !notebook ? () => press.current() : null);
  useEffect(() => { setBarnNear(usable); return () => setBarnNear(false); }, [usable]);

  const advance = (car: SceneObject): void => {
    if (!car.barn) return;
    const barn = { ...car.barn, step: car.barn.step + 1 };
    editObjects((prev) => prev.map((o) => (o.id === car.id && sameBarn(o.barn, car.barn) ? { ...o, barn, color: barn.step === DONE ? PLACES[barn.place].color : o.color } : o)));
    if (barn.step !== DONE) return;
    showCityNotice(`${nameOf(car)} jeździ! Szerokiej drogi`);
    // Whoever finishes the rebuild is paid, once for each car
    earnOnce(`remont:${car.id}`, BARN_REBUILT, `Remont: ${nameOf(car)}`);
  };
  const patient = rebuilt ? props.objects.find((o) => o.id === rebuilt) : undefined;
  // Finished (here or by a friend) or gone: the panel is off the screen without having been closed
  const healed = rebuilt !== null && !(patient && isWreck(patient));
  useEffect(() => { if (healed) setRebuilt(null); }, [healed]);
  const fresh = clues > barns.seen;
  if (!active) return null;
  return (
    <>
      {deed && !patient && !notebook && <WorldAct id="barn" group={`car:${deed.car.id}`} at={carSide(deed.car)} icon={Wrench} label={deed.text} disabled={deed.do === 'none'} run={() => press.current()} keyLabel="E">{deed.do === 'none' ? <ActSlot><div className="barn-act barn-hint" role="status">{deed.text}</div></ActSlot> : (
        <ActSlot>
          <button type="button" className="barn-act" onClick={(e) => { e.currentTarget.blur(); press.current(); }}>
            <Wrench size={16} /> {deed.text}
            {!touch && <kbd>{pad ? '✚→' : eActs ? 'E' : '7'}</kbd>}
          </button>
        </ActSlot>
      )}</WorldAct>}
      {!notebook && !patient && (fresh || isHaliniarstwoOn()) && (
        <button type="button" className="rail-btn barn-note" onClick={(e) => { e.currentTarget.blur(); setNotebook(true); }}>
          <NotebookPen size={17} />
          <span>{fresh ? 'Nowa wskazówka' : 'Wskazówki'}</span>
          {!touch && <kbd>{pad ? '✚←' : '7'}</kbd>}
        </button>
      )}
      {notebook && <CluePanel objects={props.objects} onClose={() => setNotebook(false)} onBring={(place) => { bring(place, homeSpot(props.objects, '')); setNotebook(false); }} />}
      {patient && isWreck(patient) && <RebuildPanel car={patient} onStep={() => advance(patient)} onEngine={() => {
        editObjects((prev) => prev.map((o) => (o.id === patient.id && isEngineStage(o) && !o.parts ? withEngineDelivered(o, CATALOG[o.kind].width) : o)));
        showCityNotice('Części silnika leżą po obu stronach auta');
      }} onClose={() => setRebuilt(null)} showToast={showToast} />}
    </>
  );
};

function findDeed(objects: readonly SceneObject[], at: { x: number; z: number }, onFoot: boolean, driving: SceneObject | null): Deed | null {
  if (getWinch()) return null;
  const loaded = rig.load ? objects.find((o) => o.id === rig.load) : undefined;
  if (loaded && isWreck(loaded) && isTrailerStill() && Math.hypot(rig.x - at.x, rig.z - at.z) < 9 && (onFoot || driving?.id === rig.hitch)) {
    if (isHome(rig.x, rig.z)) return { do: 'home', car: loaded, text: `Zdejmij ${nameOf(loaded)} z lawety` };
    return onFoot ? { do: 'drop', car: loaded, text: 'Zsuń wrak z lawety' } : null;
  }
  const reach = onFoot ? REACH : driving && driving.id === rig.hitch ? REACH_CAR : 0;
  let car: SceneObject | null = null;
  let best = reach;
  for (const o of objects) {
    if (!isWreck(o) || o.id === rig.load) continue;
    const d = Math.hypot(o.x - at.x, o.z - at.z);
    if (d < best) { best = d; car = o; }
  }
  if (!car) return null;
  if (isHome(car.x, car.z)) {
    const step = STEPS[car.barn!.step];
    return onFoot ? { do: 'rebuild', car, text: `${nameOf(car)}: ${step.name.toLowerCase()}` } : null;
  }
  const near = rig.exists && Math.hypot(rig.x - car.x, rig.z - car.z) < CABLE;
  const free = near && trailerType().cars && !rig.load && !rig.cargo && !rig.guest;
  if (free) return isTrailerStill() ? { do: 'winch', car, text: `Wciągnij ${nameOf(car)} na lawetę` } : null;
  return { do: 'none', car, text: near ? 'Na tę przyczepę auto teraz nie wjedzie: potrzebna pusta laweta' : 'Podstaw pustą lawetę: wyciągarka sięga 20 m' };
}
