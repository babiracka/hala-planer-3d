import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  CornerUpRight,
  Download,
  FolderOpen,
  Link2,
  Lock,
  LockOpen,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { useConverters } from '../../economy/converters';
import { useWallet, zl } from '../../economy/wallet';
import { isTestCar } from '../../dealer/past';
import { isStolen } from '../../economy/theft';
import { isExamCar } from '../../licence/exam';
import { BOGDAN_CAR } from '../../mode/start';
import { shopPrice } from '../../mode/shop';
import { isHaliniarstwoOn } from '../../haliniarstwo/enabled';
import { canPlaceInProperty } from '../../haliniarstwo/prices';
import { MOTORSPORT_FLAGS } from '../../haliniarstwo/banners';
import { PROPERTY_KIND_LABEL } from '../../haliniarstwo/properties';
import type { BannerId } from '../../utils/bannerTextures';
import type { CustomFlagDesign } from '../../haliniarstwo/flagCreator';
import { GarageTab } from '../../haliniarstwo/GarageTab';
import {
  getCarKeyAccess,
  getGarageFlag,
  getHomeProperty,
  setCarKeyAccess,
  useHaliniarstwo,
  type BackpackItem,
  type CarKeyAccess,
} from '../../haliniarstwo/store';
import {
  CATALOG,
  HALL,
  isKartKind,
  isRackKind,
  isResizableKind,
  modelSize,
  shownLabel,
  sanitizeStretch,
  sideLimits,
  withSide,
  isWidthConfigurableKind,
  ObjectKind,
  RACK_SPECS,
  SceneObject,
  WIDTH_SPECS,
} from '../../types';
import { computeWallDistances, moveLimits } from '../../utils/geometry';
import type { AutosaveEntry } from '../../utils/autosave';
import { liftOfCar, type LiftOccupancy } from '../../utils/liftOccupancy';
import { tunedCarHeight } from '../../utils/carTuning';
import { FittingInspector, InstallationsPanel, RunInspector } from '../../installations/InstallationsPanel';
import { CATALOG_GROUPS } from '../../planner/catalog';
import { PalletRackInspector } from '../../planner/PalletRackInspector';
import { ObjectList } from '../../planner/ObjectList';
import { ListOrCosts } from '../../planner/CostPanel';
import { PowerInspector } from '../../planner/PowerInspector';
import { useIsMobile } from '../../utils/mobileControls';
import { LiftStatusCard } from './LiftStatusCard';
import { CarRepairButton } from './CarRepairButton';
import {
  CAR_TURN_RADIUS,
  computeCarTurningPath,
  sampleTurningPose,
  TurnDirection,
} from '../../utils/turningPath';
import { isNormalMode } from '../../mode/gameMode';
import { isOnSite } from '../../city/bounds';
import { PriceTag } from '../../mode/PriceTag';

type SidebarTab = 'inspector' | 'catalog' | 'backpack' | 'garage' | 'runs' | 'list' | 'storage';

const TABS: ReadonlyArray<[SidebarTab, string]> = isHaliniarstwoOn()
  ? [['inspector', 'Obiekt'], ['catalog', 'Kup'], ['backpack', 'Plecak'], ['garage', 'Garaż'], ['runs', 'Rury'], ['list', 'Lista'], ['storage', 'Zapis']]
  : [['inspector', 'Obiekt'], ['catalog', 'Dodaj'], ['runs', 'Rury'], ['list', 'Lista'], ['storage', 'Zapis']];
/** What nobody can claim: lent, rented or stolen */
const isOnlyLent = (o: SceneObject): boolean => o.id === BOGDAN_CAR || isKartKind(o.kind) || isStolen(o.id) || isTestCar(o.id) || isExamCar(o.id);

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  objects: SceneObject[];
  selectedId: string | null;
  onSelect: (id: string | null, more?: boolean) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onAddObject: (kind: ObjectKind) => void;
  onBuyCustomGarageFlag: (design: CustomFlagDesign) => void;
  onBuyMotorsportFlag: (bannerId: BannerId) => void;
  onSaveGarageFlag: (propertyId: string, design: CustomFlagDesign) => void;
  onPlaceBackpackItem: (item: BackpackItem) => void;
  onToast: (msg: string) => void;
  /** Alone in our own hall: a car without an owner may be taken over */
  canClaim: boolean;
  requestedTab?: { tab: SidebarTab; seq: number } | null;
  onDuplicateObject: (id: string) => void;
  onDeleteObject: (id: string) => void;
  liftCars: LiftOccupancy;
  onPlaceCarOnLift: (carId: string, preferredLiftId?: string) => void;
  showTurningPath: boolean;
  onToggleTurningPath: () => void;
  turnDirection: TurnDirection;
  onTurnDirectionChange: (dir: TurnDirection) => void;
  turnProgress: number;
  onTurnProgressChange: (p: number) => void;
  turnStraightDist: number;
  onTurnStraightDistChange: (d: number) => void;
  onSaveLocal: () => void;
  onLoadLocal: () => void;
  onResetDefault: () => void;
  onExportJson: () => void;
  onImportJson: (jsonText: string) => void;
  onCopyShareLink: () => void;
  autosaves: AutosaveEntry[];
  activeAutosaveRoom: string | null;
  onManualAutosave: () => void;
  onLoadAutosave: (id: string) => void;
  onDownloadAutosave: (id: string) => void;
}

