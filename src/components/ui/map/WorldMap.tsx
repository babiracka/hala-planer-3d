import { lockPointer } from '../../../utils/mouseFilter';
import { chameleonArea, drawChameleon } from '../../../chameleon/draw';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { LocateFixed, Minus, Plus, X } from 'lucide-react';
import { drawFog } from '../../../discovery/fog';
import { FogPanel } from '../../../discovery/FogPanel';
import { isFogged } from '../../../discovery/progress';
import { getPoznanTravel, subscribePoznanTravel } from '../../../utils/poznanTravel';
import { registerCityMap } from '../../../city/cityMap';
import { getMapPlaces, type MapPlace } from '../../../utils/mapLayers';
import {
  drawArrow,
  drawCar,
  drawLastCarPin,
  drawNorth,
  drawPlace,
  LAST_CAR_LIFT,
  readLastCar,
  readMapCars,
  readMapPlayer,
  readMapPlayers,
  type MapSources,
} from '../../../utils/mapMarkers';
import { drawMapGround, MAP_COLORS, mapE, mapS, trimMapTiles } from '../../../utils/mapRaster';
import { resetMobileDriveInput } from '../../../utils/mobileControls';
import { acquireUiModal } from '../../../utils/uiModal';

import { GpsPanel } from '../../../gps/GpsPanel';
import { getGpsGoal, gpsLabel, readGuidance, setGpsGoal } from '../../../gps/navigation';
import { drawPin, drawRoute } from '../../../gps/draw';
import { RaceMap, drawRace, type MapRace } from '../../../race/RaceMap';
import { drawStage, drawTrailNames, drawTrails, MapStages, stageView, type StageView } from '../../../race/MapStages';
import type { RaceRoom } from '../../../race/RaceStore';
import { drawOrder } from '../../../economy/MapOrder';
import { drawBarnHint } from '../../../barn/mapHint';
import { drawScrapyards, forgetScrapyards, scrapyardNear } from '../../../economy/MapScrapyards';
import { scrapyardGoal } from '../../../economy/scrapyards';
import { drawStations, forgetStations, stationNear } from '../../../fuel/MapStations';
import { stationGoal } from '../../../fuel/stations';
import { drawRadars, forgetRadars, MapRadar, radarNear } from '../../../police/MapRadars';
import { drawIncidents } from '../../../incidents/mapIncidents';
import type { Radar } from '../../../police/radars';
import { drawJumps, forgetJumps, jumpGoal, jumpNear, jumpView, MapJumps } from '../../../stunts/MapJumps';
import { drawZoneLines, drawZones, forgetZones, MapZones, zoneGoal, zoneNear, zoneView } from '../../../speedzone/MapZones';
import { MapEvents } from '../../../events/MapEvents';
import { MapMeets } from '../../../meet/MapMeets';
import { drawSights, forgetSights, sightAt } from '../../../sights/MapSights';
import { sightGoal } from '../../../sights/sights';
import { drawStops, forgetStops, MapStops, stopNear } from '../../../travel/MapStops';
import type { Stop } from '../../../travel/stops';
import { getTravel } from '../../../travel/travel';
import { MapIndex, type MapIndexControl } from './MapIndex';
import { drawFocus, focusNear, forgetFocus, lastCarGoal, placeGoal, type MapFocus } from './indexPlaces';
import { isNormalMode } from '../../../mode/gameMode';

const REFRESH_MS = 32;
/** Pixels per metre */
const MIN_ZOOM = 0.005;
const MAX_ZOOM = 12;
const START_ZOOM = 2.2;
/** Empty cars are only worth showing close up */
const CAR_ZOOM = 0.7;
/** Radius of the sign over our last car (px) */
const LAST_CAR_R = 12;
const TILES_KEPT_OPEN = 420;
const TILES_KEPT_CLOSED = 100;

interface WorldMapProps {
  raceRoom: RaceRoom | null;
  editRace: boolean;
  sources: React.MutableRefObject<MapSources>;
  onClose: () => void;
}

