import React, { useMemo } from 'react';
import { Drill, PencilLine, Trash2 } from 'lucide-react';
import { HALL, type SceneObject } from '../types';
import { cancelDrawing, chooseSize, chooseType, drillWalls, extendRun, setDrawHeight, setPlacingSize, setSquare, startDrawing, startPlacing, toggleLayer, useDraw } from './draw';
import { countFittings, FITTING_GROUPS, FITTINGS, fittingSize, fittingType, HOLE_SIZE, isHole, nearestWall, ROUND_HOLE, sanitizeFitting, type Fitting } from './fitting';
import {
  billOf, clampHeight, countBends, LAYER_NAMES, MAX_HEIGHT, MIN_HEIGHT, RUN_TYPES, runLength, runName, runSize, worldPoints,
  type InstallationRun, type RunLayer, type RunPoint,
} from './run';
import { wallPasses } from './walls';
import './installations.css';

const LAYERS = Object.keys(LAYER_NAMES) as RunLayer[];
const metres = (v: number, digits = 1) => `${v.toFixed(digits).replace('.', ',')} m`;

const TypeAndSize: React.FC<{ type: number; size: number; onType: (t: number) => void; onSize: (s: number) => void }> = ({ type, size, onType, onSize }) => (
  <>
    <label className="run-field">
      <span>Rodzaj</span>
      <select value={type} onChange={(e) => onType(Number(e.target.value))}>
        {LAYERS.map((layer) => (
          <optgroup key={layer} label={LAYER_NAMES[layer]}>
            {RUN_TYPES.map((t, i) => t.layer === layer && <option key={t.name} value={i}>{t.name}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
    <label className="run-field">
      <span>{RUN_TYPES[type].layer === 'vent' || RUN_TYPES[type].shape === 'rect' ? 'Wymiar, mm' : 'Przekrój'}</span>
      <select value={size} onChange={(e) => onSize(Number(e.target.value))}>
        {RUN_TYPES[type].sizes.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
      </select>
    </label>
  </>
);

/** For the sizes of pipes and ducts with some room around them (mm) */
const ROUND_PRESETS = [25, 50, 130, 155, 190, 230, 280, 345, 430, 500];
const RECT_PRESETS = [[230, 130], [330, 180], [330, 230], [430, 230], [530, 280], [630, 330]];

const HoleSize: React.FC<{ type: number; w: number; h: number; onChange: (size: { w: number; h: number }) => void }> = ({ type, w, h, onChange }) => {
  const mm = (v: number) => Math.round(v * 1000);
  const slider = (name: string, value: number, max: number, set: (v: number) => void) => (
    <>
      <div className="rot-header">
        <span>{name}</span>
        <strong>{mm(value)} mm</strong>
      </div>
      <input
        type="range" aria-label={name} min={mm(HOLE_SIZE.MIN)} max={mm(max)} step={5} value={mm(value)}
        onChange={(e) => set(Number(e.target.value) / 1000)}
      />
    </>
  );
  if (type === ROUND_HOLE) {
    return (
      <div className="rotation-block">
        {slider('Średnica otworu', w, HOLE_SIZE.ROUND, (v) => onChange({ w: v, h: v }))}
        <div className="rot-presets">
          {ROUND_PRESETS.map((d) => (
            <button key={d} type="button" className={mm(w) === d ? 'active' : ''} onClick={() => onChange({ w: d / 1000, h: d / 1000 })}>Ø{d}</button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="rotation-block">
      {slider('Szerokość otworu', w, HOLE_SIZE.RECT, (v) => onChange({ w: v, h }))}
      {slider('Wysokość otworu', h, HOLE_SIZE.RECT, (v) => onChange({ w, h: v }))}
      <div className="rot-presets hole-presets">
        {RECT_PRESETS.map(([a, b]) => (
          <button key={`${a}×${b}`} type="button" className={mm(w) === a && mm(h) === b ? 'active' : ''} onClick={() => onChange({ w: a / 1000, h: b / 1000 })}>{a}×{b}</button>
        ))}
      </div>
    </div>
  );
};

const holeLabel = (f: Fitting): string => {
  const { w, h } = fittingSize(f);
  return f.type === ROUND_HOLE ? `Ø${Math.round(w * 1000)}, ` : `${Math.round(w * 1000)}×${Math.round(h * 1000)}, `;
};

/** The sidebar tab: a new route, what is shown and how much of everything there is */
export const InstallationsPanel: React.FC<{ objects: SceneObject[]; onSelect: (id: string) => void }> = ({ objects, onSelect }) => {
  const draw = useDraw();
  const bill = useMemo(() => billOf(objects), [objects]);
  const fittings = useMemo(() => countFittings(objects), [objects]);
  const placed = useMemo(() => objects.filter((o) => o.kind === 'installation'), [objects]);
  return (
    <>
      <section className="panel-card">
        <h3 className="card-title mb-2">Nowa trasa</h3>
        <TypeAndSize type={draw.type} size={draw.size} onType={chooseType} onSize={chooseSize} />
        <div className="rotation-block">
          <div className="rot-header">
            <span>Wysokość osi</span>
            <strong>{metres(draw.height, 2)}</strong>
          </div>
          <input
            type="range" aria-label="Wysokość osi" min={MIN_HEIGHT} max={HALL.HEIGHT} step={0.05} value={Math.min(draw.height, HALL.HEIGHT)}
            onChange={(e) => setDrawHeight(parseFloat(e.target.value))}
          />
          <div className="rot-presets">
            {[0.3, 1.1, 2.5, 3.2, 3.5].map((h) => <button key={h} type="button" onClick={() => setDrawHeight(h)}>{metres(h)}</button>)}
          </div>
        </div>
        <label className="turning-toggle-row">
          <input type="checkbox" checked={draw.square} onChange={(e) => setSquare(e.target.checked)} />
          <span>Tylko kąty proste</span>
        </label>
        <button type="button" className="btn-primary full" disabled={draw.drawing} onClick={startDrawing}>
          <PencilLine size={15} />
          <span>{draw.drawing ? 'Klikaj punkty w hali' : 'Rysuj trasę'}</span>
        </button>
      </section>

      <section className="panel-card">
        <h3 className="card-title mb-2">Osprzęt</h3>
        {FITTING_GROUPS.map((g) => (
          <div key={g.title} className="fitting-group">
            <span>{g.title}</span>
            {g.types.map((t) => (
              <button
                key={t} type="button" className={`btn-secondary small ${draw.placing === t ? 'active' : ''}`} aria-pressed={draw.placing === t}
                onClick={() => (draw.placing === t ? cancelDrawing() : startPlacing(t))}
              >
                {FITTINGS[t].name}
              </button>
            ))}
          </div>
        ))}
        {draw.placing !== null && isHole({ type: draw.placing }) && <HoleSize type={draw.placing} {...draw.placingSize} onChange={setPlacingSize} />}
      </section>

      <section className="panel-card">
        <h3 className="card-title mb-2">Pokazuj w planerze</h3>
        {LAYERS.map((layer) => (
          <label key={layer} className="turning-toggle-row">
            <input type="checkbox" checked={!draw.hidden[layer]} onChange={() => toggleLayer(layer)} />
            <span>{LAYER_NAMES[layer]}</span>
          </label>
        ))}
      </section>

      <section className="panel-card">
        <h3 className="card-title mb-2">Zestawienie</h3>
        {placed.length === 0 && <p className="storage-note">Nie ma jeszcze żadnej instalacji.</p>}
        {bill.length > 0 && (
          <table className="run-bill">
            <thead><tr><th>Materiał</th><th>Długość</th><th>Kolana</th></tr></thead>
            <tbody>
              {bill.map((r) => (
                <tr key={r.key}>
                  <td><span className="color-swatch small" style={{ backgroundColor: r.color }} /> {r.name}</td>
                  <td>{metres(r.length)}</td>
                  <td>{r.bends}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {fittings.length > 0 && (
          <table className="run-bill">
            <thead><tr><th>Osprzęt</th><th>Sztuk</th></tr></thead>
            <tbody>{fittings.map((f) => <tr key={f.type}><td>{f.name}</td><td>{f.count}</td></tr>)}</tbody>
          </table>
        )}
      </section>

      {placed.length > 0 && (
        <section className="panel-card">
          <h3 className="card-title mb-2">Na planie: {placed.length}</h3>
          <div className="obj-list">
            {placed.map((o) => (
              <button key={o.id} type="button" className="run-row" onClick={() => onSelect(o.id)}>
                <span>{o.label}</span>
                <span>{o.run ? metres(runLength(o.run.points)) : `${o.fitting && isHole(o.fitting) ? holeLabel(o.fitting) : ''}wys. ${metres(o.fitting?.y ?? 0, 2)}`}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
};

/** The part of the inspector about the selected vent, fan, socket, fuse box or hole */
export const FittingInspector: React.FC<{ obj: SceneObject; fitting: Fitting; onUpdate: (id: string, patch: Partial<SceneObject>) => void }> = ({ obj, fitting, onUpdate }) => {
  const spec = fittingType(fitting);
  const wall = spec.mount === 'wall' ? nearestWall(obj.x, obj.z, fitting.y, fittingSize(fitting).w) : null;
  const hole = isHole(fitting);
  const update = (patch: Partial<Fitting>) => {
    const next = sanitizeFitting({ ...fitting, ...patch });
    if (next) onUpdate(obj.id, { fitting: next });
  };
  return (
    <>
      {hole && <HoleSize type={fitting.type} {...fittingSize(fitting)} onChange={update} />}
      <div className="rotation-block">
        <div className="rot-header">
          <span>{spec.mount === 'ceiling' ? 'Wysokość zawieszenia' : 'Wysokość środka'}</span>
          <strong>{metres(fitting.y, 2)}</strong>
        </div>
        <input
          type="range" aria-label="Wysokość" min={MIN_HEIGHT} max={HALL.HEIGHT} step={0.05} value={Math.min(fitting.y, HALL.HEIGHT)}
          onChange={(e) => update({ y: parseFloat(e.target.value) })}
        />
      </div>
      {wall && (
        <button type="button" className="btn-secondary full mb-2" onClick={() => onUpdate(obj.id, { x: wall.x, z: wall.z, rotationY: wall.rotationY })}>
          Dosuń do najbliższej ściany
        </button>
      )}
    </>
  );
};

/** The part of the inspector about the selected route */
export const RunInspector: React.FC<{ obj: SceneObject; run: InstallationRun; onUpdate: (id: string, patch: Partial<SceneObject>) => void }> = ({ obj, run, onUpdate }) => {
  const update = (patch: Partial<InstallationRun>) => onUpdate(obj.id, { run: { ...run, ...patch } });
  const setHeight = (index: number, y: number) => update({ points: run.points.map((p, i): RunPoint => (i === index ? [p[0], y, p[2]] : p)) });
  // Its name says what it is: keep the number, change the rest
  const convert = (type: number, size: number) =>
    onUpdate(obj.id, { run: { ...run, type, size }, label: `${runName({ type, size })} ${/#\d+.*$/.exec(obj.label)?.[0] ?? ''}`.trim() });
  const world = worldPoints(obj);
  const passes = wallPasses(world).length;
  const top = Math.max(...run.points.map((p) => p[1])) + runSize(run).h / 2;
  return (
    <>
      <div className="obj-meta">
        Długość {metres(runLength(run.points), 2)}, kolana: {countBends(run.points)}, przejścia przez ściany hali: {passes}
      </div>
      {top > HALL.HEIGHT + 0.001 && <p className="run-warning">Góra trasy jest {metres(top - HALL.HEIGHT, 2)} ponad sufitem hali.</p>}
      <TypeAndSize
        type={run.type}
        size={run.size}
        onType={(type) => convert(type, Math.min(run.size, RUN_TYPES[type].sizes.length - 1))}
        onSize={(size) => convert(run.type, size)}
      />
      <div className="wall-dist-title">Punkty</div>
      <p className="storage-note">Przeciągnij punkt w hali, żeby go przesunąć. Tu zmienisz wysokość.</p>
      <div className="run-points">
        {run.points.map((p, i) => (
          <div key={i} className="run-point">
            <span>{i + 1}</span>
            <span className="run-point-at">X {world[i][0].toFixed(2)}, Z {world[i][2].toFixed(2)}</span>
            <input
              type="number" aria-label={`Wysokość punktu ${i + 1} w metrach`} min={MIN_HEIGHT} max={MAX_HEIGHT} step={0.05}
              // Not controlled, so that half-typed numbers stay; a new key after a change from elsewhere
              key={p[1]} defaultValue={p[1]}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              onBlur={(e) => {
                const y = clampHeight(parseFloat(e.target.value));
                if (Number.isNaN(y)) e.target.value = String(p[1]);
                else if (y !== p[1]) setHeight(i, y);
                else e.target.value = String(y);
              }}
            />
            <button
              type="button" className="icon-btn danger" title="Usuń punkt" aria-label={`Usuń punkt ${i + 1}`} disabled={run.points.length <= 2}
              onClick={() => update({ points: run.points.filter((_, k) => k !== i) })}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="btn-secondary full mb-2" onClick={() => extendRun(obj)}>
        <PencilLine size={15} />
        <span>Rysuj dalej od ostatniego punktu</span>
      </button>
      {passes > 0 && (
        <button type="button" className="btn-secondary full mb-2" onClick={() => drillWalls(obj.id)}>
          <Drill size={15} />
          <span>Zrób otwory w ścianach</span>
        </button>
      )}
    </>
  );
};
