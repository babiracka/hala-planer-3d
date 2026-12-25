import React from 'react';
import { Beer, HeartPulse, Moon, Utensils, Zap } from 'lucide-react';
import { HUNGRY, TIRED, useNeeds } from '../needs/needs';
import { useSurvival } from '../needs/survival';
import { useVitals } from './vitals';
import './vitals.css';

const Bar: React.FC<{ name: string; kind: string; value: number; low: boolean; icon: React.ReactNode }> = ({ name, kind, value, low, icon }) => (
  <div className={`vital ${kind} ${low ? 'low' : ''}`} role="meter" aria-label={name} title={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
    {icon}
    <span className="vital-bar"><i style={{ transform: `scaleX(${value / 100})` }} /></span>
  </div>
);

/** Health, stamina while on foot, a red flash when we get hurt and the dark screen of a knockout */
export const VitalsHud: React.FC<{ active: boolean; onFoot: boolean }> = ({ active, onFoot }) => {
  const { health, stamina, winded, out, hits } = useVitals();
  const { food, rest, promille } = useNeeds();
  const survival = useSurvival();
  if (!active) return null;
  return (
    <>
      {/* The key starts the animation again with every hit */}
      {hits > 0 && <div key={hits} className="vitals-flash" />}
      <div className="vitals-hud">
        <Bar name="Zdrowie" kind="health" value={health} low={health <= 30} icon={<HeartPulse size={14} />} />
        {onFoot && <Bar name="Wytrzymałość" kind="stamina" value={stamina} low={winded} icon={<Zap size={14} />} />}
        {survival && food <= HUNGRY && <Bar name="Głód: zjedz coś na stacji" kind="food" value={food} low={food <= 10} icon={<Utensils size={14} />} />}
        {survival && rest <= TIRED && <Bar name="Zmęczenie: kawa albo drzemka w aucie" kind="rest" value={rest} low={rest <= 15} icon={<Moon size={14} />} />}
        {promille > 0 && <div className="vital beer"><Beer size={14} />{promille.toLocaleString('pl-PL', { minimumFractionDigits: 1 })} ‰</div>}
      </div>
      {out && (
        <div className="vitals-out" role="status">
          <h2>NOKAUT</h2>
          <p>Zaraz dojdziesz do siebie…</p>
        </div>
      )}
    </>
  );
};
