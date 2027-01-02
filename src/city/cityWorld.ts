import { airportWalls } from '../airport/obstacles';
import { boxContact, deeper, type CarContact } from '../utils/carContact.ts';
import { HALL_ELEVATION } from '../utils/geometry';
import { areaAt, areaDistance, isInKrzywa, isLevel, isOnSite, KEPT_RECTS, WORLD_AREAS } from './bounds';
import { ditchAt } from './ditches';
import { flightAt, levelAt, playerLevel, STEP_UP } from './level';
import { mountainDitch, mountainHeight, mountainSurface, nearestMountainRoad, pushOutOfMountainBarriers } from './mountains';
import { jumpAt, jumpHeight, jumpWalls } from '../stunts/jumps';
import { isOnPolicePlot, policePlotHeight } from '../police/stations';
import { halinaFloorAt } from '../utils/halina';
import { furniture } from './furniture';
import { cellarAt } from './landmarks/cellarParks';
import { isParkedAt } from './parkedCars';
import { lamps } from './lampPosts';
import { COVER, COVER_CELL, COVER_N } from './plants/kinds';
import { signs } from './signs';
import { BUMP, TILE_SIZE } from './tileFormat';
import { BUMP_SIZE, bumpHeight, DECK_BANK, DECK_FOOT, DECK_SIZE, deckHeight, deckOffset, deckPast, liftAt, R_BUILDING, R_BUMP, R_DECK, R_DIRT, R_FORD, R_GRASS, R_KERB, R_MUD, R_STREAM, R_SURFACE, R_WATER, terrainAt, WALL_CELL, WALL_CELLS, type TileResult } from './tileMesh';
import { underpassAt } from './underpass';

/**
 * What physics knows about the city: heights, surfaces, water and walls of the tiles loaded around the player.
 * Filled by `CityTiles`, read by driving, walking and effects. Queries allocate nothing. Heights are metres
 * above the yard of the hall.
 *
 * The world ends where the tiles do (its outermost ring is only scenery); a tile that is still on its way
 * counts as open asphalt.
 *
 * In the mountains the road (mountains.ts) lies on top of the tiles.
 *
 * Two levels over one point: see level.ts.
 */
type Ground = Pick<TileResult, 'raster' | 'cover' | 'heights' | 'walls' | 'wallY' | 'wallStart' | 'wallItems' | 'decks' | 'deckStart' | 'deckItems' | 'bumps' | 'kerbs' | 'kerbStart' | 'kerbItems' | 'ditches' | 'ditchStart' | 'ditchItems'>;

const R_ASPHALT = 2;
/** Asphalt, paving, setts */
const STREET_BELOW = new Set([R_ASPHALT, 3, 7]);
const HALF = TILE_SIZE / 2;
const tiles = new Map<number, Ground>();
/** Tiles one may enter, per region (WorldArea); none for a region whose index is still on its way */
const existing = new Map<string, Set<number>>();

export const tileKey = (ix: number, iz: number): number => (ix + 512) * 1024 + (iz + 512);
export const setCityIndex = (area: string, keys: Set<number> | null): void => { if (keys) existing.set(area, keys); else existing.delete(area); };
/** Is the list of every region within `r` of a point known? */
function areListsKnown(x: number, z: number, r: number): boolean {
  for (const a of WORLD_AREAS) if (areaDistance(a, x, z) <= r && !existing.has(a.id)) return false;
  return true;
}
function isListed(key: number): boolean {
  for (const keys of existing.values()) if (keys.has(key)) return true;
  return false;
}
const listeners = new Set<() => void>();
export const addCityGround = (key: number, g: Ground): void => { tiles.set(key, g); listeners.forEach((fn) => fn()); };
export const removeCityGround = (key: number): void => { tiles.delete(key); listeners.forEach((fn) => fn()); };

