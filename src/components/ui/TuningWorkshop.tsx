import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CarFront, ChevronLeft, ChevronRight, CircleDot, CircleGauge, Disc3, RotateCcw, Sticker, Wind, Wrench, X, MoveHorizontal } from 'lucide-react';
import { CATALOG, SceneObject } from '../../types';
import { CAR_DRIFT_SPECS, topSpeedOutside } from '../../utils/driftPhysics';
import {
  applyTuningToDriftSpec,
  CarTuning,
  corneringGrip,
  DEFAULT_TUNING,
  DIFFERENTIAL_OPTIONS,
  driftCharacter,
  ENGINE_STAGES,
  estimatePowerHp,
  EXHAUST_OPTIONS,
  formatTireSize,
  FWD_DIFFERENTIAL_OPTIONS,
  FWD_TIRE_COMPOUNDS,
  getRideHeightRange,
  getStockTire,
  getTireRanges,
  getTireSize,
  isLowerOnlyCar,
  LOWER_ONLY_ERROR,
  NumericRange,
  patchTuning,
  resolveTuning,
  TIRE_COMPOUNDS,
  TUNING_LIMITS,
  tuningPrice,
  fittedRideHeightMm,
} from '../../utils/carTuning';
import { BODY_KIT_MOUNTS, DRIFT_VARIANT, fittedVariant, KIT_FINISHES, KIT_PARTS, KitFinishKey, kitFinishKey, KitPartId, kitVariantsFor } from '../../utils/bodyKit';
import {
  BANNER_TEXT_MAX,
  calipersVisible,
  cleanBannerText,
  OWN_TEXT,
  STYLE_OPTIONS,
  StyleChoiceKey,
  styleSupported,
} from '../../utils/carStyle';
import { RIM_COLORS, RIM_DESIGNS } from '../../utils/rimDesigns';
import { fittedDesign, flushSpacerMm, getStockRim, getWheelRanges, rideFloorMm, rimWidthIn, WheelFit, wheelFit } from '../../utils/wheelFitment';
import { usePadHints } from '../../utils/gamepad';
import { engineOptions } from '../../utils/engineSwaps';
import { BLOW_OFF_PRICE, INTAKE_OPTIONS, intakesFor, takesBlowOff } from '../../utils/intakes';
import { acquireUiModal } from '../../utils/uiModal';
import './TuningWorkshop.css';

export type TuningCategory = 'suspension' | 'tires' | 'rims' | 'engine' | 'lips' | 'aero' | 'glass';

interface NumRow {
  type: 'num';
  key: keyof CarTuning;
  label: string;
  hint: string;
  range: NumericRange;
  format: (v: number) => string;
}
interface ToggleRow {
  type: 'toggle';
  key: 'tireStretch' | 'blowOff';
  label: string;
  hint: string;
  /** Why the row does nothing now, or null */
  locked?: (t: CarTuning) => string | null;
}
interface ChoiceRow {
  type: 'choice';
  key: 'engineStage' | 'exhaust' | 'engineSwap' | 'intake' | 'differential' | 'tireCompound' | 'rimDesign' | 'rimColor' | KitPartId | KitFinishKey | StyleChoiceKey;
  label: string;
  /** Not shown now (e.g. finish of a part that is not fitted) */
  hidden?: (t: CarTuning) => boolean;
  /** Why the row does nothing now, or null */
  locked?: (t: CarTuning) => string | null;
  options: ReadonlyArray<{ label: string; hint: string; price: number; color?: string }>;
  /** Saved number of each option (default: its position) */
  values?: readonly number[];
}
interface TextRow {
  type: 'text';
  key: 'bannerText';
  label: string;
  hidden: (t: CarTuning) => boolean;
}
type Row = NumRow | ToggleRow | ChoiceRow | TextRow;

const CATEGORIES: Array<{ id: TuningCategory; label: string; sub: string; icon: React.ReactNode }> = [
  { id: 'suspension', label: 'Zawieszenie', sub: 'Gwint, sprężyny', icon: <Wrench size={18} /> },
  { id: 'tires', label: 'Opony', sub: 'Rozmiar, naciąg', icon: <Disc3 size={18} /> },
  { id: 'rims', label: 'Felgi', sub: 'Wzór, szerokość, ET', icon: <CircleDot size={18} /> },
  { id: 'engine', label: 'Napęd', sub: 'Szpera, swap, dolot', icon: <CircleGauge size={18} /> },
  { id: 'lips', label: 'Zderzaki', sub: 'Progi, nadkola', icon: <CarFront size={18} /> },
  { id: 'aero', label: 'Aero', sub: 'Skrzydło, wlot', icon: <Wind size={18} /> },
  { id: 'glass', label: 'Dodatki', sub: 'Naklejki, zaciski, neon', icon: <Sticker size={18} /> },
];

