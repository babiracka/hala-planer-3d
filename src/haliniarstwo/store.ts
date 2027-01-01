import { useSyncExternalStore } from 'react';
import { isEconomyOn, pay, zl } from '../economy/wallet';
import { pushPhoneMessage } from '../phone/messages';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import type { BannerId } from '../utils/bannerTextures';
import { bannerDisplayName } from './banners';
import { sanitizeFlagDesign, type CustomFlagDesign } from './flagCreator';
import {
  ALL_PROPERTIES,
  isHallKind,
  propertyById,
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
}

export interface CrewAd {
  id: string;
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
  crewMembers: string[];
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

const KEY = 'planer_hali_haliniarstwo_v1';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const LEGACY_FAKE_AD_IDS = new Set(['ad-kowale-1', 'ad-fabryczna-1', 'ad-smardzow-2']);

/** Format the next rent due date (7 days from initial rental) */
export function nextRentDueLabel(dueAt: number | null = state.nextRentDueAt): string {
  const ts = dueAt ?? Date.now() + WEEK_MS;
  const d = new Date(ts);
  return `${d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })}, ${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
}

function makePlayerId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Detect an existing player/account (progress saved before the haliniarstwo update) */
function hasExistingAccountProgress(): boolean {
  try {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('fresh')) {
      return false;
    }
    const progressKeys = [
      'planer_hali_portfel_v1',
      'planer_hali_katalizatory_lup_v1',
      'planer_hali_miejsce_v1',
      'hala-planer-layout-v1',
    ];
    for (const k of progressKeys) {
      if (localStorage.getItem(k) !== null) return true;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('planer_hali_autosave')) return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

function readState(): HaliniarstwoState {
  const fallbackParking = randomMallParking().id;
  let raw: Partial<HaliniarstwoState> | null = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<HaliniarstwoState> | null;
  } catch {
    /* fresh state */
  }
  const existing = hasExistingAccountProgress();
  const isReturningAccount = existing && raw?.starterChosen !== true && (raw?.ownedCarIds?.length ?? 0) === 0;
  const homeParkingId =
    typeof raw?.homeParkingId === 'string' && propertyById(raw.homeParkingId)
      ? raw.homeParkingId
      : fallbackParking;
  const homePropertyId = isReturningAccount
    ? 'hala-smardzow-main'
    : typeof raw?.homePropertyId === 'string' && propertyById(raw.homePropertyId)
      ? raw.homePropertyId
      : homeParkingId;
  const homeProp = propertyById(homePropertyId);
  const now = Date.now();
  const rentStartedAt =
    typeof raw?.rentStartedAt === 'number' && Number.isFinite(raw.rentStartedAt)
      ? raw.rentStartedAt
      : homeProp && homeProp.weeklyRent > 0
        ? now
        : null;
  const nextRentDueAt =
    typeof raw?.nextRentDueAt === 'number' && Number.isFinite(raw.nextRentDueAt)
      ? raw.nextRentDueAt
      : rentStartedAt !== null
        ? rentStartedAt + WEEK_MS
        : null;
  const realAds = Array.isArray(raw?.crewAds)
    ? raw.crewAds.filter((a) => a && typeof a.id === 'string' && !LEGACY_FAKE_AD_IDS.has(a.id))
    : [];
  return {
    playerId: typeof raw?.playerId === 'string' && raw.playerId ? raw.playerId : makePlayerId(),
    starterChosen: raw?.starterChosen === true || isReturningAccount,
    homeParkingId,
    homePropertyId,
    crewMembers: Array.isArray(raw?.crewMembers) && raw.crewMembers.length > 0
      ? raw.crewMembers.filter((m): m is string => typeof m === 'string')
      : ['Ty'],
    rentStartedAt,
    nextRentDueAt,
    missedRents: typeof raw?.missedRents === 'number' ? Math.max(0, Math.round(raw.missedRents)) : 0,
    crewCoveredWeeks: typeof raw?.crewCoveredWeeks === 'number' ? Math.max(0, Math.round(raw.crewCoveredWeeks)) : 0,
    backpackItems: Array.isArray(raw?.backpackItems) ? raw.backpackItems : [],
    ownedCarIds: Array.isArray(raw?.ownedCarIds) ? raw.ownedCarIds : [],
    carKeys: raw?.carKeys && typeof raw.carKeys === 'object' ? raw.carKeys : {},
    crewAds: realAds,
    garageNames: raw?.garageNames && typeof raw.garageNames === 'object' ? raw.garageNames : {},
    garageFlags: raw?.garageFlags && typeof raw.garageFlags === 'object' ? raw.garageFlags : {},
    flagGrantedFor: raw?.flagGrantedFor && typeof raw.flagGrantedFor === 'object' ? raw.flagGrantedFor : {},
    stolenWallBannerSlots: Array.isArray(raw?.stolenWallBannerSlots)
      ? raw.stolenWallBannerSlots.filter((s): s is string => typeof s === 'string')
      : [],
    previewPropertyId: null,
    justRentedPropertyId: null,
  };
}

let state: HaliniarstwoState = readState();
setActiveHomePropertyId(state.homePropertyId);
const listeners = new Set<() => void>();

function save(next: HaliniarstwoState): void {
  state = next;
  setActiveHomePropertyId(next.homePropertyId);
  const { previewPropertyId: _ignore, justRentedPropertyId: _ignore2, ...persisted } = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(persisted));
  } catch {
    /* ignore storage errors */
  }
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
export function saveGarageFlag(propertyId: string, rawDesign: CustomFlagDesign): CustomFlagDesign {
  const design = sanitizeFlagDesign(rawDesign) ?? rawDesign;
  const label = `Flaga garażu: ${design.text.trim() || 'HALA'}`;
  const alreadyGranted = Boolean(state.flagGrantedFor[propertyId]);

  let nextBackpack = state.backpackItems.map((item) =>
    item.fromProperty === `garage-flag:${propertyId}` && !item.stolen
      ? { ...item, label, color: design.bgColor, customFlag: design }
      : item,
  );

  if (!alreadyGranted) {
    nextBackpack = [
      ...nextBackpack,
      {
        id: `gflag_${propertyId}_${Date.now()}`,
        kind: 'halina_banner',
        label,
        color: design.bgColor,
        fromProperty: `garage-flag:${propertyId}`,
        customFlag: design,
      },
    ];
  }

  save({
    ...state,
    garageFlags: { ...state.garageFlags, [propertyId]: design },
    flagGrantedFor: { ...state.flagGrantedFor, [propertyId]: true },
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
  if (!obj) return { ok: true };
  if (!obj.ownerId || obj.ownerId === state.playerId) return { ok: true };
  const access = obj.keyAccess ?? 'crew';
  if (access === 'all') return { ok: true };
  if (access === 'owner') {
    return { ok: false, reason: 'Auto zamknięte — kluczyki ma tylko właściciel' };
  }
  // access === 'crew': allowed only if assigned to the same property
  if (obj.propertyId && obj.propertyId === state.homePropertyId) return { ok: true };
  return { ok: false, reason: 'Auto zamknięte — kluczyki ma tylko ekipa z tej hali' };
}

export function addItemToBackpack(item: Omit<BackpackItem, 'id'>): BackpackItem {
  const created: BackpackItem = { ...item, id: `bp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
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
  opts?: { color?: string; bannerId?: BannerId; slotId?: string },
): { ok: boolean; message: string } {
  if (hasStolenFlagInBackpack()) {
    return { ok: false, message: 'Masz już skradzioną flagę w Plecaku! Najpierw ją powieś w swoim garażu.' };
  }
  const flagTitle = opts?.bannerId ? bannerDisplayName(opts.bannerId) : 'Flaga';
  const nextSlots =
    opts?.slotId && !state.stolenWallBannerSlots.includes(opts.slotId)
      ? [...state.stolenWallBannerSlots, opts.slotId]
      : state.stolenWallBannerSlots;
  const created: BackpackItem = {
    id: `bp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'halina_banner',
    label: `${flagTitle} (skradziona z: ${fromProperty})`,
    color: opts?.color ?? '#e85d04',
    stolen: true,
    fromProperty,
    ...(opts?.bannerId ? { bannerId: opts.bannerId } : {}),
  };
  save({
    ...state,
    stolenWallBannerSlots: nextSlots,
    backpackItems: [...state.backpackItems, created],
  });
  return { ok: true, message: `Zwinięto: ${flagTitle}! Trafiła do Plecaka.` };
}

/** Rent a blaszak or hall (paying the first week upfront; next rent is 7 days from the first renter's start) */
export function rentProperty(
  propertyId: string,
  crewNames: string[] = ['Ty'],
  onPackOwnedItems?: () => SceneObject[],
  existingRentStartedAt?: number,
): { ok: boolean; message: string } {
  const prop = propertyById(propertyId);
  if (!prop) return { ok: false, message: 'Nie znaleziono miejscówki' };
  const share = myWeeklyShare(prop, crewNames.length);
  if (share > 0 && isEconomyOn() && !pay(share, `Wynajem: ${prop.name}`)) {
    return { ok: false, message: `Za mało pieniędzy! Potrzebujesz ${zl(share)} na pierwszy tydzień.` };
  }
  const packed = onPackOwnedItems ? onPackOwnedItems() : [];
  const packedBackpack: BackpackItem[] = packed.map((o) => ({
    id: `ret_${o.id}`,
    kind: o.kind,
    label: o.label,
    color: o.color,
    ...(o.customFlag ? { customFlag: o.customFlag } : {}),
  }));
  const now = Date.now();
  const startedAt = existingRentStartedAt ?? now;
  let nextDue = startedAt + WEEK_MS;
  while (nextDue <= now) nextDue += WEEK_MS;

  save({
    ...state,
    homePropertyId: prop.id,
    crewMembers: crewNames.length > 0 ? crewNames : ['Ty'],
    rentStartedAt: prop.weeklyRent > 0 ? startedAt : null,
    nextRentDueAt: prop.weeklyRent > 0 ? nextDue : null,
    missedRents: 0,
    crewCoveredWeeks: 0,
    backpackItems: [...state.backpackItems, ...packedBackpack],
    justRentedPropertyId: prop.weeklyRent > 0 ? prop.id : null,
  });
  pushPhoneMessage(
    'owner',
    `Witamy w ${prop.name}! Twój tygodniowy czynsz to ${zl(share)} (kolejna opłata: ${nextRentDueLabel(nextDue)}).${prop.hasChillAndBogdan ? ' Na miejscu czeka już strefa chill i Bogdan z lawetą.' : ''}`,
  );
  return { ok: true, message: `Wynajęto: ${prop.name} (${zl(share)}/tydz.)` };
}

/** Leave current rented property and return to starting parking spot, packing owned furniture */
export function leaveProperty(onPackOwnedItems?: () => SceneObject[]): void {
  const prev = getHomeProperty();
  const packed = onPackOwnedItems ? onPackOwnedItems() : [];
  const packedBackpack: BackpackItem[] = packed.map((o) => ({
    id: `ret_${o.id}`,
    kind: o.kind,
    label: o.label,
    color: o.color,
    ...(o.customFlag ? { customFlag: o.customFlag } : {}),
  }));
  save({
    ...state,
    homePropertyId: state.homeParkingId,
    crewMembers: ['Ty'],
    rentStartedAt: null,
    nextRentDueAt: null,
    missedRents: 0,
    crewCoveredWeeks: 0,
    backpackItems: [...state.backpackItems, ...packedBackpack],
    justRentedPropertyId: null,
  });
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

/** Receive a real multiplayer player's crew ad */
export function upsertRemoteCrewAd(ad: CrewAd): void {
  if (!propertyById(ad.propertyId) || LEGACY_FAKE_AD_IDS.has(ad.id)) return;
  const filtered = state.crewAds.filter((a) => a.id !== ad.id);
  save({ ...state, crewAds: [{ ...ad, mine: false }, ...filtered].slice(0, 30) });
}

export function removeCrewAd(adId: string): void {
  save({ ...state, crewAds: state.crewAds.filter((a) => a.id !== adId) });
}

export function joinCrewAd(
  adId: string,
  onPackOwnedItems?: () => SceneObject[],
): { ok: boolean; message: string } {
  const ad = state.crewAds.find((a) => a.id === adId);
  if (!ad) return { ok: false, message: 'Ogłoszenie nieaktualne' };
  if (ad.slotsTaken >= ad.slotsTotal) return { ok: false, message: 'Ekipa jest już pełna' };
  const members = [ad.author, 'Ty'];
  for (let i = 2; i < ad.slotsTaken + 1; i++) members.push(`Gracz #${i}`);
  const res = rentProperty(ad.propertyId, members, onPackOwnedItems, ad.rentStartedAt);
  if (!res.ok) return res;
  save({
    ...state,
    crewAds: state.crewAds.map((a) => (a.id === adId ? { ...a, slotsTaken: a.slotsTaken + 1 } : a)),
  });
  return res;
}

/**
 * Check if 7 days have passed since the last billing boundary (anchored to the first renter's start time).
 * - Solo / blaszak: evicted after 2 missed payments (items returned to Backpack).
 * - Crew hall: crew covers 1 week, up to 3 missed payments; then removed from crew (items returned to Backpack).
 */
export function checkWeeklyRent(onPackOwnedItems?: () => SceneObject[]): void {
  const prop = getHomeProperty();
  if (prop.weeklyRent <= 0 || state.nextRentDueAt === null) return;
  const now = Date.now();
  if (now < state.nextRentDueAt) return;

  let nextDue = state.nextRentDueAt + WEEK_MS;
  while (nextDue <= now) nextDue += WEEK_MS;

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
      const packed = onPackOwnedItems ? onPackOwnedItems() : [];
      const packedBackpack: BackpackItem[] = packed.map((o) => ({
        id: `evict_${o.id}`,
        kind: o.kind,
        label: o.label,
        color: o.color,
        ...(o.customFlag ? { customFlag: o.customFlag } : {}),
      }));
      save({
        ...state,
        homePropertyId: state.homeParkingId,
        crewMembers: ['Ty'],
        rentStartedAt: null,
        nextRentDueAt: null,
        missedRents: 0,
        crewCoveredWeeks: 0,
        backpackItems: [...state.backpackItems, ...packedBackpack],
        justRentedPropertyId: null,
      });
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
    const packed = onPackOwnedItems ? onPackOwnedItems() : [];
    const packedBackpack: BackpackItem[] = packed.map((o) => ({
      id: `evict_${o.id}`,
      kind: o.kind,
      label: o.label,
      color: o.color,
      ...(o.customFlag ? { customFlag: o.customFlag } : {}),
    }));
    save({
      ...state,
      homePropertyId: state.homeParkingId,
      crewMembers: ['Ty'],
      rentStartedAt: null,
      nextRentDueAt: null,
      missedRents: 0,
      crewCoveredWeeks: 0,
      backpackItems: [...state.backpackItems, ...packedBackpack],
      justRentedPropertyId: null,
    });
    pushPhoneMessage(
      'owner',
      `Brak środków na czynsz za ${prop.name} (zaległość ${nextMissed}/3). Wyleciałeś z ekipy, a Twoje rzeczy wróciły do Plecaka. Jak zarobisz, możesz wrócić!`,
    );
  }
}

/** Helper to check if a SceneObject is an owned furniture/flag/lift that should pack back on eviction */
export function isOwnedPackableObject(obj: SceneObject): boolean {
  if (obj.ownerId !== state.playerId) return false;
  const spec = CATALOG[obj.kind];
  return spec ? spec.category !== 'car' && obj.kind !== 'rent' : false;
}