/** Called when tiles come and go, for what stands still in the city */
export function subscribeCityGround(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Changes when the ground under a car standing at (x, z) loads or goes: which of the tiles at its corners are there */
export function cityGroundStamp(x: number, z: number): number {
  if (isOnSite(x, z)) return 0;
  let stamp = 0;
  for (const dx of [-3, 3]) for (const dz of [-3, 3]) {
    stamp = stamp * 2 + (tiles.has(tileKey(Math.floor((x + dx) / TILE_SIZE), Math.floor((z + dz) / TILE_SIZE))) ? 1 : 0);
  }
  return stamp;
}

/** A loaded tile one may enter */
export function isCityOpen(x: number, z: number): boolean {
  const key = tileKey(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE));
  return tiles.has(key) && isListed(key);
}

/** Is everything within `r` of a point known: loaded, outside the city or on the hand-made maps? */
export function isCityReady(x: number, z: number, r: number): boolean {
  if (KEPT_RECTS.some(([x0, z0, x1, z1]) => x - r >= x0 && x + r <= x1 && z - r >= z0 && z + r <= z1)) return true;
  if (!areListsKnown(x, z, r)) return false;
  for (let ix = Math.floor((x - r) / TILE_SIZE); ix <= Math.floor((x + r) / TILE_SIZE); ix++) {
    for (let iz = Math.floor((z - r) / TILE_SIZE); iz <= Math.floor((z + r) / TILE_SIZE); iz++) {
      const key = tileKey(ix, iz);
      if (!tiles.has(key) && isListed(key)) return false;
    }
  }
  return true;
}

function rasterAt(x: number, z: number): number {
  const ix = Math.floor(x / TILE_SIZE);
  const iz = Math.floor(z / TILE_SIZE);
  const key = tileKey(ix, iz);
  const t = tiles.get(key);
  if (!t) return isBeyondCity(x, z) ? R_GRASS : R_ASPHALT;
  return t.raster[Math.floor(z - iz * TILE_SIZE) * TILE_SIZE + Math.floor(x - ix * TILE_SIZE)];
}

/** Surface code of the deck found by the last `cityHeightAt`, -1 = it was the terrain */
let onDeck = -1;

/** Was the last `cityHeightAt` in a car park below the ground: the houses above do not reach down there */
let inCellar = false;

/** Decks closer than this are one surface, further apart two levels (m) */
const LEVEL_GAP = 1.9;
/** Differences up to this are evened out between decks that touch (m) */
const BLEND = 1;
/** What `cityHeightAt` found under a point */
const HITS = 32;
const hitY = new Float64Array(HITS);
const hitWeight = new Float64Array(HITS);
const hitRank = new Uint8Array(HITS);
const hitSurface = new Uint8Array(HITS);
const hitTop = new Float64Array(4);

/** Terrain with its ditches, at a point of a tile */
const groundOf = (t: Ground, lx: number, lz: number): number => terrainAt(t.heights, lx, lz) - ditchAt(t.ditches, t.ditchStart, t.ditchItems, lx, lz);

/** What the speed bumps of a tile add to a street of height `h` at a point of it (m); `street`: without the waves of a trail */
function bumpOn(t: Ground, lx: number, lz: number, h: number, street = false): number {
  let up = 0;
  for (let i = 0; i < t.bumps.length; i += BUMP_SIZE) {
    if (Math.abs(t.bumps[i] - lx) > 12 || Math.abs(t.bumps[i + 1] - lz) > 12 || Math.abs(t.bumps[i + 7] - h) > 1.5) continue;
    if (street && t.bumps[i + 6] === BUMP.wave) continue;
    up = Math.max(up, bumpHeight(t.bumps, i, lx, lz));
  }
  return up;
}

/** The same with raised pavements, for a point on the terrain; `r` = its raster value */
function groundLift(t: Ground, lx: number, lz: number, h: number, r: number): number {
  const kerb = r & R_KERB ? liftAt(t.kerbs, t.kerbStart, t.kerbItems, lx, lz) : 0;
  return r & R_BUMP ? Math.max(kerb, bumpOn(t, lx, lz, h)) : kerb;
}

/** Height of the speed bump under a point (m), 0 = there is none */
export function cityBumpAt(x: number, z: number): number {
  if (isOnSite(x, z)) return 0;
  const ix = Math.floor(x / TILE_SIZE);
  const iz = Math.floor(z / TILE_SIZE);
  const t = tiles.get(tileKey(ix, iz));
  if (!t || !(rasterAt(x, z) & R_BUMP)) return 0;
  return bumpOn(t, x - (ix + 0.5) * TILE_SIZE, z - (iz + 0.5) * TILE_SIZE, levelAt(x, z), true);
}

