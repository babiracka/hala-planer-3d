import React from 'react';
import { Rocket } from 'lucide-react';
import { zl } from '../economy/wallet';
import { ZoneStars } from '../speedzone/ZoneHud';
import '../speedzone/zones.css';
import { JUMPS } from './jumps';
import { metresText, starsOf, useStuntView } from './stuntStore';

/** How far we have flown so far, then what came of it */
export const StuntHud: React.FC<{ active: boolean }> = ({ active }) => {
  const { flight, result } = useStuntView();
  if (!active || (!flight && !result)) return null;
  const jump = JUMPS[(flight ?? result)!.jump];
  const next = (stars: number): string => (stars < 3 ? `${jump.stars[stars]} m na ${stars + 1}. gwiazdkę` : 'Komplet gwiazdek');
  const title = <h3><Rocket size={15} /> {jump.name} · {jump.place}</h3>;
  if (flight) {
    const stars = starsOf(jump, flight.metres);
    return (
      <section className="zone-hud" aria-label="Skok kaskaderski">
        {title}
        <div className="zone-now"><strong>{flight.metres}<small>m w locie</small></strong><ZoneStars stars={stars} /></div>
        <p><span>{next(stars)}</span><span>{flight.height} m nad ziemią</span></p>
      </section>
    );
  }
  const { why, metres, kmh, seconds, stars, before, prize } = result!;
  const record = !why && (before === null || metres > before);
  return (
    <section className="zone-hud" role="status">
      {title}
      <div className="zone-now"><strong>{metresText(metres)}<small>m</small></strong><ZoneStars stars={stars} size={26} /></div>
      <p><span>{why ?? (record ? <mark>{before === null ? 'Pierwszy udany skok' : 'Twój rekord'}</mark> : `Twój rekord: ${metresText(before!)} m`)}</span><span>{prize > 0 ? `+${zl(prize)}` : next(stars)}</span></p>
      <p><span>Wybicie {kmh} km/h</span><span>{seconds.toFixed(1).replace('.', ',')} s w powietrzu</span></p>
    </section>
  );
};
