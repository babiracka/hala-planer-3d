import { MOD_CAR_KINDS } from '../../data/modCars';
import { PACK_CAR_KINDS } from '../../data/packCars';
import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  CornerUpRight,
  Download,
  FolderOpen,
  Link2,
  List,
  Move,
  Navigation,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  Sliders,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  CATALOG,
  HALL,
  isRackKind,
  isWidthConfigurableKind,
  ObjectKind,
  RACK_SPECS,
  SceneObject,
  TransformMode,
  WIDTH_SPECS,
} from '../../types';
import { computeWallDistances, moveLimits } from '../../utils/geometry';
import type { AutosaveEntry } from '../../utils/autosave';
import { liftOfCar, type LiftOccupancy } from '../../utils/liftOccupancy';
import { tunedCarHeight } from '../../utils/carTuning';
import { LiftStatusCard } from './LiftStatusCard';
import { CarRepairButton } from './CarRepairButton';
import {
  CAR_TURN_RADIUS,
  computeCarTurningPath,
  sampleTurningPose,
  TurnDirection,
} from '../../utils/turningPath';

type SidebarTab = 'inspector' | 'catalog' | 'list' | 'storage';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  objects: SceneObject[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onUpdateObject: (id: string, patch: Partial<SceneObject>) => void;
  onAddObject: (kind: ObjectKind) => void;
  onDuplicateObject: (id: string) => void;
  onDeleteObject: (id: string) => void;
  transformMode: TransformMode;
  onTransformModeChange: (mode: TransformMode) => void;
  liftCars: LiftOccupancy;
  onPlaceCarOnLift: (carId: string, preferredLiftId?: string) => void;
  onDriveCar: (carId: string) => void;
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
  statusMessage: string | null;
}