/** How far the pavement under a point is raised off the terrain (m); 0 on bridges */
export function cityKerbAt(x: number, z: number): number {
  const r = rasterAt(x, z);
  if (!(r & R_KERB) || r & R_DECK) return 0;
  const ix = Math.floor(x / TILE_SIZE);
  const iz = Math.floor(z / TILE_SIZE);
  const t = tiles.get(tileKey(ix, iz));
  return t ? liftAt(t.kerbs, t.kerbStart, t.kerbItems, x - (ix + 0.5) * TILE_SIZE, z - (iz + 0.5) * TILE_SIZE) : 0;
}

/** Ground height under a point off the hall's own map, as seen from height `near` (default: the player's, or from above) */
export function cityHeightAt(x: number, z: number, near = levelAt(x, z)): number {
  const h = heightBelow(x, z, near);
  const ramp = jumpHeight(x, z, near);
  if (!(ramp > h)) return h;
  onDeck = R_ASPHALT;
  inCellar = false;
  return ramp;
}

/** The same without the stunt ramps */
function heightBelow(x: number, z: number, near: number): number {
  onDeck = -1;
  inCellar = false;
  if (isInKrzywa(x, z)) return 0;
  const floor = halinaFloorAt(x, z);
  if (floor === floor) return floor;
  const road = mountainHeight(x, z);
  if (road === road) { onDeck = mountainSurface(x, z); return road; }
  const ix = Math.floor(x / TILE_SIZE);
  const iz = Math.floor(z / TILE_SIZE);
  const t = tiles.get(tileKey(ix, iz));
  const flat = isLevel(x, z);
  if (!t) return near === near && !flat ? near : 0;
  const under = underpassAt(x, z, near);
  if (under === under) { onDeck = R_ASPHALT; return under; }
  const cellar = cellarAt(x, z, near);
  if (cellar === cellar) { onDeck = R_ASPHALT; inCellar = true; return cellar; }
  const lx = x - (ix + 0.5) * TILE_SIZE;
  const lz = z - (iz + 0.5) * TILE_SIZE;
  const ground = flat ? 0 : groundOf(t, lx, lz);
  const r = t.raster[Math.floor(lz + HALF) * TILE_SIZE + Math.floor(lx + HALF)];
  if (!(r & R_DECK)) return policePlotHeight(x, z, ground + groundLift(t, lx, lz, ground, r));
  const c = Math.floor((lz + HALF) / WALL_CELL) * WALL_CELLS + Math.floor((lx + HALF) / WALL_CELL);
  // The highest one per rank: past its end, beside it; those on foot below the street they cross or join
  let n = 0;
  hitTop.fill(-Infinity);
  for (let i = t.deckStart[c]; i < t.deckStart[c + 1] && n < HITS; i++) {
    const o = t.deckItems[i] * DECK_SIZE;
    const y = deckHeight(t.decks, o, lx, lz, 0.4);
    if (!(y >= ground) || y > near + STEP_UP) continue;
    const surface = t.decks[o + 7];
    const rank = (surface & DECK_FOOT ? 0 : 2) + (deckPast > 0.02 ? 0 : 1);
    // The round end of a low embankment runs out onto the terrain, where the street goes on
    let off = deckPast;
    // So does its edge where another street lies underneath and comes up to it from the side
    if (!(surface & DECK_BANK) && STREET_BELOW.has(r & R_SURFACE)) off = Math.max(off, (deckOffset - 0.6) / 0.4);
    hitY[n] = y - (y - ground) * off * Math.max(0, Math.min(1, (1.5 - (y - ground)) * 2));
    hitRank[n] = rank;
    hitWeight[n] = 1.001 - deckOffset;
    hitSurface[n] = surface % DECK_FOOT;
    hitTop[rank] = Math.max(hitTop[rank], hitY[n++]);
  }
  if (!n) return ground + groundLift(t, lx, lz, ground, r);
  // A better rank wins unless the other one is a level of its own above it
  let best = 3;
  for (let k = 2; k >= 0; k--) if (hitTop[k] > hitTop[best] + LEVEL_GAP) best = k;
  // Decks that touch (lanes, trams, a joining street) blend into each other: no steps while changing over
  let sum = 0;
  let weight = 0;
  let most = 0;
  for (let i = 0; i < n; i++) {
    if (hitRank[i] !== best) continue;
    const w = hitWeight[i] * Math.max(0, 1 - (hitTop[best] - hitY[i]) / BLEND);
    sum += hitY[i] * w;
    weight += w;
    if (w > most) { most = w; onDeck = hitSurface[i]; }
  }
  const h = sum / weight;
  return h + groundLift(t, lx, lz, h, r & ~R_KERB);
}