/** The sliders of racks and the TV rebuild the model in that size, so these sides are no longer stretched */
const withoutStretch = (o: SceneObject, sides: number[]): Pick<SceneObject, 'stretch'> => ({
  stretch: o.stretch && sanitizeStretch(o.kind, o.stretch.map((v, i) => (sides.includes(i) ? 1 : v))),
});

/** Half-typed numbers ("-", "1.") stay in the field; the object moves once what is there makes sense */
const CoordInput: React.FC<{ value: number; min: number; max: number; step?: number; onValue: (v: number) => void }> = ({ value, min, max, step = 0.1, onValue }) => {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      value={text ?? value}
      onChange={(e) => {
        setText(e.target.value);
        const v = parseFloat(e.target.value);
        if (v >= min && v <= max) onValue(v);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      onBlur={() => {
        const v = parseFloat(text ?? '');
        if (!Number.isNaN(v)) onValue(Math.max(min, Math.min(max, v)));
        setText(null);
      }}
    />
  );
};

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  collapsed,
  onToggleCollapse,
  objects,
  selectedId,
  onSelect,
  onUpdateObject,
  onAddObject,
  onBuyCustomGarageFlag,
  onBuyMotorsportFlag,
  onSaveGarageFlag,
  onPlaceBackpackItem,
  onToast,
  canClaim,
  requestedTab,
  onDuplicateObject,
  onDeleteObject,
  liftCars,
  onPlaceCarOnLift,
  showTurningPath,
  onToggleTurningPath,
  turnDirection,
  onTurnDirectionChange,
  turnProgress,
  onTurnProgressChange,
  turnStraightDist,
  onTurnStraightDistChange,
  onSaveLocal,
  onLoadLocal,
  onResetDefault,
  onExportJson,
  onImportJson,
  onCopyShareLink,
  autosaves,
  activeAutosaveRoom,
  onManualAutosave,
  onLoadAutosave,
  onDownloadAutosave,
}) => {
  // On a big screen the catalogue lies along the bottom: planner/CatalogBar.tsx
  const isMobile = useIsMobile();
  const [tab, setTab] = useState<SidebarTab>('inspector');
  useEffect(() => {
    if (requestedTab) setTab(requestedTab.tab);
  }, [requestedTab]);
  const [expandedCarId, setExpandedCarId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wallet = useWallet();
  const converters = useConverters();
  const hali = useHaliniarstwo();
  const homeProp = getHomeProperty();

  const selectedObj = useMemo(
    () => objects.find((o) => o.id === selectedId) ?? null,
    [objects, selectedId]
  );

  const wallDists = useMemo(
    () => (selectedObj ? computeWallDistances(selectedObj) : null),
    [selectedObj]
  );

  const selectedCarRadius = useMemo(() => {
    if (!selectedObj || CATALOG[selectedObj.kind].category !== 'car') return null;
    return CAR_TURN_RADIUS[selectedObj.kind] ?? 5.0;
  }, [selectedObj]);

  // Only run expensive 48-step SAT turning-path simulation when the user actually enabled it!
  const selectedCarPath = useMemo(() => {
    if (!showTurningPath || !selectedObj || CATALOG[selectedObj.kind].category !== 'car') {
      return null;
    }
    return computeCarTurningPath(selectedObj, objects, turnDirection, turnStraightDist);
  }, [showTurningPath, selectedObj, objects, turnDirection, turnStraightDist]);

  const activeTurnPose = useMemo(
    () => (selectedCarPath ? sampleTurningPose(selectedCarPath, turnProgress) : null),
    [selectedCarPath, turnProgress]
  );

  // The selected lift, else the one under the selected car, else the first
  const shownLift = useMemo(() => {
    const lifts = objects.filter((o) => o.kind === 'ravaglioli_kps32');
    const underCar = selectedId && liftOfCar(liftCars, selectedId);
    return lifts.find((o) => o.id === selectedId) ?? lifts.find((o) => o.id === underCar) ?? lifts[0] ?? null;
  }, [objects, liftCars, selectedId]);

  const carOnLift = useMemo(
    () => (shownLift && objects.find((o) => o.id === liftCars.get(shownLift.id))) || null,
    [shownLift, objects, liftCars]
  );

  const cars = useMemo(
    () => objects.filter((o) => CATALOG[o.kind].category === 'car'),
    [objects]
  );

  // Offered: the selected car (any free lift will do), else for an empty lift the tallest one (a ceiling test)
  const liftPlacement = useMemo(() => {
    if (!shownLift) return null;
    if (selectedObj && CATALOG[selectedObj.kind].category === 'car') {
      if (liftOfCar(liftCars, selectedObj.id)) return null;
      return { carId: selectedObj.id, label: 'Wstaw to auto na podnośnik' };
    }
    if (carOnLift) return null;
    const tallest = cars.filter((c) => !liftOfCar(liftCars, c.id)).sort((a, b) => CATALOG[b.kind].height - CATALOG[a.kind].height)[0];
    return { carId: tallest?.id ?? null, label: 'Wstaw auto na podnośnik' };
  }, [shownLift, carOnLift, selectedObj, cars, liftCars]);

  const size = selectedObj && modelSize(selectedObj);
  const deg = selectedObj
    ? Math.round((((selectedObj.rotationY * 180) / Math.PI) % 360 + 360) % 360)
    : 0;

  const setRotationDeg = (newDeg: number) => {
    if (!selectedObj) return;
    const norm = ((newDeg % 360) + 360) % 360;
    onUpdateObject(selectedObj.id, { rotationY: (norm * Math.PI) / 180 });
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const formatDist = (d: number) => `${d.toFixed(2)} m`;
  const distClass = (d: number) =>
    d < 0 ? 'dist-danger' : d < 0.35 ? 'dist-warn' : 'dist-ok';

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <button
        className="sidebar-collapse-btn"
        onClick={onToggleCollapse}
        title={collapsed ? 'Rozwiń panel boczny' : 'Zwiń panel boczny'}
      >
        {collapsed ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
      </button>

      {!collapsed && (
        <div className="sidebar-inner">
          {/* Tabs */}
          <nav className="sidebar-tabs">
            {TABS.filter(([id]) => id !== 'catalog' || isMobile || isHaliniarstwoOn()).map(([id, label]) => (
              <button key={id} type="button" className={`tab-btn ${tab === id ? 'active' : ''}`} aria-pressed={tab === id} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </nav>

          <div className="sidebar-body">
            {/* === TAB 1: INSPECTOR & LIFT STATUS === */}
            {tab === 'inspector' && (
              <>
                {/* Selected Object Inspector */}
                {selectedObj && wallDists ? (
                  <section className="panel-card">
                    <div className="card-header">
                      <div className="card-title">
                        <span>{shownLabel(selectedObj)}</span>
                      </div>
                      <div className="card-actions">
                        {!isNormalMode() && <button
                          className="icon-btn"
                          title="Duplikuj (Ctrl+D)"
                          onClick={() => onDuplicateObject(selectedObj.id)}
                        >
                          <Copy size={14} />
                        </button>}
                        {selectedObj.kind !== 'rent' && (
                          <button
                            className="icon-btn"
                            title={selectedObj.locked ? 'Odblokuj (L)' : 'Zablokuj w miejscu (L)'}
                            aria-pressed={Boolean(selectedObj.locked)}
                            onClick={() => onUpdateObject(selectedObj.id, { locked: selectedObj.locked ? undefined : true })}
                          >
                            {selectedObj.locked ? <Lock size={14} /> : <LockOpen size={14} />}
                          </button>
                        )}
                        <button
                          className="icon-btn danger"
                          title="Usuń obiekt (Delete)"
                          onClick={() => onDeleteObject(selectedObj.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {selectedObj.locked && <p className="storage-note">Zablokowane: nie da się przesunąć, obrócić ani usunąć, dopóki nie klikniesz kłódki.</p>}
                    {selectedObj.run && <RunInspector obj={selectedObj} run={selectedObj.run} onUpdate={onUpdateObject} />}
                    {selectedObj.fitting && <FittingInspector obj={selectedObj} fitting={selectedObj.fitting} onUpdate={onUpdateObject} />}
                    {size && selectedObj.kind !== 'installation' && <div className="obj-meta">
                      {(CATALOG[selectedObj.kind].category === 'equipment' ? size : [size[1], size[0], size[2]]).map((v) => v.toFixed(2)).join(' × ')} m
                      {isRackKind(selectedObj.kind)
                        ? `, półki: ${selectedObj.shelfLevels ?? RACK_SPECS.DEFAULT_LEVELS}`
                        : ''}
                      {CATALOG[selectedObj.kind].doorSwing
                        ? `, drzwi +${CATALOG[selectedObj.kind].doorSwing!.toFixed(1)} m z każdej strony`
                        : ''}
                    </div>}

                    {size && isResizableKind(selectedObj.kind) && (
                      <>
                        <div className="coord-grid size-grid">
                          {['Szerokość, m', 'Głębokość, m', 'Wysokość, m'].map((name, side) => {
                            const [min, max] = sideLimits(selectedObj, side);
                            return (
                              <label key={name}>
                                <span>{name}</span>
                                <CoordInput
                                  key={selectedObj.id}
                                  value={Math.round(size[side] * 100) / 100}
                                  min={min}
                                  max={max}
                                  step={0.05}
                                  onValue={(v) => onUpdateObject(selectedObj.id, withSide(selectedObj, side, v))}
                                />
                              </label>
                            );
                          })}
                        </div>
                        {selectedObj.stretch && (
                          <button className="btn-secondary size-reset" onClick={() => onUpdateObject(selectedObj.id, { stretch: undefined })}>
                            Przywróć wymiary fabryczne
                          </button>
                        )}
                      </>
                    )}

                    {/* Configurable width for storage racks & workbenches */}
                    {isWidthConfigurableKind(selectedObj.kind) && (() => {
                      const isTv = selectedObj.kind === 'wall_tv';
                      const curW = modelSize(selectedObj)[0];
                      const setW = (customWidth: number) => onUpdateObject(selectedObj.id, { customWidth, ...withoutStretch(selectedObj, isTv ? [0, 2] : [0]) });
                      return (
                        <div className="rotation-block" style={{ marginBottom: 10 }}>
                          <div className="rot-header">
                            <span>{isTv ? `Telewizor ${Math.round((curW * 100) / 2.214)} cali, szerokość` : `Szerokość ${selectedObj.kind === 'workbench' ? 'stołu' : 'regału'}`}</span>
                            <strong>{curW.toFixed(2)} m</strong>
                          </div>
                          <input
                            type="range"
                            min={WIDTH_SPECS.MIN_WIDTH}
                            max={isTv ? 1.9 : WIDTH_SPECS.MAX_WIDTH}
                            step={isTv ? 0.01 : 0.1}
                            value={curW}
                            onChange={(e) =>
                              setW(Math.round(parseFloat(e.target.value) * 100) / 100)
                            }
                          />
                          <div className="rot-presets">
                            {(isTv ? [0.95, 1.22, 1.45, 1.67, 1.88] : [1.2, 1.6, 2.0, 2.4, 3.0]).map((w) => (
                              <button
                                key={w}
                                className={Math.abs(curW - w) < 0.05 ? 'active' : ''}
                                onClick={() => setW(w)}
                              >
                                {isTv ? `${Math.round((w * 100) / 2.214)}″` : `${w.toFixed(1)} m`}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* RGB Light color picker for Corner LED Lamp & accent color for JDM Poster */}
                    {(selectedObj.kind === 'corner_led_lamp' || selectedObj.kind === 'jdm_poster') && (() => {
                      const curColor = selectedObj.color ?? CATALOG[selectedObj.kind].defaultColor;
                      const isLamp = selectedObj.kind === 'corner_led_lamp';
                      const swatches: Array<{ label: string; hex: string }> = [
                        { label: 'Ciepły', hex: '#ffbe76' },
                        { label: 'Amber', hex: '#ff6b35' },
                        { label: 'Neon róż', hex: '#ff2e97' },
                        { label: 'Fiolet', hex: '#a855f7' },
                        { label: 'Cyjan', hex: '#00e5ff' },
                        { label: 'Czerwień', hex: '#ef4444' },
                        { label: 'Zieleń', hex: '#22c55e' },
                      ];
                      return (
                        <div className="rotation-block" style={{ marginBottom: 10 }}>
                          <div className="rot-header">
                            <span>{isLamp ? 'Kolor światła' : 'Kolor plakatu'}</span>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                              <span>Inny</span>
                              <input
                                type="color"
                                value={curColor}
                                onChange={(e) => onUpdateObject(selectedObj.id, { color: e.target.value })}
                                style={{
                                  width: 24,
                                  height: 20,
                                  border: 'none',
                                  background: 'transparent',
                                  cursor: 'pointer',
                                  padding: 0,
                                }}
                              />
                            </label>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                            {swatches.map((sw) => (
                              <button
                                key={sw.hex}
                                type="button"
                                title={sw.label}
                                onClick={() => onUpdateObject(selectedObj.id, { color: sw.hex })}
                                style={{
                                  width: 24,
                                  height: 24,
                                  borderRadius: 6,
                                  background: sw.hex,
                                  border: curColor.toLowerCase() === sw.hex.toLowerCase()
                                    ? '2px solid #ffffff'
                                    : '1px solid rgba(255,255,255,0.28)',
                                  cursor: 'pointer',
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {selectedObj.kind === 'pallet_rack' && <PalletRackInspector obj={selectedObj} onUpdate={onUpdateObject} />}

                    {/* Configurable height (up to 3.2 m) & shelf levels for storage racks */}
                    {isRackKind(selectedObj.kind) && (() => {
                      const rackHeight = modelSize(selectedObj)[2];
                      const setH = (customHeight: number) => onUpdateObject(selectedObj.id, { customHeight, ...withoutStretch(selectedObj, [2]) });
                      const rackLevels = selectedObj.shelfLevels ?? RACK_SPECS.DEFAULT_LEVELS;
                      const levelGapCm =
                        rackLevels > 1
                          ? Math.round(((Math.max(0.35, rackHeight - 0.32)) / (rackLevels - 1)) * 100)
                          : Math.round(rackHeight * 100);
                      const ceilingGapCm = Math.round((HALL.HEIGHT - rackHeight) * 100);
                      return (
                        <div className="rotation-block" style={{ marginBottom: 10 }}>
                          <div className="rot-header">
                            <span>Wysokość regału</span>
                            <strong>
                              {rackHeight.toFixed(2)} m{' '}
                              <span style={{ fontWeight: 400, opacity: 0.72 }}>
                                (do sufitu {ceilingGapCm} cm)
                              </span>
                            </strong>
                          </div>
                          <input
                            type="range"
                            min={RACK_SPECS.MIN_HEIGHT}
                            max={RACK_SPECS.MAX_HEIGHT}
                            step={0.1}
                            value={rackHeight}
                            onChange={(e) =>
                              setH(Math.round(parseFloat(e.target.value) * 100) / 100)
                            }
                          />
                          <div className="rot-presets" style={{ marginBottom: 10 }}>
                            {[1.8, 2.2, 2.6, 3.0, 3.2].map((h) => (
                              <button
                                key={h}
                                className={Math.abs(rackHeight - h) < 0.05 ? 'active' : ''}
                                onClick={() => setH(h)}
                              >
                                {h.toFixed(1)} m
                              </button>
                            ))}
                          </div>

                          <div className="rot-header">
                            <span>Liczba półek</span>
                            <strong>
                              {rackLevels}{' '}
                              <span style={{ fontWeight: 400, opacity: 0.72 }}>
                                (co {levelGapCm} cm)
                              </span>
                            </strong>
                          </div>
                          <input
                            type="range"
                            min={RACK_SPECS.MIN_LEVELS}
                            max={RACK_SPECS.MAX_LEVELS}
                            step={1}
                            value={rackLevels}
                            onChange={(e) =>
                              onUpdateObject(selectedObj.id, {
                                shelfLevels: parseInt(e.target.value, 10),
                              })
                            }
                          />
                          <div className="rot-presets">
                            {[2, 3, 4, 5, 6, 7, 8].map((lvl) => (
                              <button
                                key={lvl}
                                className={rackLevels === lvl ? 'active' : ''}
                                onClick={() => onUpdateObject(selectedObj.id, { shelfLevels: lvl })}
                              >
                                {lvl}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {CATALOG[selectedObj.kind].category === 'car' && <CarRepairButton carId={selectedObj.id} />}

                    <PowerInspector obj={selectedObj} objects={objects} onUpdate={onUpdateObject} />

                    {/* Numeric X / Z / Rotation controls */}
                    <div className="coord-grid">
                      <label>
                        <span>X, metry</span>
                        <CoordInput
                          key={selectedObj.id}
                          value={selectedObj.x}
                          min={moveLimits(selectedObj).X_MIN}
                          max={moveLimits(selectedObj).X_MAX}
                          onValue={(x) => onUpdateObject(selectedObj.id, { x })}
                        />
                      </label>
                      <label>
                        <span>Z, metry</span>
                        <CoordInput
                          key={selectedObj.id}
                          value={selectedObj.z}
                          min={moveLimits(selectedObj).Z_MIN}
                          max={moveLimits(selectedObj).Z_MAX}
                          onValue={(z) => onUpdateObject(selectedObj.id, { z })}
                        />
                      </label>
                    </div>

                    <div className="rotation-block">
                      <div className="rot-header">
                        <span>Obrót</span>
                        <strong>{deg}°</strong>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={359}
                        step={1}
                        value={deg}
                        onChange={(e) => setRotationDeg(parseInt(e.target.value, 10))}
                      />
                      <div className="rot-presets">
                        <button onClick={() => setRotationDeg(deg - 90)}>-90°</button>
                        <button onClick={() => setRotationDeg(deg - 15)}>-15°</button>
                        <button onClick={() => setRotationDeg(0)}>0°</button>
                        <button onClick={() => setRotationDeg(deg + 15)}>+15°</button>
                        <button onClick={() => setRotationDeg(deg + 90)}>+90°</button>
                      </div>
                    </div>

                    {/* Turning / Exit Path Controls (for any selected car) */}
                    {selectedCarRadius !== null && (
                      <div className="turning-path-section">
                        <label className="turning-toggle-row" htmlFor="turning-path-toggle">
                          <input
                            id="turning-path-toggle"
                            type="checkbox"
                            checked={showTurningPath}
                            onChange={onToggleTurningPath}
                          />
                          <span>Tor wyjazdu (promień skrętu {selectedCarRadius.toFixed(1)} m)</span>
                        </label>

                        {showTurningPath && selectedCarPath && (
                          <>
                            <div className="btn-row">
                              <button
                                className={`btn-secondary ${turnDirection === 'left' ? 'active' : ''}`}
                                onClick={() => onTurnDirectionChange('left')}
                              >
                                <CornerUpLeft size={13} />
                                <span>W lewo</span>
                              </button>
                              <button
                                className={`btn-secondary ${turnDirection === 'right' ? 'active' : ''}`}
                                onClick={() => onTurnDirectionChange('right')}
                              >
                                <CornerUpRight size={13} />
                                <span>W prawo</span>
                              </button>
                            </div>

                            <div className="slider-row">
                              <div className="rot-header">
                                <label htmlFor="turn-progress-slider">Miejsce na torze</label>
                                <strong>{Math.round(turnProgress * 100)}%</strong>
                              </div>
                              <input
                                id="turn-progress-slider"
                                type="range"
                                min={0}
                                max={1}
                                step={0.01}
                                value={turnProgress}
                                onChange={(e) => onTurnProgressChange(parseFloat(e.target.value))}
                              />
                            </div>

                            <div className="slider-row">
                              <div className="rot-header">
                                <label htmlFor="turn-straight-slider">Prosto przed skrętem</label>
                                <strong>{turnStraightDist.toFixed(1)} m</strong>
                              </div>
                              <input
                                id="turn-straight-slider"
                                type="range"
                                min={0.4}
                                max={3.2}
                                step={0.1}
                                value={turnStraightDist}
                                onChange={(e) => onTurnStraightDistChange(parseFloat(e.target.value))}
                              />
                            </div>

                            <div
                              className={`clearance-box ${
                                selectedCarPath.hasWallCollision || selectedCarPath.hasCarCollision
                                  ? 'danger'
                                  : 'safe'
                              }`}
                            >
                              <div className="clearance-metric">
                                {selectedCarPath.hasWallCollision || selectedCarPath.hasCarCollision ? (
                                  <AlertTriangle size={14} />
                                ) : (
                                  <CheckCircle2 size={14} />
                                )}
                                <span>
                                  {activeTurnPose &&
                                  turnProgress > 0 &&
                                  (activeTurnPose.wallCollision || activeTurnPose.carCollision)
                                    ? `Kolizja w pozycji ${Math.round(turnProgress * 100)}% (${
                                        activeTurnPose.wallCollision ? 'ściana' : 'inne auto'
                                      })!`
                                    : selectedCarPath.hasWallCollision && selectedCarPath.hasCarCollision
                                      ? 'Zahaczysz o ścianę i inne auto'
                                      : selectedCarPath.hasWallCollision
                                        ? 'Zahaczysz o ścianę. Wydłuż odcinek prosty'
                                        : selectedCarPath.hasCarCollision
                                          ? 'Zahaczysz o sąsiednie auto'
                                          : 'Wyjedziesz bez kolizji'}
                                </span>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Exact distances from nearest walls. Named as on the plan from above: there -X is up and +Z is on the left */}
                    {/* Measured to the walls of the main hall: nonsense at a place in the city */}
                    {selectedObj.kind !== 'installation' && isOnSite(selectedObj.x, selectedObj.z) && <div className="wall-dist-section">
                      <div className="wall-dist-title">Odległość od ścian</div>
                      <div className="wall-dist-grid">
                        <div className={`dist-cell ${distClass(wallDists.bottom)}`}>
                          <span>Lewa</span>
                          <strong>{formatDist(wallDists.bottom)}</strong>
                        </div>
                        <div className={`dist-cell ${distClass(wallDists.top)}`}>
                          <span>Prawa</span>
                          <strong>{formatDist(wallDists.top)}</strong>
                        </div>
                        <div className={`dist-cell ${distClass(wallDists.left)}`}>
                          <span>Górna</span>
                          <strong>{formatDist(wallDists.left)}</strong>
                        </div>
                        <div className={`dist-cell ${distClass(wallDists.right)}`}>
                          <span>Dolna</span>
                          <strong>{formatDist(wallDists.right)}</strong>
                        </div>
                      </div>
                    </div>}
                  </section>
                ) : (
                  <section className="panel-card empty-hint">
                    Kliknij auto albo mebel w hali, żeby je przesunąć lub obrócić.
                  </section>
                )}

                {/* About the lift only when it may matter */}
                {(!selectedObj || selectedObj.kind === 'ravaglioli_kps32' || CATALOG[selectedObj.kind].category === 'car') && (
                  <LiftStatusCard
                    lift={shownLift}
                    carOnLift={carOnLift}
                    placeCar={liftPlacement}
                    onPlaceCarOnLift={(carId) => onPlaceCarOnLift(carId, shownLift?.id)}
                  />
                )}
              </>
            )}

            {/* === TAB 2: BUY OBJECTS CATALOG === */}
            {tab === 'catalog' && (
              <div className="catalog-wrap">
                {isHaliniarstwoOn() && homeProp.kind !== 'parking' && (() => {
                  const customFlag = getGarageFlag(homeProp.id);
                  if (!customFlag) return null;
                  const price = shopPrice('halina_banner');
                  return (
                    <section className="panel-card">
                      <h3 className="card-title mb-2">Flaga Twojego garażu</h3>
                      <div className="catalog-list">
                        <button
                          className="catalog-item"
                          onClick={() => onBuyCustomGarageFlag(customFlag)}
                        >
                          <span
                            className="color-swatch"
                            style={{ backgroundColor: customFlag.bgColor, border: `2px solid ${customFlag.textColor}` }}
                          />
                          <div className="catalog-info">
                            <div className="catalog-name">Flaga: {customFlag.text || 'HALA'}</div>
                            <div className="catalog-desc">Własna flaga Twojej ekipy — dostępna dla wynajmujących ten garaż</div>
                          </div>
                          <span className="catalog-price-tag">
                            {wallet.on ? zl(price) : '0 zł'}
                          </span>
                          <Plus size={15} className="catalog-plus" />
                        </button>
                      </div>
                    </section>
                  );
                })()}
                {isHaliniarstwoOn() && <section className="panel-card">
                  <h3 className="card-title mb-2">Flagi motoryzacyjne (JDM / Drift)</h3>
                  <div className="catalog-list">
                    {MOTORSPORT_FLAGS.map((flag) => {
                      const price = shopPrice('halina_banner');
                      return (
                        <button
                          key={flag.id}
                          className="catalog-item"
                          onClick={() => onBuyMotorsportFlag(flag.id)}
                        >
                          <span
                            className="color-swatch"
                            style={{ backgroundColor: flag.accent }}
                          />
                          <div className="catalog-info">
                            <div className="catalog-name">{flag.name}</div>
                            <div className="catalog-desc">Flaga na ścianę hali/garażu (można też ukraść w innych halach)</div>
                          </div>
                          <span className="catalog-price-tag">
                            {wallet.on ? zl(price) : '0 zł'}
                          </span>
                          <Plus size={15} className="catalog-plus" />
                        </button>
                      );
                    })}
                  </div>
                </section>}
                {CATALOG_GROUPS.map((group) => (
                  <section key={group.title} className="panel-card">
                    <h3 className="card-title mb-2">{group.title}</h3>
                    <div className="catalog-list">
                      {group.kinds.map((kind) => {
                        const item = CATALOG[kind];
                        return (
                          <button
                            key={kind}
                            className="catalog-item"
                            onClick={() => {
                              onAddObject(kind);
                              if (!isHaliniarstwoOn()) setTab('inspector');
                            }}
                          >
                            <span
                              className="color-swatch"
                              style={{ backgroundColor: item.defaultColor }}
                            />
                            <div className="catalog-info">
                              <div className="catalog-name">{item.name}</div>
                              <div className="catalog-desc"><PriceTag kind={kind} fallback={item.description} /></div>
                            </div>
                            <Plus size={15} className="catalog-plus" />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {/* === DUCTS, PIPES AND CABLES === */}
            {tab === 'runs' && (
              <InstallationsPanel
                objects={objects}
                onSelect={(id) => {
                  onSelect(id);
                  setTab('inspector');
                }}
              />
            )}

            {/* === TAB 3: BACKPACK (PLECAK) === */}
            {tab === 'backpack' && isHaliniarstwoOn() && (
              <div className="backpack-section">
                <section className="panel-card">
                  <h3 className="card-title mb-2">Katalizatory</h3>
                  <div className="backpack-card">
                    <div className="backpack-card-row">
                      <span>Wycięte katalizatory: <strong>{converters.count} szt.</strong></span>
                      <span className="catalog-price-tag">{zl(converters.worth)}</span>
                    </div>
                  </div>
                </section>

                <section className="panel-card">
                  <h3 className="card-title mb-2">
                    Skradzione flagi ({hali.backpackItems.filter((i) => i.stolen).length}/1)
                  </h3>
                  {hali.backpackItems.filter((i) => i.stolen).length === 0 ? (
                    <div className="empty-hint">
                      Brak skradzionych flag. Odwiedź cudzy garaż i kliknij „Ukradnij flagę”!
                    </div>
                  ) : (
                    hali.backpackItems
                      .filter((i) => i.stolen)
                      .map((item) => {
                        const check = canPlaceInProperty(item.kind, homeProp.kind);
                        return (
                          <div key={item.id} className="backpack-card">
                            <div className="backpack-card-row">
                              <strong>{item.label}</strong>
                              <button
                                type="button"
                                className="btn-secondary"
                                disabled={!check.ok}
                                title={check.reason}
                                onClick={() => {
                                  onPlaceBackpackItem(item);
                                  setTab('inspector');
                                }}
                              >
                                Postaw
                              </button>
                            </div>
                            {!check.ok && <small style={{ color: '#fca5a5' }}>{check.reason}</small>}
                          </div>
                        );
                      })
                  )}
                </section>

                <section className="panel-card">
                  <h3 className="card-title mb-2">
                    Kupione graty ({hali.backpackItems.filter((i) => !i.stolen).length})
                  </h3>
                  <small style={{ color: '#94a3b8', display: 'block', marginBottom: 6 }}>
                    Przypisana miejscówka: <b>{homeProp.name}</b> ({PROPERTY_KIND_LABEL[homeProp.kind]})
                  </small>
                  {hali.backpackItems.filter((i) => !i.stolen).length === 0 ? (
                    <div className="empty-hint">
                      Pusto — kup meble, flagi lub podnośnik w zakładce „Kup”.
                    </div>
                  ) : (
                    hali.backpackItems
                      .filter((i) => !i.stolen)
                      .map((item) => {
                        const check = canPlaceInProperty(item.kind, homeProp.kind);
                        return (
                          <div key={item.id} className="backpack-card">
                            <div className="backpack-card-row">
                              <span>{item.label}</span>
                              <button
                                type="button"
                                className="btn-secondary"
                                disabled={!check.ok}
                                title={check.reason}
                                onClick={() => {
                                  onPlaceBackpackItem(item);
                                  setTab('inspector');
                                }}
                              >
                                Postaw
                              </button>
                            </div>
                            {!check.ok && <small style={{ color: '#fca5a5' }}>{check.reason}</small>}
                          </div>
                        );
                      })
                  )}
                </section>

                <section className="panel-card">
                  <h3 className="card-title mb-2">Twoje auta i wspólne fury z hali</h3>
                  {objects
                    .filter(
                      (o) =>
                        CATALOG[o.kind]?.category === 'car' &&
                        (o.ownerId === hali.playerId || (!o.ownerId && !isOnlyLent(o) && (canClaim || hali.ownedCarIds.includes(o.id)))),
                    )
                    .map((car) => {
                      const expanded = expandedCarId === car.id;
                      const isLegacyShared = !car.ownerId && !hali.ownedCarIds.includes(car.id);
                      const keyAccess = getCarKeyAccess(car);
                      return (
                        <div key={car.id} className="backpack-card">
                          <div className="backpack-card-row">
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ flex: 1, justifyContent: 'space-between' }}
                              onClick={() => {
                                setExpandedCarId(expanded ? null : car.id);
                                onSelect(car.id);
                              }}
                            >
                              <span>{car.label}</span>
                              <small style={{ opacity: 0.75 }}>
                                {isLegacyShared
                                  ? '🤝 Wspólne'
                                  : keyAccess === 'owner'
                                    ? '🔒 Tylko ja'
                                    : keyAccess === 'crew'
                                      ? '🔑 Ekipa'
                                      : '🌐 Każdy'}
                              </small>
                            </button>
                          </div>
                          {expanded && (
                            <div className="backpack-car-controls">
                              {isLegacyShared && (
                                <small style={{ color: '#94a3b8' }}>
                                  Stare wspólne auto — każdy może wsiąść, dopóki ktoś nie przejmie go na siebie.
                                </small>
                              )}
                              <label>
                                <small>Nazwa auta:</small>
                                <input
                                  type="text"
                                  maxLength={48}
                                  value={car.label}
                                  onChange={(e) => onUpdateObject(car.id, { label: e.target.value })}
                                />
                              </label>
                              <label>
                                <small>Kto ma kluczyki:</small>
                                <select
                                  value={keyAccess}
                                  onChange={(e) => {
                                    const next = e.target.value as CarKeyAccess;
                                    setCarKeyAccess(car.id, next);
                                    onUpdateObject(car.id, {
                                      ownerId: car.ownerId ?? hali.playerId,
                                      keyAccess: next,
                                      propertyId: hali.homePropertyId,
                                    });
                                  }}
                                >
                                  <option value="owner">Tylko ja (zamknięte)</option>
                                  <option value="crew">Ekipa z hali</option>
                                  <option value="all">Wszyscy gracze (wspólne)</option>
                                </select>
                              </label>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </section>
              </div>
            )}

            {/* === TAB 4: RENTED GARAGE & FLAG CREATOR === */}
            {tab === 'garage' && isHaliniarstwoOn() && (
              <GarageTab onSaveGarageFlag={onSaveGarageFlag} onToast={onToast} />
            )}

            {/* === TAB 5: PLACED OBJECTS LIST === */}
            {tab === 'list' && (
              <ListOrCosts
                objects={objects}
                onUpdate={onUpdateObject}
                onSelect={(id) => {
                  onSelect(id);
                  setTab('inspector');
                }}
              >
                <ObjectList
                  objects={objects}
                  selectedId={selectedId}
                  onSelect={(id, more) => {
                    onSelect(id, more);
                    if (!more) setTab('inspector');
                  }}
                  onDelete={onDeleteObject}
                />
              </ListOrCosts>
            )}

            {/* === TAB 4: SAVE / LOAD JSON & LOCALSTORAGE === */}
            {tab === 'storage' && (
              <>
                <section className="panel-card">
                  <h3 className="card-title mb-2">Układ hali</h3>
                  <p className="storage-note">{isNormalMode() ? 'W trybie normalnym twoja hala zapisuje się sama.' : 'Auta z lakierem, tuningiem i miejscem oraz wszystkie meble.'}</p>
                  <div className="storage-actions">
                    {!isNormalMode() && <div className="btn-row">
                      <button className="btn-primary" onClick={onSaveLocal}>
                        <Save size={15} />
                        <span>Zapisz</span>
                      </button>
                      <button className="btn-secondary" onClick={onLoadLocal}>
                        <FolderOpen size={15} />
                        <span>Wczytaj</span>
                      </button>
                    </div>}
                    <button className="btn-secondary" onClick={onCopyShareLink}>
                      <Link2 size={15} />
                      <span>Kopiuj link do układu</span>
                    </button>
                    <div className="btn-row">
                      <button className="btn-secondary" onClick={onExportJson}>
                        <Download size={15} />
                        <span>Do pliku</span>
                      </button>
                      {!isNormalMode() && <button className="btn-secondary" onClick={() => fileInputRef.current?.click()}>
                        <Upload size={15} />
                        <span>Z pliku</span>
                      </button>}
                    </div>
                    {!isNormalMode() && <button className="btn-danger-outline" onClick={onResetDefault}>
                      <RotateCcw size={15} />
                      <span>Przywróć układ domyślny</span>
                    </button>}
                  </div>
                </section>

                {!isNormalMode() && <section className="panel-card">
                  <h3 className="card-title mb-2">Migawki</h3>
                  <p className="storage-note">
                    {activeAutosaveRoom ? `Pokój ${activeAutosaveRoom} zapisuje się sam co 2 minuty.` : 'Układ zapisuje się sam co 5 minut.'} Zostaje 10 ostatnich.
                  </p>
                  <button className="btn-secondary full" onClick={onManualAutosave}>
                    <Save size={15} />
                    <span>Zapisz migawkę teraz</span>
                  </button>
                  <div className="snapshot-list">
                    {autosaves.map((entry) => (
                      <div key={entry.id} className="snapshot-row">
                        <span title={entry.name}>{entry.name}</span>
                        <button className="btn-secondary small" onClick={() => onLoadAutosave(entry.id)}>Wczytaj</button>
                        <button className="icon-btn" onClick={() => onDownloadAutosave(entry.id)} title="Pobierz jako plik" aria-label="Pobierz jako plik">
                          <Download size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>}
              </>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleFileImport}
          />
        </div>
      )}
    </aside>
  );
});
