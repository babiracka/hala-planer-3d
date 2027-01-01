import { useSyncExternalStore } from 'react';
import { isEconomyOn, pay, zl } from '../economy/wallet';
import { modeKey } from '../mode/gameMode';
import { pushPhoneMessage } from '../phone/messages';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import type { BannerId } from '../utils/bannerTextures';
import { isKnownKind, sanitizeSceneObject } from '../utils/sanitizeLayout';
import { bannerDisplayName, isBannerId } from './banners';
import { isHaliniarstwoOn } from './enabled';
import { sanitizeFlagDesign, type CustomFlagDesign } from './flagData';
import {
  ALL_PROPERTIES,
  isHallKind,
  propertyById,
  MALL_PARKINGS,
  randomMallParking,
  setActiveHomePropertyId,
  type GarageProperty,
} from './properties';

export type CarKeyAccess = 'owner' | 'crew' | 'all';

export interface BackpackItem {
  id: string;
  kind: ObjectKind;
  label: string;
  color?: string;
  stolen?: boolean;
  fromProperty?: string;
  customFlag?: CustomFlagDesign;
  bannerId?: BannerId;
  /** Looks and settings of a thing taken from the scene, to be applied again when it is placed */
  props?: Partial<SceneObject>;
}

export interface CrewMember {
  /** Nickname in the room, as the relay stamped it */
  n: string;
  /** When this was last true: the newer entry wins when two members compare notes */
  at: number;
  out?: boolean;
}

/** The people sharing a hall; kept in the save of each of them (crewNet.ts keeps them in step) */
export interface Crew {
  id: string;
  /** By haliniarstwo playerId, ourselves included */
  members: Record<string, CrewMember>;
}

export const MAX_CREW_ENTRIES = 24;

export interface CrewAd {
  id: string;
  /** Another player's ad: their id in the room. Such an ad is gone with them */
  peerId?: string;
  propertyId: string;
  author: string;
  slotsTotal: number;
  slotsTaken: number;
  note: string;
  mine?: boolean;
  createdAt: number;
  /** Timestamp when the first renter started the rent cycle on this hall */
  rentStartedAt?: number;
}

export interface HaliniarstwoState {
  playerId: string;
  starterChosen: boolean;
  homeParkingId: string;
  homePropertyId: string;
  /** Names for the screens, 'Ty' first */
  crewMembers: string[];
  crew: Crew | null;
  /** When the flag of a property was designed: the newer design wins within a crew */
  flagAt: Record<string, number>;
  /** Timestamp when the first person rented this hall (next rent is due every +7 days from here) */
  rentStartedAt: number | null;
  /** Timestamp of the next weekly rent charge */
  nextRentDueAt: number | null;
  missedRents: number;
  crewCoveredWeeks: number;
  backpackItems: BackpackItem[];
  ownedCarIds: string[];
  carKeys: Record<string, CarKeyAccess>;
  crewAds: CrewAd[];
  /** Custom user-given names per rented property ID */
  garageNames: Record<string, string>;
  /** Custom garage flag design per rented property ID */
  garageFlags: Record<string, CustomFlagDesign>;
  /** Property IDs for which the renter already received their free 1st garage flag in Plecak */
  flagGrantedFor: Record<string, boolean>;
  /** Wall banner slot IDs already stolen from halls so they disappear off the wall */
  stolenWallBannerSlots: string[];
  /** Non-null while previewing a property from Phone -> Garaże in 3D mode */
  previewPropertyId: string | null;
  /** Non-null right after renting a garage/hall to show the "Jedź do – [nazwa]" prompt */
  justRentedPropertyId: string | null;
}

const KEY = modeKey('planer_hali_haliniarstwo_v1');
/** LAYOUT_KEY of mode/garage.ts, not imported: that module pulls in half of the game */
const SAVED_HALL_KEY = modeKey('planer_hali_3d_layout_v13');
const MAIN_HALL_ID = 'hala-smardzow-main';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LEGACY_FAKE_AD_IDS = new Set(['ad-kowale-1', 'ad-fabryczna-1', 'ad-smardzow-2']);
/** In creative nothing of this exists: no storage, no rent, the main hall is ours. Fixed until a reload */
const ON = isHaliniarstwoOn();