/** On the viaduct or the ramps of the way into Tor Poznań: nothing of the circuit below counts there */
export const isAboveCircuit = (x: number, z: number): boolean => isLevel(x, z) && cityHeightAt(x, z) > 1;

/**
 * Follows the player (their car, or themselves on foot) from bridge to street; once per frame. `worldY`: height of
 * the car a passenger sits in, which knows its own level.
 */
export function trackCityLevel(x: number, z: number, worldY?: number): void {
  const y = cityHeightAt(x, z, worldY === undefined ? undefined : worldY + HALL_ELEVATION);
  const air = flightAt(x, z);
  // In a jump the level is that of the car, not of the street far below it
  playerLevel.y = air > y ? air : y;
  playerLevel.x = x;
  playerLevel.z = z;
}

/** Value of the `Surface` enum under a point off the hall's own map */
export function citySurfaceAt(x: number, z: number): number {
  const road = mountainSurface(x, z);
  if (road >= 0) return road;
  if (jumpAt(x, z, levelAt(x, z))) return R_ASPHALT;
  const r = rasterAt(x, z);
  if (r & R_DECK || cellarAt(x, z, levelAt(x, z)) < 0) { cityHeightAt(x, z); if (onDeck >= 0) return onDeck; }
  const s = r & R_SURFACE;
  return s === R_WATER || s === R_STREAM ? R_FORD : s;
}

const STREAM_DEPTH = 0.14;
const DEEP = 0.6;
/** How deep the wheels stand in the water under a point that `citySurfaceAt` calls water (m) */
export function cityWaterDepth(x: number, z: number): number {
  const s = rasterAt(x, z) & R_SURFACE;
  if (s === R_WATER) return DEEP;
  if (s !== R_FORD) return STREAM_DEPTH;
  // Deeper away from the bank
  let depth = 0.1;
  for (let i = 0; i < 4; i++) {
    const n = rasterAt(x + (i < 2 ? i * 6 - 3 : 0), z + (i < 2 ? 0 : i * 6 - 15)) & R_SURFACE;
    if (n === R_WATER || n === R_FORD) depth += 0.08;
  }
  return depth;
}

/** Height of the ground where grass grows, NaN elsewhere: on streets, water and bridges, under them and in buildings */
export function cityGrassAt(x: number, z: number): number {
  const road = mountainSurface(x, z);
  if (road >= 0) return road === R_GRASS ? mountainHeight(x, z) : NaN;
  const ix = Math.floor(x / TILE_SIZE);
  const iz = Math.floor(z / TILE_SIZE);
  const t = tiles.get(tileKey(ix, iz));
  if (!t) return NaN;
  const r = rasterAt(x, z);
  const s = r & ~(R_KERB | R_BUMP);
  // No pavement runs over earth: with the flag of one it is a trodden trail
  if (r & R_KERB && s !== R_GRASS) return NaN;
  if ((s !== R_GRASS && s !== R_DIRT && s !== R_MUD) || isOnPolicePlot(x, z) || !Number.isNaN(halinaFloorAt(x, z))) return NaN;
  const lx = x - (ix + 0.5) * TILE_SIZE;
  const lz = z - (iz + 0.5) * TILE_SIZE;
  const h = groundOf(t, lx, lz);
  return h + groundLift(t, lx, lz, h, r);
}