/** Universal body kit parts of each category, in menu order */
const KIT_CATEGORIES: Partial<Record<TuningCategory, KitPartId[]>> = {
  lips: ['frontLip', 'rearLip', 'sideSkirts', 'fenders'],
  aero: ['wing', 'spoiler', 'hoodScoop'],
};
/** Tabs that only change the look: not for cars without kit mounts (the MX-5 NA comes with its own kit) */
const LOOK_CATEGORIES: readonly TuningCategory[] = ['lips', 'aero', 'glass'];
/** Looks-only rows (carStyle.ts), in menu order */
const STYLE_ROWS: Partial<Record<TuningCategory, Array<[StyleChoiceKey, string]>>> = {
  glass: [
    ['banner', 'Pasek na przodzie'],
    ['bannerColor', 'Kolor paska'],
    ['sideDecal', 'Boczne szyby'],
    ['rearDecal', 'Tylna szyba'],
    ['windowTint', 'Przyciemnienie'],
    ['caliper', 'Zaciski'],
    ['neon', 'Neon'],
  ],
};
const RIM_OPTIONS = [
  { label: 'Fabryczne', hint: 'Felgi z salonu', price: 0 },
  ...RIM_DESIGNS.map(({ label, hint, price }) => ({ label, hint, price })),
];
const RIM_COLOR_OPTIONS = RIM_COLORS.map(({ label, hint, price, hex }) => ({ label, hint, price, color: hex ?? undefined }));
const DIFF_ROW_LABEL = { RWD: 'Dyferencjał', AWD: 'Dyferencjał tył', FWD: 'Dyferencjał przód' } as const;