/** Format the next rent due date (7 days from initial rental) */
export function nextRentDueLabel(dueAt: number | null = state.nextRentDueAt): string {
  const ts = dueAt ?? Date.now() + WEEK_MS;
  const d = new Date(ts);
  return `${d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })}, ${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
}

/** The first weekly boundary after `now`, counted from `from` */
const nextDueAfter = (from: number, now: number): number =>
  from + WEEK_MS * (Math.max(0, Math.floor((now - from) / WEEK_MS)) + 1);

function makePlayerId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

let backpackSeq = 0;
const newBackpackId = (): string =>
  `bp_${Date.now().toString(36)}_${(backpackSeq++).toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

/** Per-object options that stay with a thing in the Backpack: not where it stood, whose it was or its id */
const KEPT_PROPS = [
  'customWidth', 'customHeight', 'stretch', 'shelfLevels', 'rack', 'power', 'circuits', 'fitting', 'customFlag', 'bannerId',
] as const;

function keptProps(o: Partial<SceneObject>): Partial<SceneObject> {
  return Object.fromEntries(KEPT_PROPS.flatMap((k) => (o[k] === undefined ? [] : [[k, o[k]]])));
}

function backpackItem(
  base: Omit<BackpackItem, 'props' | 'customFlag' | 'bannerId'>,
  props: Partial<SceneObject>,
): BackpackItem {
  const { customFlag, bannerId } = props;
  return {
    ...base,
    ...(customFlag ? { customFlag } : {}),
    ...(bannerId ? { bannerId } : {}),
    ...(Object.keys(props).length ? { props } : {}),
  };
}

/** A thing from the scene as it goes into the Backpack */
export function packObject(o: SceneObject): BackpackItem {
  return backpackItem({ id: newBackpackId(), kind: o.kind, label: o.label, color: o.color }, keptProps(o));
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 80): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const count = (v: unknown): number => Math.max(0, Math.round(num(v, 0)));
const strings = (v: unknown): string[] => list(v).filter((s): s is string => typeof s === 'string' && s !== '');

function mapOf<T>(v: unknown, read: (value: unknown) => T | undefined): Record<string, T> {
  return Object.fromEntries(
    Object.entries(isRecord(v) ? v : {}).flatMap(([k, value]) => {
      const ok = read(value);
      return ok === undefined ? [] : [[k, ok]];
    }),
  );
}

function readItem(raw: unknown): BackpackItem | null {
  if (!isRecord(raw) || !isKnownKind(raw.kind)) return null;
  const kind = raw.kind;
  const props = isRecord(raw.props) ? raw.props : {};
  const checked = sanitizeSceneObject({
    ...props,
    customFlag: raw.customFlag ?? props.customFlag,
    bannerId: isBannerId(raw.bannerId) ? raw.bannerId : props.bannerId,
    id: 'bp',
    kind,
  });
  const color = text(raw.color);
  const fromProperty = text(raw.fromProperty, 120);
  return backpackItem(
    {
      id: text(raw.id, 120) ?? newBackpackId(),
      kind,
      label: text(raw.label, 120) ?? CATALOG[kind].shortName,
      ...(color && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color) ? { color } : {}),
      ...(raw.stolen === true ? { stolen: true } : {}),
      ...(fromProperty ? { fromProperty } : {}),
    },
    checked ? keptProps(checked) : {},
  );
}

function readBackpack(raw: unknown): BackpackItem[] {
  const seen = new Set<string>();
  return list(raw).flatMap((entry) => {
    const item = readItem(entry);
    if (!item) return [];
    if (seen.has(item.id)) item.id = newBackpackId();
    seen.add(item.id);
    return [item];
  });
}

function readAd(raw: unknown): CrewAd | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const propertyId = text(raw.propertyId);
  if (!id || LEGACY_FAKE_AD_IDS.has(id) || !propertyId || !propertyById(propertyId)) return null;
  const now = Date.now();
  return {
    id,
    propertyId,
    author: text(raw.author, 40) ?? 'Gracz',
    slotsTotal: count(raw.slotsTotal),
    slotsTaken: count(raw.slotsTaken),
    note: text(raw.note, 200) ?? '',
    mine: raw.mine === true,
    createdAt: num(raw.createdAt, now),
    ...(typeof raw.rentStartedAt === 'number' && Number.isFinite(raw.rentStartedAt)
      ? { rentStartedAt: Math.min(now, raw.rentStartedAt) }
      : {}),
  };
}

