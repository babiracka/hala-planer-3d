import React from 'react';
import { HeartPulse, Zap } from 'lucide-react';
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
  if (!active) return null;
  return (
    <>
      {/* The key starts the animation again with every hit */}
      {hits > 0 && <div key={hits} className="vitals-flash" />}
      <div className="vitals-hud">
        <Bar name="Zdrowie" kind="health" value={health} low={health <= 30} icon={<HeartPulse size={14} />} />
        {onFoot && <Bar name="Wytrzymałość" kind="stamina" value={stamina} low={winded} icon={<Zap size={14} />} />}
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
