import React, { useMemo, useState } from 'react';
import type { ObjectKind } from '../../types';
import { CarTuning, DEFAULT_TUNING, estimatePowerHp } from '../../utils/carTuning';
import { dynoCurve, DynoPoint, engineSoundParams, gearTopSpeeds } from '../../utils/engineModel';

/** Charts of the workshop: one measure each, the car as it is now against the factory one */

const W = 300;
const H = 92;
const LEFT = 30;
const RIGHT = 8;
const TOP = 8;
const BOTTOM = 16;

type Point = readonly [x: number, y: number];

function niceStep(max: number): number {
  const raw = max / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

interface ChartProps {
  title: string;
  unit: string;
  xUnit: string;
  /** Each inner list is one line; all of them are the same series */
  now: Point[][];
  stock: Point[];
  labels?: Array<{ x: number; y: number; text: string }>;
  /** Headline while nothing is pointed at; the highest point otherwise */
  summary?: string;
}

const Chart: React.FC<ChartProps> = ({ title, unit, xUnit, now, stock, labels, summary }) => {
  const [hover, setHover] = useState<Point | null>(null);
  const all = [...now.flat(), ...stock];
  const xMin = Math.min(...all.map((p) => p[0]));
  const xMax = Math.max(...all.map((p) => p[0]));
  const yMax = Math.max(...all.map((p) => p[1])) * 1.08;
  const sx = (x: number) => LEFT + ((x - xMin) / (xMax - xMin || 1)) * (W - LEFT - RIGHT);
  const sy = (y: number) => H - BOTTOM - (y / yMax) * (H - TOP - BOTTOM);
  const path = (points: readonly Point[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${sx(x).toFixed(1)} ${sy(y).toFixed(1)}`).join('');
  const yStep = niceStep(yMax);
  const xStep = niceStep(xMax);
  const ticks = (from: number, to: number, step: number) =>
    Array.from({ length: Math.floor(to / step) + 1 }, (_, i) => i * step).filter((v) => v >= from);
  const shown = hover ?? now.flat().reduce((best, p) => (p[1] > best[1] ? p : best));
  return (
    <figure className="tw-chart">
      <figcaption>
        <span>{title}</span>
        <strong>
          {!hover && summary ? (
            summary
          ) : (
            <>
              {Math.round(shown[1])} {unit}
              <small>
                {hover ? '' : 'maks. '}przy {Math.round(shown[0])} {xUnit}
              </small>
            </>
          )}
        </strong>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={summary ? `${title}: ${summary}` : `${title}: ${Math.round(shown[1])} ${unit} przy ${Math.round(shown[0])} ${xUnit}`}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHover(now.flat().reduce((best, p) => (Math.abs(sx(p[0]) - px) < Math.abs(sx(best[0]) - px) ? p : best)));
        }}
      >
        {ticks(0, yMax, yStep).map((v) => (
          <g key={v}>
            <line className="tw-chart-grid" x1={LEFT} x2={W - RIGHT} y1={sy(v)} y2={sy(v)} />
            <text x={LEFT - 5} y={sy(v) + 3} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {ticks(xMin, xMax, xStep).map((v) => (
          <text key={v} x={sx(v)} y={H - 4} textAnchor="middle">
            {v}
          </text>
        ))}
        <path className="tw-chart-stock" d={path(stock)} />
        {now.map((line, i) => (
          <path key={i} className="tw-chart-now" d={path(line)} />
        ))}
        {labels?.map((l) => (
          <text key={l.text} className="tw-chart-label" x={sx(l.x)} y={sy(l.y) - 3} textAnchor="middle">
            {l.text}
          </text>
        ))}
        {hover && <line className="tw-chart-cross" x1={sx(hover[0])} x2={sx(hover[0])} y1={TOP} y2={H - BOTTOM} />}
        {hover && <circle className="tw-chart-dot" cx={sx(hover[0])} cy={sy(hover[1])} r={4} />}
      </svg>
    </figure>
  );
};

const Legend = () => (
  <div className="tw-chart-legend">
    <span>
      <i /> Teraz
    </span>
    <span>
      <i className="is-stock" /> Fabryka
    </span>
    <span>Przybliżenie</span>
  </div>
);

export const PowerCharts: React.FC<{ kind: ObjectKind; tuning: CarTuning }> = ({ kind, tuning }) => {
  const { now, stock } = useMemo(
    () => ({
      now: dynoCurve(engineSoundParams({ kind, tuning }), estimatePowerHp(kind, tuning)),
      stock: dynoCurve(engineSoundParams({ kind }), estimatePowerHp(kind, DEFAULT_TUNING)),
    }),
    [kind, tuning]
  );
  const line = (points: DynoPoint[], key: 'hp' | 'nm') => points.map((p): Point => [p.rpm, p[key]]);
  return (
    <div className="tw-charts">
      <Legend />
      <Chart title="Moc" unit="KM" xUnit="obr./min" now={[line(now, 'hp')]} stock={line(stock, 'hp')} />
      <Chart title="Moment" unit="Nm" xUnit="obr./min" now={[line(now, 'nm')]} stock={line(stock, 'nm')} />
    </div>
  );
};

/** Revs over road speed, pulling through all the gears */
function sawtooth(kind: ObjectKind, tuning?: CarTuning): Point[][] {
  const spec = engineSoundParams({ kind, tuning });
  const top = spec.limiterRpm / spec.redlineRpm;
  let from = 0;
  return gearTopSpeeds(kind, spec, [], tuning).map((speed) => {
    const to = speed * top;
    const line = Array.from({ length: 9 }, (_, i): Point => {
      const v = from + ((to - from) * i) / 8;
      return [v * 3.6, (v / speed) * spec.redlineRpm];
    });
    from = to;
    return line;
  });
}

export const GearChart: React.FC<{ kind: ObjectKind; tuning: CarTuning }> = ({ kind, tuning }) => {
  const now = useMemo(() => sawtooth(kind, tuning), [kind, tuning]);
  const stock = useMemo(() => sawtooth(kind).flat(), [kind]);
  return (
    <div className="tw-charts">
      <Legend />
      <Chart
        title="Biegi"
        summary={`odcinka przy ${Math.round(now[now.length - 1][8][0])} km/h`}
        unit="obr./min"
        xUnit="km/h"
        now={now}
        stock={stock}
        labels={now.map((line, i) => ({ x: line[8][0], y: line[8][1], text: String(i + 1) }))}
      />
    </div>
  );
};