export function readCrew(raw: unknown): Crew | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  if (!id || !isRecord(raw.members)) return null;
  const members = Object.fromEntries(
    Object.entries(raw.members).slice(0, MAX_CREW_ENTRIES).flatMap(([k, m]) =>
      isRecord(m) && k.length <= 80
        ? [[k, { n: typeof m.n === 'string' ? m.n.slice(0, 20) : '', at: num(m.at, 0), ...(m.out ? { out: true } : {}) }]]
        : []),
  );
  return { id, members };
}

/** The others in a crew */
export const mateIds = (crew: Crew | null, me: string): string[] =>
  crew ? Object.keys(crew.members).filter((k) => k !== me && !crew.members[k].out) : [];
const crewNames = (crew: Crew, me: string): string[] => ['Ty', ...mateIds(crew, me).map((k) => crew.members[k].n || 'Gracz')];

/** What a career starts with when nothing of haliniarstwo is stored yet. `existing`: somebody who already has a hall */
function freshState(existing: boolean): HaliniarstwoState {
  const homeParkingId = (ON ? randomMallParking() : MALL_PARKINGS[0]).id;
  const now = Date.now();
  const renting = ON && existing;
  return {
    playerId: makePlayerId(),
    starterChosen: existing,
    homeParkingId,
    homePropertyId: existing ? MAIN_HALL_ID : homeParkingId,
    crewMembers: ['Ty'],
    crew: null,
    flagAt: {},
    rentStartedAt: renting ? now : null,
    nextRentDueAt: renting ? now + WEEK_MS : null,
    missedRents: 0,
    crewCoveredWeeks: 0,
    backpackItems: [],
    ownedCarIds: [],
    carKeys: {},
    crewAds: [],
    garageNames: {},
    garageFlags: {},
    flagGrantedFor: {},
    stolenWallBannerSlots: [],
    previewPropertyId: null,
    justRentedPropertyId: null,
  };
}

function readState(): HaliniarstwoState {
  if (!ON) return freshState(true);
  let raw: unknown = null;
  let hasHall = false;
  try {
    hasHall = localStorage.getItem(SAVED_HALL_KEY) !== null;
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    /* fresh state */
  }
  if (!isRecord(raw)) return freshState(hasHall);

  const fresh = freshState(false);
  const homeParkingId =
    propertyById(text(raw.homeParkingId))?.kind === 'parking' ? (raw.homeParkingId as string) : fresh.homeParkingId;
  const home = propertyById(text(raw.homePropertyId)) ?? propertyById(homeParkingId)!;
  const now = Date.now();
  const rented = home.weeklyRent > 0;
  const rentStartedAt = rented ? num(raw.rentStartedAt, now) : null;
  const names = strings(raw.crewMembers);
  const playerId = text(raw.playerId) ?? fresh.playerId;
  const crew = rented ? readCrew(raw.crew) : null;
  return {
    ...fresh,
    playerId,
    starterChosen: raw.starterChosen === true,
    homeParkingId,
    homePropertyId: home.id,
    crew,
    // Saves from before `crew` only have names: they stay until the player moves
    crewMembers: crew ? crewNames(crew, playerId) : names.length ? names : fresh.crewMembers,
    flagAt: mapOf(raw.flagAt, (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)),
    rentStartedAt,
    nextRentDueAt: rented ? num(raw.nextRentDueAt, now + WEEK_MS) : null,
    missedRents: count(raw.missedRents),
    crewCoveredWeeks: count(raw.crewCoveredWeeks),
    backpackItems: readBackpack(raw.backpackItems),
    ownedCarIds: strings(raw.ownedCarIds),
    carKeys: mapOf(raw.carKeys, (v) => (v === 'owner' || v === 'crew' || v === 'all' ? v : undefined)),
    // Other players' ads live only as long as they are in the room with us
    crewAds: list(raw.crewAds).flatMap((a) => readAd(a) ?? []).filter((a) => a.mine),
    garageNames: mapOf(raw.garageNames, (v) => (typeof v === 'string' ? v.slice(0, 40) : undefined)),
    garageFlags: mapOf(raw.garageFlags, sanitizeFlagDesign),
    flagGrantedFor: mapOf(raw.flagGrantedFor, (v) => (v === true ? true : undefined)),
    stolenWallBannerSlots: strings(raw.stolenWallBannerSlots),
  };
}