/** Full-screen map: north up, drag / wheel / pinch, live positions */
export const WorldMap: React.FC<WorldMapProps> = ({ raceRoom, editRace, sources, onClose }) => {
  const gpsDistance = useRef<HTMLSpanElement>(null);
  const center = (p: { x: number; z: number }) => Object.assign(view.current, { e: mapE(p.z), s: mapS(p.x) });
  const fit = (all: Array<{ x: number; z: number }>) => {
    const [x, z] = [all.map((p) => p.x), all.map((p) => p.z)];
    const [x0, x1, z0, z1] = [Math.min(...x), Math.max(...x), Math.min(...z), Math.max(...z)];
    center({ x: (x0 + x1) / 2, z: (z0 + z1) / 2 });
    const { clientWidth: w, clientHeight: h } = canvasRef.current!;
    view.current.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, 0.75 * Math.min(w / (z1 - z0 + 1), h / (x1 - x0 + 1))));
  };
  const race = useRef<MapRace | null>(null);
  const index = useRef<MapIndexControl | null>(null);
  /** Opened from the list of stops, to pick where to travel */
  const [travelling] = useState(() => getTravel().picking);
  const [stop, setStop] = useState<Stop | null>(null);
  const [radar, setRadar] = useState<Radar | null>(null);
  /** Number of an average speed check, or the list of them all */
  const [zone, setZone] = useState<number | 'all' | null>(null);
  const [jump, setJump] = useState<number | 'all' | null>(null);
  const [stage, setStage] = useState<StageView | null>(null);
  const drawnStage = useRef(stage);
  drawnStage.current = stage;
  const [meets, setMeets] = useState(false);
  const [events, setEvents] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Centre in picture metres (East, South) and zoom */
  const view = useRef({ e: 0, s: 0, zoom: START_ZOOM });
  const [places] = useState(getMapPlaces);
  const [hasPlayer] = useState(() => readMapPlayer(sources.current) !== null);
  const { driving, region } = useSyncExternalStore(subscribePoznanTravel, getPoznanTravel);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const centerOnPlayer = () => {
    const me = readMapPlayer(sources.current) ?? places[0];
    if (me) Object.assign(view.current, { e: mapE(me.z), s: mapS(me.x) });
  };

  const closeCards = () => {
    setStop(null); setRadar(null); setZone(null); setJump(null); setStage(null); setMeets(false); setEvents(false);
  };

  /** Zooms keeping the point under (x, y) in place (CSS px from the canvas centre) */
  const zoomBy = (factor: number, x = 0, y = 0) => {
    const v = view.current;
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom * factor));
    v.e += x / v.zoom - x / next;
    v.s += y / v.zoom - y / next;
    v.zoom = next;
  };

  // The map owns the input: free cursor, no key or pedal left pressed, keys stay away from the game below
  useEffect(() => {
    registerCityMap();
    const release = acquireUiModal();
    const lockedOn = document.pointerLockElement;
    if (lockedOn) document.exitPointerLock?.();
    resetMobileDriveInput();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' && (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) {
        e.stopImmediatePropagation();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.code === 'KeyV') return; // browser shortcuts, push-to-talk
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'KeyM' || e.code === 'Escape') {
        e.preventDefault();
        closeRef.current();
        // Back to looking around without another click (Esc means "give me the cursor")
        if (e.code === 'KeyM' && lockedOn?.isConnected) {
          void lockPointer(lockedOn);
        }
      } else if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomBy(1.5);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomBy(1 / 1.5);
      else if (index.current && !race.current) {
        const { toggle, step, stepCategory, navigate } = index.current;
        const act = {
          KeyL: toggle, KeyG: navigate, ArrowLeft: () => step(-1), ArrowRight: () => step(1),
          ArrowUp: () => stepCategory(-1), ArrowDown: () => stepCategory(1),
        }[e.code];
        if (act) { e.preventDefault(); act(); }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      release();
      trimMapTiles(TILES_KEPT_CLOSED);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    centerOnPlayer();
    const area = chameleonArea();
    if (area) {
      center(area);
      view.current.zoom = Math.min(canvas.clientWidth, canvas.clientHeight) / area.size;
    }

    const local = (e: { clientX: number; clientY: number }): [number, number] => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2];
    };
    const fingers = new Map<number, [number, number]>();
    /** Middle point and spread of the fingers on the map */
    const grip = () => {
      const all = [...fingers.values()].slice(0, 2);
      const [a, b] = [all[0], all[1] ?? all[0]];
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) };
    };
    // A drag, pinch, cancellation or release outside the canvas never places a pin or gate.
    let tap: [number, number] | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      fingers.set(e.pointerId, local(e));
      tap = fingers.size === 1 ? local(e) : null;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      const a = grip();
      fingers.set(e.pointerId, local(e));
      const b = grip();
      if (tap && Math.hypot(b.x - tap[0], b.y - tap[1]) > 6) tap = null;
      const v = view.current;
      v.e -= (b.x - a.x) / v.zoom;
      v.s -= (b.y - a.y) / v.zoom;
      if (fingers.size > 1 && a.d > 10 && b.d > 10) zoomBy(b.d / a.d, b.x, b.y);
    };
    const onUp = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      if (tap && e.type === 'pointerup') {
        const [x, y] = local(e);
        const { e: east, s, zoom } = view.current;
        if (Math.hypot(x - tap[0], y - tap[1]) <= 6 && Math.abs(x) < canvas.clientWidth / 2 && Math.abs(y) < canvas.clientHeight / 2) {
          const point = { x: s + y / zoom, z: -east - x / zoom };
          const car = travelling || race.current || index.current?.focus ? null : readLastCar(sources.current);
          const onCar = car && Math.hypot((mapE(car.z) - east) * zoom - x, (mapS(car.x) - s) * zoom - LAST_CAR_R * LAST_CAR_LIFT - y) <= LAST_CAR_R + 2;
          // One meaning per tap: a gate of the race being laid out, a stop, or else a GPS pin
          if (race.current?.add) {
            race.current.add(point);
          } else if (!race.current && index.current?.focus) {
            const item = focusNear(x + canvas.clientWidth / 2, y + canvas.clientHeight / 2);
            if (item) index.current.select(item);
            else setGpsGoal({ ...point, name: 'Pinezka' });
          } else if (onCar) {
            closeCards();
            setGpsGoal(lastCarGoal(car));
          } else {
            const off = (p: MapPlace) => Math.hypot(point.x - p.x, point.z - p.z) * zoom;
            const place = travelling ? undefined : places.find((p) => off(p) <= 12);
            const near = stopNear(x + canvas.clientWidth / 2, y + canvas.clientHeight / 2, place ? off(place) : undefined);
            setStop(near);
            setStage(null);
            const camera = near || place ? null : radarNear(x + canvas.clientWidth / 2, y + canvas.clientHeight / 2);
            setRadar(camera);
            const sight = near || place || camera ? null : sightAt(x + canvas.clientWidth / 2, y + canvas.clientHeight / 2);
            const check = near || place || camera || sight ? null : zoneNear(x + canvas.clientWidth / 2, y + canvas.clientHeight / 2);
            setZone(check); setMeets(false);
            setJump(near || place || camera || sight || check !== null ? null : jumpNear(x + canvas.clientWidth / 2, y + canvas.clientHeight / 2));
            const pump = near || place || camera || check !== null ? null : stationNear(x + canvas.clientWidth / 2, y + canvas.clientHeight / 2);
            const yard = near || place || camera || check !== null || pump ? null : scrapyardNear(x + canvas.clientWidth / 2, y + canvas.clientHeight / 2);
            if (!near && !camera && check === null && !travelling && !race.current) {
              if (place) setGpsGoal(placeGoal(place));
              else if (sight) setGpsGoal(sightGoal(sight));
              else if (pump) setGpsGoal(stationGoal(pump));
              else if (yard) setGpsGoal(scrapyardGoal(yard));
              else setGpsGoal({ ...point, name: 'Pinezka' });
            }
          }
        }
      }
      tap = null;
    };
    const onWheel = (e: WheelEvent) => {
      tap = null;
      e.preventDefault();
      const lines = e.deltaMode === 1 ? 24 : 1;
      zoomBy(Math.exp(-Math.max(-240, Math.min(240, e.deltaY * lines)) * (e.ctrlKey ? 0.01 : 0.0022)), ...local(e));
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < REFRESH_MS) return;
      last = now;
      drawWorldMap(canvas, view.current, sources.current, race.current, gpsDistance.current, drawnStage.current, index.current?.focus ?? null);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, []);

  return (
    <div className="world-map" role="dialog" aria-modal="true" aria-label="Mapa">
      <canvas ref={canvasRef} />

      {raceRoom && !travelling && <RaceMap room={raceRoom} overlay={race} onClose={onClose}
        center={center} fit={fit} editRace={editRace} />}

      <nav className="world-map-places" aria-label="Miejsca" onClick={() => index.current?.clear()}
        onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY; }}>
        {!travelling && !editRace && (
          <button type="button" onClick={() => { setRadar(null); setStop(null); setJump(null); setZone(null); setStage(null); setMeets(false); setEvents((on) => !on); }}>Wydarzenia</button>
        )}
        {!travelling && !editRace && (
          <button type="button" onClick={() => { setRadar(null); setStop(null); setJump(null); setZone(null); setStage(null); setEvents(false); setMeets((on) => !on); }}>Czwartkowy spot</button>
        )}
        {places.map((p) => (
          <button key={p.id} type="button" className="world-map-place" onClick={() => {
            center(p);
            if (!race.current && !travelling) setGpsGoal(placeGoal(p));
          }}>
            {p.name}
          </button>
        ))}
        {!travelling && !editRace && (
          <button type="button" onClick={() => { setRadar(null); setStop(null); setJump(null); setStage(null); setMeets(false); setEvents(false); setZone((z) => (z === null ? 'all' : null)); }}>Strefy prędkości</button>
        )}
        {!travelling && !editRace && (
          <button type="button" onClick={() => { setRadar(null); setStop(null); setZone(null); setStage(null); setMeets(false); setEvents(false); setJump((j) => (j === null ? 'all' : null)); }}>Skoki kaskaderskie</button>
        )}
        {!travelling && !editRace && (
          <button type="button" onClick={() => { setRadar(null); setStop(null); setJump(null); setZone(null); setMeets(false); setEvents(false); setStage((s) => (s === 'all' ? null : 'all')); }}>Odcinki rajdowe</button>
        )}
        {!travelling && !editRace && (
          <button type="button" onClick={() => { setRadar(null); setStop(null); setJump(null); setZone(null); setMeets(false); setEvents(false); setStage((s) => (s === 'trails' ? null : 'trails')); }}>Trasy terenowe</button>
        )}
        {hasPlayer && !isNormalMode() && places.filter((p) => p.travel && p.id !== region?.id).map((p) => (
          <button key={`${p.id}-travel`} type="button" className="world-map-travel" disabled={!driving}
            title={driving ? 'Przenosi ciebie i auto na miejsce' : 'Najpierw wsiądź za kierownicę'}
            onClick={() => { p.travel!(); onClose(); }}>
            {driving ? 'Jedź:' : 'Wsiądź do auta, aby jechać:'} {p.name}
          </button>
        ))}
      </nav>

      <button type="button" className="world-map-btn world-map-close" onClick={onClose} title="Zamknij mapę (M lub Esc)" aria-label="Zamknij mapę">
        <X size={20} />
      </button>
      {!travelling && <MapIndex control={index} sources={sources} from={() => readMapPlayer(sources.current)} onPick={closeCards}
        show={(p, far) => {
          center(p);
          if (far) view.current.zoom = Math.max(0.12, Math.min(0.4, view.current.zoom));
        }} />}
      <FogPanel canvas={canvasRef} view={view} />
      <div className="world-map-cards">
        <MapStops stop={stop} localPeerId={sources.current.localPeerId} picking={travelling} onClose={onClose}
          onNavigate={(to) => { setGpsGoal({ ...to.posts[0], name: to.name }); setStop(null); }} />
        {radar && <MapRadar radar={radar} onClose={() => setRadar(null)}
          onNavigate={() => { setGpsGoal({ x: radar.x, z: radar.z, name: `Fotoradar: ${radar.name}` }); setRadar(null); }} />}
        {zone !== null && !travelling && <MapZones zone={zone} onPick={(id) => {
          setZone(id);
          if (id !== 'all') Object.assign(view.current, zoneView(id));
        }} onClose={() => setZone(null)}
          onNavigate={(to) => { setGpsGoal(zoneGoal(to)); setZone(null); }} />}
        {jump !== null && !travelling && <MapJumps jump={jump} onPick={(id) => {
          setJump(id);
          if (id !== 'all') Object.assign(view.current, jumpView(id));
        }} onClose={() => setJump(null)}
          onNavigate={(to) => { setGpsGoal(jumpGoal(to)); setJump(null); }} />}
        {stage !== null && !travelling && <MapStages stage={stage} driving={driving} onPick={(s) => {
          setStage(s);
          if (typeof s !== 'string') Object.assign(view.current, stageView(s));
        }} onClose={() => setStage(null)}
          onNavigate={(s) => { setGpsGoal({ ...s.route.points[0], name: `Start: ${s.name}`, radius: 20 }); setStage(null); }} />}
        {events && <MapEvents onClose={() => setEvents(false)} onStarted={onClose} />}
        {meets && <MapMeets from={readMapPlayer(sources.current)} onShow={center} onClose={() => setMeets(false)} onStarted={onClose} />}
        {!travelling && <GpsPanel center={center} distance={gpsDistance}
          canTeleport={hasPlayer && !isNormalMode() && !!raceRoom?.isHost} onClose={onClose} />}
      </div>

      <div className="world-map-zoom">
        <button type="button" className="world-map-btn" onClick={() => zoomBy(1.6)} aria-label="Przybliż">
          <Plus size={18} />
        </button>
        <button type="button" className="world-map-btn" onClick={() => zoomBy(1 / 1.6)} aria-label="Oddal">
          <Minus size={18} />
        </button>
        {hasPlayer && (
          <button type="button" className="world-map-btn" onClick={centerOnPlayer} title="Pokaż moją pozycję" aria-label="Pokaż moją pozycję">
            <LocateFixed size={18} />
          </button>
        )}
      </div>

      <div className="world-map-legend">
        <p>© OpenStreetMap contributors · GUGiK (geoportal.gov.pl) · zawiera zmodyfikowane dane Copernicus Sentinel 2025 · drzewa: Meta/WRI Canopy Height (CC BY 4.0) · ESA WorldCover 2021 (CC BY 4.0)</p>
      </div>
    </div>
  );
};