/** What grows on the ground there: COVER of plants/kinds.ts. Ask `cityGrassAt` first whether anything does */
export function cityCoverAt(x: number, z: number): number {
  const [ix, iz] = [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
  const t = tiles.get(tileKey(ix, iz));
  return t ? t.cover[Math.floor((x - ix * TILE_SIZE) / COVER_CELL) * COVER_N + Math.floor((z - iz * TILE_SIZE) / COVER_CELL)] : COVER.lawn;
}

/** This deep (m) one is in the ditch, not just on its lip */
const IN_DITCH = 0.1;

/** Is there a ditch at a point (world coordinates): beside an ordinary road, or beside the mountain road? Cheap enough for every frame */
export function isDitch(x: number, z: number): boolean {
  if (mountainDitch(x, z)) return true;
  const ix = Math.floor(x / TILE_SIZE);
  const iz = Math.floor(z / TILE_SIZE);
  const t = tiles.get(tileKey(ix, iz));
  return t !== undefined && ditchAt(t.ditches, t.ditchStart, t.ditchItems, x - (ix + 0.5) * TILE_SIZE, z - (iz + 0.5) * TILE_SIZE) > IN_DITCH;
}

/** `deep`: only where a car would drown, not the shallows. Streams never count */
export function isCityWater(x: number, z: number, deep = false): boolean {
  const r = rasterAt(x, z);
  const s = r & R_SURFACE;
  if ((s !== R_WATER && (deep || s !== R_FORD)) || !Number.isNaN(mountainHeight(x, z))) return false;
  cityHeightAt(x, z);
  return onDeck < 0;
}

export function isCityBuilding(x: number, z: number): boolean {
  const r = rasterAt(x, z);
  if (!(r & R_BUILDING)) return false;
  cityHeightAt(x, z);
  return onDeck < 0;
}

function isBeyondCity(x: number, z: number): boolean {
  return areaAt(x, z) !== null && areListsKnown(x, z, 0) && !isListed(tileKey(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)));
}

/** Height from which a car at (x, z) feels walls and posts: the ground, or higher while it flies */
function feltFrom(x: number, z: number): number {
  const y = cityHeightAt(x, z);
  const air = flightAt(x, z);
  return air > y ? air : y;
}
/** This high above the ground (m) our car is over the houses, whose walls know how high they are */
const OVER = 1.5;

/** Height from which walls are felt: a little above the ground at the one who bumps into them */
let wallFrom = 0;

/** Calls `hit` with every wall near the box until it returns true; the same wall may come up twice */
function someWall(x0: number, z0: number, x1: number, z1: number, hit: (ax: number, az: number, bx: number, bz: number) => boolean): boolean {
  for (let iz = Math.floor(z0 / TILE_SIZE); iz <= Math.floor(z1 / TILE_SIZE); iz++) {
    for (let ix = Math.floor(x0 / TILE_SIZE); ix <= Math.floor(x1 / TILE_SIZE); ix++) {
      const t = tiles.get(tileKey(ix, iz));
      if (!t) continue;
      const ox = ix * TILE_SIZE;
      const oz = iz * TILE_SIZE;
      const cx1 = Math.min(WALL_CELLS - 1, Math.floor((x1 - ox) / WALL_CELL));
      const cz1 = Math.min(WALL_CELLS - 1, Math.floor((z1 - oz) / WALL_CELL));
      for (let cz = Math.max(0, Math.floor((z0 - oz) / WALL_CELL)); cz <= cz1; cz++) {
        for (let cx = Math.max(0, Math.floor((x0 - ox) / WALL_CELL)); cx <= cx1; cx++) {
          const c = cz * WALL_CELLS + cx;
          for (let i = t.wallStart[c]; i < t.wallStart[c + 1]; i++) {
            const w = t.wallItems[i] * 4;
            const mx = ox + HALF;
            const mz = oz + HALF;
            if (inCellar && t.wallY[w / 2] < -900) continue;
            if (t.wallY[w / 2 + 1] < wallFrom || t.wallY[w / 2] > wallFrom + 1) continue; // passes under or over
            if (hit(t.walls[w] + mx, t.walls[w + 1] + mz, t.walls[w + 2] + mx, t.walls[w + 3] + mz)) return true;
          }
        }
      }
    }
  }
  return false;
}