function persist(next: HaliniarstwoState): void {
  if (!ON) return;
  const { previewPropertyId: _ignore, justRentedPropertyId: _ignore2, ...persisted } = next;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...persisted, crewAds: persisted.crewAds.filter((a) => a.mine) }));
  } catch {
    /* ignore storage errors */
  }
}

let state: HaliniarstwoState = readState();
// At once: who we are, where we park and when the first rent is due must not change with a reload
persist(state);
setActiveHomePropertyId(state.homePropertyId);
const listeners = new Set<() => void>();

function save(next: HaliniarstwoState): void {
  state = next;
  setActiveHomePropertyId(next.homePropertyId);
  persist(next);
  listeners.forEach((fn) => fn());
}

export const getHaliniarstwo = (): HaliniarstwoState => state;
export function subscribeHaliniarstwo(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const useHaliniarstwo = (): HaliniarstwoState =>
  useSyncExternalStore(subscribeHaliniarstwo, getHaliniarstwo);

export function getHomeProperty(): GarageProperty {
  return propertyById(state.homePropertyId) ?? propertyById(state.homeParkingId) ?? ALL_PROPERTIES[0];
}

export function getGarageDisplayName(prop: GarageProperty = getHomeProperty()): string {
  const custom = state.garageNames[prop.id]?.trim();
  return custom || prop.name;
}

export function setGarageName(propertyId: string, name: string): void {
  const clean = name.trim().slice(0, 40);
  save({
    ...state,
    garageNames: { ...state.garageNames, [propertyId]: clean },
  });
}

export function getGarageFlag(propertyId: string = state.homePropertyId): CustomFlagDesign | undefined {
  return state.garageFlags[propertyId];
}

/**
 * Save a custom garage flag for the rented property:
 * - Saves the flag design on the property
 * - Grants 1 copy into the renter's Plecak (or updates the existing granted copy in Plecak)
 */
export function saveGarageFlag(propertyId: string, rawDesign: CustomFlagDesign, at = Date.now()): CustomFlagDesign {
  const design = sanitizeFlagDesign(rawDesign) ?? rawDesign;
  const label = `Flaga garażu: ${design.text.trim() || 'HALA'}`;
  const alreadyGranted = Boolean(state.flagGrantedFor[propertyId]);

  let nextBackpack = state.backpackItems.map((item) =>
    item.fromProperty === `garage-flag:${propertyId}` && !item.stolen
      ? { ...item, label, color: design.bgColor, customFlag: design, props: { ...item.props, customFlag: design } }
      : item,
  );

  if (!alreadyGranted) {
    nextBackpack = [
      ...nextBackpack,
      {
        id: newBackpackId(),
        kind: 'halina_banner',
        label,
        color: design.bgColor,
        fromProperty: `garage-flag:${propertyId}`,
        customFlag: design,
        props: { customFlag: design },
      },
    ];
  }

  save({
    ...state,
    garageFlags: { ...state.garageFlags, [propertyId]: design },
    flagGrantedFor: { ...state.flagGrantedFor, [propertyId]: true },
    flagAt: { ...state.flagAt, [propertyId]: at },
    backpackItems: nextBackpack,
  });
  return design;
}

export function myWeeklyShare(prop = getHomeProperty(), crewCount = state.crewMembers.length): number {
  if (prop.weeklyRent <= 0) return 0;
  return Math.ceil(prop.weeklyRent / Math.max(1, crewCount));
}

export function setPreviewProperty(propertyId: string | null): void {
  if (state.previewPropertyId === propertyId) return;
  save({ ...state, previewPropertyId: propertyId });
}

export function clearJustRentedProperty(): void {
  if (state.justRentedPropertyId === null) return;
  save({ ...state, justRentedPropertyId: null });
}

export function markStarterChosen(carId: string): void {
  const ownedCarIds = state.ownedCarIds.includes(carId) ? state.ownedCarIds : [...state.ownedCarIds, carId];
  save({
    ...state,
    starterChosen: true,
    ownedCarIds,
    carKeys: { ...state.carKeys, [carId]: 'crew' },
  });
}

export function registerOwnedCar(carId: string, access: CarKeyAccess = 'crew'): void {
  const ownedCarIds = state.ownedCarIds.includes(carId) ? state.ownedCarIds : [...state.ownedCarIds, carId];
  save({
    ...state,
    ownedCarIds,
    carKeys: { ...state.carKeys, [carId]: state.carKeys[carId] ?? access },
  });
}

export function setCarKeyAccess(carId: string, access: CarKeyAccess): void {
  save({ ...state, carKeys: { ...state.carKeys, [carId]: access } });
}

export function getCarKeyAccess(obj: SceneObject): CarKeyAccess {
  return state.carKeys[obj.id] ?? obj.keyAccess ?? (obj.ownerId ? 'crew' : 'all');
}

/** Check whether the local player is allowed to enter this car */
export function canEnterCarByKeys(obj: SceneObject | undefined): { ok: boolean; reason?: string } {
  if (!ON || !obj) return { ok: true };
  if (!obj.ownerId || obj.ownerId === state.playerId) return { ok: true };
  const access = obj.keyAccess ?? 'crew';
  if (access === 'all') return { ok: true };
  if (access === 'owner') {
    return { ok: false, reason: 'Auto zamknięte — kluczyki ma tylko właściciel' };
  }
  // access === 'crew': the owner's crew has the keys
  if (mateIds(state.crew, state.playerId).includes(obj.ownerId)) return { ok: true };
  return { ok: false, reason: 'Auto zamknięte — kluczyki ma tylko ekipa właściciela' };
}

export function addItemToBackpack(item: Omit<BackpackItem, 'id'>): BackpackItem {
  const created: BackpackItem = { ...item, id: newBackpackId() };
  save({ ...state, backpackItems: [...state.backpackItems, created] });
  return created;
}

export function removeItemFromBackpack(itemId: string): BackpackItem | null {
  const found = state.backpackItems.find((i) => i.id === itemId) ?? null;
  if (!found) return null;
  save({ ...state, backpackItems: state.backpackItems.filter((i) => i.id !== itemId) });
  return found;
}

export function hasStolenFlagInBackpack(): boolean {
  return state.backpackItems.some((i) => i.stolen);
}

/** Steal a motorsport wall flag from another garage/hall (max 1 stolen flag in backpack at once) */
export function stealFlagToBackpack(
  fromProperty: string,
  opts?: { color?: string; bannerId?: BannerId; customFlag?: CustomFlagDesign; slotId?: string },
): { ok: boolean; message: string } {
  if (hasStolenFlagInBackpack()) {
    return { ok: false, message: 'Masz już skradzioną flagę w Plecaku! Najpierw ją powieś w swoim garażu.' };
  }
  const flagTitle = opts?.bannerId ? bannerDisplayName(opts.bannerId) : 'Flaga';
  const nextSlots =
    opts?.slotId && !state.stolenWallBannerSlots.includes(opts.slotId)
      ? [...state.stolenWallBannerSlots, opts.slotId]
      : state.stolenWallBannerSlots;
  const created: BackpackItem = backpackItem({
    id: newBackpackId(),
    kind: 'halina_banner',
    label: `${flagTitle} (skradziona z: ${fromProperty})`,
    color: opts?.color ?? '#e85d04',
    stolen: true,
    fromProperty,
  }, keptProps({ bannerId: opts?.bannerId, customFlag: opts?.customFlag }));
  save({
    ...state,
    stolenWallBannerSlots: nextSlots,
    backpackItems: [...state.backpackItems, created],
  });
  return { ok: true, message: `Zwinięto: ${flagTitle}! Trafiła do Plecaka.` };
}

/** Everything that changes when we end up on our parking spot again, the packed things in the Backpack */
function backToParking(packed: SceneObject[]): HaliniarstwoState {
  return {
    ...state,
    homePropertyId: state.homeParkingId,
    crewMembers: ['Ty'],
    crew: null,
    crewAds: state.crewAds.filter((a) => !a.mine),
    rentStartedAt: null,
    nextRentDueAt: null,
    missedRents: 0,
    crewCoveredWeeks: 0,
    backpackItems: [...state.backpackItems, ...packed.map(packObject)],
    justRentedPropertyId: null,
  };
}

const CAR_FIRST = 'Najpierw wybierz pierwsze auto na parkingu';

/** Pay the first week and move in, packing what is ours where we were */
function moveIn(
  prop: GarageProperty,
  crewMembers: string[],
  crew: Crew | null,
  onPackOwnedItems?: () => SceneObject[],
  existingRentStartedAt?: number,
): { ok: boolean; message: string } {
  const share = myWeeklyShare(prop, crewMembers.length);
  if (share > 0 && isEconomyOn() && !pay(share, `Wynajem: ${prop.name}`)) {
    return { ok: false, message: `Za mało pieniędzy! Potrzebujesz ${zl(share)} na pierwszy tydzień.` };
  }
  const packed = onPackOwnedItems ? onPackOwnedItems() : [];
  const now = Date.now();
  const startedAt = Math.min(now, num(existingRentStartedAt, now));
  const nextDue = nextDueAfter(startedAt, now);

  save({
    ...state,
    homePropertyId: prop.id,
    crewMembers,
    crew,
    crewAds: state.crewAds.filter((a) => !a.mine),
    rentStartedAt: prop.weeklyRent > 0 ? startedAt : null,
    nextRentDueAt: prop.weeklyRent > 0 ? nextDue : null,
    missedRents: 0,
    crewCoveredWeeks: 0,
    backpackItems: [...state.backpackItems, ...packed.map(packObject)],
    justRentedPropertyId: prop.weeklyRent > 0 ? prop.id : null,
  });
  pushPhoneMessage(
    'owner',
    `Witamy w ${prop.name}! Twój tygodniowy czynsz to ${zl(share)} (kolejna opłata: ${nextRentDueLabel(nextDue)}).${prop.hasChillAndBogdan ? ' Na miejscu czeka już strefa chill i Bogdan z lawetą.' : ''}`,
  );
  return { ok: true, message: `Wynajęto: ${prop.name} (${zl(share)}/tydz.)` };
}

/** Rent a blaszak or hall (paying the first week upfront; next rent is 7 days from the first renter's start) */
export function rentProperty(
  propertyId: string,
  crewNamesGiven: string[] = ['Ty'],
  onPackOwnedItems?: () => SceneObject[],
  existingRentStartedAt?: number,
): { ok: boolean; message: string } {
  if (!ON) return { ok: false, message: 'Wynajem działa tylko w trybie normalnym' };
  const prop = propertyById(propertyId);
  if (!prop) return { ok: false, message: 'Nie znaleziono miejscówki' };
  if (!state.starterChosen) return { ok: false, message: CAR_FIRST };
  if (prop.id === state.homePropertyId) return { ok: false, message: `Już tu urzędujesz: ${prop.name}` };
  const crew = crewNamesGiven.length > 0 ? crewNamesGiven : ['Ty'];
  return moveIn(prop, crew, null, onPackOwnedItems, existingRentStartedAt);
}

/**
 * Join the crew that has accepted us (`crew` already lists us). Nothing to pay when the hall is ours already:
 * then only the people change.
 */
export function moveIntoCrew(
  propertyId: string,
  crew: Crew,
  rentStartedAt: number | undefined,
  onPackOwnedItems?: () => SceneObject[],
): { ok: boolean; message: string } {
  const prop = propertyById(propertyId);
  if (!ON || !prop || prop.weeklyRent <= 0) return { ok: false, message: 'Nie można dołączyć' };
  if (!state.starterChosen) return { ok: false, message: CAR_FIRST };
  if (prop.id === state.homePropertyId) {
    setCrew(crew);
    return { ok: true, message: `Jesteś w ekipie: ${prop.name}` };
  }
  const res = moveIn(prop, crewNames(crew, state.playerId), crew, onPackOwnedItems, rentStartedAt);
  return res.ok ? { ok: true, message: `Dołączono do ekipy: ${prop.name}` } : res;
}

export function setCrew(crew: Crew): void {
  const names = crewNames(crew, state.playerId);
  save({
    ...state,
    crew,
    crewMembers: names,
    crewAds: state.crewAds.map((a) => (a.mine ? { ...a, slotsTaken: names.length } : a)),
  });
}

/** Leave current rented property and return to starting parking spot, packing owned furniture */
export function leaveProperty(onPackOwnedItems?: () => SceneObject[]): void {
  if (!ON) return;
  const prev = getHomeProperty();
  save(backToParking(onPackOwnedItems ? onPackOwnedItems() : []));
  if (prev.weeklyRent > 0) {
    pushPhoneMessage('owner', `Zakończono najem: ${prev.name}. Twoje kupione rzeczy wróciły do Plecaka.`);
  }
}

export function postCrewAd(propertyId: string, slotsTotal: number, note: string, author = 'Ty'): CrewAd {
  const prop = propertyById(propertyId);
  const maxSlots = prop?.maxCrew ?? 10;
  const ad: CrewAd = {
    id: `ad_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    propertyId,
    author,
    slotsTotal: Math.max(2, Math.min(maxSlots, slotsTotal)),
    slotsTaken: Math.max(1, state.crewMembers.length),
    note: note.trim() || 'Szukam ekipy do wspólnego wynajmu hali!',
    mine: true,
    createdAt: Date.now(),
    rentStartedAt: state.rentStartedAt ?? Date.now(),
  };
  // Replace any previous ad by this player for the same property
  const filtered = state.crewAds.filter((a) => !(a.mine && a.propertyId === propertyId));
  save({ ...state, crewAds: [ad, ...filtered] });
  return ad;
}

/** What another player in the room advertises now (null: nothing any more). One ad per player */
export function setRemoteCrewAd(peerId: string, ad: CrewAd | null): void {
  if (!ON) return;
  const clean = ad && readAd(ad);
  const others = state.crewAds.filter((a) => a.peerId !== peerId);
  if (!clean && others.length === state.crewAds.length) return;
  const mine = others.filter((a) => a.mine);
  const theirs = others.filter((a) => !a.mine);
  save({ ...state, crewAds: [...mine, ...(clean ? [{ ...clean, peerId, mine: false }] : []), ...theirs].slice(0, 30) });
}

/** Ads of players who are no longer in the room */
export function keepCrewAdsOf(peerIds: ReadonlySet<string>): void {
  const kept = state.crewAds.filter((a) => a.mine || (a.peerId !== undefined && peerIds.has(a.peerId)));
  if (kept.length !== state.crewAds.length) save({ ...state, crewAds: kept });
}

export function removeCrewAd(adId: string): void {
  save({ ...state, crewAds: state.crewAds.filter((a) => a.id !== adId) });
}

export type JoinResult = { ok: boolean; message: string };
type Joiner = (adId: string, onPackOwnedItems?: () => SceneObject[], onDone?: (res: JoinResult) => void) => JoinResult;
let joiner: Joiner | null = null;
/** crewNet.ts asks the author of the ad over the network; set from there, as it imports this module */
export const setCrewJoiner = (fn: Joiner): void => { joiner = fn; };

/** Ask to join. The answer comes later: `onDone`, and a message on the phone */
export function joinCrewAd(
  adId: string,
  onPackOwnedItems?: () => SceneObject[],
  onDone?: (res: JoinResult) => void,
): JoinResult {
  return joiner?.(adId, onPackOwnedItems, onDone) ?? { ok: false, message: 'Dołączyć można tylko w pokoju' };
}

/**
 * Check if 7 days have passed since the last billing boundary (anchored to the first renter's start time).
 * - Solo / blaszak: evicted after 2 missed payments (items returned to Backpack).
 * - Crew hall: crew covers 1 week, up to 3 missed payments; then removed from crew (items returned to Backpack).
 */
export function checkWeeklyRent(onPackOwnedItems?: () => SceneObject[]): void {
  const prop = getHomeProperty();
  if (!ON || prop.weeklyRent <= 0 || state.nextRentDueAt === null) return;
  const now = Date.now();
  if (now < state.nextRentDueAt) return;

  // Weeks spent away are not charged one by one: one payment, then the next boundary
  const nextDue = nextDueAfter(state.nextRentDueAt, now);

  const share = myWeeklyShare(prop);
  const isCrewHall = isHallKind(prop.kind) && state.crewMembers.length > 1;

  if (!isEconomyOn() || pay(share, `Czynsz tygodniowy: ${prop.name}`)) {
    save({
      ...state,
      nextRentDueAt: nextDue,
      missedRents: 0,
      crewCoveredWeeks: 0,
    });
    pushPhoneMessage(
      'owner',
      `Minął tydzień najmu — pobrano czynsz za ${prop.name}: ${zl(share)}. Następna opłata: ${nextRentDueLabel(nextDue)}.`,
    );
    return;
  }

  const nextMissed = state.missedRents + 1;

  if (!isCrewHall) {
    // Solo / 1-2 person blaszak: evicted after 2 missed rents
    if (nextMissed >= 2) {
      save(backToParking(onPackOwnedItems ? onPackOwnedItems() : []));
      pushPhoneMessage(
        'owner',
        `2. nieopłacony czynsz za ${prop.name} (${zl(share)}). Najem rozwiązany! Wracasz na parking, a Twoje graty trafiły do Plecaka.`,
      );
    } else {
      save({ ...state, nextRentDueAt: nextDue, missedRents: nextMissed });
      pushPhoneMessage(
        'owner',
        `Brak ${zl(share)} na tygodniowy czynsz za ${prop.name}! Zaległość: ${nextMissed}/2. Przy kolejnej tracisz miejscówkę.`,
      );
    }
    return;
  }

  // Crew hall: up to 3 missed rents; crew covers 1 week
  if (nextMissed <= 3 && state.crewCoveredWeeks < 1) {
    save({
      ...state,
      nextRentDueAt: nextDue,
      missedRents: nextMissed,
      crewCoveredWeeks: state.crewCoveredWeeks + 1,
    });
    pushPhoneMessage(
      'owner',
      `Nie miałeś ${zl(share)} na czynsz za ${prop.name}. Ekipa zrzuciła się za Ciebie na ten tydzień (zaległości: ${nextMissed}/3).`,
    );
  } else {
    save(backToParking(onPackOwnedItems ? onPackOwnedItems() : []));
    pushPhoneMessage(
      'owner',
      `Brak środków na czynsz za ${prop.name} (zaległość ${nextMissed}/3). Wyleciałeś z ekipy, a Twoje rzeczy wróciły do Plecaka. Jak zarobisz, możesz wrócić!`,
    );
  }
}

/** Helper to check if a SceneObject is an owned furniture/flag/lift that should pack back on eviction */
export function isOwnedPackableObject(obj: SceneObject): boolean {
  if (!ON || obj.ownerId !== state.playerId) return false;
  const spec = CATALOG[obj.kind];
  return spec ? spec.category !== 'car' && obj.kind !== 'rent' : false;
}