const CATALOG_GROUPS: Array<{ title: string; kinds: ObjectKind[] }> = [
  {
    title: 'Samochody (skala 1:1)',
    kinds: [
      'mazda_mx5_nb',
      'mazda_mx5_na_stock',
      'mazda_mx5_na',
      'bmw_e46_coupe',
      'bmw_e46_compact',
      'subaru_forester_mk2',
      'nissan_cube',
      'bmw_f11_laweta',
      'trabant',
      'mini_cooper_2000',
      'range_rover_p38',
      'mazda_rx7_fc',
      'nissan_300zx',
      'mazda_929_hb',
      'lexus_is200',
      'honda_nsx',
    ],
  },
  { title: 'Gokarty', kinds: ['gokart_rental', 'gokart_racing'] },
  { title: 'Klasyki i sportowe', kinds: MOD_CAR_KINDS },
  { title: 'Samochody z paczki 2real', kinds: PACK_CAR_KINDS },
  {
    title: 'Podnośnik',
    kinds: ['ravaglioli_kps32'],
  },
  {
    title: 'Dekoracje i klimat (Cozy)',
    kinds: ['jdm_poster', 'halina_banner', 'wheel_wall_display', 'potted_plant', 'corner_led_lamp'],
  },
  {
    title: 'Wyposażenie warsztatowe i biurowe',
    kinds: [
      'rubber_mat',
      'office_desk',
      'bhp_lockers',
      'sofa',
      'armchair',
      'wheel_coffee_table',
      'halina_tv_station',
      'workbench',
      'tool_cabinet',
      'engine_crane',
      'engine_stand',
      'workshop_heater',
      'tire_rack',
      'tire_rack_tv',
      'parts_rack_bay',
      'milling_machine',
      'compressor',
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  collapsed,
  onToggleCollapse,
  objects,
  selectedId,
  onSelect,
  onUpdateObject,
  onAddObject,
  onDuplicateObject,
  onDeleteObject,
  transformMode,
  onTransformModeChange,
  liftCars,
  onPlaceCarOnLift,
  onDriveCar,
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
  statusMessage,
}) => {
  const [tab, setTab] = useState<SidebarTab>('inspector');
  const fileInputRef = useRef<HTMLInputElement>(null);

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
      return { carId: selectedObj.id, label: `Wstaw ${selectedObj.label} na podnośnik` };
    }
    if (carOnLift) return null;
    const tallest = cars.filter((c) => !liftOfCar(liftCars, c.id)).sort((a, b) => CATALOG[b.kind].height - CATALOG[a.kind].height)[0];
    return { carId: tallest?.id ?? null, label: 'Wstaw auto na podnośnik (test sufitu)' };
  }, [shownLift, carOnLift, selectedObj, cars, liftCars]);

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
            <button
              className={`tab-btn ${tab === 'inspector' ? 'active' : ''}`}
              onClick={() => setTab('inspector')}
            >
              <Sliders size={14} />
              <span>Sterowanie</span>
            </button>
            <button
              className={`tab-btn ${tab === 'catalog' ? 'active' : ''}`}
              onClick={() => setTab('catalog')}
            >
              <Plus size={14} />
              <span>Dodaj</span>
            </button>
            <button
              className={`tab-btn ${tab === 'list' ? 'active' : ''}`}
              onClick={() => setTab('list')}
            >
              <List size={14} />
              <span>Obiekty ({objects.length})</span>
            </button>
            <button
              className={`tab-btn ${tab === 'storage' ? 'active' : ''}`}
              onClick={() => setTab('storage')}
            >
              <Save size={14} />
              <span>Zapis</span>
            </button>
          </nav>

          {statusMessage && (
            <div className="status-toast">
              <CheckCircle2 size={14} />
              <span>{statusMessage}</span>
            </div>
          )}

          <div className="sidebar-body">
            {/* === TAB 1: INSPECTOR & LIFT STATUS === */}
            {tab === 'inspector' && (
              <>
                <LiftStatusCard
                  lift={shownLift}
                  carOnLift={carOnLift}
                  placeCar={liftPlacement}
                  onPlaceCarOnLift={(carId) => onPlaceCarOnLift(carId, shownLift?.id)}
                />

                {/* Selected Object Inspector */}
                {selectedObj && wallDists ? (
                  <section className="panel-card">
                    <div className="card-header">
                      <div className="card-title">
                        <Move size={15} />
                        <span>{selectedObj.label}</span>
                      </div>
                      <div className="card-actions">
                        <button
                          className="icon-btn"
                          title="Duplikuj"
                          onClick={() => onDuplicateObject(selectedObj.id)}
                        >
                          <Copy size={14} />
                        </button>
                        <button
                          className="icon-btn danger"
                          title="Usuń obiekt (Delete)"
                          onClick={() => onDeleteObject(selectedObj.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="obj-meta">
                      {CATALOG[selectedObj.kind].length.toFixed(2)} ×{' '}
                      {(selectedObj.customWidth ?? CATALOG[selectedObj.kind].width).toFixed(2)} ×{' '}
                      {(selectedObj.customHeight ?? CATALOG[selectedObj.kind].height).toFixed(2)} m
                      {isRackKind(selectedObj.kind)
                        ? ` • ${selectedObj.shelfLevels ?? RACK_SPECS.DEFAULT_LEVELS} poz.`
                        : ''}
                      {CATALOG[selectedObj.kind].doorSwing
                        ? ` • Drzwi +${CATALOG[selectedObj.kind].doorSwing!.toFixed(1)} m/str.`
                        : ''}
                    </div>

                    {/* Configurable width for storage racks & workbenches */}
                    {isWidthConfigurableKind(selectedObj.kind) && (() => {
                      const curW = selectedObj.customWidth ?? CATALOG[selectedObj.kind].width;
                      return (
                        <div className="rotation-block" style={{ marginBottom: 10 }}>
                          <div className="rot-header">
                            <span>Szerokość {selectedObj.kind === 'workbench' ? 'stołu' : 'regału'}</span>
                            <strong>{curW.toFixed(2)} m</strong>
                          </div>
                          <input
                            type="range"
                            min={WIDTH_SPECS.MIN_WIDTH}
                            max={WIDTH_SPECS.MAX_WIDTH}
                            step={0.1}
                            value={curW}
                            onChange={(e) =>
                              onUpdateObject(selectedObj.id, {
                                customWidth: Math.round(parseFloat(e.target.value) * 100) / 100,
                              })
                            }
                          />
                          <div className="rot-presets">
                            {[1.2, 1.6, 2.0, 2.4, 3.0].map((w) => (
                              <button
                                key={w}
                                className={Math.abs(curW - w) < 0.05 ? 'active' : ''}
                                onClick={() => onUpdateObject(selectedObj.id, { customWidth: w })}
                              >
                                {w.toFixed(1)} m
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
                            <span>{isLamp ? 'Kolor światła LED' : 'Kolor akcentu plakatu'}</span>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                              <span style={{ fontFamily: 'monospace', fontSize: 11 }}>{curColor.toUpperCase()}</span>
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
                                  boxShadow: isLamp ? `0 0 8px ${sw.hex}88` : 'none',
                                  cursor: 'pointer',
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Configurable height (up to 3.2 m) & shelf levels for storage racks */}
                    {isRackKind(selectedObj.kind) && (() => {
                      const rackHeight = selectedObj.customHeight ?? CATALOG[selectedObj.kind].height;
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
                              onUpdateObject(selectedObj.id, {
                                customHeight: Math.round(parseFloat(e.target.value) * 100) / 100,
                              })
                            }
                          />
                          <div className="rot-presets" style={{ marginBottom: 10 }}>
                            {[1.8, 2.2, 2.6, 3.0, 3.2].map((h) => (
                              <button
                                key={h}
                                className={Math.abs(rackHeight - h) < 0.05 ? 'active' : ''}
                                onClick={() => onUpdateObject(selectedObj.id, { customHeight: h })}
                              >
                                {h.toFixed(1)} m
                              </button>
                            ))}
                          </div>

                          <div className="rot-header">
                            <span>Liczba poziomów (półek)</span>
                            <strong>
                              {rackLevels}{' '}
                              <span style={{ fontWeight: 400, opacity: 0.72 }}>
                                (~{levelGapCm} cm / poz.)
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

                    {/* Enter & drive selected car directly from 3D/2D planner */}
                    {CATALOG[selectedObj.kind].category === 'car' && (
                      <button
                        className="btn-primary full"
                        style={{ marginBottom: 8 }}
                        onClick={() => onDriveCar(selectedObj.id)}
                        title="Wsiądź do zaznaczonego auta i jedź (skrót: E)"
                      >
                        <Car size={14} />
                        <span>Wsiądź i jedź (E)</span>
                      </button>
                    )}
                    {CATALOG[selectedObj.kind].category === 'car' && <CarRepairButton carId={selectedObj.id} />}

                    {/* Gizmo mode buttons */}
                    <div className="btn-row">
                      <button
                        className={`btn-secondary ${transformMode === 'translate' ? 'active' : ''}`}
                        onClick={() => onTransformModeChange('translate')}
                      >
                        <Move size={13} />
                        <span>Przesuń (X/Z)</span>
                      </button>
                      <button
                        className={`btn-secondary ${transformMode === 'rotate' ? 'active' : ''}`}
                        onClick={() => onTransformModeChange('rotate')}
                      >
                        <RotateCw size={13} />
                        <span>Obróć (Y)</span>
                      </button>
                    </div>

                    {/* Numeric X / Z / Rotation controls */}
                    <div className="coord-grid">
                      <label>
                        <span>Pozycja X (m)</span>
                        <input
                          type="number"
                          step={0.1}
                          min={moveLimits(selectedObj).X_MIN}
                          max={moveLimits(selectedObj).X_MAX}
                          value={selectedObj.x}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isNaN(v)) {
                              onUpdateObject(selectedObj.id, {
                                x: Math.max(moveLimits(selectedObj).X_MIN, Math.min(moveLimits(selectedObj).X_MAX, v)),
                              });
                            }
                          }}
                        />
                      </label>
                      <label>
                        <span>Pozycja Z (m)</span>
                        <input
                          type="number"
                          step={0.1}
                          min={moveLimits(selectedObj).Z_MIN}
                          max={moveLimits(selectedObj).Z_MAX}
                          value={selectedObj.z}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isNaN(v)) {
                              onUpdateObject(selectedObj.id, {
                                z: Math.max(moveLimits(selectedObj).Z_MIN, Math.min(moveLimits(selectedObj).Z_MAX, v)),
                              });
                            }
                          }}
                        />
                      </label>
                    </div>

                    <div className="rotation-block">
                      <div className="rot-header">
                        <span>Obrót osi Y</span>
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
                          <Navigation size={13} />
                          <span>Pokaż tor jazdy (R = {selectedCarRadius.toFixed(1)} m)</span>
                        </label>

                        {showTurningPath && selectedCarPath && (
                          <>
                            <div className="btn-row">
                              <button
                                className={`btn-secondary ${turnDirection === 'left' ? 'active' : ''}`}
                                onClick={() => onTurnDirectionChange('left')}
                              >
                                <CornerUpLeft size={13} />
                                <span>Wyjazd w lewo</span>
                              </button>
                              <button
                                className={`btn-secondary ${turnDirection === 'right' ? 'active' : ''}`}
                                onClick={() => onTurnDirectionChange('right')}
                              >
                                <CornerUpRight size={13} />
                                <span>Wyjazd w prawo</span>
                              </button>
                            </div>

                            <div className="slider-row">
                              <div className="rot-header">
                                <label htmlFor="turn-progress-slider">Pozycja na torze</label>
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
                                <label htmlFor="turn-straight-slider">Wyjazd prosto przed skrętem</label>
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
                                      ? 'Kolizja na torze ze ścianą i innym autem'
                                      : selectedCarPath.hasWallCollision
                                        ? 'Kolizja na torze ze ścianą (zwiększ odcinek prosty)'
                                        : selectedCarPath.hasCarCollision
                                          ? 'Kolizja na torze z sąsiednim autem'
                                          : 'Tor wyjazdu czysty — brak kolizji'}
                                </span>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Exact distances from nearest walls */}
                    <div className="wall-dist-section">
                      <div className="wall-dist-title">
                        Odległości od najbliższych ścian
                      </div>
                      <div className="wall-dist-grid">
                        <div className={`dist-cell ${distClass(wallDists.left)}`}>
                          <span>Lewa (-X)</span>
                          <strong>{formatDist(wallDists.left)}</strong>
                        </div>
                        <div className={`dist-cell ${distClass(wallDists.right)}`}>
                          <span>Prawa (+X)</span>
                          <strong>{formatDist(wallDists.right)}</strong>
                        </div>
                        <div className={`dist-cell ${distClass(wallDists.top)}`}>
                          <span>Góra (-Z)</span>
                          <strong>{formatDist(wallDists.top)}</strong>
                        </div>
                        <div className={`dist-cell ${distClass(wallDists.bottom)}`}>
                          <span>Dół (+Z)</span>
                          <strong>{formatDist(wallDists.bottom)}</strong>
                        </div>
                      </div>
                      <div className={`dist-min-bar ${distClass(wallDists.min)}`}>
                        {wallDists.min < 0
                          ? `Kolizja ze ścianą (${wallDists.min.toFixed(2)} m)!`
                          : `Minimalny odstęp od ściany: ${wallDists.min.toFixed(2)} m`}
                      </div>
                    </div>
                  </section>
                ) : (
                  <section className="panel-card empty-hint">
                    Kliknij dowolne auto, podnośnik lub mebel w hali, aby go przesunąć, obrócić i
                    sprawdzić dokładne odległości od ścian.
                  </section>
                )}
              </>
            )}

            {/* === TAB 2: ADD OBJECTS CATALOG === */}
            {tab === 'catalog' && (
              <div className="catalog-wrap">
                {CATALOG_GROUPS.map((group) => (
                  <section key={group.title} className="panel-card">
                    <div className="card-title mb-2">
                      {group.title.includes('Samochody') ? (
                        <Car size={14} />
                      ) : (
                        <Wrench size={14} />
                      )}
                      <span>{group.title}</span>
                    </div>
                    <div className="catalog-list">
                      {group.kinds.map((kind) => {
                        const item = CATALOG[kind];
                        return (
                          <button
                            key={kind}
                            className="catalog-item"
                            onClick={() => {
                              onAddObject(kind);
                              setTab('inspector');
                            }}
                          >
                            <span
                              className="color-swatch"
                              style={{ backgroundColor: item.defaultColor }}
                            />
                            <div className="catalog-info">
                              <div className="catalog-name">{item.name}</div>
                              <div className="catalog-desc">{item.description}</div>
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

            {/* === TAB 3: PLACED OBJECTS LIST === */}
            {tab === 'list' && (
              <section className="panel-card">
                <div className="card-title mb-2">
                  <List size={14} />
                  <span>Obiekty w hali ({objects.length})</span>
                </div>
                <div className="obj-list">
                  {objects.map((obj) => {
                    const spec = CATALOG[obj.kind];
                    const active = obj.id === selectedId;
                    return (
                      <div
                        key={obj.id}
                        className={`obj-list-row ${active ? 'active' : ''}`}
                        onClick={() => {
                          onSelect(obj.id);
                          setTab('inspector');
                        }}
                      >
                        <span
                          className="color-swatch small"
                          style={{ backgroundColor: obj.color ?? spec.defaultColor }}
                        />
                        <div className="obj-list-info">
                          <div className="obj-list-name">{obj.label}</div>
                          <div className="obj-list-coords">
                            X: {obj.x.toFixed(1)} m • Z: {obj.z.toFixed(1)} m
                          </div>
                        </div>
                        <button
                          className="icon-btn danger"
                          title="Usuń"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteObject(obj.id);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* === TAB 4: SAVE / LOAD JSON & LOCALSTORAGE === */}
            {tab === 'storage' && (
              <>
                <section className="panel-card">
                  <div className="card-title mb-2">
                    <Save size={14} />
                    <span>Zapis i wczytywanie układu (JSON)</span>
                  </div>
                  <p className="storage-note">
                    Zapis obejmuje pełny stan mapy oraz ustawienia wszystkich aut (kolory, tuning,
                    pozycje) i obiektów.
                  </p>

                  <div className="storage-actions">
                    <button className="btn-primary" onClick={onExportJson}>
                      <Download size={14} />
                      <span>Eksportuj układ do pliku JSON</span>
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={14} />
                      <span>Importuj układ z pliku JSON</span>
                    </button>
                    <button className="btn-secondary" onClick={onCopyShareLink}>
                      <Link2 size={14} />
                      <span>Kopiuj link z układem</span>
                    </button>
                    <div className="divider" />
                    <button className="btn-secondary" onClick={onSaveLocal}>
                      <Save size={14} />
                      <span>Zapisz układ w localStorage</span>
                    </button>
                    <button className="btn-secondary" onClick={onLoadLocal}>
                      <FolderOpen size={14} />
                      <span>Wczytaj z localStorage</span>
                    </button>
                    <div className="divider" />
                    <button className="btn-danger-outline" onClick={onResetDefault}>
                      <RotateCcw size={14} />
                      <span>Przywróć układ domyślny</span>
                    </button>
                  </div>
                </section>

                <section className="panel-card">
                  <div className="card-title mb-2">
                    <FolderOpen size={14} />
                    <span>Autozapisy (ostatnie 10)</span>
                  </div>
                  <p className="storage-note">
                    {activeAutosaveRoom
                      ? `Pokój ${activeAutosaveRoom}: automatyczny zapis co 2 minuty.`
                      : 'Tryb 1player: automatyczny zapis co 5 minut.'}
                  </p>
                  <button
                    className="btn-secondary small"
                    style={{ width: '100%', marginBottom: 8 }}
                    onClick={onManualAutosave}
                  >
                    <Save size={13} />
                    <span>Zapisz migawkę teraz</span>
                  </button>
                  {autosaves.length === 0 ? (
                    <p className="storage-note" style={{ opacity: 0.75 }}>
                      Brak jeszcze autozapisów — pierwszy pojawi się automatycznie lub po kliknięciu powyżej.
                    </p>
                  ) : (
                    <div className="object-list" style={{ maxHeight: 260, overflowY: 'auto' }}>
                      {autosaves.map((entry) => (
                        <div
                          key={entry.id}
                          className="object-list-row"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            padding: '6px 8px',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={entry.name}
                            >
                              {entry.name}
                            </div>
                            <div style={{ fontSize: 10, opacity: 0.7 }}>
                              {entry.objects.length} obiektów
                            </div>
                          </div>
                          <button
                            className="btn-secondary small"
                            style={{ padding: '3px 7px', fontSize: 11 }}
                            onClick={() => onLoadAutosave(entry.id)}
                            title={`Wczytaj ${entry.name}`}
                          >
                            Wczytaj
                          </button>
                          <button
                            className="icon-btn"
                            onClick={() => onDownloadAutosave(entry.id)}
                            title={`Pobierz ${entry.name}.json`}
                          >
                            <Download size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>

          {/* Hidden file input shared by Zapis tab and persistent footer */}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleFileImport}
          />

          {/* Always-accessible JSON Export / Import / Share Link Footer */}
          <div className="sidebar-footer">
            <button
              className="footer-action-btn"
              onClick={onExportJson}
              title="Eksportuj układ do pliku JSON"
            >
              <Download size={13} />
              <span>Eksport JSON</span>
            </button>
            <button
              className="footer-action-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Importuj układ z pliku JSON"
            >
              <Upload size={13} />
              <span>Import JSON</span>
            </button>
            <button
              className="footer-action-btn accent"
              onClick={onCopyShareLink}
              title="Kopiuj link z układem (zapisuje pozycje w parametrach URL)"
            >
              <Link2 size={13} />
              <span>Kopiuj link</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
});