// Scratch state (single-threaded, no per-call allocation)
let [bx, bz, bCos, bSin, bw, bl] = [0, 0, 1, 0, 0, 0];

/** Does the wall cross the box? Clips the wall, in the box's own axes, against its sides */
function wallCrossesBox(ax: number, az: number, cx: number, cz: number): boolean {
  const px = (ax - bx) * bCos - (az - bz) * bSin;
  const pz = (ax - bx) * bSin + (az - bz) * bCos;
  const dx = (cx - bx) * bCos - (cz - bz) * bSin - px;
  const dz = (cx - bx) * bSin + (cz - bz) * bCos - pz;
  let t0 = 0;
  let t1 = 1;
  if (Math.abs(dx) < 1e-9) { if (Math.abs(px) > bw) return false; }
  else {
    const a = (-bw - px) / dx;
    const b = (bw - px) / dx;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (Math.abs(dz) < 1e-9) { if (Math.abs(pz) > bl) return false; }
  else {
    const a = (-bl - pz) / dz;
    const b = (bl - pz) / dz;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 <= t1;
}

/** A car (rectangle) against the city's buildings and trees */
export function hitsCityWall(x: number, z: number, rotY: number, width: number, length: number): boolean {
  if (isClosedCity(x, z)) return true;
  wallFrom = feltFrom(x, z) + 0.3;
  bx = x;
  bz = z;
  bCos = Math.cos(rotY);
  bSin = Math.sin(rotY);
  bw = width / 2;
  bl = length / 2;
  const rx = bw * Math.abs(bCos) + bl * Math.abs(bSin);
  const rz = bw * Math.abs(bSin) + bl * Math.abs(bCos);
  return someWall(x - rx, z - rz, x + rx, z + rz, wallCrossesBox) || airportWalls(x, z, wallFrom, wallCrossesBox) || lamps.hits(x, z, wallFrom - 0.3, rotY, width, length)
    || furniture.hits(x, z, wallFrom - 0.3, rotY, width, length) || signs.hits(x, z, wallFrom - 0.3, rotY, width, length);
}

/** Places in the city the middle of a car cannot be in */
export function isClosedCity(x: number, z: number): boolean {
  return isBeyondCity(x, z) || (isCityBuilding(x, z) && !(flightAt(x, z) > cityHeightAt(x, z) + OVER));
}

let touch: CarContact | null = null;

function touchWall(ax: number, az: number, cx: number, cz: number): boolean {
  const len = Math.hypot(cx - ax, cz - az);
  if (len > 1e-6) {
    touch = deeper(touch, boxContact(bx, bz, bSin, bCos, bw, bl, (ax + cx) / 2, (az + cz) / 2, (cx - ax) / len, (cz - az) / len, 0, len / 2));
  }
  return false;
}

/** Like hitsCityWall, but tells where and how deep: the deepest contact of the car, or null */
export function findCityContact(x: number, z: number, rotY: number, width: number, length: number): CarContact | null {
  wallFrom = feltFrom(x, z) + 0.3;
  bx = x;
  bz = z;
  bCos = Math.cos(rotY);
  bSin = Math.sin(rotY);
  bw = width / 2;
  bl = length / 2;
  const rx = bw * Math.abs(bCos) + bl * Math.abs(bSin);
  const rz = bw * Math.abs(bSin) + bl * Math.abs(bCos);
  touch = null;
  someWall(x - rx, z - rz, x + rx, z + rz, touchWall);
  airportWalls(x, z, wallFrom, touchWall);
  if (!jumpAt(x, z, wallFrom)) jumpWalls(x, z, wallFrom, touchWall);
  touch = deeper(touch, lamps.contact(x, z, wallFrom - 0.3, rotY, width, length));
  touch = deeper(touch, signs.contact(x, z, wallFrom - 0.3, rotY, width, length));
  return deeper(touch, furniture.contact(x, z, wallFrom - 0.3, rotY, width, length));
}

let [wx, wz, wr] = [0, 0, 0];

function pushFromWall(ax: number, az: number, cx: number, cz: number): boolean {
  const dx = cx - ax;
  const dz = cz - az;
  const t = Math.max(0, Math.min(1, ((wx - ax) * dx + (wz - az) * dz) / (dx * dx + dz * dz || 1e-9)));
  const ex = wx - ax - t * dx;
  const ez = wz - az - t * dz;
  const d = Math.hypot(ex, ez);
  if (d < wr && d > 1e-6) {
    wx += (ex / d) * (wr - d);
    wz += (ez / d) * (wr - d);
  }
  return false;
}

/** Deep inside a building: the cell and all its neighbours */
function isInsideBuilding(x: number, z: number): boolean {
  if (!isCityBuilding(x, z)) return false;
  return isCityBuilding(x + 1, z) && isCityBuilding(x - 1, z) && isCityBuilding(x, z + 1) && isCityBuilding(x, z - 1);
}

/** Keeps somebody on foot (a circle) out of the city's walls and water */
export function clampCityWalker(x: number, z: number, radius: number, out: [number, number]): [number, number] {
  wx = x;
  wz = z;
  wr = radius;
  // Back to where we stood; somebody else further off is not to be moved to us
  if (isBeyondCity(x, z) && Math.hypot(x - playerLevel.x, z - playerLevel.z) < 3) { out[0] = playerLevel.x; out[1] = playerLevel.z; return out; }
  wallFrom = cityHeightAt(x, z) + 0.3;
  if (isCityWater(wx, wz) || isInsideBuilding(wx, wz)) stepToDryLand();
  for (let i = 0; i < 3; i++) someWall(wx - wr, wz - wr, wx + wr, wz + wr, pushFromWall);
  airportWalls(wx, wz, wallFrom, pushFromWall);
  out[0] = wx;
  out[1] = wz;
  pushOutOfMountainBarriers(radius, out);
  lamps.clamp(out, wallFrom - 0.3, wr);
  furniture.clamp(out, wallFrom - 0.3, wr);
  signs.clamp(out, wallFrom - 0.3, wr);
  return out;
}

/** Moves (wx, wz) to the nearest point of the nearest free 1 m cell */
function stepToDryLand(): void {
  const cx = Math.floor(wx);
  const cz = Math.floor(wz);
  for (let r = 1; r <= 60; r++) {
    let best = Infinity;
    let [tx, tz] = [wx, wz];
    for (let i = -r; i <= r; i++) {
      for (let k = 0; k < 4; k++) {
        const ix = k === 0 ? cx - r : k === 1 ? cx + r : cx + i;
        const iz = k === 2 ? cz - r : k === 3 ? cz + r : cz + i;
        if (isCityWater(ix + 0.5, iz + 0.5) || isCityBuilding(ix + 0.5, iz + 0.5)) continue;
        const px = Math.max(ix + 0.001, Math.min(ix + 0.999, wx));
        const pz = Math.max(iz + 0.001, Math.min(iz + 0.999, wz));
        const d = Math.hypot(px - wx, pz - wz);
        if (d < best) { best = d; tx = px; tz = pz; }
      }
    }
    if (best < Infinity) { wx = tx; wz = tz; return; }
  }
}

/** Nearest place on a street with room for a car, or null */
export function findCityRoad(x: number, z: number, width: number, length: number): { x: number; z: number; rotY: number } | null {
  const own = nearestMountainRoad(x, z, 40);
  if (own) return own;
  for (let r = 0; r <= 120; r += 2) {
    const n = Math.max(1, Math.round(r * 2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if ((rasterAt(px, pz) & ~R_KERB) !== R_ASPHALT) continue;
      // Along the street: the heading in which it goes on the longest
      let best = 0;
      let rotY = 0;
      for (let k = 0; k < 12; k++) {
        const h = (k / 12) * Math.PI;
        let run = 0;
        for (const s of [1, -1]) for (let d = 1; d <= 24 && (rasterAt(px + Math.sin(h) * d * s, pz + Math.cos(h) * d * s) & ~R_KERB) === R_ASPHALT; d++) run++;
        if (run > best) { best = run; rotY = h; }
      }
      if (best >= 12 && !hitsCityWall(px, pz, rotY, width + 0.6, length + 1) && !isParkedAt(px, pz, length)) return { x: px, z: pz, rotY };
    }
  }
  return nearestMountainRoad(x, z);
}