const signed = (v: number, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(digits)}`;

function pokeText(fit: WheelFit | null): string {
  if (!fit) return '';
  if (fit.pokeMm === 0) return ' · równo z błotnikiem';
  return fit.pokeMm > 0 ? ` · wystaje ${fit.pokeMm} mm` : ` · ${-fit.pokeMm} mm pod błotnikiem`;
}

function buildRimRows(kind: SceneObject['kind'], t: CarTuning, fits: Record<'front' | 'rear', WheelFit | null>): Row[] {
  const ranges = getWheelRanges(kind, t);
  const stock = getStockRim(kind);
  const design = fittedDesign(t);
  const tire = getTireSize(kind, t);
  const axle = (front: boolean): Row[] => {
    const name = front ? 'przód' : 'tył';
    const widthKey = front ? 'rimWidthFrontIn' : 'rimWidthRearIn';
    const etKey = front ? 'etFrontMm' : 'etRearMm';
    const lipKey = front ? 'lipFrontMm' : 'lipRearMm';
    const width = (v: number) => rimWidthIn(kind, getStockTire(kind), tire, { ...t, [widthKey]: v }, front);
    return [
      {
        type: 'num',
        key: widthKey,
        label: `Szerokość ${name}`,
        hint: `Fabryka ${stock.widthIn.toLocaleString('pl-PL')}J`,
        range: ranges[widthKey],
        format: (v) => `${(Math.round(width(v) * 2) / 2).toLocaleString('pl-PL')}J`,
      },
      {
        type: 'num',
        key: etKey,
        label: `ET ${name}`,
        hint: `Fabryka ${stock.etMm}${pokeText(fits[front ? 'front' : 'rear'])}`,
        range: ranges[etKey],
        format: (v) => `ET ${stock.etMm + v}`,
      },
      {
        type: 'num',
        key: lipKey,
        label: `Rant ${name}`,
        hint: ranges[lipKey].max > 0 ? 'Szersza felga i mniejsze ET dają więcej' : 'Brak miejsca: poszerz felgę albo zmniejsz ET',
        range: ranges[lipKey],
        format: (v) => (design ? `${design.lipMm + v} mm` : `${signed(v)} mm`),
      },
    ];
  };
  return [
    { type: 'choice', key: 'rimDesign', label: 'Wzór', options: RIM_OPTIONS },
    { type: 'choice', key: 'rimColor', label: 'Kolor', options: RIM_COLOR_OPTIONS, hidden: (d) => !fittedDesign(d) },
    ...axle(true),
    ...axle(false),
  ];
}

function buildRows(cat: Exclude<TuningCategory, 'rims'>, carId: string, kind: SceneObject['kind'], swap: number, rideFloor: number): Row[] {
  if (cat === 'suspension') {
    return [
      {
        type: 'num',
        key: 'rideHeightMm',
        label: 'Prześwit',
        hint: isLowerOnlyCar(carId) ? 'Tylko w dół: szybciej w zakręcie' : 'Niżej: szybciej w zakręcie, gorzej na trawie',
        // Lower on some cars than on others, and it depends on the parts fitted
        range: { ...getRideHeightRange(carId), min: rideFloor },
        format: (v) => `${signed(v / 10, 1)} cm`,
      },
      { type: 'num', key: 'springRate', label: 'Sprężyny', hint: 'Twardo: szybciej reaguje, gorzej na trawie', range: TUNING_LIMITS.springRate, format: (v) => `${signed(v)}%` },
      { type: 'num', key: 'rollBalance', label: 'Stabilizatory', hint: 'Na plus spokojniej, na minus zwinniej', range: TUNING_LIMITS.rollBalance, format: (v) => signed(v) },
      { type: 'num', key: 'camberFrontDeg', label: 'Camber przód', hint: 'Do −3° lepiej skręca, zawsze gorzej hamuje', range: TUNING_LIMITS.camberFrontDeg, format: (v) => `${signed(v, 1)}°` },
      { type: 'num', key: 'camberRearDeg', label: 'Camber tył', hint: 'Do −3° pewniejszy tył, dalej buksuje', range: TUNING_LIMITS.camberRearDeg, format: (v) => `${signed(v, 1)}°` },
      { type: 'num', key: 'toeFrontDeg', label: 'Toe przód', hint: 'Na minus ostrzej skręca, dużo = wolniej', range: TUNING_LIMITS.toeFrontDeg, format: (v) => `${signed(v, 1)}°` },
      { type: 'num', key: 'toeRearDeg', label: 'Toe tył', hint: 'Na plus stabilnie, na minus tył ucieka', range: TUNING_LIMITS.toeRearDeg, format: (v) => `${signed(v, 1)}°` },
      { type: 'num', key: 'spacerFrontMm', label: 'Dystanse przód', hint: 'Szerzej: mocniej trzyma przód', range: TUNING_LIMITS.spacerFrontMm, format: (v) => `${v} mm` },
      { type: 'num', key: 'spacerRearMm', label: 'Dystanse tył', hint: 'Szerzej: mocniej trzyma tył', range: TUNING_LIMITS.spacerRearMm, format: (v) => `${v} mm` },
    ];
  }
  if (cat === 'tires') {
    const stock = getStockTire(kind);
    const ranges = getTireRanges(kind);
    return [
      { type: 'choice', key: 'tireCompound', label: 'Mieszanka', options: CAR_DRIFT_SPECS[kind].drivetrain === 'FWD' ? FWD_TIRE_COMPOUNDS : TIRE_COMPOUNDS },
      { type: 'num', key: 'tireWidthDeltaMm', label: 'Szerokość', hint: `Fabryka ${stock.widthMm} mm`, range: ranges.tireWidthDeltaMm, format: (v) => `${stock.widthMm + v} mm` },
      { type: 'num', key: 'tireProfileDelta', label: 'Profil', hint: `Fabryka ${stock.profile}%`, range: ranges.tireProfileDelta, format: (v) => `${stock.profile + v}%` },
      { type: 'num', key: 'rimDeltaIn', label: 'Felga', hint: `Fabryka R${stock.rimIn}`, range: ranges.rimDeltaIn, format: (v) => `R${stock.rimIn + v}` },
      { type: 'toggle', key: 'tireStretch', label: 'Naciąg', hint: 'Im węższa opona, tym mocniejszy' },
    ];
  }
  const kitParts = KIT_CATEGORIES[cat];
  if (kitParts) {
    return kitParts.flatMap((id): Row[] => {
      const part = KIT_PARTS.find((p) => p.id === id)!;
      return [
        { type: 'choice', key: id, label: part.label, options: kitVariantsFor(part, kind) },
        { type: 'choice', key: kitFinishKey(id), label: 'Wykończenie', options: KIT_FINISHES, hidden: (t) => !fittedVariant(kind, part, t) },
      ];
    });
  }
  const styleRows = STYLE_ROWS[cat];
  if (styleRows) {
    return styleRows
      .filter(([key]) => styleSupported(kind, key))
      .flatMap(([key, label]): Row[] => {
        const row: ChoiceRow = { type: 'choice', key, label, options: STYLE_OPTIONS[key] };
        if (key === 'caliper') row.locked = (t) => (calipersVisible(kind, t.rimDesign) ? null : 'Widać dopiero przez inne felgi');
        if (key === 'bannerColor') row.hidden = (t) => !t.banner;
        return key === 'banner' ? [row, { type: 'text', key: 'bannerText', label: 'Twój napis', hidden: (t) => t.banner !== OWN_TEXT }] : [row];
      });
  }
  const drivetrain = CAR_DRIFT_SPECS[kind].drivetrain;
  const engines = engineOptions(kind);
  const intakes = intakesFor(kind, swap);
  return [
    {
      type: 'choice',
      key: 'differential',
      label: DIFF_ROW_LABEL[drivetrain],
      options: drivetrain === 'FWD' ? FWD_DIFFERENTIAL_OPTIONS : DIFFERENTIAL_OPTIONS,
    },
    ...(engines.length > 0 ? [{ type: 'choice', key: 'engineSwap', label: 'Silnik', options: engines } as const] : []),
    { type: 'choice', key: 'engineStage', label: 'Mapa i osprzęt', options: ENGINE_STAGES },
    { type: 'choice', key: 'intake', label: 'Dolot', options: intakes.map((i) => INTAKE_OPTIONS[i]), values: intakes },
    {
      type: 'toggle',
      key: 'blowOff',
      label: 'Blow off',
      hint: `Z nim tsuuuu, bez niego stututu · ${BLOW_OFF_PRICE} zł`,
      locked: (t) => (takesBlowOff(kind, t.engineSwap, t.intake) ? null : 'Tylko do benzyny z turbo'),
    },
    { type: 'choice', key: 'exhaust', label: 'Wydech', options: EXHAUST_OPTIONS },
  ];
}

function rowRange(row: Row): NumericRange {
  if (row.type === 'num') return row.range;
  if (row.type === 'choice') return { min: 0, max: row.options.length - 1, step: 1 };
  return { min: 0, max: 1, step: 1 };
}

const lockReason = (row: Row, t: CarTuning): string | null => ((row.type === 'choice' || row.type === 'toggle') && row.locked?.(t)) || null;

function rowValue(row: Row, t: CarTuning): number {
  if (row.type === 'text') return 0;
  const v = t[row.key];
  if (row.type === 'choice' && row.values) return Math.max(0, row.values.indexOf(Number(v)));
  // An option this car doesn't have (its kind was changed) counts as the factory one
  if (row.type === 'choice' && !row.options[Number(v)]) return 0;
  // A saved value past this car's range shows as the size that is really fitted
  if (row.type === 'num') return Math.max(row.range.min, Math.min(row.range.max, Number(v)));
  return Number(v);
}

/** Own text for the windscreen strip. Written to the car on Enter or when the field loses focus. */
const BannerTextInput: React.FC<{ value: string; onCommit: (text: string) => void }> = ({ value, onCommit }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const cancelled = useRef(false);
  return (
    <input
      className="tw-text"
      type="text"
      value={draft}
      maxLength={BANNER_TEXT_MAX}
      placeholder="np. BOKIEM"
      aria-label="Napis na pasku"
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="done"
      onChange={(e) => setDraft(cleanBannerText(e.target.value, true))}
      onFocus={() => {
        cancelled.current = false;
      }}
      onBlur={() => {
        if (cancelled.current) setDraft(value);
        else if (cleanBannerText(draft) !== value) onCommit(cleanBannerText(draft));
      }}
      onKeyDown={(e) => {
        // Nothing underneath may react to typing
        e.nativeEvent.stopImmediatePropagation();
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        cancelled.current = e.key === 'Escape';
        e.currentTarget.blur();
      }}
    />
  );
};

interface Props {
  car: SceneObject;
  category: TuningCategory;
  onCategoryChange: (c: TuningCategory) => void;
  onChange: (tuning: CarTuning | undefined) => void;
  onClose: () => void;
  /** All cars standing on lifts: more than one can be switched between */
  cars: SceneObject[];
  onSwitchCar: (carId: string) => void;
}

/**
 * Car tuning workshop menu (car on the Ravaglioli lift). Changes apply live to the car object,
 * so they are saved, exported, shared by link and visible to other players.
 * Keyboard: ↑↓/W S row, ←→/A D value, 1–7 / Q E / Tab category, Enter toggle, Backspace reset row, Esc close.
 */
export const TuningWorkshop: React.FC<Props> = ({ car, category: wanted, onCategoryChange, onChange, onClose, cars, onSwitchCar }) => {
  const tuning = resolveTuning(car.tuning);
  const fits = useMemo(() => {
    const spec = applyTuningToDriftSpec(CAR_DRIFT_SPECS[car.kind], car.kind, car.tuning);
    const at = (front: boolean) =>
      wheelFit(
        car.kind,
        getStockTire(car.kind),
        getTireSize(car.kind, tuning),
        { ...tuning, rideHeightMm: fittedRideHeightMm(car.kind, tuning) },
        front,
        spec.suspTravel
      );
    return { front: at(true), rear: at(false) };
  }, [car.kind, car.tuning, tuning]);
  const rideFloor = rideFloorMm(car.kind, getStockTire(car.kind), getTireSize(car.kind, tuning), tuning, TUNING_LIMITS.rideHeightMm.min);
  const categories = useMemo(
    () => CATEGORIES.filter((c) => BODY_KIT_MOUNTS[car.kind] || !LOOK_CATEGORIES.includes(c.id)),
    [car.kind]
  );
  // The tab left open on another car may not exist here
  const category = categories.some((c) => c.id === wanted) ? wanted : categories[0].id;
  const allRows = useMemo(
    () => (category === 'rims' ? buildRimRows(car.kind, tuning, fits) : buildRows(category, car.id, car.kind, tuning.engineSwap, rideFloor)),
    [category, car.id, car.kind, tuning, fits, rideFloor]
  );
  const rows = allRows.filter((row) => !('hidden' in row && row.hidden?.(tuning)));
  const rootRef = useRef<HTMLDivElement>(null);
  /** Set by the keyboard only: hovering must not scroll the list */
  const revealRow = useRef(false);
  const padHints = usePadHints();
  const [rowIdx, setRowIdx] = useState(0);
  const [error, setError] = useState<{ msg: string; n: number } | null>(null);
  const [shakeRow, setShakeRow] = useState<{ key: string; n: number } | null>(null);
  const errorTimer = useRef<number | null>(null);

  // Category and row change together, so a key pressed right after the switch lands on the first row
  const selectCategory = useCallback(
    (c: TuningCategory) => {
      setRowIdx(0);
      onCategoryChange(c);
    },
    [onCategoryChange]
  );
  // Phone: tabs scroll sideways
  useEffect(() => {
    const tab = rootRef.current?.querySelector<HTMLElement>('.tw-cat.is-active');
    const strip = tab?.parentElement;
    // Not scrollIntoView: it also moves the whole page sideways
    if (tab && strip) strip.scrollLeft += tab.getBoundingClientRect().left - strip.getBoundingClientRect().left - (strip.clientWidth - tab.offsetWidth) / 2;
  }, [category]);
  useEffect(() => {
    if (revealRow.current) rootRef.current?.querySelector('.tw-row.is-active')?.scrollIntoView({ block: 'nearest' });
    revealRow.current = false;
  }, [rowIdx]);
  // Workshop owns the keyboard while open
  useEffect(() => acquireUiModal(), []);
  useEffect(() => () => {
    if (errorTimer.current) window.clearTimeout(errorTimer.current);
  }, []);

  const showError = useCallback((msg: string, rowKey: string) => {
    setError((prev) => ({ msg, n: (prev?.n ?? 0) + 1 }));
    setShakeRow((prev) => ({ key: rowKey, n: (prev?.n ?? 0) + 1 }));
    if (errorTimer.current) window.clearTimeout(errorTimer.current);
    errorTimer.current = window.setTimeout(() => setError(null), 2600);
  }, []);

  const setValue = useCallback(
    (row: Row, value: number) => {
      const r = rowRange(row);
      const clamped = Math.max(r.min, Math.min(r.max, value));
      // Wąski's coilovers only go down: any attempt above factory height is refused
      if (row.key === 'rideHeightMm' && isLowerOnlyCar(car.id) && value > 0) {
        showError(LOWER_ONLY_ERROR, row.key);
        return;
      }
      if (clamped === rowValue(row, tuning)) return;
      const reason = lockReason(row, tuning);
      if (reason) {
        showError(reason, row.key);
        return;
      }
      const patch: Partial<CarTuning> =
        row.type === 'toggle' ? { [row.key]: clamped === 1 } : { [row.key]: (row.type === 'choice' && row.values?.[clamped]) || clamped };
      // Drift bumpers and overfenders come painted like the body; any finish can be picked later
      const part = KIT_PARTS.find((p) => p.id === row.key)?.id;
      const painted = (v: number) => (part === 'fenders' ? v > 0 : v >= DRIFT_VARIANT);
      if (part && painted(clamped) && !painted(tuning[part])) patch[kitFinishKey(part)] = 2;
      // Something to look at right away; the owner types over it
      if (row.key === 'banner' && clamped === OWN_TEXT) patch.bannerText = cleanBannerText(car.label) || 'BOKIEM';
      onChange(patchTuning(car.tuning, patch, car.id));
    },
    [car.id, car.label, car.tuning, onChange, showError, tuning]
  );

  /** Spacers that put both axles level with the fenders (or the flares); null for cars not measured */
  const flush = (front: boolean) =>
    flushSpacerMm(car.kind, getStockTire(car.kind), getTireSize(car.kind, tuning), tuning, front, TUNING_LIMITS.spacerFrontMm);
  const pokes = flush(true) !== null;
  const fitToArches = () =>
    onChange(patchTuning(car.tuning, { spacerFrontMm: flush(true) ?? 0, spacerRearMm: flush(false) ?? 0 }, car.id));

  const step = useCallback(
    (row: Row, dir: 1 | -1) => {
      if (row.type === 'text') return;
      if (row.type === 'toggle') {
        setValue(row, dir > 0 ? 1 : 0);
        return;
      }
      const r = rowRange(row);
      const next = Math.round((rowValue(row, tuning) + dir * r.step) * 1000) / 1000;
      setValue(row, next);
    },
    [setValue, tuning]
  );

  const resetCategory = useCallback(() => {
    const patch: Partial<CarTuning> = {};
    for (const row of allRows) (patch as Record<string, unknown>)[row.key] = DEFAULT_TUNING[row.key];
    onChange(patchTuning(car.tuning, patch, car.id));
  }, [allRows, car.tuning, car.id, onChange]);

  // Keyboard navigation (capture phase: nothing underneath sees these keys)
  useEffect(() => {
    const order = categories.map((c) => c.id);
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const activeRow = Math.min(rowIdx, rows.length - 1);
      const row = rows[activeRow];
      const ci = order.indexOf(category);
      let handled = true;
      switch (e.code) {
        case 'Escape':
          onClose();
          break;
        case 'ArrowUp':
        case 'KeyW':
          revealRow.current = true;
          setRowIdx((activeRow - 1 + rows.length) % rows.length);
          break;
        case 'ArrowDown':
        case 'KeyS':
          revealRow.current = true;
          setRowIdx((activeRow + 1) % rows.length);
          break;
        case 'ArrowLeft':
        case 'KeyA':
          if (row) step(row, -1);
          break;
        case 'ArrowRight':
        case 'KeyD':
          if (row) step(row, 1);
          break;
        case 'Enter':
        case 'Space':
          if (row?.type === 'toggle') setValue(row, rowValue(row, tuning) ? 0 : 1);
          else if (row?.type === 'choice') setValue(row, (rowValue(row, tuning) + 1) % row.options.length);
          else if (row?.type === 'text') rootRef.current?.querySelector<HTMLInputElement>('.tw-text')?.focus();
          break;
        case 'Backspace':
        case 'Delete':
          if (row) setValue(row, rowValue(row, DEFAULT_TUNING));
          break;
        case 'Tab':
          selectCategory(order[(ci + (e.shiftKey ? -1 : 1) + order.length) % order.length]);
          break;
        case 'KeyQ':
          selectCategory(order[(ci - 1 + order.length) % order.length]);
          break;
        case 'KeyE':
          selectCategory(order[(ci + 1) % order.length]);
          break;
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
        case 'Digit5':
        case 'Digit6':
        case 'Digit7':
          if (order[Number(e.code.slice(-1)) - 1]) selectCategory(order[Number(e.code.slice(-1)) - 1]);
          break;
        default:
          // Swallow other plain keys too, so planner / walkthrough shortcuts stay inactive
          handled = e.key.length === 1;
      }
      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [rows, rowIdx, category, categories, step, setValue, tuning, onClose, selectCategory]);

  // Stats: factory vs tuned
  const stats = useMemo(() => {
    const base = CAR_DRIFT_SPECS[car.kind];
    const tuned = applyTuningToDriftSpec(base, car.kind, car.tuning);
    const grip = (s: typeof base) => {
      const g = corneringGrip(s);
      return (g.front + g.rear) / 2;
    };
    const hpStock = estimatePowerHp(car.kind, DEFAULT_TUNING);
    const hp = estimatePowerHp(car.kind, tuning);
    return [
      { label: 'Moc', unit: 'KM', stock: hpStock, now: hp, max: 600, digits: 0 },
      {
        label: 'Przyspieszenie',
        unit: '%',
        stock: 100,
        now: base.engineAccel > 0 ? (tuned.engineAccel / base.engineAccel) * 100 : 100,
        max: 200,
        digits: 0,
      },
      { label: 'V-max (plac)', unit: 'km/h', stock: topSpeedOutside(base) * 3.6, now: topSpeedOutside(tuned) * 3.6, max: 280, digits: 0 },
      { label: 'Przyczepność', unit: '%', stock: 100, now: (grip(tuned) / grip(base)) * 100, max: 140, digits: 0 },
    ];
  }, [car.kind, car.tuning, tuning]);

  const base = CAR_DRIFT_SPECS[car.kind];
  const character = driftCharacter(base, applyTuningToDriftSpec(base, car.kind, car.tuning));
  const characterNote =
    base.drivetrain === 'FWD'
      ? 'Przedni napęd: bok tylko z ręcznego'
      : !tuning.differential
        ? 'Otwarty dyferencjał nie utrzyma driftu'
        : character > 0.6
          ? 'Do driftu'
          : character < 0.4
            ? 'Na czas okrążenia'
            : 'Uniwersalne';
  const tire = getTireSize(car.kind, car.tuning);
  const price = tuningPrice(car.kind, tuning);
  const isBroken = car.kind === 'trabant';
  const activeRow = Math.min(rowIdx, rows.length - 1);

  return (
    <div ref={rootRef} className="tw-root" role="dialog" aria-label={`Warsztat: ${car.label}`}>
      <header className="tw-header">
        <div className="tw-header-tag">Warsztat · podnośnik KPS32</div>
        <div className="tw-header-title">
          <span className="tw-car-label">{car.label}</span>
          <span className="tw-car-model">{CATALOG[car.kind].name}</span>
        </div>
        <div className="tw-price" title="Orientacyjny koszt części i robocizny">
          <span>Rachunek</span>
          <strong>{price.toLocaleString('pl-PL')} zł</strong>
        </div>
        <button type="button" className="tw-close" onClick={onClose} title="Zamknij (Esc)">
          <X size={18} />
        </button>
        {cars.length > 1 && (
          <div className="tw-lifts" role="group" aria-label="Auta na podnośnikach">
            {cars.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`tw-lift ${c.id === car.id ? 'is-active' : ''}`}
                aria-pressed={c.id === car.id}
                onClick={(e) => {
                  e.currentTarget.blur(); // Enter and arrows belong to the menu
                  onSwitchCar(c.id);
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="tw-body">
        <nav className="tw-cats" aria-label="Kategorie">
          {categories.map((c, i) => (
            <button
              key={c.id}
              type="button"
              className={`tw-cat ${c.id === category ? 'is-active' : ''}`}
              onClick={() => selectCategory(c.id)}
            >
              <span className="tw-cat-key">{i + 1}</span>
              <span className="tw-cat-icon">{c.icon}</span>
              <span className="tw-cat-text">
                <span className="tw-cat-label">{c.label}</span>
                <span className="tw-cat-sub">{c.sub}</span>
              </span>
            </button>
          ))}
          <div className="tw-tire-chip" title="Aktualny rozmiar opon">
            <Disc3 size={14} />
            {formatTireSize(tire)}
            {tuning.tireStretch && <em>naciąg</em>}
          </div>
        </nav>

        <section className="tw-rows" aria-label="Opcje">
          {rows.map((row, i) => {
            const value = rowValue(row, tuning);
            const r = rowRange(row);
            const stockValue = rowValue(row, DEFAULT_TUNING);
            const frac = (value - r.min) / (r.max - r.min || 1);
            const stockFrac = (stockValue - r.min) / (r.max - r.min || 1);
            const changed = value !== stockValue;
            const locked = lockReason(row, tuning);
            const color = row.type === 'choice' && !locked ? row.options[value].color : undefined;
            const shaking = shakeRow && shakeRow.key === row.key;
            let display: string;
            let hint: string;
            if (row.type === 'num') {
              display = row.format(value);
              hint = row.hint;
            } else if (row.type === 'toggle') {
              display = locked ? '—' : value ? 'TAK' : 'NIE';
              hint = locked ?? row.hint;
            } else if (row.type === 'text') {
              return (
                <div key={row.key} className={`tw-row ${i === activeRow ? 'is-active' : ''}`} onMouseEnter={() => setRowIdx(i)}>
                  <div className="tw-row-head">
                    <span className="tw-row-label">{row.label}</span>
                    <span className="tw-row-hint">Enter zapisuje, do {BANNER_TEXT_MAX} znaków</span>
                  </div>
                  <BannerTextInput
                    value={tuning.bannerText}
                    onCommit={(bannerText) => onChange(patchTuning(car.tuning, { bannerText }, car.id))}
                  />
                </div>
              );
            } else {
              const opt = row.options[value];
              display = locked ? '—' : opt.label;
              hint = locked ? locked : `${opt.hint}${opt.price ? ` · ${opt.price.toLocaleString('pl-PL')} zł` : ''}`;
            }
            return (
              <div
                key={`${row.key}-${shaking ? shakeRow.n : 0}`}
                className={`tw-row ${i === activeRow ? 'is-active' : ''} ${changed ? 'is-changed' : ''} ${shaking ? 'is-shaking' : ''} ${locked ? 'is-locked' : ''}`}
                onMouseEnter={() => setRowIdx(i)}
              >
                <div className="tw-row-head">
                  <span className="tw-row-label">{row.label}</span>
                  <span className="tw-row-hint">{hint}</span>
                </div>
                <div className="tw-row-ctrl">
                  <button type="button" className="tw-step" onClick={() => step(row, -1)} aria-label={`${row.label}: mniej`}>
                    <ChevronLeft size={16} />
                  </button>
                  <div
                    className="tw-track"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const f = (e.clientX - rect.left) / rect.width;
                      const raw = r.min + f * (r.max - r.min);
                      setValue(row, Math.round(raw / r.step) * r.step);
                    }}
                  >
                    {/* Fill runs from the factory mark to the current value */}
                    <div
                      className="tw-track-fill"
                      style={{
                        left: `${Math.min(frac, stockFrac) * 100}%`,
                        width: `${Math.abs(frac - stockFrac) * 100}%`,
                      }}
                    />
                    <div className="tw-track-stock" style={{ left: `${stockFrac * 100}%` }} title="Fabryka" />
                    {Math.round((r.max - r.min) / r.step) <= 8 &&
                      Array.from({ length: Math.round((r.max - r.min) / r.step) - 1 }).map((_, k, arr) => (
                        <div key={k} className="tw-track-tick" style={{ left: `${((k + 1) / (arr.length + 1)) * 100}%` }} />
                      ))}
                  </div>
                  <button type="button" className="tw-step" onClick={() => step(row, 1)} aria-label={`${row.label}: więcej`}>
                    <ChevronRight size={16} />
                  </button>
                  <span className={`tw-row-value ${display.length > 9 || color ? 'is-text' : ''}`}>
                    {color && <i className="tw-swatch" style={{ background: color }} />}
                    {display}
                  </span>
                </div>
              </div>
            );
          })}
          {category === 'suspension' && pokes && (
            <button type="button" className="tw-reset" onClick={fitToArches}>
              <MoveHorizontal size={14} /> Dopasuj do nadkoli
            </button>
          )}
          <button type="button" className="tw-reset" onClick={resetCategory}>
            <RotateCcw size={14} /> Przywróć fabryczne ({CATEGORIES.find((c) => c.id === category)?.label})
          </button>
          {(category === 'rims' || category === 'suspension' || category === 'tires') &&
            (['front', 'rear'] as const).map(
              (axle) =>
                fits[axle]?.warning && (
                  <p key={axle} className="tw-note">
                    {axle === 'front' ? 'Przód' : 'Tył'}: {fits[axle].warning.toLowerCase()}.
                  </p>
                )
            )}
          {isBroken && category === 'engine' && (
            <p className="tw-note">Trabant i tak nie odpala. Ale tuning zostanie na papierach.</p>
          )}
        </section>
      </div>

      <footer className="tw-stats">
        {stats.map((s) => {
          const delta = s.now - s.stock;
          const good = delta > 0.001;
          const bad = delta < -0.001;
          const finite = Number.isFinite(s.now);
          const barFrac = finite ? Math.min(1, s.now / s.max) : 0;
          const stockFrac = Math.min(1, s.stock / s.max);
          return (
            <div key={s.label} className="tw-stat">
              <div className="tw-stat-top">
                <span className="tw-stat-label">{s.label}</span>
                <span className={`tw-stat-val ${good ? 'is-good' : bad ? 'is-bad' : ''}`}>
                  {finite ? s.now.toFixed(s.digits) : '—'}
                  <small>{s.unit}</small>
                </span>
              </div>
              <div className="tw-stat-bar">
                <div className="tw-stat-stock" style={{ width: `${stockFrac * 100}%` }} />
                <div className={`tw-stat-now ${good ? 'is-good' : bad ? 'is-bad' : ''}`} style={{ width: `${barFrac * 100}%` }} />
              </div>
            </div>
          );
        })}
        <div className="tw-stat tw-character">
          <div className="tw-character-ends">
            <span>Grip</span>
            <em>{characterNote}</em>
            <span>Drift</span>
          </div>
          <div className="tw-character-bar" role="img" aria-label={`Charakter auta: ${Math.round(character * 100)}% w stronę driftu`}>
            <i style={{ left: `${character * 100}%` }} />
          </div>
        </div>
      </footer>

      <div className="tw-keys" aria-hidden>
        {padHints ? (
          <>
            <span><kbd>✚</kbd> opcja / zmiana</span>
            <span><kbd>LB</kbd><kbd>RB</kbd> kategoria</span>
            <span><kbd>X</kbd> fabryka</span>
            <span><kbd>B</kbd> zamknij</span>
          </>
        ) : (
          <>
            <span><kbd>↑</kbd><kbd>↓</kbd> opcja</span>
            <span><kbd>←</kbd><kbd>→</kbd> zmiana</span>
            <span><kbd>1</kbd>–<kbd>{categories.length}</kbd> / <kbd>Tab</kbd> kategoria</span>
            <span><kbd>⌫</kbd> fabryka</span>
            <span><kbd>Esc</kbd> zamknij</span>
          </>
        )}
      </div>

      {error && (
        <div key={error.n} className="tw-error" role="alert">
          {error.msg}
        </div>
      )}
    </div>
  );
};