function drawWorldMap(canvas: HTMLCanvasElement, v: { e: number; s: number; zoom: number }, src: MapSources, race: MapRace | null, distance: HTMLSpanElement | null, stage: StageView | null, picked: MapFocus | null): void {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = MAP_COLORS.land;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const k = v.zoom * dpr;
  ctx.setTransform(k, 0, 0, k, canvas.width / 2 - v.e * k, canvas.height / 2 - v.s * k);
  const halfE = w / 2 / v.zoom;
  const halfS = h / 2 / v.zoom;
  drawMapGround(ctx, { x0: v.s - halfS, x1: v.s + halfS, z0: -(v.e + halfE), z1: -(v.e - halfE) }, 1 / k, 12);
  drawFog(ctx, v, dpr);
  trimMapTiles(TILES_KEPT_OPEN);
  const me = readMapPlayer(src);
  const goal = !race && getGpsGoal();
  const gps = goal && me ? readGuidance(me, false) : null;
  if (gps && me) drawRoute(ctx, me, gps, v.zoom);
  if (distance) {
    const text = gps ? gpsLabel(gps) : '';
    if (distance.textContent !== text) distance.textContent = text;
  }

  // Everything above the ground in screen pixels
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const at = (x: number, z: number): [number, number] => [w / 2 + (mapE(z) - v.e) * v.zoom, h / 2 + (mapS(x) - v.s) * v.zoom];
  const visible = (x: number, y: number) => x > -40 && x < w + 40 && y > -40 && y < h + 40;
  // North is up, East to the right
  const angle = (m: { fx: number; fz: number }) => Math.atan2(-m.fz, -m.fx);

  if (!picked || race || picked.category.id === 'trails') drawTrails(ctx, v.zoom, at);

  if (v.zoom >= CAR_ZOOM) {
    for (const c of readMapCars(src)) {
      const [x, y] = at(c.x, c.z);
      if (visible(x, y)) drawCar(ctx, x, y, Math.max(9, 4.4 * v.zoom), angle(c), c.color);
    }
  }

  const taken: Array<[number, number, number, number]> = [];
  const free = (x0: number, y0: number, x1: number, y1: number) => {
    if (taken.some((t) => x0 < t[2] && x1 > t[0] && y0 < t[3] && y1 > t[1])) return false;
    taken.push([x0, y0, x1, y1]);
    return true;
  };
  const label = (text: string, x: number, y: number, size: number) => {
    ctx.font = `600 ${size}px Barlow, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(20, 22, 27, 0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y);
  };
  const focus = race ? null : picked;
  if (focus) {
    if (focus.category.id === 'zones') drawZoneLines(ctx, at);
    drawFocus(ctx, focus, v.zoom, at, visible, free, label);
  } else forgetFocus();
  const sights = !focus && !race && !getTravel().picking;
  if (sights) drawSights(true, ctx, v.zoom, at, visible, free, label);
  else forgetSights();
  if (!focus) for (const p of getMapPlaces()) {
    const [x, y] = at(p.x, p.z);
    // Zoomed out, neighbours give way to the first one (the hall)
    if (!visible(x, y) || !free(x - 34, y - 13, x + 34, y + 30)) continue;
    drawPlace(ctx, x, y, 12, p.icon);
    if (!isFogged(p.x, p.z)) label(p.name, x, y + 15, 13);
  }

  if (!focus && !race) drawTrailNames(at, visible, free, label);
  if (sights) drawSights(false, ctx, v.zoom, at, visible, free, label);
  if (focus) forgetStops();
  else drawStops(ctx, v.zoom, at, visible, free, label);
  if (!getTravel().picking && !race && !focus) {
    drawZones(ctx, at, visible, free, label);
    drawJumps(ctx, at, visible, free, label);
    drawIncidents(ctx, v.zoom, at, visible, free, label);
    drawRadars(ctx, v.zoom, at, visible, free, label);
    drawScrapyards(ctx, v.zoom, at, visible, free, label);
    drawStations(ctx, v.zoom, at, visible, free, label);
  } else {
    forgetRadars();
    forgetZones();
    forgetJumps();
    forgetStations();
    forgetScrapyards();
  }
  if (race) drawRace(ctx, race, v.zoom, at);
  else {
    drawBarnHint(ctx, v.zoom, at, label);
    drawOrder(ctx, v.zoom, at, label);
    if (stage && typeof stage !== 'string') drawStage(ctx, stage, at);
  }
  drawChameleon(ctx, v.zoom, at, label);

  const lastCar = focus || race || getTravel().picking ? null : readLastCar(src);
  if (lastCar) {
    const [x, y] = at(lastCar.x, lastCar.z);
    if (visible(x, y)) {
      drawLastCarPin(ctx, x, y, LAST_CAR_R);
      label(lastCar.name, x, y - LAST_CAR_R * (LAST_CAR_LIFT + 1) - 17, 13);
    }
  }

  for (const p of readMapPlayers(src)) {
    const [x, y] = at(p.x, p.z);
    if (!visible(x, y)) continue;
    drawArrow(ctx, x, y, 10, angle(p), p.color);
    label(p.name, x, y + 13, 12);
  }
  if (goal) drawPin(ctx, ...at(goal.x, goal.z), 10);
  if (me) {
    const [x, y] = at(me.x, me.z);
    drawArrow(ctx, x, y, 12, angle(me));
    if (gps && !gps.arrived) {
      const bearing = angle({ fx: gps.ahead.x - me.x, fz: gps.ahead.z - me.z });
      drawArrow(ctx, x + Math.sin(bearing) * 25, y - Math.cos(bearing) * 25, 10, bearing, '#b51b8b');
    }
  }

  // Scale bar and north, bottom right
  const span = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5].find((m) => m * v.zoom <= 130) ?? 5;
  const bar = span * v.zoom;
  const bx = w - 20;
  // On a phone the legend takes the whole bottom edge
  const by = h - (w < 720 ? 104 : 18);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx - bar, by - 5);
  ctx.lineTo(bx - bar, by);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx, by - 5);
  ctx.stroke();
  label(span >= 1000 ? `${span / 1000} km` : `${span} m`, bx - bar / 2, by - 19, 12);
  drawNorth(ctx, bx - 8, by - 38, 10);
}
