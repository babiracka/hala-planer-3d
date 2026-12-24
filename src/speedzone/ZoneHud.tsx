import React from 'react';
import { Star, Timer } from 'lucide-react';
import { zl } from '../economy/wallet';
import { Ranking } from '../police/Ranking';
import { avgText, starsFor, zoneRecords, ZONES, type SpeedZone } from './zones';
import { useZoneView } from './zoneStore';
import '../police/police.css';
import './zones.css';

export const ZoneStars: React.FC<{ stars: number; size?: number }> = ({ stars, size = 20 }) => (
  <span className="zone-stars" role="img" aria-label={`${stars} z 3 gwiazdek`}>
    {[1, 2, 3].map((n) => <Star key={n} size={size} className={n <= stars ? 'on' : ''} />)}
  </span>
);

const nextStar = (zone: SpeedZone, stars: number): string => (stars < 3 ? `${zone.stars[stars]} km/h na ${stars + 1}. gwiazdkę` : 'Komplet gwiazdek');

/** The average while it is measured, then what came of it */
export const ZoneHud: React.FC<{ active: boolean }> = ({ active }) => {
  const { run, result } = useZoneView();
  if (!active) return null;
  if (run) {
    const zone = ZONES[run.zone];
    const stars = starsFor(zone, run.avg);
    const best = zoneRecords.ownBest(zone.id);
    return (
      <section className="zone-hud" aria-label="Odcinkowy pomiar prędkości">
        <h3><Timer size={15} /> {zone.road} · {zone.name}</h3>
        <div className="zone-now">
          <strong>{run.avg || '–'}<small>km/h średnio</small></strong>
          <ZoneStars stars={stars} />
        </div>
        <div className="zone-bar"><b style={{ width: `${run.done}%` }} /></div>
        <p><span>{nextStar(zone, stars)}</span><span>{(run.left / 10).toFixed(1).replace('.', ',')} km do końca</span></p>
        {best !== null && <p><span>Twój rekord</span><span>{avgText(best)} km/h</span></p>}
      </section>
    );
  }
  if (!result) return null;
  const zone = ZONES[result.zone];
  const record = result.before === null || result.kmh > result.before;
  return (
    <section className="zone-hud" role="status">
      <h3><Timer size={15} /> {zone.road} · {zone.name}</h3>
      <div className="zone-now">
        <strong>{avgText(result.kmh)}<small>km/h średnio</small></strong>
        <ZoneStars stars={result.stars} size={26} />
      </div>
      <p>
        <span>{record ? <mark>{result.before === null ? 'Pierwszy wynik' : 'Twój rekord'}</mark> : `Twój rekord: ${avgText(result.before!)} km/h`}</span>
        <span>{result.prize > 0 ? `+${zl(result.prize)}` : nextStar(zone, result.stars)}</span>
      </p>
      <Ranking book={zoneRecords} place={zone.id} format={avgText} />
    </section>
  );
};
